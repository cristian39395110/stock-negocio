// Contenido físico descriptivo (2,25 L, botella): se carga con el remito con IA o la importación, no con el formulario.
// Verifica que se muestre en el nombre, que editar el producto no lo pierda ni lo duplique y que se venda bien.
// El escáner (USB, celular y cámara) se prueba en testEscanerCarrito.cjs.
const path = require('path');
process.chdir(path.resolve(__dirname, '../../backend'));
require('../../backend/node_modules/dotenv').config();
require('../../backend/tests/soloBasePruebas');
const {chromium, expect} = require('@playwright/test');
const db = require('../../backend/src/config/database');
const M = require('../../backend/src/models');
const productos = require('../../backend/src/services/productoComercialService');
const caja = require('../../backend/src/services/cajaService');
const bcrypt = require('../../backend/node_modules/bcryptjs');
const crypto = require('crypto');
const app = require('../../backend/src/app');
(async () => {
  const tag = crypto.randomUUID(), password = crypto.randomUUID();
  const date = new Date(Date.now() + 86400000);
  const tenant = await M.Forrajeria.create({nombre: `Contenido ${tag}`, estadoSuscripcion: 'ACTIVA', fechaVencimiento: date, fechaLimiteTolerancia: date});
  const owner = await M.Usuario.create({forrajeriaId: tenant.id, nombre: 'Prueba', usuario: tag, passwordHash: await bcrypt.hash(password, 10), rol: 'dueño'});
  await caja.abrir(tenant.id, owner, {saldoInicial: 0});
  // Como lo deja el remito con IA: contenido, unidad y envase físicos.
  const creado = await productos.crear(tenant.id, owner.id, {nombre: 'Coca-Cola', contenidoFisico: '2.25', unidadMedida: 'L', tipoEnvase: 'Botella',
    codigo: '7791234567898', costoCompra: '100', precioVenta: '200', cantidadComprada: '15', modoCalculoPrecio: 'manual'});
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  let browser;
  try {
    browser = await chromium.launch({channel: 'msedge', headless: true});
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.getByLabel('Usuario', {exact: true}).fill(tag);
    await page.getByLabel('Contraseña', {exact: true}).fill(password);
    await page.getByRole('button', {name: 'Ingresar', exact: true}).click();
    const fila = page.locator('.productos-tabla tbody tr').first();
    await expect(fila).toContainText('Coca-Cola 2,25 L — Botella');

    // Editar el nombre conserva el contenido físico y no duplica el producto ni sus presentaciones.
    await fila.getByRole('button', {name: 'Editar', exact: true}).click();
    await expect(page.getByLabel('Nombre del producto', {exact: true})).toHaveValue('Coca-Cola');
    await page.getByLabel('Nombre del producto', {exact: true}).fill('Coca-Cola Original');
    await page.locator('.producto-form-nuevo button[type=submit]').click();
    await expect(page.locator('.productos-tabla tbody tr').first()).toContainText('Coca-Cola Original 2,25 L — Botella');
    const editado = await M.Producto.findByPk(creado.id);
    expect(editado.contenidoFisico).toBe('2.250');expect(editado.unidadMedida).toBe('L');expect(editado.tipoEnvase).toBe('Botella');
    expect(await M.Producto.count({where: {forrajeriaId: tenant.id}})).toBe(1);
    expect(await M.PresentacionProducto.count({where: {productoId: creado.id}})).toBe(1);

    // Se vende con el nombre completo y descuenta stock.
    await page.getByRole('link', {name: 'Ventas', exact: true}).click();
    await page.getByRole('button', {name: /^Agregar Coca-Cola Original 2,25 L — Botella/}).first().click();
    await expect(page.locator('#vc-carrito')).toContainText('Coca-Cola Original 2,25 L — Botella');
    await page.getByRole('button', {name: /Confirmar venta/}).click();
    await expect(page.locator('#vc-carrito')).toContainText('Agregá productos para comenzar.');
    expect(Number((await M.Producto.findByPk(creado.id)).stock)).toBe(14);
    expect(errors).toEqual([]);
    console.log('OK navegador: contenido físico en el nombre, edición sin perderlo ni duplicar, venta 15 a 14.');
  } finally {
    await browser?.close(); await new Promise(r => server.close(r)); await db.close();
  }
})().catch(e => {console.error(e); process.exitCode = 1;});
