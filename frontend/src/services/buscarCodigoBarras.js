import { buscarDuplicados } from './plantillasProducto';
import { apiFetch } from './api';

// Bases públicas y gratuitas de la familia Open Food Facts (sin clave, permiten
// consultas desde el navegador). Solo se envía el número del código.
const FUENTES = {
  alimentos: { nombre: 'Open Food Facts', url: 'https://world.openfoodfacts.org' },
  belleza: { nombre: 'Open Beauty Facts', url: 'https://world.openbeautyfacts.org' },
  productos: { nombre: 'Open Products Facts', url: 'https://world.openproductsfacts.org' },
  mascotas: { nombre: 'Open Pet Food Facts', url: 'https://world.openpetfoodfacts.org' }
};

// Si más de una base responde, gana la que mejor encaja con el rubro del negocio.
const ORDEN_POR_RUBRO = {
  forrajeria: ['mascotas', 'alimentos', 'productos', 'belleza'],
  almacen: ['alimentos', 'belleza', 'productos', 'mascotas'],
  kiosco: ['alimentos', 'belleza', 'productos', 'mascotas'],
  limpieza: ['productos', 'belleza', 'alimentos', 'mascotas'],
  ferreteria: ['productos', 'alimentos', 'belleza', 'mascotas']
};
const ORDEN_GENERAL = ['alimentos', 'belleza', 'productos', 'mascotas'];

const CAMPOS = 'product_name,product_name_es,generic_name,generic_name_es,brands,quantity,product_quantity,product_quantity_unit,image_front_url,image_url';
// Solo se aceptan fotos del servidor de imágenes de Open Food Facts.
const imagenSegura = url => (/^https:\/\/images\.open(food|beauty|products|petfood)facts\.org\/[\w./-]+\.(jpg|jpeg|png|webp)$/i.test(url || '') ? url : null);
const TIEMPO_MAX_MS = 4000;
const memoria = new Map();

const texto = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const simple = v => texto(v).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const fmt = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });

/** Las bases públicas solo tienen códigos comerciales (EAN-8, UPC, EAN-13, ITF-14). */
export const codigoBuscable = codigo => /^\d{8,14}$/.test(texto(codigo));

/** Producto propio que ya usa este código (en el producto o en alguna presentación). */
export function productoConCodigo(productos, codigo, exceptoId) {
  return buscarDuplicados(productos, '', texto(codigo)).porCodigo.find(p => p.id !== exceptoId) || null;
}

function contenidoDe(p) {
  const n = Number(p.product_quantity);
  const u = texto(p.product_quantity_unit).toLowerCase();
  if (n > 0) {
    if (u === 'g') return n >= 1000 ? `${fmt(n / 1000)} kg` : `${fmt(n)} g`;
    if (u === 'kg') return `${fmt(n)} kg`;
    if (u === 'ml') return n >= 1000 ? `${fmt(n / 1000)} L` : `${fmt(n)} ml`;
    if (u === 'cl') return n >= 100 ? `${fmt(n / 100)} L` : `${fmt(n * 10)} ml`;
    if (u === 'l') return `${fmt(n)} L`;
  }
  const q = texto(p.quantity);
  return /^\d+(?:[.,]\d+)?\s*(?:g|kg|ml|cc|l)$/i.test(q) ? q : '';
}

/** Arma nombre y marca: "Gallo Oro 1 kg", "Coca Cola Original 2,25 L". */
function interpretar(p) {
  let nombre = texto(p.product_name_es || p.product_name || p.generic_name_es || p.generic_name);
  if (!nombre) return null;
  const marcas = texto(p.brands).split(',').map(texto).filter(Boolean);
  const marcaEnNombre = marcas.find(m => simple(m) && simple(nombre).includes(simple(m)));
  const marca = marcaEnNombre || marcas[marcas.length - 1] || '';
  if (marca && !marcaEnNombre) nombre = `${marca} ${nombre}`;
  const contenido = contenidoDe(p);
  if (contenido && !/\d\s*(?:g|gr|grs|kg|ml|cc|l|lt|lts|litros?)\b/i.test(nombre)) nombre = `${nombre} ${contenido}`;
  return { nombre: nombre.slice(0, 200), marca: marca.slice(0, 100), imagen: imagenSegura(p.image_front_url || p.image_url) };
}

async function consultar(fuente, codigo, signal) {
  const r = await fetch(`${fuente.url}/api/v2/product/${codigo}.json?fields=${CAMPOS}`, { signal });
  if (r.status === 404) return { definitivo: true, datos: null };
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const cuerpo = await r.json();
  const datos = cuerpo.status === 1 && cuerpo.product ? interpretar(cuerpo.product) : null;
  return { definitivo: true, datos: datos && { ...datos, fuente: fuente.nombre } };
}

/**
 * Catálogo de referencia del sistema (cargado por el administrador, sin precios): se consulta primero.
 * Devuelve { nombre, marca, imagen, fuente, categoria, contenido } o null. Nunca lanza error.
 */
export async function buscarEnCatalogo(codigo) {
  try {
    const r = await apiFetch(`/catalogo-referencia/codigo/${encodeURIComponent(codigo)}`);
    const p = r?.producto;
    if (!p?.nombre) return null;
    return { nombre: p.nombre.slice(0, 200), marca: (p.marca || '').slice(0, 100), imagen: p.imagen || null, categoria: p.categoria || '', contenido: p.contenido || '', fuente: p.fuente === 'Supermercado' ? 'Supermercado' : 'Catálogo de productos' };
  } catch { return null; }
}

/** Productos del catálogo de referencia que coinciden con lo escrito ("pure", "fideos marolio"). */
export async function buscarNombreEnCatalogo(texto) {
  try { return (await apiFetch(`/catalogo-referencia?q=${encodeURIComponent(texto)}&limite=6`))?.productos || []; }
  catch { return []; }
}

/**
 * Busca datos sugeridos para un código: primero en el catálogo del sistema y después en las bases públicas.
 * Devuelve { nombre, marca, imagen, fuente } o null si no hay datos (o no hay internet).
 * Nunca lanza error: si una base falla o tarda, se sigue sin ella.
 */
export async function buscarDatosCodigo(codigo, rubro, { secuencial = false } = {}) {
  const c = texto(codigo);
  if (!codigoBuscable(c) || !navigator.onLine) return null;
  if (memoria.has(c)) return memoria.get(c);
  const propio = await buscarEnCatalogo(c);
  if (propio) { memoria.set(c, propio); return propio; }

  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), secuencial ? TIEMPO_MAX_MS * 2 : TIEMPO_MAX_MS);
  try {
    const orden = ORDEN_POR_RUBRO[rubro] || ORDEN_GENERAL;
    const una = id => consultar(FUENTES[id], c, control.signal).catch(() => ({ definitivo: false, datos: null }));
    let respuestas;
    if (secuencial) {
      // Búsquedas masivas (remitos): de a una base y se corta en la primera que encuentra,
      // para no gastar el límite de consultas de las bases públicas.
      respuestas = [];
      for (const id of orden) {
        const r = await una(id);
        respuestas.push(r);
        if (r.datos) break;
      }
    } else {
      respuestas = await Promise.all(orden.map(una));
    }
    const hallado = respuestas.find(r => r.datos)?.datos || null;
    // "No encontrado" solo se recuerda si todas las bases respondieron.
    if (hallado || respuestas.every(r => r.definitivo)) memoria.set(c, hallado);
    return hallado;
  } finally {
    clearTimeout(reloj);
  }
}
