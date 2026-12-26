// Alta rápida de productos en el navegador con API simulada: no usa backend ni base de datos.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.ALTA_UI_URL || 'http://127.0.0.1:5187';

const existentes = [
  { id: 1, nombre: 'Escoba', codigo: '7790000000017', tipoComercial: 'unidad', costo: '2000', unidadBase: 'unidad', stock: '5', presentaciones: [{ id: 10, nombre: '1 unidad', factor: '1', precioVenta: '3000', esBase: true, codigos: [] }] }
];

async function preparar(page, { falla = false } = {}) {
  const creados = [];
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/proveedores') data.proveedores = [{ id: 7, nombre: 'Distribuidora Sur' }];
    else if (path === '/api/productos' && req.method() === 'POST') {
      if (falla) { await route.fulfill({ status: 400, json: { ok: false, mensaje: 'El código ya pertenece a otro producto.' } }); return; }
      creados.push(req.postDataJSON());
      data = { ok: true, mensaje: 'Producto y presentaciones creados.' };
    } else if (path === '/api/productos') Object.assign(data, { productos: existentes, total: 1, pagina: 1, paginas: 1, filtros: { categorias: [], marcas: [] } });
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: '⚡ Alta rápida' }).click();
  await expect(page.getByRole('form', { name: 'Alta rápida de producto' })).toBeVisible();
  return { creados, errores };
}

const alta = page => page.getByRole('form', { name: 'Alta rápida de producto' });

test('líquido de 200 L: detecta, propone 1 a 20 L con precios y guarda con stock exacto', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { creados, errores } = await preparar(page);
  const f = alta(page);

  await f.getByLabel('Nombre del producto').fill('Detergente concentrado tambor 200 L');
  await expect(f.getByRole('button', { name: /Líquido suelto/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(f.getByLabel('Contenido por envase')).toHaveValue('200');
  await f.getByLabel('Costo del envase').fill('100000');
  await f.getByLabel('Envases que tenés').fill('3');
  await f.getByLabel('Contenido abierto').fill('35');

  await expect(f.getByLabel('Precio 1 litro')).toHaveValue('800.00');
  await expect(f.getByLabel('Precio 5 litros')).toHaveValue('4000.00');
  await expect(f.getByLabel('Precio Tambor 200 L')).toHaveValue('140000.00');
  await expect(f.getByLabel('Vender 10 litros')).not.toBeChecked();
  await expect(f.getByLabel('Vender Tambor 200 L')).toBeDisabled();
  await f.getByLabel('Vender 10 litros').check();
  await f.getByLabel('Otra medida').fill('15');
  await f.getByRole('button', { name: '+ Agregar medida' }).click();
  await expect(f.getByLabel('Precio 15 litros')).toHaveValue('12000.00');
  await expect(f.locator('.ap-resumen')).toContainText('Stock inicial: 635 L');
  await expect(f.locator('.ap-resumen')).toContainText('(3 × Tambor 200 L + 35 L abiertos)');

  // No se puede guardar sin la revisión final.
  const guardar = f.getByRole('button', { name: 'Guardar producto' });
  await expect(guardar).toBeDisabled();
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await guardar.click();
  await expect(page.getByText('Producto y presentaciones creados.')).toBeVisible();
  await expect(alta(page)).toHaveCount(0);

  const b = creados[0];
  expect(b).toMatchObject({ nombre: 'Detergente concentrado tambor 200 L', tipoComercial: 'liquido', unidadBase: 'litro', contenidoEnvase: 200, controlEnvases: true, permiteDecimal: true, cantidadComprada: '3', envasesAbiertos: ['35'], costoCompra: '100000', precioVenta: '800.00' });
  expect(b.presentaciones.filter(p => p.activo).map(p => p.factor)).toEqual([0.5, 1, 2, 3, 4, 5, 10, 15, 200]);
  expect(b.presentaciones.find(p => p.factor === 200)).toMatchObject({ requiereCerrado: true, permiteDecimal: false });
  expect(errores).toEqual([]);
});

test('pack de azúcar x12: unidad y pack; precio manual; cualquier cambio pide revisar de nuevo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { creados, errores } = await preparar(page);
  const f = alta(page);
  await f.getByLabel('Nombre del producto').fill('Azúcar 1kg pack x12');
  await expect(f.getByRole('button', { name: /Pack o caja/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(f.getByLabel('Contenido por envase')).toHaveValue('12');
  await f.getByLabel('Costo del envase').fill('12000');
  await f.getByLabel('Envases que tenés').fill('4');
  await expect(f.getByLabel('Precio 1 unidad')).toHaveValue('1400.00');
  await expect(f.getByLabel('Precio Pack x12')).toHaveValue('15000.00');
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await f.getByLabel('Precio Pack x12').fill('14500');
  await expect(f.getByLabel('Revisé los datos antes de guardar')).not.toBeChecked();
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await f.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByText('Producto y presentaciones creados.')).toBeVisible();
  expect(creados[0]).toMatchObject({ tipoComercial: 'pack', unidadBase: 'unidad', contenidoEnvase: 12, controlEnvases: false, cantidadComprada: '4' });
  expect(creados[0].presentaciones.find(p => p.factor === 12)).toMatchObject({ precioVenta: '14500', porcentajeRecargo: null });
  expect(errores).toEqual([]);
});

test('bolsa: cambia el tipo a mano y valida; duplicados y precio cero bloquean', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { creados, errores } = await preparar(page);
  const f = alta(page);
  await f.getByLabel('Nombre del producto').fill('Escoba');
  await expect(f.getByRole('button', { name: /Por unidad/ })).toHaveAttribute('aria-pressed', 'true');
  await f.getByLabel('Costo del envase').fill('2500');
  await expect(f.locator('.ap-errores')).toContainText('Ya existe un producto llamado "Escoba"');
  await expect(f.getByLabel('Revisé los datos antes de guardar')).toBeDisabled();
  await f.getByLabel('Es otro producto, crearlo igual').check();
  await expect(f.getByLabel('Revisé los datos antes de guardar')).toBeEnabled();

  // Código de barras de otro producto: bloquea siempre.
  await f.getByLabel('Código de barras').fill('7790000000017');
  await expect(f.locator('.ap-errores')).toContainText('ya pertenece a "Escoba"');
  await f.getByLabel('Código de barras').fill('');

  // Precio cero.
  await f.getByLabel('Precio 1 unidad').fill('0');
  await expect(f.locator('.ap-errores')).toContainText('Falta un precio válido');
  await f.getByRole('button', { name: 'usar sugerido' }).click();

  // Cambio manual de tipo a bolsa: pide el contenido.
  await f.getByLabel('Nombre del producto').fill('Alimento perro adulto');
  await f.getByRole('button', { name: /Bolsa/ }).click();
  await f.getByLabel('Contenido por envase').fill('');
  await expect(f.locator('.ap-errores')).toContainText('Indicá cuánto trae cada envase');
  await f.getByLabel('Contenido por envase').fill('15');
  await expect(f.getByLabel('Precio Bolsa 15 kg')).toHaveValue(/\d/);
  await f.getByLabel('Envases que tenés').fill('2,5');
  await expect(f.locator('.ap-errores')).toContainText('número entero');
  await f.getByLabel('Envases que tenés').fill('2');
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await f.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(page.getByText('Producto y presentaciones creados.')).toBeVisible();
  expect(creados[0]).toMatchObject({ nombre: 'Alimento perro adulto', tipoComercial: 'bolsa', unidadBase: 'kg', contenidoEnvase: 15, cantidadComprada: '2', controlEnvases: true });
  expect(errores).toEqual([]);
});

test('error del servidor se muestra y no se pierde lo cargado; el formulario completo sigue disponible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { errores } = await preparar(page, { falla: true });
  const f = alta(page);
  await f.getByLabel('Nombre del producto').fill('Lavandina 5 L');
  await f.getByLabel('Costo del envase').fill('5000');
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await f.getByRole('button', { name: 'Guardar producto' }).click();
  await expect(f.getByRole('alert').filter({ hasText: 'El código ya pertenece a otro producto.' })).toBeVisible();
  await expect(f.getByLabel('Nombre del producto')).toHaveValue('Lavandina 5 L');
  await expect(f.getByLabel('Revisé los datos antes de guardar')).not.toBeChecked();

  await f.getByRole('button', { name: 'Más opciones (formulario completo)' }).click();
  await expect(page.getByRole('heading', { name: 'Cargar nuevo producto' })).toBeVisible();
  await expect(page.getByLabel('Nombre del producto', { exact: true })).toHaveValue('Lavandina 5 L');
  expect(errores).toEqual([]);
});

test('captura y celular sin desborde', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errores } = await preparar(page);
  await alta(page).getByLabel('Nombre del producto').fill('Detergente tambor 200 L');
  await alta(page).getByLabel('Costo del envase').fill('100000');
  if (process.env.CAPTURA) await alta(page).screenshot({ path: process.env.CAPTURA.replace('.png', '-movil.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 1000 });
  if (process.env.CAPTURA) await alta(page).screenshot({ path: process.env.CAPTURA });
  expect(errores).toEqual([]);
});
