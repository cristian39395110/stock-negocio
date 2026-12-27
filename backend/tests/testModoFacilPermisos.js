// Modo fácil por usuario, costos ocultos para el vendedor, clave del dueño, "Llegó mercadería" y columnas dudosas.
// Por HTTP contra el servidor real y MySQL de pruebas.
// Uso: DB_NAME=forrajeria_test_xxx NODE_ENV=test node tests/testModoFacilPermisos.js
require('dotenv').config();
require('./soloBasePruebas');
Object.assign(process.env, { SUPER_URL: '', SUPER_CLAVE: '' });
const assert = require('node:assert/strict'), crypto = require('node:crypto'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');
const { execFileSync } = require('node:child_process');
const db = require('../src/config/database'), M = require('../src/models'), app = require('../src/app');
const comercial = require('../src/services/productoComercialService');
const columnas = require('../src/services/excelColumnasService');
const ok = t => console.log(`OK ${t}`);

(async () => {
  // ---- Migración: agrega la columna, se puede repetir y no toca a los usuarios ----
  await db.query('ALTER TABLE usuarios DROP COLUMN modoFacil');
  const migrar = () => execFileSync(process.execPath, ['scripts/aplicarModoFacil.js', '--aplicar'], { cwd: require('path').resolve(__dirname, '..'), env: process.env }).toString();
  assert.match(migrar(), /Listo en .*intactos/); assert.match(migrar(), /ya estaba aplicado/);
  ok('migración: agrega usuarios.modoFacil; la segunda vez no hace nada.');

  const n = crypto.randomUUID().slice(0, 6), fecha = new Date(Date.now() + 5 * 86400000), claveDueno = crypto.randomUUID(), claveVend = crypto.randomUUID();
  const negocio = async nombre => M.Forrajeria.create({ nombre: `${nombre} ${n}`, estadoSuscripcion: 'ACTIVA', fechaVencimiento: fecha, fechaLimiteTolerancia: fecha });
  const usuario = async (t, nombre, rol, clave) => M.Usuario.create({ forrajeriaId: t.id, nombre, usuario: `${nombre}-${t.id}-${n}`, passwordHash: await bcrypt.hash(clave, 4), rol });
  const t = await negocio('Fácil'), otro = await negocio('Ajeno');
  const dueno = await usuario(t, 'Dueña', 'dueño', claveDueno), vend = await usuario(t, 'Vendedor', 'vendedor', claveVend), vend2 = await usuario(t, 'Otro', 'vendedor', claveVend);
  const duenoAjeno = await usuario(otro, 'Ajeno', 'dueño', 'clave-ajena-larga');
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const ficha = u => jwt.sign({ id: u.id }, process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  const pedir = async (u, metodo, ruta, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api${ruta}`, { method: metodo, headers: { Authorization: `Bearer ${ficha(u)}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); const texto = await r.text(); return { status: r.status, texto, ...JSON.parse(texto) }; };
  try {
    // ---- Modo fácil ----
    let r = await pedir(vend, 'PUT', '/usuarios/mi-modo-facil', { modoFacil: true }); assert.equal(r.status, 200);
    assert.equal((await pedir(vend, 'GET', '/auth/me')).usuario.modoFacil, true);
    assert.equal((await pedir(vend, 'PUT', `/usuarios/${vend2.id}/modo-facil`, { modoFacil: true })).status, 403);
    assert.equal((await pedir(duenoAjeno, 'PUT', `/usuarios/${vend.id}/modo-facil`, { modoFacil: false })).status, 404);
    assert.equal((await pedir(dueno, 'PUT', `/usuarios/${vend.id}/modo-facil`, { modoFacil: false })).status, 200);
    assert.equal((await pedir(dueno, 'GET', '/usuarios')).usuarios.find(u => u.id === vend.id).modoFacil, false);
    assert.equal((await pedir(vend, 'PUT', '/usuarios/mi-modo-facil', { modoFacil: 'si' })).status, 400);
    ok('modo fácil: cada uno cambia el suyo; el dueño, el de su equipo; nunca el de otro negocio.');

    // ---- Productos ----
    const alta = d => comercial.crear(t.id, dueno.id, { tipoComercial: 'unidad', costo: '100', precioVenta: '150', stock: 20, ...d });
    const arroz = await alta({ nombre: `Arroz ${n}`, costo: '2500', precioVenta: '3400' }), fideos = await alta({ nombre: `Fideos ${n}` });
    const bolsa = await alta({ nombre: `Balanceado ${n}`, tipoComercial: 'bolsa', contenidoEnvase: 20, cantidadComprada: 2, costoCompra: '20000', costo: undefined, precioVenta: '1500', precioEnvase: '26000' });
    const base = async p => (await M.PresentacionProducto.findOne({ where: { productoId: p.id, esBase: true } }));
    const arrozPr = await base(arroz), fideosPr = await base(fideos), kiloPr = await base(bolsa), bolsaPr = await M.PresentacionProducto.findOne({ where: { productoId: bolsa.id, requiereCerrado: true } });
    await pedir(dueno, 'POST', '/cajas/abrir', { saldoInicial: '1000' });

    // ---- El vendedor no recibe costos por ninguna ruta que puede usar ----
    const venta = (u, extra = {}, lineas = [{ productoId: arroz.id, presentacionId: arrozPr.id, cantidad: '1' }]) => pedir(u, 'POST', '/ventas', { medioPago: 'efectivo', detalles: lineas, ...extra });
    const cliente = (await pedir(vend, 'POST', '/fiados', { nombre: 'Juana Pérez' })).cliente;
    const v1 = await venta(vend); assert.equal(v1.status, 201);
    assert.equal((await venta(vend, { medioPago: 'fiado', clienteCuentaId: cliente.id })).status, 201);
    const cajaId = (await pedir(vend, 'GET', '/cajas/actual')).caja.id;
    const prohibido = /costo|ganancia|margen|recargo|valorstock/i;
    for (const ruta of ['/productos', '/productos?pagina=1', `/productos/${arroz.id}`, '/ventas', '/ventas?pagina=1', '/cajas/actual', '/cajas/historial', `/cajas/${cajaId}`, '/fiados', `/fiados/${cliente.id}`, '/promociones', '/proveedores', '/facturacion', '/auth/me']) {
      const x = await pedir(vend, 'GET', ruta);
      assert.ok(x.status < 500, `${ruta} ${x.status}`); assert.ok(!/"[^"]*(costo|ganancia|margen|recargo|valorstock)[^"]*":/i.test(x.texto), `${ruta} le manda costos al vendedor: ${x.texto.match(prohibido)}`);
    }
    for (const ruta of ['/reportes/ganancias', '/reportes/comercial', '/precios/historial', '/importaciones/historial', '/remitos-ia', '/usuarios', '/autorizaciones']) assert.equal((await pedir(vend, 'GET', ruta)).status, 403, ruta);
    assert.ok(/"costo":/.test((await pedir(dueno, 'GET', '/productos')).texto));
    ok('el vendedor no recibe costos, ganancias ni márgenes en 14 rutas; reportes, precios y equipo le dan 403; el dueño sí los ve.');

    // ---- Clave del dueño ----
    const permiso = (u, clave, accion, datos) => pedir(u, 'POST', '/autorizaciones', { clave, accion, datos });
    const linea = (precio, cantidad = '2') => [{ productoId: arroz.id, presentacionId: arrozPr.id, cantidad, precioManual: precio }];
    r = await venta(vend, {}, linea('5000')); assert.equal(r.status, 400); assert.match(r.mensaje, /clave/);
    r = await permiso(vend, 'cualquiera', 'precio_venta', { productoId: arroz.id, presentacionId: arrozPr.id, cantidad: '2', precio: '5000' });
    assert.equal(r.status, 403); assert.equal(r.codigo, 'CLAVE_INCORRECTA');
    assert.equal((await permiso(vend, claveVend, 'descuento', { importe: '10' })).status, 403, 'la clave del vendedor no sirve');
    assert.equal((await permiso(vend, 'clave-ajena-larga', 'descuento', { importe: '10' })).status, 403, 'la del dueño de otro negocio tampoco');
    r = await permiso(vend, claveDueno, 'precio_venta', { productoId: arroz.id, presentacionId: arrozPr.id, cantidad: 2, precio: '5000' });
    assert.equal(r.status, 200); assert.equal(r.autorizadoPor, 'Dueña'); assert.ok(!r.texto.includes(claveDueno));
    const p = r.permiso;
    assert.equal((await pedir(vend, 'GET', '/auth/me')).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/api/productos`, { headers: { Authorization: `Bearer ${p}` } })).status, 401, 'el permiso no sirve para entrar');
    assert.equal((await venta(vend, { permisos: [p] }, linea('4000'))).status, 400, 'otro precio');
    assert.equal((await venta(vend, { permisos: [p] }, linea('5000', '3'))).status, 400, 'otra cantidad');
    assert.equal((await venta(vend2, { permisos: [p] }, linea('5000'))).status, 400, 'otro vendedor');
    assert.equal((await pedir(vend, 'POST', '/ventas/cotizar', { medioPago: 'efectivo', detalles: linea('5000'), permisos: [p] })).cotizacion.total, '5000.00');
    r = await venta(vend, { permisos: [p] }, linea('5000')); assert.equal(r.status, 201); assert.equal(r.venta.total, '5000.00');
    assert.equal((await venta(vend, { permisos: [p] }, linea('5000'))).status, 400, 'se usa una sola vez');
    let a = JSON.parse((await M.Auditoria.findOne({ where: { accion: 'precio_manual_venta', forrajeriaId: t.id }, order: [['id', 'DESC']] })).detalles);
    assert.deepEqual([a.pidioId, a.autorizoId], [vend.id, dueno.id]);
    assert.equal((await venta(vend, { descuento: '100' })).status, 400);
    const pd = (await permiso(vend, claveDueno, 'descuento', { importe: '100' })).permiso;
    assert.equal((await venta(vend, { descuento: '101', permisos: [pd] })).status, 400);
    r = await venta(vend, { descuento: '100', permisos: [pd] }); assert.equal(r.venta.total, '3300.00');
    a = JSON.parse((await M.Auditoria.findOne({ where: { accion: 'descuento_autorizado', forrajeriaId: t.id } })).detalles); assert.equal(a.autorizo, 'Dueña'); assert.equal(a.pidio, 'Vendedor');
    ok('precio y descuento del vendedor: sin clave no pasa; el permiso vale para ese importe, ese vendedor y una sola vez; queda quién pidió y quién autorizó.');

    // ---- Anular ----
    const stock = async x => (await M.Producto.findByPk(x.id)).stock, antes = await stock(arroz);
    r = await pedir(vend, 'POST', `/ventas/${v1.venta.id}/anular`, { motivo: 'x' }); assert.equal(r.status, 403); assert.equal(r.codigo, 'FALTA_AUTORIZACION');
    assert.equal(await stock(arroz), antes);
    const pa = (await permiso(vend, claveDueno, 'anular_venta', { ventaId: v1.venta.id })).permiso;
    r = await pedir(vend, 'POST', `/ventas/${v1.venta.id}/anular`, { motivo: 'Se arrepintió', permisos: [pa] });
    assert.equal(r.status, 200); assert.ok(!/"[^"]*(costo|ganancia)[^"]*":/i.test(r.texto), 'anular no devuelve costos');
    assert.equal(Number(await stock(arroz)), Number(antes) + 1);
    assert.match((await M.Venta.findByPk(v1.venta.id)).observaciones, /\[Anulada: Se arrepintió · autorizó Dueña\]/);
    const ajena = (await venta(dueno)).venta.id, pb = (await permiso(vend, claveDueno, 'anular_venta', { ventaId: ajena })).permiso;
    assert.equal((await pedir(vend, 'POST', `/ventas/${ajena}/anular`, { motivo: 'x', permisos: [pb] })).status, 400, 'ni con clave anula las de otro');
    assert.equal((await pedir(dueno, 'POST', `/ventas/${ajena}/anular`, { motivo: 'dueño sin clave' })).status, 200);
    const lista = (await pedir(dueno, 'GET', '/autorizaciones')).autorizaciones;
    assert.ok(['precio_manual_venta', 'descuento_autorizado', 'anular_venta'].every(x => lista.some(l => l.accion === x && l.pidio === 'Vendedor' && l.autorizo === 'Dueña')));
    assert.ok(lista.some(l => l.rechazada)); assert.equal((await pedir(duenoAjeno, 'GET', '/autorizaciones')).autorizaciones.length, 0);
    assert.equal(await M.Auditoria.count({ where: { detalles: { [require('sequelize').Op.like]: `%${claveDueno}%` } } }), 0, 'la clave no se guarda');
    for (let i = 0; i < 5; i++) await permiso(vend2, 'mal', 'descuento', { importe: '1' });
    assert.equal((await permiso(vend2, claveDueno, 'descuento', { importe: '1' })).status, 429);
    ok('anular pide la clave aunque la venta sea propia; el dueño ve los permisos; la clave no se guarda y a los 5 intentos se traba.');

    // ---- Llegó mercadería ----
    const clave = crypto.randomUUID(), s0 = Number(await stock(arroz)), f0 = await M.Producto.findByPk(fideos.id);
    const ingreso = (u, renglones, c = crypto.randomUUID()) => pedir(u, 'POST', '/productos/ingreso-mercaderia', { clave: c, renglones });
    const lote = [
      { productoId: arroz.id, presentacionId: arrozPr.id, cantidad: '10', costoCompra: '2800', precios: [{ presentacionId: arrozPr.id, precio: '3800' }] },
      { productoId: fideos.id, presentacionId: fideosPr.id, cantidad: '5' },
      { productoId: bolsa.id, presentacionId: bolsaPr.id, cantidad: '3', costoCompra: '22000', precios: [{ presentacionId: bolsaPr.id, precio: '28600' }, { presentacionId: kiloPr.id, precio: '1650' }] }];
    assert.equal((await ingreso(vend, lote)).status, 403);
    // Si un renglón falla no entra nada.
    assert.equal((await ingreso(dueno, [...lote, { productoId: arroz.id, presentacionId: fideosPr.id, cantidad: '1' }])).status, 400);
    assert.equal(Number(await stock(arroz)), s0); assert.equal((await M.Producto.findByPk(arroz.id)).precioVenta, '3400.00');
    assert.equal((await ingreso(duenoAjeno, lote)).status, 400);
    r = await ingreso(dueno, lote, clave); assert.equal(r.status, 200, r.mensaje); assert.equal(r.resultado.productos, 3); assert.equal(r.resultado.precios, 3);
    r = await ingreso(dueno, lote, clave); assert.equal(r.resultado.repetido, true, 'doble toque');
    const arroz2 = await M.Producto.findByPk(arroz.id), fideos2 = await M.Producto.findByPk(fideos.id), bolsa2 = await M.Producto.findByPk(bolsa.id);
    assert.equal(Number(arroz2.stock), s0 + 10); assert.equal(Number(arroz2.costo).toFixed(2), ((2500 * s0 + 28000) / (s0 + 10)).toFixed(2)); assert.equal(arroz2.precioVenta, '3800.00');
    assert.equal(Number(fideos2.stock), Number(f0.stock) + 5); assert.equal(fideos2.costo, f0.costo); assert.equal(fideos2.precioVenta, f0.precioVenta);
    assert.equal(bolsa2.stock, '100.000'); assert.equal(bolsa2.costo, '1060.0000'); assert.equal(bolsa2.precioVenta, '1650.00');
    assert.equal((await M.PresentacionProducto.findByPk(bolsaPr.id)).precioVenta, '28600.00');
    assert.equal(await M.EnvaseInventario.count({ where: { productoId: bolsa.id, estado: 'cerrado' } }), 5);
    assert.equal(await M.StockMovimiento.count({ where: { productoId: arroz.id, tipo: 'ingreso', motivo: 'Llegó mercadería' } }), 1);
    const h = await M.HistorialPrecio.findOne({ where: { productoId: arroz.id, tipoCambio: 'precio_venta' } });
    assert.deepEqual([h.precioPresentacionAnterior, h.precioPresentacionNuevo], ['3400.00', '3800.00']);
    // El vendedor cuenta: sin costos ni precios, y con la clave del dueño para esa lista exacta.
    const cv = crypto.randomUUID(), contado = [{ productoId: arroz.id, presentacionId: arrozPr.id, cantidad: '7' }, { productoId: fideos.id, presentacionId: fideosPr.id, cantidad: '2' }];
    const mandar = (u, renglones, permisos, c = cv) => pedir(u, 'POST', '/productos/ingreso-mercaderia', { clave: c, renglones, permisos });
    r = await mandar(vend, contado); assert.deepEqual([r.status, r.codigo], [403, 'FALTA_AUTORIZACION']);
    const pm = (await permiso(vend, claveDueno, 'llego_mercaderia', { clave: cv, renglones: contado })).permiso; assert.ok(pm);
    assert.equal((await mandar(vend, contado.map(x => ({ ...x, cantidad: '70' })), [pm])).status, 403, 'otra cantidad no vale');
    assert.equal((await mandar(vend, [{ ...contado[0], costoCompra: '1' }, contado[1]], [pm])).status, 403, 'no manda costos');
    assert.equal((await mandar(vend, [{ ...contado[0], precios: [{ presentacionId: arrozPr.id, precio: '1' }] }, contado[1]], [pm])).status, 403, 'ni precios');
    assert.equal((await mandar(vend2, contado, [pm])).status, 403, 'el permiso es de ese vendedor');
    assert.equal(Number(await stock(arroz)), s0 + 10, 'nada entró sin permiso');
    r = await mandar(vend, contado, [pm]); assert.equal(r.status, 200, r.mensaje); assert.ok(!/costo/i.test(r.texto));
    assert.equal((await mandar(vend, contado, [pm])).resultado.repetido, true, 'doble toque');
    assert.equal((await mandar(vend, contado, [pm], crypto.randomUUID())).status, 403, 'no sirve para otra carga');
    const arroz3 = await M.Producto.findByPk(arroz.id); assert.deepEqual([Number(arroz3.stock), arroz3.costo, arroz3.precioVenta], [s0 + 17, arroz2.costo, '3800.00']);
    assert.ok((await pedir(dueno, 'GET', '/autorizaciones')).autorizaciones.some(l => l.accion === 'llego_mercaderia' && l.productos === 2 && l.pidio === 'Vendedor' && l.autorizo === 'Dueña'));
    ok('el vendedor cuenta lo que llegó: sin la clave del dueño no entra; no manda costos ni precios; queda quién autorizó.');
    ok('llegó mercadería: 3 productos de una; stock, costo promedio, bolsas cerradas, precio e historial; todo o nada y sin duplicar.');
  } finally { server.close(); }

  // ---- Columnas dudosas del Excel (sin llamar a la IA de verdad) ----
  const clavePrevia = process.env.OPENAI_API_KEY; process.env.OPENAI_API_KEY = 'prueba';
  const celdas = [['Artículo', 'Precio 1', 'Precio 2'], ['Arroz largo', 2500, 3400], ['Fideos moño', 900, 1300], ['Aceite girasol', 1800, 2500]];
  const doc = { hojasFilas: [{ nombre: 'Lista', celdas }] };
  const ia = (cols, dudas) => async () => ({ ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ filaTitulos: 1, columnas: { descripcion: 'A', ...cols }, dudas, precioPor: null }) }] }] }) });
  const dudosa = ia({ costoUnitario: null }, [{ campo: 'costoUnitario', columnas: ['B', 'C'] }]);
  const error = await columnas.leer(doc, dudosa, 'precios', {}).catch(e => e);
  assert.equal(error.codigo, 'FALTA_COLUMNA'); assert.equal(error.status, 409);
  assert.deepEqual(error.pregunta.opciones.map(o => [o.columna, o.titulo, o.ejemplos[0]]), [['B', 'Precio 1', '2500'], ['C', 'Precio 2', '3400']]);
  assert.equal((await columnas.leer(doc, dudosa, 'precios', { 0: { costoUnitario: 'B' } })).productos[0].costoUnitario, 2500);
  assert.equal((await columnas.leer(doc, dudosa, 'precios', { 0: { costoUnitario: 'C' } })).productos[2].costoUnitario, 2500);
  assert.equal(await columnas.leer(doc, dudosa, 'precios', { 0: { costoUnitario: '' } }), null, 'ninguna: sigue la lectura de siempre');
  assert.equal((await columnas.leer(doc, ia({ costoUnitario: null }, []), 'precios', {}).catch(e => e)).pregunta.opciones.length, 2, 'aunque la IA no avise la duda');
  assert.equal(await columnas.leer(doc, dudosa, 'precios'), null, 'la carga detallada sigue como antes');
  assert.equal((await columnas.leer(doc, ia({ costoUnitario: 'B' }, []), 'precios', {})).productos.length, 3);
  if (clavePrevia === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = clavePrevia;
  ok('columna dudosa: pregunta con ejemplos del archivo y usa la respuesta; si está clara no pregunta.');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.close());
