import { money } from '../components/ComercioUI';
import { formatoCantidad, tipoUnidad } from './ventaFraccionada';

export const NOMBRE_MEDIO = { efectivo: 'Efectivo', transferencia: 'Transferencia', debito: 'Débito', credito: 'Crédito', mercado_pago: 'Mercado Pago', mixto: 'Mixto', fiado: 'Fiado' };

/** "400 g × $1.500/kg" para fraccionados; "2 × Bolsa 15 kg" para el resto. */
export function textoLinea(d) {
  const unidad = d.unidadVenta;
  const factor = Number(d.factorConversion || 1);
  const cantidad = Number(d.cantidad);
  const precio = Number(d.precioUnitario);
  if (tipoUnidad(unidad) !== 'otra' && factor === 1 && !Number.isInteger(cantidad)) {
    return `${formatoCantidad(d.cantidadBase ?? cantidad, unidad)} × ${money(precio)}/${tipoUnidad(unidad) === 'kg' ? 'kg' : 'L'}`;
  }
  return `${cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} × ${d.nombrePresentacion || 'unidad'} (${money(precio)} c/u)`;
}

export const precioModificado = d => /^Precio modificado manualmente/.test(d.descripcionPromocion || '');

/** Ticket de una venta del historial (tal como la devuelve el servidor). */
export function ticketDeVenta(v, negocio) {
  return {
    negocio,
    numero: v.id,
    fecha: v.createdAt,
    vendedor: v.vendedor?.nombre,
    lineas: (v.detalles || []).map(d => ({
      nombre: d.nombreProducto,
      detalle: textoLinea(d),
      promo: precioModificado(d) ? null : d.descripcionPromocion,
      total: d.totalVenta
    })),
    subtotal: v.subtotal,
    descuento: v.descuento,
    total: v.total,
    medio: v.medioPago,
    pagos: v.medioPago === 'mixto' && v.montoEfectivo != null ? { efectivo: v.montoEfectivo, transferencia: v.montoTransferencia } : null,
    anulada: v.estado === 'anulada'
  };
}

// Renglones del pie, iguales en el papel y en WhatsApp: [texto, importe, destacado].
function pie(t) {
  const filas = [];
  if (Number(t.descuento) > 0) filas.push(['Subtotal', money(t.subtotal)], ['Descuentos', `-${money(t.descuento)}`]);
  filas.push(['TOTAL', money(t.total), true]);
  if (t.pagos) filas.push(['Efectivo', money(t.pagos.efectivo)], ['Transferencia', money(t.pagos.transferencia)]);
  else filas.push([t.medio === 'fiado' ? 'Fiado a' : 'Forma de pago', t.medio === 'fiado' ? t.cliente || 'cuenta corriente' : NOMBRE_MEDIO[t.medio] || t.medio]);
  if (t.pagoCon != null) filas.push(['Pagó con', money(t.pagoCon)], ['Vuelto', money(t.vuelto)]);
  return filas;
}
const fechaTexto = f => new Date(f || Date.now()).toLocaleString('es-AR', { hourCycle: 'h23', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const numeroTexto = t => (t.numero ? `Venta #${t.numero}` : 'Venta sin internet');
const AVISO = 'Comprobante no válido como factura';

export function ticketTexto(t) {
  return [
    `*${t.negocio || 'Ticket de compra'}*`,
    `${numeroTexto(t)} · ${fechaTexto(t.fecha)}`,
    ...(t.anulada ? ['*ANULADA*'] : []),
    '',
    ...t.lineas.flatMap(l => [`• ${l.nombre}: ${money(l.total)}`, `   ${l.detalle}${l.promo ? ` · ${l.promo}` : ''}`]),
    '',
    ...pie(t).map(([a, b, fuerte]) => (fuerte ? `*${a}: ${b}*` : `${a}: ${b}`)),
    '',
    `¡Gracias por tu compra!`,
    `_${AVISO}_`
  ].join('\n');
}

/** Enlace de WhatsApp. Con teléfono va directo a ese chat; sin teléfono, WhatsApp pregunta a quién enviarlo. */
export function enlaceWhatsApp(t, telefono) {
  const digitos = String(telefono || '').replace(/\D/g, '');
  const destino = digitos.length < 10 ? '' : digitos.length === 10 ? `549${digitos}` : digitos;
  return `https://wa.me/${destino}?text=${encodeURIComponent(ticketTexto(t))}`;
}

const ESTILO = `
.tk-hoja { display: none; }
@media print {
  @page { margin: 3mm; }
  html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  body > *:not(.tk-hoja) { display: none !important; }
  .tk-hoja, .tk-hoja * { visibility: visible !important; }
  .tk-hoja { display: block; width: 100%; max-width: 74mm; color: #000; font: 12px/1.35 Arial, sans-serif; }
  .tk-hoja p { margin: 0; }
  .tk-centro { text-align: center; }
  .tk-negocio { font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
  .tk-anulada { margin: 4px 0 !important; border: 2px solid #000; font-size: 15px; font-weight: 700; }
  .tk-raya { border-top: 1px dashed #000; margin: 6px 0; }
  .tk-fila { display: flex; justify-content: space-between; gap: 8px; break-inside: avoid; }
  .tk-fila span:first-child { min-width: 0; overflow-wrap: anywhere; }
  .tk-fila span:last-child { flex: none; max-width: 60%; text-align: right; }
  .tk-detalle { font-size: 11px; margin-bottom: 4px !important; }
  .tk-fuerte { font-size: 17px; font-weight: 700; }
}`;

/**
 * Imprime el ticket (sirve para impresora de 58 u 80 mm y también para hoja común).
 * Se agrega al documento solo mientras se imprime y se oculta todo lo demás: no salen hojas en blanco.
 */
export function imprimirTicket(t) {
  document.querySelectorAll('.tk-hoja, .tk-estilo').forEach(e => e.remove());
  const crear = (clase, texto, padre) => {
    const e = document.createElement(clase === 'span' ? 'span' : 'p');
    if (clase !== 'span') e.className = clase;
    if (texto != null) e.textContent = texto;
    padre.appendChild(e);
    return e;
  };
  const hoja = document.createElement('div');
  hoja.className = 'tk-hoja';
  hoja.setAttribute('aria-hidden', 'true');
  const fila = (a, b, fuerte) => { const f = crear(`tk-fila${fuerte ? ' tk-fuerte' : ''}`, null, hoja); crear('span', a, f); crear('span', b, f); };

  crear('tk-centro tk-negocio', t.negocio || 'Ticket de compra', hoja);
  crear('tk-centro', `${numeroTexto(t)} · ${fechaTexto(t.fecha)}`, hoja);
  if (t.vendedor) crear('tk-centro', `Atendió: ${t.vendedor}`, hoja);
  if (t.anulada) crear('tk-centro tk-anulada', 'VENTA ANULADA', hoja);
  crear('tk-raya', null, hoja);
  for (const l of t.lineas) {
    fila(l.nombre, money(l.total));
    crear('tk-detalle', `${l.detalle}${l.promo ? ` · ${l.promo}` : ''}`, hoja);
  }
  crear('tk-raya', null, hoja);
  pie(t).forEach(([a, b, fuerte]) => fila(a, b, fuerte));
  crear('tk-raya', null, hoja);
  crear('tk-centro', '¡Gracias por tu compra!', hoja);
  crear('tk-centro tk-detalle', AVISO, hoja);

  const estilo = document.createElement('style');
  estilo.className = 'tk-estilo';
  estilo.textContent = ESTILO;
  document.head.appendChild(estilo);
  document.body.appendChild(hoja);
  window.addEventListener('afterprint', () => setTimeout(() => { hoja.remove(); estilo.remove(); }, 1000), { once: true });
  window.print();
}
