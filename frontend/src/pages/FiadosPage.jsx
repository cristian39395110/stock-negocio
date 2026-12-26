import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Banknote, Bell, CalendarClock, Coins, MessageCircle, NotebookPen, Pencil, Phone, Plus, Search, TrendingUp, Undo2, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useResource, Aviso, money, cantidad as formatoCantidad } from '../components/ComercioUI';
import { enlaceWhatsApp } from '../components/ProveedorCampos';
import { fechaLocal, fechaTexto } from '../components/SelectorClienteFiado';
import { guardarClientesFiado } from '../services/offline';
import { useAuth } from '../context/AuthContext';
import '../styles/fiados.css';

const normalizar = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const fecha = f => f ? new Date(f).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const fechaHora = f => f ? new Date(f).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '—';
const MEDIOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', mixto: 'Mixto' };
const vacio = { nombre: '', telefono: '', documento: '', limite: '', observaciones: '', saldoInicial: '', fechaLimitePago: '' };
const nuevoCliente = () => ({ ...vacio, fechaLimitePago: fechaLocal(30) });
const cortado = c => (c.vencido && Number(c.deuda) > 0) || c.superaLimite;
// Importe escrito por el usuario → centavos (acepta coma decimal).
const aCentavos = v => { const n = Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };

export default function FiadosPage() {
  const lista = useResource('/fiados');
  const { usuario } = useAuth();
  // Cada vez que se lee la lista, queda guardada para fiar sin internet desde Ventas.
  useEffect(() => { if (lista.data) guardarClientesFiado(usuario, lista.data); }, [lista.data]);
  const [busqueda, setBusqueda] = useState('');
  const [soloDeben, setSoloDeben] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [abierto, setAbierto] = useState(null); // id del cliente con la ficha abierta
  const [formulario, setFormulario] = useState(null); // { datos, id? }
  const [versionFicha, setVersionFicha] = useState(0);

  const clientes = lista.data?.clientes || [];
  const q = normalizar(busqueda.trim());
  const visibles = clientes
    .filter(c => !soloDeben || Number(c.deuda) > 0)
    .filter(c => !q || normalizar([c.nombre, c.telefono, c.documento].join(' ')).includes(q))
    .sort((a, b) => Number(b.deuda) - Number(a.deuda) || a.nombre.localeCompare(b.nombre, 'es'));
  const cortados = clientes.filter(cortado).length;
  const avisos = lista.data?.avisos || [];

  return (
    <div className="fd">
      <div className="fd-cabecera">
        <div>
          <h1><NotebookPen size={26} /> Fiados</h1>
          <p className="muted">Clientes con cuenta: lo que se llevaron sin pagar, cuánto deben hoy y sus pagos. La deuda sube si suben los precios.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => { setFormulario({ datos: nuevoCliente() }); setMensaje(''); }}><Plus size={16} /> Nuevo cliente</button>
      </div>
      <Aviso error={lista.error} mensaje={mensaje} />

      <div className="fd-resumen">
        <div className="panel fd-tarjeta fd-tarjeta-total"><span>Total fiado en la calle</span><strong>{money(lista.data?.totalFiado)}</strong><small>Calculado con los precios de hoy</small></div>
        <div className="panel fd-tarjeta"><span>Clientes que deben</span><strong>{lista.data?.conDeuda ?? 0}</strong><small>de {clientes.length} con cuenta</small></div>
        <div className={`panel fd-tarjeta${cortados ? ' fd-tarjeta-alerta' : ''}`}><span>Con el fiado cortado</span><strong>{cortados}</strong><small>{cortados ? 'Plazo vencido o pasaron su tope' : 'Ninguno: todos al día con sus reglas'}</small></div>
      </div>

      {avisos.length > 0 && (
        <details className="panel fd-avisos" open>
          <summary><Bell size={16} /> Avisos de los últimos 7 días ({avisos.length})</summary>
          <ul>
            {avisos.map(a => (
              <li key={a.id} className={a.tipo === 'excepcion' ? 'fd-aviso-excepcion' : ''}>
                <small>{fechaHora(a.fecha)}</small>
                <span><b>{a.usuario || 'Alguien'}</b> {a.texto}</span>
                {a.clienteId && <button type="button" className="fd-link" onClick={() => { setAbierto(a.clienteId); setMensaje(''); }}>Ver cuenta</button>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="panel fd-barra">
        <label className="fd-buscar"><Search size={16} /><input aria-label="Buscar cliente" placeholder="Buscar por nombre, teléfono o DNI…" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></label>
        <label className="fd-check"><input type="checkbox" checked={soloDeben} onChange={e => setSoloDeben(e.target.checked)} /> Solo los que deben</label>
      </div>

      {!lista.data && !lista.error && <p className="muted">Cargando clientes…</p>}
      {lista.data && !clientes.length && (
        <div className="panel fd-vacio">
          <NotebookPen size={30} />
          <p>Todavía no hay clientes con cuenta.<br />Cargalos acá o directamente al cobrar, eligiendo <b>Fiado</b> como medio de pago.</p>
          <button type="button" className="btn btn-primary" onClick={() => setFormulario({ datos: nuevoCliente() })}><Plus size={16} /> Cargar el primero</button>
        </div>
      )}
      {clientes.length > 0 && !visibles.length && <p className="muted">No hay clientes con esa búsqueda.</p>}

      <div className="fd-lista">
        {visibles.map(c => {
          const deuda = Number(c.deuda), limite = c.limite === null ? null : Number(c.limite);
          const uso = limite ? Math.min(100, Math.round(deuda / limite * 100)) : null;
          return (
            <button type="button" key={c.id} className={`fd-card${cortado(c) ? ' fd-card-alerta' : ''}`} onClick={() => { setAbierto(c.id); setMensaje(''); }}>
              <span className="fd-card-titulo">
                <span className="fd-avatar" aria-hidden="true">{c.nombre.trim().charAt(0).toUpperCase()}</span>
                <span><strong>{c.nombre}</strong><small>{[c.telefono, c.documento && `DNI ${c.documento}`].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</small></span>
              </span>
              <span className="fd-card-deuda">
                {deuda > 0 ? <><small>Debe</small><b>{money(deuda)}</b></> : <span className="fd-al-dia">Al día</span>}
              </span>
              {uso !== null && <span className="fd-uso" title={`Usa el ${uso}% de su tope`}><span style={{ width: `${uso}%` }} /></span>}
              {cortado(c) && <span className="fd-cortado"><AlertTriangle size={13} /> Fiado cortado: {[c.vencido && Number(c.deuda) > 0 && `plazo vencido el ${fechaTexto(c.fechaLimitePago)}`, c.superaLimite && 'pasó el tope'].filter(Boolean).join(' y ')}</span>}
              <span className="fd-card-pie">
                <span>Tope: {limite === null ? 'sin tope' : money(limite)}</span>
                <span>Paga hasta: {c.fechaLimitePago ? fechaTexto(c.fechaLimitePago) : 'sin fecha'}</span>
                <span>Último pago: {c.ultimoPago ? fecha(c.ultimoPago) : 'nunca'}</span>
              </span>
            </button>
          );
        })}
      </div>

      {abierto && (
        <FichaCliente
          id={abierto}
          version={versionFicha}
          onCerrar={() => setAbierto(null)}
          onEditar={c => setFormulario({ id: c.id, datos: { ...vacio, ...c, limite: c.limite ?? '', telefono: c.telefono ?? '', documento: c.documento ?? '', observaciones: c.observaciones ?? '', fechaLimitePago: c.fechaLimitePago ?? '' }, fechaOriginal: c.fechaLimitePago ?? '' })}
          onCambio={async texto => { if (texto) setMensaje(texto); await lista.load(); }}
        />
      )}
      {formulario && (
        <FormularioCliente
          inicial={formulario}
          onCerrar={() => setFormulario(null)}
          onGuardado={async (texto, cliente, baja) => {
            setFormulario(null); setMensaje(texto); setVersionFicha(v => v + 1); await lista.load();
            if (baja) setAbierto(null);
            else if (!formulario.id && cliente) setAbierto(cliente.id);
          }}
        />
      )}
    </div>
  );
}

function FormularioCliente({ inicial, onCerrar, onGuardado }) {
  const [datos, setDatos] = useState(inicial.datos);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editar = !!inicial.id;
  const cambiar = campo => e => setDatos({ ...datos, [campo]: e.target.value });

  async function guardar(e) {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try {
      const { nombre, telefono, documento, limite, observaciones, saldoInicial, fechaLimitePago } = datos;
      const cuerpo = editar ? { nombre, telefono, documento, limite, observaciones } : { nombre, telefono, documento, limite, observaciones, saldoInicial, fechaLimitePago };
      // Al editar, la fecha se manda solo si cambió (queda en el historial de plazos).
      if (editar && fechaLimitePago !== inicial.fechaOriginal) cuerpo.fechaLimitePago = fechaLimitePago;
      const r = await apiFetch(editar ? `/fiados/${inicial.id}` : '/fiados', { method: editar ? 'PUT' : 'POST', body: JSON.stringify(cuerpo) });
      await onGuardado(r.mensaje, r.cliente);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function darDeBaja() {
    if (busy || !window.confirm(`¿Dar de baja a ${datos.nombre}? Deja de aparecer en la lista y para fiar. Su historial se conserva.`)) return;
    setBusy(true); setError('');
    try {
      await apiFetch(`/fiados/${inicial.id}`, { method: 'PUT', body: JSON.stringify({ activo: false }) });
      await onGuardado(`${datos.nombre} quedó dado de baja.`, null, true);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className="fd-modal" role="dialog" aria-modal="true" aria-label={editar ? 'Editar cliente' : 'Nuevo cliente'} onKeyDown={e => { if (e.key === 'Escape' && !busy) onCerrar(); }}>
      <form className="fd-modal-caja fd-modal-chico" onSubmit={guardar}>
        <div className="fd-modal-titulo"><h2>{editar ? 'Editar cliente' : 'Nuevo cliente con cuenta'}</h2><button type="button" className="fd-cerrar" aria-label="Cerrar" onClick={onCerrar} disabled={busy}><X size={18} /></button></div>
        <div className="fd-form">
          <label className="fd-ancho">Nombre y apellido *<input required minLength={2} maxLength={120} value={datos.nombre} onChange={cambiar('nombre')} autoFocus /></label>
          <label>Teléfono<input inputMode="tel" maxLength={40} value={datos.telefono} onChange={cambiar('telefono')} placeholder="Ej: 11 5555-1234" /></label>
          <label>Documento (opcional)<input maxLength={30} value={datos.documento} onChange={cambiar('documento')} placeholder="DNI" /></label>
          <label>Tope de deuda<input inputMode="decimal" value={datos.limite} onChange={cambiar('limite')} placeholder="Vacío = sin tope" /><small>Si con la compra pasa este monto se corta el fiado (el vendedor o el dueño puede autorizar igual).</small></label>
          <label>Paga hasta (fecha acordada)<input type="date" min={datos.fechaLimitePago && datos.fechaLimitePago < fechaLocal(0) ? undefined : fechaLocal(0)} value={datos.fechaLimitePago} onChange={cambiar('fechaLimitePago')} /><small>Pasada esta fecha se corta el fiado hasta que se extienda el plazo. Vacío = sin fecha.</small></label>
          {!editar && <label>Saldo anterior (libreta)<input inputMode="decimal" value={datos.saldoInicial} onChange={cambiar('saldoInicial')} placeholder="0" /><small>Si ya te debía de antes. Este monto queda fijo en pesos.</small></label>}
          <label className="fd-ancho">Observaciones<textarea rows={2} maxLength={2000} value={datos.observaciones} onChange={cambiar('observaciones')} placeholder="Ej: paga los viernes, vive en la esquina…" /></label>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="fd-modal-acciones">
          {editar && <button type="button" className="btn btn-secondary fd-baja" onClick={darDeBaja} disabled={busy}>Dar de baja</button>}
          <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={busy}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </div>
  );
}

function FichaCliente({ id, version, onCerrar, onEditar, onCambio }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [pestana, setPestana] = useState('debe');
  const [pagando, setPagando] = useState(false);
  const [anulando, setAnulando] = useState(null);
  const [busy, setBusy] = useState(false);
  const [plazo, setPlazo] = useState(null); // { fecha, motivo }
  const [extendido, setExtendido] = useState(null); // fecha nueva, para avisarle al cliente

  async function extenderPlazo(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await apiFetch(`/fiados/${id}/plazo`, { method: 'POST', body: JSON.stringify(plazo) });
      setPlazo(null); setAviso(r.mensaje); setExtendido(r.cliente.fechaLimitePago);
      await cargar(); await onCambio();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function cargar() {
    try { setData(await apiFetch(`/fiados/${id}`)); setError(''); }
    catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, [id, version]);

  async function anularPago(pago) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = await apiFetch(`/fiados/pagos/${pago.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo: anulando.motivo }) });
      setAnulando(null); setAviso(r.mensaje);
      await cargar(); await onCambio();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  const c = data?.cliente;
  const deuda = Number(c?.deuda || 0);
  const wa = c && enlaceWhatsApp(c.telefono);
  const textoWa = c ? `Hola ${c.nombre.split(' ')[0]}, te paso el saldo de tu cuenta: ${money(deuda)}.${c.fechaLimitePago ? ` La fecha de pago es el ${fechaTexto(c.fechaLimitePago)}.` : ''} ¡Gracias!` : '';
  const textoExtension = c && extendido ? `Hola ${c.nombre.split(' ')[0]}, te extendimos el plazo para pagar tu cuenta hasta el ${fechaTexto(extendido)}. Saldo de hoy: ${money(deuda)}. ¡Gracias!` : '';

  return (
    <div className="fd-modal" role="dialog" aria-modal="true" aria-label={c ? `Cuenta de ${c.nombre}` : 'Cuenta del cliente'} onKeyDown={e => { if (e.key === 'Escape' && !pagando) onCerrar(); }}>
      <div className="fd-modal-caja">
        <div className="fd-modal-titulo">
          <h2>{c ? c.nombre : 'Cargando…'}</h2>
          <span className="fd-titulo-acciones">
            {c && <button type="button" className="fd-cerrar" aria-label="Editar datos y tope" title="Editar datos y tope" onClick={() => onEditar(c)}><Pencil size={16} /></button>}
            <button type="button" className="fd-cerrar" aria-label="Cerrar" onClick={onCerrar}><X size={18} /></button>
          </span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {aviso && <p className="success" role="status">{aviso}</p>}
        {c && (
          <>
            <div className="fd-ficha-cabecera">
              <div className={`fd-ficha-deuda${deuda > 0 ? '' : ' fd-ficha-ok'}`}>
                <small>{deuda > 0 ? 'Debe hoy' : 'Está al día'}</small>
                <strong>{money(deuda)}</strong>
                <span>Tope: {c.limite === null ? 'sin tope' : money(c.limite)}{c.disponible !== null && deuda > 0 && !c.superaLimite && ` · le quedan ${money(c.disponible)}`}</span>
                {c.superaLimite && <span className="fd-pasado"><AlertTriangle size={14} /> Pasó su tope: fiado cortado (se puede autorizar al cobrar)</span>}
                <span className={c.vencido ? 'fd-pasado' : ''}>
                  <CalendarClock size={14} /> {c.fechaLimitePago ? (c.vencido ? `Plazo vencido el ${fechaTexto(c.fechaLimitePago)}: fiado cortado` : `Paga hasta el ${fechaTexto(c.fechaLimitePago)}`) : 'Sin fecha de pago'}
                </span>
                {plazo ? (
                  <form className="fd-plazo" onSubmit={extenderPlazo}>
                    <label>Nueva fecha<input type="date" required min={fechaLocal(0)} value={plazo.fecha} onChange={e => setPlazo({ ...plazo, fecha: e.target.value })} /></label>
                    <input aria-label="Motivo de la extensión" placeholder="Motivo (ej: cobra el 5)" maxLength={200} value={plazo.motivo} onChange={e => setPlazo({ ...plazo, motivo: e.target.value })} />
                    <div><button type="button" className="btn btn-secondary" onClick={() => setPlazo(null)} disabled={busy}>Cancelar</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Extender'}</button></div>
                  </form>
                ) : (
                  <button type="button" className="fd-link fd-link-plazo" onClick={() => { setPlazo({ fecha: fechaLocal(30), motivo: '' }); setAviso(''); }}><CalendarClock size={13} /> {c.fechaLimitePago ? 'Extender plazo' : 'Poner fecha de pago'}</button>
                )}
              </div>
              <div className="fd-ficha-contacto">
                {c.telefono && <a className="fd-chip" href={`tel:${String(c.telefono).replace(/[^\d+]/g, '')}`}><Phone size={14} /> {c.telefono}</a>}
                {wa && <a className="fd-chip fd-chip-wa" href={`${wa}?text=${encodeURIComponent(textoWa)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} /> Mandar saldo por WhatsApp</a>}
                {wa && extendido && <a className="fd-chip fd-chip-wa fd-chip-destacado" href={`${wa}?text=${encodeURIComponent(textoExtension)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} /> Avisarle la nueva fecha por WhatsApp</a>}
                {c.documento && <span className="fd-chip">DNI {c.documento}</span>}
                {c.observaciones && <p className="fd-notas">{c.observaciones}</p>}
              </div>
            </div>

            {pagando
              ? <FormularioPago cliente={c} onCancelar={() => setPagando(false)} onPagado={async texto => { setPagando(false); setAviso(texto); await cargar(); await onCambio(texto); }} />
              : deuda > 0 && <button type="button" className="btn btn-primary fd-registrar" onClick={() => { setPagando(true); setAviso(''); }}><Banknote size={18} /> Registrar pago</button>}

            <div className="fd-pestanas" role="tablist">
              {[['debe', `Lo que debe (${data.pendientes.length})`], ['compras', 'Compras fiadas'], ['pagos', `Pagos (${data.pagos.filter(p => p.estado === 'confirmado').length})`], ['plazos', 'Plazos']].map(([k, t]) => (
                <button type="button" role="tab" key={k} aria-selected={pestana === k} className={pestana === k ? 'activa' : ''} onClick={() => setPestana(k)}>{t}</button>
              ))}
            </div>

            {pestana === 'debe' && (
              data.pendientes.length ? (
                <div className="table-scroll"><table className="fd-tabla">
                  <thead><tr><th>Fecha</th><th>Qué se llevó</th><th>Falta pagar</th><th>Valía</th><th>Vale hoy</th></tr></thead>
                  <tbody>{data.pendientes.map(i => (
                    <tr key={i.id}>
                      <td data-label="Fecha">{fecha(i.fecha)}</td>
                      <td data-label="Qué se llevó">{i.descripcion}</td>
                      <td data-label="Falta pagar">{i.cantidadPendiente !== null ? `${formatoCantidad(i.cantidadPendiente)} de ${formatoCantidad(i.cantidad)}` : 'Monto fijo'}</td>
                      <td data-label="Valía">{money(i.pendienteOriginal)}</td>
                      <td data-label="Vale hoy" className={i.subioPrecio ? 'fd-subio' : ''}>{money(i.valorHoy)}{i.subioPrecio && <TrendingUp size={14} aria-label="subió el precio" />}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              ) : <p className="muted fd-nada">No debe nada.</p>
            )}

            {pestana === 'compras' && (
              data.compras.length ? (
                <ul className="fd-historial">{data.compras.map(v => (
                  <li key={v.clave} className={v.anulada ? 'fd-anulada' : ''}>
                    <div className="fd-historial-cabecera">
                      <span>{fechaHora(v.fecha)}{v.vendedor && <small> · fió {v.vendedor}</small>}</span>
                      <b>{money(v.total)}</b>
                      <span className={`fd-estado ${v.anulada ? 'anulada' : v.pendiente ? 'pendiente' : 'pagada'}`}>{v.anulada ? 'Anulada' : v.pendiente ? 'Pendiente' : 'Pagada'}</span>
                    </div>
                    <small>{v.lineas.map(l => l.cantidad ? `${formatoCantidad(l.cantidad)} × ${l.descripcion}` : l.descripcion).join(' · ')}</small>
                    {v.nota && <small className="fd-nota"><AlertTriangle size={12} /> {v.nota}</small>}
                  </li>
                ))}</ul>
              ) : <p className="muted fd-nada">Todavía no se le fió nada.</p>
            )}

            {pestana === 'pagos' && (
              data.pagos.length ? (
                <ul className="fd-historial">{data.pagos.map(p => (
                  <li key={p.id} className={p.estado === 'anulado' ? 'fd-anulada' : ''}>
                    <div className="fd-historial-cabecera">
                      <span>{fechaHora(p.fecha)}{p.usuario && <small> · cobró {p.usuario}</small>}</span>
                      <b>{money(p.monto)}</b>
                      <span className="fd-estado pagada">{p.estado === 'anulado' ? 'Anulado' : MEDIOS[p.medioPago]}</span>
                    </div>
                    <small>
                      Debía {money(p.deudaAnterior)} → quedó en {money(p.deudaPosterior)}
                      {p.medioPago === 'mixto' && ` · ${money(p.montoEfectivo)} efectivo + ${money(p.montoTransferencia)} transferencia`}
                      {p.observaciones && ` · ${p.observaciones}`}
                    </small>
                    {p.estado === 'confirmado' && (anulando?.id === p.id ? (
                      <div className="fd-anular">
                        <input aria-label="Motivo de la anulación" placeholder="Motivo (ej: se cargó mal)" maxLength={200} value={anulando.motivo} onChange={e => setAnulando({ ...anulando, motivo: e.target.value })} autoFocus />
                        <button type="button" className="btn btn-secondary" onClick={() => setAnulando(null)} disabled={busy}>No</button>
                        <button type="button" className="btn btn-danger" onClick={() => anularPago(p)} disabled={busy}>{busy ? 'Anulando…' : 'Anular pago'}</button>
                      </div>
                    ) : (
                      <button type="button" className="fd-link" onClick={() => setAnulando({ id: p.id, motivo: '' })}><Undo2 size={13} /> Anular (solo con la caja de ese día abierta)</button>
                    ))}
                  </li>
                ))}</ul>
              ) : <p className="muted fd-nada">Todavía no hizo pagos.</p>
            )}

            {pestana === 'plazos' && (
              data.plazos.length ? (
                <ul className="fd-historial">{data.plazos.map(p => (
                  <li key={p.id}>
                    <div className="fd-historial-cabecera">
                      <span>{fechaHora(p.fecha)}{p.usuario && <small> · {p.usuario}</small>}</span>
                      <b>{p.fechaAnterior ? `${fechaTexto(p.fechaAnterior)} → ${p.fechaNueva ? fechaTexto(p.fechaNueva) : 'sin fecha'}` : `Paga hasta el ${fechaTexto(p.fechaNueva)}`}</b>
                      <span className="fd-estado pagada">{p.fechaAnterior ? 'Extensión' : 'Fecha inicial'}</span>
                    </div>
                    {p.motivo && <small>{p.motivo}</small>}
                  </li>
                ))}</ul>
              ) : <p className="muted fd-nada">Sin fecha de pago acordada.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FormularioPago({ cliente, onCancelar, onPagado }) {
  const deudaCent = Math.round(Number(cliente.deuda) * 100);
  const [monto, setMonto] = useState('');
  const [medio, setMedio] = useState('efectivo');
  const [efectivo, setEfectivo] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const montoCent = aCentavos(monto);
  const montoOk = monto.trim() !== '' && Number.isFinite(montoCent) && montoCent > 0 && montoCent <= deudaCent;
  const efectivoCent = aCentavos(efectivo);
  const transferenciaCent = montoCent - efectivoCent;
  const mixtoOk = medio !== 'mixto' || (efectivo.trim() !== '' && efectivoCent > 0 && transferenciaCent > 0);
  const queda = montoOk ? (deudaCent - montoCent) / 100 : null;

  async function pagar(e) {
    e.preventDefault();
    if (busy || !montoOk || !mixtoOk) return;
    setBusy(true); setError('');
    try {
      const cuerpo = { monto: (montoCent / 100).toFixed(2), medioPago: medio, observaciones };
      if (medio === 'mixto') cuerpo.pagos = { efectivo: (efectivoCent / 100).toFixed(2), transferencia: (transferenciaCent / 100).toFixed(2) };
      const r = await apiFetch(`/fiados/${cliente.id}/pagos`, { method: 'POST', body: JSON.stringify(cuerpo) });
      await onPagado(r.mensaje);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <form className="fd-pago" onSubmit={pagar}>
      <div className="fd-pago-monto">
        <label>¿Cuánto paga?<input inputMode="decimal" placeholder="0" value={monto} onChange={e => setMonto(e.target.value)} autoFocus aria-label="Monto que paga" /></label>
        <button type="button" className="btn btn-secondary" onClick={() => setMonto((deudaCent / 100).toFixed(2))}>Paga todo ({money(deudaCent / 100)})</button>
      </div>
      <div className="fd-medios" role="radiogroup" aria-label="Cómo paga">
        {[['efectivo', 'Efectivo', Banknote], ['transferencia', 'Transferencia', ArrowLeftRight], ['mixto', 'Mixto', Coins]].map(([v, t, Icono]) => (
          <button type="button" key={v} role="radio" aria-checked={medio === v} className={medio === v ? 'activo' : ''} onClick={() => setMedio(v)}><Icono size={16} /> {t}</button>
        ))}
      </div>
      {medio === 'mixto' && (
        <div className="fd-mixto">
          <label>En efectivo<input inputMode="decimal" placeholder="0" value={efectivo} onChange={e => setEfectivo(e.target.value)} aria-label="Parte en efectivo" /></label>
          <div><span>Por transferencia</span><strong>{montoOk && efectivo.trim() && transferenciaCent > 0 ? money(transferenciaCent / 100) : '—'}</strong></div>
        </div>
      )}
      <label className="fd-obs">Nota (opcional)<input maxLength={255} value={observaciones} onChange={e => setObservaciones(e.target.value)} placeholder="Ej: pagó la hija" /></label>
      {monto.trim() !== '' && !montoOk && <small className="fs-error" role="alert">El pago tiene que ser mayor a $0 y no más de lo que debe ({money(deudaCent / 100)}).</small>}
      {medio === 'mixto' && efectivo.trim() !== '' && !mixtoOk && <small className="fs-error" role="alert">El efectivo tiene que ser mayor a $0 y menor que el pago.</small>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="fd-pago-pie">
        <span>{queda !== null ? (queda > 0 ? <>Le queda debiendo <b>{money(queda)}</b></> : <b>Queda al día</b>) : 'El pago entra a la caja abierta de hoy.'}</span>
        <button type="button" className="btn btn-secondary" onClick={onCancelar} disabled={busy}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !montoOk || !mixtoOk}>{busy ? 'Registrando…' : 'Registrar pago'}</button>
      </div>
    </form>
  );
}
