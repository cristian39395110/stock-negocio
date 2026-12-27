// Productos sueltos por peso en Ventas: "Agregar" pregunta el peso, el carrito muestra "350 g" y avisa si no alcanza.
// API simulada: no registra ventas ni usa backend o base de datos.
const { test, expect } = require('@playwright/test');
const baseURL = process.env.VENTAS_UI_URL || 'http://127.0.0.1:5187';
const pr = (id, nombre, factor, precioVenta, extra = {}) => ({ id, nombre, factor: String(factor), precioVenta: String(precioVenta), activo: true, codigos: [], permiteDecimal: false, ...extra });
const catalogo = () => [
  { id: 1, nombre: 'Agro Can 15 KG', categoria: 'Perros', unidadBase: 'kg', stock: '50.000', controlEnvases: true, permiteDecimal: true,
    presentaciones: [pr(10, '1 kilo', 1, 1400, { esBase: true, permiteDecimal: true, codigos: [{ codigo: '7790001112223' }] }), pr(11, 'Bolsa 15 kg', 15, 19200, { requiereCerrado: true })] },
  { id: 2, nombre: 'Aceite Natura 900 ml', categoria: 'Almacén', unidadBase: 'unidad', stock: '10.000', presentaciones: [pr(20, 'unidad', 1, 2500, { esBase: true })] },
  { id: 3, nombre: 'Arroz suelto', categoria: 'Almacén', unidadBase: 'kg', stock: '0.500', permiteDecimal: true, presentaciones: [pr(30, '1 kilo', 1, 1000, { esBase: true, permiteDecimal: true })] },
  { id: 4, nombre: 'Lavandina suelta', categoria: 'Limpieza', unidadBase: 'litro', stock: '100.000', permiteDecimal: true, presentaciones: [pr(40, '1 Litro', 1, 700, { esBase: true, permiteDecimal: true })] },
  { id: 5, nombre: 'Cadena', categoria: 'Otros', unidadBase: 'metro', stock: '30.000', permiteDecimal: true, presentaciones: [pr(50, '1 metro', 1, 900, { esBase: true, permiteDecimal: true })] }
];
async function abrir(page, { ancho = 1366, facil = false } = {}) {
  const productos = catalogo(), ventas = [], errores = [];
  page.on('pageerror', e => errores.push(e.message));
  const usuario = { id: 1, nombre: 'Ana', rol: 'dueño', modoFacil: facil, forrajeriaId: 1, forrajeria: { nombre: 'Prueba' } };
  await page.setViewportSize({ width: ancho, height: 850 });
  await page.addInitScript(u => { localStorage.setItem('saas_token', 'prueba'); localStorage.setItem('saas_usuario', JSON.stringify(u)); }, usuario);
  await page.route('**/api/**', async route => {
    const req = route.request(), ruta = new URL(req.url()).pathname; let data = { ok: true };
    if (ruta === '/api/auth/me') data.usuario = usuario;
    else if (ruta === '/api/productos') data.productos = productos;
    else if (ruta === '/api/ventas/cotizar') {
      const detalles = req.postDataJSON().detalles.map(d => ({ ...d, total: (Math.round(Number(productos.flatMap(p => p.presentaciones).find(x => x.id === d.presentacionId).precioVenta) * Number(d.cantidad) * 100) / 100).toFixed(2), promocion: null }));
      const total = detalles.reduce((s, d) => s + Number(d.total), 0).toFixed(2);
      data.cotizacion = { subtotal: total, total, descuento: '0.00', detalles: detalles.map(d => ({ ...d, totalLista: d.total })) };
    } else if (ruta === '/api/ventas' && req.method() === 'POST') { ventas.push(req.postDataJSON()); data.venta = { id: 1, total: '490.00' }; }
    else if (ruta === '/api/ventas') Object.assign(data, { ventas: [], totalRegistros: 0, pagina: 1, paginas: 1 });
    await route.fulfill({ json: data });
  });
  await page.goto(baseURL + '/ventas');
  const e = {
    productos, ventas, errores,
    tarjeta: n => page.locator('.venta-producto-card', { hasText: n }),
    agregar: n => page.getByRole('button', { name: `Agregar ${n}`, exact: true }),
    ventana: page.getByRole('dialog', { name: /Venta fraccionada/ }),
    gramos: async g => { await page.getByLabel('Cantidad en gramos').fill(String(g)); },
    alCarrito: () => page.getByRole('button', { name: 'Agregar al carrito' }).click(),
    renglon: n => page.locator('.vc-linea[data-linea]', { hasText: n }),
    peso: page.getByRole('button', { name: /^Cambiar cantidad de Agro Can/ }),
    confirmar: page.getByRole('button', { name: 'Confirmar venta', exact: true }),
    foto: async n => { if (process.env.CAPTURAS_DIR) await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/suelto-${ancho}-${n}.png` }); }
  };
  if (!facil) await expect(e.agregar('Agro Can 15 KG - 1 kilo')).toBeVisible();
  return e;
}

for (const ancho of [390, 1366]) test(`suelto a ${ancho} px: agregar pregunta, 350 g = $ 490, por importe, corregir y aviso de stock`, async ({ page }) => {
  const e = await abrir(page, { ancho });
  await expect(e.tarjeta('Agro Can').locator('.suelto')).toHaveText(/Suelto: gramos o kilos\s*\$\s1\.400 el kilo/);
  await expect(e.tarjeta('Lavandina').locator('.suelto')).toHaveText(/Suelto: ml o litros\s*\$\s700 el litro/);
  await e.foto('1-tarjetas');
  // "Agregar" abre la ventana y no suma nada hasta confirmar.
  await e.agregar('Agro Can 15 KG - 1 kilo').click(); await expect(e.ventana).toBeVisible(); await expect(e.renglon('Agro Can')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click(); await expect(page.getByText('Agregá productos para comenzar.')).toBeAttached();
  // 350 kg con 50 kg de stock
  await e.agregar('Agro Can 15 KG - 1 kilo').click(); await page.getByRole('button', { name: 'kg', exact: true }).click(); await page.getByLabel('Cantidad en kilos').fill('350');
  await expect(e.ventana.getByRole('alert')).toContainText('Pusiste 350 kg y hay 50 kg'); await expect(page.getByRole('button', { name: 'Agregar al carrito' })).toBeDisabled(); await e.foto('2-ventana-no-alcanza');
  await page.keyboard.press('Enter'); await expect(e.renglon('Agro Can')).toHaveCount(0);
  // 350 g = $ 490
  await page.getByRole('button', { name: 'g', exact: true }).click(); await e.gramos(350); await expect(e.ventana.locator('.vf-linea')).toContainText('490,00'); await expect(e.ventana).toContainText('Se descuentan 0,350 kg'); await e.alCarrito();
  await expect(e.peso).toHaveText('350 g'); await expect(e.renglon('Agro Can')).toContainText(/Suelto · 350 g × \$\s1\.400\/kg = \$\s490/); await expect(e.renglon('Agro Can').getByRole('spinbutton')).toHaveCount(0);
  await expect(page.locator('.vc-impacto')).toContainText('−0,35 kg'); await e.renglon('Agro Can').scrollIntoViewIfNeeded(); await e.foto('3-carrito');
  // De 350 g a 500 g desde el carrito = $ 700
  await e.peso.click(); await expect(page.getByLabel('Cantidad en gramos')).toHaveValue('350'); await e.gramos(500); await page.getByRole('button', { name: 'Actualizar carrito' }).click();
  await expect(e.peso).toHaveText('500 g'); await expect(page.locator('.vc-total')).toContainText('700,00');
  // 1,5 kg se muestra en kilos
  await e.peso.click(); await e.gramos(1500); await page.getByRole('button', { name: 'Actualizar carrito' }).click(); await expect(e.peso).toHaveText('1,5 kg');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  expect(e.ventas).toEqual([]); expect(e.errores).toEqual([]);
});

test('por importe $ 700 = 500 g; bolsa directa; bolsas que dejan sin stock al suelto: aviso y no confirma', async ({ page }) => {
  const e = await abrir(page);
  await e.agregar('Agro Can 15 KG - 1 kilo').click(); await page.getByRole('tab', { name: /Por importe/ }).click(); await page.getByLabel('Importe en pesos').fill('700');
  await expect(e.ventana.locator('.vf-linea b')).toHaveText('500 g'); await e.alCarrito(); await expect(e.peso).toHaveText('500 g'); await expect(e.confirmar).toBeEnabled();
  await e.tarjeta('Agro Can').getByRole('button', { name: /^Bolsa 15 kg/ }).click(); await e.agregar('Agro Can 15 KG - Bolsa 15 kg').click();
  await expect(e.ventana).toHaveCount(0); await expect(e.renglon('Bolsa 15 kg').locator('.vc-linea-total')).toContainText('19.200,00'); await expect(page.locator('.vc-total')).toContainText('19.900,00');
  // 45,5 kg sueltos más otra bolsa: no alcanza.
  await e.peso.click(); await e.gramos(30000); await page.getByRole('button', { name: 'Actualizar carrito' }).click(); await expect(e.confirmar).toBeEnabled();
  await page.getByRole('button', { name: 'Quitar Agro Can 15 KG' }).last().click(); await expect(e.renglon('Agro Can')).toHaveCount(1);
  // Lector: el código del kilo suma 1 kg por lectura; al pasarse, el renglón avisa en grande.
  await e.peso.click(); await e.gramos(50000); await page.getByRole('button', { name: 'Actualizar carrito' }).click();
  await page.getByLabel('Buscar por nombre', { exact: true }).fill('7790001112223'); await page.keyboard.press('Enter');
  await expect(page.locator('.vc-falta')).toContainText('Pusiste 51 kg y hay 50 kg'); await expect(e.confirmar).toBeDisabled(); await e.foto('4-carrito-no-alcanza');
  await page.keyboard.press('F12'); expect(e.ventas).toEqual([]);
  await page.getByRole('button', { name: 'Usar 50 kg' }).click(); await expect(e.confirmar).toBeEnabled(); expect(e.errores).toEqual([]);
});

test('unidad y metro igual que antes; con menos de 1 kilo en stock se puede vender suelto', async ({ page }) => {
  const e = await abrir(page);
  await e.agregar('Aceite Natura 900 ml - unidad').click(); await expect(e.ventana).toHaveCount(0);
  const cantidad = page.getByLabel('Cantidad de Aceite Natura 900 ml unidad', { exact: true }); await expect(cantidad).toHaveValue('1');
  await page.getByRole('button', { name: 'Sumar Aceite Natura 900 ml' }).click(); await expect(cantidad).toHaveValue('2'); await cantidad.fill('3'); await expect(page.locator('.vc-total')).toContainText('7.500,00');
  await cantidad.fill('50'); await expect(page.locator('.vc-falta')).toContainText('Hay 10, pediste 50'); await cantidad.fill('1');
  await e.agregar('Cadena - 1 metro').click(); await expect(e.ventana).toHaveCount(0); await expect(page.getByLabel('Cantidad de Cadena 1 metro', { exact: true })).toHaveValue('1');
  await e.agregar('Arroz suelto - 1 kilo').click(); await e.gramos(400); await e.alCarrito(); await expect(e.renglon('Arroz suelto')).toContainText('Suelto · 400 g'); expect(e.errores).toEqual([]);
});

test('vista en lista y Caja rápida: "Agregar" también pregunta el peso', async ({ page }) => {
  const e = await abrir(page);
  await page.getByRole('button', { name: 'Vista en lista' }).click(); await e.agregar('Agro Can 15 KG - 1 kilo').click(); await expect(e.ventana).toBeVisible(); await e.gramos(350); await e.alCarrito(); await expect(e.peso).toHaveText('350 g'); await e.foto('5-lista');
  await page.getByRole('button', { name: /Caja rápida/ }).click(); await expect(e.peso).toHaveText('350 g');
  await page.getByLabel('Buscar por nombre', { exact: true }).fill('Agro'); await e.agregar('Agro Can 15 KG - 1 kilo').click(); await expect(e.ventana).toBeVisible(); await e.gramos(150); await e.alCarrito(); await expect(e.peso).toHaveText('500 g'); await e.foto('6-caja-rapida');
  // Una venta (simulada): se manda en kilos, como siempre.
  await expect(e.confirmar).toBeEnabled(); await e.confirmar.click(); await expect.poll(() => e.ventas.length).toBe(1); expect(e.ventas[0].detalles).toEqual([{ productoId: 1, presentacionId: 10, cantidad: '0.500' }]); expect(e.errores).toEqual([]);
});

test('modo fácil: los textos dicen Suelto y abre la misma ventana', async ({ page }) => {
  const e = await abrir(page, { ancho: 390, facil: true });
  const boton = e.agregar('Agro Can 15 KG - 1 kilo'); await expect(boton).toContainText(/Suelto: gramos o kilos\s*\$\s1\.400 el kilo/); await boton.evaluate(b => b.scrollIntoView({ block: 'center' })); await e.foto('7-facil'); await boton.click(); await e.gramos(350); await e.alCarrito();
  await expect(page.locator('.mf-carrito li')).toContainText('350 g'); await expect(page.locator('.mf-carrito li')).toContainText(/Suelto · \$\s1\.400 el kilo/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1); expect(e.errores).toEqual([]);
});
