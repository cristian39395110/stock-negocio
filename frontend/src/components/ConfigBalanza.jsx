import React, { useState } from 'react';
import { Scale } from 'lucide-react';
import { BALANZA_POR_DEFECTO, configBalanza, guardarConfigBalanza, leerEtiqueta } from '../services/balanza';

/**
 * Formato de la etiqueta que imprime la balanza (se guarda en este dispositivo).
 * Incluye una prueba: escanear o escribir una etiqueta y ver qué entiende el sistema.
 */
export default function ConfigBalanza({ usuario }) {
  const [c, setC] = useState(() => configBalanza(usuario));
  const [prueba, setPrueba] = useState('');
  const [guardado, setGuardado] = useState(false);
  const cambiar = (campo, valor) => { setC(actual => ({ ...actual, [campo]: valor })); setGuardado(false); };
  const lectura = prueba.trim() ? leerEtiqueta(prueba.trim(), c) : null;
  const digitosValor = 10 - Number(c.digitosPlu || 5);

  return (
    <div className="vc-balanza">
      <strong><Scale size={16} /> Balanza con etiqueta (fiambre, verdura, carne)</strong>
      <small className="muted">
        La balanza imprime un código que empieza con 2. Al escanearlo, el sistema busca el producto por su
        "Código de la balanza" y lo agrega con el peso o el importe de la etiqueta. Mirá en el manual de tu balanza
        cómo arma el código, o probá con una etiqueta abajo.
      </small>
      <label className="check-field"><input type="checkbox" checked={c.activa} onChange={e => cambiar('activa', e.target.checked)} /> Leer etiquetas de balanza</label>
      <div className="vc-balanza-campos">
        <label>Empiezan con<input value={c.prefijos} onChange={e => cambiar('prefijos', e.target.value)} placeholder="20-29" /></label>
        <label>Dígitos del número de producto
          <select value={c.digitosPlu} onChange={e => cambiar('digitosPlu', Number(e.target.value))}>
            {[4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>La etiqueta trae
          <select value={c.contenido} onChange={e => cambiar('contenido', e.target.value)}>
            <option value="peso">El peso (en gramos)</option>
            <option value="precio">El importe a cobrar</option>
          </select>
        </label>
        {c.contenido === 'precio' && (
          <label>Decimales del importe
            <select value={c.decimales} onChange={e => cambiar('decimales', Number(e.target.value))}>
              {[0, 1, 2].map(n => <option key={n} value={n}>{n === 0 ? 'Sin centavos' : `${n}`}</option>)}
            </select>
          </label>
        )}
      </div>
      <small className="muted">Formato: 2 dígitos de inicio + {c.digitosPlu} del producto + {digitosValor} de {c.contenido === 'peso' ? 'peso' : 'importe'} + 1 de control.</small>
      <label>Probar con una etiqueta<input inputMode="numeric" value={prueba} onChange={e => setPrueba(e.target.value.replace(/\D/g, '').slice(0, 13))} placeholder="Escaneá o escribí los 13 números" /></label>
      {prueba.trim() && (
        <small className={lectura ? 'vc-balanza-ok' : 'vc-balanza-mal'} role="status">
          {lectura
            ? `Producto N.º ${lectura.plu} · ${lectura.gramos !== undefined ? `${lectura.gramos} g` : `$ ${lectura.importe.toLocaleString('es-AR')}`}`
            : prueba.trim().length === 13 ? 'Con este formato no se reconoce como etiqueta de balanza (revisá el inicio o el dígito de control).' : 'Faltan números: son 13.'}
        </small>
      )}
      <div className="toolbar">
        <button type="button" className="btn btn-secondary" onClick={() => { setC({ ...BALANZA_POR_DEFECTO }); setGuardado(false); }}>Valores comunes</button>
        <button type="button" className="btn btn-primary" onClick={() => { guardarConfigBalanza(usuario, c); setGuardado(true); }}>Guardar</button>
        {guardado && <span className="vc-balanza-ok">Guardado en este dispositivo.</span>}
      </div>
    </div>
  );
}
