// Panel del superadmin (API simulada): estado de la copia a Drive y "Eliminar definitivamente" un negocio.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.ALTA_UI_URL || 'http://127.0.0.1:5187';
const CAPTURAS = process.env.CAPTURAS_DIR;

const dias = n => new Date(Date.now() + n * 86400000).toISOString();
const admin = { id: 9, nombre: 'Admin', rol: 'superadmin', forrajeriaId: null };
const negocios = [
  { id: 5, nombre: 'Prueba Kiosco', rubro: 'kiosco', estadoSuscripcion: 'PRUEBA', precioMensual: '15000.00', fechaInicio: dias(-1), fechaVencimiento: dias(1), fechaLimiteTolerancia: dias(3), suscripcion: { planNombre: 'Chico' }, numeroPrueba: 1, usuarios: [], uso: {} },
  { id: 6, nombre: 'Ferretería Sur', rubro: 'ferreteria', estadoSuscripcion: 'ACTIVA', precioMensual: '25000.00', fechaInicio: dias(-60), fechaVencimiento: dias(20), fechaLimiteTolerancia: dias(22), suscripcion: { planNombre: 'Grande' }, numeroPrueba: 1, usuarios: [], uso: {} }
];

async function preparar(page, respaldo) {
  const pedidos = [], errores = [];
  let lista = [...negocios];
  page.on('pageerror', e => errores.push(e.message));
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, admin);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') pedidos.push({ path, method: req.method(), body: req.postDataJSON() });
    let data = { ok: true, mensaje: 'Hecho.' };
    if (path === '/api/auth/me') data.usuario = admin;
    else if (path === '/api/superadmin/respaldo') data.respaldo = respaldo;
    else if (path === '/api/superadmin/forrajerias' && req.method() === 'GET') data.forrajerias = lista;
    else if (path === '/api/superadmin/configuracion') Object.assign(data, { planes: [{ nombre: 'Chico', precio: 15000 }], transferencia: {} });
    else if (path === '/api/superadmin/dashboard') Object.assign(data, { metricas: { totalCobrado: 0 }, pagosRecientes: [] });
    else if (path === '/api/superadmin/auditoria') data.auditoria = [];
    else if (path === '/api/superadmin/promotores') Object.assign(data, { promotores: [], comisiones: [], pruebasRepetidas: [], ranking: { mes: [], historial: [] } });
    else if (path === '/api/superadmin/forrajerias/5/eliminar' && req.method() === 'GET') Object.assign(data, { negocio: { id: 5, nombre: 'Prueba Kiosco' }, cuenta: { productos: 12, ventas: 30, usuarios: 2, pagos: 1, clientes: 0, facturasReales: 0 }, pagoAutomatico: true });
    else if (path === '/api/superadmin/forrajerias/5/eliminar') { lista = lista.filter(f => f.id !== 5); data.mensaje = '«Prueba Kiosco» se eliminó por completo.'; }
    await route.fulfill({ json: data });
  });
  return { pedidos, errores };
}

test('copia a Drive al día y eliminar un negocio escribiendo su nombre', async ({ page }) => {
  const { pedidos, errores } = await preparar(page, { configurado: true, estado: 'OK', fecha: new Date(Date.now() - 3 * 3600000).toISOString(), detalle: 'Respaldos Cuenta Clara/2026-11-16' });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(baseURL + '/administracion');
  await expect(page.getByRole('status').filter({ hasText: 'Copia a Drive al día' })).toBeVisible();

  const tabla = page.getByRole('region', { name: 'Negocios' });
  await page.getByRole('button', { name: 'Más acciones para Prueba Kiosco' }).click();
  await page.getByRole('menuitem', { name: 'Eliminar definitivamente' }).click();
  const ventana = page.getByRole('dialog');
  await expect(ventana).toContainText('12 productos, 30 ventas, 2 usuarios');
  await expect(ventana).toContainText('pago automático');
  const boton = ventana.getByRole('button', { name: 'Eliminar todo' });
  await expect(boton).toBeDisabled();
  await ventana.getByLabel(/escribí el nombre del negocio/).fill('Prueba');
  await expect(boton).toBeDisabled();
  await ventana.getByLabel(/escribí el nombre del negocio/).fill('Prueba Kiosco');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/admin-eliminar.png` });
  await boton.click();
  await expect(page.getByText('«Prueba Kiosco» se eliminó por completo.')).toBeVisible();
  await expect(tabla).not.toContainText('Prueba Kiosco');
  await expect(tabla).toContainText('Ferretería Sur');
  expect(pedidos.filter(p => p.path.endsWith('/eliminar'))).toEqual([{ path: '/api/superadmin/forrajerias/5/eliminar', method: 'POST', body: { confirmacion: 'Prueba Kiosco' } }]);
  expect(errores).toEqual([]);
});

test('copia a Drive fallida o atrasada se ve en rojo', async ({ page }) => {
  await preparar(page, { configurado: true, estado: 'ERROR', fecha: new Date().toISOString(), detalle: 'no se pudo subir a Google Drive.' });
  await page.goto(baseURL + '/administracion');
  await expect(page.getByRole('alert').filter({ hasText: 'La copia a Drive no está al día' })).toContainText('no se pudo subir a Google Drive.');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/admin-respaldo-error.png` });
});

test('copia buena pero vieja (más de un día y medio) también avisa', async ({ page }) => {
  await preparar(page, { configurado: true, estado: 'OK', fecha: dias(-3), detalle: 'x' });
  await page.goto(baseURL + '/administracion');
  await expect(page.getByRole('alert').filter({ hasText: 'La copia a Drive no está al día' })).toContainText('hace 3 días');
});
