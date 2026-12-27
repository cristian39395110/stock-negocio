import React from 'react';
import { HelpCircle } from 'lucide-react';
import '../styles/listaPrecios.css';

const sin = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const ejemplos = (muestra, col) => muestra.map(f => f?.[col]).filter(v => v !== null && v !== undefined && String(v).trim()).slice(0, 3).map(v => String(v).slice(0, 40));

/**
 * Columnas del Excel que el título solo no aclara:
 *  - "Precio" a secas: ¿es lo que le cuesta o a lo que vende?
 *  - dos columnas para lo mismo (dos precios de costo, dos nombres) o ninguna para el nombre: ¿cuál es?
 */
export function columnasDudosas(columnas, muestra, mapeo) {
  const dudas = columnas
    .filter(c => mapeo[c] === 'precioVenta' && !/vent|publ/.test(sin(c)) && ejemplos(muestra, c).length)
    .map(c => ({ tipo: 'precio', columnas: [c] }));
  for (const [campo, titulo] of [['nombre', '¿Cuál es el nombre del producto?'], ['costo', '¿Cuál es el precio que pagás vos?'], ['codigo', '¿Cuál es el código de barras?']]) {
    let opciones = columnas.filter(c => mapeo[c] === campo && ejemplos(muestra, c).length);
    if (campo === 'nombre' && !opciones.length) opciones = columnas.filter(c => ejemplos(muestra, c).some(v => /[a-záéíóúñ]{3}/i.test(v)));
    else if (opciones.length < 2) opciones = [];
    if (opciones.length) dudas.push({ tipo: 'cual', campo, titulo, columnas: opciones });
  }
  return dudas;
}

export function ColumnasDudosas({ dudas, muestra, onContestar }) {
  const duda = dudas[0];
  if (!duda) return null;
  const [col] = duda.columnas;
  return (
    <section className="pc" aria-label="Pregunta sobre el archivo">
      <h3><HelpCircle size={24} aria-hidden="true" /> {duda.tipo === 'precio' ? `¿Qué es la columna “${col}”?` : duda.titulo}</h3>
      <p>No me queda claro y prefiero preguntarte antes que equivocarme.{duda.tipo === 'precio' && ` Dice, por ejemplo: ${ejemplos(muestra, col).join(' · ')}.`}</p>
      <div className="pc-opciones">
        {duda.tipo === 'precio' ? <>
          <button type="button" onClick={() => onContestar(duda, col, 'costo')}><strong>Lo que me cuesta a mí</strong><span>El precio del proveedor</span></button>
          <button type="button" onClick={() => onContestar(duda, col, 'precioVenta')}><strong>El precio al que vendo</strong><span>Lo que paga mi cliente</span></button>
          <button type="button" className="pc-ninguna" onClick={() => onContestar(duda, col, 'ignorar')}><strong>No usarla</strong></button>
        </> : <>
          {duda.columnas.map(c => <button type="button" key={c} onClick={() => onContestar(duda, c)}><strong>“{c}”</strong><span>Por ejemplo: {ejemplos(muestra, c).join(' · ')}</span></button>)}
        </>}
      </div>
    </section>
  );
}
