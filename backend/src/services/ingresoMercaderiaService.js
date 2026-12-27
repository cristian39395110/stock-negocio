// "Llegó mercadería" → Escanear y contar: suma al stock toda la lista junta, o nada si algo falla.
// Usa el mismo ingreso de siempre (productoComercialService.ajustar): stock, envases, costo promedio e historial.
const db = require('../config/database');
const { Forrajeria, Producto, PresentacionProducto, HistorialPrecio, Auditoria } = require('../models');
const { Op } = require('sequelize');
const D = require('./cantidadesService');
const comercial = require('./productoComercialService');
const id = v => { const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Producto inválido.'); return n; };

async function ingresar(tenant, usuario, body = {}) {
  const { clave, renglones } = body;
  if (typeof clave !== 'string' || !/^[0-9a-f-]{36}$/i.test(clave)) throw new Error('Falta la clave de la carga. Recargá la pantalla.');
  if (!Array.isArray(renglones) || !renglones.length) throw new Error('No hay productos para sumar al stock.');
  if (renglones.length > 300) throw new Error('Se pueden cargar hasta 300 productos por vez.');
  return db.transaction(async transaction => {
    // Con el negocio bloqueado, un doble toque de "Terminar" espera y después encuentra la carga ya hecha.
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    const previa = await Auditoria.findOne({ where: { forrajeriaId: tenant, accion: 'llego_mercaderia', detalles: { [Op.like]: `%${clave}%` } }, transaction });
    if (previa) return { repetido: true, productos: JSON.parse(previa.detalles).productos, precios: 0 };
    const vistos = new Set(), preciosVistos = new Map();
    let precios = 0;
    const detalle = [];
    for (const r of renglones) {
      const productoId = id(r.productoId), presentacionId = id(r.presentacionId), k = `${productoId}:${presentacionId}`;
      if (vistos.has(k)) throw new Error('Hay un producto repetido en la lista. Dejá un solo renglón.');
      vistos.add(k);
      const p = await Producto.findOne({ where: { id: productoId, forrajeriaId: tenant, activo: true }, transaction });
      if (!p) throw new Error('Un producto de la lista ya no existe. Sacalo y probá de nuevo.');
      if (!(D.quantity(r.cantidad) > 0n)) throw new Error(`Poné cuántos llegaron de ${p.nombre}.`);
      const conCosto = r.costoCompra !== undefined && r.costoCompra !== null && r.costoCompra !== '';
      if (conCosto && !(D.cost(r.costoCompra) > 0n)) throw new Error(`El costo de ${p.nombre} tiene que ser mayor que cero.`);
      const costoAntes = p.costo;
      const nuevo = await comercial.ajustar(tenant, usuario.id, productoId, {
        tipo: 'ingreso', presentacionId, cantidad: r.cantidad, motivo: 'Llegó mercadería', ...(conCosto ? { costoCompra: r.costoCompra } : {})
      }, transaction);
      for (const x of Array.isArray(r.precios) ? r.precios.slice(0, 30) : []) {
        const pr = await PresentacionProducto.findOne({ where: { id: id(x.presentacionId), productoId, forrajeriaId: tenant, activo: true }, transaction, lock: transaction.LOCK.UPDATE });
        if (!pr) throw new Error(`Una presentación de ${p.nombre} ya no existe. Volvé a escanearlo.`);
        const precio = D.fixed(D.money(x.precio), 2);
        if (!(D.money(precio) > 0n)) throw new Error(`El precio de venta de ${p.nombre} tiene que ser mayor que cero.`);
        if (preciosVistos.has(pr.id) && preciosVistos.get(pr.id) !== precio) throw new Error(`${p.nombre} está dos veces con precios de venta distintos. Dejá uno solo.`);
        preciosVistos.set(pr.id, precio);
        const anterior = pr.esBase ? nuevo.precioVenta : pr.precioVenta;
        if (D.money(anterior) === D.money(precio)) continue;
        await pr.update({ precioVenta: precio, modoPrecio: 'manual' }, { transaction });
        const baseAntes = nuevo.precioVenta;
        if (pr.esBase) await nuevo.update({ precioVenta: precio, modoCalculoPrecio: 'manual' }, { transaction, hooks: false });
        await HistorialPrecio.create({
          forrajeriaId: tenant, productoId, usuarioId: usuario.id, presentacionId: pr.id, tipoCambio: 'precio_venta',
          costoAnterior: costoAntes, costoNuevo: nuevo.costo, precioVentaAnterior: baseAntes, precioVentaNuevo: nuevo.precioVenta,
          precioPresentacionAnterior: anterior, precioPresentacionNuevo: precio, motivo: 'Llegó mercadería: cambió el costo'
        }, { transaction });
        precios++;
      }
      detalle.push({ productoId, presentacionId, cantidad: String(r.cantidad), costo: conCosto ? String(r.costoCompra) : null });
    }
    await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'llego_mercaderia', modulo: 'inventario', detalles: JSON.stringify({ clave, productos: detalle.length, renglones: detalle }) }, { transaction });
    return { repetido: false, productos: detalle.length, precios };
  });
}
module.exports = { ingresar };
