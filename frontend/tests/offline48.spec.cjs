// Modo sin internet de 48 h sobre la versión compilada (vite preview) con API simulada.
// Verifica que la app abre sin conexión aun después de recargar y que se puede vender.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.OFFLINE_UI_URL || 'http://127.0.0.1:5188';

const producto = { id: 3, nombre: 'Escoba', categoria: 'Limpieza', unidadBase: 'unidad', stock: '10.000', precioVenta: '3500.00', permiteDecimal: false,
  presentaciones: [{ id: 30, nombre: 'unidad', factor: '1', precioVenta: '3500', activo: true, esBase: true, codigos: [] }] };

test('sin internet: la app abre tras recargar, conserva sesión, catálogo y permiso de 48 h, y guarda la venta', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Vendedora', rol: 'vendedor', forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  const emitido = new Date();
  const hasta = new Date(emitido.getTime() + 48 * 3600000);
  let licencias = 0;
  await context.addInitScript(u => {
    if (!localStorage.getItem('saas_token')) { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }
  }, usuario);
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/productos') data.productos = [producto];
    else if (path === '/api/ventas') data.ventas = [];
    else if (path === '/api/cajas/actual') data.caja = { id: 9, estado: 'abierta' };
    else if (path === '/api/auth/licencia-offline') { licencias++; data.autorizacion = { tokenOffline: 'token-firmado', emitidoEl: emitido.toISOString(), validoHasta: hasta.toISOString(), horasVigencia: '48.0' }; }
    else if (path === '/api/ventas/cotizar') data.cotizacion = { subtotal: '3500.00', total: '3500.00', descuento: '0.00', detalles: [] };
    await route.fulfill({ json: data });
  });

  // 1) Con internet: se pide el permiso solo (caja abierta) y se guarda el catálogo.
  await page.goto(baseURL + '/ventas');
  await expect(page.getByRole('heading', { name: 'Venta en Caja' })).toBeVisible();
  await expect(page.locator('.vc-permiso-ok')).toContainText('Sin internet hasta');
  expect(licencias).toBe(1);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Segunda carga con SW activo para que guarde los archivos de la app.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Venta en Caja' })).toBeVisible();
  expect(licencias).toBe(1, 'con más de 24 h restantes no se vuelve a pedir');
  // Las demás pantallas se descargan en segundo plano y quedan guardadas, aunque nunca se hayan abierto.
  await page.waitForFunction(async () => {
    const claves = await (await caches.open('forrajera-app-v1')).keys();
    return ['js', 'css'].every(t => claves.some(r => new RegExp(`/assets/CajaPage-.*\\.${t}$`).test(r.url)));
  }, null, { timeout: 15000 });

  // 2) Sin internet y recargando la página (el servidor tampoco responde).
  await context.unroute('**/api/**');
  await context.route('**/api/**', route => route.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Venta en Caja' })).toBeVisible();
  await expect(page.locator('.vc-offline')).toContainText('Sin conexión');
  await expect(page.locator('.vc-permiso-ok')).toContainText('Sin internet hasta');
  await expect(page.getByText('Usando el catálogo guardado', { exact: false })).toBeVisible();

  // 3) Vender sin internet.
  await page.getByRole('button', { name: 'Agregar Escoba - unidad', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar venta offline', exact: true }).click();
  await expect(page.getByRole('status').getByText('Venta guardada', { exact: true })).toBeVisible();
  const cola = await page.evaluate(() => JSON.parse(localStorage.getItem('ventas_offline_1_1') || '[]'));
  expect(cola.length).toBe(1);
  expect(cola[0].tokenOffline).toBe('token-firmado');
  expect(cola[0].venta.cajaId).toBe(9);
  const fecha = new Date(cola[0].venta.fechaOffline).getTime();
  expect(fecha >= emitido.getTime() - 1000 && fecha < hasta.getTime()).toBe(true);

  // 4) Reloj atrasado a mano: no deja vender.
  await page.evaluate(() => {
    const k = 'permiso_offline_1_1', p = JSON.parse(localStorage.getItem(k));
    p.ultimaHora = Date.now() + Number(p.desfase) + 3600000; localStorage.setItem(k, JSON.stringify(p));
  });
  await page.getByRole('button', { name: 'Agregar Escoba - unidad', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar venta offline', exact: true }).click();
  await expect(page.getByText('La hora de esta computadora retrocedió', { exact: false })).toBeVisible();

  // 5) Sin internet se abre una pantalla que nunca se abrió con conexión (quedó guardada en segundo plano).
  await page.getByRole('link', { name: 'Caja', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Caja', exact: true })).toBeVisible();
  await expect(page.getByText('No se pudo abrir esta pantalla')).toHaveCount(0);

  await context.setOffline(false);
  expect(errores).toEqual([]);
  await context.close();
});

test('si una pantalla no se puede descargar, avisa en lugar de quedar en blanco', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 2, nombre: 'Dueña', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  await context.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await context.route('**/api/**', route => route.fulfill({ json: { ok: true, usuario, productos: [], promociones: [] } }));
  // El archivo de Promociones no llega (como sin internet y sin copia guardada).
  await context.route(/\/assets\/PromocionesPage-.*\.js$/, route => route.abort('internetdisconnected'));
  await page.goto(baseURL + '/productos');
  await expect(page.getByRole('heading', { name: 'Productos y stock' })).toBeVisible();
  await page.getByRole('link', { name: 'Promociones', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo abrir esta pantalla');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  // El menú sigue funcionando: se puede volver a otra pantalla.
  await page.getByRole('link', { name: 'Caja', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Caja', exact: true })).toBeVisible();
  expect(errores).toEqual([]);
  await context.close();
});
