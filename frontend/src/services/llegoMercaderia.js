// Cuentas de "Llegó mercadería → Escanear y contar". El servidor hace el ingreso de siempre; acá solo se arma la lista.
import { leerNumero, pctActualDe, precioConPct } from './cargaRapida.js';

export const nuevaClave = () => crypto.randomUUID();
const activas = p => (p?.presentaciones || []).filter(pr => pr.activo !== false);
/** Lo que cuesta hoy esa presentación (el costo guardado es por unidad, kilo, litro o metro). */
export const costoDe = (producto, pr) => Math.round(Number(producto?.costo || 0) * Number(pr?.factor || 1) * 100) / 100;

/** En qué puede llegar: si se controlan bolsas o bidones cerrados, solo envases completos. */
export function formasDeLlegar(producto) {
  const todas = activas(producto);
  if (!producto?.controlEnvases) return todas;
  const cerradas = todas.filter(pr => pr.requiereCerrado);
  return cerradas.length ? cerradas : todas;
}

/** Producto y presentación del código, o null. exacta: el código es de una presentación en la que puede llegar. */
export function buscarCodigo(productos, codigo) {
  const c = String(codigo || '').trim();
  if (!c) return null;
  for (const p of productos) for (const pr of activas(p)) {
    if (!(pr.codigos || []).some(x => String(x.codigo) === c) && !(pr.esBase && String(p.codigo || '') === c)) continue;
    const formas = formasDeLlegar(p);
    return { producto: p, presentacion: formas.find(f => f.id === pr.id) || formas[0], exacta: formas.length === 1 || (!pr.esBase && formas.some(f => f.id === pr.id)) };
  }
  return null;
}

const pasoRedondeo = precio => (precio >= 1000 ? 100 : precio >= 300 ? 50 : 10);

/**
 * Si cambió el costo: precios que mantienen la ganancia de siempre, para todas las formas de venta del producto.
 * Devuelve [] cuando no hay nada para preguntar (mismo costo, sin costo anterior o el precio ya alcanza).
 */
export function preciosSugeridos(producto, pr, costoNuevo) {
  const nuevo = leerNumero(costoNuevo), antes = costoDe(producto, pr);
  if (!(nuevo > 0) || !(antes > 0) || Math.abs(nuevo - antes) < 0.01) return [];
  return activas(producto).map(x => {
    const actual = Number(x.precioVenta);
    const precio = precioConPct(nuevo / Number(pr.factor) * Number(x.factor), pctActualDe(producto, x), pasoRedondeo(actual));
    return { id: x.id, nombre: x.nombre, antes: actual, ahora: precio };
  }).filter(x => x.ahora !== null && (nuevo > antes ? x.ahora > x.antes : x.ahora < x.antes))
    .sort((a, b) => (b.id === pr.id) - (a.id === pr.id));
}

/** Renglón con todo lo que muestra la pantalla. falta: qué hay que resolver antes de terminar ('' = nada). */
export function verRenglon(r, productos) {
  const producto = productos.find(p => p.id === r.productoId), presentacion = activas(producto).find(pr => pr.id === r.presentacionId);
  if (!producto || !presentacion) return null;
  const cantidad = leerNumero(r.cantidad), costoAntes = costoDe(producto, presentacion), costo = r.costo === null || r.costo === '' ? costoAntes : leerNumero(r.costo);
  const cambio = r.costo !== null && r.costo !== '' && costo > 0 && Math.abs(costo - costoAntes) >= 0.01;
  const sugeridos = cambio ? preciosSugeridos(producto, presentacion, r.costo) : [];
  const falta = !(cantidad > 0) || (!presentacion.permiteDecimal && !Number.isInteger(cantidad)) ? 'poner bien cuántos llegaron'
    : r.costo !== null && r.costo !== '' && !(costo > 0) ? 'poner bien el costo'
      : sugeridos.length && !r.decision ? 'decidir el precio de venta'
        : sugeridos.length && r.decision === 'otro' && sugeridos.some(s => !(leerNumero(r.precios?.[s.id] ?? s.antes) > 0)) ? 'poner bien el precio de venta' : '';
  const precios = !sugeridos.length || !r.decision || r.decision === 'igual' ? []
    : sugeridos.map(s => ({ id: s.id, nombre: s.nombre, antes: s.antes, ahora: r.decision === 'subir' ? s.ahora : leerNumero(r.precios?.[s.id] ?? s.antes) })).filter(s => s.ahora !== s.antes);
  return { ...r, producto, presentacion, numero: cantidad, costoAntes, costoFinal: costo, cambio, sugeridos, falta, precios, total: (cantidad || 0) * (costo || 0) };
}

/** Cuerpo de POST /productos/ingreso-mercaderia. Sin costo nuevo no se manda: queda el que tenía. */
export const cuerpoIngresoContado = (clave, filas) => ({
  clave,
  renglones: filas.map(f => ({
    productoId: f.producto.id, presentacionId: f.presentacion.id, cantidad: String(f.numero),
    ...(f.cambio ? { costoCompra: String(f.costoFinal) } : {}),
    ...(f.precios.length ? { precios: f.precios.map(p => ({ presentacionId: p.id, precio: String(p.ahora) })) } : {})
  }))
});
