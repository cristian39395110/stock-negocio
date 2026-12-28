// Venta por gramos / importe en el navegador con API simulada: no usa backend ni base de datos.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.VENTAS_UI_URL || 'http://127.0.0.1:5187';

const pr = (id, nombre, factor, precioVenta, extra = {}) => ({ id, nombre, factor: String(factor), precioVenta: String(precioVenta), activo: true, codigos: [], permiteDecimal: false, ...extra });
const productos = [
  { id: 1, nombre: 'Agro Can Perro Adulto', categoria: 'Perros', unidadBase: 'kg', stock: '20.000', precioVenta: '1500.00', controlEnvases: true, permiteDecimal: true,
    presentaciones: [pr(10, '1 kilo', 1, 1500, { esBase: true, permiteDecimal: true }), pr(11, 'Bolsa 15 kg', 15, 19000, { requiereCerrado: true })] },
  { id: 2, nombre: 'Detergente Líquido', categoria: 'Limpieza', unidadBase: 'litro', stock: '200.000', precioVenta: '700.00', permiteDecimal: true,
    presentaciones: [pr(20, '1 Litro', 1, 700, { esBase: true, permiteDecimal: true }), pr(21, '2 Litros', 2, 1300)] },
  { id: 3, nombre: 'Escoba', categoria: 'Limpieza', unidadBase: 'unidad', stock: '10.000', precioVenta: '3500.00', permiteDecimal: false,
    presentaciones: [pr(30, 'unidad', 1, 3500, { esBase: true })] }
];

// Promoción simulada del 10% en Agro Can (solo para la prueba del carrito con promo).
let promoAgroCan = false;

// Cotización simulada con la misma regla que el backend: precio × cantidad al centavo, o precio manual.
function cotizar(body) {
  const detalles = body.detalles.map(d => {
    const p = productos.find(x => x.id === d.productoId), r = p.presentaciones.find(x => x.id === d.presentacionId);
    const lista = Math.round(Number(r.precioVenta) * Number(d.cantidad) * 100) / 100;
    const conPromo = promoAgroCan && !d.precioManual && d.productoId === 1;
    const total = d.precioManual ? Number(d.precioManual) : conPromo ? Math.round(lista * 90) / 100 : lista;
    return { productoId: d.productoId, presentacionId: d.presentacionId, cantidad: d.cantidad, total: total.toFixed(2), totalLista: lista.toFixed(2), precioManual: !!d.precioManual, promocion: conPromo ? '10% off Agro Can' : null };
  });
  const total = detalles.reduce((s, d) => s + Number(d.total), 0) - Number(body.descuento || 0);
  return { subtotal: total.toFixed(2), total: total.toFixed(2), descuento: '0.00', detalles };
}

const hoy = new Date().toISOString();
const linea = (id, extra) => ({ id, productoId: 1, presentacionId: 10, nombreProducto: 'Agro Can Perro Adulto', nombrePresentacion: '1 kilo', unidadVenta: 'kg', factorConversion: '1.000', cantidad: '0.400', cantidadBase: '0.400', precioUnitario: '1500.00', totalVenta: '600.00', descripcionPromocion: null, ...extra });
function historialInicial() {
  return [
    { id: 41, usuarioId: 1, vendedor: { nombre: 'Yo' }, createdAt: hoy, medioPago: 'efectivo', estado: 'confirmada', subtotal: '600.00', descuento: '0.00', total: '600.00', detalles: [linea(1)] },
    { id: 42, usuarioId: 1, vendedor: { nombre: 'Yo' }, createdAt: hoy, medioPago: 'transferencia', estado: 'confirmada', subtotal: '600.00', descuento: '50.00', total: '550.00', detalles: [linea(2, { totalVenta: '550.00', descripcionPromocion: 'Precio modificado manualmente (lista 600.00)' })] },
    { id: 43, usuarioId: 1, vendedor: { nombre: 'Yo' }, createdAt: hoy, medioPago: 'efectivo', estado: 'anulada', anuladoPor: 'Dueño', fechaAnulacion: hoy, observaciones: ' [Anulada: Cliente devolvió]', subtotal: '3500.00', descuento: '0.00', total: '3500.00', detalles: [linea(3, { productoId: 3, presentacionId: 30, nombreProducto: 'Escoba', nombrePresentacion: 'unidad', unidadVenta: 'unidad', cantidad: '1.000', cantidadBase: '1.000', precioUnitario: '3500.00', totalVenta: '3500.00' })] },
    { id: 44, usuarioId: 2, vendedor: { nombre: 'Otro' }, createdAt: hoy, medioPago: 'debito', estado: 'confirmada', subtotal: '3500.00', descuento: '0.00', total: '3500.00', detalles: [linea(4, { productoId: 3, presentacionId: 30, nombreProducto: 'Escoba', nombrePresentacion: 'unidad', unidadVenta: 'unidad', cantidad: '1.000', cantidadBase: '1.000', precioUnitario: '3500.00', totalVenta: '3500.00' })] }
  ];
}

async function preparar(page, rol = 'dueño') {
  const ventas = [];
  const anulaciones = [];
  const consultas = [];
  let historial = historialInicial();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: rol, rol, forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'prueba'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/productos') Object.assign(data, { productos });
    else if (path === '/api/ventas/cotizar') data.cotizacion = cotizar(req.postDataJSON());
    else if (path === '/api/ventas' && req.method() === 'POST') {
      const body = req.postDataJSON(); ventas.push(body);
      data = { ok: true, mensaje: 'Venta registrada.', venta: { id: ventas.length, total: cotizar(body).total } };
    } else if (path === '/api/ventas') {
      // Como el backend: el vendedor recibe solo sus ventas.
      const url = new URL(req.url());
      consultas.push(Object.fromEntries(url.searchParams));
      let lista = rol === 'vendedor' ? historial.filter(v => v.usuarioId === usuario.id) : historial;
      if (url.searchParams.get('estado')) lista = lista.filter(v => v.estado === url.searchParams.get('estado'));
      const porPagina = Number(url.searchParams.get('porPagina') || 100), pagina = Number(url.searchParams.get('pagina') || 1);
      Object.assign(data, { ventas: lista.slice((pagina - 1) * porPagina, pagina * porPagina), totalRegistros: lista.length, pagina, paginas: Math.max(1, Math.ceil(lista.length / porPagina)) });
    } else if (path === '/api/autorizaciones') data = { ok: true, permiso: 'permiso-firmado', autorizadoPor: 'Dueña' };
    else if (path === '/api/usuarios') data.usuarios = [{ id: 1, nombre: 'Yo' }, { id: 2, nombre: 'Otro' }];
    else if (/^\/api\/ventas\/\d+\/anular$/.test(path)) {
      const id = Number(path.split('/')[3]), body = req.postDataJSON();
      anulaciones.push({ id, ...body });
      historial = historial.map(v => v.id === id ? { ...v, estado: 'anulada', anuladoPor: usuario.nombre, observaciones: `[Anulada: ${body.motivo}]` } : v);
      data = { ok: true, mensaje: 'Venta anulada y stock devuelto.' };
    }
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/ventas');
  await expect(page.getByRole('heading', { name: 'Venta en Caja' })).toBeVisible();
  return { ventas, errores, anulaciones, consultas };
}

const tarjeta = (page, nombre) => page.locator('.venta-producto-card', { hasText: nombre });
const panel = page => page.getByRole('dialog', { name: /Venta fraccionada/ });

test('por peso, por importe, edición, redondeo y stock insuficiente', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { errores } = await preparar(page);

  // Seleccionar la presentación fraccionada abre el panel.
  await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
  await expect(panel(page)).toContainText('Stock disponible');
  await expect(panel(page)).toContainText('/kg');

  for (const [gramos, total] of [['250', '375,00'], ['400', '600,00'], ['500', '750,00'], ['750', '1.125,00']]) {
    await page.getByLabel('Cantidad en gramos').fill(gramos);
    await expect(panel(page).locator('.vf-linea')).toContainText(`${gramos} g`);
    await expect(panel(page).locator('.vf-linea')).toContainText(total);
  }
  // Cambiar de unidad convierte el número (750 g → 0,75 kg); se acepta coma decimal.
  await page.getByRole('button', { name: 'kg', exact: true }).click();
  await expect(page.getByLabel('Cantidad en kilos')).toHaveValue('0,75');
  await page.getByLabel('Cantidad en kilos').fill('1,5');
  await expect(panel(page).locator('.vf-linea')).toContainText('2.250,00');

  // Stock insuficiente (20 kg).
  await page.getByLabel('Cantidad en kilos').fill('25');
  await expect(panel(page)).toContainText('Pusiste 25 kg y hay 20 kg');
  await expect(page.getByRole('button', { name: 'Agregar al carrito' })).toBeDisabled();

  // 400 g al carrito.
  await page.getByRole('button', { name: 'g', exact: true }).click();
  await page.getByLabel('Cantidad en gramos').fill('400');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  const cantidadKilo = page.getByRole('button', { name: /^Cambiar cantidad de Agro Can Perro Adulto/ });
  await expect(cantidadKilo).toHaveText('400 g');
  await expect(page.locator('.vc-linea', { hasText: 'Agro Can' })).toContainText(/Suelto · 400 g × \$\s?1\.500\/kg = \$\s?600/);

  // Por importe: $900 → 600 g; se suma a la línea (0,4 + 0,6 = 1,000).
  await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByRole('tab', { name: /Por importe/ }).click();
  for (const [importe, gramos] of [['600', '400 g'], ['900', '600 g'], ['1200', '800 g']]) {
    await page.getByLabel('Importe en pesos').fill(importe);
    await expect(panel(page).locator('.vf-linea')).toContainText(gramos);
  }
  await page.getByLabel('Importe en pesos').fill('1000');
  await expect(panel(page)).toContainText('667 g');
  await expect(panel(page)).toContainText(/se cobrará \$\s?1\.000,50/);
  await page.getByLabel('Importe en pesos').fill('900');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  await expect(cantidadKilo).toHaveText('1 kg');

  // Editar desde el carrito: 750 g.
  await cantidadKilo.click();
  await expect(page.getByLabel('Cantidad en gramos')).toHaveValue('1000');
  await page.getByLabel('Cantidad en gramos').fill('750');
  await page.getByRole('button', { name: 'Actualizar carrito' }).click();
  await expect(cantidadKilo).toHaveText('750 g');
  await expect(page.locator('.vc-impacto')).toContainText('−0,75 kg');

  expect(errores).toEqual([]);
});

test('carrito: renglón por peso con promoción se lee bien (detalle a lo ancho y precio de lista tachado)', async ({ page }) => {
  promoAgroCan = true;
  try {
    for (const ancho of [1440, 390]) {
      await page.setViewportSize({ width: ancho, height: 1000 });
      const { errores } = await preparar(page);
      await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
      await page.getByRole('button', { name: 'kg', exact: true }).click();
      await page.getByLabel('Cantidad en kilos').fill('5');
      await page.getByRole('button', { name: 'Agregar al carrito' }).click();
      const renglon = page.locator('.vc-linea', { hasText: 'Agro Can' });
      await expect(renglon).toHaveClass(/vc-linea-larga/);
      await expect(renglon.locator('.vc-linea-promo')).toContainText('10% off Agro Can');
      await expect(renglon.locator('.vc-precio-lista')).toContainText(/7\.500,00/);
      await expect(renglon.locator('.vc-linea-total strong')).toContainText(/6\.750,00/);
      // El detalle ocupa todo el ancho: no queda una palabra por renglón.
      const detalle = await renglon.locator('.vc-linea-detalle small').first().boundingBox();
      expect(detalle.height).toBeLessThan(40);
      expect(detalle.width).toBeGreaterThan(180);
      if (process.env.CAPTURAS_DIR) await renglon.screenshot({ path: `${process.env.CAPTURAS_DIR}/carrito-promo-${ancho}.png` });
      expect(errores).toEqual([]);
    }
  } finally { promoAgroCan = false; }
});

test('venta combinada, precio manual del dueño y F12', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { ventas, errores } = await preparar(page);

  // Fraccionado (detergente por litros) + unidad entera + fraccionado (alimento).
  await tarjeta(page, 'Detergente').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await page.getByLabel('Cantidad en litros').fill('2');
  await expect(panel(page).locator('.vf-linea')).toContainText('1.400,00');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();

  await page.getByRole('button', { name: 'Agregar Escoba - unidad', exact: true }).click();
  await page.getByRole('button', { name: 'Sumar Escoba' }).click();
  await expect(page.getByLabel('Cantidad de Escoba unidad', { exact: true })).toHaveValue('2');

  await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByLabel('Cantidad en gramos').fill('250');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();

  // Precio manual de la línea del alimento (solo en esta venta).
  await page.getByRole('button', { name: 'Modificar precio de Agro Can Perro Adulto' }).click();
  await page.getByLabel('Precio de la línea Agro Can Perro Adulto').fill('400');
  await page.getByLabel('Precio de la línea Agro Can Perro Adulto').press('Enter');
  await expect(page.locator('.vc-linea', { hasText: 'Agro Can' })).toContainText('Precio modificado');

  await page.getByRole('button', { name: /Transferencia/ }).click();
  await expect(page.getByRole('group', { name: 'Medio de pago' }).getByRole('button', { name: 'Transferencia' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vc-total')).toContainText('8.800,00');

  // F12 confirma: por ser transferencia, primero la ventana de cobro con el monto; se confirma a mano.
  await expect(page.getByRole('button', { name: 'Confirmar venta', exact: true })).toBeEnabled();
  await page.keyboard.press('F12');
  const cobro = page.getByRole('dialog', { name: 'Cobro por transferencia' });
  await expect(cobro).toContainText('8.800,00');
  expect(ventas.length).toBe(0);
  await cobro.getByRole('button', { name: 'Me llegó la transferencia' }).click();
  await expect(page.getByRole('status').getByText('Venta aprobada', { exact: true })).toBeVisible();
  expect(ventas.length).toBe(1);
  expect(ventas[0].medioPago).toBe('transferencia');
  expect(ventas[0].detalles).toEqual([
    { productoId: 2, presentacionId: 20, cantidad: '2.000' },
    { productoId: 3, presentacionId: 30, cantidad: 2 },
    { productoId: 1, presentacionId: 10, cantidad: '0.250', precioManual: '400' }
  ]);
  expect(ventas[0].totalEsperado).toBe('8800.00');
  await expect(page.getByText('Agregá productos para comenzar.')).toBeVisible();
  expect(errores).toEqual([]);
});

test('controles anteriores intactos y vendedor sin precio manual', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { ventas, errores } = await preparar(page, 'vendedor');

  // En lo suelto, "Agregar" pregunta el peso: no suma 1 kilo.
  await page.getByLabel('Buscar por nombre', { exact: true }).fill('Agro');
  await page.getByRole('button', { name: 'Agregar Agro Can Perro Adulto - 1 kilo', exact: true }).click();
  await expect(page.getByText('Agregá productos para comenzar.')).toBeVisible();
  await page.getByLabel('Cantidad en gramos').fill('250');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  // Puede pedir otro precio, pero sin la clave del dueño no se aplica.
  await page.getByRole('button', { name: /Modificar precio/ }).click();
  await page.getByLabel(/^Precio de la línea/).fill('1');
  await page.getByRole('button', { name: 'Aplicar precio' }).click();
  await expect(page.getByText('El dueño escribe su clave')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).last().click();
  await expect(page.locator('.vc-manual')).toHaveCount(0);
  await expect(page.getByLabel('Descuento', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Débito', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar venta', exact: true }).click();
  await expect(page.getByRole('status').getByText('Venta aprobada', { exact: true })).toBeVisible();
  expect(ventas[0].detalles).toEqual([{ productoId: 1, presentacionId: 10, cantidad: '0.250' }]);
  expect(ventas[0].medioPago).toBe('debito');

  // Cantidad cero bloquea la confirmación.
  await page.getByLabel('Buscar por nombre', { exact: true }).fill('Escoba');
  await page.getByRole('button', { name: 'Agregar Escoba - unidad', exact: true }).click();
  await page.getByLabel('Cantidad de Escoba unidad', { exact: true }).fill('0');
  await expect(page.getByRole('button', { name: 'Confirmar venta', exact: true })).toBeDisabled();
  await page.getByTitle('Quitar producto', { exact: true }).click();
  await expect(page.getByText('Agregá productos para comenzar.')).toBeVisible();
  expect(errores).toEqual([]);
});

test('390 px sin desborde de la página', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errores } = await preparar(page);
  await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByLabel('Cantidad en gramos').fill('400');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-movil.png'), fullPage: true });
  const desborde = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(desborde).toBeLessThanOrEqual(1);
  expect(errores).toEqual([]);
});

test('captura de escritorio', async ({ page }) => {
  test.skip(!process.env.CAPTURA, 'solo para revisar el diseño');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await preparar(page);
  await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByLabel('Cantidad en gramos').fill('400');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  await page.getByRole('button', { name: 'Agregar Escoba - unidad', exact: true }).click();
  await tarjeta(page, 'Detergente').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByRole('tab', { name: /Por importe/ }).click();
  await page.getByLabel('Importe en pesos').fill('1000');
  await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-panel.png') });
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  await page.screenshot({ path: process.env.CAPTURA });
  await page.getByRole('tab', { name: /Historial/ }).click();
  await page.getByRole('button', { name: 'Venta 42' }).click();
  await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-historial.png') });
});

test('dueño: historial en pestaña, detalle con gramos y precio modificado, anulación con motivo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { errores, anulaciones, consultas } = await preparar(page);

  // La pantalla de venta ya no tiene el historial debajo.
  await expect(page.getByRole('heading', { name: 'Ventas anteriores' })).toHaveCount(0);
  await page.getByRole('tab', { name: /Historial/ }).click();
  await expect(page.getByRole('tab', { name: /Historial/ })).toHaveAttribute('aria-selected', 'true');

  // Por defecto: hoy, paginado de a 20.
  await expect(page.locator('.hv-fila')).toHaveCount(4); // espera la respuesta antes de mirar qué se pidió
  const ultima = consultas[consultas.length - 1];
  expect(ultima.pagina).toBe('1'); expect(ultima.porPagina).toBe('20'); expect(ultima.desde).toBeTruthy();
  await expect(page.getByRole('button', { name: 'Venta 43' })).toContainText('Anulada por Dueño');
  await expect(page.getByRole('button', { name: 'Venta 42' })).toContainText('Precio modificado');
  await expect(page.getByLabel('Filtrar por vendedor')).toBeVisible();

  // Solo con cambios: anuladas o con precio modificado.
  await page.getByLabel('Solo con cambios (anuladas o precio modificado)').check();
  await expect(page.locator('.hv-fila')).toHaveCount(2);
  await page.getByLabel('Solo con cambios (anuladas o precio modificado)').uncheck();

  // Detalle de la anulada: quién, cuándo y motivo.
  await page.getByRole('button', { name: 'Venta 43' }).click();
  const detalle = page.getByRole('dialog', { name: 'Detalle de la venta 43' });
  await expect(detalle).toContainText('Anulada por Dueño');
  await expect(detalle).toContainText('Motivo: Cliente devolvió');
  await expect(detalle.getByRole('button', { name: /Anular/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cerrar detalle' }).click();

  // Detalle fraccionado y anulación con motivo (el dueño puede anular la de otro vendedor).
  await page.getByRole('button', { name: 'Venta 41' }).click();
  const d41 = page.getByRole('dialog', { name: 'Detalle de la venta 41' });
  await expect(d41).toContainText(/400 g × \$\s?1\.500,00\/kg/);
  await d41.getByRole('button', { name: /Anular \/ devolver/ }).click();
  await expect(d41.getByRole('button', { name: 'Confirmar anulación' })).toBeDisabled();
  await expect(d41).toContainText('Vuelve como contenido abierto');
  await d41.getByLabel('Motivo de la anulación').fill('Se equivocó de alimento');
  await d41.getByRole('button', { name: 'Confirmar anulación' }).click();
  await expect(d41).toContainText('Venta anulada y stock devuelto.');
  await expect(d41).toContainText('Anulada por yo'.replace('yo', 'dueño'));
  expect(anulaciones).toEqual([{ id: 41, motivo: 'Se equivocó de alimento', devoluciones: { 1: 'abierto' } }]);
  await page.getByRole('button', { name: 'Cerrar detalle' }).click();
  await page.getByRole('button', { name: 'Venta 44' }).click();
  await expect(page.getByRole('dialog', { name: 'Detalle de la venta 44' }).getByRole('button', { name: /Anular/ })).toBeVisible();
  expect(errores).toEqual([]);
});

test('vendedor: ve solo sus ventas y anula las propias con la clave del dueño', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { errores, anulaciones } = await preparar(page, 'vendedor');
  await page.getByRole('tab', { name: /Historial/ }).click();
  await expect(page.getByText('Ves únicamente las ventas que registraste vos.')).toBeVisible();
  await expect(page.locator('.hv-fila')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Venta 44' })).toHaveCount(0);
  await expect(page.getByLabel('Filtrar por vendedor')).toHaveCount(0);
  await page.getByRole('button', { name: 'Venta 42' }).click();
  const d42 = page.getByRole('dialog', { name: 'Detalle de la venta 42' });
  await d42.getByRole('button', { name: /Anular \/ devolver/ }).click();
  await expect(d42).toContainText('Hace falta la clave del dueño, y queda anotado que la pediste vos.');
  await d42.getByLabel('Motivo de la anulación').fill('Cobré mal');
  await d42.getByRole('button', { name: 'Confirmar anulación' }).click();
  expect(anulaciones).toEqual([]);
  await page.getByLabel('Clave del dueño', { exact: true }).last().fill('la-clave');
  await page.getByRole('button', { name: 'Autorizar' }).click();
  await expect(d42).toContainText('Anulada por vendedor');
  expect(anulaciones[0]).toMatchObject({ id: 42, motivo: 'Cobré mal', permisos: ['permiso-firmado'] });
  expect(errores).toEqual([]);
});

test('últimas ventas abre el detalle en el historial', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { errores } = await preparar(page);
  await page.getByRole('button', { name: 'Últimas ventas' }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(4);
  await page.getByRole('menuitem').filter({ hasText: '#42' }).click();
  await expect(page.getByRole('tab', { name: /Historial/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('dialog', { name: 'Detalle de la venta 42' })).toContainText('Precio modificado manualmente');
  expect(errores).toEqual([]);
});

test('carrito: "Confirmar venta" siempre visible sin bajar la página', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  const { errores } = await preparar(page);
  for (const nombre of ['Escoba', 'Detergente Líquido', 'Agro Can Perro Adulto']) {
    const card = tarjeta(page, nombre);
    await card.getByRole('button', { name: /^Agregar / }).click();
    if (nombre !== 'Escoba') { await panel(page).getByRole('button', { name: /^1 (kg|L)$/ }).click(); await page.getByRole('button', { name: 'Agregar al carrito' }).click(); }
  }
  // Más líneas, el aviso de "Agregado" arriba y la página en su posición inicial: el peor caso.
  await tarjeta(page, 'Detergente Líquido').locator('.venta-presentacion-opcion').nth(1).click();
  await tarjeta(page, 'Detergente Líquido').getByRole('button', { name: /^Agregar / }).click();
  await tarjeta(page, 'Agro Can').locator('.venta-presentacion-opcion.fraccionable').click();
  await page.getByLabel('Cantidad en gramos').fill('400');
  await page.getByRole('button', { name: 'Agregar al carrito' }).click();
  await page.getByRole('button', { name: 'Sumar Escoba' }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-800.png') });
  // Sin hacer scroll, el botón de confirmar está dentro de la ventana.
  const caja = await page.getByRole('button', { name: 'Confirmar venta', exact: true }).boundingBox();
  expect(caja.y + caja.height).toBeLessThanOrEqual(800);
  // Al bajar por los productos, el carrito sigue a la vista.
  await page.mouse.wheel(0, 600);
  const despues = await page.getByRole('button', { name: 'Confirmar venta', exact: true }).boundingBox();
  expect(despues.y).toBeGreaterThanOrEqual(0);
  expect(despues.y + despues.height).toBeLessThanOrEqual(800);
  expect(errores).toEqual([]);
});

test('celular: barra flotante lleva al carrito', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errores } = await preparar(page);
  await expect(page.locator('.vc-barra-carrito')).toHaveCount(0);
  await tarjeta(page, 'Escoba').getByRole('button', { name: /^Agregar / }).click();
  const barra = page.locator('.vc-barra-carrito');
  await expect(barra).toBeVisible();
  await expect(barra).toContainText('Carrito (1)');
  await barra.click();
  await expect(page.locator('#vc-carrito')).toBeInViewport();
  expect(errores).toEqual([]);
});
