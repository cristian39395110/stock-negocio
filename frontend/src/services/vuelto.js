// Cuentas del cobro en efectivo, en centavos. Es solo una ayuda para el mostrador:
// lo que entregó el cliente no se manda al servidor (en la caja entra el total de la venta).

export const BILLETES = [500, 1000, 2000, 10000, 20000];

/** "10.000", "10000", "10.000,50" o "10000.5" → centavos. Vacío → null. Si no es un importe → NaN. */
export function leerImporte(texto) {
  const s = String(texto ?? '').replace(/[$\s]/g, '');
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{0,2})?$/.test(s)) return Math.round(Number(s.replace(/\./g, '').replace(',', '.')) * 100);
  if (/^\d+([.,]\d{0,2})?$/.test(s)) return Math.round(Number(s.replace(',', '.')) * 100);
  return NaN;
}

/**
 * Resultado de "Paga con". justo: el cliente paga exactamente el total (sigue al total si cambia el carrito).
 * alcanza es true también cuando no se cargó nada: el dato es opcional.
 */
export function calcularVuelto({ texto, justo = false, totalCentavos }) {
  const entregado = justo ? totalCentavos : leerImporte(texto);
  if (entregado === null) return { entregado: null, alcanza: true, vuelto: 0, falta: 0, invalido: false };
  if (!Number.isFinite(entregado)) return { entregado: null, alcanza: false, vuelto: 0, falta: 0, invalido: true };
  const diferencia = entregado - totalCentavos;
  return { entregado, alcanza: diferencia >= 0, vuelto: Math.max(0, diferencia), falta: Math.max(0, -diferencia), invalido: false };
}

/** Suma un billete a lo que ya estaba escrito y devuelve el texto para el campo ("12.000"). */
export function sumarBillete(texto, billete) {
  const previo = leerImporte(texto);
  const centavos = (Number.isFinite(previo) ? previo : 0) + billete * 100;
  return (centavos / 100).toLocaleString('es-AR', { minimumFractionDigits: centavos % 100 ? 2 : 0, maximumFractionDigits: 2, useGrouping: 'always' });
}
