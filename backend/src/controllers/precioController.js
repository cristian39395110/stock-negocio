const { Op } = require("sequelize");
const sequelize = require("../config/database");
const { Producto, PresentacionProducto, HistorialPrecio } = require("../models");
const modelosRemito = require("../models/remitosIA");
const vistaPreviaService = require('../services/vistaPreviaService');
const parametros = body => ['alcance','categoria','marca','proveedorId','productoIds','operacion','valor','redondeoTipo','redondeoDireccion','porcentajes'].map(k => body[k] ?? null);
// Grupos con % propio: envase cerrado (bolsa, bidón, pack, caja), suelto (kilo, litro…) y por unidad.
const GRUPOS = ['cerrado', 'suelto', 'unidad'];
const UNIDADES_SUELTAS = ['kg', 'kilo', 'kilos', 'g', 'gramo', 'gramos', 'l', 'litro', 'litros', 'ml', 'cc', 'm', 'metro', 'metros'];
const grupoDe = (producto, pr) => {
  const factor = Number(pr?.factor ?? 1);
  if (pr && !pr.esBase && (pr.requiereCerrado || (!['liquido', 'metro'].includes(producto.tipoComercial) && factor > 1 && !pr.permiteDecimal))) return 'cerrado';
  const unidad = String(producto.unidadBase || producto.unidadVenta || '').trim().toLowerCase();
  return ['bolsa', 'liquido', 'metro'].includes(producto.tipoComercial) || UNIDADES_SUELTAS.includes(unidad) ? 'suelto' : 'unidad';
};
// % a aplicar a un grupo: sin "porcentajes", el mismo valor para todo; con ellos, vacío = no se modifica.
const porcentajeDe = (body, grupo) => {
  if (!body.porcentajes) return Number(body.valor || 0);
  const v = body.porcentajes[grupo];
  return v === null || v === undefined || v === '' ? null : Number(v);
};
// La huella incluye los precios de cada presentación: si cambian, la vista previa vence.
const snapshot = (products, presentaciones = []) => products.map(p => [p.id,String(p.costo),String(p.precioVenta),
  presentaciones.filter(pr => pr.productoId === p.id).map(pr => [pr.id,String(pr.precioVenta)]).sort((a,b) => a[0]-b[0])]).sort((a,b) => a[0]-b[0]);
const validar = body => {
  const { alcance = 'todos', categoria, marca, proveedorId, productoIds, operacion, valor } = body;
  if (!['sin_redondeo','10','50','100','500','1000'].includes(String(body.redondeoTipo ?? 'sin_redondeo')) || !['cercano','arriba','abajo'].includes(body.redondeoDireccion ?? 'cercano')) throw new Error('Redondeo inválido.');
  if (!['todos','categoria','marca','proveedor','seleccion'].includes(alcance)) throw new Error('Alcance inválido.');
  if ((alcance === 'categoria' && !categoria) || (alcance === 'marca' && !marca) || (alcance === 'proveedor' && !proveedorId) || (alcance === 'seleccion' && (!Array.isArray(productoIds) || !productoIds.length))) throw new Error('Seleccioná un filtro válido.');
  const valido = v => Number.isFinite(Number(v)) && Number(v) >= 0 && !(operacion === 'margen_costo' && Number(v) >= 100) && !(operacion === 'disminuir_porcentaje' && Number(v) > 100);
  if (!['aumentar_porcentaje','disminuir_porcentaje','recargo_costo','margen_costo','fijo'].includes(operacion) || !valido(valor)) throw new Error('Operación o porcentaje inválido.');
  if (body.porcentajes !== undefined && body.porcentajes !== null) {
    const p = body.porcentajes;
    if (typeof p !== 'object' || Array.isArray(p) || operacion === 'fijo' || Object.keys(p).some(k => !GRUPOS.includes(k))) throw new Error('Porcentajes por tipo inválidos.');
    const cargados = GRUPOS.filter(g => p[g] !== null && p[g] !== undefined && p[g] !== '');
    if (!cargados.length || cargados.some(g => !valido(p[g]))) throw new Error('Indicá un porcentaje válido para al menos un tipo (cerrado, suelto o unidad).');
  }
};
const {
  aplicarRedondeo,
  calcularPrecioDesdeCosto,
  calcularModificacionPrecioExistente
} = require("../services/precioService");

/**
 * Productos de un proveedor: los que lo tienen como proveedor principal
 * y los vinculados a él al confirmar remitos con IA.
 */
const idsDeProveedor = async (forrajeriaId, proveedorId, transaction) => {
  const ids = new Set((await Producto.findAll({ where: { forrajeriaId, proveedorId }, attributes: ['id'], transaction })).map(p => p.id));
  try {
    const { Asociacion } = modelosRemito();
    for (const a of await Asociacion.findAll({ where: { forrajeriaId, proveedorId }, attributes: ['productoId'], transaction })) ids.add(a.productoId);
  } catch (error) {
    // Sin la tabla de remitos IA se usan solo los productos con proveedor principal.
  }
  return [...ids];
};

const filtro = async (req, body, transaction) => {
  const { alcance = "todos", categoria, marca, proveedorId, productoIds = [] } = body;
  const where = { forrajeriaId: req.forrajeriaId, activo: true };
  if (alcance === "categoria" && categoria) where.categoria = categoria;
  if (alcance === "marca" && marca) where.marca = marca;
  if (alcance === "proveedor" && proveedorId) where.id = { [Op.in]: await idsDeProveedor(req.forrajeriaId, proveedorId, transaction) };
  if (alcance === "seleccion" && Array.isArray(productoIds) && productoIds.length > 0) {
    where.id = { [Op.in]: productoIds };
  }
  return where;
};

/**
 * Nuevo precio de un producto o presentación.
 * Sobre el precio actual: el de esa presentación. Sobre el costo: costo por unidad × contenido.
 */
const nuevoPrecioDe = (precioActual, costo, body) => {
  const multiplo = body.redondeoTipo === "sin_redondeo" || !body.redondeoTipo ? 0 : parseInt(body.redondeoTipo, 10);
  const direccion = body.redondeoDireccion || "cercano";
  const porcentaje = Number(body.valor || 0);
  const operacion = body.operacion || "aumentar_porcentaje";
  // Primero a centavos (evita 14000,000000000002 → 14010 al redondear hacia arriba) y luego al múltiplo.
  const redondear = v => aplicarRedondeo(aplicarRedondeo(v), multiplo, direccion);
  if (operacion === "aumentar_porcentaje" || operacion === "disminuir_porcentaje") {
    return redondear(calcularModificacionPrecioExistente(precioActual, operacion, porcentaje));
  }
  // Sin costo cargado no se calcula desde el costo: dejaría el precio en $0.
  if ((operacion === "recargo_costo" || operacion === "margen_costo") && !(Number(costo) > 0)) return precioActual;
  if (operacion === "recargo_costo") return redondear(calcularPrecioDesdeCosto(costo, "recargo", porcentaje));
  if (operacion === "margen_costo") return redondear(calcularPrecioDesdeCosto(costo, "margen", porcentaje));
  if (operacion === "fijo") return aplicarRedondeo(porcentaje, multiplo, direccion);
  return precioActual;
};

const variacion = (actual, nuevo) => actual > 0 ? (((nuevo - actual) / actual) * 100).toFixed(2) : 0;

/**
 * Calcula el cambio de cada producto y de cada presentación activa.
 * La presentación base usa el precio del producto; "fijo" solo cambia el precio base.
 */
const calcularCambios = (productos, presentaciones, body) => productos.map(p => {
  const costo = Number(p.costo);
  const precioActual = Number(p.precioVenta);
  // El % de cada presentación sale de su grupo; null = ese grupo no se modifica.
  const conGrupo = (actual, costoBase, grupo) => {
    const pct = porcentajeDe(body, grupo);
    return pct === null ? actual : nuevoPrecioDe(actual, costoBase, { ...body, valor: pct });
  };
  const grupoBase = grupoDe(p, null);
  const nuevoPrecio = conGrupo(precioActual, costo, grupoBase);
  const propias = presentaciones.filter(pr => pr.productoId === p.id).sort((a, b) => Number(a.factor) - Number(b.factor));
  const detalle = propias.map(pr => {
    const factor = Number(pr.factor);
    const actual = pr.esBase ? precioActual : Number(pr.precioVenta);
    const costoPresentacion = Math.round(costo * factor * 100) / 100;
    const grupo = grupoDe(p, pr);
    const nuevo = pr.esBase ? nuevoPrecio : body.operacion === 'fijo' ? actual : conGrupo(actual, costoPresentacion, grupo);
    return { id: pr.id, nombre: pr.nombre, factor, esBase: pr.esBase, grupo, costo: costoPresentacion, precioActual: actual, nuevoPrecio: nuevo, diferencia: nuevo - actual, variacionPorcentual: variacion(actual, nuevo) };
  });
  return {
    id: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    categoria: p.categoria,
    marca: p.marca,
    unidadBase: p.unidadBase || p.unidadVenta,
    costo,
    precioActual,
    nuevoPrecio,
    diferencia: nuevoPrecio - precioActual,
    variacionPorcentual: variacion(precioActual, nuevoPrecio),
    sinCosto: ['recargo_costo', 'margen_costo'].includes(body.operacion) && !(costo > 0),
    presentaciones: detalle
  };
});

const presentacionesDe = (req, productos, transaction, lock) => productos.length
  ? PresentacionProducto.findAll({ where: { forrajeriaId: req.forrajeriaId, productoId: { [Op.in]: productos.map(p => p.id) }, activo: true }, transaction, ...(lock ? { lock } : {}) })
  : [];

/**
 * Simulación de actualización masiva de precios (Vista previa antes de confirmar)
 */
const simularActualizacionMasiva = async (req, res) => {
  try {
    validar(req.body);
    const where = await filtro(req, req.body);
    const productos = await Producto.findAll({ where, order: [["nombre", "ASC"]] });
    const presentaciones = await presentacionesDe(req, productos);
    const vistaPrevia = calcularCambios(productos, presentaciones, req.body);

    return res.json({
      ok: true,
      totalAfectados: vistaPrevia.length,
      vistaPrevia,
      tokenVistaPrevia: vistaPreviaService.emitir(req, 'precios', [parametros(req.body),snapshot(productos, presentaciones)])
    });
  } catch (error) {
    console.error("Error en simularActualizacionMasiva:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al simular actualización de precios." });
  }
};

/**
 * Aplicación definitiva tras confirmación del dueño
 */
const aplicarActualizacionMasiva = async (req, res) => {
  try {
    validar(req.body);
    const { alcance = "todos", operacion = "aumentar_porcentaje", valor = 0, motivo } = req.body;
    const motivoRegistro = String(motivo || `Actualización masiva: ${operacion} ${valor}% en [${alcance}]`).slice(0, 255);

    const resultado = await sequelize.transaction(async (t) => {
      const where = await filtro(req, req.body, t);
      const productos = await Producto.findAll({ where, transaction: t, lock: t.LOCK.UPDATE });
      const presentaciones = await presentacionesDe(req, productos, t, t.LOCK.UPDATE);
      if (!vistaPreviaService.verificar(req,'precios',[parametros(req.body),snapshot(productos, presentaciones)])) {
        const error=new Error('La vista previa venció o los precios cambiaron. Generala nuevamente.');error.status=409;throw error;
      }
      const cambios = calcularCambios(productos, presentaciones, req.body);
      let modificados = 0;
      let presentacionesModificadas = 0;

      for (const p of productos) {
        const cambio = cambios.find(c => c.id === p.id);
        const costo = Number(p.costo);
        const precioActual = Number(p.precioVenta);
        let cambioProducto = false;

        if (precioActual !== cambio.nuevoPrecio) {
          p.precioVenta = cambio.nuevoPrecio;
          p.modoCalculoPrecio = "manual";
          await p.save({ transaction: t });
          cambioProducto = true;
        }

        const base = cambio.presentaciones.find(x => x.esBase);
        if (cambioProducto && !base) {
          await HistorialPrecio.create({
            forrajeriaId: req.forrajeriaId, productoId: p.id, usuarioId: req.usuario.id, tipoCambio: "precio_venta",
            costoAnterior: costo, costoNuevo: costo, precioVentaAnterior: precioActual, precioVentaNuevo: cambio.nuevoPrecio, motivo: motivoRegistro
          }, { transaction: t });
        }

        for (const x of cambio.presentaciones) {
          if (x.precioActual === x.nuevoPrecio) continue;
          const pr = presentaciones.find(row => row.id === x.id);
          pr.precioVenta = x.nuevoPrecio;
          pr.modoPrecio = "manual";
          await pr.save({ transaction: t });
          await HistorialPrecio.create({
            forrajeriaId: req.forrajeriaId, productoId: p.id, usuarioId: req.usuario.id, presentacionId: pr.id, tipoCambio: "precio_venta",
            costoAnterior: costo, costoNuevo: costo, precioVentaAnterior: precioActual, precioVentaNuevo: Number(p.precioVenta),
            precioPresentacionAnterior: x.precioActual, precioPresentacionNuevo: x.nuevoPrecio, motivo: motivoRegistro
          }, { transaction: t });
          presentacionesModificadas++;
          cambioProducto = true;
        }

        if (cambioProducto) modificados++;
      }

      return { totalAfectados: productos.length, modificados, presentacionesModificadas };
    });

    return res.json({
      ok: true,
      mensaje: `Precios actualizados con éxito en ${resultado.modificados} productos (${resultado.presentacionesModificadas} presentaciones).`,
      resultado
    });
  } catch (error) {
    console.error("Error al aplicar actualización masiva:", error);
    return res.status(error.status || 400).json({ ok: false, mensaje: error.message || "Error al aplicar actualización masiva." });
  }
};

/**
 * Consulta el historial de cambios de precios (solo Dueño / Admin)
 */
const consultarHistorialPrecios = async (req, res) => {
  try {
    const { productoId } = req.query;
    const where = { forrajeriaId: req.forrajeriaId };
    if (productoId) where.productoId = productoId;

    const historial = await HistorialPrecio.findAll({
      where,
      include: [
        { model: Producto, as: "producto", attributes: ["id", "codigo", "nombre"] }
      ],
      order: [["createdAt", "DESC"]],
      limit: 100
    });

    return res.json({
      ok: true,
      historial
    });
  } catch (error) {
    console.error("Error al consultar historial:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al consultar historial de precios." });
  }
};

module.exports = {
  simularActualizacionMasiva,
  aplicarActualizacionMasiva,
  consultarHistorialPrecios
};
