import React from 'react';
import { HelpCircle } from 'lucide-react';
import '../styles/listaPrecios.css';

const TITULOS = {
  descripcion: '¿Dónde está el nombre de los productos?',
  costoUnitario: '¿Cuál es el precio que pagás vos?',
  cantidad: '¿Dónde dice cuántos llegaron?'
};
const NINGUNA = { descripcion: 'Ninguna de estas', costoUnitario: 'Ninguna: no trae lo que pago', cantidad: 'No lo dice' };

/** La IA no está segura de una columna: se pregunta mostrando lo que hay escrito en cada una. */
export default function PreguntaColumna({ pregunta, busy, onElegir, onCancelar }) {
  return (
    <section className="pc" aria-label="Pregunta sobre el archivo">
      <h3><HelpCircle size={24} aria-hidden="true" /> {TITULOS[pregunta.campo]}</h3>
      <p>No estoy seguro y prefiero preguntarte antes que equivocarme.{pregunta.nombreHoja ? ` Es la hoja “${pregunta.nombreHoja}”.` : ''} Tocá la que corresponde:</p>
      <div className="pc-opciones">
        {pregunta.opciones.map(o => (
          <button type="button" key={o.columna} disabled={busy} onClick={() => onElegir(o.columna)}>
            <strong>{o.titulo ? `“${o.titulo}”` : `Columna ${o.columna}`}</strong>
            <span>Por ejemplo: {o.ejemplos.join(' · ')}</span>
          </button>
        ))}
        <button type="button" className="pc-ninguna" disabled={busy} onClick={() => onElegir('')}><strong>{NINGUNA[pregunta.campo]}</strong></button>
      </div>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancelar}>Cancelar y elegir otro archivo</button>
    </section>
  );
}
