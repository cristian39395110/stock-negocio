// Precio por porcentaje en el formulario completo de producto (productos por unidad), con API simulada.
// Bidones y bolsas configuran el precio en cada presentación ("Modo de precio"): eso se prueba en testCargaFraccionada.cjs.
import { preview } from 'vite';
import { chromium, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await preview({ root, configFile: false, preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Prueba', rol: 'dueño', forrajeria: { nombre: 'Prueba' } };
  await page.addInitScript(u => {
    localStorage.setItem('saas_token', 'prueba');
    localStorage.setItem('saas_usuario', JSON.stringify(u));
  }, usuario);
  let enviados = [];
  let productos = [];
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url());
    let data = { ok: true };
    if (url.pathname === '/api/auth/me') data.usuario = usuario;
    if (url.pathname.startsWith('/api/productos')) {
      if (req.method() !== 'GET') enviados.push(req.postDataJSON());
      data = { ok: true, productos, mensaje: 'Guardado' };
    }
    await route.fulfill({ json: data });
  });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/productos`;
  await page.goto(url);
  await page.getByRole('button', { name: '+ Nuevo producto', exact: true }).click();
  await page.getByLabel('Nombre del producto', { exact: true }).fill('Unidad');
  await page.getByLabel('Costo por unidad', { exact: true }).fill('1000');
  const precio = page.getByLabel('¿A cuánto vendés cada unidad?', { exact: true });
  await precio.fill('1234');
  await page.getByLabel('Cómo establecer los precios').selectOption('porcentaje');
  await expect(precio).toHaveValue('1500.00');
  await precio.fill('1555');
  await page.getByLabel('Nombre del producto', { exact: true }).fill('Unidad manual');
  await expect(precio).toHaveValue('1555');
  await page.getByRole('button', { name: 'Guardar producto', exact: true }).click();
  expect(enviados.at(-1).precioVenta).toBe('1555');
  expect(enviados.at(-1).modoCalculoPrecio).toBe('manual');

  // Edición de un producto por unidad: el porcentaje no pisa el precio hasta confirmar.
  productos = [{ id: 1, nombre: 'Escoba', tipoComercial: 'unidad', unidadBase: 'unidad', unidadVenta: 'unidad', costo: '1000', precioVenta: '1600', stock: 5, permiteDecimal: false,
    presentaciones: [{ id: 1, nombre: 'unidad', esBase: true, factor: 1, precioVenta: '1600', activo: true, codigos: [] }] }];
  await page.reload();
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  const precioEdit = page.getByLabel('¿A cuánto vendés cada unidad?', { exact: true });
  await expect(precioEdit).toHaveValue('1600');
  await page.getByLabel('Cómo establecer los precios').selectOption('porcentaje');
  await expect(precioEdit).toHaveValue('1600');
  await page.getByLabel('Porcentaje general (%)', { exact: true }).fill('40');
  await expect(precioEdit).toHaveValue('1400.00');
  await page.getByLabel('Costo por unidad', { exact: true }).fill('2000');
  await expect(precioEdit).toHaveValue('1400.00');
  await expect(page.getByRole('status')).toContainText('Los precios se conservaron');
  await page.getByRole('button', { name: 'Recalcular precios', exact: true }).click();
  await expect(precioEdit).toHaveValue('2800.00');
  await page.getByLabel('Redondear al múltiplo más cercano').selectOption('100');
  await page.getByRole('button', { name: 'Guardar producto', exact: true }).click();
  expect(enviados.at(-1).precioVenta).toBe('2800.00');

  // El vendedor no edita ni ve la configuración de precios.
  usuario.rol = 'vendedor';
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Productos y stock', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Cómo establecer los precios')).toHaveCount(0);
  expect(errores).toEqual([]);
  console.log('OK navegador: precio por porcentaje en productos por unidad (alta y edición), corrección manual, confirmación al cambiar costo y vendedor sin acceso. API simulada, sin MySQL.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
