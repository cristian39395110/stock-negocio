// Modo fácil, "Llegó mercadería", actualizar precios, fotos y permisos del vendedor.
// Backend real + frontend compilado, contra una base de pruebas. El súper y la IA son simulados: nada sale a internet.
// Uso: npx vite build && DB_NAME=forrajeria_test_xxx NODE_ENV=test node tests/testModoFacil.cjs [ventas|mercaderia|precios|permisos|pantallas|diseno|carniceria]
// Sin parte, corre todas. Cada parte usa su propio negocio: se pueden correr a la vez.
const path = require('path'); process.chdir(path.resolve(__dirname, '../../backend'));
require('../../backend/node_modules/dotenv').config();
if (!/test/i.test(process.env.DB_NAME || '')) throw new Error('Usar base de pruebas.');
Object.assign(process.env, { SUPER_CLAVE: 's'.repeat(40), MERCADOPAGO_MOCK: 'true', OPENAI_API_KEY: 'prueba' });
const assert = require('node:assert/strict'), http = require('http'), fs = require('fs'), crypto = require('crypto');
const { chromium, expect } = require('@playwright/test');
const { PNG } = require('pngjs');
const XLSX = require('../../backend/node_modules/xlsx');
const bcrypt = require('../../backend/node_modules/bcryptjs');
const db = require('../../backend/src/config/database'), M = require('../../backend/src/models');
const cajaService = require('../../backend/src/services/cajaService'), comercial = require('../../backend/src/services/productoComercialService');
const app = require('../../backend/src/app');
const PARTE = process.argv[2], n = crypto.randomUUID().slice(0, 5);
const SHOTS = path.resolve(__dirname, '../test-results/facil'); fs.mkdirSync(SHOTS, { recursive: true });
const FIX = path.resolve('uploads/test_fixtures');
const ok = t => console.log(`OK ${t}`);

function imagen(ancho, alto, rgb) {
  const png = new PNG({ width: ancho, height: alto });
  for (let i = 0; i < ancho * alto; i++) png.data.set([...rgb, 255], i * 4);
  return PNG.sync.write(png);
}
const FOTO_SUPER = imagen(120, 200, [200, 30, 30]), FOTO_CELULAR = { name: 'camara.png', mimeType: 'image/png', buffer: imagen(900, 1600, [30, 60, 200]) };

// La IA, simulada: devuelve las columnas del Excel de prueba. dudaIA la hace dudar del costo.
const fetchReal = global.fetch; let dudaIA = false, columnasIA = null;
global.fetch = async (url, o) => {
  if (!String(url).startsWith('https://api.openai.com')) return fetchReal(url, o);
  if (!String(o.body).includes('filaTitulos')) return { ok: false, status: 500, json: async () => ({}) };
  const texto = JSON.stringify({ filaTitulos: 1, columnas: { ...columnasIA, ...(dudaIA ? { costoUnitario: null } : {}) }, dudas: dudaIA ? [{ campo: 'costoUnitario', columnas: ['B', 'C'] }] : [], precioPor: null });
  return { ok: true, status: 200, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: texto }] }] }) };
};

(async () => {
  const ean = () => { const c = `779${crypto.randomInt(1e8, 1e9)}`; return c + (10 - [...c].reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0) % 10) % 10; }, codigoSuper = ean();
  const superFalso = http.createServer((q, r) => {
    if (q.url.startsWith('/media/')) { r.writeHead(200, { 'Content-Type': 'image/png' }); return r.end(FOTO_SUPER); }
    r.writeHead(200, { 'Content-Type': 'application/json' });
    r.end(JSON.stringify({ productos: [{ nombre: `Puré de tomate Súper ${n}`, categoria: 'Almacén', marca: 'Marolio', foto: 990077, presentaciones: [{ nombre: 'Unidad', contenido: '520 g', codigos: [codigoSuper] }] }] }));
  });
  await new Promise(r => superFalso.listen(0, '127.0.0.1', r));
  process.env.SUPER_URL = `http://127.0.0.1:${superFalso.address().port}`;
  // Tablas de remitos: la base de pruebas se arma sin ellas.
  require('../../backend/src/models/remitosIA')();
  const { Model } = require('../../backend/node_modules/sequelize');
  for (const nombre of ['RemitoIA', 'RemitoIADetalle', 'AsociacionProductoProveedor']) { const m = db.models[nombre]; m._indexes.forEach((x, i) => { x.name = `${nombre}_${i}`; }); await Model.sync.call(m); }
  if (PARTE === 'tablas') return;

  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`, claveDueno = `clave-${crypto.randomUUID()}`, fecha = new Date(Date.now() + 5 * 86400000);
  const browser = await chromium.launch({ headless: true });

  async function negocio({ facilDueno = true, facilVendedor = true, caja = true, rubro = 'almacen' } = {}) {
    const id = crypto.randomUUID().slice(0, 6), t = await M.Forrajeria.create({ nombre: `Almacén Prueba ${id}`, rubro, estadoSuscripcion: 'ACTIVA', fechaVencimiento: fecha, fechaLimiteTolerancia: fecha });
    const hash = await bcrypt.hash(claveDueno, 4), otro = await bcrypt.hash('clave-del-vendedor', 4);
    const dueno = await M.Usuario.create({ forrajeriaId: t.id, nombre: 'Rosa Dueña', usuario: `rosa-${id}`, passwordHash: hash, rol: 'dueño', modoFacil: facilDueno });
    const vendedor = await M.Usuario.create({ forrajeriaId: t.id, nombre: 'Nico', usuario: `nico-${id}`, passwordHash: otro, rol: 'vendedor', modoFacil: facilVendedor });
    if (caja) await cajaService.abrir(t.id, dueno, { saldoInicial: '5000' });
    const codigo = ean;
    const producto = async d => { const c = d.codigo || codigo(); const p = await comercial.crear(t.id, dueno.id, { tipoComercial: 'unidad', categoria: 'Almacén', costo: '100', precioVenta: '150', stock: 32, codigo: c, ...d }); return { id: p.id, nombre: d.nombre, codigo: c }; };
    return { t, dueno, vendedor, producto, codigo };
  }
  async function entrar(u, viewport = { width: 390, height: 844 }) {
    const context = await browser.newContext({ viewport }), page = await context.newPage();
    page.setDefaultTimeout(8000); page.errores = [];
    page.on('pageerror', e => page.errores.push(e.message));
    await page.route(/openfoodfacts|openbeautyfacts|openproductsfacts|openpetfoodfacts/, r => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
    await page.addInitScript(() => { window.print = () => {}; });
    await page.goto(url);
    await page.getByLabel('Usuario', { exact: true }).fill(u.usuario);
    await page.getByLabel('Contraseña', { exact: true }).fill(u.rol === 'dueño' ? claveDueno : 'clave-del-vendedor');
    await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
    await expect(page.locator('main.workspace')).toBeVisible();
    page.boton = (name, exact = true) => page.getByRole('button', { name, exact });
    page.foto = nombre => page.screenshot({ path: path.join(SHOTS, `${nombre}.png`) });
    page.escanear = async codigo => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(200);
      // Como un lector USB: todas las teclas en una ráfaga, sin depender de lo cargada que esté la PC.
      await page.evaluate(c => { for (const key of [...c, 'Enter']) (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }, String(codigo)); };
    page.clave = async (clave = claveDueno) => { await page.getByLabel('Clave del dueño', { exact: true }).last().fill(clave); await page.boton('Autorizar').click(); };
    return page;
  }
  const P = id => M.Producto.findByPk(id), base = id => M.PresentacionProducto.findOne({ where: { productoId: id, esBase: true } });
  const ultima = t => M.Venta.findOne({ where: { forrajeriaId: t.id }, order: [['id', 'DESC']], include: [{ model: M.DetalleVenta, as: 'detalles' }] });

  const partes = {
    async ventas() {
      const { t, dueno, vendedor, producto } = await negocio();
      const arroz = await producto({ nombre: 'Arroz Gallo 1 kg', precioVenta: '700' }), yerba = await producto({ nombre: 'Yerba Playadito 500 g', precioVenta: '2100.50' });
      await M.ClienteCuenta.create({ forrajeriaId: t.id, nombre: 'Juana Pérez', telefono: '3511234567', limite: null, fechaLimitePago: null });
      const page = await entrar(vendedor), { boton, foto, escanear } = page;
      await expect(page).toHaveURL(/\/inicio$/);
      await expect(page.getByRole('navigation', { name: 'Lo principal' }).getByRole('link')).toHaveText(['Vender', 'Buscar precio', 'Llegó mercadería', 'Fiados', 'Caja']);
      await expect(page.getByRole('link', { name: /Equipo|Reportes|Actualizar precios/ })).toHaveCount(0);
      await foto('390-inicio-vendedor');
      await page.getByRole('link', { name: 'Vender', exact: true }).click();

      // Efectivo con vuelto
      await escanear(arroz.codigo);
      await expect(page.locator('.mf-total')).toContainText('$700');
      assert.ok((await page.locator('.vc-agregado').boundingBox()).height < 120, 'el cartel "Agregado" no tapa la pantalla');
      assert.equal(await page.locator('.mf-total strong').evaluate(e => getComputedStyle(e).fontSize), '40px');
      await foto('390-venta-1-productos');
      // "Volver al inicio" no borra lo cargado
      await page.getByRole('link', { name: 'Volver al inicio' }).click(); await page.getByRole('link', { name: 'Vender', exact: true }).click();
      await expect(page.locator('.mf-carrito li')).toHaveCount(1);
      // En el celular el carrito está en la barra de abajo y se abre al tocarla.
      const verCarrito = () => page.locator('button.mf-total').click();
      await expect(page.locator('.mf-carrito')).toBeHidden(); await verCarrito(); await page.getByLabel('Cantidad de Arroz Gallo 1 kg').fill('50');
      await expect(page.getByText('Quedan 32 y pusiste 50. ¿Vendemos 32?')).toBeVisible(); await expect(boton('Seguir')).toBeDisabled(); await foto('390-venta-no-alcanza');
      await boton('Sí, vender 32').click(); await expect(page.locator('.mf-total')).toContainText('$22.400');
      await page.getByLabel('Cantidad de Arroz Gallo 1 kg').fill('1');
      await boton('Seguir').click();
      await expect(page.getByText('¿Con cuánto paga?')).toBeVisible();
      await boton('Sumar un billete de $500').click(); await expect(page.locator('.vc-vuelto')).toContainText('Faltan'); await expect(boton('Seguir')).toBeDisabled();
      await boton('Sumar un billete de $500').click(); await expect(page.locator('.vc-vuelto')).toContainText('$300'); await foto('390-venta-2-paga');
      await boton('Volver a los productos').click(); await expect(page.locator('.mf-carrito li')).toHaveCount(1); await boton('Seguir').click();
      await boton('Seguir').click();
      await expect(page.locator('.mf-resumen')).toHaveText('Vas a cobrar $700 en efectivo'); await foto('390-venta-3-confirmar');
      await boton('Sí, cobrar').click();
      await expect(page.getByRole('heading', { name: 'Listo, venta guardada' })).toBeVisible(); await expect(page.locator('.mf-vuelto')).toContainText('$300'); await foto('390-venta-lista');
      let v = await ultima(t); assert.deepEqual([v.total, v.medioPago, Number((await P(arroz.id)).stock)], ['700.00', 'efectivo', 31]);
      await boton('Nueva venta').click();
      ok('venta en efectivo con vuelto en modo fácil: 3 pasos, "Quedan 32 y pusiste 50", el carrito no se pierde al volver, total y stock bien.');

      // Débito
      await page.getByLabel('Escaneá el producto o escribí el nombre').fill('yerba'); await boton('Agregar Yerba Playadito 500 g - unidad', false).click();
      await boton('Seguir').click(); await boton('Débito').click(); await boton('Seguir').click();
      await expect(page.locator('.mf-resumen')).toHaveText('Vas a cobrar $2.100,50 con débito'); await boton('Sí, cobrar').click();
      await expect(page.getByText('Listo, venta guardada')).toBeVisible(); v = await ultima(t); assert.deepEqual([v.total, v.medioPago], ['2100.50', 'debito']); await boton('Nueva venta').click();
      // Fiado
      await escanear(arroz.codigo); await boton('Seguir').click(); await boton('Fiado').click(); await expect(boton('Seguir')).toBeDisabled();
      await page.getByLabel('Buscar cliente para fiar').fill('juana'); await page.getByRole('button', { name: /Juana Pérez/ }).click();
      await boton('Seguir').click(); await expect(page.locator('.mf-resumen')).toHaveText('Vas a fiarle $700 a Juana Pérez'); await foto('390-venta-fiada'); await boton('Sí, fiar').click();
      await expect(page.getByText('Listo, venta guardada')).toBeVisible(); v = await ultima(t); assert.equal(v.medioPago, 'fiado'); await boton('Nueva venta').click();
      ok('débito y fiado en modo fácil.');

      // Caja cerrada: dice qué hacer y no pierde el carrito. Buscar precio.
      await page.getByRole('link', { name: 'Volver al inicio' }).click(); await page.getByRole('link', { name: 'Buscar precio' }).click();
      await escanear(yerba.codigo); await expect(page.locator('.mf-precio-linea')).toContainText('$2.100,50'); await foto('390-buscar-precio');
      // Mismo usuario, otro dispositivo: sigue en modo fácil porque se guarda en el usuario.
      const pc = await entrar(vendedor, { width: 1366, height: 768 }); await expect(pc).toHaveURL(/inicio/);
      const sw = pc.getByRole('switch', { name: 'Modo fácil - letra grande' }); await expect(sw).toHaveAttribute('aria-checked', 'true'); await sw.click();
      await expect(pc.locator('aside.sidebar')).toBeVisible(); assert.equal((await vendedor.reload()).modoFacil, false); await pc.foto('1366-modo-normal-interruptor');
      const jefa = await entrar(dueno, { width: 1366, height: 768 }); await expect(jefa.getByRole('link', { name: 'Equipo' })).toHaveCount(0); await jefa.getByRole('button', { name: 'Más opciones' }).click(); await jefa.getByRole('link', { name: 'Equipo' }).click();
      const interruptor = jefa.getByRole('switch', { name: 'Modo fácil de Nico' }); await expect(interruptor).toHaveAttribute('aria-checked', 'false'); await interruptor.click(); await expect(interruptor).toHaveAttribute('aria-checked', 'true');
      assert.equal((await vendedor.reload()).modoFacil, true); await jefa.foto('1366-equipo');
      for (const p of [page, pc, jefa]) assert.deepEqual(p.errores, []);
      ok('buscar precio; el interruptor se guarda en el usuario y el dueño lo cambia desde Equipo.');
    },

    async mercaderia() {
      const { t, dueno, producto, codigo } = await negocio();
      const arroz = await producto({ nombre: 'Arroz Gallo 1 kg', costo: '2500', precioVenta: '3400', stock: 10 }), fideos = await producto({ nombre: 'Fideos Moño 500 g', costo: '900', precioVenta: '1300', stock: 4 }), aceite = await producto({ nombre: 'Aceite Natura 900 ml', costo: '1800', precioVenta: '2500', stock: 6 });
      const page = await entrar(dueno), { boton, foto, escanear } = page;
      const cuantos = page.getByLabel('¿Cuántos llegaron?'), filas = page.locator('.lm-lista li');
      await expect(page.getByRole('navigation', { name: 'Lo principal' }).getByRole('link')).toHaveText(['Vender', 'Buscar precio', 'Llegó mercadería', 'Fiados', 'Caja']); await foto('390-inicio-dueno');
      await page.getByRole('link', { name: 'Llegó mercadería' }).click(); await expect(page.getByText('Todavía no hay nada')).toBeVisible(); await page.waitForTimeout(400);
      // 1) mismo costo
      await escanear(fideos.codigo); await boton('Uno más').click(); await boton('Uno más').click(); await expect(cuantos).toHaveValue('3'); await foto('390-llego-cuantos');
      // Escanear otro en el medio no arruina la cantidad
      await escanear(arroz.codigo); await expect(page.getByText('Primero terminá con este producto')).toBeVisible(); await expect(cuantos).toHaveValue('3');
      await boton('Seguir').click(); await expect(page.locator('.lm-guiado .mf-pregunta')).toHaveText('¿Te costó lo mismo? $900'); await foto('390-llego-costo'); await boton('Sí').click();
      // 2) costo distinto, se acepta subir
      await escanear(arroz.codigo); await cuantos.fill('10'); await boton('Seguir').click(); await boton('No').click(); await page.getByLabel(/¿Cuánto te costó/).fill('2.800'); await boton('Seguir').click();
      await expect(page.locator('.lm-guiado .mf-pregunta')).toHaveText('Antes $2.500, ahora $2.800. ¿Subimos el precio de venta a $3.900?'); await foto('390-llego-precio'); await boton('Sí, subir').click();
      // 3) por nombre
      await page.getByLabel('Escaneá el producto o escribí el nombre').fill('aceite'); await boton('Aceite Natura 900 ml').click(); await cuantos.fill('5'); await boton('Seguir').click(); await boton('Sí').click();
      await expect(filas).toHaveCount(3); await expect(page.locator('.lm-pie')).toContainText('$39.700');
      // 4) código que no está cargado y sí en el súper
      await escanear(codigoSuper); await expect(page.getByLabel('Nombre del producto')).toHaveValue(`Puré de tomate Súper ${n}`);
      await expect(page.getByText('Foto del súper. ¿Está bien?')).toBeVisible(); await expect(page.locator('.ap-mas').first()).not.toHaveAttribute('open', /.*/);
      await page.getByLabel('Costo', { exact: true }).fill('800'); await expect(page.getByLabel('Precio de venta', { exact: true })).not.toHaveValue(''); await page.getByText(/Te sugiero/).waitFor(); await page.screenshot({ path: path.join(SHOTS, '390-llego-producto-nuevo.png'), fullPage: true });
      await page.getByLabel('Precio de venta', { exact: true }).fill('1200'); await boton('Guardar y seguir contando').click();
      await expect(page.locator('.lm-guiado h2')).toContainText('Puré de tomate'); await cuantos.fill('12'); await boton('Seguir').click(); await expect(filas).toHaveCount(4);
      // 5) corregir un renglón; cambiar de pantalla no pierde la lista
      await boton('Corregir Aceite Natura 900 ml').click(); await cuantos.fill('8'); await boton('Seguir').click(); await boton('Sí').click();
      await page.reload(); await expect(filas).toHaveCount(4); await expect(page.locator('.lm-pie')).toContainText('$54.700'); await page.locator('.lm-lista').scrollIntoViewIfNeeded(); await foto('390-llego-lista');
      assert.equal(Number((await P(arroz.id)).stock), 10, 'nada entra antes de Terminar');
      await boton('Terminar y sumar al stock').click(); await expect(page.getByText('Listo, ya está en el stock')).toBeVisible(); await foto('390-llego-listo');
      const pure = await M.Producto.findOne({ where: { forrajeriaId: t.id, codigo: codigoSuper } }), [a, f, ac] = await Promise.all([arroz, fideos, aceite].map(x => P(x.id)));
      assert.deepEqual([a, f, ac, pure].map(x => Number(x.stock)), [20, 7, 14, 12]);
      assert.deepEqual([a, f, ac, pure].map(x => Number(x.costo)), [2650, 900, 1800, 800]); // arroz: (10×2500 + 10×2800) / 20
      assert.deepEqual([a.precioVenta, f.precioVenta, pure.precioVenta], ['3900.00', '1300.00', '1200.00']); assert.ok(pure.imagen);
      const h = await M.HistorialPrecio.findAll({ where: { forrajeriaId: t.id, tipoCambio: 'precio_venta', motivo: 'Llegó mercadería: cambió el costo' } }); assert.equal(h.length, 1); assert.deepEqual([h[0].precioPresentacionAnterior, h[0].precioPresentacionNuevo], ['3400.00', '3900.00']);
      assert.equal(await M.StockMovimiento.count({ where: { forrajeriaId: t.id, motivo: 'Llegó mercadería' } }), 4);
      ok('llegó mercadería (fácil): 3 cargados, uno nuevo del súper y uno corregido; stock, costo promedio, precio e historial bien.');

      // Alta rápida de algo que no está en ningún lado, con foto de la cámara; después se cambia la foto del súper.
      await page.goto(`${url}/productos?nuevo=1`); const inventado = codigo();
      await expect(page.getByRole('heading', { name: 'Producto nuevo' })).toBeVisible(); await escanear(inventado); await expect(page.getByText('No encontramos este código')).toBeVisible();
      await page.getByLabel('Nombre del producto').fill('Escoba artesanal'); await page.getByLabel('Costo', { exact: true }).fill('2000');
      const camara = page.locator('input[data-foto=camara]'); assert.equal(await camara.getAttribute('capture'), 'environment');
      await camara.setInputFiles(FOTO_CELULAR); await expect(boton('Usar esta foto')).toBeVisible(); await expect(boton('Sacar otra')).toBeVisible(); await boton('Usar esta foto').scrollIntoViewIfNeeded(); await foto('390-foto-vista-previa');
      const caja = await page.locator('.mf-foto-vista').evaluate(i => [i.naturalWidth, i.naturalHeight, i.clientWidth / i.clientHeight]); assert.ok(Math.abs(caja[2] - 900 / 1600) < 0.02, 'se ve entera');
      await boton('Usar esta foto').click(); await page.getByLabel('Cuántos tenés').fill('6'); await boton('Guardar producto').click(); await expect(page.getByText(/Producto .*cread/i).first()).toBeVisible();
      const escoba = await M.Producto.findOne({ where: { forrajeriaId: t.id, codigo: inventado } }); assert.deepEqual([Number(escoba.stock), Number(escoba.costo)], [6, 2000]); assert.ok(escoba.imagen && Number(escoba.precioVenta) > 2000);
      const fila = page.locator('.ps-tabla tbody tr', { hasText: 'Puré de tomate' }); await fila.getByRole('button', { name: 'Cambiar foto' }).click();
      const modal = page.getByRole('dialog', { name: /Foto de Puré/ }); await expect(modal.getByText('Esta es la foto de ahora. ¿Está bien?')).toBeVisible();
      assert.ok(await modal.locator('.mf-foto-vista').evaluate(i => i.clientWidth <= i.naturalWidth + 2), 'la foto chica no se agranda'); await page.foto('390-foto-cambiar');
      await modal.locator('input[data-foto=camara]').setInputFiles(FOTO_CELULAR); await modal.getByRole('button', { name: 'Usar esta foto' }).click(); await expect(modal).toHaveCount(0);
      const antes = pure.imagen; await pure.reload(); assert.notEqual(pure.imagen, antes); assert.deepEqual(page.errores, []);
      ok('alta rápida de algo que no está en ningún lado; foto con la cámara, vista entera; se cambió la foto que vino del súper.');

      // Remito con IA en modo fácil, con el Excel de test_fixtures.
      await producto({ nombre: 'Alimento Raza Adultos 20kg', codigo: 'EST-001', costo: '15000', precioVenta: '21000', stock: 0 });
      columnasIA = { codigo: 'A', descripcion: 'B', costoUnitario: 'E', cantidad: 'G' };
      const prov = await M.Proveedor.create({ forrajeriaId: t.id, nombre: 'Distribuidora Prueba' });
      await page.goto(`${url}/ingreso-mercaderia`); await boton('Foto de la factura o remito').click();
      await page.locator('input[type=file]:not([capture])').setInputFiles(path.join(FIX, 'precios_estandar.xlsx')); await boton('Leer factura').click();
      await expect(page.getByText(/Producto 1 de \d/)).toBeVisible({ timeout: 20000 }); await foto('390-remito-renglon');
      assert.equal(await M.StockMovimiento.count({ where: { forrajeriaId: t.id, motivo: 'Llegó mercadería' } }), 4);
      let corregido = false;
      for (let i = 0; i < 12 && await page.locator('.lm-guiado').count(); i++) {
        if (!corregido) { await page.locator('.lm-guiado').getByRole('button', { name: 'Corregir' }).click(); await page.getByLabel('¿Cuántos llegaron?').fill('38'); await foto('390-remito-corregir'); await boton('Listo, ya lo corregí').click(); corregido = true; }
        const si = page.locator('.lm-guiado').getByRole('button', { name: 'Sí', exact: true });
        if (await si.count()) await si.click(); else await boton('Es un producto nuevo').click();
      }
      await expect(page.getByText('Ya revisaste todo')).toBeVisible(); await page.getByLabel('Proveedor').selectOption(String(prov.id)); await page.getByLabel('Comprobante').selectOption('Remito'); await page.getByLabel('Número').fill('0001-00000123'); await foto('390-remito-final');
      await boton('Terminar y sumar al stock').click(); await expect(page.getByText(/Entraron al stock/)).toBeVisible({ timeout: 15000 });
      const alimento = await M.Producto.findOne({ where: { forrajeriaId: t.id, nombre: 'Alimento Raza Adultos 20kg' } }), comedero = await M.Producto.findOne({ where: { forrajeriaId: t.id, nombre: { [require('../../backend/node_modules/sequelize').Op.like]: 'Comedero%' } } });
      assert.deepEqual([Number(alimento.stock), Number(comedero.stock), Number(comedero.costo)], [38, 15, 2000]);
      ok('remito con IA (lectura simulada) en modo fácil: renglón por renglón, uno corregido, uno nuevo; entra al stock recién con Terminar.');

      // Modo normal: varios seguidos, cantidad antes de escanear y precio en la lista.
      await dueno.update({ modoFacil: false });
      const pc = await entrar(dueno, { width: 1366, height: 768 }); await pc.getByRole('link', { name: 'Ingreso de mercadería' }).click(); await pc.getByRole('tab', { name: 'Escanear y contar' }).click(); await pc.waitForTimeout(500);
      for (const c of [fideos.codigo, fideos.codigo, aceite.codigo]) await pc.escanear(c);
      await expect(pc.getByLabel('Cuántos llegaron de Fideos Moño 500 g')).toHaveValue('2');
      await pc.getByLabel('Cantidad del próximo').fill('24'); await pc.escanear(arroz.codigo); await expect(pc.getByLabel('Cuántos llegaron de Arroz Gallo 1 kg')).toHaveValue('24'); await expect(pc.getByLabel('Cantidad del próximo')).toHaveValue('1');
      await pc.getByLabel('Costo de Arroz Gallo 1 kg').fill('3000'); await expect(pc.getByText(/Antes \$\s2.650, ahora \$\s3.000/)).toBeVisible(); await expect(pc.boton('Terminar y sumar al stock')).toBeDisabled(); await pc.foto('1366-llego-normal');
      await pc.boton('Elegir otro precio').click(); await pc.getByLabel('Precio de venta de unidad', { exact: false }).fill('4500'); await pc.boton('Usar este precio').click(); await pc.boton('Sacar Aceite Natura 900 ml').click();
      await pc.boton('Terminar y sumar al stock').click(); await expect(pc.getByText('Listo, ya está en el stock')).toBeVisible(); await a.reload(); await f.reload(); await ac.reload();
      assert.deepEqual([Number(a.stock), a.precioVenta, Number(f.stock), Number(ac.stock)], [44, '4500.00', 9, 14]); assert.deepEqual(pc.errores, []);
      ok('llegó mercadería (normal): se escanean varios seguidos, cantidad antes de escanear, se revisa la lista y se elige otro precio.');
    },

    async precios() {
      const { t, dueno, producto } = await negocio({ facilDueno: false }), prov = await M.Proveedor.create({ forrajeriaId: t.id, nombre: 'La Serenísima Prueba' });
      const ps = []; for (const [nombre, costo, precioVenta] of [['Leche entera 1 L', '1000', '1500'], ['Manteca 200 g', '2000', '2900'], ['Queso cremoso', '5000', '7500']]) ps.push(await producto({ nombre, costo, precioVenta, proveedorId: prov.id }));
      const precio = async i => (await base(ps[i].id)).precioVenta;
      const page = await entrar(dueno, { width: 1366, height: 768 }), { boton, foto } = page;
      // % por proveedor, dejando uno afuera
      await page.goto(`${url}/precios`); await page.getByLabel('Proveedor').selectOption(String(prov.id)); await page.getByLabel('Porcentaje', { exact: true }).fill('40'); await page.getByLabel('Seleccionar toda la línea').check();
      await page.getByRole('button', { name: /^Aplicar 40 % a 3 productos/ }).click(); const lista = page.getByRole('region', { name: 'Precios que van a cambiar' });
      await expect(lista).toContainText('Antes $ 1.500'); await expect(lista).toContainText('Ahora $ 2.100'); await expect(lista.locator('.lp-pct-mucho')).toHaveCount(3); await expect(boton('Aplicar a 3 productos')).toBeVisible();
      await lista.getByLabel('Cambiar Queso cremoso').uncheck(); await foto('1366-precios-antes-ahora'); await boton('Aplicar a 2 productos').click(); await expect(lista).toHaveCount(0); await expect(page.locator('.success')).toBeVisible();
      assert.deepEqual([await precio(0), await precio(1), await precio(2)], ['2100.00', '4060.00', '7500.00']);
      ok('actualizar precios por %: Antes / Ahora, marca los de más de 30 %, un producto queda afuera.');

      // Lista de precios con IA: la columna del costo no está clara → pregunta
      const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Producto', 'Precio 1', 'Precio 2'], ['Leche entera 1 L', 1100, 1900], ['Manteca 200 g', 2200, 3500], ['Queso cremoso', 5500, 9000]]), 'Lista');
      const archivo = nombre => ({ name: nombre, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) });
      dudaIA = true; columnasIA = { descripcion: 'A' }; await page.goto(`${url}/ingreso-mercaderia`); await page.getByRole('radio', { name: /Lista de precios/ }).click(); await page.locator('input[type=file]:not([capture])').setInputFiles(archivo('lista.xlsx')); await boton('Leer lista').click();
      await expect(page.getByText('¿Cuál es el precio que pagás vos?')).toBeVisible({ timeout: 15000 }); await foto('1366-ia-pregunta-columna'); await page.getByRole('button', { name: /Precio 1/ }).click();
      await boton('Actualizar precios').click({ timeout: 20000 }); await expect(lista.locator('li')).toHaveCount(3); await lista.getByLabel('Cambiar Leche entera 1 L').uncheck(); await foto('1366-ia-antes-ahora'); await boton('Aplicar a 2 productos').click(); await expect(page.getByText(/Se actualizaron/)).toBeVisible();
      assert.equal(await precio(0), '2100.00'); assert.ok(Number(await precio(2)) > 7500); assert.equal(Number((await P(ps[2].id)).costo), 5500); assert.equal(Number((await P(ps[0].id)).costo), 1000); dudaIA = false;
      ok('lista de precios con IA (simulada): pregunta la columna con palabras simples y deja afuera el destildado.');

      // Importar Excel: "Precio" a secas se pregunta
      const libro2 = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro2, XLSX.utils.aoa_to_sheet([['Codigo', 'Producto nombre', 'Precio'], [ps[0].codigo, 'Leche entera 1 L', 1200], [ps[1].codigo, 'Manteca 200 g', 2300]]), 'Hoja');
      await page.goto(`${url}/importaciones`); await page.locator('input[type=file]').setInputFiles({ name: 'precios.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(libro2, { type: 'buffer', bookType: 'xlsx' }) });
      await expect(page.getByText('¿Qué es la columna “Precio”?')).toBeVisible(); await expect(boton('Contestá primero la pregunta de arriba')).toBeDisabled(); await page.getByRole('button', { name: /Lo que me cuesta a mí/ }).click();
      await page.getByRole('button', { name: /Generar Vista Previa/ }).click(); await page.getByLabel('Aplicar Manteca 200 g').uncheck().catch(async () => { await page.getByRole('tab', { name: /Todos/ }).click(); await page.getByLabel('Aplicar Manteca 200 g').uncheck(); }); await foto('1366-importar-antes-ahora');
      await boton('Aplicar a 1 producto').click(); await expect(page.getByText('Historial de Importaciones')).toBeVisible(); assert.equal(Number((await P(ps[0].id)).costo), 1200); assert.notEqual(Number((await P(ps[1].id)).costo), 2300); assert.deepEqual(page.errores, []);
      ok('importar Excel: pregunta qué es "Precio", Antes / Ahora y se aplica solo a lo tildado.');
    },

    async permisos() {
      const { t, vendedor, dueno, producto } = await negocio({ facilVendedor: false, facilDueno: false }); const arroz = await producto({ nombre: 'Arroz Gallo 1 kg', costo: '400', precioVenta: '700' });
      const page = await entrar(vendedor, { width: 1366, height: 768 }), { boton, foto, escanear } = page, respuestas = [];
      page.on('response', async r => { if (r.url().includes('/api/') && /json/.test(r.headers()['content-type'] || '')) respuestas.push([r.url(), await r.text().catch(() => '')]); });
      await expect(page.locator('.ps-tabla')).toContainText('Precio de venta'); await expect(page.locator('.ps-tabla')).not.toContainText('Costo');
      await page.getByRole('link', { name: 'Ventas', exact: true }).click(); await escanear(arroz.codigo); await expect(page.locator('.vc-total')).toContainText('700');
      await boton('Modificar precio de Arroz Gallo 1 kg').click(); await page.getByLabel('Precio de la línea Arroz Gallo 1 kg').fill('600'); await boton('Aplicar precio').click();
      await page.clave('equivocada'); await expect(page.getByText('Esa no es la clave del dueño')).toBeVisible(); await foto('1366-clave-dueno'); await page.clave();
      await expect(page.locator('.vc-total')).toContainText('600'); await expect(page.locator('.vc-manual')).toContainText('autorizó Rosa Dueña');
      await page.getByText('Hacer un descuento').click(); await page.getByLabel('Importe del descuento').fill('50'); await boton('Aplicar descuento').click(); await page.clave(); await expect(page.locator('.vc-total')).toContainText('550');
      assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).includes(claveDueno), 'la clave no queda en el navegador');
      await page.getByRole('button', { name: 'Confirmar venta', exact: true }).click(); await expect(page.locator('.vc-confirmacion')).toContainText('550'); let v = await ultima(t); assert.equal(v.total, '550.00');
      await page.getByRole('tab', { name: 'Historial' }).click(); await boton(`Venta ${v.id}`).click(); await boton('Anular / devolver').click(); await page.getByLabel('Motivo de la anulación').fill('Se arrepintió'); await boton('Confirmar anulación').click(); await foto('1366-anular-clave');
      v = await ultima(t); assert.equal(v.estado, 'confirmada'); await page.clave(); await expect(page.locator('.hv-aviso-anulada')).toContainText('autorizó Rosa Dueña'); v = await ultima(t); assert.equal(v.estado, 'anulada'); assert.equal(Number((await P(arroz.id)).stock), 32);
      await boton('Cerrar detalle').click();
      // Llegó mercadería: el vendedor cuenta (normal y fácil) y el dueño autoriza con su clave.
      const contar = async (p, nombre) => {
        await escanearEn(p, '7790000000000'); await expect(p.getByText(/no está cargado. Apartá ese producto/)).toBeVisible();
        await escanearEn(p, arroz.codigo); if (nombre === '390') { await p.getByLabel('¿Cuántos llegaron?').fill('5'); await p.boton('Seguir').click(); } else await p.getByLabel('Cuántos llegaron de Arroz Gallo 1 kg').fill('8');
        await expect(p.locator('.lm-lista li')).toHaveCount(1); assert.doesNotMatch(await p.locator('main').innerText(), /costo|\$/i);
        const antes = Number((await P(arroz.id)).stock); await p.boton('Terminar y sumar al stock').click(); await expect(p.getByRole('dialog', { name: 'Clave del dueño' })).toContainText('× Arroz Gallo 1 kg'); await p.foto(`${nombre}-vendedor-llego-clave`);
        assert.equal(Number((await P(arroz.id)).stock), antes); await p.clave('equivocada'); await expect(p.getByText('Esa no es la clave del dueño')).toBeVisible(); await p.clave(); await expect(p.getByText('Listo, ya está en el stock')).toBeVisible();
        return Number((await P(arroz.id)).stock) - antes;
      };
      const escanearEn = (p, c) => p.escanear(c);
      await page.getByRole('link', { name: 'Llegó mercadería' }).click(); assert.equal(await contar(page, '1366'), 8);
      await vendedor.update({ modoFacil: true }); const cel = await entrar(vendedor); await cel.getByRole('link', { name: 'Llegó mercadería' }).click(); assert.equal(await contar(cel, '390'), 5); assert.deepEqual(cel.errores, []); await vendedor.update({ modoFacil: false });
      assert.equal((await P(arroz.id)).costo, '400.0000');
      for (const ruta of ['Caja', 'Fiados', 'Productos y stock']) { await page.getByRole('link', { name: ruta, exact: true }).click(); await page.waitForTimeout(500); }
      const conCosto = respuestas.filter(([, x]) => /"[^"]*(costo|ganancia|margen|recargo)[^"]*":/i.test(x)); assert.ok(respuestas.length > 8); assert.deepEqual(conCosto.map(x => x[0]), []); assert.deepEqual(page.errores, []);
      const jefa = await entrar(dueno, { width: 1366, height: 768 }); await jefa.getByRole('link', { name: 'Equipo' }).click(); await expect(jefa.getByText(/Anular la venta #/)).toBeVisible(); await expect(jefa.getByText('Clave equivocada').first()).toBeVisible(); await jefa.foto('1366-permisos-dados');
      await expect(jefa.getByText('Sumar al stock lo que llegó (1 producto)').first()).toBeVisible();
      ok('llegó mercadería como vendedor, en modo normal y fácil: no ve costos y entra al stock recién con la clave del dueño.');
      ok(`vendedor: ${respuestas.length} respuestas de la API sin costos; precio, descuento y anulación piden la clave y queda quién autorizó.`);
      // Sin internet no se puede autorizar
      await page.getByRole('link', { name: 'Ventas', exact: true }).click(); await page.waitForTimeout(500); await escanear(arroz.codigo); await page.context().setOffline(true); await boton('Modificar precio de Arroz Gallo 1 kg').click(); await page.getByLabel('Precio de la línea Arroz Gallo 1 kg').fill('1'); await boton('Aplicar precio').click(); await page.clave(); await expect(page.getByText(/Sin internet no se puede comprobar/)).toBeVisible();
      ok('sin internet no se puede autorizar un precio.');
    },

    async pantallas() {
      const { t, dueno, vendedor, producto } = await negocio(); for (let i = 0; i < 14; i++) await producto({ nombre: `Producto de prueba número ${i + 1}`, precioVenta: String(700 + i * 1000) });
      const flojos = [];
      // Letra de 18 px o más, botones de 56 px y nada que se salga del ancho.
      const revisar = async (page, nombre) => {
        const r = await page.evaluate(() => {
          const visible = e => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return b.width > 1 && b.height > 1 && c.visibility !== 'hidden' && Number(c.opacity) > 0; }, chicos = new Set(), bajos = new Set();
          for (const e of document.querySelectorAll('.modo-facil *')) {
            if (!visible(e)) continue;
            if ([...e.childNodes].some(x => x.nodeType === 3 && x.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 17.9) chicos.add(`${e.tagName}.${e.className}: ${e.textContent.trim().slice(0, 30)} (${getComputedStyle(e).fontSize})`);
            if ((e.tagName === 'BUTTON' || e.classList.contains('mf-btn')) && e.getBoundingClientRect().height < 55) bajos.add(`${e.className || e.tagName}: ${e.textContent.trim().slice(0, 30)} (${Math.round(e.getBoundingClientRect().height)})`);
          }
          return { chicos: [...chicos], bajos: [...bajos], ancho: document.documentElement.scrollWidth - innerWidth };
        });
        if (r.chicos.length || r.bajos.length || r.ancho > 1) flojos.push([nombre, r.ancho, r.chicos.slice(0, 8), r.bajos.slice(0, 8)]);
      };
      await Promise.all([[390, 844], [980, 800], [1366, 768]].flatMap(([width, height]) => [dueno, vendedor].map(async u => {
        const page = await entrar(u, { width, height }), rol = u.rol === 'dueño' ? 'dueno' : 'vendedor';
        const rutas = ['inicio', 'ventas', 'buscar-precio', 'ingreso-mercaderia', 'fiados', 'caja', 'productos', ...(rol === 'dueno' ? ['precios', 'productos?nuevo=1', 'equipo'] : [])];
        for (const ruta of rutas) {
          await page.goto(`${url}/${ruta}`); await page.waitForTimeout(700); const nombre = `${width}-${rol}-${ruta.replace('?nuevo=1', '-nuevo')}`;
          await revisar(page, nombre); await page.foto(nombre);
        }
        assert.deepEqual(page.errores, []);
      })));
      // Modo normal: sin desborde y con los textos nuevos
      await dueno.update({ modoFacil: false });
      for (const width of [390, 980, 1366]) {
        const page = await entrar(dueno, { width, height: 800 }); await expect(page.locator('.ps-precio').first()).toContainText('Precio de venta'); await expect(page.locator('.ps-costo-etiqueta').first()).toBeVisible(); await expect(page.boton('Sumar o corregir stock').first()).toBeVisible();
        const [texto, boton] = await Promise.all([page.locator('.ps-recuadro-foto .ps-recuadro-texto').boundingBox(), page.boton('Ponerles foto').boundingBox()]);
        assert.ok(boton.y >= texto.y + texto.height || boton.x >= texto.x + texto.width, `"Ponerles foto" tapa "Sin foto" a ${width}`); await page.foto(`${width}-normal-productos`);
        await page.goto(`${url}/ventas`); await page.waitForTimeout(500); if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) flojos.push([`${width}-normal-ventas`, 'desborde']);
        await page.goto(`${url}/ingreso-mercaderia`); await page.getByRole('tab', { name: 'Escanear y contar' }).click(); await page.waitForTimeout(300); await page.foto(`${width}-normal-llego`); if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) flojos.push([`${width}-normal-llego`, 'desborde']);
      }
      if (flojos.length) { console.log(JSON.stringify(flojos, null, 1)); throw new Error(`${flojos.length} pantallas con letra chica, botones bajos o desborde.`); }
      ok('390, 980 y 1366 px, dueño y vendedor: letra de 18 px o más, botones de 56 px y nada se sale del ancho; textos nuevos en modo normal.');
    },

    // Carnicería: las tres formas de trabajar, en modo fácil y normal, y sacar un corte en medio de la venta.
    async carniceria() {
      const revisar = async (page, nombre, facil) => {
        await expect(page.getByText('Cargando…')).toHaveCount(0); await page.waitForTimeout(400);
        const r = await page.evaluate(() => ({ ancho: document.documentElement.scrollWidth - innerWidth, chicos: [...document.querySelectorAll('main *')].filter(e => e.getClientRects().length && [...e.childNodes].some(x => x.nodeType === 3 && x.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 18).map(e => e.innerText),
          bajos: [...document.querySelectorAll('main :is(button, input, select)')].filter(e => e.getClientRects().length && e.type !== 'checkbox' && e.getBoundingClientRect().height < 55).map(e => e.innerText || e.ariaLabel || e.className), decimales: /\$[\s\d.]*\d,00/.test(document.querySelector('main').innerText) }));
        assert.ok(r.ancho <= 1, `${nombre}: se sale del ancho`); if (facil) assert.deepEqual([r.chicos, r.bajos, r.decimales], [[], [], false], nombre); await page.foto(nombre);
      };
      const precios = async (page, lista) => { for (const [corte, precio] of lista) await page.getByLabel(`Precio por kilo de ${corte}`).fill(precio); await page.boton('Guardar cortes y precios').click(); };
      const llego = async page => { await page.getByLabel('Kilos que pesó').fill('100'); await page.getByLabel('Cuánto pagué').fill('500.000'); await page.getByLabel('Merma que calculo (kilos)').fill('25'); await expect(page.getByText(/Quedan 75 kg para vender\. Cada kilo te sale \$6\.667/)).toBeVisible(); await page.boton('Guardar').click(); await expect(page.getByRole('status').filter({ hasText: 'Guardada' })).toBeVisible(); };
      const CORTES = [['Asado', '9.000'], ['Cuadrada', '10.500'], ['Nalga', '11000'], ['Puchero', '4000']];
      const vender = async (page, corte, kilos) => { await page.locator('.mf-producto', { hasText: corte }).click(); await page.locator('.vf-unidades button', { hasText: /^(kg|kilos)$/i }).click(); await page.getByLabel(/^Cantidad en/).fill(kilos); await page.boton('Agregar al carrito').click(); };
      const cobrar = async page => { await page.boton('Seguir').click(); await page.boton('Seguir').click(); await page.boton('Sí, cobrar').click(); await expect(page.getByText('Listo, venta guardada')).toBeVisible(); };
      const sinPesar = async ({ dueno, t }) => {
        const page = await entrar(dueno, { width: 390, height: 844 }); await page.foto('carne-390-inicio');
        await page.getByRole('link', { name: 'Carne', exact: true }).click(); await expect(page.getByText('¿Cómo comprás la carne?')).toBeVisible(); await revisar(page, 'carne-390-elegir', true);
        await page.boton('Media res, sin pesar', false).click(); await revisar(page, 'carne-390-cortes', true); await precios(page, CORTES); await llego(page); await llego(page); await expect(page.locator('.cn-quedan strong')).toHaveText('150 kg'); await revisar(page, 'carne-390-junto', true);
        await page.goto(`${url}/ventas`); await expect(page.locator('.mf-producto')).toHaveCount(4); await expect(page.locator('.mf-producto').first()).toContainText('Quedan 150 kg de carne en total'); await revisar(page, 'carne-390-vender', true);
        await vender(page, 'Cuadrada', '18'); await expect(page.locator('.mf-total strong')).toHaveText('$189.000'); await cobrar(page);
        await page.goto(`${url}/carniceria`); await page.boton('Cómo va').click(); await expect(page.locator('.cn-gana')).toContainText('$69.000'); await revisar(page, 'carne-390-va', true);
        await page.boton('Corregir los kilos').click(); await page.getByLabel('¿Cuántos kilos quedan de verdad?').fill('130,5'); await page.boton('Guardar').click(); await expect(page.getByText('Quedan 130,5 kg de carne')).toBeVisible();
        assert.equal((await M.DetalleVenta.findOne({ where: { forrajeriaId: t.id } })).nombreProducto, 'Cuadrada'); assert.deepEqual(page.errores, []);
        // La misma, en modo normal.
        await dueno.update({ modoFacil: false }); const normal = await entrar(dueno, { width: 1366, height: 768 }); await normal.getByRole('link', { name: 'Carne', exact: true }).click(); await revisar(normal, 'carne-1366-normal', false); await normal.goto(`${url}/ventas`); await expect(normal.getByRole('heading', { name: 'Puchero' })).toBeVisible(); await revisar(normal, 'carne-1366-normal-ventas', false); assert.deepEqual(normal.errores, []);
      };
      const pesando = async ({ dueno, vendedor, t }, width, height) => {
        const w = `carne-${width}`, page = await entrar(dueno, { width, height });
        await page.goto(`${url}/carniceria`); await page.boton('Media res, pesando', false).click(); await precios(page, CORTES); await llego(page); await llego(page); await expect(page.locator('.cn-reses section')).toHaveCount(2);
        await page.locator('.cn-reses section', { hasText: 'Media res 1' }).getByRole('button', { name: 'Sacar un corte' }).click(); await page.getByLabel('¿Qué corte?').selectOption({ label: 'Cuadrada' }); await page.getByLabel('¿Cuántos kilos pesó?').fill('9'); await revisar(page, `${w}-sacar`, true); await page.boton('Listo, ya lo pesé').click(); await expect(page.getByText('Entraron 9 kg de Cuadrada')).toBeVisible(); await revisar(page, `${w}-partes`, true);
        // El vendedor vende toda la cuadrada; la próxima sale de la media res 2, sin irse de la venta.
        const v = await entrar(vendedor, { width, height }); await v.goto(`${url}/ventas`); await vender(v, 'Cuadrada', '9'); await expect(v.locator('.mf-total strong')).toHaveText('$94.500'); await cobrar(v); await v.boton('Nueva venta').click();
        const c = v.locator('.mf-producto', { hasText: 'Cuadrada' }); await expect(c).toContainText('Sin cortar. Hay en Media res 2'); await revisar(v, `${w}-sin-cortar`, true); await c.click(); await expect(v.getByLabel('¿De cuál?').locator('option:checked')).toContainText('Media res 2'); await v.getByLabel('¿Cuántos kilos pesó?').fill('9,4'); await v.boton('Listo, ya lo pesé').click();
        await v.locator('.vf-unidades button', { hasText: /^(kg|kilos)$/i }).click(); await v.getByLabel(/^Cantidad en/).fill('2'); await v.boton('Agregar al carrito').click(); await expect(v.locator('.mf-total strong')).toHaveText('$21.000'); await cobrar(v);
        await v.goto(`${url}/carniceria`); await expect(v.locator('.cn-reses section')).toHaveCount(2); assert.doesNotMatch(await v.locator('main').innerText(), /\$|ganancia|cost/i); await expect(v.getByRole('button', { name: 'Terminé' })).toHaveCount(0); assert.deepEqual(v.errores, []);
        await page.reload(); await page.locator('.cn-reses section', { hasText: 'Media res 2' }).getByRole('button', { name: 'Terminé esta media res' }).click(); await expect(page.getByText('Fijate si falta sacar algún corte')).toBeVisible(); await page.boton('Sí, terminé').click(); await expect(page.getByText('El costo de cada corte ya es el real')).toBeVisible(); await expect(page.locator('.cn-reses section', { hasText: 'Media res 2' })).toContainText('90,6 kg de merma'); await revisar(page, `${w}-terminada`, true); assert.equal(await M.MediaRes.count({ where: { forrajeriaId: t.id, estado: 'terminada' } }), 1); assert.deepEqual(page.errores, []);
      };
      const sueltos = async ({ dueno }, otro) => {
        const page = await entrar(dueno, { width: 980, height: 700 }); await page.goto(`${url}/carniceria`); await page.boton('Compro los cortes sueltos', false).click(); await precios(page, CORTES); await expect(page.getByRole('link', { name: 'Cargar lo que llegó' })).toBeVisible(); await revisar(page, 'carne-980-sueltos', false);
        const p2 = await entrar(otro.dueno); await expect(p2.getByRole('link', { name: 'Llegó mercadería' })).toBeVisible(); await expect(p2.getByRole('link', { name: 'Carne' })).toHaveCount(0); assert.deepEqual([...page.errores, ...p2.errores], []);
      };
      // Los negocios, de a uno: varios altas juntas en una base vacía se traban entre sí.
      // El superadmin le da "También vende carne" a un almacén, desde Más ▾, y se la saca.
      const almacen = async ({ dueno, t }) => {
        const admin = await M.Usuario.create({ forrajeriaId: null, nombre: 'Admin', usuario: `admin-${crypto.randomUUID().slice(0, 6)}`, passwordHash: await bcrypt.hash('clave-del-vendedor', 4), rol: 'superadmin' });
        const a = await entrar(admin, { width: 1366, height: 768 }); await a.goto(`${url}/administracion`); const fila = a.locator('.adm-tabla tr', { hasText: t.nombre });
        const elegir = async texto => { await a.getByRole('button', { name: `Más acciones para ${t.nombre}` }).click(); await a.getByRole('menuitem', { name: texto }).click(); await a.foto(`carne-admin-${texto.slice(0, 5)}`); };
        await elegir('También vende carne'); await a.boton('Darle acceso').click(); await expect(fila).toContainText('Almacén + Carne'); await a.foto('carne-admin-lista');
        const page = await entrar(dueno); await page.getByRole('link', { name: 'Carne', exact: true }).click(); await expect(page.getByText('¿Cómo comprás la carne?')).toBeVisible();
        await elegir('Sacarle la parte de carne'); await a.boton('Sacar').click(); await expect(fila).not.toContainText('+ Carne');
        await page.goto(`${url}/inicio`); await expect(page.getByRole('link', { name: 'Llegó mercadería' })).toBeVisible(); await expect(page.getByRole('link', { name: 'Carne', exact: true })).toHaveCount(0); assert.deepEqual([...a.errores, ...page.errores], []);
      };
      const n = []; for (const d of [{ rubro: 'carniceria' }, { rubro: 'carniceria' }, { rubro: 'carniceria' }, { rubro: 'carniceria', facilDueno: false }, {}, {}]) n.push(await negocio(d));
      await Promise.all([sinPesar(n[0]), pesando(n[1], 980, 535), pesando(n[2], 390, 844), sueltos(n[3], n[4]), almacen(n[5])]);
      ok('carnicería: sin pesar, pesando cada corte y cortes sueltos; se saca un corte en medio de la venta; el vendedor no ve plata; otros rubros no la ven, salvo que el superadmin se la dé.');
    },

    // Diseño del modo fácil: qué entra en la pantalla con 0, 1 y 8 productos, en los tres tamaños.
    async diseno() {
      const { t, dueno, producto } = await negocio(), dibujo = (w, h, rgb) => `/api/imagenes-productos/prueba-${w}-${h}-${rgb.join('-')}.png`;
      const suelto = async (nombre, kilo, bolsa, kg, imagen) => {
        const p = await M.Producto.create({ forrajeriaId: t.id, nombre, categoria: 'Perros', modoCalculoPrecio: 'manual', unidadVenta: 'kg', unidadBase: 'kg', permiteDecimal: true, costo: '10', precioVenta: kilo, stock: '50', imagen });
        for (const x of [{ nombre: '1 kilo', factor: '1.000', precioVenta: kilo, esBase: true, permiteDecimal: true }, { nombre: `Bolsa ${kg} kg`, factor: `${kg}.000`, precioVenta: bolsa }]) await M.PresentacionProducto.create({ forrajeriaId: t.id, productoId: p.id, activo: true, ...x });
      };
      await suelto('Agro Can Adultos 15 kg', '1400.00', '19200.00', 15, dibujo(70, 100, [179, 84, 30]));
      const lista = [['Aceite Natura 900 ml', '2500', 40, 110], ['Bizcochos Don Satur 200 g', '1100'], ['Café La Virginia 250 g', '6890'], ['Coca-Cola 2,25 L', '3900'], ['Leche La Serenísima entera larga vida 1 L', '1480'], ['Puré de tomate Marolio 520 g', '950', 110, 60], ['Yerba Playadito 1 kg', '4300'], ['Zapallo en cubos', '1264350']], ps = [];
      for (const [nombre, precioVenta, w, h] of lista) { const p = await producto({ nombre, precioVenta }); if (w) await M.Producto.update({ imagen: dibujo(w, h, [200, 40, 40]) }, { where: { id: p.id } }); ps.push(p); }
      const dentro = (page, sel) => page.locator(sel).evaluateAll(es => es.every(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.top >= 0 && b.bottom <= innerHeight + 1; }));
      const comun = async (page, nombre) => {
        const r = await page.evaluate(() => {
          const v = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden', todo = [...document.querySelectorAll('.modo-facil *')].filter(v);
          const letra = new Set(todo.filter(e => [...e.childNodes].some(x => x.nodeType === 3 && x.textContent.trim())).map(e => getComputedStyle(e).fontSize));
          return { ancho: document.documentElement.scrollWidth - innerWidth, letra: [...letra], decimales: /\$[\s\d.]*\d,00/.test(document.querySelector('main').innerText),
            verdes: todo.filter(e => /^(BUTTON|A)$/.test(e.tagName) && getComputedStyle(e).backgroundColor === 'rgb(11, 107, 79)').map(e => e.innerText.trim()),
            cortados: todo.filter(e => /^(BUTTON|A|P|STRONG)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 1 && e.clientWidth).map(e => e.innerText) };
        });
        assert.ok(r.ancho <= 1, `${nombre}: se sale del ancho`); assert.equal(r.decimales, false, `${nombre}: importes con ,00`); assert.ok(r.verdes.length <= 1, `${nombre}: un solo botón verde (${r.verdes})`); assert.deepEqual(r.cortados, [], nombre);
        assert.deepEqual(r.letra.filter(x => !['18px', '19px', '20px', '28px', '40px'].includes(x)), [], `${nombre}: tamaños de letra`);
      };
      await Promise.all([[390, 844], [980, 535], [1366, 768]].map(async ([width, height]) => {
        const page = await entrar(dueno, { width, height }), { boton, foto } = page, w = `diseno-${width}`;
        await page.route(/imagenes-productos\/prueba-/, r => { const [, an, al, ...c] = r.request().url().match(/prueba-(\d+)-(\d+)-(\d+)-(\d+)-(\d+)/).map(Number); return r.fulfill({ contentType: 'image/png', body: imagen(an * 3, al * 3, c) }); });
        await expect(page.locator('.mf-inicio-boton')).toHaveCount(5); await foto(`${w}-inicio`); await comun(page, `${w} inicio`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `${w}: el inicio entra sin bajar`);
        await boton('Más opciones').click(); await expect(page.getByRole('link', { name: 'Reportes' })).toBeVisible(); await foto(`${w}-inicio-mas`); await boton('Más opciones').click();
        await page.getByRole('link', { name: 'Vender', exact: true }).click(); await expect(page.locator('.mf-producto')).toHaveCount(9); await page.waitForTimeout(500);
        // 0 productos: una fila entera a la vista, alturas parejas y fotos sin deformar.
        const m = await page.evaluate(() => { const pie = document.querySelector('.mf-lleva-pie').getBoundingClientRect(), tope = innerWidth < 900 ? pie.top : innerHeight, c = [...document.querySelectorAll('.mf-producto')].map(e => e.getBoundingClientRect()), y = c[0].top;
          return { fila: c.filter(r => r.top === y).every(r => r.bottom <= tope), altos: new Set(c.map(r => Math.round(r.height))).size, fotos: [...document.querySelectorAll('img.mf-p-foto')].map(i => [i.naturalWidth > 0, getComputedStyle(i).objectFit, i.clientWidth]), iconos: document.querySelectorAll('.mf-p-icono svg').length }; });
        assert.ok(m.fila, `${w}: una fila entera de productos`); assert.equal(m.altos, 1, `${w}: tarjetas de igual altura`); assert.deepEqual(m.fotos, Array(3).fill([true, 'scale-down', 84])); assert.equal(m.iconos, 6);
        const agro = page.locator('.mf-producto', { hasText: 'Agro Can' }); await expect(agro.getByRole('button')).toHaveText([/^Por kilo\s*\$1\.400$/, /^Bolsa\s*\$19\.200$/]);
        const barra = async cuando => { assert.ok(await dentro(page, '.mf-total, .mf-lleva-pie .mf-btn-principal'), `${w}: total y Seguir a la vista ${cuando}`); };
        await barra('con 0'); await expect(boton('Seguir')).toBeDisabled(); await foto(`${w}-vender-0`); await comun(page, `${w} vender 0`);
        await agro.getByRole('button', { name: /1 kilo/ }).click(); await page.getByLabel('Cantidad en gramos').fill('350'); await boton('Agregar al carrito').click(); await expect(page.locator('.mf-total strong')).toHaveText('$490'); await page.waitForTimeout(2300);
        await barra('con 1'); await foto(`${w}-vender-1`); await comun(page, `${w} vender 1`);
        // Toda la tarjeta agrega.
        for (const [nombre] of lista.slice(0, 7)) await page.locator('.mf-producto', { hasText: nombre }).click({ position: { x: 30, y: 30 } });
        await expect(page.locator('.mf-carrito li')).toHaveCount(8); await expect(page.locator('.mf-total strong')).toHaveText('$21.610'); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(2300); await barra('con 8'); await foto(`${w}-vender-8`); await comun(page, `${w} vender 8`);
        if (width < 900) { await expect(page.locator('.mf-carrito')).toBeHidden(); await page.locator('button.mf-total').click(); await foto(`${w}-carrito-abierto`); await comun(page, `${w} carrito`); }
        await expect(page.getByText('Cambiar precio')).toHaveCount(0); await boton('Más opciones de Yerba Playadito 1 kg').click(); await expect(boton('Cambiar precio')).toBeVisible(); await foto(`${w}-puntos`);
        await boton('Cambiar precio').click(); await page.getByLabel(/¿Cuánto le cobrás/).fill('4000'); await boton('Usar este precio').click(); await expect(page.locator('.mf-total strong')).toHaveText('$21.310');
        if (width < 900) { await page.locator('.mf-lleva-cab').getByRole('button', { name: 'Cerrar' }).click(); await expect(page.locator('.mf-carrito')).toBeHidden(); }
        // Cómo paga: medios, "¿Con cuánto paga?" y el vuelto, sin bajar.
        await boton('Seguir').click(); const pieY = () => page.locator('.mf-barra-total').evaluate(e => e.getBoundingClientRect().top);
        const entra = async () => { const y = await pieY(); return page.locator('.mf-medios button, .vc-efectivo, .vc-vuelto').evaluateAll((es, y) => es.every(e => e.getBoundingClientRect().bottom <= y), y); };
        await expect(page.getByText('¿Con cuánto paga?')).toBeVisible(); assert.ok(await entra(), `${w}: cómo paga entra sin bajar`); await boton('Sumar un billete de $20.000').click(); await boton('Sumar un billete de $2.000').click(); await expect(page.locator('.vc-vuelto')).toContainText('$690'); await foto(`${w}-paga`); assert.ok(await entra(), `${w}: el vuelto también`); await comun(page, `${w} paga`);
        await boton('Seguir').click(); await foto(`${w}-confirmar`); await comun(page, `${w} confirmar`); await boton('Sí, cobrar').click(); await expect(page.getByText('Listo, venta guardada')).toBeVisible(); await foto(`${w}-listo`); await comun(page, `${w} listo`); await boton('Nueva venta').click();
        // Ventas hechas
        await boton('Ver las ventas hechas').click(); await expect(page.locator('.hv-fila').first()).toBeVisible(); await expect(page.getByLabel('Período')).toBeHidden(); await foto(`${w}-hechas`); await comun(page, `${w} hechas`);
        await page.getByText('Filtrar', { exact: false }).first().click(); await expect(page.getByLabel('Período')).toBeVisible(); await page.getByLabel('Período').selectOption('todo'); await foto(`${w}-hechas-filtros`); await page.locator('.hv-fila').first().click();
        const x = await boton('Cerrar detalle').boundingBox(); assert.ok(x.width >= 56 && x.height >= 56, `${w}: X grande`); await foto(`${w}-hechas-detalle`); await comun(page, `${w} detalle`); await boton('Cerrar detalle').click();
        // Caja
        await page.goto(`${url}/caja`); await expect(page.locator('.caja-facil-hay')).toHaveText(/^Tiene que haber \$[\d.]+ en la caja$/); await expect(page.getByRole('heading', { name: 'Movimientos del turno' })).toBeHidden(); assert.ok(await dentro(page, '.caja-facil .mf-btn-principal')); await foto(`${w}-caja`); await comun(page, `${w} caja`);
        await page.getByText('Ver detalle', { exact: true }).first().click(); await expect(page.getByRole('heading', { name: 'Movimientos del turno' })).toBeVisible(); await page.screenshot({ path: path.join(SHOTS, `${w}-caja-detalle.png`), fullPage: true });
        await boton('Cerrar caja').click(); await page.getByLabel('¿Cuánto efectivo contaste realmente?').fill('5000'); await expect(boton('Revisar cierre')).toBeVisible(); await foto(`${w}-caja-cerrar`); assert.deepEqual(page.errores, []);
      }));
      ok('diseño a 390x844, 980x535 y 1366x768: inicio sin bajar, una fila de productos, total y Seguir siempre a la vista con 0, 1 y 8, cómo paga sin bajar, un solo botón verde, sin ",00", Caja y Ventas hechas.');
    }
  };
  try { for (const [nombre, correr] of Object.entries(partes)) if (!PARTE || PARTE === nombre) await correr(); }
  catch (e) { let i = 0; for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: path.join(SHOTS, `falla-${PARTE || 'todo'}-${i++}.png`) }).catch(() => {}); throw e; }
  finally { await browser.close(); server.close(); superFalso.close(); }
})().then(() => 0, e => { console.error(e); return 1; }).then(async codigo => { await db.close().catch(() => {}); process.exit(codigo); });
