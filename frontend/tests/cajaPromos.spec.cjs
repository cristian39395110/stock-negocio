// Caja (celular y computadora) y promociones combo con API simulada: no usa backend ni base de datos.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.CAJA_UI_URL || 'http://127.0.0.1:5187';

const anoche = new Date(); anoche.setDate(anoche.getDate() - 1); anoche.setHours(20, 0, 0, 0);
const caja = {
  id: 7, estado: 'abierta', fechaApertura: anoche.toISOString(), usuarioApertura: { nombre: 'María' },
  saldoInicial: '10000.00', saldoFinalEsperado: '23500.00', totalVentasEfectivo: '15000.00', totalVentasDigital: '8000.00', totalIngresos: '1000.00', totalEgresos: '2500.00',
  resumen: { dineroInicial: '10000.00', ventasEfectivo: '15000.00', ventasTransferencia: '6000.00', ventasOtros: '2000.00', ingresos: '1000.00', egresos: '2500.00', totalVendido: '23000.00', efectivoEsperado: '23500.00' },
  movimientosManualesDigitales: [], advertencias: []
};
const movimientos = { registros: [
  { id: 'venta-1', fecha: anoche.toISOString(), tipo: 'Venta', descripcion: 'VTA-1', responsable: 'María', medioPago: 'efectivo', importe: '15000.00', efectoEfectivo: '15000.00' },
  { id: 'mov-2', fecha: new Date().toISOString(), tipo: 'Egreso', descripcion: 'Flete', responsable: 'María', medioPago: 'efectivo', importe: '2500.00', efectoEfectivo: '-2500.00' }
], total: 2, pagina: 1, porPagina: 20 };
const cerrada = { id: 6, estado: 'cerrada', fechaApertura: new Date(Date.now() - 3 * 86400000).toISOString(), fechaCierre: new Date(Date.now() - 2 * 86400000 - 3600000).toISOString(),
  usuarioApertura: { nombre: 'Juan' }, usuarioCierre: { nombre: 'Dueño' }, saldoInicial: '5000.00', totalVendido: '30000.00', saldoFinalEsperado: '20000.00', saldoFinalReal: '19500.00', diferencia: '-500.00' };

async function preparar(page, rol = 'dueño') {
  const posts = [];
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'María', rol, forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (req.method() === 'POST') posts.push({ path, body: req.postDataJSON() });
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/cajas/actual') Object.assign(data, { caja, movimientos });
    else if (path === '/api/cajas/historial') Object.assign(data, { cajas: [{ ...caja, totalVendido: '23000.00', saldoFinalReal: null, diferencia: null }, cerrada], total: 2, pagina: 1, porPagina: 20 });
    else if (path === '/api/cajas/6') Object.assign(data, { caja: { ...caja, ...cerrada, resumen: caja.resumen, movimientosManualesDigitales: [] }, movimientos });
    else if (/\/api\/cajas\/7\/(movimiento|cerrar)/.test(path)) data.mensaje = 'Operación registrada.';
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/caja');
  await expect(page.getByRole('heading', { name: 'Caja abierta — turno actual' })).toBeVisible();
  return { posts, errores };
}

test('caja: estado del turno, medianoche, cuadre, movimiento y cierre con confirmación', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { posts, errores } = await preparar(page);
  await expect(page.locator('.caja-estado')).toContainText('abrió María');
  await expect(page.locator('.caja-estado')).toContainText('Cruzó la medianoche');
  // Horario de 24 h: la apertura de las 20:00 nunca se muestra como 08:00.
  await expect(page.locator('.caja-estado')).toContainText('Desde las 20:00');
  await expect(page.locator('.caja-estado')).not.toContainText('08:00');
  await expect(page.locator('.caja-historial tbody tr').first()).toContainText('sigue abierta después de medianoche');
  const cuadre = page.getByLabel('Cuadre del efectivo');
  for (const valor of ['10.000,00', '15.000,00', '1.000,00', '2.500,00', '23.500,00']) await expect(cuadre).toContainText(valor);
  await expect(page.locator('.caja-card')).toHaveCount(8);

  // Movimiento y cierre en la misma fila en computadora.
  const [mov, cierre] = await Promise.all([page.getByRole('heading', { name: 'Registrar movimiento de dinero' }).boundingBox(), page.getByRole('heading', { name: 'Rendir y cerrar caja' }).boundingBox()]);
  expect(Math.abs(mov.y - cierre.y)).toBeLessThan(5);

  await page.locator('select[name="tipo"]').selectOption('egreso');
  await page.locator('select[name="medioPago"]').selectOption('efectivo');
  await page.getByLabel('Importe', { exact: true }).fill('300');
  await page.getByLabel('Motivo obligatorio').fill('Bolsas');
  await page.getByRole('button', { name: 'Registrar movimiento', exact: true }).click();
  await expect(page.getByText('Operación registrada.')).toBeVisible();
  expect(posts.find(p => p.path === '/api/cajas/7/movimiento').body).toMatchObject({ tipo: 'egreso', medioPago: 'efectivo', monto: '300', motivo: 'Bolsas' });

  await page.getByLabel('¿Cuánto efectivo contaste realmente?').fill('23000');
  await expect(page.locator('.caja-cierre')).toContainText('Falta dinero en caja');
  await page.getByRole('button', { name: 'Revisar cierre', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Efectivo esperado');
  await page.getByRole('button', { name: 'Confirmar cierre de caja' }).click();
  await expect(page.getByText('Operación registrada.')).toBeVisible();
  expect(posts.find(p => p.path === '/api/cajas/7/cerrar').body).toMatchObject({ saldoFinalReal: '23000', esperadoConfirmado: '23500.00' });

  // Historial: jornada, cierre al día siguiente y diferencia marcada.
  const filas = page.locator('.caja-historial tbody tr');
  await expect(filas.nth(1).locator('td').nth(0)).toContainText('cerró al día siguiente');
  await expect(filas.nth(1).locator('td.caja-mal')).toContainText('-');
  await filas.nth(1).getByRole('button', { name: 'Ver detalle', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Detalle del turno' })).toContainText('Jornada del');
  expect(errores).toEqual([]);
});

test('caja en celular: sin desbordes y tablas como tarjetas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errores } = await preparar(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator('.caja-tabla thead').first()).toBeHidden();
  const celda = page.locator('.caja-historial tbody tr').first().locator('td').nth(1);
  expect(await celda.evaluate(td => getComputedStyle(td, '::before').content)).toContain('Apertura');
  const [mov, cierre] = await Promise.all([page.getByRole('heading', { name: 'Registrar movimiento de dinero' }).boundingBox(), page.getByRole('heading', { name: 'Rendir y cerrar caja' }).boundingBox()]);
  expect(cierre.y).toBeGreaterThan(mov.y + 50);
  if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-caja-movil.png'), fullPage: true });
  expect(errores).toEqual([]);
});

test('captura de caja en computadora', async ({ page }) => {
  test.skip(!process.env.CAPTURA, 'solo para revisar el diseño');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await preparar(page);
  await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-caja.png'), fullPage: true });
});

test('promociones: crear combo de varios productos y verlo aplicado solo en el carrito', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  const pr = (id, nombre, precio, decimal) => ({ id, nombre, factor: '1', precioVenta: precio, activo: true, esBase: true, permiteDecimal: decimal, codigos: [] });
  const productos = [
    { id: 1, nombre: 'Agrocan Adulto', unidadBase: 'kg', stock: '50', precioVenta: '1200', presentaciones: [pr(10, '1 kilo', '1200', true)] },
    { id: 2, nombre: 'Nutricare Adulto', unidadBase: 'kg', stock: '50', precioVenta: '1000', presentaciones: [pr(20, '1 kilo', '1000', true)] },
    { id: 3, nombre: 'Arroz 1kg', unidadBase: 'unidad', stock: '50', precioVenta: '800', presentaciones: [pr(30, 'unidad', '800', false)] }
  ];
  const creadas = [];
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/productos') data.productos = productos;
    else if (path === '/api/promociones' && req.method() === 'POST') { creadas.push(req.postDataJSON()); data.mensaje = 'Combo creado.'; }
    else if (path === '/api/promociones') data.promociones = creadas.map((c, i) => ({ id: i + 1, activa: true, ...c, items: c.items?.map(it => ({ ...it, producto: productos.find(p => p.id === it.productoId).nombre, presentacion: '1 kilo' })) }));
    else if (path === '/api/ventas') data.ventas = [];
    else if (path === '/api/ventas/cotizar') data.cotizacion = { subtotal: '11800.00', total: '11000.00', descuento: '800.00', detalles: [], combos: [{ id: 1, nombre: 'Combo perro', veces: 1, ahorro: '800.00' }] };
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/promociones');
  await page.getByRole('tab', { name: /Combo de varios productos/ }).click();
  const f = page.getByRole('form', { name: 'Nuevo combo' });
  await f.getByLabel('Nombre del combo').fill('Combo perro');
  await f.getByLabel('Producto 1', { exact: true }).selectOption({ label: 'Agrocan Adulto' });
  await f.getByLabel('Cantidad 1').fill('5');
  await f.getByLabel('Producto 2', { exact: true }).selectOption({ label: 'Nutricare Adulto' });
  await f.getByLabel('Cantidad 2').fill('5');
  await f.getByRole('button', { name: 'Agregar producto' }).click();
  await f.getByLabel('Producto 3', { exact: true }).selectOption({ label: 'Arroz 1kg' });
  await expect(f.locator('.promos-resumen')).toContainText('11.800,00');
  await f.getByLabel('Precio del combo').fill('12000');
  await expect(f.locator('.promos-errores')).toContainText('menor que el precio normal');
  await f.getByLabel('Precio del combo').fill('11000');
  await expect(f.locator('.promos-resumen')).toContainText('800,00');
  await f.getByRole('button', { name: 'Crear combo' }).click();
  await expect(page.getByText('Combo creado.', { exact: false })).toBeVisible();
  expect(creadas[0]).toEqual({ tipo: 'combo', nombre: 'Combo perro', precioFijo: '11000', medioPago: '',
    items: [{ productoId: 1, presentacionId: 10, cantidad: '5' }, { productoId: 2, presentacionId: 20, cantidad: '5' }, { productoId: 3, presentacionId: 30, cantidad: '1' }] });
  await expect(page.locator('.promos-card')).toContainText('5 × Agrocan Adulto');

  // En Ventas, el carrito muestra el combo que aplicó el servidor.
  await page.goto(baseURL + '/ventas');
  await page.getByRole('button', { name: 'Agregar Arroz 1kg - unidad', exact: true }).click();
  await expect(page.locator('.vc-combos')).toContainText('Combo perro');
  await expect(page.locator('.vc-combos')).toContainText('800,00');
  expect(errores).toEqual([]);
});
