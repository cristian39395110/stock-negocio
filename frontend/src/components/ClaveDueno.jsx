import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { apiFetch } from '../services/api';

// Campo de texto tapado con puntos en lugar de type="password": así el navegador no ofrece guardar
// la clave del dueño en la máquina del vendedor.
const TAPADO = typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc');

/**
 * El vendedor pide permiso y el dueño escribe su clave. No la guarda en ningún lado: el servidor la comprueba
 * y devuelve un permiso de 15 minutos para esa sola acción.
 *  accion/datos: lo que se autoriza (ver backend/src/services/autorizacionService.js)
 *  onAutorizado({ permiso, autorizadoPor }): si devuelve una promesa que falla, el error se muestra acá.
 */
export default function ClaveDueno({ titulo, detalle, accion, datos, onAutorizado, onCerrar }) {
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const campo = useRef(null);
  useEffect(() => { campo.current?.focus(); }, []);

  async function autorizar() {
    if (busy || !clave) return;
    setBusy(true); setError('');
    try {
      if (navigator.onLine === false) throw new Error('Sin internet no se puede comprobar la clave del dueño. Probá cuando vuelva la conexión.');
      const r = await apiFetch('/autorizaciones', { method: 'POST', body: JSON.stringify({ clave, accion, datos }) });
      await onAutorizado({ permiso: r.permiso, autorizadoPor: r.autorizadoPor });
    } catch (e) {
      setError(e.message || 'No se pudo comprobar la clave.');
      setClave('');
      setBusy(false);
      campo.current?.focus();
    }
  }

  return (
    <div className="cd-fondo" role="dialog" aria-modal="true" aria-label="Clave del dueño" onKeyDown={e => { if (e.key === 'Escape' && !busy) onCerrar(); }}>
      <div className="cd-caja">
        <div className="cd-titulo"><h3><KeyRound size={22} aria-hidden="true" /> {titulo}</h3></div>
        {detalle && <p>{detalle}</p>}
        <label>
          El dueño escribe su clave
          <input
            ref={campo} type={TAPADO ? 'text' : 'password'} className="cd-clave" aria-label="Clave del dueño"
            autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} data-lpignore="true" data-1p-ignore="true"
            maxLength={200} value={clave} onChange={e => setClave(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); autorizar(); } }}
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="cd-nota">Es la misma con la que entra al sistema. Queda anotado quién lo pidió y quién lo autorizó.</p>
        <div className="cd-botones">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCerrar}><X size={18} aria-hidden="true" /> Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={busy || !clave} onClick={autorizar}><KeyRound size={18} aria-hidden="true" /> {busy ? 'Comprobando…' : 'Autorizar'}</button>
        </div>
      </div>
    </div>
  );
}
