import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { dondeHay, enKilos, leerKilos, nombreRes } from '../services/carniceria';
import { uuidVenta } from '../services/offline';
import '../styles/carniceria.css';

/** Se saca un corte de una media res colgada: se pesa y ya se puede vender. */
export default function SacarCorte({ colgadas, cortes, productoId = null, resId = null, onListo, onCerrar }) {
  const con = productoId ? dondeHay(colgadas, productoId) : [];
  const [res, setRes] = useState(resId || con[0]?.id || colgadas[0]?.id || '');
  const [corte, setCorte] = useState(productoId || ''), [kilos, setKilos] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const clave = useRef(uuidVenta()), elegida = colgadas.find(r => r.id === Number(res)), nombre = cortes.find(c => c.id === Number(corte))?.nombre;
  async function guardar(e) {
    e.preventDefault();
    if (busy) return;
    if (!corte) return setError('Elegí qué corte sacaste.');
    if (!(Number(leerKilos(kilos)) > 0)) return setError('Poné cuántos kilos pesó, por ejemplo 9,4.');
    setBusy(true); setError('');
    try {
      await apiFetch('/carniceria/cortes', { method: 'POST', body: JSON.stringify({ clave: clave.current, mediaResId: Number(res), productoId: Number(corte), kilos: leerKilos(kilos) }) });
      await onListo({ productoId: Number(corte), texto: `Entraron ${enKilos(leerKilos(kilos))} de ${nombre}. Ya se puede vender.` });
    } catch (x) { setError(x.message); setBusy(false); }
    return undefined;
  }
  return (
    <div className="cn-fondo" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onCerrar(); }}>
      <form className="cn-ventana" role="dialog" aria-modal="true" aria-label="Sacar un corte" onSubmit={guardar} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onCerrar(); }}>
        <header><h2>Sacar un corte</h2><button type="button" className="btn btn-secondary" aria-label="Cerrar" onClick={onCerrar}><X size={22} aria-hidden="true" /></button></header>
        {productoId && nombre && <p>No queda {nombre} para vender. Sacá de la que está colgada, pesá y seguí vendiendo.</p>}
        <label>¿De cuál?<select value={res} onChange={e => setRes(e.target.value)}>{colgadas.map(r => <option key={r.id} value={r.id}>{nombreRes(r)} (quedan {enKilos(r.resto)})</option>)}</select></label>
        <label>¿Qué corte?<select autoFocus={!productoId} value={corte} onChange={e => setCorte(e.target.value)}><option value="">Elegir…</option>{cortes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label>¿Cuántos kilos pesó?<input autoFocus={!!productoId} inputMode="decimal" autoComplete="off" placeholder="Ej.: 9,4" value={kilos} onChange={e => setKilos(e.target.value)} /></label>
        {elegida && <p className="muted">Hay {enKilos(elegida.resto)} colgados.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Listo, ya lo pesé'}</button>
      </form>
    </div>
  );
}
