// Etiquetas de balanza (fiambrería, verdulería, carnicería…).
// La balanza imprime un código EAN-13 que empieza con 2: prefijo (2 dígitos) + número del producto en la
// balanza (PLU) + peso o importe + dígito verificador. Ej. con PLU de 5 dígitos y peso en gramos:
//   20 00123 00350 C  →  producto 123, 350 g
// El formato se configura una vez por dispositivo, en Ventas → "Más opciones" (cada marca/modelo lo trae distinto).

export const BALANZA_POR_DEFECTO = { activa: true, prefijos: '20-29', digitosPlu: 5, contenido: 'peso', decimales: 0 };
const clave = usuario => `balanza_${usuario?.forrajeriaId || 0}`;

export function configBalanza(usuario) {
  try { return { ...BALANZA_POR_DEFECTO, ...(JSON.parse(localStorage.getItem(clave(usuario)) || 'null') || {}) }; }
  catch { return { ...BALANZA_POR_DEFECTO }; }
}
export function guardarConfigBalanza(usuario, config) {
  try { localStorage.setItem(clave(usuario), JSON.stringify(config)); } catch { /* sin almacenamiento */ }
}

/** "20-29" o "20,21,25" → ['20', …, '29']. */
export function listaPrefijos(texto) {
  const lista = new Set();
  for (const parte of String(texto || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const rango = parte.match(/^(\d{2})\s*-\s*(\d{2})$/);
    if (rango) { for (let n = Number(rango[1]); n <= Number(rango[2]) && n <= 99; n++) lista.add(String(n).padStart(2, '0')); }
    else if (/^\d{2}$/.test(parte)) lista.add(parte);
  }
  return [...lista];
}

const digitoEan13 = doce => {
  const suma = [...doce].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return String((10 - (suma % 10)) % 10);
};

/**
 * Lee una etiqueta de balanza. Devuelve null si el código no tiene ese formato.
 * { plu: '123', gramos } (contenido "peso") o { plu: '123', importe } (contenido "precio").
 */
export function leerEtiqueta(codigo, config = BALANZA_POR_DEFECTO) {
  const c = String(codigo || '').trim();
  if (!config.activa || !/^\d{13}$/.test(c)) return null;
  if (!listaPrefijos(config.prefijos).includes(c.slice(0, 2))) return null;
  if (digitoEan13(c.slice(0, 12)) !== c[12]) return null;
  const d = Math.min(6, Math.max(3, Number(config.digitosPlu) || 5));
  const plu = String(Number(c.slice(2, 2 + d)));
  const valor = Number(c.slice(2 + d, 12));
  if (!Number(plu) || !(valor > 0)) return null;
  if (config.contenido === 'precio') return { plu, importe: valor / 10 ** (Number(config.decimales) || 0) };
  return { plu, gramos: valor };
}

/** ¿Este código de producto es el PLU de la etiqueta? (compara sin ceros a la izquierda) */
export const esPlu = (codigoProducto, plu) => /^\d{1,6}$/.test(String(codigoProducto || '').trim()) && String(Number(codigoProducto)) === plu;
