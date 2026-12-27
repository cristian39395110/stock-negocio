// Carga de muchos productos sin tocar uno por uno (16/11/2026), con API simulada: no usa backend ni base.
// 1) Carga rápida con IA: "Crear los N como nuevos", deshacer y confirmar.
// 2) Importar lista Excel: está en el menú, filtros Suben/Bajan/Nuevos, % de cambio y casilla "Aplicar".
const { test, expect } = require('@playwright/test');
const baseURL = process.env.REMITOS_UI_URL || 'http://127.0.0.1:5187';

const pr = (id, nombre, factor, precioVenta, extra = {}) => ({
  id, nombre, factor: String(factor), precioVenta: String(precioVenta), porcentajeRecargo: null,
  redondeoPrecio: 100, activo: true, codigos: [], snapshot: `snap-${id}`, permiteDecimal: false, requiereCerrado: false, ...extra
});
const productos = [
  { id: 3, nombre: 'Arroz largo fino', unidadBase: 'unidad', stock: '6.000', costo: '900.0000', precioVenta: '1300.00', controlEnvases: false, permiteDecimal: false,
    presentaciones: [pr(30, '1 unidad', 1, 1300, { esBase: true })] }
];
// Nombres que no se parecen a nada del catálogo.
const raros = ['Zapallito', 'Quinoa', 'Wasabi', 'Jengibre', 'Kiwi', 'Mburucuya', 'Yuzu', 'Pitahaya', 'Okra', 'Tahini', 'Kombucha', 'Miso'];
const renglon = (id, descripcion, cantidad, costo) => ({
  id, filaNumero: id, descripcionOriginal: descripcion, estadoRevision: 'pendiente_revision', excluido: false,
  datosExtraidos: { descripcion, cantidad, costoUnitario: costo, subtotal: cantidad * costo, codigoBarras: null, codigoProveedor: null, contenido: null, unidad: null, envase: null, precioPor: null, unidadesPorEnvase: null },
  revision: { cantidad: String(cantidad), costoCompra: String(costo), precio: { modo: 'mantener' } },
  candidatos: []
});
const remito = () => ({
  id: 1, estado: 'analizado', proveedorId: 1, tipoComprobante: 'Factura A', numeroComprobante: '0001-00000999',
  fechaComprobante: '2026-11-16', versionRevision: 1, datosDocumento: { advertencias: ['Documento es un catálogo.', 'Faltaron 2 renglones del Excel que la IA no pudo leer (por ejemplo: KIWI 1 kg; OKRA 500 g). Revisalos o cargalos a mano.'], modoCarga: 'ingreso' }, modoCarga: 'ingreso', productos,
  detalles: raros.map((n, i) => renglon(i + 1, `${n} importado ${i + 1}`, 2, 1000 + i * 10))
});

async function base(page, extra = async () => false) {
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { localStorage.setItem('saas_token', 'prueba'); localStorage.removeItem('ingreso.vista'); });
  const llamadas = { put: [], confirmar: 0, importar: [] };
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const data = { ok: true };
    if (await extra(path, req, data, llamadas)) { /* respondió la prueba */ }
    else if (path === '/api/auth/me') data.usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1 };
    else if (path === '/api/proveedores') data.proveedores = [{ id: 1, nombre: 'Distribuidor' }];
    else if (path === '/api/productos') Object.assign(data, { productos, total: productos.length, pagina: 1, paginas: 1, filtros: {} });
    else if (path === '/api/remitos-ia' && req.method() === 'GET') data.remitos = [];
    return route.fulfill({ json: data });
  });
  return { errores, llamadas };
}

test('carga rápida: 12 productos que no tiene se crean de una, se puede deshacer y confirmar', async ({ page }) => {
  const { errores, llamadas } = await base(page, async (path, req, data, ll) => {
    if (path === '/api/remitos-ia/analizar') { data.remito = remito(); return true; }
    if (path === '/api/remitos-ia/1' && req.method() === 'PUT') {
      const body = req.postDataJSON(); ll.put.push(body);
      data.remito = { ...remito(), versionRevision: 2 }; return true;
    }
    if (path === '/api/remitos-ia/1/confirmar') { ll.confirmar++; data.resultado = { id: 1, estado: 'confirmado' }; return true; }
    return false;
  });
  await page.goto(`${baseURL}/ingreso-mercaderia`);
  await page.locator('input[type=file]:not([capture])').setInputFiles({ name: 'lista.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('x') });
  await page.getByRole('button', { name: 'Leer factura' }).click();

  // En vez de 12 renglones con "Es nuevo", un solo botón; la lista queda escondida.
  const crear = page.getByRole('button', { name: 'Crear los 12 como nuevos' });
  await expect(crear).toBeVisible();
  await expect(page.getByText('12 productos no los tenés cargados')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Es nuevo' })).toHaveCount(0);
  await expect(page.getByText('Faltan confirmar 12 cosas')).toBeVisible();
  // Si la IA no leyó todos los renglones del Excel, se avisa arriba (los demás avisos no se muestran acá).
  await expect(page.getByRole('alert').filter({ hasText: 'Faltaron 2 renglones del Excel' })).toBeVisible();
  await expect(page.getByText('Documento es un catálogo.')).toHaveCount(0);

  // Ver la lista y elegir de a uno sigue disponible.
  await page.getByRole('button', { name: 'Ver la lista y elegir de a uno' }).click();
  await expect(page.getByRole('button', { name: 'Es nuevo' })).toHaveCount(12);
  await page.getByRole('button', { name: 'Ocultar la lista' }).click();

  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/1-carga-rapida-antes.png`, fullPage: true });
  await crear.click();
  await expect(page.getByText('Se van a crear 12 productos nuevos')).toBeVisible();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/2-carga-rapida-despues.png`, fullPage: true });
  
  await expect(page.getByText('Listo, no falta confirmar nada')).toBeVisible();
  await expect(page.locator('.cr-pie')).toContainText('12 nuevos');

  // Deshacer vuelve todo a como estaba.
  await page.getByRole('button', { name: 'Deshacer los 12' }).click();
  await expect(crear).toBeVisible();
  await expect(page.getByText('Faltan confirmar 12 cosas')).toBeVisible();

  await crear.click();
  await page.getByRole('button', { name: 'Confirmar todo' }).click();
  await expect.poll(() => llamadas.confirmar).toBe(1);
  expect(llamadas.put).toHaveLength(1);
  const detalles = llamadas.put[0].detalles;
  expect(detalles).toHaveLength(12);
  expect(detalles.every(d => d.revision.nuevo)).toBe(true);
  expect(errores).toEqual([]);
});

const filaImportacion = (n, nombre, accion, costoAnterior, costoNuevo, pvAnterior, pvNuevo) => ({
  numeroFila: n, codigo: `779000${n}`, nombre, accion, costoAnterior, costoNuevo, precioVentaAnterior: pvAnterior, precioVentaNuevo: pvNuevo,
  esDuplicado: false, mensajeError: null, sugerenciaCoincidencia: null
});

test('importar lista Excel: en el menú, % de cambio, filtros y casilla para no aplicar un renglón', async ({ page }) => {
  const { errores, llamadas } = await base(page, async (path, req, data, ll) => {
    if (path === '/api/importaciones/historial') { data.importaciones = []; data.historial = []; return true; }
    if (path === '/api/importaciones/plantillas') { data.plantillas = []; return true; }
    if (path === '/api/importaciones/subir') {
      Object.assign(data, { archivo: { nombreOriginal: 'lista.xlsx', rutaTemporal: 'tmp-lista', extension: '.xlsx', esPDF: false, hojas: ['Hoja1'] }, columnas: ['Descripcion', 'Costo'], muestra: [{ Descripcion: 'Yerba', Costo: '9000' }] });
      return true;
    }
    if (path === '/api/importaciones/vista-previa') {
      data.tokenVistaPrevia = 'token';
      data.simulacion = {
        resumen: { totalFilas: 4 },
        filas: [
          filaImportacion(1, 'YERBA PLAYADITO 1 kg', 'actualizar', 3400, 3700, 4590, 5000),
          filaImportacion(2, 'YERBA PLAYADITO 2 kg', 'actualizar', 7630, 9000, 10300, 12150),
          filaImportacion(3, 'PANAL HUGGIES XXG', 'actualizar', 9000, 8800, 12150, 11880),
          filaImportacion(4, 'ARROZ NUEVO 1 kg', 'crear', null, 1200, null, 1620)
        ]
      };
      return true;
    }
    if (path === '/api/importaciones/confirmar') { ll.importar.push(req.postDataJSON()); data.mensaje = 'Importación aplicada.'; return true; }
    return false;
  });
  await page.goto(`${baseURL}/productos`);
  await page.getByRole('link', { name: 'Importar lista Excel' }).click();
  await expect(page.getByRole('heading', { name: 'Importar lista de Excel' })).toBeVisible();

  await page.locator('input[type=file]').setInputFiles({ name: 'lista.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('x') });
  await page.getByRole('button', { name: /Generar Vista Previa/ }).click();

  // Abre en "Suben", con el mayor aumento primero.
  await expect(page.getByRole('tab', { name: 'Suben (2)' })).toHaveAttribute('aria-selected', 'true');
  const filas = page.locator('.vista-previa-container tbody tr');
  await expect(filas).toHaveCount(2);
  await expect(filas.nth(0)).toContainText('YERBA PLAYADITO 2 kg');
  await expect(filas.nth(0)).toContainText('▲ +18,0 %');
  await expect(filas.nth(1)).toContainText('▲ +8,8 %');

  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/3-importar-vista-previa.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Bajan (1)' }).click();
  await expect(filas.nth(0)).toContainText('▼ -2,2 %');
  await page.getByRole('tab', { name: 'Nuevos (1)' }).click();
  await expect(filas.nth(0)).toContainText('ARROZ NUEVO 1 kg');

  // Destildar uno: no se aplica, el resto sí.
  await page.getByRole('tab', { name: 'Suben (2)' }).click();
  await page.getByRole('checkbox', { name: 'Aplicar YERBA PLAYADITO 1 kg' }).uncheck();
  await expect(page.locator('.vista-previa-container')).toContainText('1 sin tildar (no se tocan)');
  await expect(page.locator('.vista-previa-container')).toContainText('Se cambian 2 precios · se crea 1 producto');
  await page.getByRole('button', { name: /^Aplicar a \d+ productos?$/ }).click();
  await expect.poll(() => llamadas.importar.length).toBe(1);
  const enviadas = llamadas.importar[0].filas;
  expect(enviadas.find(f => f.numeroFila === 1).omitida).toBe(true);
  expect(enviadas.filter(f => f.omitida)).toHaveLength(1);
  expect(errores).toEqual([]);
});

// Catálogo de supermercado (16/11/2026): "YERBA PLAYADITO 500 gr" con UxB 10 y precio por unidad. El
// producto ya existía solo con "1 unidad" y la carga lo mandaba a "no los tenés".
test('carga rápida: pregunta por unidad o por bulto una sola vez y reconoce el producto que ya tiene', async ({ page }) => {
  const yerba = { id: 20, nombre: 'YERBA PLAYADITO 500 gr', unidadBase: 'unidad', stock: '3.000', costo: '2499.9000', precioVenta: '3300.00', controlEnvases: false, permiteDecimal: false,
    presentaciones: [pr(200, '1 unidad', 1, 3300, { esBase: true })] };
  const fila = (id, descripcion) => ({
    id, filaNumero: id, descripcionOriginal: descripcion, estadoRevision: 'pendiente_revision', excluido: false, candidatos: [],
    datosExtraidos: { descripcion, contenido: '500 gr', unidad: 'gr', envase: 'paquete', precioPor: 'unidad', unidadesPorEnvase: 10, cantidad: 3, costoUnitario: 2499.9, subtotal: null, codigoBarras: null, codigoProveedor: null },
    revision: { cantidad: '3', costoCompra: '2499.9', precio: { modo: 'mantener' } }
  });
  const catalogo = () => ({ ...remito(), productos: [yerba], detalles: [fila(1, 'YERBA PLAYADITO 500 gr'), fila(2, 'YERBA SARANDI 500 gr')] });
  const { errores, llamadas } = await base(page, async (path, req, data, ll) => {
    if (path === '/api/productos') { Object.assign(data, { productos: [yerba], total: 1, pagina: 1, paginas: 1, filtros: {} }); return true; }
    if (path === '/api/remitos-ia/analizar') { data.remito = catalogo(); return true; }
    if (path === '/api/remitos-ia/1' && req.method() === 'PUT') { ll.put.push(req.postDataJSON()); data.remito = { ...catalogo(), versionRevision: 2 }; return true; }
    if (path === '/api/remitos-ia/1/confirmar') { ll.confirmar++; data.resultado = { id: 1, estado: 'confirmado' }; return true; }
    return false;
  });
  await page.goto(`${baseURL}/ingreso-mercaderia`);
  await page.locator('input[type=file]:not([capture])').setInputFiles({ name: 'lista.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('x') });
  await page.getByRole('button', { name: 'Leer factura' }).click();

  await expect(page.getByRole('heading', { name: '¿Cómo compraste esta mercadería?' })).toBeVisible();
  await expect(page.getByText('Contestá si compraste por unidad o por bulto')).toBeVisible();
  // La yerba que ya tiene NO va a "no los tenés": solo la que no existe.
  await expect(page.getByText('Productos en la factura')).toBeVisible();
  await expect(page.getByRole('button', { name: /Crear los \d+ como nuevos/ })).toHaveCount(0);

  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/4-pregunta-compra.png`, fullPage: true });
  await page.getByRole('button', { name: /Por bulto/ }).click();
  await expect(page.getByText('Compraste por bulto (de a 10)')).toBeVisible();
  const filaYerba = page.locator('.cr-fila').filter({ hasText: 'YERBA PLAYADITO 500 gr' });
  await page.getByRole('tab', { name: /Todos/ }).click().catch(() => {});
  await expect(page.locator('.cr-revision')).toContainText('30 unidades');
  await expect(page.locator('.cr-revision')).toContainText('3 bultos de 10');

  await page.getByRole('button', { name: 'Cambiar a por unidad' }).click();
  await expect(page.getByText('Compraste por unidad', { exact: true })).toBeVisible();
  await expect(page.locator('.cr-revision')).not.toContainText('3 bultos de 10');

  // La que no tiene se crea, y se confirma todo: la yerba entra en "1 unidad" (3) y la nueva por unidad.
  await page.getByRole('button', { name: 'Es nuevo' }).click();
  await page.locator('.cr-elegir').getByRole('button').first().click();
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/5-compra-por-unidad.png`, fullPage: true });
  await page.getByRole('button', { name: 'Confirmar todo' }).click();
  await expect.poll(() => llamadas.confirmar).toBe(1);
  const [d1, d2] = llamadas.put[0].detalles;
  expect(d1.revision.presentacionId).toBe(200);
  expect(d1.revision.cantidad).toBe('3');
  expect(d2.revision.nuevo.presentaciones.map(p => p.nombre)).toEqual(['1 unidad', 'Pack x10']);
  expect(d2.revision.nuevo.presentaciones[d2.revision.nuevo.presentacionCompraIndex].nombre).toBe('1 unidad');
  expect(errores).toEqual([]);
  void filaYerba;
});
