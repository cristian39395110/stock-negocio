// Rubro del negocio en pantalla, Alta rápida por metro y por peso, y códigos de proveedor (API simulada).
const { test, expect } = require('@playwright/test');
const baseURL = process.env.ALTA_UI_URL || 'http://127.0.0.1:5187';

const tornillo = { id: 3, nombre: 'Tornillo autoperforante 8 x 1', categoria: 'Tornillería', tipoComercial: 'pack', costo: '30', unidadBase: 'unidad', stock: '500', stockMinimo: '0', presentaciones: [{ id: 30, nombre: '1 unidad', factor: '1', precioVenta: '60', esBase: true, codigos: [] }] };

async function preparar(page, rubro) {
  const creados = [], codigos = [], errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Prueba', rubro } };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/proveedores') data.proveedores = [{ id: 7, nombre: 'Distribuidora Norte' }];
    else if (path === '/api/proveedores/codigos' && req.method() === 'POST') {
      const b = req.postDataJSON();
      codigos.push({ id: codigos.length + 1, proveedorId: Number(b.proveedorId), proveedor: 'Distribuidora Norte', codigo: b.codigo, origen: 'manual' });
      data = { ok: true, mensaje: 'Código de proveedor agregado.', codigos };
    } else if (path === '/api/proveedores/codigos') data.codigos = codigos;
    else if (path === '/api/productos' && req.method() === 'POST') { creados.push(req.postDataJSON()); data.mensaje = 'Producto y presentaciones creados.'; }
    else if (path === '/api/productos') Object.assign(data, { productos: [tornillo], total: 1, pagina: 1, paginas: 1, filtros: { categorias: [], marcas: [] } });
    else if (path === '/api/promociones') data.promociones = [];
    await route.fulfill({ json: data });
  });
  return { creados, codigos, errores };
}

const alta = page => page.getByRole('form', { name: 'Alta rápida de producto' });

test('ferretería: tipos ordenados por rubro, cable por metro guardado con rollo de 100 m', async ({ page }) => {
  const estado = await preparar(page, 'ferreteria');
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: '⚡ Alta rápida' }).click();
  const f = alta(page);
  const tipos = f.getByRole('group', { name: 'Tipo de producto' }).getByRole('button');
  await expect(tipos.first()).toContainText('Por unidad');
  await expect(tipos.nth(1)).toContainText('Pack o caja');
  await expect(tipos.nth(2)).toContainText('Por metro');
  await expect(f.getByRole('group', { name: 'Tipo de producto' })).toContainText('Por peso');
  await expect(f.getByLabel('Nombre del producto')).toHaveAttribute('placeholder', 'Ej.: Cable unipolar 2,5 mm rollo 100 m');

  await f.getByLabel('Nombre del producto').fill('Cable unipolar 2,5 mm rollo 100 m');
  await expect(f.getByRole('button', { name: /Por metro/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(f.getByLabel('Contenido por envase')).toHaveValue('100');
  await expect(f.getByLabel('Tipo de envase')).toHaveValue('rollo');
  await expect(f).toContainText('Contenido de cada rollo (m)');
  await f.getByLabel('Costo del envase').fill('45000');
  await f.getByLabel('Envases que tenés').fill('2');
  await f.getByLabel('Contenido abierto').fill('30,5');
  await expect(f).toContainText('Rollos cerrados que tenés');
  await expect(f.locator('.ap-resumen')).toContainText('Stock inicial: 230,5 m');
  await f.getByLabel('Otra medida').fill('10');
  await f.getByRole('button', { name: '+ Agregar medida' }).click();
  await expect(f.getByLabel('Vender 10 metros')).toBeChecked();
  await f.getByText('Más datos (opcional)').click();
  await expect(page.locator('#ap-categorias option[value="Electricidad"]')).toHaveCount(1);
  await f.getByLabel('Categoría').fill('Electricidad');
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await f.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(() => estado.creados.length).toBe(1);
  const b = estado.creados[0];
  expect(b).toMatchObject({ tipoComercial: 'metro', unidadBase: 'metro', contenidoEnvase: 100, controlEnvases: true, permiteDecimal: true, cantidadComprada: '2', envasesAbiertos: ['30.5'], costoCompra: '45000', categoria: 'Electricidad' });
  expect(b.presentaciones.map(p => [p.nombre, p.factor, p.requiereCerrado, p.permiteDecimal])).toEqual([
    ['1 metro', 1, false, true], ['10 metros', 10, false, false], ['Rollo 100 m', 100, true, false]
  ]);
  expect(estado.errores).toEqual([]);
});

test('por peso: clavos en caja de 25 kg', async ({ page }) => {
  const estado = await preparar(page, 'ferreteria');
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: '⚡ Alta rápida' }).click();
  const f = alta(page);
  await f.getByLabel('Nombre del producto').fill('Clavo punta París 2 pulgadas');
  await f.getByRole('button', { name: /Por peso/ }).click();
  await f.getByLabel('Tipo de envase').selectOption('caja');
  await f.getByLabel('Contenido por envase').fill('25');
  await expect(f.getByLabel('Vender Caja 25 kg')).toBeChecked();
  await expect(f).toContainText('Cajas cerradas que tenés');
  await f.getByLabel('Costo del envase').fill('50000');
  await f.getByLabel('Envases que tenés').fill('1');
  await f.getByLabel('Revisé los datos antes de guardar').check();
  await f.getByRole('button', { name: 'Guardar producto' }).click();
  await expect.poll(() => estado.creados.length).toBe(1);
  expect(estado.creados[0]).toMatchObject({ tipoComercial: 'bolsa', unidadBase: 'kg', contenidoEnvase: 25 });
  expect(estado.creados[0].presentaciones.map(p => p.nombre)).toEqual(['1 kilo', 'Caja 25 kg']);
  expect(estado.errores).toEqual([]);
});

test('forrajería (o negocio sin rubro): bolsa primero y ejemplos de forrajería', async ({ page }) => {
  await preparar(page, undefined);
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: '⚡ Alta rápida' }).click();
  await expect(alta(page).getByRole('group', { name: 'Tipo de producto' }).getByRole('button').first()).toContainText('Bolsa');
  await page.goto(baseURL + '/promociones');
  await expect(page.getByText('Ejemplo: alimento para perro por kilo')).toBeVisible();
  await expect(page.getByText(/Agrocan|Nutricare/)).toHaveCount(0);
});

test('editar un producto por metro con el formulario completo conserva unidad, envases y presentaciones', async ({ page }) => {
  const cable = { id: 9, nombre: 'Cable unipolar 2,5 mm', categoria: 'Electricidad', tipoComercial: 'metro', unidadBase: 'metro', unidadVenta: 'metro', controlEnvases: true, permiteDecimal: true,
    costo: '450', precioVenta: '750', stock: '200', stockMinimo: '0', contenidoEnvase: '100',
    presentaciones: [{ id: 91, nombre: '1 metro', factor: '1', precioVenta: '750', esBase: true, permiteDecimal: true, activo: true, codigos: [] },
      { id: 92, nombre: 'Rollo 100 m', factor: '100', precioVenta: '60000', requiereCerrado: true, activo: true, codigos: [] }],
    inventario: { cerrados: 2, abiertos: [], contenidoAbierto: '0' } };
  const errores = [], enviados = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Dueño', rol: 'dueño', forrajeriaId: 1, forrajeria: { nombre: 'Prueba', rubro: 'ferreteria' } };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = usuario;
    else if (path === '/api/proveedores') data.proveedores = [];
    else if (path === '/api/productos/9' && req.method() === 'PUT') { enviados.push(req.postDataJSON()); data = { ok: true, mensaje: 'Producto actualizado.', producto: cable }; }
    else if (path.startsWith('/api/productos')) Object.assign(data, { producto: cable, productos: [cable], total: 1, pagina: 1, paginas: 1, filtros: { categorias: [], marcas: [] } });
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/productos');
  await expect(page.locator('.ps-tabla')).toContainText('200 metro');
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Nombre del producto', { exact: true }).fill('Cable unipolar 2,5 mm negro');
  await page.getByRole('button', { name: 'Guardar producto', exact: true }).click();
  await expect.poll(() => enviados.length).toBe(1);
  const b = enviados[0];
  expect(b).toMatchObject({ nombre: 'Cable unipolar 2,5 mm negro', unidadBase: 'metro', controlEnvases: true });
  expect(b.presentaciones.map(p => [p.id, p.factor])).toEqual([[91, '1'], [92, '100']]);
  expect(errores).toEqual([]);
});

test('superadmin: cambia el rubro de un negocio con confirmación', async ({ page }) => {
  const errores = [], cambios = [];
  page.on('pageerror', e => errores.push(e.message));
  const admin = { id: 1, nombre: 'Admin', rol: 'superadmin', forrajeriaId: null };
  const negocio = { id: 5, nombre: 'Ferretería Centro', rubro: 'forrajeria', estadoSuscripcion: 'ACTIVA', precioMensual: '15000', fechaVencimiento: new Date().toISOString() };
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'x'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, admin);
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    let data = { ok: true };
    if (path === '/api/auth/me') data.usuario = admin;
    else if (path === '/api/superadmin/forrajerias/5/rubro') { cambios.push(req.postDataJSON()); negocio.rubro = req.postDataJSON().rubro; data.mensaje = 'Rubro actualizado. El dueño lo verá al volver a ingresar.'; }
    else if (path === '/api/superadmin/forrajerias') data.forrajerias = [negocio];
    else if (path === '/api/superadmin/dashboard') Object.assign(data, { metricas: { totalForrajerias: 1, activas: 1, suspendidas: 0, totalCobrado: 0 }, pagosRecientes: [], auditoria: [] });
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/administracion');
  // El rubro se cambia desde "Más ▾ → Cambiar rubro", en una ventana con Guardar / Cancelar.
  const abrirRubro = async () => {
    await page.getByRole('button', { name: 'Más acciones para Ferretería Centro' }).click();
    await page.getByRole('menuitem', { name: 'Cambiar rubro' }).click();
    return page.getByRole('dialog', { name: 'Cambiar rubro' });
  };
  let ventana = await abrirRubro();
  await expect(ventana.getByLabel('Rubro')).toHaveValue('forrajeria');
  // Si cancela, no se cambia nada.
  await ventana.getByLabel('Rubro').selectOption('ferreteria');
  await ventana.getByRole('button', { name: 'Cancelar' }).click();
  await expect(ventana).toBeHidden();
  expect(cambios.length).toBe(0);
  ventana = await abrirRubro();
  await ventana.getByLabel('Rubro').selectOption('ferreteria');
  await ventana.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => cambios.length).toBe(1);
  expect(cambios[0]).toEqual({ rubro: 'ferreteria' });
  await expect(ventana).toBeHidden();
  // Al volver a abrir, ya figura el rubro nuevo.
  ventana = await abrirRubro();
  await expect(ventana.getByLabel('Rubro')).toHaveValue('ferreteria');
  expect(errores).toEqual([]);
});

test('códigos de proveedor desde la fila del producto', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const estado = await preparar(page, 'ferreteria');
  await page.goto(baseURL + '/productos');
  await page.getByRole('button', { name: /^Más acciones para/ }).first().click();
  await page.getByRole('button', { name: 'Códigos de proveedor' }).click();
  const d = page.getByRole('dialog', { name: /Códigos de proveedor de Tornillo/ });
  await expect(d).toContainText('Todavía no tiene códigos de proveedor.');
  await d.getByLabel('Proveedor del código').selectOption('7');
  await d.getByLabel('Código del proveedor').fill('N-8X1-100');
  await d.getByRole('button', { name: 'Agregar código' }).click();
  await expect(d.getByRole('cell', { name: 'N-8X1-100' })).toBeVisible();
  await expect(d).toContainText('Cargado a mano');
  expect(estado.codigos).toHaveLength(1);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(ancho).toBeLessThanOrEqual(390);
  expect(estado.errores).toEqual([]);
});
