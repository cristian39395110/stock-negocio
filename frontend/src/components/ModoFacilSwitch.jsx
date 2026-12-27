import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/** Interruptor "Modo fácil - letra grande": cada usuario lo cambia para sí mismo y queda guardado en su usuario. */
export default function ModoFacilSwitch() {
  const { modoFacil, cambiarModoFacil } = useAuth();
  const navigate = useNavigate();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  async function cambiar() {
    setGuardando(true); setError('');
    try { await cambiarModoFacil(!modoFacil); navigate(modoFacil ? '/productos' : '/inicio'); }
    catch { setError('No se pudo cambiar. Fijate si anda internet.'); }
    finally { setGuardando(false); }
  }
  return (
    <div className="mf-switch-caja">
      <button type="button" role="switch" aria-checked={modoFacil} className={`mf-switch${modoFacil ? ' activo' : ''}`} disabled={guardando} onClick={cambiar}>
        <span className="mf-switch-perilla" aria-hidden="true" /> <span>Modo fácil - letra grande</span>
      </button>
      {error && <span role="alert" className="mf-switch-error">{error}</span>}
    </div>
  );
}
