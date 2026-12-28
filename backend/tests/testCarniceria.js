// Carnicería: las tres formas de trabajar, costos, ganancia, permisos y aislamiento entre negocios.
require('dotenv').config(); require('./soloBasePruebas');
process.env.MERCADOPAGO_MOCK = 'true';
const assert = require('node:assert/strict'), crypto = require('node:crypto'), bcrypt = require('bcryptjs');
const db = require('../src/config/database'), M = require('../src/models'), app = require('../src/app'), caja = require('../src/services/cajaService');
const { execFileSync } = require('node:child_process');
const uuid = () => crypto.randomUUID(), cerca = (a, b, t = 0.05, m) => assert.ok(Math.abs(Number(a) - Number(b)) <= t, `${m || ''} ${a} ≠ ${b}`);

(async () => {
  await db.sync();
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/api`, fecha = new Date(Date.now() + 5 * 864e5);
  const pedir = async (token, ruta, method = 'GET', body) => { const r = await fetch(url + ruta, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  async function negocio() {
    const id = uuid().slice(0, 6), t = await M.Forrajeria.create({ nombre: `Carnicería ${id}`, rubro: 'carniceria', estadoSuscripcion: 'ACTIVA', fechaVencimiento: fecha, fechaLimiteTolerancia: fecha });
    const quien = {};
    for (const [k, rol] of [['d', 'dueño'], ['v', 'vendedor']]) {
      const u = await M.Usuario.create({ forrajeriaId: t.id, nombre: k, usuario: `${k}-${id}`, passwordHash: await bcrypt.hash('clave-prueba', 4), rol });
      const r = await pedir('', '/auth/login', 'POST', { usuario: u.usuario, password: 'clave-prueba' }); assert.ok(r.token, JSON.stringify(r));
      quien[k] = (ruta, m, b) => pedir(r.token, ruta, m, b); quien[`${k}Fila`] = u;
    }
    await caja.abrir(t.id, quien.dFila, { saldoInicial: '0' });
    const bien = async (...a) => { const r = await quien.d(...a); assert.equal(r.status, 200, JSON.stringify(r)); return r.resultado; }, mal = async (re, ...a) => { const r = await quien.d(...a); assert.equal(r.status, 400, JSON.stringify(r)); assert.match(r.mensaje, re); };
    const vender = (c, kilos, q = quien.v) => q('/ventas', 'POST', { medioPago: 'efectivo', detalles: [{ productoId: c.productoId, presentacionId: c.presentacionId, cantidad: String(kilos) }] });
    return { t, ...quien, bien, mal, vender };
  }
  const PRECIOS = { Nalga: 11000, Cuadrada: 10500, Asado: 9000, Picada: 7000, Puchero: 4000 }, lista = Object.entries(PRECIOS).map(([nombre, precio]) => ({ nombre, precio }));

  // ---- Sin pesar cada corte ----
  const a = await negocio(); assert.equal((await a.bien('/carniceria')).modo, null);
  await a.mal(/Elegí/, '/carniceria/modo', 'PUT', { modo: 'otro' }); await a.bien('/carniceria/modo', 'PUT', { modo: 'junto' });
  await a.mal(/cortes/, '/carniceria/reses', 'POST', { clave: uuid(), kilos: '100', merma: '25', costoPagado: '500000' });
  await a.mal(/dos veces/, '/carniceria/cortes', 'PUT', { cortes: [{ nombre: 'Asado', precio: 1 }, { nombre: 'asado', precio: 2 }] }); await a.mal(/precio por kilo/, '/carniceria/cortes', 'PUT', { cortes: [{ nombre: 'Asado', precio: 0 }] });
  await a.bien('/carniceria/cortes', 'PUT', { cortes: lista });
  await a.mal(/merma/, '/carniceria/reses', 'POST', { clave: uuid(), kilos: '100', merma: '100', costoPagado: '500000' }); await a.mal(/pagaste/, '/carniceria/reses', 'POST', { clave: uuid(), kilos: '100', merma: '25', costoPagado: '' });
  const clave = uuid(), res = { clave, kilos: '100', merma: '25', costoPagado: '500000' };
  const [x, y] = await Promise.all([a.bien('/carniceria/reses', 'POST', res), a.bien('/carniceria/reses', 'POST', res)]); assert.equal([x, y].filter(r => r.repetido).length, 1);
  await a.bien('/carniceria/reses', 'POST', { ...res, clave: uuid() });
  let e = await a.bien('/carniceria'); assert.equal(e.kilosCarne, '150.000'); assert.equal(e.cortes.length, 5);
  const corte = async (n, nombre) => { const p = (await n.d('/productos')).productos.flatMap(p => p.presentaciones.map(pr => ({ p, pr }))).find(({ p, pr }) => p.nombre === nombre || pr.nombre === nombre); return { productoId: p.p.id, presentacionId: p.pr.id }; };
  const cuadrada = await corte(a, 'Cuadrada');
  // Se lleva toda la cuadrada de una y de la otra: el sistema no frena.
  for (let i = 0; i < 2; i++) { const r = await a.vender(cuadrada, 9); assert.ok(r.ok, JSON.stringify(r)); }
  assert.ok((await a.vender(await corte(a, 'Asado'), '1.5')).ok);
  const det = await M.DetalleVenta.findAll({ where: { forrajeriaId: a.t.id } }); assert.deepEqual([...new Set(det.map(d => d.nombreProducto))].sort(), ['Asado', 'Cuadrada']);
  let r = await a.bien('/carniceria/resumen'); assert.equal(r.vendido, '202500.00'); cerca(r.costoVendido, 19.5 * 500000 / 75, 1); cerca(r.ganancia, 202500 - 130000, 1); assert.equal(r.aproximada, true);
  // Corregir los kilos no pierde plata: lo pagado sigue repartido en lo que queda.
  const valor = async () => { const p = await M.Producto.findOne({ where: { id: cuadrada.productoId } }); return Number(p.stock) * Number(p.costo); };
  const antes = await valor(); await a.bien('/carniceria/kilos', 'PUT', { kilos: '120' }); cerca(await valor(), antes, 1, 'valor al corregir'); assert.equal((await a.bien('/carniceria')).kilosCarne, '120.000');
  assert.equal((await a.vender(cuadrada, 121)).ok, false, 'no se vende más de lo que hay');
  await a.mal(/queda carne/, '/carniceria/modo', 'PUT', { modo: 'partes' });
  await a.bien('/carniceria/kilos', 'PUT', { kilos: '0' }); r = await a.bien('/carniceria/resumen'); cerca(r.costoVendido, 1000000, 1.5, 'todo lo pagado termina en el costo');
  // Cambiar precio y nombre, y agregar uno.
  e = await a.bien('/carniceria'); const asado = e.cortes.find(c => c.nombre === 'Asado');
  await a.bien('/carniceria/cortes', 'PUT', { cortes: [{ id: asado.id, nombre: 'Asado del centro', precio: '9500' }, { nombre: 'Vacío', precio: '12000' }] }); e = await a.bien('/carniceria');
  assert.equal(e.cortes.length, 6); assert.equal(e.cortes.find(c => c.id === asado.id).precio, '9500.00'); await a.mal(/Ya tenés/, '/carniceria/cortes', 'PUT', { cortes: [{ nombre: 'vacío', precio: 1 }] });

  // ---- Pesando cada corte ----
  const b = await negocio(); await b.bien('/carniceria/modo', 'PUT', { modo: 'partes' }); await b.bien('/carniceria/cortes', 'PUT', { cortes: lista });
  for (let i = 0; i < 2; i++) await b.bien('/carniceria/reses', 'POST', { ...res, clave: uuid() });
  e = await b.bien('/carniceria'); assert.deepEqual(e.reses.map(z => [z.numero, z.estado, z.resto]), [[1, 'colgada', '100.000'], [2, 'colgada', '100.000']]);
  const [uno, dos] = e.reses, id = n => e.cortes.find(c => c.nombre === n).id, sacar = (z, n, kilos, q = b.d) => q('/carniceria/cortes', 'POST', { clave: uuid(), mediaResId: z.id, productoId: id(n), kilos });
  assert.equal((await b.vender(await corte(b, 'Cuadrada'), 1)).ok, false, 'colgado no se vende');
  const kc = uuid(), doble = { clave: kc, mediaResId: uno.id, productoId: id('Cuadrada'), kilos: '9' }; await Promise.all([b.d('/carniceria/cortes', 'POST', doble), b.d('/carniceria/cortes', 'POST', doble)]);
  assert.equal((await b.bien('/carniceria')).cortes.find(c => c.nombre === 'Cuadrada').stock, '9.000');
  assert.ok((await b.vender(await corte(b, 'Cuadrada'), 9)).ok);
  // Sin terminar la primera, se saca cuadrada de la segunda. Lo hace el vendedor, y no ve costos.
  const vs = await sacar(dos, 'Cuadrada', '9.4', b.v); assert.equal(vs.status, 200); assert.ok((await b.vender(await corte(b, 'Cuadrada'), 2)).ok);
  const ve = await b.v('/carniceria'); assert.equal(ve.resultado.reses.length, 2); assert.doesNotMatch(JSON.stringify(ve), /costo|ganancia|500000/i);
  for (const [ruta, m, c] of [['/carniceria/resumen'], ['/carniceria/modo', 'PUT', { modo: 'junto' }], ['/carniceria/cortes', 'PUT', { cortes: lista }], ['/carniceria/reses', 'POST', { ...res, clave: uuid() }], [`/carniceria/reses/${uno.id}/terminar`, 'POST', {}], ['/carniceria/kilos', 'PUT', { kilos: 1 }]]) assert.equal((await b.v(ruta, m, c)).status, 403, ruta);
  for (const [n, k] of [['Nalga', '20'], ['Asado', '15'], ['Picada', '25'], ['Puchero', '15']]) assert.equal((await sacar(uno, n, k)).status, 200);
  assert.match((await sacar(uno, 'Asado', '17')).mensaje, /quedan 16 kg/);
  assert.ok((await b.vender(await corte(b, 'Asado'), 5)).ok);
  await b.mal(/sin terminar/, '/carniceria/modo', 'PUT', { modo: 'junto' });
  await b.bien(`/carniceria/reses/${uno.id}/terminar`, 'POST', {}); await b.bien(`/carniceria/reses/${uno.id}/terminar`, 'POST', {});
  e = await b.bien('/carniceria'); const fin = e.reses.find(z => z.id === uno.id); assert.equal(fin.resto, '16.000');
  cerca(fin.cortes.reduce((s, c) => s + c.costoReal * c.kilos, 0), 500000, 1, 'el costo de los cortes suma lo pagado'); cerca(fin.cortes.find(c => c.nombre === 'Asado').costoReal, 9000 * 500000 / 684500, 0.01);
  // Nada se pierde: costo de lo vendido + lo que queda en stock = lo cargado de las dos.
  r = await b.bien('/carniceria/resumen'); const enStock = (await M.Producto.findAll({ where: { forrajeriaId: b.t.id } })).reduce((s, p) => s + p.stock * p.costo, 0), seg = await M.MediaResCorte.findAll({ where: { mediaResId: dos.id } });
  cerca(Number(r.costoVendido) + enStock, 500000 + seg.reduce((s, f) => s + f.kilos * f.costoKilo, 0), 1.5, 'cierra la plata'); assert.equal(r.aproximada, true);
  // Con una terminada, el costo aproximado de la siguiente ya sale parecido al real.
  await sacar(dos, 'Puchero', '15'); cerca((await M.MediaResCorte.findOne({ where: { mediaResId: dos.id, productoId: id('Puchero') } })).costoKilo, 4000 * 500000 / 684500, 0.01);

  // ---- Compra cortes sueltos ----
  const c = await negocio(); await c.bien('/carniceria/modo', 'PUT', { modo: 'directo' }); await c.bien('/carniceria/cortes', 'PUT', { cortes: lista }); await c.mal(/media res/, '/carniceria/reses', 'POST', { ...res, clave: uuid() });
  const nalga = await corte(c, 'Nalga'); let q = await c.d('/productos/ingreso-mercaderia', 'POST', { clave: uuid(), renglones: [{ ...nalga, cantidad: '10', costoCompra: '8500' }] }); assert.ok(q.ok, JSON.stringify(q));
  assert.ok((await c.vender(nalga, '2')).ok); r = await c.bien('/carniceria/resumen'); assert.deepEqual([r.vendido, r.costoVendido, r.ganancia, r.aproximada], ['22000.00', '17000.00', '5000.00', false]);
  // Aislamiento: otro negocio no puede tocar la media res ni los cortes de este.
  assert.equal((await c.d(`/carniceria/reses/${dos.id}/terminar`, 'POST', {})).status, 400); await c.mal(/no existe/, '/carniceria/cortes', 'PUT', { cortes: [{ id: id('Asado'), nombre: 'X', precio: 1 }] });
  assert.equal((await b.d('/carniceria/cortes', 'POST', { clave: uuid(), mediaResId: dos.id, productoId: nalga.productoId, kilos: '1' })).status, 400);
  // Anular devuelve la carne.
  const venta = await M.Venta.findOne({ where: { forrajeriaId: c.t.id } }); q = await c.d(`/ventas/${venta.id}/anular`, 'POST', { motivo: 'prueba', devoluciones: {} }); assert.ok(q.ok, JSON.stringify(q)); assert.equal((await c.bien('/carniceria/resumen')).vendido, '0.00');
  // "También vende carne": lo da y lo saca solo el superadmin; el negocio sigue con su rubro.
  const al = await negocio(); await al.t.update({ rubro: 'almacen' });
  const cerrado = async n => { for (const [quien, ruta, m, cuerpo] of [[n.d, '/carniceria'], [n.v, '/carniceria'], [n.d, '/carniceria/modo', 'PUT', { modo: 'junto' }]]) { const z = await quien(ruta, m, cuerpo); assert.deepEqual([z.status, z.codigo], [403, 'SIN_CARNE']); } };
  await cerrado(al);
  const ad = `admin-${uuid().slice(0, 6)}`; await M.Usuario.create({ forrajeriaId: null, nombre: 'Admin', usuario: ad, passwordHash: await bcrypt.hash('clave-prueba', 4), rol: 'superadmin' });
  const tk = (await pedir('', '/auth/login', 'POST', { usuario: ad, password: 'clave-prueba' })).token, dar = (n, vendeCarne, quien) => (quien || ((...x) => pedir(tk, ...x)))(`/superadmin/forrajerias/${n.t.id}/vende-carne`, 'PUT', { vendeCarne });
  assert.equal((await dar(al, true, al.d)).status, 403, 'el dueño no se lo puede dar solo'); assert.equal((await dar(al, true, al.v)).status, 403); await cerrado(al);
  assert.equal((await dar(al, 'si')).status, 400); assert.equal((await dar(a, true)).status, 400, 'una carnicería ya la tiene');
  assert.ok((await dar(al, true)).ok); const yo = (await al.d('/auth/me')).usuario.forrajeria; assert.deepEqual([yo.rubro, yo.vendeCarne], ['almacen', true]);
  await al.bien('/carniceria/modo', 'PUT', { modo: 'junto' }); await al.bien('/carniceria/cortes', 'PUT', { cortes: lista }); await al.bien('/carniceria/reses', 'POST', { ...res, clave: uuid() });
  assert.ok((await al.vender(await corte(al, 'Asado'), 2)).ok); assert.equal((await al.v('/carniceria')).status, 200);
  assert.ok((await dar(al, false)).ok); await cerrado(al); assert.ok((await dar(al, true)).ok); assert.equal((await al.bien('/carniceria')).kilosCarne, '73.000', 'al volver a darla está todo');
  assert.equal(await M.Auditoria.count({ where: { forrajeriaId: al.t.id, accion: 'CAMBIAR_VENDE_CARNE' } }), 3);
  server.close();
  // La migración: se corre dos veces y crea lo mismo que usa el programa.
  for (const t of ['carniceria_cortes', 'carniceria_reses', 'carniceria_config']) await db.query(`DROP TABLE ${t}`);
  const correr = () => execFileSync(process.execPath, ['scripts/aplicarCarniceria.js', '--aplicar'], { cwd: require('path').resolve(__dirname, '..'), encoding: 'utf8' }); assert.match(correr(), /Listo/); assert.match(correr(), /ya estaba/);
  await db.query('ALTER TABLE forrajerias DROP COLUMN vendeCarne'); const correrVende = () => execFileSync(process.execPath, ['scripts/aplicarVendeCarne.js', '--aplicar'], { cwd: require('path').resolve(__dirname, '..'), encoding: 'utf8' }); assert.match(correrVende(), /Listo/); assert.match(correrVende(), /ya estaba/); assert.equal((await M.Forrajeria.findByPk(al.t.id)).vendeCarne, false);
  const f = { forrajeriaId: 1, usuarioId: 1, clave: uuid() }, m = await M.MediaRes.create({ ...f, numero: 1, modo: 'partes', kilos: 1, costoPagado: 1, merma: 0, estado: 'colgada' }), k = await M.MediaResCorte.create({ ...f, mediaResId: m.id, productoId: 1, kilos: 1, costoKilo: 1 }), g = await M.CarniceriaConfig.create({ forrajeriaId: 1, modo: 'partes' });
  for (const z of [m, k, g]) { await z.reload(); await z.destroy(); }
  console.log('OK carnicería: tres formas de trabajar, costos que cierran, vendedor sin costos, negocios separados, "También vende carne" solo por el superadmin y migraciones repetibles.');
})().then(() => 0, e => { console.error(e); return 1; }).then(async c => { await db.close(); process.exit(c); });
