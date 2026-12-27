import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { pesos } from '../services/mensajesFaciles';
import '../styles/listaPrecios.css';

const MUCHO = 30;
const pct = (antes, ahora) => (antes > 0 ? (ahora / antes - 1) * 100 : null);
const textoPct = v => (v === null ? 'nuevo' : Math.abs(v) < 0.05 ? 'igual' : `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`);

/**
 * Último paso antes de cambiar precios: "Antes", "Ahora" y la diferencia de cada uno, con una casilla por producto.
 *  filas: [{ id, nombre, nota?, precios: [{ id, nombre, antes, ahora }] }]
 *  onAplicar(ids): solo los que quedaron marcados.
 */
export default function ListaPrecios({ titulo = 'Mirá los precios antes de aplicar', filas, busy, error, onAplicar, onVolver }) {
  const [sacados, setSacados] = useState(() => new Set());
  const datos = filas.map(f => ({ ...f, mucho: f.precios.some(p => (pct(p.antes, p.ahora) ?? 0) > MUCHO) }))
    .sort((a, b) => b.mucho - a.mucho);
  const elegidos = datos.filter(f => !sacados.has(f.id));
  const muchos = datos.filter(f => f.mucho).length;
  const alternar = id => setSacados(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <section className="lp" aria-label="Precios que van a cambiar">
      <h3>{titulo}</h3>
      <p>Todavía no se cambió nada. Sacá la marca del producto que no quieras tocar.</p>
      {muchos > 0 && <p className="lp-alerta" role="status"><AlertTriangle size={20} aria-hidden="true" /> {muchos === 1 ? 'Hay 1 producto que sube' : `Hay ${muchos} productos que suben`} más del {MUCHO} %. Están primeros: fijate si están bien.</p>}
      <label className="lp-todos"><input type="checkbox" checked={!sacados.size} onChange={e => setSacados(e.target.checked ? new Set() : new Set(filas.map(f => f.id)))} /> Marcar todos</label>
      <ul className="lp-lista">
        {datos.map(f => (
          <li key={f.id} className={`${sacados.has(f.id) ? 'lp-sacado' : ''}${f.mucho ? ' lp-mucho' : ''}`}>
            <label className="lp-nombre">
              <input type="checkbox" aria-label={`Cambiar ${f.nombre}`} checked={!sacados.has(f.id)} onChange={() => alternar(f.id)} />
              <strong>{f.nombre}</strong>
            </label>
            {f.precios.map(p => {
              const v = pct(p.antes, p.ahora);
              return (
                <div key={p.id} className="lp-precio">
                  <span className="lp-pres">{p.nombre}</span>
                  <span>Antes <b>{pesos(p.antes)}</b></span>
                  <span>Ahora <b className="lp-ahora">{pesos(p.ahora)}</b></span>
                  <span className={`lp-pct${v > MUCHO ? ' lp-pct-mucho' : v < -0.05 ? ' lp-pct-baja' : ''}`}>{v > MUCHO && <AlertTriangle size={16} aria-hidden="true" />}{textoPct(v)}</span>
                </div>
              );
            })}
            {f.nota && <p className="lp-nota">{f.nota}</p>}
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="lp-pie">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onVolver}>Volver</button>
        <button type="button" className="btn btn-primary lp-aplicar" disabled={busy || !elegidos.length} onClick={() => onAplicar(elegidos.map(f => f.id))}>
          <CheckCircle2 size={22} aria-hidden="true" /> {busy ? 'Guardando…' : `Aplicar a ${elegidos.length} producto${elegidos.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </section>
  );
}
