// Excel largo leído por bloques (16/11/2026): con un catálogo de 129 productos la IA devolvía solo
// 4 a 9 renglones y daba la lectura por terminada. Usa una IA simulada (no gasta OpenAI).
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'prueba';
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const documentos = require('../src/services/remitoDocumentoService');
const T = require('../src/services/remitoTextoIAService');

function excel(filas, nombre = 'Catalogo_Tienda') {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), nombre);
  return { buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
}
const titulos = ['Categoria_Tienda', 'Codigo_Articulo', 'Descripcion', 'Codigo_Barras', 'UxB', 'Impuesto_Interno', 'Costo_Mayorista_Exacto', 'Cantidad'];
const fila = i => ['Almacén', String(20000 + i), `PRODUCTO PRUEBA ${i} 500 gr`, `0779${String(i).padStart(10, '0')}`, '10', '0', String(1000 + i + 0.5), '3'];
const catalogo = n => excel([titulos, ...Array.from({ length: n }, (_, i) => fila(i + 1))]);

const producto = descripcion => ({
  codigoProveedor: null, codigoBarras: null, descripcion, marca: null, variante: null, contenido: null, unidad: null,
  descuentos: null, impuestos: null, advertencias: null, envase: null, precioPor: null,
  cantidad: 3, costoUnitario: 1000, subtotal: 3000, unidadesPorEnvase: null, pagina: 1
});
// IA simulada: devuelve un producto por cada renglón "PRODUCTO PRUEBA" que recibe (o solo `tope` de ellos).
function iaSimulada({ tope = () => Infinity } = {}) {
  const llamadas = [];
  const fetchImpl = async (url, opciones) => {
    const texto = JSON.parse(opciones.body).input[0].content[0].text;
    llamadas.push(texto);
    const nombres = [...texto.matchAll(/PRODUCTO PRUEBA \d+ 500 gr/g)].map(m => m[0]);
    const doc = { proveedor: 'Super San Luis', tipoComprobante: null, numeroComprobante: null, fecha: null, total: null,
      advertencias: ['Documento es un catálogo.'], productos: nombres.slice(0, tope(llamadas.length, nombres.length, texto)).map(producto) };
    return { ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(doc) }] }] }) };
  };
  return { fetchImpl, llamadas };
}

(async () => {
  // 1. Qué es una fila de producto.
  assert.equal(T.esFilaProducto(titulos.join(' | ')), false);
  assert.equal(T.esFilaProducto(fila(1).join(' | ')), true);
  assert.equal(T.esFilaProducto('TOTAL |  |  | 389000.50'), false);
  assert.equal(T.esFilaProducto('ALMACÉN |  | '), false);

  // 2. El lector de Excel entrega las filas por hoja y arma bloques de 25 con los títulos repetidos.
  const contenido = documentos.leerExcel(catalogo(129));
  assert.equal(contenido.hojasFilas[0].filas.length, 130);
  const bloques = T.bloquesDeHoja(contenido.hojasFilas[0]);
  assert.deepEqual(bloques.map(b => b.productos.length), [25, 25, 25, 25, 25, 4]);
  assert.ok(bloques.every(b => b.texto.includes('Codigo_Articulo | Descripcion')));

  // 3. Se leen los 129 productos, en orden, y la cabecera se toma del bloque que la encuentra.
  let ia = iaSimulada();
  let doc = await T.analizarExcel(contenido, ia.fetchImpl, 'ingreso');
  assert.equal(doc.productos.length, 129);
  assert.equal(doc.productos[0].descripcion, 'PRODUCTO PRUEBA 1 500 gr');
  assert.equal(doc.productos[128].descripcion, 'PRODUCTO PRUEBA 129 500 gr');
  assert.equal(doc.proveedor, 'Super San Luis');
  assert.deepEqual(doc.advertencias, ['Documento es un catálogo.']);
  assert.equal(ia.llamadas.length, 6);
  assert.ok(ia.llamadas[0].includes('Tiene 25 renglones con productos'));

  // 4. Si la IA "resume" un bloque, se vuelve a leer una vez y queda la lectura completa.
  ia = iaSimulada({ tope: (n, total) => (n === 1 ? 3 : total) });
  doc = await T.analizarExcel(contenido, ia.fetchImpl, 'ingreso');
  assert.equal(doc.productos.length, 129);
  assert.equal(ia.llamadas.length, 7);
  assert.ok(!doc.advertencias.some(a => a.startsWith('Faltaron')));

  // 5. Si después de releer sigue faltando, una tercera lectura solo con esos renglones los recupera,
  //    en el orden del Excel y sin duplicar los que ya estaban.
  const chico = documentos.leerExcel(catalogo(10));
  const soloFaltantes = texto => texto.includes('quedaron sin leer');
  ia = iaSimulada({ tope: (n, total, texto) => (soloFaltantes(texto) ? total : 7) });
  doc = await T.analizarExcel(chico, ia.fetchImpl, 'precios');
  assert.equal(ia.llamadas.length, 3);
  const tercera = ia.llamadas[2];
  assert.ok(tercera.includes('Estos 3 renglones de un Excel quedaron sin leer'));
  assert.ok(tercera.includes('Codigo_Articulo | Descripcion'), 'la tercera lectura lleva los títulos');
  assert.ok(!tercera.includes('PRODUCTO PRUEBA 1 500 gr'), 'la tercera lectura no repite los ya leídos');
  assert.deepEqual(doc.productos.map(p => p.descripcion), Array.from({ length: 10 }, (_, i) => `PRODUCTO PRUEBA ${i + 1} 500 gr`));
  assert.ok(!doc.advertencias.some(a => a.startsWith('Faltaron')));

  // 5b. Si la tercera lectura devuelve algo ya leído, no se duplica.
  ia = { llamadas: [] };
  ia.fetchImpl = async (url, opciones) => {
    const texto = JSON.parse(opciones.body).input[0].content[0].text;
    ia.llamadas.push(texto);
    const nombres = soloFaltantes(texto)
      ? ['PRODUCTO PRUEBA 1 500 gr', 'PRODUCTO PRUEBA 9 500 gr'] // repite el 1 y solo trae el 9
      : [...texto.matchAll(/PRODUCTO PRUEBA \d+ 500 gr/g)].map(m => m[0]).slice(0, 7);
    const d = { proveedor: null, tipoComprobante: null, numeroComprobante: null, fecha: null, total: null, advertencias: [], productos: nombres.map(producto) };
    return { ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(d) }] }] }) };
  };
  doc = await T.analizarExcel(chico, ia.fetchImpl, 'precios');
  assert.equal(doc.productos.length, 8);
  assert.equal(doc.productos.filter(p => p.descripcion === 'PRODUCTO PRUEBA 1 500 gr').length, 1);
  assert.match(doc.advertencias[0], /^Faltaron 2 renglones del Excel/);

  // 5c. Si ni la tercera lectura los trae, no se pierde nada en silencio: aviso con la cantidad y ejemplos.
  ia = iaSimulada({ tope: (n, total, texto) => (soloFaltantes(texto) ? 0 : 7) });
  doc = await T.analizarExcel(chico, ia.fetchImpl, 'precios');
  assert.equal(doc.productos.length, 7);
  assert.match(doc.advertencias[0], /^Faltaron 3 renglones del Excel/);
  assert.match(doc.advertencias[0], /PRODUCTO PRUEBA 8 500 gr/);

  // 6. Más de 150 productos (lo máximo que acepta guardar la revisión): mensaje claro, sin consultar a la IA.
  ia = iaSimulada();
  await assert.rejects(T.analizarExcel(documentos.leerExcel(catalogo(151)), ia.fetchImpl, 'ingreso'), /151 productos.*hasta 150/);
  assert.equal(ia.llamadas.length, 0);
  ia = iaSimulada();
  doc = await T.analizarExcel(documentos.leerExcel(catalogo(150)), ia.fetchImpl, 'ingreso');
  assert.equal(doc.productos.length, 150);

  // 7. Un Excel sin filas reconocibles se lee como antes, todo junto en una sola consulta.
  ia = iaSimulada();
  const raro = documentos.leerExcel(excel([['Notas'], ['ver PRODUCTO PRUEBA 1 500 gr']]));
  doc = await T.analizarExcel(raro, ia.fetchImpl, 'ingreso');
  assert.equal(ia.llamadas.length, 1);
  assert.equal(doc.productos.length, 1);

  console.log('OK Excel por bloques (9 casos)');
})().catch(e => { console.error(e); process.exit(1); });
