import React, { useState } from 'react';
import { Check, CheckCircle2, Pencil, Search, X } from 'lucide-react';
import ImagenProducto from '../ImagenProducto';
import { buscarProductos } from '../../services/cargaRapida';
import { pesos } from '../../services/mensajesFaciles';

const num = n => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 });
const resuelta = f => ['listo', 'nuevo', 'excluido'].includes(f.estado);

/**
 * Factura o remito leído con la IA, en modo fácil: un renglón por vez, grande, para decir Sí o Corregir.
 * Usa las mismas filas y decisiones de la carga rápida; nada entra al stock hasta el último botón.
 *  esLista: lista de precios (los que se reconocieron solos no se preguntan: se revisan después en la lista de precios).
 *  final: lo que se muestra cuando ya se contestaron todos.
 */
export default function RemitoFacil({ filas, precios, esLista, busy, productos, onDecidir, onDeshacer, onVincular, onElegirProducto, final }) {
  const [vistos, setVistos] = useState({});
  const [abierto, setAbierto] = useState(null); // renglón que se vuelve a mirar
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [busca, setBusca] = useState('');
  const mias = filas.map((f, i) => ({ f, precios: precios[i], i })).filter(x => x.f.estado !== 'noTenes');
  const visto = f => resuelta(f) && (vistos[f.id] || (esLista && f.estado === 'listo'));
  const actual = mias.find(x => x.f.id === abierto) || mias.find(x => !visto(x.f));
  const hechos = mias.filter(x => visto(x.f) && x !== actual);
  const pasar = id => { setVistos(v => ({ ...v, [id]: true })); setAbierto(null); setCorrigiendo(false); setBusca(''); window.scrollTo(0, 0); };

  function si(f) {
    if (f.estado === 'dudoso') onVincular(f, f.sugerencia.producto, f.sugerencia.presentacion);
    else if (f.estado === 'revisar') onDecidir(f.id, { aceptado: true, ...(f.producto && !f.decision?.accion ? { accion: 'vincular', productoId: f.producto.id, presentacionId: f.presentacion.id } : {}) });
    pasar(f.id);
  }

  const tarjeta = actual && (() => {
    const { f } = actual, s = f.sugerencia, producto = f.producto || s?.producto, pr = f.presentacion || s?.presentacion;
    const puedeSi = resuelta(f) ? f.estado !== 'excluido' : f.estado === 'dudoso' ? !!s : (f.producto || f.costoRaro) && !f.bloqueante && !f.repetido && (f.cantidad > 0 || esLista) && f.costo > 0;
    const cambios = (actual.precios?.presentaciones || []).filter(p => p.cambia || f.estado === 'nuevo');
    return (
      <section className="mf-tarjeta lm-guiado" aria-label={`Renglón ${mias.indexOf(actual) + 1}`}>
        <p className="mf-paso">Producto {mias.indexOf(actual) + 1} de {mias.length}</p>
        <ImagenProducto src={producto?.imagen} alt="" className="mf-foto-producto" />
        <h2>{producto?.nombre || f.alta?.datos?.nombre || f.descripcion}</h2>
        {producto && f.descripcion && <p>En el papel dice: “{f.descripcion}”</p>}
        {f.estado === 'nuevo' && <p>Es un producto nuevo: se carga solo al terminar.</p>}
        {f.estado === 'dudoso' && !s && <p className="mf-aviso">No lo encontré entre tus productos.</p>}
        {f.estado === 'revisar' && f.motivo && <p className="mf-aviso">Fijate bien: {f.motivo}</p>}
        <dl className="mf-datos">
          {!esLista && <div><dt>Llegaron</dt><dd>{num(f.cantidad)}{pr ? ` × ${pr.nombre}` : ''}</dd></div>}
          <div><dt>Costo</dt><dd>{pesos(f.costo)}{f.costoCompraAnt != null && Math.abs(f.costoCompraAnt - f.costo) > 0.01 ? ` (antes ${pesos(f.costoCompraAnt)})` : ''}</dd></div>
          {cambios.map(p => <div key={p.id}><dt>Precio de venta ({p.nombre})</dt><dd>{pesos(p.precio)}{f.estado !== 'nuevo' && ` (antes ${pesos(p.actual)})`}</dd></div>)}
        </dl>
        {corrigiendo ? (
          <div className="mf-corregir">
            {!esLista && <label className="mf-campo">¿Cuántos llegaron?<input inputMode="decimal" value={f.decision?.cantidad ?? num(f.cantidad)} onChange={e => onDecidir(f.id, { cantidad: e.target.value })} /></label>}
            {!esLista && <label className="mf-campo">¿Cuánto costó cada uno?<input inputMode="decimal" value={f.decision?.costo ?? num(f.costo)} onChange={e => onDecidir(f.id, { costo: e.target.value })} /></label>}
            <label className="mf-campo">¿Es otro producto? Escribí el nombre<input value={busca} onChange={e => setBusca(e.target.value)} /></label>
            <div className="mf-botones">{buscarProductos(productos, busca).map(p => <button key={p.id} type="button" className="mf-btn" onClick={() => { onElegirProducto(f, p); setBusca(''); }}><Search size={24} aria-hidden="true" /> {p.nombre}</button>)}</div>
            <button type="button" className="mf-btn mf-btn-principal" onClick={() => setCorrigiendo(false)}><Check size={26} aria-hidden="true" /> Listo, ya lo corregí</button>
          </div>
        ) : <>
          {puedeSi && <p className="mf-pregunta">¿Está bien?</p>}
          <div className="mf-botones">
            {puedeSi && <button type="button" className="mf-btn mf-btn-principal" disabled={busy} onClick={() => si(f)}><CheckCircle2 size={26} aria-hidden="true" /> Sí</button>}
            {f.estado === 'excluido'
              ? <button type="button" className="mf-btn mf-btn-principal" onClick={() => { onDeshacer(f.id); }}>Volver a incluirlo</button>
              : <button type="button" className="mf-btn" disabled={busy} onClick={() => setCorrigiendo(true)}><Pencil size={26} aria-hidden="true" /> Corregir</button>}
            {f.puedeNuevo && f.estado !== 'nuevo' && <button type="button" className="mf-btn" disabled={busy} onClick={() => { onDecidir(f.id, { accion: 'nuevo', tipo: 'auto' }); }}>Es un producto nuevo</button>}
            <button type="button" className="mf-btn" disabled={busy} onClick={() => { onDecidir(f.id, { accion: 'excluir' }); pasar(f.id); }}><X size={26} aria-hidden="true" /> {esLista ? 'No lo vendo' : 'No cargarlo'}</button>
          </div>
        </>}
      </section>
    );
  })();

  return (
    <div className="rf">
      {tarjeta || final}
      {hechos.length > 0 && (
        <section className="lm-lista" aria-label="Lo que ya revisaste">
          <h2>{esLista ? 'Reconocidos' : 'Ya revisaste'} ({hechos.length} de {mias.length})</h2>
          <ul>
            {hechos.map(({ f }) => (
              <li key={f.id}>
                <ImagenProducto src={f.producto?.imagen} className="lm-foto-chica" alternativa={<span className="lm-foto-chica" aria-hidden="true" />} />
                <strong className="lm-nombre">{f.producto?.nombre || f.descripcion}</strong>
                <p className="lm-datos">{f.estado === 'excluido' ? 'No se carga' : `${esLista ? '' : `${num(f.cantidad)} × `}costo ${pesos(f.costo)}`}</p>
                <strong className="lm-total-linea">{f.estado === 'excluido' || esLista ? '' : pesos(f.cantidad * f.costo)}</strong>
                <div className="lm-acciones"><button type="button" className="mf-btn" disabled={busy} aria-label={`Corregir ${f.producto?.nombre || f.descripcion}`} onClick={() => { setVistos(v => ({ ...v, [f.id]: false })); setAbierto(f.id); setCorrigiendo(f.estado !== 'excluido'); window.scrollTo(0, 0); }}><Pencil size={24} aria-hidden="true" /> Corregir</button></div>
              </li>
            ))}
          </ul>
          {!esLista && <div className="lm-pie"><p><span>Total</span> <strong>{pesos(hechos.reduce((t, { f }) => t + (f.estado === 'excluido' ? 0 : f.cantidad * f.costo), 0))}</strong></p></div>}
        </section>
      )}
    </div>
  );
}
