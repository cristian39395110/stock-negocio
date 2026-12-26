// Foto por nombre para productos sin código de barras (16/11/2026). Lógica pura + la consulta al
// servidor (el buscador por nombre de Open Food Facts no acepta pedidos directos del navegador).

const texto = v => String(v ?? '').replace(/\s+/g, ' ').trim();
// Solo se aceptan fotos del servidor de imágenes de Open Food Facts.
const imagenSegura = url => (/^https:\/\/images\.open(food|beauty|products|petfood)facts\.org\/[\w./-]+\.(jpg|jpeg|png|webp)$/i.test(url || '') ? url : null);
// La base pública tiene datos desprolijos ("Arroz Magistral" aparece buscando "detergente Magistral"),
// así que la foto solo se usa si: coincide el TAMAÑO (500 g con 500 g), la MARCA del resultado está en
// el nombre del producto y aparecen al menos la mitad de sus palabras. Si el nombre no dice el tamaño,
// no se arriesga. Reglas generales: no hay nombres de productos ni de marcas escritos a mano.
const MEDIDA = /(\d+(?:[.,]\d+)?)\s*(kg|kgs|kilos?|g|gr|grs|gramos?|l|lt|lts|litros?|ml|cc|cm3)\b/i;
function medidaDe(valor) {
  const m = texto(valor).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(MEDIDA);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  if (!(n > 0)) return null;
  const u = m[2];
  if (/^(g|gr|grs|gramos?)$/.test(u)) return { valor: n / 1000, unidad: 'kg' };
  if (/^(ml|cc|cm3)$/.test(u)) return { valor: n / 1000, unidad: 'l' };
  if (/^(kg|kgs|kilos?)$/.test(u)) return { valor: n, unidad: 'kg' };
  return { valor: n, unidad: 'l' };
}
const palabrasDe = v => texto(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(MEDIDA, ' ')
  .split(/[^a-z0-9]+/).filter(p => p.length >= 3 && !/^\d+$/.test(p));

/** Elige la foto entre los resultados de la búsqueda por nombre, o null si no hay una clara. */
export function elegirFotoPorNombre(nombre, resultados = []) {
  const medida = medidaDe(nombre);
  const propias = [...new Set(palabrasDe(nombre))];
  if (!medida || !propias.length) return null;
  let mejor = null;
  for (const r of resultados) {
    if (!imagenSegura(r?.imagen)) continue;
    const suya = medidaDe(r.cantidad) || medidaDe(r.nombre);
    if (!suya || suya.unidad !== medida.unidad || Math.abs(suya.valor - medida.valor) > 0.0005) continue;
    const marcas = palabrasDe((r.marcas || []).join(' '));
    if (!marcas.length || !marcas.some(m => propias.includes(m))) continue;
    const delResultado = new Set([...palabrasDe(r.nombre), ...marcas]);
    const cubiertas = propias.filter(p => delResultado.has(p)).length / propias.length;
    if (cubiertas < 0.5) continue;
    if (!mejor || cubiertas > mejor.cubiertas) mejor = { imagen: r.imagen, codigo: r.codigo || null, cubiertas };
  }
  return mejor ? { imagen: mejor.imagen, codigo: mejor.codigo } : null;
}

/** Busca la foto de un producto sin código por su nombre (pasa por el servidor). */
export async function fotoPorNombre(nombre) {
  const q = texto(nombre).slice(0, 120);
  if (q.length < 3 || !medidaDe(q)) return null;
  const { apiFetch } = await import('./api');
  const r = await apiFetch(`/productos/foto-por-nombre?q=${encodeURIComponent(q)}`);
  return elegirFotoPorNombre(q, r?.resultados || []);
}
