import React from 'react';
import { Banknote, X } from 'lucide-react';
import { money } from './ComercioUI';
import { BILLETES, sumarBillete } from '../services/vuelto';

/**
 * "Paga con" (opcional) para ventas en efectivo: importe escrito, billetes que se van sumando o "Importe justo".
 *  pago: { texto, justo }
 */
export default function PagoEfectivo({ pago, onCambiar, totalCentavos, titulo = 'Paga con' }) {
  const valor = pago.justo ? (totalCentavos / 100).toLocaleString('es-AR', { minimumFractionDigits: totalCentavos % 100 ? 2 : 0, useGrouping: 'always' }) : pago.texto;
  return (
    <div className="vc-efectivo">
      <div className="vc-efectivo-fila">
        <label htmlFor="vc-paga-con"><Banknote size={16} aria-hidden="true" /> {titulo}</label>
        <span className="vc-efectivo-campo">
          <input
            id="vc-paga-con"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Opcional"
            value={valor}
            onChange={e => onCambiar({ texto: e.target.value, justo: false })}
          />
          {valor !== '' && (
            <button type="button" aria-label="Borrar lo que paga" onClick={() => onCambiar({ texto: '', justo: false })}><X size={15} /></button>
          )}
        </span>
        <button type="button" className={`vc-efectivo-justo${pago.justo ? ' activo' : ''}`} aria-pressed={pago.justo} onClick={() => onCambiar({ texto: '', justo: true })}>
          Importe justo
        </button>
      </div>
      <div className="vc-billetes" role="group" aria-label="Billetes que entrega el cliente (se van sumando)">
        {BILLETES.map(b => (
          <button
            type="button"
            key={b}
            aria-label={`Sumar un billete de $${b.toLocaleString('es-AR', { useGrouping: 'always' })}`}
            title="Cada toque suma un billete"
            onClick={() => onCambiar({ texto: sumarBillete(pago.justo ? '' : pago.texto, b), justo: false })}
          >
            ${b.toLocaleString('es-AR', { useGrouping: 'always' })}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Vuelto (o cuánto falta), en grande. Va junto al total, siempre a la vista. resultado: lo que devuelve calcularVuelto. */
export function VueltoEfectivo({ resultado: { entregado, alcanza, vuelto, falta, invalido } }) {
  if (invalido) return <p className="vc-vuelto vc-vuelto-falta" role="alert"><span>En “Paga con” escribí un importe válido. Ej.: 10.000</span></p>;
  if (entregado === null) return null;
  return alcanza
    ? <p className="vc-vuelto" role="status"><span>Vuelto</span><strong>{money(vuelto / 100)}</strong></p>
    : <p className="vc-vuelto vc-vuelto-falta" role="alert"><span>Faltan</span><strong>{money(falta / 100)}</strong></p>;
}
