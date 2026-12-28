// Textos cortos y claros. pesos: "$ 700" (con centavos solo si los tiene); en modo fácil, "$700".
// AuthContext avisa si el usuario está en modo fácil: así todos los importes de la pantalla salen iguales.
let facil = false;
export const usarImportesFaciles = v => { facil = v; };
export const importesFaciles = () => facil;
export const pesos = v => {
  const n = Math.round(Number(v || 0) * 100) / 100;
  const d = Number.isInteger(n) ? 0 : 2;
  return `${n < 0 ? '-' : ''}$${facil ? '' : '\u00a0'}${Math.abs(n).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' })}`;
};

// "Queda 1 unidad", "Quedan 31 unidades", "Quedan 2,5 kg".
export function textoQuedan(p) {
  const n = Number(p.stock), u = p.unidadBase || '';
  if (!(n > 0)) return 'No queda ninguno';
  if (p.esCorte) return `Quedan ${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg de carne en total`;
  const plural = n === 1 ? u : { unidad: 'unidades', litro: 'litros', metro: 'metros' }[u] || u;
  return `${n === 1 ? 'Queda' : 'Quedan'} ${n.toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${plural}`.trim();
}

// Errores del servidor en palabras simples, que digan qué hacer. Los que ya son claros quedan igual.
const TRADUCCIONES = [
  [/failed to fetch|networkerror|load failed|error en la petición/i, 'No hay conexión con el sistema. Fijate si anda internet y probá de nuevo.'],
  [/^Stock insuficiente|suficientes envases cerrados/i, 'No alcanza lo que hay de ese producto. Bajá la cantidad y probá de nuevo.'],
  [/precios cambiaron/i, 'Cambió un precio mientras vendías. Mirá el total de nuevo y volvé a confirmar.'],
  [/cotización actualizada/i, 'Esperá un segundo a que termine la cuenta y tocá de nuevo.'],
  [/abrir la caja/i, 'La caja está cerrada. Abrila desde “Caja” y después volvé: lo que cargaste no se pierde.'],
  [/caja cerrada/i, 'Esa venta es de una caja que ya se cerró. No se puede cambiar: hablalo con el dueño.'],
  [/identificador de venta|detalle de venta inválido|(ajeno|ajena) o in/i, 'Algo quedó viejo en la pantalla. Sacá el producto, ponelo de nuevo y probá otra vez.'],
  [/cantidad inválida/i, 'Falta poner bien una cantidad. Tiene que ser un número mayor que cero.'],
  [/descuento superior/i, 'El descuento es más grande que el total. Poné uno más chico.']
];
export function mensajeFacil(texto) {
  if (!texto) return '';
  return TRADUCCIONES.find(([patron]) => patron.test(texto))?.[1] || texto;
}
