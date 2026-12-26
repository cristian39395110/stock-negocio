// Panel de suscripciones del superadmin y "Mi suscripción" del dueño (API simulada).
const { test, expect } = require('@playwright/test');
const baseURL = process.env.ALTA_UI_URL || 'http://127.0.0.1:5187';
const CAPTURAS = process.env.CAPTURAS_DIR;

const dias = n => new Date(Date.now() + n * 86400000).toISOString();
const negocios = [
  { id: 1, nombre: 'Kiosco Centro', rubro: 'kiosco', estadoSuscripcion: 'PRUEBA', precioMensual: '12000.00', fechaInicio: dias(-2), fechaVencimiento: dias(5), fechaLimiteTolerancia: dias(7), suscripcion: { planNombre: 'Chico' } },
  { id: 2, nombre: 'Ferretería Sur', rubro: 'ferreteria', estadoSuscripcion: 'SUSPENDIDA', precioMensual: '30000.00', fechaInicio: dias(-60), fechaVencimiento: dias(-4), fechaLimiteTolerancia: dias(-2), suscripcion: { planNombre: 'Grande' } },
  { id: 3, nombre: 'Almacén Norte', rubro: 'almacen', estadoSuscripcion: 'CANCELADA', precioMensual: '12000.00', fechaInicio: dias(-90), fechaVencimiento: dias(10), fechaLimiteTolerancia: dias(12), suscripcion: { planNombre: 'Chico' } }
];

async function preparar(page, usuario, miSuscripcion = {}) {
  const pedidos = [], errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') pedidos.push({ path, method: req.method(), body: req.postDataJSON() });
    let data = { ok: true, mensaje: 'Hecho.' };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/superadmin/forrajerias' && req.method() === 'GET') data.forrajerias = negocios;
    else if (path === '/api/superadmin/configuracion') Object.assign(data, { planes: [{ id: 'chico', nombre: 'Chico', precio: 12000 }, { id: 'grande', nombre: 'Grande', precio: 30000 }], transferencia: { alias: 'cuenta.clara.ar', cbu: '', titular: 'Cuenta Clara', banco: 'Banco X' } });
    else if (path === '/api/superadmin/dashboard') Object.assign(data, { metricas: { totalForrajerias: 3, prueba: 1, activas: 0, tolerancia: 0, suspendidas: 1, canceladas: 1, totalCobrado: 0 }, pagosRecientes: [] });
    else if (path === '/api/superadmin/auditoria') data.auditoria = [];
    else if (path === '/api/suscripciones/mi-suscripcion') data.suscripcion = { nombreForrajeria: 'Kiosco Centro', estado: 'PRUEBA', precioMensual: '12000.00', planNombre: 'Chico', fechaVencimiento: dias(5), fechaLimiteTolerancia: dias(7), enlacePagoMercadoPago: 'https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_plan_id=x', pagoAutomaticoActivo: false, transferencia: { alias: 'cuenta.clara.ar', cbu: '0000003100000000000001', titular: 'Cuenta Clara', banco: 'Banco X' }, historialPagos: [], ...miSuscripcion };
    await route.fulfill({ json: data });
  });
  return { pedidos, errores };
}

test('superadmin: estados claros, alta con plan, pago, reactivar y baja', async ({ page }) => {
  const { pedidos, errores } = await preparar(page, { id: 9, nombre: 'Admin', rol: 'superadmin', forrajeriaId: null });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(baseURL + '/administracion');
  const tabla = page.getByRole('region', { name: 'Negocios' });
  await expect(tabla).toContainText('En prueba');
  await expect(tabla).toContainText('Bloqueado');
  await expect(tabla).toContainText('De baja');
  await expect(tabla).toContainText('Quedan 5 días');
  await expect(tabla).toContainText('/ mes');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/panel-superadmin.png`, fullPage: true });
  const fila = n => tabla.locator('tr', { hasText: n });
  const ventana = page.getByRole('dialog');

  // Filtros: los números de arriba y los botones filtran la lista.
  await page.getByRole('group', { name: 'Filtrar por estado' }).getByRole('button', { name: /Bloqueados/ }).click();
  await expect(tabla.locator('tbody tr')).toHaveCount(1);
  await expect(fila('Ferretería Sur')).toHaveCount(1);
  await page.getByRole('button', { name: /^Clientes/ }).click();
  await expect(tabla.locator('tbody tr')).toHaveCount(3);
  await page.getByPlaceholder('Buscar por nombre, plan o rubro…').fill('almac');
  await expect(tabla.locator('tbody tr')).toHaveCount(1);
  await page.getByPlaceholder('Buscar por nombre, plan o rubro…').fill('');

  // Alta en ventana: el plan completa el precio.
  await page.getByRole('button', { name: '+ Nuevo negocio' }).click();
  await expect(ventana.getByLabel('Precio mensual (ARS)')).toHaveValue('12000');
  await ventana.getByLabel('Plan').selectOption('Grande');
  await expect(ventana.getByLabel('Precio mensual (ARS)')).toHaveValue('30000');
  await ventana.getByLabel('Nombre del negocio').fill('Kiosco Nuevo');
  await ventana.getByLabel('Nombre del dueño').fill('Ana');
  await ventana.getByLabel('Usuario del dueño').fill('ana');
  await ventana.getByLabel('Contraseña inicial').fill('clave-segura-1');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/nuevo-negocio.png` });
  await ventana.getByRole('button', { name: 'Crear negocio' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/forrajerias')?.body).toMatchObject({ plan: 'Grande', precioMensual: 30000, nombre: 'Kiosco Nuevo', diasPrueba: '7' });
  await expect(ventana).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Hecho.');

  // Registrar pago por transferencia.
  await fila('Kiosco Centro').getByRole('button', { name: 'Registrar pago' }).click();
  await expect(ventana).toContainText('Kiosco Centro');
  await expect(ventana.getByLabel('Importe recibido (ARS)')).toHaveValue('12000.00');
  await ventana.getByLabel('N.º de operación (opcional)').fill('987654');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/registrar-pago.png` });
  await ventana.getByRole('button', { name: 'Registrar pago' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/forrajerias/1/pago-excepcional')?.body).toMatchObject({ monto: 12000, motivo: 'Transferencia (operación 987654)' });
  await expect(ventana).toHaveCount(0);

  // Menú "Más": bloqueado tiene Reactivar; de baja no tiene "Dar de baja".
  await fila('Ferretería Sur').getByRole('button', { name: /Más acciones/ }).click();
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/menu-mas.png` });
  await page.getByRole('menuitem', { name: 'Reactivar' }).click();
  await expect.poll(() => pedidos.some(p => p.path === '/api/superadmin/forrajerias/2/reactivar')).toBe(true);
  await fila('Almacén Norte').getByRole('button', { name: /Más acciones/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Dar de baja' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await fila('Kiosco Centro').getByRole('button', { name: /Más acciones/ }).click();
  await page.getByRole('menuitem', { name: 'Dar de baja' }).click();
  await ventana.getByLabel('Motivo (opcional)').fill('Cerró el local');
  await ventana.getByRole('button', { name: 'Dar de baja' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/forrajerias/1/baja')?.body).toEqual({ motivo: 'Cerró el local' });

  // Cambiar rubro desde el menú.
  await fila('Kiosco Centro').getByRole('button', { name: /Más acciones/ }).click();
  await page.getByRole('menuitem', { name: 'Cambiar rubro' }).click();
  await ventana.getByLabel('Rubro').selectOption('almacen');
  await ventana.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/forrajerias/1/rubro')?.body).toEqual({ rubro: 'almacen' });

  // Planes y datos de transferencia.
  await page.getByRole('button', { name: '⚙ Planes y cobro' }).click();
  await ventana.getByLabel('Precio por mes').first().fill('14000');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/planes.png` });
  await ventana.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/configuracion')?.body).toMatchObject({ planes: [{ nombre: 'Chico', precio: 14000 }, { nombre: 'Grande', precio: 30000 }], transferencia: { alias: 'cuenta.clara.ar' } });

  // Celular.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(tabla).toContainText('Kiosco Centro');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/panel-celular.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errores).toEqual([]);
});

const duena = { id: 5, nombre: 'Ana', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Kiosco Centro', rubro: 'kiosco', estadoSuscripcion: 'PRUEBA' } };

test('dueño: ve prueba, botón Activar pago y datos para transferir', async ({ page }) => {
  const { errores } = await preparar(page, duena);
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.goto(baseURL + '/suscripcion');
  await expect(page.getByText('En prueba')).toBeVisible();
  await expect(page.getByText(/Tu período de prueba termina el/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Activar pago' })).toHaveAttribute('href', /mercadopago/);
  await expect(page.getByText(/no perdés los días que te quedan/)).toBeVisible();
  await expect(page.getByText(/Pausar o cancelar/)).toHaveCount(0);
  await expect(page.getByText('cuenta.clara.ar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copiar' })).toHaveCount(2);
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/mi-suscripcion.png`, fullPage: true });
  expect(errores).toEqual([]);
});

test('dueño: con el pago ya activado no muestra el botón', async ({ page }) => {
  const { errores } = await preparar(page, duena, { estado: 'ACTIVA', enlacePagoMercadoPago: null, pagoAutomaticoActivo: true });
  await page.goto(baseURL + '/suscripcion');
  await expect(page.getByText(/✓ Activado/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Activar pago' })).toHaveCount(0);
  await expect(page.getByText('Pausar o cancelar el pago automático')).toBeVisible();
  expect(errores).toEqual([]);
});
