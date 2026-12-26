import React, { useState } from 'react';
import '../styles/promotores.css';

// Ranking de promotores: cuenta negocios que pagaron la primera cuota.
// Lo ven los promotores (con su fila resaltada) y el superadmin.
const MEDALLAS = { 1: '🥇', 2: '🥈', 3: '🥉' };
const nombreMes = d => new Date(d || Date.now()).toLocaleDateString('es-AR', { month: 'long', timeZone: 'America/Argentina/Buenos_Aires' });

export default function RankingPromotores({ ranking, meta = 0, miId = null }) {
  const [vista, setVista] = useState('mes');
  const filas = (vista === 'mes' ? ranking?.mes : ranking?.historial) || [];
  const tope = Math.max(vista === 'mes' ? meta : 0, ...filas.map(f => f.cantidad), 1);
  return <section className="prm-ranking" aria-label="Ranking de promotores">
    <div className="prm-ranking-cabecera">
      <h2>Ranking</h2>
      <div className="prm-pestanas" role="tablist">
        <button type="button" role="tab" aria-selected={vista === 'mes'} onClick={() => setVista('mes')}>Este mes</button>
        <button type="button" role="tab" aria-selected={vista === 'historial'} onClick={() => setVista('historial')}>Historial</button>
      </div>
    </div>
    <p className="prm-ayuda">{vista === 'mes' ? `Negocios que pagaron su primera cuota en ${nombreMes(ranking?.desde)}.` : 'Todos los negocios que pagaron su primera cuota, desde siempre.'}{vista === 'mes' && meta > 0 && <> Meta del mes: <strong>{meta} {meta === 1 ? 'negocio' : 'negocios'}</strong>.</>}</p>
    {filas.length ? <ol className="prm-ranking-lista">
      {filas.map(f => {
        const yo = miId && f.promotorId === miId;
        const llego = vista === 'mes' && meta > 0 && f.cantidad >= meta;
        return <li key={f.promotorId} className={`${yo ? 'prm-yo' : ''}${!f.activo ? ' prm-pausado' : ''}`}>
          <span className="prm-puesto" aria-label={`Puesto ${f.puesto}`}>{MEDALLAS[f.puesto] && f.cantidad > 0 ? MEDALLAS[f.puesto] : `${f.puesto}.º`}</span>
          <span className="prm-ranking-nombre">{f.nombre}{yo && <small> (vos)</small>}{!f.activo && <small> (pausado)</small>}</span>
          <span className="prm-barra" aria-hidden="true"><i style={{ width: `${Math.round(f.cantidad / tope * 100)}%` }} className={llego ? 'prm-barra-meta' : ''} /></span>
          <strong className="prm-cantidad">{f.cantidad}{llego && ' ✓'}</strong>
        </li>;
      })}
    </ol> : <p className="prm-vacio">Todavía no hay promotores en el ranking.</p>}
  </section>;
}
