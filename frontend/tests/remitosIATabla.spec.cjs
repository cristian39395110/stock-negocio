// Tabla tipo Excel de remitos IA con API simulada: no usa backend ni base de datos.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.REMITOS_UI_URL || 'http://127.0.0.1:5187';

const pr = (id, nombre, factor, precioVenta, extra = {}) => ({
  id, nombre, factor: String(factor), precioVenta: String(precioVenta), porcentajeRecargo: null,
  redondeoPrecio: 100, activo: true, codigos: [], snapshot: `snap-${id}`, permiteDecimal: false, requiereCerrado: false, ...extra
});

const productos = [
  { id: 1, nombre: 'Agrocan Adulto 15kg', marca: 'Agrocan', unidadBase: 'kg', stock: '30.000', costo: '1000.0000', precioVenta: '1500.00', controlEnvases: true, permiteDecimal: true,
    presentaciones: [pr(10, '1 kilo', 1, 1500, { esBase: true, permiteDecimal: true, porcentajeRecargo: '45.00' }), pr(11, 'Bolsa 15 kg', 15, 20000, { requiereCerrado: true, porcentajeRecargo: '40.00' })] },
  { id: 2, nombre: 'Detergente concentrado', unidadBase: 'litro', stock: '10.000', costo: '600.0000', precioVenta: '1200.00', controlEnvases: true, permiteDecimal: true,
    presentaciones: [pr(20, '1 litro', 1, 1200, { esBase: true, permiteDecimal: true }), pr(21, '2 litros', 2, 2300), pr(22, '5 litros', 5, 5500), pr(23, 'Tambor 200 L', 200, 180000, { requiereCerrado: true })] },
  { id: 3, nombre: 'Arroz largo fino', unidadBase: 'unidad', stock: '6.000', costo: '900.0000', precioVenta: '1300.00', controlEnvases: false, permiteDecimal: false,
    presentaciones: [pr(30, '1 unidad', 1, 1300, { esBase: true }), pr(31, 'Pack x12', 12, 15000)] },
  { id: 4, nombre: 'Galletitas de agua', unidadBase: 'unidad', stock: '0.000', costo: '350.0000', precioVenta: '600.00', controlEnvases: false, permiteDecimal: false,
    presentaciones: [pr(40, '1 paquete', 1, 600, { esBase: true }), pr(41, 'Caja 24', 24, 13000)] },
  { id: 5, nombre: 'Escoba plástica', unidadBase: 'unidad', stock: '2.000', costo: '2000.0000', precioVenta: '3500.00', controlEnvases: false, permiteDecimal: false, codigo: '7790002000025',
    presentaciones: [pr(50, '1 unidad', 1, 3500, { esBase: true })] },
  { id: 6, nombre: 'Cloro concentrado', unidadBase: 'litro', stock: '4.000', costo: '500.0000', precioVenta: '900.00', controlEnvases: false, permiteDecimal: true,
    presentaciones: [pr(60, 'Botella 1 L', 1, 900, { esBase: true, permiteDecimal: true })] }
];

const renglon = (id, descripcion, cantidad, costo, extra = {}) => ({
  id, filaNumero: id, descripcionOriginal: descripcion, estadoRevision: 'pendiente_revision', excluido: false,
  datosExtraidos: { descripcion, cantidad, costoUnitario: costo, subtotal: cantidad * costo, codigoBarras: null, codigoProveedor: null, ...extra },
  revision: { cantidad: String(cantidad), costoCompra: String(costo), precio: { modo: 'mantener' } },
  candidatos: []
});

function remitoInicial() {
  return {
    id: 1, estado: 'analizado', proveedorId: 1, tipoComprobante: 'Remito', numeroComprobante: '0001-00000123',
    fechaComprobante: '2026-10-30', versionRevision: 1, datosDocumento: { advertencias: [] }, productos,
    detalles: [
      renglon(1, 'Agro Can Perro Adulto 15 KG', 2, 24000),
      renglon(2, 'Agrocan Adulto 22 KG', 5, 30000),
      renglon(3, 'Detergente concentrado tambor 200 lts', 1, 150000),
      renglon(4, 'Arroz largo fino 1kg pack x 12', 4, 12000),
      renglon(5, 'Galletitas de agua caja 24 paquetes', 3, 9000),
      renglon(6, 'Escoba plástica', 10, 2500),
      renglon(7, 'Lavandina Ayudín 1 L', 6, 800)
    ]
  };
}

// simple=false: la mayoría de las pruebas revisa la tabla completa (18 columnas); la vista simple es la de entrada.
async function preparar(page, { simple = false } = {}) {
  await page.addInitScript(valor => localStorage.setItem('remitoIA.modoSimple', valor), simple ? '1' : '0');
  let actual = remitoInicial();
  const contadores = { guardados: 0, confirmaciones: 0 };
  const cuerpos = [];
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => localStorage.setItem('saas_token', 'prueba'));
  // Estas pruebas son de la carga detallada (la de siempre); la página abre por defecto en la carga rápida.
  await page.addInitScript(() => localStorage.setItem('ingreso.vista', 'detallada'));
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const data = { ok: true };
    if (path === '/api/auth/me') data.usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1 };
    else if (path === '/api/proveedores') data.proveedores = [{ id: 1, nombre: 'Distribuidor' }];
    else if (path === '/api/productos') Object.assign(data, { productos, total: productos.length, pagina: 1, paginas: 1, filtros: {} });
    else if (path === '/api/remitos-ia' && req.method() === 'GET') data.remitos = [{ id: 1, estado: actual.estado }];
    else if (path === '/api/remitos-ia/1/confirmar') {
      contadores.confirmaciones++;
      await new Promise(r => setTimeout(r, 300));
      actual = { ...actual, estado: 'confirmado' };
      data.resultado = { id: 1, estado: 'confirmado' };
    } else if (path === '/api/remitos-ia/1' && req.method() === 'PUT') {
      contadores.guardados++;
      const body = req.postDataJSON();
      cuerpos.push(body);
      // Igual que el backend: solo persiste los campos conocidos de la revisión.
      const conocidos = ['productoId', 'presentacionId', 'cantidad', 'costoCompra', 'confirmado', 'costoRevisado', 'precio', 'preciosPresentaciones', 'snapshot', 'codigoBarras', 'aprobarCodigoBarras', 'nuevo', 'actualizarNombre', 'nombreProducto', 'presentacionCodigoId', 'presentacionCodigoIndex'];
      actual = {
        ...actual, versionRevision: actual.versionRevision + 1,
        detalles: body.detalles.map(d => ({
          ...actual.detalles.find(a => a.id === d.id), excluido: d.excluido,
          revision: Object.fromEntries(Object.entries(d.revision).filter(([k]) => conocidos.includes(k)))
        }))
      };
      data.remito = actual;
    } else if (path === '/api/remitos-ia/1') data.remito = actual;
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: 'Cargar remito con IA', exact: true }).click();
  await page.getByRole('tab', { name: /Remitos anteriores/ }).click();
  await page.locator('.remitos-ia-historial-item').first().getByRole('button').first().click();
  await expect(page.locator('table.remito-tabla-excel')).toBeVisible();
  await abrirBloques(page);
  return { errores, contadores, cuerpos };
}

// La tabla agrupa los renglones en bloques (Ya los tenés / Para revisar / Nuevos / Excluidos)
// y algunos arrancan plegados: se abren todos para revisar cada renglón.
async function abrirBloques(page) {
  const plegados = page.locator('.ria2-bloque-titulo[aria-expanded="false"]');
  while (await plegados.count()) await plegados.first().click();
}

// Fila por número de renglón del remito (#), no por posición: los bloques cambian el orden.
const fila = (page, n) => page.locator('table.ria2-tabla tbody tr.ria2-fila')
  .filter({ has: page.locator('td.c-num', { hasText: new RegExp(`^${n}$`) }) });
const celda = (page, n, clase) => fila(page, n).locator(`td.${clase}`);
const estado = (page, n) => celda(page, n, 'c-estado').getByRole('button');
const pie = page => page.locator('.ria2-pie');
const abrirAjustes = async page => {
  const menu = page.locator('.ria2-ajustes');
  if (!(await menu.evaluate(e => e.open))) await menu.locator('summary').click();
};

test('una línea por producto, 18 columnas, coincidencias y conversiones', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores } = await preparar(page);

  await expect(page.locator('.ria2-cabecera')).toContainText('IA: 7 productos detectados');
  await expect(page.locator('.ria2-pasos li.actual')).toContainText('Revisar y ajustar');
  await expect(page.locator('.ria2-info')).toContainText('N° 0001-00000123');
  await expect(page.locator('.ria2-info')).toContainText('Proveedor: Distribuidor');
  await expect(page.locator('.ria2-info')).toContainText('30/10/2026');

  await expect(page.locator('table.ria2-tabla tbody tr.ria2-fila')).toHaveCount(7);
  for (let n = 1; n <= 7; n++) await expect(fila(page, n).locator('> td')).toHaveCount(18);
  const altura = await fila(page, 1).evaluate(e => e.getBoundingClientRect().height);
  // Hasta ~3 renglones: la fila puede mostrar el aviso de costo ("Subir a…") y "se llama distinto".
  expect(altura).toBeLessThan(110);

  // Coincidencia aproximada inequívoca preseleccionada.
  await expect(page.getByLabel('Coincidencia fila 1')).toHaveValue('c:1');
  await expect(celda(page, 1, 'c-coinc').locator('.ria2-pill')).toHaveClass(/ria2-pill-auto/);
  await expect(celda(page, 1, 'c-cont')).toHaveText('15 kg');
  await expect(celda(page, 1, 'c-conv')).toContainText('2 × 15 kg = 30 kg');
  await expect(celda(page, 1, 'c-stock')).toContainText('30 → 60');
  await expect(page.getByLabel('Precio Bolsa 15 kg fila 1', { exact: true })).toHaveValue('20000');
  await expect(page.getByLabel('Precio 1 kilo fila 1', { exact: true })).toHaveValue('1500');

  // 22 kg frente a 15 kg: no se vincula solo; queda en "Para revisar" con el de 15 kg como opción.
  await expect(page.getByLabel('Coincidencia fila 2')).not.toHaveValue('c:1');
  await expect(page.getByLabel('Coincidencia fila 2').locator('option', { hasText: 'Agrocan Adulto 15kg' }).first()).toBeAttached();
  await expect(page.locator('.ria2-bloque-revisar')).toContainText('Para revisar (2)');

  // Conversiones.
  await expect(celda(page, 3, 'c-conv')).toContainText('1 × 200 L = 200 L');
  await expect(celda(page, 3, 'c-stock')).toContainText('10 → 210');
  await expect(celda(page, 4, 'c-conv')).toContainText('4 × 12 un = 48 un');
  await expect(celda(page, 5, 'c-conv')).toContainText('3 × 24 un = 72 un');
  await expect(celda(page, 6, 'c-conv')).toContainText('10 × 1 un = 10 un');
  await expect(celda(page, 6, 'c-stock')).toContainText('2 → 12');

  // Sin coincidencia.
  await expect(celda(page, 7, 'c-coinc')).toContainText('Crear nuevo producto');
  await expect(estado(page, 7)).toContainText('Nuevo');

  // Principal y secundaria; el resto en el detalle.
  await expect(page.getByLabel('Precio Tambor 200 L fila 3', { exact: true })).toHaveValue('180000');
  await expect(page.getByLabel('Precio 1 litro fila 3', { exact: true })).toHaveValue('1200');
  await expect(celda(page, 3, 'c-precio').nth(1).getByRole('button', { name: '+2' })).toBeVisible();
  await page.getByLabel('Editar fila 1').click();
  const panel = page.locator('.ria2-panel');
  await expect(panel).toContainText('Precios por presentación');
  await expect(panel.locator('.ria-pres').nth(1)).toContainText('33.600');

  // Nombres largos completos (sin recorte).
  for (let n = 1; n <= 7; n++) {
    const recortado = await celda(page, n, 'c-prod').locator('.ria2-prod').evaluate(e => e.scrollHeight > e.clientHeight + 1);
    expect(recortado).toBe(false);
  }
  await expect(pie(page)).toContainText('Costo total');
  await expect(pie(page)).toContainText('30 kg');
  expect(errores).toEqual([]);
});

test('aprobación independiente de precios, códigos, producto nuevo, borrador y confirmación', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores, contadores, cuerpos } = await preparar(page);

  // Cambiar el precio principal exige aprobación; la secundaria queda sin cambios.
  await expect(estado(page, 1)).toContainText('Validar');
  await page.getByLabel('Precio Bolsa 15 kg fila 1', { exact: true }).fill('20100');
  await expect(estado(page, 1)).toContainText('Revisar');
  // Un precio sin cambios se puede aprobar para mantenerlo, pero nunca queda aprobado solo.
  await expect(page.getByLabel('Aprobar precio 1 kilo fila 1')).not.toBeChecked();
  await page.getByLabel('Aprobar precio Bolsa 15 kg fila 1').check();
  await estado(page, 1).click();
  await expect(estado(page, 1)).toContainText('Ok');

  // Rechazo desde el detalle: recargo nuevo y luego mantener.
  await page.getByLabel('Editar fila 3').click();
  await page.getByLabel('Recargo nuevo Tambor 200 L fila 3').fill('30');
  await expect(estado(page, 3)).toContainText('Revisar');
  await page.locator('.ria2-panel .ria-pres').nth(3).getByRole('button', { name: 'Mantener actual' }).click();
  await expect(page.getByLabel('Precio Tambor 200 L fila 3', { exact: true })).toHaveValue('180000');
  await expect(estado(page, 3)).toContainText('Validar');

  // Códigos: existente en la misma presentación y ajeno protegido.
  await page.getByLabel('Código de barras fila 6').fill('7790002000025');
  await expect(celda(page, 6, 'c-cod').locator('.ria2-cod-mal')).toHaveCount(0);
  await page.getByLabel('Código de barras fila 4').fill('7790002000025');
  await expect(celda(page, 4, 'c-cod').locator('.ria2-cod-mal')).toHaveAttribute('title', /Ya pertenece a Escoba plástica/);
  await page.getByLabel('Editar fila 4').click();
  await expect(page.getByLabel('Guardar código fila 4')).toBeDisabled();
  await page.getByLabel('Código de barras fila 4').fill('7790001000026');
  await expect(page.locator('.ria2-panel')).toContainText('Código nuevo (EAN/UPC válido)');
  await page.getByLabel('Guardar código fila 4').check();
  await expect(celda(page, 4, 'c-cod').locator('.ria2-cod-ok')).toBeVisible();

  // Producto nuevo desde el selector de coincidencia.
  await page.getByLabel('Coincidencia fila 2').selectOption('__nuevo');
  const formulario = page.locator('#remito-nuevo-tabla');
  await expect(formulario).toContainText('5 × 22 kg = 110 kg');
  await formulario.getByLabel('Apruebo los precios indicados').check();
  await formulario.getByRole('button', { name: 'Aceptar producto nuevo' }).click();
  await expect(celda(page, 2, 'c-coinc')).toContainText('Nuevo:');
  await expect(celda(page, 2, 'c-stock')).toContainText('0 → 110');
  await estado(page, 2).click();
  await expect(estado(page, 2)).toContainText('Ok');

  // Excluir con el tacho, validar en masa desde Ajustes de precios.
  await page.getByLabel('No ingresar fila 7').click();
  await abrirBloques(page); // el renglón pasa al bloque "Excluidos", que arranca plegado
  await expect(estado(page, 7)).toContainText('Excluido');
  await page.getByLabel('Seleccionar todos').check();
  await expect(pie(page)).toContainText('Seleccionados: 6');
  await abrirAjustes(page);
  await page.getByRole('button', { name: 'Revisar seleccionados' }).click();
  for (let n = 1; n <= 6; n++) await expect(estado(page, n)).toContainText('Ok');

  // Borrador.
  await pie(page).getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado correctamente.')).toBeVisible();
  expect(contadores.guardados).toBe(1);
  expect(cuerpos[0].detalles[0].revision.preciosPresentaciones).toEqual([
    { presentacionId: 11, precio: expect.objectContaining({ modo: 'manual', valor: '20100', aprobado: true }) }
  ]);
  expect(cuerpos[0].detalles[3].revision).toMatchObject({ codigoBarras: '7790001000026', aprobarCodigoBarras: true });
  expect(cuerpos[0].detalles[1].revision.nuevo).toMatchObject({ tipoComercial: 'bolsa', contenidoEnvase: 22, presentacionCompraIndex: 1 });
  expect(cuerpos[0].detalles[6].excluido).toBe(true);

  // Recuperar el borrador.
  await page.getByRole('button', { name: 'Volver', exact: true }).click();
  await expect(page.getByRole('tab', { name: /Remitos anteriores/ })).toHaveAttribute('aria-selected', 'true');
  await page.locator('.remitos-ia-historial-item').first().getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByLabel('Precio Bolsa 15 kg fila 1', { exact: true })).toHaveValue('20100');
  await expect(page.getByLabel('Aprobar precio Bolsa 15 kg fila 1')).toBeChecked();
  await expect(celda(page, 2, 'c-coinc')).toContainText('Nuevo:');

  // Confirmación única con doble clic.
  const confirmar = pie(page).getByRole('button', { name: /Confirmar ingreso/ });
  await expect(confirmar).toBeEnabled();
  await confirmar.dblclick();
  await expect(page.getByText('Mercadería ingresada correctamente.')).toBeVisible();
  expect(contadores.confirmaciones).toBe(1);
  expect(errores).toEqual([]);
});

test('buscador, filtro y limpiar', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores } = await preparar(page);
  await page.getByLabel('Buscar producto en el remito').fill('arroz');
  await expect(page.locator('table.ria2-tabla tbody tr.ria2-fila')).toHaveCount(1);
  await expect(page.locator('table.ria2-tabla tbody tr.ria2-fila').first().locator('td.c-num')).toHaveText('4');
  await page.getByRole('button', { name: 'Limpiar' }).click();
  await expect(page.locator('table.ria2-tabla tbody tr.ria2-fila')).toHaveCount(7);
  await page.getByLabel('Filtrar filas').selectOption('sinProducto');
  await expect(page.locator('table.ria2-tabla tbody tr.ria2-fila')).toHaveCount(2);
  expect(errores).toEqual([]);
});

test('390 px: la tabla se desplaza horizontalmente sin romper la página', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errores } = await preparar(page);
  const medidas = await page.locator('.ria2-scroll').evaluate(e => ({ scroll: e.scrollWidth, visible: e.clientWidth }));
  expect(medidas.scroll).toBeGreaterThan(medidas.visible);
  const desborde = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(desborde).toBeLessThanOrEqual(1);
  expect(errores).toEqual([]);
});

test('revisión detallada y vinculación exacta siguen disponibles', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores } = await preparar(page);
  if (process.env.CAPTURA) {
    await page.locator('.ria2-info').evaluate(e => e.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: process.env.CAPTURA });
    await page.locator('.ria2-scroll').evaluate(e => { e.scrollLeft = e.scrollWidth; });
    await page.screenshot({ path: process.env.CAPTURA.replace('.png', '-derecha.png') });
    await page.locator('.ria2-scroll').evaluate(e => { e.scrollLeft = 0; });
  }
  await abrirAjustes(page);
  await page.getByRole('button', { name: 'Vincular coincidencias exactas' }).click();
  await expect(page.getByText('Se aplicaron únicamente las coincidencias exactas', { exact: false })).toBeVisible();
  await page.getByLabel('Editar fila 1').click();
  await page.locator('.ria2-panel').getByRole('button', { name: 'Revisar detalle' }).click();
  await expect(page.locator('#remito-producto-0')).toContainText('Precios de venta por presentación');
  await page.getByRole('button', { name: 'Tabla rápida' }).click();
  await expect(page.locator('table.ria2-tabla')).toBeVisible();
  expect(errores).toEqual([]);
});

test('sin coincidencia: asignación manual renombra el producto con el nombre del remito', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores, cuerpos } = await preparar(page);

  await page.getByLabel('Coincidencia fila 7').selectOption({ label: 'Cloro concentrado' });
  await expect(celda(page, 7, 'c-coinc').locator('.ria2-pill')).toHaveClass(/ria2-pill-ok/);
  await expect(celda(page, 7, 'c-prod')).toContainText('renombra producto');
  await expect(page.getByLabel('Presentación de compra fila 7')).toHaveValue('60');

  await page.getByLabel('Editar fila 7').click();
  await expect(page.getByLabel('Renombrar producto fila 7')).toBeChecked();
  await expect(page.getByLabel('Nombre nuevo fila 7')).toHaveValue('Lavandina Ayudín 1 L');
  await expect(page.locator('.ria2-panel')).toContainText('Cloro concentrado → Lavandina Ayudín 1 L');

  await page.getByLabel('Nombre nuevo fila 7').fill('escoba plástica');
  await expect(page.locator('.ria2-panel')).toContainText('Ya existe otro producto llamado');
  await expect(estado(page, 7)).toContainText('Revisar');
  await page.getByLabel('Nombre nuevo fila 7').fill('Lavandina Ayudín 1 L');
  await estado(page, 7).click();
  await expect(estado(page, 7)).toContainText('Ok');
  await expect(page.getByText('Se renombrarán 1 productos', { exact: false })).toBeVisible();

  // Las preselecciones automáticas no proponen renombrar.
  await page.getByLabel('Editar fila 1').click();
  await expect(page.getByLabel('Renombrar producto fila 1')).not.toBeChecked();

  await pie(page).getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado correctamente.')).toBeVisible();
  expect(cuerpos[0].detalles[6].revision).toMatchObject({ productoId: 6, presentacionId: 60, actualizarNombre: true, nombreProducto: 'Lavandina Ayudín 1 L' });
  expect(cuerpos[0].detalles[0].revision.actualizarNombre).not.toBe(true);
  expect(errores).toEqual([]);
});

test('código de barras asociado a otra presentación (kilo suelto)', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores, cuerpos } = await preparar(page);
  await page.getByLabel('Editar fila 1').click();
  await page.getByLabel('Código de barras detalle fila 1').fill('7790001000026');
  const destino = page.getByLabel('Presentación del código fila 1');
  await expect(destino).toHaveValue('11');
  await destino.selectOption('10');
  await expect(page.locator('.ria2-panel')).toContainText('Guardar en 1 kilo');
  await page.getByLabel('Guardar código fila 1').check();
  await pie(page).getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado correctamente.')).toBeVisible();
  expect(cuerpos[0].detalles[0].revision).toMatchObject({ codigoBarras: '7790001000026', aprobarCodigoBarras: true, presentacionCodigoId: 10 });
  expect(errores).toEqual([]);
});

test('precio anterior, costo por presentación y % de ganancia sobre el costo del remito', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { errores } = await preparar(page);
  const bolsa = page.getByLabel('Precio Bolsa 15 kg fila 1', { exact: true });
  const pctBolsa = page.getByLabel('Porcentaje sobre costo Bolsa 15 kg fila 1');
  const pctKilo = page.getByLabel('Porcentaje sobre costo 1 kilo fila 1');

  // Bolsa del remito a $24.000 → kilo $1.600 (24.000 ÷ 15). Se ve también lo que valía antes.
  const infoBolsa = celda(page, 1, 'c-precio').first().locator('.ria2-precio-ant');
  const infoKilo = celda(page, 1, 'c-precio').nth(1).locator('.ria2-precio-ant');
  await expect(infoBolsa).toContainText('costo $ 24.000');
  await expect(infoBolsa).toContainText('antes $ 20.000');
  await expect(infoKilo).toContainText('costo $ 1.600');
  await expect(infoKilo).toContainText('antes $ 1.500');
  await expect(pctBolsa).toHaveValue('');

  // 40 % sobre el costo de la bolsa del remito: 24.000 × 1,40 = 33.600.
  await pctBolsa.fill('40');
  await expect(bolsa).toHaveValue('33600');
  await expect(estado(page, 1)).toContainText('Revisar');
  await expect(page.getByLabel('Aprobar precio Bolsa 15 kg fila 1')).toBeEnabled();

  // Kilo por separado: 1.600 × 1,50 = 2.400.
  await pctKilo.fill('50');
  await expect(page.getByLabel('Precio 1 kilo fila 1', { exact: true })).toHaveValue('2400');

  // Decimal con coma: 24.000 × 1,25 = 30.000.
  await pctBolsa.fill('25,0');
  await expect(bolsa).toHaveValue('30000');

  // Precio escrito a mano: muestra el % de ganancia sobre el costo.
  await bolsa.fill('36000');
  await pctBolsa.blur();
  await expect(pctBolsa).toHaveValue('50');

  // Vaciar el % vuelve al precio anterior sin cambios.
  await pctBolsa.fill('');
  await expect(bolsa).toHaveValue('20000');
  await expect(page.getByLabel('Aprobar precio Bolsa 15 kg fila 1')).not.toBeChecked();

  // Pack x12 a $12.000 en el remito → $1.000 la unidad; +30 % = $1.300.
  const infoUnidad = celda(page, 4, 'c-precio').nth(1).locator('.ria2-precio-ant');
  await expect(infoUnidad).toContainText('costo $ 1.000');
  const nombreUnidad = await celda(page, 4, 'c-precio').nth(1).locator('input[type="number"]').getAttribute('aria-label');
  await page.getByLabel(nombreUnidad.replace('Precio ', 'Porcentaje sobre costo ')).fill('30');
  await expect(page.getByLabel(nombreUnidad, { exact: true })).toHaveValue('1300');
  expect(errores).toEqual([]);
});

test('producto nuevo se completa en un modal sin bajar la página', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const { errores } = await preparar(page);
  const antes = await page.evaluate(() => window.scrollY);
  await page.getByLabel('Coincidencia fila 7').selectOption('__nuevo');

  const modal = page.getByRole('dialog', { name: 'Producto nuevo fila 7' });
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Producto nuevo (fila 7)');
  expect(await page.evaluate(() => window.scrollY)).toBe(antes);
  const caja = await modal.locator('.ria-modal-caja').boundingBox();
  expect(caja.y).toBeGreaterThanOrEqual(0);
  expect(caja.y + Math.min(caja.height, 200)).toBeLessThanOrEqual(900);

  // Cerrar con la X y volver a abrir; Escape también cierra.
  await page.getByLabel('Cerrar producto nuevo').click();
  await expect(modal).toBeHidden();
  await page.getByLabel('Coincidencia fila 7').selectOption('__nuevo');
  await expect(modal).toBeVisible();
  await modal.locator('input').first().press('Escape');
  await expect(modal).toBeHidden();
  expect(errores).toEqual([]);
});

// Vista simple: el número de renglón está dentro de la columna Producto.
const filaSimple = (page, n) => page.locator('table.ria2-tabla-simple tbody tr.ria2-fila')
  .filter({ has: page.locator('span.s-num', { hasText: new RegExp(`^${n}$`) }) });

test('vista simple: 6 columnas claras, "Está bien", "Revisé todo" y "Cargar mercadería"', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const { errores } = await preparar(page, { simple: true });

  // Se puede ver todo sin correr la tabla a los costados en una pantalla común.
  await expect(page.getByRole('button', { name: 'Vista simple' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('table.ria2-tabla-simple thead th')).toHaveText(['Producto', 'En tu inventario es…', 'Cantidad', 'Costo', 'Precio de venta', '¿Está bien?']);
  for (let n = 1; n <= 7; n++) await expect(filaSimple(page, n).locator('> td')).toHaveCount(6);
  const scroll = await page.locator('.ria2-scroll').evaluate(e => e.scrollWidth - e.clientWidth);
  expect(scroll).toBeLessThan(5);

  // En cada producto que ya tenés se elige en qué viene (unidad, pack, bolsa) sin salir de la fila.
  await expect(filaSimple(page, 1).getByLabel('Presentación de compra fila 1')).toBeVisible();
  // "Mismo % para todos": un número y un botón por bloque.
  await expect(page.getByLabel('Porcentaje de ganancia para todos (tenes)')).toBeVisible();

  // Lo técnico no aparece (está en "Vista completa" o en el lápiz).
  await expect(page.getByRole('columnheader', { name: /Conversión|Margen|Código de barras/ })).toHaveCount(0);
  await expect(page.locator('.ria2-ajustes')).toHaveCount(0);

  // Fila 1 (coincidencia preseleccionada): "Está bien" la valida.
  await filaSimple(page, 1).getByRole('button', { name: 'Está bien' }).click();
  await expect(filaSimple(page, 1).getByRole('button', { name: '✓ Listo' })).toBeVisible();

  // Un solo botón valida el resto de lo que no tiene problemas; el botón final dice "Cargar mercadería".
  await page.getByRole('button', { name: /Revisé todo: está bien/ }).click();
  await expect(page.locator('.ria2-confirmar')).toContainText('Cargar mercadería');

  // La vista completa sigue a un clic y se recuerda.
  await page.getByRole('button', { name: /Vista completa/ }).click();
  await expect(fila(page, 1).locator('> td')).toHaveCount(18);
  expect(await page.evaluate(() => localStorage.getItem('remitoIA.modoSimple'))).toBe('0');
  expect(errores).toEqual([]);
});
