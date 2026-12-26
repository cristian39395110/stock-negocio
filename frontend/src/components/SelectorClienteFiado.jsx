import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Search, UserPlus, WifiOff, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { actualizarClientesFiado, clientesFiadoGuardados, guardarPlazoOffline } from '../services/offline';
import { money } from './ComercioUI';
import '../styles/fiados.css';

const normalizar = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
// Fecha local 'AAAA-MM-DD' (hoy o dentro de N días).
export const fechaLocal = (dias = 0) => { const d = new Date(Date.now() + dias * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fechaTexto = f => f ? String(f).slice(0, 10).split('-').reverse().join('/') : '';
const nuevoVacio = () => ({ nombre: '', telefono: '', documento: '', limite: '', fechaLimitePago: fechaLocal(30) });

/** Reglas de corte del fiado para este cliente y esta compra. */
export function reglasFiado(cliente, total) {
  if (!cliente) return { vencido: false, pasaTope: false, baja: false, quedaria: 0 };
  const quedaria = Number(cliente.deuda || 0) + Number(total || 0);
  const limite = cliente.limite === null || cliente.limite === undefined ? null : Number(cliente.limite);
  return {
    quedaria,
    vencido: !!cliente.fechaLimitePago && String(cliente.fechaLimitePago).slice(0, 10) < fechaLocal(0),
    pasaTope: limite !== null && quedaria > limite + 0.001,
    baja: cliente.activo === false
  };
}
/**
 * ¿Está cortado el fiado para esta compra? (igual con o sin internet)
 * Plazo vencido → hay que extenderlo. Tope pasado → el vendedor o el dueño puede autorizar (queda anotado).
 */
// eslint-disable-next-line no-unused-vars
export function fiadoBloqueado(cliente, total, online, autorizado) {
  const r = reglasFiado(cliente, total);
  return r.vencido || (r.pasaTope && !autorizado);
}

/**
 * Al cobrar con "Fiado": buscar el cliente por nombre, teléfono o DNI (o darlo de alta en el momento).
 * Muestra lo que debe, su tope, su fecha de pago y en cuánto quedaría con esta compra.
 */
export default function SelectorClienteFiado({ usuario, cliente, onCambiar, total, online, version = 0, autorizado, onAutorizar }) {
  const [clientes, setClientes] = useState(null);
  const [guardadoEl, setGuardadoEl] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [alta, setAlta] = useState(null);
  const [plazo, setPlazo] = useState(null); // { fecha, motivo }
  const [guardando, setGuardando] = useState(false);
  const buscador = useRef(null);

  async function cargar() {
    if (online) {
      try {
        const r = await actualizarClientesFiado(usuario);
        setClientes(r.clientes || []); setGuardadoEl(null); setError('');
        return r.clientes || [];
      } catch (e) { setError(e.message); }
    }
    // Sin internet (o si falló la consulta): la última copia guardada en este dispositivo.
    const copia = clientesFiadoGuardados(usuario);
    setClientes(copia?.clientes || []);
    setGuardadoEl(copia?.guardadoEl || null);
    if (!online && !copia) setError('Sin internet y sin clientes guardados en este dispositivo: abrí Ventas una vez con conexión.');
    return copia?.clientes || [];
  }

  useEffect(() => { cargar(); }, [online, version]);
  // El cliente elegido se actualiza con la deuda recién leída.
  useEffect(() => {
    if (!cliente || !clientes) return;
    const actual = clientes.find(c => c.id === cliente.id);
    if (!actual) { if (online) onCambiar(null); }
    else if (actual.deuda !== cliente.deuda || actual.limite !== cliente.limite || actual.fechaLimitePago !== cliente.fechaLimitePago) onCambiar(actual);
  }, [clientes]);
  useEffect(() => { if (!cliente && !alta) buscador.current?.focus({ preventScroll: true }); }, [cliente, alta]);
  useEffect(() => { setPlazo(null); }, [cliente?.id]);

  async function guardarNuevo(e) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      const r = await apiFetch('/fiados', { method: 'POST', body: JSON.stringify(alta) });
      await cargar();
      onCambiar(r.cliente);
      setAlta(null); setQ('');
    } catch (err) { setError(err.message); }
    finally { setGuardando(false); }
  }

  async function extender(e) {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true); setError('');
    try {
      if (online) {
        const r = await apiFetch(`/fiados/${cliente.id}/plazo`, { method: 'POST', body: JSON.stringify(plazo) });
        setPlazo(null);
        onCambiar(r.cliente);
      } else {
        // Sin internet: queda guardada en el dispositivo y se sube sola cuando vuelve la conexión.
        guardarPlazoOffline(usuario, { clienteId: cliente.id, fecha: plazo.fecha, motivo: plazo.motivo });
        setPlazo(null);
        onCambiar({ ...cliente, fechaLimitePago: plazo.fecha, vencido: false });
      }
      await cargar();
    } catch (err) { setError(err.message); }
    finally { setGuardando(false); }
  }

  const sinConexion = !online && (
    <small className="fs-offline"><WifiOff size={13} /> Sin internet: datos guardados {guardadoEl ? `a las ${new Date(guardadoEl).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} del ${new Date(guardadoEl).toLocaleDateString('es-AR')}` : ''}. La deuda puede no estar al día.</small>
  );

  if (alta) {
    return (
      <form className="fs-caja fs-alta" onSubmit={guardarNuevo}>
        <div className="fs-titulo"><strong><UserPlus size={16} /> Nuevo cliente para fiar</strong><button type="button" className="fs-x" aria-label="Cancelar alta" onClick={() => { setAlta(null); setError(''); }}><X size={16} /></button></div>
        <input aria-label="Nombre del cliente" placeholder="Nombre y apellido *" required minLength={2} maxLength={120} value={alta.nombre} onChange={e => setAlta({ ...alta, nombre: e.target.value })} autoFocus />
        <div className="fs-fila">
          <input aria-label="Teléfono" placeholder="Teléfono" inputMode="tel" maxLength={40} value={alta.telefono} onChange={e => setAlta({ ...alta, telefono: e.target.value })} />
          <input aria-label="Documento" placeholder="DNI (opcional)" maxLength={30} value={alta.documento} onChange={e => setAlta({ ...alta, documento: e.target.value })} />
        </div>
        <div className="fs-fila">
          <input aria-label="Tope de deuda" placeholder="Tope (vacío = sin tope)" inputMode="decimal" value={alta.limite} onChange={e => setAlta({ ...alta, limite: e.target.value })} />
          <label className="fs-fecha">Paga hasta<input type="date" aria-label="Fecha de pago acordada" min={fechaLocal(0)} value={alta.fechaLimitePago} onChange={e => setAlta({ ...alta, fechaLimitePago: e.target.value })} /></label>
        </div>
        {error && <small className="fs-error" role="alert">{error}</small>}
        <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar y elegir'}</button>
      </form>
    );
  }

  if (cliente) {
    const r = reglasFiado(cliente, total);
    const limite = cliente.limite === null ? null : Number(cliente.limite);
    const cortado = fiadoBloqueado(cliente, total, online, autorizado);
    return (
      <div className={`fs-caja fs-elegido${cortado ? ' fs-pasa' : ''}`}>
        <div className="fs-titulo">
          <strong>{cliente.nombre}</strong>
          <button type="button" className="fs-cambiar" onClick={() => onCambiar(null)}>Cambiar</button>
        </div>
        {sinConexion}
        <div className="fs-numeros">
          <span>Debe {online ? 'hoy' : ''} <b>{money(cliente.deuda)}</b></span>
          <span>Queda debiendo <b>{money(r.quedaria)}</b></span>
          <span>Tope <b>{limite === null ? 'sin tope' : money(limite)}</b></span>
        </div>
        <small className={r.vencido ? 'fs-error' : 'fs-plazo'}>
          <CalendarClock size={14} /> {cliente.fechaLimitePago ? (r.vencido ? `El plazo de pago venció el ${fechaTexto(cliente.fechaLimitePago)}.` : `Paga hasta el ${fechaTexto(cliente.fechaLimitePago)}.`) : 'Sin fecha de pago.'}
        </small>
        {r.vencido && (plazo ? (
          <form className="fs-extender" onSubmit={extender}>
            <label className="fs-fecha">Nueva fecha<input type="date" required min={fechaLocal(0)} value={plazo.fecha} onChange={e => setPlazo({ ...plazo, fecha: e.target.value })} /></label>
            <input aria-label="Motivo de la extensión" placeholder="Motivo (ej: cobra el 5)" maxLength={200} value={plazo.motivo} onChange={e => setPlazo({ ...plazo, motivo: e.target.value })} />
            <div className="fs-fila">
              <button type="button" className="btn btn-secondary" onClick={() => setPlazo(null)} disabled={guardando}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Extender plazo'}</button>
            </div>
            <small className="muted">{online ? 'Queda anotado quién lo extendió y le aparece el aviso al dueño.' : 'Sin internet: se guarda en este dispositivo y se sube sola cuando vuelva la conexión (con aviso al dueño).'}</small>
          </form>
        ) : (
          <button type="button" className="fs-accion" onClick={() => setPlazo({ fecha: fechaLocal(30), motivo: '' })}><CalendarClock size={15} /> Extender plazo para seguir fiándole</button>
        ))}
        {r.pasaTope && <small className="fs-error"><AlertTriangle size={14} /> Con esta compra pasa su tope.</small>}
        {/* Tope pasado (con o sin internet): el vendedor o el dueño puede autorizar. Con el plazo vencido, primero se extiende. */}
        {r.pasaTope && !r.vencido && (autorizado ? (
          <small className="fs-autorizado"><CheckCircle2 size={14} /> Autorizado por vos: queda anotado en la cuenta.<button type="button" className="fs-link" onClick={() => onAutorizar(false)}>Deshacer</button></small>
        ) : (
          <button type="button" className="fs-accion fs-accion-alerta" onClick={() => onAutorizar(true)}><CheckCircle2 size={15} /> Autorizar igual (queda anotado)</button>
        ))}
        {r.baja && <small className="fs-error"><AlertTriangle size={14} /> Este cliente está dado de baja.</small>}
        {error && <small className="fs-error" role="alert">{error}</small>}
      </div>
    );
  }

  const nq = normalizar(q.trim());
  const lista = (clientes || []).filter(c => !nq || normalizar([c.nombre, c.telefono, c.documento].join(' ')).includes(nq)).slice(0, 6);
  return (
    <div className="fs-caja">
      <label className="fs-buscar">
        <Search size={16} aria-hidden="true" />
        <input ref={buscador} aria-label="Buscar cliente para fiar" placeholder="¿A quién se le fía? Nombre, teléfono o DNI" value={q} onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && lista.length === 1) { e.preventDefault(); onCambiar(lista[0]); } }} />
      </label>
      {sinConexion}
      {error && <small className="fs-error" role="alert">{error}</small>}
      {!clientes && !error && <small className="muted">Cargando clientes…</small>}
      {clientes && (
        <ul className="fs-lista">
          {lista.map(c => {
            const rc = reglasFiado(c, 0);
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onCambiar(c)}>
                  <span><b>{c.nombre}</b>{(c.telefono || c.documento) && <small>{[c.telefono, c.documento && `DNI ${c.documento}`].filter(Boolean).join(' · ')}</small>}</span>
                  <span className="fs-derecha">
                    <span className={Number(c.deuda) > 0 ? 'fs-debe' : 'fs-al-dia'}>{Number(c.deuda) > 0 ? `Debe ${money(c.deuda)}` : 'Al día'}</span>
                    {(rc.vencido || c.superaLimite) && <small className="fs-cortado">{rc.vencido ? 'Plazo vencido' : 'Pasó el tope'}</small>}
                  </span>
                </button>
              </li>
            );
          })}
          {!lista.length && <li className="muted fs-vacio">{clientes.length ? 'No hay clientes con esa búsqueda.' : 'Todavía no hay clientes para fiar.'}</li>}
        </ul>
      )}
      {online
        ? <button type="button" className="fs-nuevo" onClick={() => { setAlta({ ...nuevoVacio(), nombre: /\d/.test(q) ? '' : q.trim() }); setError(''); }}><UserPlus size={15} /> Cargar cliente nuevo</button>
        : <small className="muted">Sin internet no se pueden cargar clientes nuevos: anotalo y cargalo cuando vuelva la conexión.</small>}
    </div>
  );
}
