import { apiFetch } from './api';
import { buscarDatosCodigo, codigoBuscable, productoConCodigo } from './buscarCodigoBarras';
import { fotoPorNombre } from './fotoPorNombre';
import { achicarImagen, aplicarFoto } from './imagenProducto';

// Después de confirmar un remito o una lista de precios con IA: agrega foto a los productos
// del comprobante (nuevos o "stock viejo") que todavía no tienen.
// Corre DESPUÉS de que el stock y los precios ya quedaron guardados: no toca la IA, ni el stock,
// ni los costos, ni los precios. Cualquier falla deja el producto sin foto y nada más.

const MAXIMO_POR_COMPROBANTE = 40;

function rubroActual() {
  try { return JSON.parse(localStorage.getItem('saas_usuario') || 'null')?.forrajeria?.rubro; } catch { return undefined; }
}

const codigoDeRenglon = d => String(d?.revision?.codigoBarras ?? d?.datosExtraidos?.codigoBarras ?? '').trim();

function codigoDeProducto(p) {
  if (codigoBuscable(p?.codigo)) return String(p.codigo).trim();
  for (const pr of p?.presentaciones || []) {
    const c = (pr.codigos || []).map(x => String(x.codigo || '').trim()).find(codigoBuscable);
    if (c) return c;
  }
  return '';
}

/**
 * detalles: renglones del comprobante (remito.detalles).
 * soloProductoIds: si se indica, solo esos productos (p. ej. los tildados en la lista de precios).
 * Devuelve { buscadas, agregadas }.
 */
export async function completarFotosComprobante(detalles, { soloProductoIds = null } = {}) {
  if (!navigator.onLine || !Array.isArray(detalles) || !detalles.length) return { buscadas: 0, agregadas: 0 };

  // Catálogo actualizado: incluye los productos que el remito acaba de crear y sus fotos actuales.
  const catalogo = (await apiFetch('/productos')).productos || [];
  const porId = new Map(catalogo.map(p => [Number(p.id), p]));

  const tareas = new Map(); // productoId → { codigo, nombre } para buscar la foto
  for (const d of detalles) {
    if (!d || d.excluido) continue;
    const codigo = codigoDeRenglon(d);
    // Producto nuevo sin código: recién creado con el nombre del comprobante (16/11/2026).
    const nombreNuevo = String(d.revision?.nuevo?.nombre || '').trim();
    const candidatos = [
      codigoBuscable(codigo) ? productoConCodigo(catalogo, codigo) : null,
      d.revision?.productoId ? porId.get(Number(d.revision.productoId)) : null,
      nombreNuevo ? catalogo.find(p => String(p.nombre || '').trim() === nombreNuevo) : null
    ].filter(p => p && (!soloProductoIds || soloProductoIds.has(Number(p.id))));
    const p = candidatos[0];
    if (!p || p.imagen || tareas.has(p.id)) continue;
    const buscar = codigoBuscable(codigo) ? codigo : codigoDeProducto(p);
    // Con código se busca por código; sin código (o si la base no lo tiene), por nombre con reglas estrictas.
    tareas.set(p.id, { codigo: codigoBuscable(buscar) ? buscar : null, nombre: p.nombre || nombreNuevo || d.descripcionOriginal || '' });
    if (tareas.size >= MAXIMO_POR_COMPROBANTE) break;
  }

  const rubro = rubroActual();
  let agregadas = 0;
  // De a uno: respeta el límite de consultas de las bases públicas.
  for (const [productoId, { codigo, nombre }] of tareas) {
    try {
      let imagen = null;
      if (codigo) imagen = (await buscarDatosCodigo(codigo, rubro, { secuencial: true }))?.imagen || null;
      if (!imagen && nombre) imagen = (await fotoPorNombre(nombre))?.imagen || null;
      if (!imagen) continue;
      const blob = await achicarImagen(imagen);
      await aplicarFoto(productoId, { blob });
      agregadas++;
    } catch {
      // Sin foto para este producto; se sigue con el resto.
    }
  }
  return { buscadas: tareas.size, agregadas };
}
