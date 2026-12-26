// Búsqueda que perdona errores de tipeo: "pure" encuentra "Puré", "fiedeo" encuentra "Fideos", "yerva" encuentra
// "Yerba", y las palabras pueden ir en cualquier orden ("marolio fideos"). Sin IA: compara las palabras letra por
// letra, que para unos miles de productos es instantáneo. (Es la misma lógica del buscador del supermercado.)

const plegar = valor => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Palabras que no dicen nada del producto ("fideos DE arroz", "para el mate").
const RELLENO = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'con', 'para', 'y', 'e', 'x', 'en', 'a', 'al', 'un', 'una', 'por']);

// "1,5L" → "1", "5", "l"; "Coca-Cola" → "coca", "cola": letras y números van separados.
function palabras(texto) {
  return plegar(texto).split(/[^a-z0-9]+|(?<=[a-z])(?=[0-9])|(?<=[0-9])(?=[a-z])/).filter(Boolean);
}
const palabrasBuscadas = texto => palabras(texto).filter(p => !RELLENO.has(p));

// Letras que pueden estar mal: ninguna en palabras cortas, una desde 4 letras, dos desde 8.
const permitidas = largo => largo >= 8 ? 2 : largo >= 4 ? 1 : 0;

// Cambios para pasar de a a b; dos letras dadas vuelta ("fidoes") cuentan como uno. Corta apenas supera el máximo.
function distancia(a, b, max = Infinity) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previa2 = null, previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    let mejor = i;
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + costo);
      if (previa2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, previa2[j - 2] + 1);
      fila.push(v);
      if (v < mejor) mejor = v;
    }
    if (mejor > max) return max + 1;
    previa2 = previa; previa = fila;
  }
  return previa[b.length];
}

// Qué tan bien coincide una palabra escrita con una palabra del producto: 0 = nada.
function puntajePalabra(escrita, palabra) {
  if (palabra === escrita) return 10;
  if (palabra.startsWith(escrita)) return escrita.length >= 2 ? 8 : 0;          // todavía escribiendo: "fid" → "fideos"
  if (/^\d+$/.test(escrita)) return 0;                                           // "500" no es "900"
  if (escrita.length >= 4 && palabra.includes(escrita)) return 6;
  const max = permitidas(escrita.length);
  if (!max) return 0;
  if (distancia(escrita, palabra, max) <= max) return 5;                         // "fiedeo" → "fideo"
  for (const largo of [escrita.length - 1, escrita.length, escrita.length + 1]) { // error mientras escribe: "matara" → "matarazzo"
    if (largo >= 3 && largo < palabra.length && distancia(escrita, palabra.slice(0, largo), max) <= max) return 4;
  }
  return 0;
}

// Palabras buscables de un producto: el nombre cuenta entero; categoría, marca y dos palabras juntas ("pandulce"), un poco menos.
function claveBusqueda({ nombre, categoria = '', marca = '' }) {
  const lista = palabras(nombre);
  const juntas = lista.slice(1).map((p, i) => lista[i] + p).filter(p => /^[a-z]{6,}$/.test(p));
  return { nombre: lista, extra: [...juntas, ...palabras(categoria), ...palabras(marca)], texto: plegar(nombre) };
}

function puntaje(clave, buscadas, frase) {
  if (!buscadas.length) return frase && clave.texto.includes(frase) ? 1 : 0;
  let total = 0;
  for (const b of buscadas) {
    let mejor = 0;
    for (const p of clave.nombre) { const s = puntajePalabra(b, p); if (s > mejor) mejor = s; if (mejor === 10) break; }
    if (mejor < 10) for (const p of clave.extra) { const s = puntajePalabra(b, p) * 0.8; if (s > mejor) mejor = s; }
    if (!mejor) return 0;
    total += mejor;
  }
  if (frase && clave.texto.includes(frase)) total += 5;   // la frase exacta, en ese orden, va primero
  return total;
}

// Devuelve una función que puntúa cada producto para lo escrito (0 = no va), o null si no hay nada para buscar.
function comparador(texto) {
  const frase = plegar(texto).replace(/\s+/g, ' ').trim();
  if (!frase) return null;
  const buscadas = palabrasBuscadas(texto);
  return clave => puntaje(clave, buscadas, frase);
}

// Los mejores de una lista: si algunos coinciden bien, se dejan afuera los traídos de los pelos.
function mejores(items, texto, limite) {
  const comparar = comparador(texto);
  if (!comparar) return [];
  const conPuntaje = [];
  for (const item of items) { const s = comparar(item.clave); if (s > 0) conPuntaje.push({ item, s }); }
  if (!conPuntaje.length) return [];
  const tope = Math.max(...conPuntaje.map(x => x.s));
  return conPuntaje.filter(x => x.s >= tope * 0.6).sort((a, b) => b.s - a.s || a.item.nombre.localeCompare(b.item.nombre, 'es')).slice(0, limite).map(x => x.item);
}

module.exports = { plegar, palabras, distancia, claveBusqueda, comparador, mejores };
