// Excel por columnas (16/11/2026): la IA solo dice qué es cada columna y se leen todas las filas sin IA.
// IA simulada: no gasta OpenAI. node tests/testExcelColumnas.js
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'prueba';
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const documentos = require('../src/services/remitoDocumentoService');
const X = require('../src/services/excelColumnasService');

const excel = filas => {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Hoja1');
  return documentos.leerExcel({ buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) });
};
// Lo que contestaría la IA (solo letras de columnas).
const iaQueDice = (respuesta, llamadas = []) => async (url, opciones) => {
  llamadas.push(JSON.parse(opciones.body).input[0].content[0].text);
  return { ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(respuesta) }] }] }) };
};
const columnas = c => ({ descripcion: null, codigoBarras: null, codigoProveedor: null, cantidad: null, costoUnitario: null, subtotal: null, unidadesPorEnvase: null, marca: null, ...c });
const cabecera = { proveedor: null, tipoComprobante: null, numeroComprobante: null, fecha: null };

(async () => {
  // 1. Números escritos de cualquier forma y códigos de barras con dígito verificador.
  assert.equal(X.numero('2.499,90'), 2499.9);
  assert.equal(X.numero('2499.896'), 2499.896);
  assert.equal(X.numero('$ 1.234'), 1234);
  assert.equal(X.numero('1,234.50'), 1234.5);
  assert.equal(X.numero('3'), 3);
  assert.equal(X.numero('abc'), null);
  assert.equal(X.gtin('07793704000911'), '7793704000911');
  assert.equal(X.gtin('7793704000928'), '7793704000928');
  assert.equal(X.gtin('7793704000912'), null);
  assert.equal(X.indiceDe('C'), 2);
  assert.equal(X.indiceDe('AB'), 27);

  // 2. Catálogo de 129 productos: se leen los 129, con código, UxB y costo. La IA ve solo 12 filas.
  const titulos = ['Categoria', 'Codigo_Articulo', 'Descripcion', 'Codigo_Barras', 'UxB', 'Impuesto', 'Costo', 'Cantidad'];
  const filas = Array.from({ length: 129 }, (_, i) => ['Almacén', String(20000 + i), `PRODUCTO ${i + 1} 500 gr`, i === 0 ? '07793704000911' : '7793704000928', '10', '0', `${1000 + i}.5`, '3']);
  const llamadas = [];
  const det = { filaTitulos: 1, columnas: columnas({ descripcion: 'C', codigoBarras: 'D', codigoProveedor: 'B', cantidad: 'H', costoUnitario: 'G', unidadesPorEnvase: 'E' }), precioPor: 'unidad', ...cabecera };
  let doc = await X.leer(excel([titulos, ...filas]), iaQueDice(det, llamadas), 'ingreso');
  assert.deepEqual(doc.lectura, { metodo: 'columnas', renglones: 129, leidos: 129 });
  assert.equal(llamadas.length, 1);
  assert.ok(!llamadas[0].includes('PRODUCTO 20 '), 'a la IA solo le llegan las primeras filas');
  assert.deepEqual(
    { d: doc.productos[0].descripcion, ean: doc.productos[0].codigoBarras, cod: doc.productos[0].codigoProveedor, cant: doc.productos[0].cantidad, costo: doc.productos[0].costoUnitario, uxb: doc.productos[0].unidadesPorEnvase, por: doc.productos[0].precioPor },
    { d: 'PRODUCTO 1 500 gr', ean: '7793704000911', cod: '20000', cant: 3, costo: 1000.5, uxb: 10, por: null } // por unidad o por bulto: se pregunta, no se adivina
  );
  assert.equal(doc.productos[128].descripcion, 'PRODUCTO 129 500 gr');

  // 3. Factura de otro proveedor: otros títulos, otro orden, cabecera arriba, coma decimal y fila de TOTAL.
  const factura = excel([
    ['DISTRIBUIDORA EL SOL'], ['Factura A 0003-00012345'], [],
    ['Cant.', 'Artículo', 'Detalle', 'EAN', 'P. Unit.', 'Importe'],
    ['2', 'A-101', 'Detergente 750 ml', '7793704000911', '1.850,50', '3.701,00'],
    ['6', 'A-205', 'Galletitas 300 g', '7793704000928', '990,00', '5.940,00'],
    ['', '', 'TOTAL', '', '', '9.641,00']
  ]);
  const detFactura = { filaTitulos: 3, // las filas vacías no se cuentan: la IA ve los títulos en la fila 3
    columnas: columnas({ cantidad: 'A', codigoProveedor: 'B', descripcion: 'C', codigoBarras: 'D', costoUnitario: 'E', subtotal: 'F' }), precioPor: 'unidad', proveedor: 'DISTRIBUIDORA EL SOL', tipoComprobante: 'Factura A', numeroComprobante: '0003-00012345', fecha: '2026-11-14' };
  doc = await X.leer(factura, iaQueDice(detFactura), 'ingreso');
  assert.equal(doc.productos.length, 2, 'la fila de TOTAL no es un producto');
  assert.equal(doc.productos[0].costoUnitario, 1850.5);
  assert.equal(doc.productos[0].subtotal, 3701);
  assert.equal(doc.proveedor, 'DISTRIBUIDORA EL SOL');
  assert.equal(doc.fecha, '2026-11-14');

  // 4. Lista de precios: no hay cantidades (aunque la IA marque una columna de stock).
  doc = await X.leer(factura, iaQueDice(detFactura), 'precios');
  assert.ok(doc.productos.every(p => p.cantidad === null));

  // 5. Códigos que no son de barras (internos, mal escritos): no se usan y se avisa.
  const conCodigosFalsos = excel([['Detalle', 'Cod', 'Precio'], ['Arroz 1 kg', '12345678', '900'], ['Fideos 500 g', '87654321', '700']]);
  doc = await X.leer(conCodigosFalsos, iaQueDice({ filaTitulos: 1, columnas: columnas({ descripcion: 'A', codigoBarras: 'B', costoUnitario: 'C' }), precioPor: null, ...cabecera }), 'ingreso');
  assert.ok(doc.productos.every(p => p.codigoBarras === null));
  assert.match(doc.advertencias[0], /no trae códigos de barras válidos/);

  // 6. Si la IA marca mal la columna del costo (no son números), no se inventa nada: null → lectura con IA.
  doc = await X.leer(excel([titulos, ...filas.slice(0, 5)]), iaQueDice({ ...det, columnas: columnas({ descripcion: 'C', costoUnitario: 'A' }) }), 'ingreso');
  assert.equal(doc, null);
  // Sin columna de descripción o si la IA falla: también null.
  doc = await X.leer(excel([titulos, ...filas.slice(0, 5)]), iaQueDice({ ...det, columnas: columnas({ costoUnitario: 'G' }) }), 'ingreso');
  assert.equal(doc, null);
  doc = await X.leer(excel([titulos, ...filas.slice(0, 5)]), async () => { throw new Error('sin internet'); }, 'ingreso');
  assert.equal(doc, null);

  // 7. Más de 150 productos: mensaje claro.
  const muchas = Array.from({ length: 151 }, (_, i) => ['x', '1', `PRODUCTO ${i}`, '', '1', '0', '10', '1']);
  await assert.rejects(X.leer(excel([titulos, ...muchas]), iaQueDice(det), 'ingreso'), /151 productos.*hasta 150/);

  // 8. Lo que pasó en el VPS (16/11/2026): "TE MAROLIO 25 un" cuesta 599,906 y se leía 599.906 (mil veces más).
  //    a) Celda numérica de Excel: se usa el número tal cual.
  const numericas = excel([titulos,
    ['Almacén', 1, 'YERBA PLAYADITO 500 gr', '07793704000911', 10, 0, 2499.896, 3],
    ['Almacén', 2, 'TE MAROLIO 25 un', '', 10, 0, 599.906, 3]]);
  doc = await X.leer(numericas, iaQueDice(det), 'ingreso');
  assert.deepEqual(doc.productos.map(p => p.costoUnitario), [2499.896, 599.906]);
  //    b) Columna de texto (CSV): "2499.896" en la misma columna dice que el punto es decimal.
  assert.equal(X.decimalDeColumna(['2499.896', '599.906', '1199.9']), '.');
  assert.equal(X.numero('599.906', '.'), 599.906);
  const textos = excel([titulos,
    ['Almacén', '1', 'YERBA PLAYADITO 500 gr', '', '10', '0', '2499.896', '3'],
    ['Almacén', '2', 'TE MAROLIO 25 un', '', '10', '0', '599.906', '3']]);
  doc = await X.leer(textos, iaQueDice(det), 'ingreso');
  assert.deepEqual(doc.productos.map(p => p.costoUnitario), [2499.896, 599.906]);
  //    c) Columna con coma decimal: el punto es de miles.
  assert.equal(X.decimalDeColumna(['1.850,50', '990,00', '12.000']), ',');
  assert.equal(X.numero('12.000', ','), 12000);

  console.log('OK Excel por columnas (8 casos)');
})().catch(e => { console.error(e); process.exit(1); });
