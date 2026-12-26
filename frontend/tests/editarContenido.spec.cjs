// Editar producto: cambiar cuánto trae una presentación sin cambiarle el nombre (API simulada; no usa backend).
// Caso real: el remito dice "Bolsa 20 kg" pero la bolsa trae 22 kg.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.ALTA_UI_URL || 'http://127.0.0.1:5187';
const CAPTURAS = process.env.CAPTURAS_DIR;

const agroCan = () => ({
  id: 8, nombre: 'Agro Can Perro Adulto 20 KG', tipoComercial: 'bolsa', unidadBase: 'kg', unidadVenta: 'kg', stock: '205.000', costo: '700.0000',
  precioVenta: '1000.00', controlEnvases: true, permiteDecimal: true, activo: true,
  presentaciones: [
    { id: 80, nombre: '1 kilo', factor: '1.000', precioVenta: '1000.00', esBase: true, permiteDecimal: true, activo: true, codigos: [] },
    { id: 81, nombre: 'Bolsa 20 kg', factor: '20.000', precioVenta: '18000.00', requiereCerrado: true, activo: true, codigos: [] }
  ],
  inventario: { cerrados: 10, abiertos: [], capacidades: [{ capacidad: '20.000', cerrados: 10, abiertos: 1 }], contenidoAbierto: '5.000', total: '205.000' }
});
const gaseosa = () => ({
  id: 9, nombre: 'Gaseosa Cola 500 ml', tipoComercial: 'unidad', unidadBase: 'unidad', unidadVenta: 'unidad', stock: '60.000', costo: '500.0000',
  precioVenta: '900.00', controlEnvases: false, permiteDecimal: false, activo: true,
  presentaciones: [
    { id: 90, nombre: 'Unidad', factor: '1.000', precioVenta: '900.00', esBase: true, activo: true, codigos: [] },
    { id: 91, nombre: 'Pack x6', factor: '6.000', precioVenta: '5000.00', activo: true, codigos: [] }
  ]
});

async function abrir(page, producto) {
  const errores = [], enviados = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Prueba', rubro: 'forrajeria' } };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/proveedores') data.proveedores = [];
    else if (path === `/api/productos/${producto.id}` && req.method() === 'PUT') { enviados.push(req.postDataJSON()); data = { ok: true, mensaje: 'Producto actualizado.', producto }; }
    else if (path.startsWith('/api/productos')) Object.assign(data, { producto, productos: [producto], total: 1, pagina: 1, paginas: 1, filtros: { categorias: [], marcas: [] } });
    await route.fulfill({ json: data });
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  return { errores, enviados };
}

test('bolsa que dice 20 kg y trae 22: corrige las 10 cerradas, recalcula el costo y no cambia el nombre', async ({ page }) => {
  const { errores, enviados } = await abrir(page, agroCan());
  const kilos = page.getByLabel('Kilos que trae cada bolsa');
  await expect(kilos).toHaveValue('20.000');
  await kilos.fill('22');
  const pregunta = page.getByRole('group', { name: 'bolsas cerradas que ya tenés' });
  await expect(pregunta).toContainText('Tenés 10 bolsas cerradas de 20 kg (200 kg).');
  await expect(pregunta).toContainText('Ahora cada bolsa trae 22 kg. ¿Qué está bien?');
  // Sin contestar no guarda.
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByRole('alert')).toContainText('Contestá qué pasa con las 10 bolsas cerradas que ya tenés ahora que traen 22 kg.');
  expect(enviados).toHaveLength(0);

  await pregunta.getByRole('button', { name: 'Las bolsas están bien → son 10 de 22 kg' }).click();
  await expect(pregunta).toContainText(/Stock: 205 → 225 kg/);
  await expect(pregunta).toContainText(/637,78/);
  await expect(page.locator('.producto-resumen').last()).toContainText('Stock total: 225 kg');
  if (CAPTURAS) await pregunta.screenshot({ path: `${CAPTURAS}/editar-bolsa-22.png` });
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(() => enviados.length).toBe(1);
  const b = enviados[0];
  expect(b.nombre).toBe('Agro Can Perro Adulto 20 KG');
  expect(b.costo).toBe('637.7778');
  const bolsa = b.presentaciones.find(p => p.id === 81), kilo = b.presentaciones.find(p => p.id === 80);
  expect(bolsa).toMatchObject({ nombre: 'Bolsa 20 kg', factor: '22', corregirEnvases: true });
  expect(kilo.factor).toBe('1.000'); expect(kilo).not.toHaveProperty('corregirEnvases');
  expect(errores).toEqual([]);
});

test('"los kilos están bien": 1.500 kg en 75 bolsas de 20 → 68 de 22, número editable, sin abierta inventada', async ({ page }) => {
  const p = agroCan();
  Object.assign(p, { stock: '1507.000', inventario: { cerrados: 75, abiertos: [], capacidades: [{ capacidad: '20.000', cerrados: 75, abiertos: 1 }], contenidoAbierto: '7.000', total: '1507.000' } });
  const { errores, enviados } = await abrir(page, p);
  await page.getByLabel('Kilos que trae cada bolsa').fill('22');
  const pregunta = page.getByRole('group', { name: 'bolsas cerradas que ya tenés' });
  await expect(pregunta).toContainText('Tenés 75 bolsas cerradas de 20 kg (1500 kg).');
  await pregunta.getByRole('button', { name: 'Los kilos están bien → son 68 de 22 kg' }).click();
  const cantidad = pregunta.getByLabel('Bolsas cerradas que tenés');
  await expect(cantidad).toHaveValue('68');
  await expect(pregunta).toContainText('1500 ÷ 22 = 68');
  await expect(pregunta).toContainText('Quedan 68 bolsas cerradas de 22 kg = 1496 kg');
  await expect(pregunta).toContainText('Stock: 1507 → 1503 kg (−4 kg de ajuste)');
  await expect(pregunta).toContainText('no se agrega ninguna abierta');
  if (CAPTURAS) await pregunta.screenshot({ path: `${CAPTURAS}/editar-bolsa-kilos.png` });
  // Contó 70 en el local.
  await cantidad.fill('70');
  await expect(pregunta).toContainText('Stock: 1507 → 1547 kg (+40 kg de ajuste)');
  await cantidad.fill('');
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByRole('alert')).toContainText('Escribí cuántas bolsas cerradas tenés');
  await cantidad.fill('70');
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(() => enviados.length).toBe(1);
  expect(Number(enviados[0].costo)).toBe(700);
  expect(enviados[0].nombre).toBe('Agro Can Perro Adulto 20 KG');
  expect(enviados[0].presentaciones.find(x => x.id === 81)).toMatchObject({ nombre: 'Bolsa 20 kg', factor: '22', corregirEnvases: 'kilos', cerradosReales: 70 });
  expect(errores).toEqual([]);
});

test('"No, solo las próximas": deja el costo como estaba y lo manda así al servidor', async ({ page }) => {
  const { errores, enviados } = await abrir(page, agroCan());
  await page.getByLabel('Kilos que trae cada bolsa').fill('22');
  const pregunta = page.getByRole('group', { name: 'bolsas cerradas que ya tenés' });
  await pregunta.getByRole('button', { name: 'Las bolsas están bien → son 10 de 22 kg' }).click();
  await pregunta.getByRole('button', { name: 'No, solo las próximas' }).click();
  await expect(pregunta).toContainText('se pueden vender sueltas, pero no como «Bolsa 20 kg» completa');
  // Volver al número original saca la pregunta.
  await page.getByLabel('Kilos que trae cada bolsa').fill('20');
  await expect(pregunta).toHaveCount(0);
  await page.getByLabel('Kilos que trae cada bolsa').fill('22');
  await page.getByRole('group', { name: 'bolsas cerradas que ya tenés' }).getByRole('button', { name: 'No, solo las próximas' }).click();
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(() => enviados.length).toBe(1);
  expect(Number(enviados[0].costo)).toBe(700);
  expect(enviados[0].presentaciones.find(p => p.id === 81)).toMatchObject({ factor: '22', corregirEnvases: false });
  expect(errores).toEqual([]);
});

test('pack x6 → x12 sin preguntas; la unidad base no se puede cambiar', async ({ page }) => {
  const { errores, enviados } = await abrir(page, gaseosa());
  const campos = page.getByLabel(/Cantidad de unidad que descuenta|Unidades que trae/);
  await expect(campos).toHaveCount(2);
  await expect(campos.first()).toBeDisabled();
  await page.getByLabel('Unidades que trae').fill('12');
  await expect(page.getByText('Antes traía 6 unidades.')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(() => enviados.length).toBe(1);
  expect(enviados[0].presentaciones.find(p => p.id === 91)).toMatchObject({ nombre: 'Pack x6', factor: '12' });
  expect(enviados[0].presentaciones.find(p => p.id === 91)).not.toHaveProperty('corregirEnvases');
  expect(errores).toEqual([]);
});
