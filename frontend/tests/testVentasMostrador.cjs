// Pantalla de Ventas en el mostrador: fotos, caja, vuelto, carrito, medios de pago, stock, ticket, offline y lector.
// Backend real + frontend compilado, contra una base de pruebas.
// Uso: npx vite build && DB_NAME=forrajeria_test_xxx NODE_ENV=test node tests/testVentasMostrador.cjs
const path = require('path'); process.chdir(path.resolve(__dirname, '../../backend'));
require('../../backend/node_modules/dotenv').config();
if (!/test/i.test(process.env.DB_NAME || '')) throw new Error('Usar base de pruebas.');
// Nada sale a internet ni al supermercado durante la prueba.
Object.assign(process.env, { SUPER_URL: '', SUPER_CLAVE: '', MERCADOPAGO_MOCK: 'true' });
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { PNG } = require('pngjs');
const db = require('../../backend/src/config/database'), M = require('../../backend/src/models');
const cajaService = require('../../backend/src/services/cajaService');
const crypto = require('crypto'), bcrypt = require('../../backend/node_modules/bcryptjs');
const app = require('../../backend/src/app');

// Fotos de prueba: franja roja arriba, verde al medio y azul abajo, para ver si se recorta algo.
function foto(ancho, alto) {
  const png = new PNG({ width: ancho, height: alto });
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {
    const c = y < alto * 0.15 ? [230, 0, 0] : y >= alto * 0.85 ? [0, 0, 230] : [0, 160, 0];
    png.data.set([...c, 255], (y * ancho + x) * 4);
  }
  return PNG.sync.write(png);
}
const FOTOS = { 'prueba-botella.png': foto(200, 800), 'prueba-chica.png': foto(120, 120) };
/** Rectángulo de colores de la foto dentro de la captura, y si se ven la franja de arriba y la de abajo. */
async function mirarFoto(loc) {
  await loc.scrollIntoViewIfNeeded();
  await expect.poll(() => loc.evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
  const png = PNG.sync.read(await loc.screenshot());
  let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, rojo = 0, azul = 0;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const [r, g, b] = png.data.subarray((y * png.width + x) * 4);
    const esRojo = r > 180 && g < 70 && b < 70, esAzul = b > 180 && r < 70 && g < 70, esVerde = g > 120 && r < 70 && b < 70;
    if (esRojo) rojo++; if (esAzul) azul++;
    if (esRojo || esAzul || esVerde) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { ancho: x1 - x0 + 1, alto: y1 - y0 + 1, entera: rojo > 0 && azul > 0 };
}

(async () => {
  const inicio = Date.now(), id = crypto.randomUUID().slice(0, 6), password = crypto.randomUUID(), date = new Date(Date.now() + 86400000 * 5);
  const tenant = await M.Forrajeria.create({ nombre: `Mostrador ${id}`, estadoSuscripcion: 'ACTIVA', fechaVencimiento: date, fechaLimiteTolerancia: date });
  const hash = await bcrypt.hash(password, 4);
  const owner = await M.Usuario.create({ forrajeriaId: tenant.id, nombre: 'Dueño', usuario: `mostrador-${id}`, passwordHash: hash, rol: 'dueño' });
  await M.Usuario.create({ forrajeriaId: null, nombre: 'Admin', usuario: `admin-${id}`, passwordHash: hash, rol: 'superadmin' });
  const crear = async (d, pres) => {
    const p = await M.Producto.create({ forrajeriaId: tenant.id, categoria: 'Almacén', modoCalculoPrecio: 'manual', unidadVenta: d.unidadBase || 'unidad', unidadBase: 'unidad', costo: '10', ...d });
    for (const x of pres || [{ nombre: 'unidad', factor: '1.000', precioVenta: d.precioVenta, esBase: true }]) await M.PresentacionProducto.create({ forrajeriaId: tenant.id, productoId: p.id, activo: true, ...x });
    return p;
  };
  const codigo = `779${String(Date.now()).slice(-10)}`;
  const F = '/api/imagenes-productos/';
  const botella = await crear({ nombre: `Aceite ${id}`, codigo, precioVenta: '1500.00', stock: '40', imagen: `${F}prueba-botella.png` });
  const chico = await crear({ nombre: `Arroz ${id}`, precioVenta: '1000.00', stock: '32', imagen: `${F}prueba-chica.png` });
  const sinFoto = await crear({ nombre: `Azúcar ${id}`, precioVenta: '500.00', stock: '20' });
  const suelto = await crear({ nombre: `Balanceado ${id}`, categoria: 'Perros', unidadBase: 'kg', permiteDecimal: true, precioVenta: '2000.00', stock: '20' }, [
    { nombre: '1 kilo', factor: '1.000', precioVenta: '2000.00', esBase: true, permiteDecimal: true }, { nombre: 'Bolsa 15 kg', factor: '15.000', precioVenta: '27000.00' }]);
  for (let i = 0; i < 24; i++) await crear({ nombre: `Relleno ${String(i).padStart(2, '0')} ${id}`, precioVenta: '100.00', stock: '9' });
  await M.ClienteCuenta.create({ forrajeriaId: tenant.id, nombre: 'Juana Pérez', telefono: '3511234567', limite: null, fechaLimitePago: null });
  await M.CatalogoReferencia.create({ clave: codigo.slice(0, 12), codigo: codigo.slice(0, 12), nombre: `Vinagre ${id}`, marca: 'X', categoria: 'Almacén', imagen: `${F}prueba-botella.png` });

  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const shots = path.resolve(__dirname, '../test-results/mostrador'); require('fs').mkdirSync(shots, { recursive: true });
  const ok = t => console.log(`OK ${t}`);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const abrir = async (usuario, viewport) => {
      const context = await browser.newContext({ viewport }), page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.errores = []; page.on('pageerror', e => page.errores.push(e.message));
      await page.route(/\/api\/imagenes-productos\/prueba-/, r => r.fulfill({ contentType: 'image/png', body: FOTOS[r.request().url().split('/').pop()] }));
      await page.addInitScript(() => { window.print = () => { window.__ticket = document.querySelector('.tk-hoja')?.textContent; }; });
      await page.goto(url); await page.getByLabel('Usuario', { exact: true }).fill(usuario); await page.getByLabel('Contraseña', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Ingresar', exact: true }).click(); await expect(page.locator('nav')).toBeVisible();
      return page;
    };
    const page = await abrir(owner.usuario, { width: 1366, height: 768 });
    const agregar = (p, pres = 'unidad') => page.getByRole('button', { name: `Agregar ${p.nombre} - ${pres}`, exact: true }).click();
    const linea = p => page.locator('.vc-linea', { hasText: p.nombre });
    const confirmar = page.getByRole('button', { name: 'Confirmar venta', exact: true });
    const medio = t => page.getByRole('group', { name: 'Medio de pago' }).getByRole('button', { name: t, exact: true });
    const paga = page.getByLabel('Paga con');
    const aprobada = page.locator('.vc-confirmacion');
    const nueva = () => page.getByRole('button', { name: 'Nueva venta' }).click();
    const caja = () => M.Caja.findOne({ where: { forrajeriaId: tenant.id, estado: 'abierta' } });
    const stock = async p => Number((await M.Producto.findByPk(p.id)).stock);
    const ultima = () => M.Venta.findOne({ where: { forrajeriaId: tenant.id }, order: [['id', 'DESC']] });
    const foto = nombre => page.screenshot({ path: path.join(shots, `${nombre}.png`) });

    // ---- Caja cerrada ----
    await page.goto(`${url}/ventas`);
    await expect(page.locator('.vc-caja-cerrada')).toContainText('necesitás una caja abierta');
    await agregar(chico);
    await expect(page.locator('.vc-total')).toContainText('1.000,00');
    await page.waitForTimeout(500);
    await expect(confirmar).toBeDisabled();
    await page.keyboard.press('F12'); await page.waitForTimeout(300);
    assert.equal(await M.Venta.count({ where: { forrajeriaId: tenant.id } }), 0);
    await foto('caja-cerrada');
    ok('caja cerrada: cartel rojo, botón bloqueado y F12 no vende.');

    // ---- Caja abierta y caja vieja ----
    await cajaService.abrir(tenant.id, owner, { saldoInicial: '5000' });
    await page.reload();
    await expect(page.locator('.vc-caja-abierta')).toContainText(/Caja abierta desde \d{2}\/\d{2}\/\d{4}/);
    await expect(page.getByText('necesitás una caja abierta')).toHaveCount(0);
    await expect(page.locator('.vc-caja-vieja')).toHaveCount(0);
    await (await caja()).update({ fechaApertura: new Date(Date.now() - 30 * 3600000) });
    await page.reload();
    await expect(page.locator('.vc-caja-vieja')).toContainText('más de 24 horas');
    await page.goto(`${url}/caja`);
    await expect(page.locator('.caja-vieja')).toContainText('Conviene rendirla y cerrarla');
    await page.goto(`${url}/ventas`);
    ok('caja abierta: muestra desde cuándo; con 30 h avisa en Ventas y en Caja.');

    // ---- Efectivo con vuelto (la caja vieja no bloquea) ----
    await agregar(chico); await agregar(chico);
    await expect(page.locator('.vc-total')).toContainText('2.000,00');
    await expect(confirmar).toBeEnabled();
    await paga.fill('1.500');
    await expect(page.locator('.vc-vuelto')).toContainText(/Faltan.*500,00/);
    await expect(confirmar).toBeDisabled();
    await page.keyboard.press('F12'); await page.waitForTimeout(200);
    assert.equal(await M.Venta.count({ where: { forrajeriaId: tenant.id } }), 0);
    await page.getByRole('button', { name: 'Importe justo' }).click();
    await expect(paga).toHaveValue('2.000'); await expect(page.locator('.vc-vuelto')).toContainText(/Vuelto.*0,00/);
    await page.getByRole('button', { name: 'Borrar lo que paga' }).click();
    await page.getByRole('button', { name: 'Sumar un billete de $2.000' }).click();
    await page.getByRole('button', { name: 'Sumar un billete de $1.000' }).click();
    await expect(paga).toHaveValue('3.000');
    await paga.fill('10.000');
    await expect(page.locator('.vc-vuelto')).toContainText(/Vuelto.*8\.000,00/);
    await foto('vuelto-1366');
    await expect(confirmar).toBeEnabled(); await page.keyboard.press('F12');
    await expect(aprobada).toContainText(/Vuelto.*8\.000,00/);
    let v = await ultima();
    assert.equal(v.medioPago, 'efectivo'); assert.equal(v.total, '2000.00');
    assert.equal((await caja()).saldoFinalEsperado, '7000.00'); assert.equal(await stock(chico), 30);
    ok('efectivo: falta plata bloquea (también F12); billetes, importe justo y vuelto; la caja sumó $2.000 y no $10.000.');

    // ---- Ticket, WhatsApp y nueva venta ----
    await page.getByRole('button', { name: 'Imprimir ticket' }).click();
    const ticket = await page.evaluate(() => window.__ticket);
    for (const t of [tenant.nombre, `Venta #${v.id}`, chico.nombre, '2.000,00', '10.000,00', '8.000,00', 'no válido como factura']) assert.ok(ticket.includes(t), `Falta "${t}" en el ticket: ${ticket}`);
    const pdf = (await page.pdf({ path: path.join(shots, 'ticket.pdf'), width: '80mm', height: '150mm' })).toString('latin1');
    assert.equal((pdf.match(/\/Type\s*\/Page\b/g) || []).length, 1, 'El ticket tiene que salir en una sola hoja.');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.tk-hoja')).toHaveCount(0);
    const wa = decodeURIComponent(await page.getByRole('link', { name: 'Enviar por WhatsApp' }).getAttribute('href'));
    assert.ok(wa.startsWith('https://wa.me/?text=') && wa.includes(`Venta #${v.id}`) && wa.includes('TOTAL'));
    await foto('despues-de-vender');
    await nueva();
    await expect(aprobada).toHaveCount(0); await expect(page.locator('#venta-buscar-producto')).toBeFocused();
    ok('después de vender: ticket en una sola hoja, WhatsApp con el detalle y "Nueva venta" con el foco en el buscador.');

    // ---- Débito, crédito, mixta y fiada ----
    for (const [boton, valor] of [['Débito', 'debito'], ['Crédito', 'credito']]) {
      await agregar(sinFoto); await medio(boton).click();
      await expect(medio(boton)).toHaveAttribute('aria-pressed', 'true'); await expect(paga).toHaveCount(0);
      await expect(confirmar).toBeEnabled(); await confirmar.click(); await expect(aprobada).toContainText(boton);
      v = await ultima(); assert.equal(v.medioPago, valor); assert.equal(v.total, '500.00'); await nueva();
    }
    assert.equal((await caja()).saldoFinalEsperado, '7000.00');
    await agregar(botella); await medio('Mixto').click(); await page.getByLabel('Monto en efectivo').fill('600');
    await expect(confirmar).toBeEnabled(); await confirmar.click();
    await page.getByRole('button', { name: 'Me llegó la transferencia' }).click(); await expect(aprobada).toContainText('Venta aprobada');
    v = await ultima(); assert.equal(v.montoEfectivo, '600.00'); assert.equal(v.montoTransferencia, '900.00');
    assert.equal((await caja()).saldoFinalEsperado, '7600.00'); await nueva();
    await agregar(botella); await medio('Fiado').click(); await page.getByRole('button', { name: /Juana Pérez/ }).click();
    await page.getByRole('button', { name: 'Fiar a Juana' }).click(); await expect(aprobada).toContainText('Fiado aprobado a Juana Pérez');
    assert.ok((await page.getByRole('link', { name: 'Enviar por WhatsApp' }).getAttribute('href')).startsWith('https://wa.me/5493511234567?'));
    v = await ultima(); assert.equal(v.medioPago, 'fiado'); assert.equal((await caja()).saldoFinalEsperado, '7600.00'); await nueva();
    ok('débito, crédito, mixta y fiada: se registran bien y en la caja entra solo la parte en efectivo.');

    // ---- Por peso y por importe ----
    const kilo = page.locator('.venta-producto-card', { hasText: suelto.nombre }).locator('.fraccionable');
    await kilo.click(); await page.getByLabel('Cantidad en gramos').fill('400'); await page.getByRole('button', { name: 'Agregar al carrito' }).click();
    await expect(page.locator('.vc-agregado')).toContainText('400 g');
    await expect(page.locator('#venta-buscar-producto')).toBeFocused();
    await kilo.click(); await page.getByRole('tab', { name: /Por importe/ }).click(); await page.getByLabel('Importe en pesos').fill('1200'); await page.getByRole('button', { name: 'Agregar al carrito' }).click();
    await expect(page.locator('.vc-total')).toContainText('2.000,00'); await expect(confirmar).toBeEnabled(); await confirmar.click();
    await expect(aprobada).toContainText('Venta aprobada'); assert.equal(await stock(suelto), 19); await nueva();
    ok('por peso (400 g) + por importe ($1.200 = 600 g): $2.000 y baja 1 kg de stock.');

    // ---- Más de lo que hay ----
    const antes = await stock(chico);
    await agregar(chico); await linea(chico).getByRole('spinbutton').fill('50');
    await expect(linea(chico)).toContainText(`Hay ${antes}, pediste 50`); await expect(linea(chico)).toHaveClass(/vc-linea-falta/);
    await page.waitForTimeout(500); await expect(confirmar).toBeDisabled(); await expect(page.locator('.ventas-pagina > .error')).toHaveCount(0);
    await foto('stock-insuficiente');
    await page.getByRole('button', { name: `Usar ${antes}` }).click();
    await expect(linea(chico).getByRole('spinbutton')).toHaveValue(String(antes)); await expect(linea(chico)).not.toHaveClass(/vc-linea-falta/); await expect(confirmar).toBeEnabled();
    // Mismo producto en dos renglones (bolsa de 15 kg + 10 kg, hay 19 kg): se marca el que se pasa.
    await page.locator('.venta-producto-card', { hasText: suelto.nombre }).getByRole('button', { name: /Bolsa 15 kg/ }).first().click();
    await agregar(suelto, 'Bolsa 15 kg');
    await kilo.click(); await page.getByRole('button', { name: 'kg', exact: true }).click(); await page.getByLabel('Cantidad en kilos').fill('4'); await page.getByRole('button', { name: 'Agregar al carrito' }).click();
    // La ventana no deja pasar 10 kg: dice cuánto queda y que ya hay una bolsa en el carrito.
    await page.getByRole('button', { name: `Cambiar cantidad de ${suelto.nombre}: 4 kg` }).click(); await page.getByLabel('Cantidad en gramos').fill('10000');
    await expect(page.locator('.vf-falta')).toContainText('Pusiste 10 kg y quedan 4 kg'); await expect(page.locator('.vf-falta')).toContainText('Ya hay 15 kg de este producto en el carrito'); await expect(page.getByRole('button', { name: 'Actualizar carrito' })).toBeDisabled();
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click(); await expect(confirmar).toBeEnabled();
    // Se suma otra bolsa y ya no alcanza: el renglón lo dice en grande y no deja confirmar.
    await M.Producto.update({ stock: '17' }, { where: { id: suelto.id } }); await page.getByLabel('Descuento').fill('2');
    await expect(page.locator('.vc-falta')).toHaveCount(1); await expect(page.locator('.vc-falta')).toContainText('Pusiste 4 kg y hay 2 kg'); await expect(confirmar).toBeDisabled();
    await page.getByRole('button', { name: 'Usar 2 kg' }).click(); await expect(confirmar).toBeEnabled(); await M.Producto.update({ stock: '19' }, { where: { id: suelto.id } });
    // Otro equipo vende mientras tanto: el renglón se marca al volver a cotizar.
    await M.Producto.update({ stock: '5' }, { where: { id: chico.id } });
    await page.getByLabel('Descuento').fill('1');
    await expect(linea(chico)).toContainText(`Hay 5, pediste ${antes}`);
    await M.Producto.update({ stock: String(antes) }, { where: { id: chico.id } });
    await page.reload();
    ok('más de lo que hay: renglón rojo con "Hay X, pediste Y", "Usar X", dos renglones del mismo producto y venta desde otro equipo.');

    // ---- Lector USB (también con el cursor en "Paga con") y F12 ----
    await expect(page.locator('.vc-caja-abierta')).toBeVisible();
    const leer = async () => { await page.keyboard.type(codigo, { delay: 3 }); await page.keyboard.press('Enter'); };
    await page.locator('h1').click(); await leer(); await expect(linea(botella).getByRole('spinbutton')).toHaveValue('1');
    await paga.fill('5000'); await leer(); await expect(linea(botella).getByRole('spinbutton')).toHaveValue('2');
    await expect(paga).toHaveValue('5000'); await expect(page.locator('.vc-vuelto')).toContainText('2.000,00');
    await page.locator('#venta-buscar-producto').fill(codigo); await page.waitForTimeout(150); await page.locator('#venta-buscar-producto').press('Enter'); await expect(linea(botella).getByRole('spinbutton')).toHaveValue('3');
    await expect(confirmar).toBeEnabled(); await page.keyboard.press('F12'); await expect(aprobada).toContainText('Venta aprobada');
    v = await ultima(); assert.equal(v.total, '4500.00');
    ok('lector: agrega con el cursor en cualquier lado sin ensuciar "Paga con"; código a mano + Enter; F12 confirma.');

    // ---- Historial: ticket y anulación ----
    const cajaAntes = Number((await caja()).saldoFinalEsperado), stockAntes = await stock(botella);
    await page.getByRole('tab', { name: /Historial/ }).click(); await page.getByRole('button', { name: `Venta ${v.id}`, exact: true }).click();
    const detalle = page.getByRole('dialog', { name: `Detalle de la venta ${v.id}` });
    await detalle.getByRole('button', { name: 'Imprimir ticket' }).click();
    assert.ok((await page.evaluate(() => window.__ticket)).includes(`Venta #${v.id}`));
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await foto('historial-detalle');
    await detalle.getByRole('button', { name: /Anular \/ devolver/ }).click(); await detalle.getByLabel('Motivo de la anulación').fill('Prueba'); await detalle.getByRole('button', { name: 'Confirmar anulación' }).click();
    await expect(detalle).toContainText('Venta anulada y stock devuelto.');
    assert.equal(await stock(botella), stockAntes + 3); assert.equal(Number((await caja()).saldoFinalEsperado), cajaAntes - 4500);
    await page.goto(`${url}/caja`);
    await expect(page.getByRole('cell', { name: `Venta #${v.id}`, exact: true })).toBeVisible(); await expect(page.getByRole('cell', { name: new RegExp(`Venta #${v.id} · .*Anulada: Prueba`) })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('VTA-'); await foto('caja');
    ok('historial con "Imprimir ticket"; al anular vuelven el stock y el efectivo; en Caja dice "Venta #N".');

    // ---- Sin internet ----
    await page.goto(`${url}/ventas`); await expect(page.locator('.vc-permiso-ok')).toBeVisible(); await expect(page.locator('.vc-caja-abierta')).toBeVisible();
    const cuantas = await M.Venta.count({ where: { forrajeriaId: tenant.id } }), stockOff = await stock(sinFoto);
    await page.context().setOffline(true);
    await expect(page.locator('.vc-offline')).toBeVisible(); await expect(page.locator('.vc-caja-abierta')).toBeVisible();
    await agregar(sinFoto); await paga.fill('1000'); await page.getByRole('button', { name: 'Guardar venta offline' }).click();
    await expect(aprobada).toContainText('Venta guardada'); await expect(aprobada).toContainText(/Vuelto.*500,00/);
    await page.getByRole('button', { name: 'Imprimir ticket' }).click(); assert.ok((await page.evaluate(() => window.__ticket)).includes('Venta sin internet'));
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await M.Venta.count({ where: { forrajeriaId: tenant.id } }), cuantas);
    await page.context().setOffline(false);
    await expect(page.getByText(/se subieron 1 venta/)).toBeVisible();
    assert.equal(await M.Venta.count({ where: { forrajeriaId: tenant.id } }), cuantas + 1); assert.equal(await stock(sinFoto), stockOff - 1);
    ok('sin internet: vende, da vuelto e imprime; al volver la conexión se sube una sola vez y baja el stock.');

    // ---- Tamaños de pantalla: salto, carrito a la vista, barra verde y desbordes ----
    for (const [ancho, alto] of [[1366, 768], [1366, 650], [980, 700], [900, 700], [390, 844]]) {
      await page.setViewportSize({ width: ancho, height: alto }); await page.goto(`${url}/ventas`);
      await expect(page.locator('.vc-caja-abierta')).toBeVisible();
      const barra = page.locator('.vc-barra-carrito'), chica = ancho < 900;
      for (const p of [botella, chico, sinFoto]) await agregar(p);
      await paga.fill('20.000');
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250);
      await foto(`ventas-${ancho}x${alto}`);
      // Foto del carrito con vuelto, y agregar un producto con la página desplazada.
      const relleno = page.getByRole('button', { name: new RegExp(`Agregar Relleno 12 ${id}`) });
      await relleno.scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
      const y = await page.evaluate(() => window.scrollY); assert.ok(y > 50, 'La página tenía que estar desplazada.');
      await relleno.click(); await expect(page.locator('.vc-agregado')).toContainText('Relleno 12'); await foto(`agregado-${ancho}x${alto}`);
      await page.waitForTimeout(700);
      assert.equal(await page.evaluate(() => window.scrollY), y, `La pantalla se movió al agregar (${ancho}px).`);
      await expect(page.locator('#venta-buscar-producto')).toBeFocused(); await expect(page.locator('.vc-agregado')).toHaveCount(0, { timeout: 2500 });
      if (!chica) {
        await expect(barra).toBeHidden();
        for (const donde of [0, y, 1e6]) {
          await page.evaluate(n => window.scrollTo(0, n), donde); await page.waitForTimeout(150);
          for (const que of ['.vc-total', '.vc-vuelto', '.vc-confirmar']) { const b = await page.locator(que).boundingBox(); assert.ok(b.y >= 0 && b.y + b.height <= alto + 1, `${que} fuera de la vista a ${ancho}x${alto}, scroll ${donde}: ${JSON.stringify(b)}`); }
        }
        const [c, prod] = [await page.locator('#vc-carrito').boundingBox(), await page.locator('.vc-productos').boundingBox()];
        assert.ok(c.x >= prod.x + prod.width, 'El carrito tiene que estar a la derecha.');
      } else {
        await expect(barra).toBeVisible(); await barra.click(); await expect(page.locator('#vc-carrito')).toBeInViewport(); await expect(barra).toHaveCount(0);
        await page.locator('.vc-carrito-titulo').scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await foto(`carrito-${ancho}`);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, `Desborde horizontal a ${ancho}px.`);
      ok(`${ancho}x${alto}: sin salto al agregar, ${chica ? 'barra verde que se oculta al llegar al carrito' : 'carrito a la derecha con total y Confirmar siempre a la vista'}, sin desbordes.`);
    }

    // Caja rápida: ticket en el centro y cobro a la derecha.
    for (const ancho of [1366, 980, 390]) {
      await page.setViewportSize({ width: ancho, height: 768 }); await page.goto(`${url}/ventas`);
      await page.getByRole('button', { name: /Caja rápida|Ver productos/ }).waitFor(); if (ancho === 1366) await page.getByRole('button', { name: 'Caja rápida' }).click();
      const buscar = page.locator('#venta-buscar-producto');
      for (const p of [botella, sinFoto]) { await buscar.fill(p.nombre); await agregar(p); await expect(linea(p)).toBeVisible(); await expect(buscar).toBeFocused(); }
      // El nombre, la cantidad, el total y "quitar" no se pisan ni quedan cortados.
      const cajas = await linea(botella).evaluate(l => { const m = l.closest('.vc-tabla').getBoundingClientRect(); return ['.vc-linea-producto', '.vc-linea-cantidad', '.vc-linea-total', '.vc-quitar'].map(q => { const r = l.querySelector(q).getBoundingClientRect(); return { q, x0: r.left, x1: r.right, y0: r.top, y1: r.bottom, dentro: r.left >= m.left && r.right <= m.right + 1 }; }); });
      for (const a of cajas) { assert.ok(a.dentro, `Caja rápida ${ancho}: ${a.q} cortado.`); for (const b of cajas) if (a !== b) assert.ok(a.x1 <= b.x0 + 1 || b.x1 <= a.x0 + 1 || a.y1 <= b.y0 + 1 || b.y1 <= a.y0 + 1, `Caja rápida ${ancho}: ${a.q} pisa a ${b.q}.`); }
      await foto(`caja-rapida-${ancho}`);
      if (ancho >= 900) { const [t, c] = [await page.locator('.vc-ticket').boundingBox(), await page.locator('#vc-carrito').boundingBox()]; assert.ok(c.x >= t.x + t.width); }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, `Caja rápida desborda a ${ancho}px.`);
    }
    await page.evaluate(() => localStorage.setItem('ventas.modoCaja', '0'));
    ok('caja rápida: bien a 1366, 980 y 390 px.');

    // ---- Fotos ----
    await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(`${url}/ventas`);
    for (const p of [botella, chico, sinFoto]) await agregar(p);
    const revisar = async (que, loc, chica) => { const m = await mirarFoto(loc); assert.ok(m.entera, `${que}: la foto sale recortada.`); if (!chica) assert.ok(m.alto > m.ancho * 3, `${que}: deformada ${JSON.stringify(m)}`); else assert.ok(m.ancho <= 121 && m.alto <= 121, `${que}: agrandada ${JSON.stringify(m)}`); return m; };
    await revisar('tarjeta de ventas', page.locator('.venta-producto-card', { hasText: botella.nombre }).locator('img'));
    await revisar('carrito', linea(botella).locator('img')); await revisar('carrito, foto chica', linea(chico).locator('img'), true);
    await expect(linea(sinFoto).locator('img')).toHaveCount(0); await expect(linea(sinFoto).locator('.vc-linea-foto-vacia svg')).toBeVisible();
    await page.goto(`${url}/productos`);
    const fila = p => page.locator('.ps-tabla tbody tr', { hasText: p.nombre });
    await revisar('Productos y stock', fila(botella).locator('img')); await revisar('Productos y stock, foto chica', fila(chico).locator('img'), true);
    await expect(fila(sinFoto).getByRole('button', { name: /Agregar foto/ })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0)); await foto('productos');
    await page.getByRole('button', { name: '+ Nuevo producto' }).click();
    await page.getByLabel(/^Nombre/).first().fill(`Vinagre ${id}`);
    await revisar('sugerencias del catálogo', page.locator('.sc-foto img').first()); await foto('sugerencias');
    // "Ponerles foto": el recuadro es grande (170 px); la foto de 120 px no se agranda.
    await page.route('**/api/productos/*/imagen', r => r.fulfill({ json: { ok: true } }));
    await page.goto(`${url}/productos`); await page.getByRole('button', { name: 'Ponerles foto' }).click();
    const elegir = page.waitForEvent('filechooser'); await page.getByRole('button', { name: /Elegir foto para/ }).first().click();
    await (await elegir).setFiles({ name: 'chica.png', mimeType: 'image/png', buffer: FOTOS['prueba-chica.png'] });
    const m = await revisar('Ponerles foto, foto chica', page.locator('.pf-foto img').first(), true); assert.ok(m.ancho >= 115, `La foto chica se achicó de más: ${m.ancho}`);
    assert.deepEqual(page.errores, []);
    const admin = await abrir(`admin-${id}`, { width: 1366, height: 900 });
    await admin.goto(`${url}/administracion`); await admin.getByRole('button', { name: /Catálogo de productos/ }).or(admin.getByRole('tab', { name: /Catálogo de productos/ })).first().click();
    await revisar('sugerencias de los negocios', admin.locator('.cr-sug', { hasText: codigo }).locator('img')); await admin.screenshot({ path: path.join(shots, 'admin-sugerencias.png') });
    assert.deepEqual(admin.errores, []);
    ok('fotos: la botella entera y la chica sin agrandar en ventas, carrito, productos, sugerencias y "Ponerles foto"; sin foto sale un ícono.');
    console.log(`Listo en ${Math.round((Date.now() - inicio) / 1000)} s. Capturas en ${shots}`);
  } finally { await browser?.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); await db.close(); }
})().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
