// Promotores (API simulada): pantalla del promotor con alta de negocio y ubicación, pestaña
// "Promotores" del superadmin (meta, comisiones, ranking) y "Mirar" un negocio en solo lectura.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.ALTA_UI_URL || 'http://127.0.0.1:5187';
const CAPTURAS = process.env.CAPTURAS_DIR;

const dias = n => new Date(Date.now() + n * 86400000).toISOString();
const planes = [{ id: 'chico', nombre: 'Chico', precio: 15000 }, { id: 'grande', nombre: 'Grande', precio: 25000 }];
const ranking = {
  desde: dias(-10),
  mes: [{ promotorId: 7, nombre: 'Juan Pérez', cantidad: 3, activo: true, puesto: 1 }, { promotorId: 8, nombre: 'Lucía Gómez', cantidad: 1, activo: true, puesto: 2 }],
  historial: [{ promotorId: 7, nombre: 'Juan Pérez', cantidad: 9, activo: true, puesto: 1 }, { promotorId: 8, nombre: 'Lucía Gómez', cantidad: 4, activo: true, puesto: 2 }]
};
const promotor = { id: 8, nombre: 'Lucía Gómez', rol: 'promotor', forrajeriaId: null };
const admin = { id: 9, nombre: 'Admin', rol: 'superadmin', forrajeriaId: null };
const negocios = [
  { id: 1, nombre: 'Kiosco Centro', rubro: 'kiosco', estadoSuscripcion: 'PRUEBA', precioMensual: '15000.00', fechaInicio: dias(-1), fechaVencimiento: dias(1), fechaLimiteTolerancia: dias(3), suscripcion: { planNombre: 'Chico' }, promotorId: 8, promotor: { id: 8, nombre: 'Lucía Gómez' }, numeroPrueba: 2, latitud: '-32.9', longitud: '-60.6', usuarios: [{ id: 3, usuario: 'kiosco@x.com', rol: 'dueño' }], uso: { ventas7d: 0, productos: 4, ultimoIngreso: dias(-1), ultimaVenta: null } },
  { id: 2, nombre: 'Ferretería Sur', rubro: 'ferreteria', estadoSuscripcion: 'ACTIVA', precioMensual: '25000.00', fechaInicio: dias(-60), fechaVencimiento: dias(20), fechaLimiteTolerancia: dias(22), suscripcion: { planNombre: 'Grande' }, promotorId: null, numeroPrueba: 1, usuarios: [], uso: { ventas7d: 42, productos: 300, ultimoIngreso: dias(0), ultimaVenta: dias(0) } }
];

async function preparar(page, usuario, extra = {}) {
  const pedidos = [], errores = [];
  page.on('pageerror', e => errores.push(e.message));
  // Solo la primera vez: "Mirar" recarga la página con otra sesión y no hay que pisarla.
  await page.addInitScript(u => { if (!localStorage.getItem('saas_token')) { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); } }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const auth = req.headers().authorization || '';
    if (req.method() !== 'GET') pedidos.push({ path, method: req.method(), body: req.postDataJSON(), auth });
    let data = { ok: true, mensaje: 'Hecho.' };
    if (path === '/api/auth/me') data.usuario = auth.includes('token-mirar') ? extra.duenoMirado : usuario;
    else if (path === '/api/promotor/panel') Object.assign(data, { diasPrueba: 2, planes, meta: 5, ranking, comisiones: [{ id: 1, forrajeriaId: 4, negocio: 'Almacén Luz', monto: '15000.00', estado: 'A_COBRAR', createdAt: dias(-3) }], negocios: [{ ...negocios[0], comision: null }, { id: 4, nombre: 'Almacén Luz', estadoSuscripcion: 'ACTIVA', precioMensual: '15000.00', fechaVencimiento: dias(25), suscripcion: { planNombre: 'Chico' }, numeroPrueba: 1, telefono: '3415551234', comision: { estado: 'A_COBRAR', monto: '15000.00' } }] });
    else if (path === '/api/promotor/negocios') { data = { ok: true, mensaje: 'Creado.', negocio: { id: 10, nombre: 'Forrajería Don Pedro', plan: 'Grande', precioMensual: 25000, pruebaHasta: dias(2), numeroPrueba: 1 }, acceso: { usuario: 'pedro@x.com' } }; }
    else if (path === '/api/superadmin/forrajerias' && req.method() === 'GET') data.forrajerias = negocios;
    else if (path === '/api/superadmin/configuracion') Object.assign(data, { planes, transferencia: {} });
    else if (path === '/api/superadmin/dashboard') Object.assign(data, { metricas: { totalCobrado: 0 }, pagosRecientes: [] });
    else if (path === '/api/superadmin/auditoria') data.auditoria = [];
    else if (path === '/api/superadmin/promotores') Object.assign(data, { diasPrueba: 2, meta: 5, ranking, promotores: [{ id: 7, nombre: 'Juan Pérez', usuario: 'juan', activo: true, negocios: 12, enPrueba: 2, alDia: 9, vendidosMes: 3, vendidosTotal: 9, aCobrar: 30000 }, { id: 8, nombre: 'Lucía Gómez', usuario: 'lucia', activo: true, negocios: 5, enPrueba: 1, alDia: 4, vendidosMes: 1, vendidosTotal: 4, aCobrar: 15000 }], comisiones: [{ id: 21, promotorId: 7, forrajeriaId: 2, monto: '25000.00', estado: 'A_COBRAR', createdAt: dias(-2), promotor: { nombre: 'Juan Pérez' }, forrajeria: { nombre: 'Ferretería Sur' } }], pruebasRepetidas: [{ id: 1, nombre: 'Kiosco Centro', numeroPrueba: 2, telefono: '3415550000', createdAt: dias(-1), promotor: { nombre: 'Lucía Gómez' } }] });
    else if (path === '/api/superadmin/forrajerias/1/mirar') Object.assign(data, { token: 'token-mirar', usuario: extra.duenoMirado });
    await route.fulfill({ json: data });
  });
  return { pedidos, errores };
}

test('promotor: ve meta, ranking y comisiones; da de alta un negocio con ubicación', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -32.9468, longitude: -60.6393 });
  const { pedidos, errores } = await preparar(page, promotor);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL + '/');
  await expect(page).toHaveURL(/\/promotor$/);
  await expect(page.getByRole('heading', { name: 'Hola, Lucía' })).toBeVisible();
  await expect(page.getByText('Te faltan 4 para la meta')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ranking de promotores' })).toContainText('Juan Pérez');
  await expect(page.getByRole('region', { name: 'Ranking de promotores' }).locator('li.prm-yo')).toContainText('(vos)');
  await expect(page.getByRole('region', { name: 'Mis negocios' })).toContainText('2.ª prueba');
  await expect(page.getByRole('region', { name: 'Mis comisiones' })).toContainText('Almacén Luz');
  // Solo su panel: no ve las pantallas del negocio.
  await expect(page.getByRole('link', { name: 'Ventas' })).toHaveCount(0);
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/promotor-panel.png`, fullPage: true });

  await page.getByRole('button', { name: '+ Nuevo negocio' }).click();
  await page.getByLabel('Nombre del negocio').fill('Forrajería Don Pedro');
  await page.getByLabel('Teléfono o WhatsApp').fill('341 555-1234');
  await page.getByLabel(/^Email/).fill('pedro@x.com');
  await page.getByLabel(/^Contraseña/).fill('clave1234');
  await page.getByRole('radiogroup', { name: 'Plan' }).getByText('Negocio grande').click();
  // Sin ubicación no deja crear.
  await page.getByRole('button', { name: 'Crear negocio' }).click();
  await expect(page.getByRole('alert')).toContainText('Falta la ubicación');
  expect(pedidos.some(p => p.path === '/api/promotor/negocios')).toBe(false);
  await page.getByRole('button', { name: '📍 Usar mi ubicación actual' }).click();
  await expect(page.getByText(/Ubicación tomada/)).toBeVisible();
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/promotor-alta.png`, fullPage: true });
  await page.getByRole('button', { name: 'Crear negocio' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/promotor/negocios')?.body).toMatchObject({ nombre: 'Forrajería Don Pedro', email: 'pedro@x.com', telefono: '341 555-1234', plan: 'grande', latitud: -32.9468, longitud: -60.6393 });
  await expect(page.getByText('✓ Forrajería Don Pedro quedó creado')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Enviar por WhatsApp' })).toHaveAttribute('href', /wa\.me\/5493415551234/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errores).toEqual([]);
});

test('promotor: si el GPS no la toma, busca el local en el mapa y lo marca', async ({ page }) => {
  const { pedidos, errores } = await preparar(page, promotor);
  // Sin permiso de ubicación (como una compu sin GPS). El mapa y el buscador, simulados.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  await page.route(/tile\.openstreetmap\.org|arcgisonline\.com/, r => r.fulfill({ body: png, contentType: 'image/png' }));
  const busquedas = [];
  await page.route(/nominatim\.openstreetmap\.org/, r => {
    busquedas.push(new URL(r.request().url()).searchParams.get('q'));
    r.fulfill({ json: [
      { display_name: 'San Martín 1234, Rosario, Santa Fe, Argentina', lat: '-32.9468', lon: '-60.6393', addresstype: 'building' },
      { display_name: 'San Martín 1234, Funes, Santa Fe, Argentina', lat: '-32.9170', lon: '-60.8100', addresstype: 'building' }
    ] });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseURL + '/');
  await page.getByRole('button', { name: '+ Nuevo negocio' }).click();
  await page.getByLabel('Nombre del negocio').fill('Forrajería Don Pedro');
  await page.getByLabel('Teléfono o WhatsApp').fill('341 555-1234');
  await page.getByLabel('Dirección (opcional)').fill('San Martín 1234, Rosario');
  await page.getByLabel(/^Email/).fill('pedro@x.com');
  await page.getByLabel(/^Contraseña/).fill('clave1234');
  await page.getByRole('button', { name: '📍 Usar mi ubicación actual' }).click();
  await expect(page.getByRole('alert')).toContainText('buscá el local en el mapa');
  await page.getByRole('button', { name: '🗺️ Buscarlo en el mapa' }).click();
  // Busca sola la dirección que ya escribió y ofrece los lugares encontrados.
  await expect(page.getByRole('list', { name: 'Lugares encontrados' })).toBeVisible();
  expect(busquedas[0]).toBe('San Martín 1234, Rosario');
  await page.getByRole('listitem').filter({ hasText: 'Rosario' }).click();
  await expect(page.getByText('✓ Ubicación marcada en el mapa')).toBeVisible();
  await expect(page.locator('.prm-pin')).toHaveCount(1);
  // Toca otro punto del mapa: el pin se mueve ahí.
  const mapa = page.getByLabel('Mapa: tocá encima del local para marcarlo');
  const caja = await mapa.boundingBox();
  await mapa.click({ position: { x: caja.width / 2 + 40, y: caja.height / 2 } });
  await expect(page.locator('.prm-pin')).toHaveCount(1);
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/promotor-mapa.png`, fullPage: true });
  // Enter en el buscador busca, no manda el formulario.
  await page.getByLabel('Buscar la dirección en el mapa').press('Enter');
  await expect(page.getByRole('list', { name: 'Lugares encontrados' })).toBeVisible();
  expect(pedidos.some(p => p.path === '/api/promotor/negocios')).toBe(false);
  await page.getByRole('listitem').filter({ hasText: 'Rosario' }).click();
  await page.getByRole('button', { name: 'Crear negocio' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/promotor/negocios')?.body).toMatchObject({ nombre: 'Forrajería Don Pedro', latitud: -32.9468, longitud: -60.6393 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errores).toEqual([]);
});

test('superadmin: pestaña Promotores, vencimientos, uso y Mirar en solo lectura', async ({ page }) => {
  const duenoMirado = { id: 3, nombre: 'Dueño de Kiosco Centro', usuario: 'kiosco@x.com', rol: 'dueño', forrajeriaId: 1, forrajeria: { id: 1, nombre: 'Kiosco Centro', rubro: 'kiosco', estadoSuscripcion: 'PRUEBA' } };
  const { pedidos, errores } = await preparar(page, admin, { duenoMirado });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(baseURL + '/administracion');
  const tabla = page.getByRole('region', { name: 'Negocios' });
  await expect(tabla).toContainText('Promotor: Lucía Gómez');
  await expect(tabla).toContainText('Sin ventas en 7 días');
  await expect(tabla).toContainText('42 ventas en 7 días');
  await expect(page.getByRole('region', { name: 'Vencen en los próximos 7 días' })).toContainText('Kiosco Centro');
  await expect(page.getByText(/ya usaron más de una prueba/)).toBeVisible();
  // Filtro por promotor.
  await page.getByLabel('Filtrar por promotor').selectOption({ label: 'Lucía Gómez' });
  await expect(tabla.locator('tbody tr')).toHaveCount(1);
  await page.getByLabel('Filtrar por promotor').selectOption('');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/admin-negocios.png`, fullPage: true });

  // Pestaña Promotores: meta, comisión pagada y ranking.
  await page.getByRole('tab', { name: /Promotores/ }).click();
  await expect(page.getByRole('region', { name: 'Lista de promotores' })).toContainText('Juan Pérez');
  await page.getByLabel('Meta del mes (negocios que pagan)').fill('6');
  await page.getByRole('button', { name: 'Guardar meta' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/meta-promotores')?.body).toEqual({ cantidad: 6 });
  page.once('dialog', d => d.accept('Transferencia'));
  await page.getByRole('button', { name: 'Marcar pagada' }).click();
  await expect.poll(() => pedidos.find(p => p.path === '/api/superadmin/comisiones/21/pagar')?.body).toEqual({ nota: 'Transferencia' });
  await page.getByRole('tab', { name: 'Historial' }).click();
  await expect(page.getByRole('region', { name: 'Ranking de promotores' })).toContainText('9');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/admin-promotores.png`, fullPage: true });

  // Mirar: entra como el dueño, con la franja de solo lectura, y vuelve al panel.
  await page.getByRole('tab', { name: 'Negocios' }).click();
  await tabla.locator('tr', { hasText: 'Kiosco Centro' }).getByRole('button', { name: 'Mirar' }).click();
  await expect(page).toHaveURL(/\/productos/);
  await expect(page.getByText(/Estás mirando «Kiosco Centro»/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('saas_token'))).toBe('token-mirar');
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/mirando.png` });
  await page.getByRole('button', { name: 'Volver a mi panel' }).first().click();
  await expect(page).toHaveURL(/\/administracion/);
  expect(await page.evaluate(() => [localStorage.getItem('saas_token'), localStorage.getItem('saas_admin_token')])).toEqual(['x', null]);
  await expect(page.getByText(/Estás mirando/)).toHaveCount(0);
  expect(errores).toEqual([]);
});
