// Carnicería. Tres formas de trabajar:
//  - junto:   entra la media res menos la merma a un solo producto; cada corte es una forma de venta con su precio.
//  - partes:  la media res queda colgada; cada corte se pesa al sacarlo y recién ahí entra a su propio stock.
//  - directo: compra los cortes sueltos ("Llegó mercadería" de siempre).
// Todo el stock pasa por productoComercialService.ajustar. Las respuestas con plata llevan "costo" o "ganancia" en el
// nombre para que nunca le lleguen al vendedor.
const { QueryTypes, Op } = require('sequelize');
const db = require('../config/database');
const { Forrajeria, Producto, PresentacionProducto, HistorialPrecio, Auditoria, CarniceriaConfig, MediaRes, MediaResCorte } = require('../models');
const D = require('./cantidadesService');
const comercial = require('./productoComercialService');
const { resolverPeriodo, utcSQL } = require('./periodoReportesService');
const { CATEGORIA_CARNE_JUNTA, CATEGORIA_CORTES } = require('../config/rubros');

const MODOS = ['junto', 'partes', 'directo'];
const error = m => { throw new Error(m); };
const claveValida = v => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : error('Falta la clave de la carga. Recargá la pantalla.'));
const kilosDe = (v, texto) => { let q; try { q = D.quantity(v); } catch { error(`${texto}: poné los kilos con números, por ejemplo 12,5.`); } return q; };
const bloquear = (tenant, transaction) => Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
const auditar = (tenant, usuario, accion, detalles, transaction) => Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion, modulo: 'carniceria', detalles: JSON.stringify(detalles) }, { transaction });
const conBloqueo = (tenant, fn) => db.transaction(async t => { await bloquear(tenant, t); return fn(t); });

async function configDe(tenant, transaction, exigir) {
  const c = await CarniceriaConfig.findOne({ where: { forrajeriaId: tenant }, transaction });
  if (exigir && c?.modo !== exigir) error('Esta acción no corresponde a la forma de trabajo elegida. Recargá la pantalla.');
  return c;
}
const productoJunto = (tenant, config, transaction) => (config?.productoId ? Producto.findOne({ where: { id: config.productoId, forrajeriaId: tenant, activo: true }, transaction }) : null);
const whereCortes = tenant => ({ forrajeriaId: tenant, activo: true, categoria: CATEGORIA_CORTES, unidadBase: 'kg', permiteDecimal: true, controlEnvases: false });

async function listarCortes(tenant, config, transaction) {
  if (config?.modo === 'junto') {
    const p = await productoJunto(tenant, config, transaction);
    if (!p) return [];
    const filas = await PresentacionProducto.findAll({ where: { forrajeriaId: tenant, productoId: p.id, activo: true }, order: [['nombre', 'ASC']], transaction });
    return filas.map(x => ({ id: x.id, productoId: p.id, nombre: x.nombre, precio: x.esBase ? p.precioVenta : x.precioVenta }));
  }
  const filas = await Producto.findAll({ where: whereCortes(tenant), order: [['nombre', 'ASC']], transaction });
  return filas.map(p => ({ id: p.id, productoId: p.id, nombre: p.nombre, precio: p.precioVenta, stock: p.stock }));
}

async function estado(tenant) {
  const config = await configDe(tenant);
  if (!config) return { modo: null, cortes: [], reses: [] };
  const cortes = await listarCortes(tenant, config), pool = config.modo === 'junto' ? await productoJunto(tenant, config) : null;
  const colgadas = await MediaRes.findAll({ where: { forrajeriaId: tenant, estado: 'colgada' }, order: [['id', 'ASC']] });
  const terminadas = await MediaRes.findAll({ where: { forrajeriaId: tenant, estado: 'terminada' }, order: [['id', 'DESC']], limit: 10 });
  const reses = [...colgadas, ...terminadas];
  const sacados = reses.length ? await MediaResCorte.findAll({ where: { forrajeriaId: tenant, mediaResId: reses.map(r => r.id) }, order: [['id', 'ASC']] }) : [];
  const nombres = new Map((await Producto.findAll({ where: { forrajeriaId: tenant, id: [...new Set(sacados.map(s => s.productoId))] }, attributes: ['id', 'nombre'] })).map(p => [p.id, p.nombre]));
  return {
    modo: config.modo, cortes, kilosCarne: pool ? pool.stock : null,
    reses: reses.map(r => {
      const porCorte = new Map(); let total = 0n;
      for (const s of sacados.filter(x => x.mediaResId === r.id)) {
        const q = D.quantity(s.kilos), a = porCorte.get(s.productoId) || { productoId: s.productoId, nombre: nombres.get(s.productoId) || 'Corte', q: 0n, costoReal: s.costoReal };
        a.q += q; total += q; porCorte.set(s.productoId, a);
      }
      const resto = D.quantity(r.kilos) - total;
      return {
        id: r.id, numero: r.numero, modo: r.modo, nombre: r.nombre, estado: r.estado, fecha: r.createdAt, kilos: r.kilos, costoPagado: r.costoPagado, merma: r.merma,
        cortado: r.modo === 'junto' ? D.fixed(D.quantity(r.kilos) - D.quantity(r.merma)) : D.fixed(total),
        resto: r.modo === 'junto' ? r.merma : D.fixed(resto),
        cortes: [...porCorte.values()].map(({ q, ...c }) => ({ ...c, kilos: D.fixed(q) }))
      };
    })
  };
}

const configurar = (tenant, usuario, { modo } = {}) => conBloqueo(tenant, async t => {
  if (!MODOS.includes(modo)) error('Elegí cómo compra la carne.');
  const c = await configDe(tenant, t);
  if (c?.modo === modo) return;
  if (await MediaRes.count({ where: { forrajeriaId: tenant, estado: 'colgada' }, transaction: t })) error('Todavía hay una media res sin terminar. Terminala antes de cambiar la forma de trabajar.');
  const pool = c ? await productoJunto(tenant, c, t) : null;
  if (c?.modo === 'junto' && pool && D.quantity(pool.stock) > 0n) error('Todavía queda carne cargada. Vendela o poné en cero los kilos antes de cambiar la forma de trabajar.');
  if (c) await c.update({ modo }, { transaction: t }); else await CarniceriaConfig.create({ forrajeriaId: tenant, modo }, { transaction: t });
  await auditar(tenant, usuario, 'carniceria_modo', { antes: c?.modo || null, ahora: modo }, t);
});

/** Agrega cortes nuevos y cambia nombre o precio de los que ya están. No borra ninguno. */
const guardarCortes = (tenant, usuario, { cortes } = {}) => conBloqueo(tenant, async t => {
  const config = await configDe(tenant, t);
  if (!config) error('Primero elegí cómo compra la carne.');
  if (!Array.isArray(cortes) || !cortes.length || cortes.length > 60) error('Poné al menos un corte con su precio.');
  const actuales = await listarCortes(tenant, config, t), vistos = new Set();
  const lista = cortes.map(c => {
    const nombre = String(c?.nombre || '').trim(); let precio;
    if (!nombre || nombre.length > 80) error('Cada corte tiene que tener un nombre de hasta 80 letras.');
    try { precio = D.money(c.precio); } catch { error(`Poné el precio por kilo de ${nombre} con números.`); }
    if (precio <= 0n) error(`Poné el precio por kilo de ${nombre}.`);
    if (vistos.has(nombre.toLowerCase())) error(`${nombre} está dos veces.`); vistos.add(nombre.toLowerCase());
    if (c.id != null && !actuales.some(a => a.id === Number(c.id))) error('Uno de los cortes ya no existe. Recargá la pantalla.');
    return { id: c.id == null ? null : Number(c.id), nombre, precio: D.fixed(precio, 2) };
  });
  for (const a of actuales) if (!lista.some(c => c.id === a.id) && vistos.has(a.nombre.toLowerCase())) error(`Ya tenés un corte que se llama ${a.nombre}.`);
  const historial = (p, antes, ahora, presentacionId) => HistorialPrecio.create({ forrajeriaId: tenant, productoId: p.id, usuarioId: usuario.id, presentacionId, tipoCambio: 'precio_venta', costoAnterior: p.costo, costoNuevo: p.costo, precioVentaAnterior: antes, precioVentaNuevo: ahora, precioPresentacionAnterior: antes, precioPresentacionNuevo: ahora, motivo: 'Cortes y precios' }, { transaction: t });
  const alta = (nombre, categoria, filas) => comercial.crear(tenant, usuario.id, {
    nombre, categoria, tipoComercial: 'bolsa', modoCarga: 'directo', cantidadDisponible: 0, costoCompra: 0, precioVenta: filas[0].precio,
    presentaciones: filas.map(f => ({ nombre: f.nombre, factor: 1, precioVenta: f.precio, permiteDecimal: true }))
  }, t);

  if (config.modo === 'junto') {
    let pool = await productoJunto(tenant, config, t);
    if (!pool) {
      if (lista.length > 30) error('Se pueden cargar hasta 30 cortes.');
      pool = await alta('Carne', CATEGORIA_CARNE_JUNTA, lista);
      return config.update({ productoId: pool.id }, { transaction: t });
    }
    if (actuales.length + lista.filter(c => !c.id).length > 30) error('Se pueden cargar hasta 30 cortes.');
    for (const c of lista) {
      if (!c.id) { await PresentacionProducto.create({ forrajeriaId: tenant, productoId: pool.id, nombre: c.nombre, factor: 1, precioVenta: c.precio, modoPrecio: 'manual', permiteDecimal: true }, { transaction: t }); continue; }
      const pr = await PresentacionProducto.findOne({ where: { id: c.id, productoId: pool.id, forrajeriaId: tenant }, transaction: t }), antes = actuales.find(a => a.id === c.id).precio;
      if (D.money(antes) !== D.money(c.precio)) await historial(pool, antes, c.precio, pr.id);
      await pr.update({ nombre: c.nombre, precioVenta: c.precio, modoPrecio: 'manual' }, { transaction: t });
      if (pr.esBase) await pool.update({ precioVenta: c.precio, modoCalculoPrecio: 'manual' }, { transaction: t, hooks: false });
    }
    return undefined;
  }
  for (const c of lista) {
    if (!c.id) { await alta(c.nombre, CATEGORIA_CORTES, [{ nombre: 'Kilo', precio: c.precio }]); continue; }
    const p = await Producto.findOne({ where: { id: c.id, ...whereCortes(tenant) }, transaction: t }), base = await comercial.asegurarBase(p, t);
    if (D.money(p.precioVenta) !== D.money(c.precio)) await historial(p, p.precioVenta, c.precio, base.id);
    await base.update({ precioVenta: c.precio, modoPrecio: 'manual' }, { transaction: t });
    await p.update({ nombre: c.nombre, precioVenta: c.precio, modoCalculoPrecio: 'manual' }, { transaction: t, hooks: false });
  }
  return undefined;
});

/** Llegó una media res. En "junto" la carne ya queda lista para vender; en "partes" queda colgada. */
const recibir = (tenant, usuario, body = {}) => conBloqueo(tenant, async t => {
  const clave = claveValida(body.clave), config = await configDe(tenant, t);
  if (!['junto', 'partes'].includes(config?.modo)) error('Para cargar una media res elegí primero esa forma de trabajar.');
  const previa = await MediaRes.findOne({ where: { forrajeriaId: tenant, clave }, transaction: t });
  if (previa) return { repetido: true, numero: previa.numero };
  const kilos = kilosDe(body.kilos, 'Kilos'), merma = kilosDe(body.merma, 'Merma'); let pago;
  try { pago = D.money(body.costoPagado); } catch { error('Poné cuánto pagaste, con números.'); }
  if (kilos <= 0n || kilos > 5000000n) error('Poné los kilos que pesó (hasta 5.000).');
  if (merma >= kilos) error('La merma tiene que ser menor que los kilos.');
  if (pago <= 0n) error('Poné cuánto pagaste.');
  const nombre = config.modo === 'partes' ? String(body.nombre || '').trim().slice(0, 60) || 'Media res' : 'Media res';
  const numero = (await MediaRes.max('numero', { where: { forrajeriaId: tenant }, transaction: t }) || 0) + 1;
  if (config.modo === 'junto') {
    const pool = await productoJunto(tenant, config, t);
    if (!pool) error('Primero cargá los cortes y sus precios.');
    const utiles = kilos - merma;
    await comercial.ajustar(tenant, usuario.id, pool.id, { tipo: 'ingreso', cantidad: D.fixed(utiles), costoCompra: D.fixed(D.round(pago * 100000n, utiles), 4), motivo: `Media res ${numero}` }, t);
  }
  await MediaRes.create({ forrajeriaId: tenant, numero, modo: config.modo, nombre, kilos: D.fixed(kilos), costoPagado: D.fixed(pago, 2), merma: D.fixed(merma), estado: config.modo === 'junto' ? 'terminada' : 'colgada', terminadaEn: config.modo === 'junto' ? new Date() : null, usuarioId: usuario.id, clave }, { transaction: t });
  await auditar(tenant, usuario, 'carniceria_llego', { numero, nombre, kilos: D.fixed(kilos), merma: D.fixed(merma), costoPagado: D.fixed(pago, 2) }, t);
  return { repetido: false, numero };
});

/**
 * Costo aproximado de un corte mientras la media res no se terminó: se reparte según lo que vale cada corte, con el
 * rinde de la última terminada del mismo tipo. Si es la primera, lo pagado dividido los kilos sin la merma calculada.
 */
async function costoAproximado(tenant, res, producto, t) {
  const parejo = Number(res.costoPagado) / (Number(res.kilos) - Number(res.merma));
  const ultima = await MediaRes.findOne({ where: { forrajeriaId: tenant, modo: 'partes', estado: 'terminada', nombre: res.nombre }, order: [['terminadaEn', 'DESC'], ['id', 'DESC']], transaction: t });
  if (!ultima) return parejo;
  const filas = await MediaResCorte.findAll({ where: { forrajeriaId: tenant, mediaResId: ultima.id }, transaction: t });
  const precios = new Map((await Producto.findAll({ where: { forrajeriaId: tenant, id: filas.map(f => f.productoId) }, attributes: ['id', 'precioVenta'], transaction: t })).map(p => [p.id, Number(p.precioVenta)]));
  const venta = filas.reduce((s, f) => s + Number(f.kilos) * (precios.get(f.productoId) || 0), 0);
  const costo = Number(producto.precioVenta) * (Number(res.costoPagado) / Number(res.kilos)) * Number(ultima.kilos) / venta;
  return Number.isFinite(costo) && costo > 0 ? costo : parejo;
}

/** Saca un corte de la media res colgada, ya pesado: recién ahora entra al stock y se puede vender. */
const sacarCorte = (tenant, usuario, body = {}) => conBloqueo(tenant, async t => {
  const clave = claveValida(body.clave);
  if (await MediaResCorte.findOne({ where: { forrajeriaId: tenant, clave }, transaction: t })) return { repetido: true };
  await configDe(tenant, t, 'partes');
  const res = await MediaRes.findOne({ where: { id: Number(body.mediaResId) || 0, forrajeriaId: tenant, estado: 'colgada' }, transaction: t });
  if (!res) error('Esa media res ya está terminada. Recargá la pantalla.');
  const p = await Producto.findOne({ where: { id: Number(body.productoId) || 0, ...whereCortes(tenant) }, transaction: t });
  if (!p) error('Elegí el corte.');
  const q = kilosDe(body.kilos, p.nombre);
  if (q <= 0n) error(`Poné cuántos kilos pesó ${p.nombre}.`);
  const sacado = D.quantity(await MediaResCorte.sum('kilos', { where: { forrajeriaId: tenant, mediaResId: res.id }, transaction: t }) || 0), resto = D.quantity(res.kilos) - sacado;
  if (q > resto) error(`De esa media res quedan ${Number(D.fixed(resto)).toLocaleString('es-AR')} kg colgados y pusiste ${Number(D.fixed(q)).toLocaleString('es-AR')}.`);
  const costoKilo = (await costoAproximado(tenant, res, p, t)).toFixed(4);
  await comercial.ajustar(tenant, usuario.id, p.id, { tipo: 'ingreso', cantidad: D.fixed(q), costoCompra: costoKilo, motivo: `${res.nombre} ${res.numero}: se sacó ${p.nombre}`.slice(0, 255) }, t);
  await MediaResCorte.create({ forrajeriaId: tenant, mediaResId: res.id, productoId: p.id, kilos: D.fixed(q), costoKilo, usuarioId: usuario.id, clave }, { transaction: t });
  await auditar(tenant, usuario, 'carniceria_corte', { mediaRes: res.numero, corte: p.nombre, kilos: D.fixed(q) }, t);
  return { repetido: false, corte: p.nombre, kilos: D.fixed(q) };
});

/**
 * Terminó la media res: lo que falta para llegar al peso es la merma. Lo pagado se reparte entre los cortes según lo que
 * vale cada uno. Lo que sigue en stock toma el costo real; la diferencia de lo ya vendido queda en ajusteCosto (las
 * ventas guardadas no se tocan).
 */
const terminar = (tenant, usuario, id) => conBloqueo(tenant, async t => {
  const res = await MediaRes.findOne({ where: { id: Number(id) || 0, forrajeriaId: tenant, modo: 'partes' }, transaction: t });
  if (!res) error('No encontré esa media res.');
  if (res.estado === 'terminada') return { repetido: true };
  const filas = await MediaResCorte.findAll({ where: { forrajeriaId: tenant, mediaResId: res.id }, transaction: t });
  if (!filas.length) error('Todavía no sacaste ningún corte de esta media res.');
  const productos = new Map((await Producto.findAll({ where: { forrajeriaId: tenant, id: filas.map(f => f.productoId) }, transaction: t, lock: t.LOCK.UPDATE })).map(p => [p.id, p]));
  const pagado = Number(res.costoPagado), venta = filas.reduce((s, f) => s + Number(f.kilos) * Number(productos.get(f.productoId).precioVenta), 0);
  let ajuste = 0; const kilos = filas.reduce((s, f) => s + Number(f.kilos), 0);
  for (const p of productos.values()) {
    const suyas = filas.filter(f => f.productoId === p.id), kg = suyas.reduce((s, f) => s + Number(f.kilos), 0);
    const real = venta > 0 ? Number(p.precioVenta) * pagado / venta : pagado / kilos;
    const diferencia = suyas.reduce((s, f) => s + Number(f.kilos) * (real - Number(f.costoKilo)), 0);
    const stock = Number(p.stock), quedan = Math.min(stock, kg);
    let enStock = 0;
    if (quedan > 0) {
      const antes = p.costo, nuevo = Math.max(0, Number(antes) + diferencia * (quedan / kg) / stock).toFixed(4);
      enStock = (Number(nuevo) - Number(antes)) * stock;
      if (Number(nuevo) !== Number(antes)) {
        await p.update({ costo: nuevo }, { transaction: t, hooks: false });
        await HistorialPrecio.create({ forrajeriaId: tenant, productoId: p.id, usuarioId: usuario.id, tipoCambio: 'costo', costoAnterior: antes, costoNuevo: nuevo, precioVentaAnterior: p.precioVenta, precioVentaNuevo: p.precioVenta, motivo: `Costo real de ${res.nombre} ${res.numero}`.slice(0, 255) }, { transaction: t });
      }
    }
    ajuste += diferencia - enStock;
    for (const f of suyas) await f.update({ costoReal: real.toFixed(4) }, { transaction: t });
  }
  await res.update({ estado: 'terminada', terminadaEn: new Date(), ajusteCosto: ajuste.toFixed(2) }, { transaction: t });
  await auditar(tenant, usuario, 'carniceria_termino', { numero: res.numero, mermaReal: (Number(res.kilos) - kilos).toFixed(3) }, t);
  return { repetido: false };
});

/** "junto": lo que queda no coincide con lo colgado. Se corrigen los kilos y lo pagado se reparte entre lo que hay. */
const corregir = (tenant, usuario, { kilos } = {}) => conBloqueo(tenant, async t => {
  const pool = await productoJunto(tenant, await configDe(tenant, t, 'junto'), t);
  if (!pool) error('Todavía no cargaste carne.');
  const q = kilosDe(kilos, 'Kilos que quedan'), antes = D.quantity(pool.stock), costo = pool.costo;
  if (q === antes) return;
  if (antes === 0n) error('No queda carne cargada. Si llegó una media res, cargala en "Llegó una media res".');
  const p = await comercial.ajustar(tenant, usuario.id, pool.id, { tipo: 'ajuste', cantidad: D.fixed(q), motivo: 'Se corrigieron los kilos de carne' }, t);
  let costoPerdido = 0n;
  if (q > 0n) await p.update({ costo: D.fixed(D.round(D.cost(costo) * antes, q), 4) }, { transaction: t, hooks: false });
  else costoPerdido = D.totalCosto(costo, D.fixed(antes));
  await auditar(tenant, usuario, 'carniceria_correccion', { antes: D.fixed(antes), ahora: D.fixed(q), costoPerdido: D.fixed(costoPerdido, 2) }, t);
});

/** Cómo va: lo vendido de carne en el período, lo que costó y la ganancia. */
async function resumen(tenant, query = {}) {
  const config = await configDe(tenant), periodo = resolverPeriodo(tenant, query);
  const replacements = { tenant, inicio: utcSQL(periodo.inicio), fin: utcSQL(periodo.fin), categorias: [CATEGORIA_CARNE_JUNTA, CATEGORIA_CORTES] };
  const filas = await db.query(`SELECT d.nombreProducto AS nombre, SUM(COALESCE(d.cantidadBase, d.cantidad)) AS kilos, SUM(d.totalVenta) AS total, SUM(d.totalCosto) AS costo
    FROM detalles_venta d JOIN ventas v ON v.id = d.ventaId AND v.forrajeriaId = d.forrajeriaId JOIN productos p ON p.id = d.productoId AND p.forrajeriaId = d.forrajeriaId
    WHERE d.forrajeriaId = :tenant AND v.estado = 'confirmada' AND v.createdAt >= :inicio AND v.createdAt < :fin AND p.categoria IN (:categorias) AND p.unidadBase = 'kg'
    GROUP BY d.nombreProducto ORDER BY total DESC`, { replacements, type: QueryTypes.SELECT });
  const entre = { [Op.gte]: periodo.inicio, [Op.lt]: periodo.fin };
  const ajustes = Number(await MediaRes.sum('ajusteCosto', { where: { forrajeriaId: tenant, terminadaEn: entre } }) || 0);
  const perdidas = (await Auditoria.findAll({ where: { forrajeriaId: tenant, accion: 'carniceria_correccion', createdAt: entre }, attributes: ['detalles'] })).reduce((s, a) => s + Number(JSON.parse(a.detalles).costoPerdido || 0), 0);
  const vendido = filas.reduce((s, f) => s + Number(f.total), 0), costo = filas.reduce((s, f) => s + Number(f.costo), 0) + ajustes + perdidas;
  const colgadas = await MediaRes.count({ where: { forrajeriaId: tenant, estado: 'colgada' } });
  return { modo: config?.modo || null, desde: periodo.desde, hasta: periodo.hasta, vendido: vendido.toFixed(2), costoVendido: costo.toFixed(2), ganancia: (vendido - costo).toFixed(2), aproximada: config?.modo === 'junto' || colgadas > 0, cortes: filas.map(f => ({ nombre: f.nombre, kilos: Number(f.kilos).toFixed(3), total: f.total })) };
}

module.exports = { estado, configurar, guardarCortes, recibir, sacarCorte, terminar, corregir, resumen };
