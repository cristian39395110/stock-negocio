import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Search, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { money } from './ComercioUI';
import '../styles/fiados.css';

const normalizar = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const nuevoVacio = { nombre: '', telefono: '', documento: '', limite: '' };

/**
 * Al cobrar con "Fiado": buscar el cliente por nombre, teléfono o DNI (o darlo de alta en el momento).
 * Muestra lo que debe hoy, su tope y en cuánto quedaría con esta compra.
 */
export default function SelectorClienteFiado({ cliente, onCambiar, total, online, version = 0 }) {
  const [clientes, setClientes] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [alta, setAlta] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const buscador = useRef(null);

  async function cargar() {
    try {
      const r = await apiFetch('/fiados');
      setClientes(r.clientes || []);
      setError('');
      return r.clientes || [];
    } catch (e) { setError(e.message); return []; }
  }

  useEffect(() => { if (online) cargar(); }, [online, version]);
  // El cliente elegido se actualiza con la deuda recién leída.
  useEffect(() => {
    if (!cliente || !clientes) return;
    const actual = clientes.find(c => c.id === cliente.id);
    if (!actual) onCambiar(null);
    else if (actual.deuda !== cliente.deuda || actual.limite !== cliente.limite) onCambiar(actual);
  }, [clientes]);
  useEffect(() => { if (!cliente && !alta) buscador.current?.focus({ preventScroll: true }); }, [cliente, alta]);

  if (!online) return <div className="fs-caja fs-aviso"><AlertTriangle size={16} /> El fiado necesita internet para ver la deuda real del cliente.</div>;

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

  if (alta) {
    return (
      <form className="fs-caja fs-alta" onSubmit={guardarNuevo}>
        <div className="fs-titulo"><strong><UserPlus size={16} /> Nuevo cliente para fiar</strong><button type="button" className="fs-x" aria-label="Cancelar alta" onClick={() => { setAlta(null); setError(''); }}><X size={16} /></button></div>
        <input aria-label="Nombre del cliente" placeholder="Nombre y apellido *" required minLength={2} maxLength={120} value={alta.nombre} onChange={e => setAlta({ ...alta, nombre: e.target.value })} autoFocus />
        <div className="fs-fila">
          <input aria-label="Teléfono" placeholder="Teléfono" inputMode="tel" maxLength={40} value={alta.telefono} onChange={e => setAlta({ ...alta, telefono: e.target.value })} />
          <input aria-label="Documento" placeholder="DNI (opcional)" maxLength={30} value={alta.documento} onChange={e => setAlta({ ...alta, documento: e.target.value })} />
        </div>
        <input aria-label="Tope de deuda" placeholder="Tope de deuda (vacío = sin tope)" inputMode="decimal" value={alta.limite} onChange={e => setAlta({ ...alta, limite: e.target.value })} />
        {error && <small className="fs-error" role="alert">{error}</small>}
        <button type="submit" className="btn btn-primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar y elegir'}</button>
      </form>
    );
  }

  if (cliente) {
    const deuda = Number(cliente.deuda || 0);
    const quedaria = deuda + Number(total || 0);
    const limite = cliente.limite === null ? null : Number(cliente.limite);
    const pasa = limite !== null && quedaria > limite + 0.001;
    return (
      <div className={`fs-caja fs-elegido${pasa ? ' fs-pasa' : ''}`}>
        <div className="fs-titulo">
          <strong>{cliente.nombre}</strong>
          <button type="button" className="fs-cambiar" onClick={() => onCambiar(null)}>Cambiar</button>
        </div>
        <div className="fs-numeros">
          <span>Debe hoy <b>{money(deuda)}</b></span>
          <span>Queda debiendo <b>{money(quedaria)}</b></span>
          <span>Tope <b>{limite === null ? 'sin tope' : money(limite)}</b></span>
        </div>
        {pasa && <small className="fs-error" role="alert"><AlertTriangle size={14} /> Con esta compra pasa su tope. Subí el tope en Fiados o que pague una parte primero.</small>}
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
      {error && <small className="fs-error" role="alert">{error}</small>}
      {!clientes && !error && <small className="muted">Cargando clientes…</small>}
      {clientes && (
        <ul className="fs-lista">
          {lista.map(c => (
            <li key={c.id}>
              <button type="button" onClick={() => onCambiar(c)}>
                <span><b>{c.nombre}</b>{(c.telefono || c.documento) && <small>{[c.telefono, c.documento && `DNI ${c.documento}`].filter(Boolean).join(' · ')}</small>}</span>
                <span className={Number(c.deuda) > 0 ? 'fs-debe' : 'fs-al-dia'}>{Number(c.deuda) > 0 ? `Debe ${money(c.deuda)}` : 'Al día'}</span>
              </button>
            </li>
          ))}
          {!lista.length && <li className="muted fs-vacio">{clientes.length ? 'No hay clientes con esa búsqueda.' : 'Todavía no hay clientes para fiar.'}</li>}
        </ul>
      )}
      <button type="button" className="fs-nuevo" onClick={() => { setAlta({ ...nuevoVacio, nombre: /\d/.test(q) ? '' : q.trim() }); setError(''); }}>
        <UserPlus size={15} /> Cargar cliente nuevo
      </button>
    </div>
  );
}
