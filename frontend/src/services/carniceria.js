import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { useAuth } from '../context/AuthContext';

// Mismas categorías que backend/src/config/rubros.js.
export const CATEGORIA_CARNE_JUNTA = 'Carne por cortes';

/** Carnicería, o un negocio de otro rubro al que el superadmin le dio "También vende carne". */
export const tieneCarne = negocio => negocio?.rubro === 'carniceria' || !!negocio?.vendeCarne;
export const useEsCarniceria = () => tieneCarne(useAuth()?.usuario?.forrajeria);

/**
 * Cuando la media res se vende sin pesar cada corte, toda la carne es un solo producto y cada corte una forma de
 * venta. Para vender se muestra un producto por corte; el stock (el total de carne) es el mismo para todos.
 */
export function separarCortes(productos) {
  if (!productos.some(p => p.categoria === CATEGORIA_CARNE_JUNTA)) return productos;
  return productos.flatMap(p => (p.categoria !== CATEGORIA_CARNE_JUNTA ? [p] : (p.presentaciones || []).filter(pr => pr.activo !== false).map(pr => ({
    ...p, clave: `${p.id}-${pr.id}`, nombre: pr.nombre, nombreVisual: pr.nombre, esCorte: true, presentaciones: [pr]
  }))));
}

/** Estado de la carnicería (forma de trabajar, medias reses y cortes). Los negocios sin carne no consultan nada. */
export function useCarniceria() {
  const activa = useEsCarniceria();
  const [datos, setDatos] = useState(null), [error, setError] = useState('');
  const cargar = () => apiFetch('/carniceria').then(r => { setDatos(r.resultado); setError(''); return r.resultado; }).catch(e => setError(e.message));
  useEffect(() => { if (activa) cargar(); }, [activa]);
  return { activa, datos, error, cargar, colgadas: (datos?.reses || []).filter(r => r.estado === 'colgada' && Number(r.resto) > 0) };
}

/** "12,5" o "12.5" kilos → "12.5" (el punto es decimal: 1.250 es un kilo y cuarto). */
export const leerKilos = t => String(t ?? '').trim().replace(',', '.');
/** "$ 500.000" o "500000,50" → "500000" / "500000.50" (el punto separa miles). */
export const leerPlata = t => String(t ?? '').replace(/[$\s.]/g, '').replace(',', '.');
export const enKilos = n => `${Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`;
/** Medias reses donde ese corte todavía está sin sacar. */
export const dondeHay = (colgadas, productoId) => colgadas.filter(r => !r.cortes.some(c => c.productoId === productoId));
export const nombreRes = r => `${r.nombre} ${r.numero}`;
