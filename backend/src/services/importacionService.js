const { Op } = require("sequelize");
const sequelize = require("../config/database");
const {
  Producto,
  Importacion,
  ImportacionDetalle,
  HistorialPrecio,
  StockMovimiento,
  PlantillaImportacion
} = require("../models");
const { calcularPrecioDesdeCosto, aplicarRedondeo } = require("./precioService");

/**
 * Normaliza textos para comparación y búsqueda difusa
 */
const normalizarTexto = (texto) => {
  if (!texto) return "";
  return String(texto)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * Calcula similitud simple basada en palabras compartidas (token overlap)
 */
const calcularSimilitud = (str1, str2) => {
  const tokens1 = new Set(normalizarTexto(str1).split(" ").filter((t) => t.length > 2));
  const tokens2 = new Set(normalizarTexto(str2).split(" ").filter((t) => t.length > 2));

  if (tokens1.size === 0 || tokens2.size === 0) return 0;

  let coincidencias = 0;
  for (const t of tokens1) {
    if (tokens2.has(t)) coincidencias++;
  }

  const union = new Set([...tokens1, ...tokens2]);
  return coincidencias / union.size;
};

/**
 * Limpia números monetarios con formatos $ 1.250,50 o 1250.50
 */
const parsearMonto = (valor) => {
  if (valor === undefined || valor === null || valor === "") return 0;
  if (typeof valor === "number") return valor;

  let str = String(valor).trim().replace(/[$\s]/g, "");

  // Si tiene punto de miles y coma decimal (estilo argentino: 10.000,50)
  if (str.includes(".") && str.includes(",")) {
    str = str.replace(/\./g, "").replace(",", ".");
  } else if (str.includes(",")) {
    str = str.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
    str = str.replace(/\./g, '');
  }

  const num = Number(str);
  return Number.isFinite(num) ? num : NaN;
};

/**
 * Genera la Vista Previa (Simulación sin guardar en base de datos)
 */
const simularImportacion = async (forrajeriaId, filasArchivo, configuracion) => {
  const {
    mapeo = {}, // { "COL_EXCEL": "nombre" | "codigo" | "costo" | "precioVenta" | ... }
    tipoAccion = "importar_nuevos_y_actualizar", // "cargar_nuevos", "actualizar_existentes", "importar_nuevos_y_actualizar"
    tipoPrecioArchivo = "costo", // "costo", "precio_venta"
    modoCalculo = "recargo", // "directo", "recargo", "margen"
    porcentajeRegla = 40,
    redondeoTipo = "sin_redondeo",
    redondeoDireccion = "cercano",
    incluyeImpuestos = false
  } = configuracion;

  // Obtener todos los productos existentes de ESTA forrajería (Aislamiento estricto)
  const productosExistentes = await Producto.findAll({
    where: { forrajeriaId, activo: true }
  });

  const mapaPorCodigo = new Map();
  productosExistentes.forEach((prod) => {
    if (prod.codigo) {
      mapaPorCodigo.set(String(prod.codigo).trim().toLowerCase(), prod);
    }
  });
  const codigosExtra=await require('../models').CodigoProducto.findAll({where:{forrajeriaId},include:[{model:require('../models').PresentacionProducto,as:'presentacion'}]});
  const productosPorId=new Map(productosExistentes.map(p=>[p.id,p]));
  for(const c of codigosExtra)if(productosPorId.has(c.productoId))mapaPorCodigo.set(c.codigo.toLowerCase(),productosPorId.get(c.productoId));

  const filasProcesadas = [];
  const codigosEnArchivo = new Set();
  const codigosDuplicadosEnArchivo = new Set();

  let productosCreadosCount = 0;
  let productosActualizadosCount = 0;
  let productosSinCoincidenciaCount = 0;
  let filasConErrorCount = 0;
  let totalCambiosCosto = 0;
  let totalCambiosPrecioVenta = 0;

  // Invertir mapeo para acceso rápido: { "nombre": "COL_EXCEL", "costo": "COL_COSTO", ... }
  const campoAColumna = {};
  for (const [col, campo] of Object.entries(mapeo)) {
    if (campo && campo !== "ignorar") {
      campoAColumna[campo] = col;
    }
  }
  const campoPrecio = tipoPrecioArchivo === 'costo' ? 'costo' : 'precioVenta';
  if(!campoAColumna.costo&&campoAColumna.costoEnvase)campoAColumna.costo=campoAColumna.costoEnvase;
  if(!campoAColumna.precioVenta&&(campoAColumna.precioKilo||campoAColumna.precioLitro||campoAColumna.precioUnidad))campoAColumna.precioVenta=campoAColumna.precioKilo||campoAColumna.precioLitro||campoAColumna.precioUnidad;
  if (!campoAColumna[campoPrecio]) throw new Error('Asigná la columna del precio de costo o de venta antes de continuar.');

  for (let i = 0; i < filasArchivo.length; i++) {
    const fila = filasArchivo[i];
    const nroFila = fila._numeroFila || i + 1;

    const nombre = String(fila[campoAColumna.nombre] || "").trim();
    const codigoRaw = fila[campoAColumna.codigo];
    const codigo = codigoRaw !== undefined && codigoRaw !== null ? String(codigoRaw).trim() : "";
    const marca = String(fila[campoAColumna.marca] || "").trim();
    const categoria = String(fila[campoAColumna.categoria] || "General").trim();
    const unidadVenta = String(fila[campoAColumna.unidad] || "unidad").trim();
    const stockRaw = fila[campoAColumna.stock];
    let stock = stockRaw !== undefined ? parsearMonto(stockRaw) : null;
    let comercial=null,errorComercial=null;
    try{comercial=require('./importacionPresentacionesService').preparar(fila,campoAColumna,configuracion,parsearMonto);if(comercial?.stockInicial!==null&&comercial)stock=Number(comercial.stockInicial);}catch(e){errorComercial=e.message;}

    let montoLeido = 0;
    if (tipoPrecioArchivo === "costo") {
      montoLeido = parsearMonto(fila[campoAColumna.costo]);
      if(comercial?.costosPorEnvase){try{const D=require('./cantidadesService');montoLeido=Number(D.fixed(D.round(D.cost(montoLeido)*1000n,D.quantity(comercial.contenidoEnvase)),4));}catch(e){errorComercial=e.message;}}
    } else {
      montoLeido = parsearMonto(fila[campoAColumna.precioVenta]);
    }

    // Validar duplicado dentro del archivo importado
    let esDuplicadoEnArchivo = false;
    if (codigo) {
      const codLower = codigo.toLowerCase();
      if (codigosEnArchivo.has(codLower)) {
        codigosDuplicadosEnArchivo.add(codigo);
        esDuplicadoEnArchivo = true;
      } else {
        codigosEnArchivo.add(codLower);
      }
    }

    if (!nombre && !codigo) {
      filasConErrorCount++;
      filasProcesadas.push({
        numeroFila: nroFila,
        codigo,
        nombre: "(Fila vacía o sin identificación)",
        estado: "error",
        mensajeError: "Fila sin nombre ni código de barras identificable"
      });
      continue;
    }

    // Buscar coincidencia exacta por código
    let productoEncontrado = null;
    if (codigo) {
      productoEncontrado = mapaPorCodigo.get(codigo.toLowerCase());
    }
    if(!comercial&&codigosExtra.some(c=>c.codigo.toLowerCase()===codigo.toLowerCase()&&Number(c.presentacion.factor)!==1))errorComercial='El código corresponde a un envase: completá su contenido y la columna de costo / precio por unidad base.';

    let sugerenciaCoincidencia = null;

    // Si no hubo coincidencia por código, evaluar coincidencia difusa por nombre y marca
    if (!productoEncontrado && nombre) {
      let mejorScore = 0;
      let mejorCandidato = null;

      for (const prod of productosExistentes) {
        const score = calcularSimilitud(prod.nombre, nombre);
        if (score > mejorScore && score >= 0.70) {
          mejorScore = score;
          mejorCandidato = prod;
        }
      }

      if (mejorCandidato) {
        sugerenciaCoincidencia = {
          productoId: mejorCandidato.id,
          codigo: mejorCandidato.codigo,
          nombre: mejorCandidato.nombre,
          marca: mejorCandidato.marca,
          score: Math.round(mejorScore * 100),
          requiereConfirmacion: true
        };
      }
    }

    // Calcular valores nuevos
    let nuevoCosto = 0;
    let nuevoPrecioVenta = 0;

    if (tipoPrecioArchivo === "costo") {
      nuevoCosto = montoLeido;
      if (configuracion.actualizarSoloCostos) {
        nuevoPrecioVenta = productoEncontrado ? Number(productoEncontrado.precioVenta) : 0;
      } else if (modoCalculo === "directo") {
        nuevoPrecioVenta = nuevoCosto;
      } else {
        nuevoPrecioVenta = calcularPrecioDesdeCosto(
          nuevoCosto,
          modoCalculo,
          porcentajeRegla,
          redondeoTipo === "sin_redondeo" ? 0 : parseInt(redondeoTipo, 10),
          redondeoDireccion
        );
      }
    } else {
      // Archivo contiene precio de venta
      nuevoPrecioVenta = montoLeido;
      nuevoCosto = productoEncontrado ? productoEncontrado.costo : 0;
    }
    const columnaPrecioBase=campoAColumna.precioUnidad||campoAColumna.precioKilo||campoAColumna.precioLitro;
    if(columnaPrecioBase&&!configuracion.actualizarSoloCostos)nuevoPrecioVenta=parsearMonto(fila[columnaPrecioBase]);

    // Determinar acción según el modo seleccionado
    let accionFila = "crear";
    let mensajeError = null;

    if (productoEncontrado) {
      if (tipoAccion === "cargar_nuevos") {
        accionFila = "ignorado";
      } else {
        accionFila = "actualizar";
        productosActualizadosCount++;
        if (Number(productoEncontrado.costo) !== nuevoCosto) totalCambiosCosto++;
        if (Number(productoEncontrado.precioVenta) !== nuevoPrecioVenta) totalCambiosPrecioVenta++;
      }
    } else {
      // Producto nuevo
      if (tipoAccion === "actualizar_existentes") {
        accionFila = "sin_coincidencia";
        productosSinCoincidenciaCount++;
      } else {
        accionFila = "crear";
        productosCreadosCount++;
      }
    }

    if (esDuplicadoEnArchivo) {
      accionFila = 'error';
      mensajeError = "Código duplicado en este mismo archivo";
    }
    if (!Number.isFinite(montoLeido) || montoLeido < 0 || (stock !== null && (!Number.isFinite(stock) || stock < 0))) {
      accionFila='error';mensajeError='Precio o stock inválido en el archivo.';filasConErrorCount++;
    }
    if(errorComercial){accionFila='error';mensajeError=errorComercial;filasConErrorCount++;}
    if(!Number.isFinite(Number(nuevoPrecioVenta))||Number(nuevoPrecioVenta)<0){accionFila='error';mensajeError='Precio por unidad base inválido.';}
    if(!productoEncontrado&&comercial?.controlEnvases&&stock!==null&&comercial.cantidadComprada===null){accionFila='error';mensajeError='Mapeá la cantidad de envases comprados para clasificar los cerrados.';}
    if(productoEncontrado&&comercial){
      // El importador no reinterpreta inventario existente ni registra compras implícitas.
      if(comercial.unidadBase!==(productoEncontrado.unidadBase||productoEncontrado.unidadVenta)){accionFila='error';mensajeError='La unidad base no coincide con el producto existente.';}
      if(comercial.cantidadComprada!==null){accionFila='error';mensajeError='Registrá esta compra desde Ingreso de mercadería para calcular costo promedio y envases.';}
    }

    filasProcesadas.push({
      numeroFila: nroFila,
      codigo,
      nombre,
      marca,
      categoria,
      configuracionComercial:comercial,
      unidadVenta,
      stock,
      costoAnterior: productoEncontrado ? Number(productoEncontrado.costo) : null,
      costoNuevo: nuevoCosto,
      precioVentaAnterior: productoEncontrado ? Number(productoEncontrado.precioVenta) : null,
      precioVentaNuevo: nuevoPrecioVenta,
      productoExistenteId: productoEncontrado ? productoEncontrado.id : null,
      sugerenciaCoincidencia,
      accion: accionFila,
      esDuplicado: esDuplicadoEnArchivo,
      mensajeError
    });
  }

  return {
    resumen: {
      totalFilas: filasArchivo.length,
      productosNuevos: productosCreadosCount,
      productosEncontrados: productosActualizadosCount,
      productosSinCoincidencia: productosSinCoincidenciaCount,
      filasConErrores: filasConErrorCount,
      codigosDuplicadosEnArchivo: Array.from(codigosDuplicadosEnArchivo),
      cambiosCosto: totalCambiosCosto,
      cambiosPrecioVenta: totalCambiosPrecioVenta
    },
    filas: filasProcesadas
  };
};

/**
 * Ejecuta la importación y aplica cambios reales tras la confirmación obligatoria
 */
const ejecutarImportacion = async (forrajeriaId, usuarioId, datosConfirmados, configuracion) => {
  const {
    proveedorId = null,
    nombreArchivo = "importacion.xlsx",
    formato = "excel",
    tipoAccion = "importar_nuevos_y_actualizar",
    tipoPrecioArchivo = "costo",
    modoCalculo = "recargo",
    porcentajeRegla = 40,
    redondeoTipo = "sin_redondeo",
    redondeoDireccion = "cercano",
    filas = []
  } = configuracion;

  return await sequelize.transaction(async (t) => {
    await require('../models').Forrajeria.findByPk(forrajeriaId,{transaction:t,lock:t.LOCK.UPDATE});
    if (proveedorId && !await require('../models').Proveedor.findOne({where:{id:proveedorId,forrajeriaId},transaction:t})) throw new Error('El proveedor no pertenece a esta forrajería.');
    // 1. Crear cabecera de Importacion
    const importacion = await Importacion.create(
      {
        forrajeriaId,
        usuarioId,
        proveedorId,
        nombreArchivo,
        formato,
        tipoAccion,
        tipoPrecioArchivo,
        modoCalculo,
        porcentajeRegla,
        redondeoTipo,
        redondeoDireccion,
        totalFilas: filas.length,
        productosCreados: 0,
        productosActualizados: 0,
        productosSinCoincidencia: 0,
        filasConError: 0,
        estado: "procesada"
      },
      { transaction: t }
    );

    let creados = 0;
    let actualizados = 0;
    let sinCoincidencia = 0;
    let errores = 0;

    for (const item of filas) {
      // El dueño destildó "Aplicar" en la vista previa: este renglón no se toca.
      if (item.omitida === true) continue;
      const nroFila = item.numeroFila || item._numeroFila || 1;
      const txFila=await sequelize.transaction({transaction:t});
      const anteriores={creados,actualizados,sinCoincidencia};
      try {
        if(item.accion==='error')throw new Error(item.mensajeError||'Fila con errores.');
        if (item.sugerenciaConfirmada && item.sugerenciaCoincidencia?.productoId && tipoAccion !== 'cargar_nuevos' && !item.esDuplicado && !item.mensajeError) item.accion='actualizar';
        if (item.accion === "crear") {
          const nuevoProducto = await Producto.create(
            {
              forrajeriaId,
              codigo: item.codigo || null,
              nombre: item.nombre,
              marca: item.marca || "",
              categoria: item.categoria || "General",
              proveedorId,
              unidadVenta: item.unidadVenta || "unidad",
              costo: item.costoNuevo || 0,
              precioVenta: item.precioVentaNuevo || 0,
              porcentajeGanancia: porcentajeRegla || 30,
              modoCalculoPrecio: "manual",
              stock: item.stock !== null && item.stock !== undefined ? item.stock : 0,
              activo: true
            },
            { transaction: txFila }
          );

          creados++;
          await require('./importacionPresentacionesService').crear(nuevoProducto,item.configuracionComercial,txFila);

          await ImportacionDetalle.create(
            {
              forrajeriaId,
              importacionId: importacion.id,
              productoId: nuevoProducto.id,
              filaNumero: nroFila,
              codigo: item.codigo,
              nombre: item.nombre,
              marca: item.marca,
              categoria: item.categoria,
              costoAnterior: null,
              costoNuevo: item.costoNuevo,
              precioVentaAnterior: null,
              precioVentaNuevo: item.precioVentaNuevo,
              stockAnterior: null,
              stockNuevo: nuevoProducto.stock,
              estadoFila: "creado",
              puedeRevertir: true
            },
            { transaction: txFila }
          );

          // Registrar historial de precios inicial
          await HistorialPrecio.create(
            {
              forrajeriaId,
              productoId: nuevoProducto.id,
              usuarioId,
              importacionId: importacion.id,
              tipoCambio: "ambos",
              costoAnterior: 0,
              costoNuevo: item.costoNuevo,
              precioVentaAnterior: 0,
              precioVentaNuevo: item.precioVentaNuevo,
              motivo: `Alta por importación de archivo ${nombreArchivo}`
            },
            { transaction: txFila }
          );

          if (item.stock && item.stock > 0) {
            await StockMovimiento.create(
              {
                forrajeriaId,
                productoId: nuevoProducto.id,
                usuarioId,
                tipo: "importacion",
                cantidad: item.stock,
                stockAnterior: 0,
                stockNuevo: item.stock,
                motivo: `Carga inicial por importación ${nombreArchivo}`,
                referenciaId: importacion.id
              },
              { transaction: txFila }
            );
          }
        } else if (item.accion === "actualizar") {
          // Determinar ID del producto objetivo: directo o confirmación de sugerencia
          const targetId = item.productoExistenteId || (item.sugerenciaConfirmada ? item.sugerenciaCoincidencia?.productoId : null);

          if (!targetId) {
            sinCoincidencia++;
            continue;
          }

          const producto = await Producto.findOne({
            where: { id: targetId, forrajeriaId },
            transaction: txFila,
            lock:t.LOCK.UPDATE
          });

          if (!producto) {
            errores++;
            continue;
          }

          const costoAnt = Number(producto.costo);
          const precioAnt = Number(producto.precioVenta);
          const stockAnt = Number(producto.stock);
          const presentacionesCambio=[];
          if(producto.controlEnvases&&item.stock!==null&&item.stock!==undefined)throw new Error('El stock de envases se modifica desde Ingreso / ajuste físico.');
          await require('./productoComercialService').asegurarBase(producto,t);
          if (item.productoExistenteId && item.costoAnterior !== undefined && item.precioVentaAnterior !== undefined && (Number(item.costoAnterior)!==costoAnt || Number(item.precioVentaAnterior)!==precioAnt)) throw new Error('El producto cambió después de la vista previa.');

          producto.modoCalculoPrecio = 'manual';
          if (tipoPrecioArchivo === "precio_venta") {
            producto.modoCalculoPrecio = "manual";
            producto.precioVenta = item.precioVentaNuevo !== undefined ? item.precioVentaNuevo : producto.precioVenta;
          } else {
            producto.costo = item.costoNuevo !== undefined ? item.costoNuevo : producto.costo;
            producto.precioVenta = item.precioVentaNuevo !== undefined ? item.precioVentaNuevo : producto.precioVenta;
          }

          if (item.stock !== null && item.stock !== undefined) {
            producto.stock = item.stock;
            if (Number(item.stock)!==stockAnt) await StockMovimiento.create({forrajeriaId,productoId:producto.id,usuarioId,tipo:'importacion',cantidad:Math.abs(Number(item.stock)-stockAnt),stockAnterior:stockAnt,stockNuevo:Number(item.stock),motivo:`Stock desde importación ${nombreArchivo}`,referenciaId:importacion.id},{transaction:txFila});
          }
          await producto.save({ transaction: txFila });
          if(item.configuracionComercial?.precioEnvase!==null&&item.configuracionComercial){
            const c=item.configuracionComercial;
            const opciones=await require('../models').PresentacionProducto.findAll({where:{forrajeriaId,productoId:producto.id,factor:c.contenidoEnvase,activo:true},transaction:txFila});
            if(opciones.length!==1)throw new Error('La presentación del envase no se identifica de forma única. Completala desde Productos.');
            const pr=opciones[0],antes=pr.precioVenta;await pr.update({precioVenta:c.precioEnvase},{transaction:txFila});
            presentacionesCambio.push({id:pr.id,anterior:antes,nuevo:pr.precioVenta});
            await HistorialPrecio.create({forrajeriaId,productoId:producto.id,usuarioId,importacionId:importacion.id,presentacionId:pr.id,tipoCambio:'precio_venta',costoAnterior:producto.costo,costoNuevo:producto.costo,precioVentaAnterior:producto.precioVenta,precioVentaNuevo:producto.precioVenta,precioPresentacionAnterior:antes,precioPresentacionNuevo:pr.precioVenta,motivo:'Precio de presentación importado'},{transaction:txFila});
          }

          actualizados++;

          await ImportacionDetalle.create(
            {
              forrajeriaId,
              importacionId: importacion.id,
              productoId: producto.id,
              filaNumero: nroFila,
              codigo: item.codigo,
              nombre: item.nombre,
              marca: item.marca,
              categoria: item.categoria,
              costoAnterior: costoAnt,
              costoNuevo: item.costoNuevo,
              precioVentaAnterior: precioAnt,
              precioVentaNuevo: item.precioVentaNuevo,
              stockAnterior: stockAnt,
              stockNuevo: item.stock !== null && item.stock !== undefined ? item.stock : Number(producto.stock),
              estadoFila: "actualizado",
              presentacionesCambio,
              puedeRevertir: true
            },
            { transaction: txFila }
          );

          await HistorialPrecio.create(
            {
              forrajeriaId,
              productoId: producto.id,
              usuarioId,
              importacionId: importacion.id,
              tipoCambio: tipoPrecioArchivo === "costo" ? "ambos" : "precio_venta",
              costoAnterior: costoAnt,
              costoNuevo: item.costoNuevo,
              precioVentaAnterior: precioAnt,
              precioVentaNuevo: item.precioVentaNuevo,
              motivo: `Actualización por importación ${nombreArchivo}`
            },
            { transaction: txFila }
          );
        } else if (item.accion === "sin_coincidencia") {
          sinCoincidencia++;
          await ImportacionDetalle.create(
            {
              forrajeriaId,
              importacionId: importacion.id,
              filaNumero: nroFila,
              codigo: item.codigo,
              nombre: item.nombre,
              estadoFila: "sin_coincidencia",
              mensajeError: "Producto no existente en catálogo",
              puedeRevertir: false
            },
            { transaction: txFila }
          );
        }
      } catch (errFila) {
        await txFila.rollback();
        creados=anteriores.creados;actualizados=anteriores.actualizados;sinCoincidencia=anteriores.sinCoincidencia;
        await ImportacionDetalle.create({forrajeriaId,importacionId:importacion.id,filaNumero:nroFila,codigo:item.codigo,nombre:item.nombre||'(Sin nombre)',estadoFila:'error',mensajeError:errFila.message,puedeRevertir:false},{transaction:t});
        errores++;
        console.error("Error al procesar fila de importación:", errFila);
      } finally {if(!txFila.finished)await txFila.commit();}
    }

    importacion.productosCreados = creados;
    importacion.productosActualizados = actualizados;
    importacion.productosSinCoincidencia = sinCoincidencia;
    importacion.filasConError = errores;
    await importacion.save({ transaction: t });

    return importacion;
  });
};

/**
 * Reversión de precios de una importación.
 * Restaura los precios anteriores sin alterar ventas históricas ni movimientos de stock.
 */
const revertirImportacion = async (forrajeriaId, usuarioId, importacionId) => {
  return await sequelize.transaction(async (t) => {
    const importacion = await Importacion.findOne({
      where: { id: importacionId, forrajeriaId },
      include: [{ model: ImportacionDetalle, as: "detalles" }],
      transaction: t
    });

    if (!importacion) {
      throw new Error("Importación no encontrada.");
    }

    if (importacion.estado === "revertida") {
      throw new Error("Esta importación ya ha sido revertida previamente.");
    }

    let productosRevertidos = 0;

    for (const detalle of importacion.detalles) {
      if (!detalle.productoId || detalle.estadoFila !== "actualizado") {
        continue;
      }

      // Verificar que no existan modificaciones de precio posteriores en conflicto
      const cambioPosterior = await HistorialPrecio.findOne({
        where: {
          forrajeriaId,
          productoId: detalle.productoId,
          [Op.or]:[{importacionId:{[Op.ne]:importacion.id}},{importacionId:null}],
          createdAt: {
            [Op.gt]: importacion.createdAt
          }
        },
        transaction: t
      });

      if (cambioPosterior) {
        // Hay un cambio posterior que entra en conflicto; no sobreescribir este producto
        continue;
      }

      const producto = await Producto.findOne({
        where: { id: detalle.productoId, forrajeriaId },
        transaction: t
      });

      if (producto && detalle.precioVentaAnterior !== null) {
        const cambios=detalle.presentacionesCambio||[],presentaciones=[];let conflicto=false;
        for(const cambio of cambios){const pr=await require('../models').PresentacionProducto.findOne({where:{id:cambio.id,productoId:producto.id,forrajeriaId},transaction:t,lock:t.LOCK.UPDATE});if(!pr||Number(pr.precioVenta)!==Number(cambio.nuevo)){conflicto=true;break;}presentaciones.push({pr,cambio});}
        if(conflicto)continue;
        for(const {pr,cambio} of presentaciones){await pr.update({precioVenta:cambio.anterior},{transaction:t});await HistorialPrecio.create({forrajeriaId,productoId:producto.id,usuarioId,importacionId:importacion.id,presentacionId:pr.id,tipoCambio:'precio_venta',costoAnterior:producto.costo,costoNuevo:producto.costo,precioVentaAnterior:producto.precioVenta,precioVentaNuevo:producto.precioVenta,precioPresentacionAnterior:cambio.nuevo,precioPresentacionNuevo:cambio.anterior,motivo:'Reversión de precio de presentación'},{transaction:t});}
        const costoActual = producto.costo;
        const precioActual = producto.precioVenta;

        producto.costo = detalle.costoAnterior !== null ? detalle.costoAnterior : producto.costo;
        producto.modoCalculoPrecio = "manual";
        producto.precioVenta = detalle.precioVentaAnterior;
        await producto.save({ transaction: t });

        // Registrar en historial el rollback
        await HistorialPrecio.create(
          {
            forrajeriaId,
            productoId: producto.id,
            usuarioId,
            importacionId: importacion.id,
            tipoCambio: "ambos",
            costoAnterior: costoActual,
            costoNuevo: producto.costo,
            precioVentaAnterior: precioActual,
            precioVentaNuevo: producto.precioVenta,
            motivo: `Reversión de importación #${importacion.id} (${importacion.nombreArchivo})`
          },
          { transaction: t }
        );

        productosRevertidos++;
      }
    }

    importacion.estado = "revertida";
    importacion.revertidaPorUsuarioId = usuarioId;
    importacion.fechaReversion = new Date();
    await importacion.save({ transaction: t });

    return {
      importacionId: importacion.id,
      estado: "revertida",
      productosRevertidos
    };
  });
};

module.exports = {
  simularImportacion,
  ejecutarImportacion,
  revertirImportacion
};
