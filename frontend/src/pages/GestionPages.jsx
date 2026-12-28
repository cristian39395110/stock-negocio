import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { importesFaciles, pesos } from '../services/mensajesFaciles';
import { RUBROS, nombreRubro } from '../services/rubros';
import '../styles/admin.css';
import '../styles/promotores.css';
import { useAuth } from '../context/AuthContext';
import RankingPromotores from '../components/RankingPromotores';
import '../styles/catalogoReferencia.css';
const money = n => importesFaciles() ? pesos(n) : Number(n || 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
const date = d => d ? new Date(d).toLocaleString('es-AR',{hourCycle:'h23'}) : '—';
const soloFecha = d => d ? new Date(d).toLocaleDateString('es-AR') : '—';
// Fecha (AAAA-MM-DD) en hora de Argentina, para los campos de tipo fecha.
const fechaInput = d => new Date(new Date(d || Date.now()).getTime() - 3 * 3600000).toISOString().slice(0, 10);
function useData(url) {
  const [data, setData] = useState(null), [error, setError] = useState('');
  async function load() { try { setData(await apiFetch(url)); setError(''); } catch (e) { setError(e.message); } }
  useEffect(() => { load(); }, [url]);
  return { data, error, load };
}
function ErrorMessage({ error }) { return error ? <p className="error" role="alert">{error}</p> : null; }
function Table({ columns, rows }) { return <div className="table-scroll"><table><thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.length ? rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>) : <tr><td colSpan={columns.length}>No hay registros.</td></tr>}</tbody></table></div>; }
function Field({ name, title, type = 'text', value, ...props }) { return <label>{title}<input name={name} type={type} defaultValue={value} {...props} /></label>; }
function useAction(load) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [success, setSuccess] = useState('');
  async function run(url, body, method = 'POST') { setBusy(true); setError(''); setSuccess(''); try { const r = await apiFetch(url, { method, body: JSON.stringify(body) }); setSuccess(r.mensaje || 'Cambios guardados.'); await load?.(); return r; } catch (e) { setError(e.message); } finally { setBusy(false); } }
  const limpiar = () => { setError(''); setSuccess(''); };
  return { run, busy, error, success, limpiar };
}
function Status({ action }) { return <><ErrorMessage error={action.error} />{action.success && <p role="status" className="success">{action.success}</p>}</>; }

// ---------- Estados de la suscripción, en palabras simples ----------
const ESTADOS = { PRUEBA: 'En prueba', ACTIVA: 'Al día', TOLERANCIA: '2 días para pagar', SUSPENDIDA: 'Bloqueado', CANCELADA: 'De baja' };
function EstadoSuscripcion({ estado }) { return <span className={`badge badge-${String(estado || '').toLowerCase()}`}>{ESTADOS[estado] || estado}</span>; }
function diasRestantes(f) {
  if (f.estadoSuscripcion === 'CANCELADA') return '—';
  if (f.estadoSuscripcion === 'SUSPENDIDA') return 'Bloqueado';
  if (f.estadoSuscripcion === 'TOLERANCIA') return `Se corta el ${date(f.fechaLimiteTolerancia)}`;
  const dias = Math.ceil((new Date(f.fechaVencimiento) - Date.now()) / 86400000);
  return dias <= 0 ? 'Vence hoy' : dias === 1 ? '1 día' : `${dias} días`;
}
function Copiar({ texto }) {
  const [ok, setOk] = useState(false);
  if (!texto) return null;
  return <button type="button" className="btn btn-secondary" onClick={async () => { try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* sin portapapeles */ } }}>{ok ? 'Copiado' : 'Copiar'}</button>;
}

export {default as CajaPage} from './CajaPage';

// ---------- Mi suscripción (dueño del comercio) ----------
export function SuscripcionPage() {
  const {data,error,load} = useData('/suscripciones/mi-suscripcion'); const action=useAction(load); const s = data?.suscripcion;
  const t = s?.transferencia || {};
  const hayTransferencia = !!(t.alias || t.cbu);
  return <><h1>Mi suscripción</h1><p>Estado de tu servicio, cómo pagarlo e historial de pagos.</p><ErrorMessage error={error} /><Status action={action}/>
    {s && <>
      <div className="panel">
        <EstadoSuscripcion estado={s.estado} />
        <h2>{s.nombreForrajeria}</h2>
        <p className="stat">{money(s.precioMensual)} <small>/ mes</small></p>
        {s.planNombre && <p className="muted">Plan {s.planNombre}</p>}
        {s.estado === 'PRUEBA' && <p>Tu período de prueba termina el <strong>{soloFecha(s.fechaVencimiento)}</strong>. Después se empieza a cobrar el pago mensual.</p>}
        {s.estado === 'ACTIVA' && <p>Pagado hasta el <strong>{soloFecha(s.fechaVencimiento)}</strong>.</p>}
        {s.estado === 'TOLERANCIA' && <p className="notice">Tu suscripción venció. Tenés hasta el <strong>{date(s.fechaLimiteTolerancia)}</strong> para pagar; después el sistema se bloquea.</p>}
        {s.estado === 'SUSPENDIDA' && <p className="notice">El sistema está bloqueado por falta de pago. Podés ver tu historial y cerrar la caja; al pagar se habilita de nuevo.</p>}
        {s.estado === 'CANCELADA' && <p className="notice">La suscripción está dada de baja. Para volver a usar el sistema, comunicate con el administrador.</p>}
        <button className="btn btn-secondary" onClick={load}>Actualizar estado</button>
      </div>
      {s.estado !== 'CANCELADA' && <div className="form-grid">
        <div className="panel">
          <h2>Pago con Mercado Pago</h2>
          {s.pagoAutomaticoActivo
            ? <p className="success">✓ Activado. Se te cobra {money(s.precioMensual)} por mes con Mercado Pago, sin que tengas que hacer nada.</p>
            : <>
              <p>{money(s.precioMensual)} por mes. Se abre Mercado Pago, entrás con tu cuenta y listo: después se cobra solo cada mes.</p>
              {s.estado === 'PRUEBA' && <p className="muted">Si lo activás durante la prueba, no perdés los días que te quedan: se suman.</p>}
              {s.enlacePagoMercadoPago
                ? <a className="btn btn-primary" href={s.enlacePagoMercadoPago} target="_blank" rel="noopener noreferrer">Activar pago</a>
                : <p className="muted">{s.avisoPago || 'Todavía no está disponible. Podés pagar por transferencia.'}</p>}
            </>}
        </div>
        <div className="panel">
          <h2>Pagar por transferencia</h2>
          {hayTransferencia ? <>
            <p>Transferí {money(s.precioMensual)} a:</p>
            {t.alias && <p>Alias: <strong>{t.alias}</strong> <Copiar texto={t.alias} /></p>}
            {t.cbu && <p>CVU/CBU: <strong>{t.cbu}</strong> <Copiar texto={t.cbu} /></p>}
            {t.titular && <p>Titular: {t.titular}</p>}
            {t.banco && <p>Banco: {t.banco}</p>}
            <p className="muted">Después mandale el comprobante al administrador. Cuando lo registra, tu servicio se extiende un mes.</p>
          </> : <p className="muted">El administrador todavía no cargó sus datos para transferencias.</p>}
        </div>
      </div>}
      <div className="panel"><h2>Historial de pagos</h2><Table columns={['Fecha','Estado','Importe','Período hasta']} rows={(s.historialPagos || []).map(p => [date(p.fechaAprobacion || p.createdAt),p.estado === 'approved' ? 'Aprobado' : p.estado,money(p.monto),soloFecha(p.periodoFin)])} /></div>
      {s.pagoAutomaticoActivo && <details className="panel"><summary>Pausar o cancelar el pago automático</summary>
        <p className="muted">Pausar o cancelar bloquea nuevas operaciones del sistema.</p>
        <div className="toolbar"><button className="btn btn-secondary" disabled={action.busy} onClick={()=>{if(confirm('Pausar el pago bloquea nuevas operaciones. ¿Continuar?'))action.run('/suscripciones/estado',{estado:'paused'});}}>Pausar pago</button><button className="btn btn-secondary" disabled={action.busy} onClick={()=>{if(confirm('¿Cancelar el pago automático y bloquear nuevas operaciones?'))action.run('/suscripciones/estado',{estado:'cancelled'});}}>Cancelar pago</button></div>
      </details>}
    </>}</>;
}

// ---------- Panel del superadmin: negocios y suscripciones ----------
const FILTROS = [['TODOS', 'Todos'], ['PRUEBA', 'En prueba'], ['ACTIVA', 'Al día'], ['TOLERANCIA', 'Para pagar'], ['SUSPENDIDA', 'Bloqueados'], ['CANCELADA', 'De baja']];
const diasHasta = d => Math.ceil((new Date(d) - Date.now()) / 86400000);

// Ventana emergente (dialog nativo: Esc y clic afuera la cierran).
function Modal({ titulo, subtitulo, onClose, ancho, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return <dialog ref={ref} className={`adm-modal${ancho ? ' adm-modal-ancho' : ''}`} onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current.close(); }} aria-labelledby="adm-modal-titulo">
    <header className="adm-modal-cabecera"><div><h2 id="adm-modal-titulo">{titulo}</h2>{subtitulo && <p>{subtitulo}</p>}</div><button type="button" className="adm-cerrar" aria-label="Cerrar" onClick={() => ref.current.close()}>×</button></header>
    <div className="adm-modal-cuerpo">{children}</div>
  </dialog>;
}
function PieModal({ busy, texto = 'Guardar', peligro, onCancel }) {
  return <div className="adm-modal-pie"><button type="button" className="btn btn-secondary" onClick={onCancel}>Cancelar</button><button className={`btn ${peligro ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{busy ? 'Guardando…' : texto}</button></div>;
}

// Cuándo vence, en una línea corta y con color según la urgencia.
function Vencimiento({ f }) {
  const d = diasHasta(f.fechaVencimiento);
  let detalle, clase = '';
  if (f.estadoSuscripcion === 'CANCELADA') detalle = 'Dado de baja';
  else if (f.estadoSuscripcion === 'TOLERANCIA') { detalle = `Se corta el ${date(f.fechaLimiteTolerancia)}`; clase = 'adm-urgente'; }
  else if (f.estadoSuscripcion === 'SUSPENDIDA') { detalle = d <= 0 ? `Venció hace ${-d + 1 === 1 ? '1 día' : `${-d + 1} días`}` : 'Suspendido a mano'; clase = 'adm-urgente'; }
  else if (d <= 0) { detalle = 'Vence hoy'; clase = 'adm-aviso'; }
  else { detalle = d === 1 ? 'Queda 1 día' : `Quedan ${d} días`; if (d <= 3) clase = 'adm-aviso'; }
  return <><span className="adm-principal">{soloFecha(f.fechaVencimiento)}</span><span className={`adm-secundario ${clase}`}>{detalle}</span></>;
}

function MenuMas({ f, abrir, reactivar, busy }) {
  const [abierto, setAbierto] = useState(false); const ref = useRef(null);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = e => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const esc = e => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierto]);
  const bloqueado = ['SUSPENDIDA', 'CANCELADA'].includes(f.estadoSuscripcion);
  const item = (texto, fn, clase = '') => <button type="button" role="menuitem" className={`adm-menu-item ${clase}`} onClick={() => { setAbierto(false); fn(); }}>{texto}</button>;
  return <div className="adm-menu" ref={ref}>
    <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" aria-expanded={abierto} aria-label={`Más acciones para ${f.nombre}`} disabled={busy} onClick={() => setAbierto(a => !a)}>Más ▾</button>
    {abierto && <div className="adm-menu-lista" role="menu">
      {bloqueado && item('Reactivar', reactivar, 'adm-destacado')}
      {item('Cambiar plan o precio', () => abrir('plan', f))}
      {f.estadoSuscripcion !== 'CANCELADA' && item(f.estadoSuscripcion === 'PRUEBA' ? 'Sumar días de prueba' : 'Otorgar días', () => abrir('dias', f))}
      {item('Cambiar fecha de fin', () => abrir('fecha', f))}
      {item('Cambiar rubro', () => abrir('rubro', f))}
      {f.rubro !== 'carniceria' && item(f.vendeCarne ? 'Sacarle la parte de carne' : 'También vende carne', () => abrir('carne', f))}
      {item('Cambiar clave del dueño', () => abrir('clave', f))}
      {f.latitud && f.longitud && item('Ver ubicación en el mapa', () => window.open(`https://www.google.com/maps?q=${f.latitud},${f.longitud}`, '_blank', 'noopener'))}
      <div className="adm-menu-separador" role="separator" />
      {!bloqueado && item('Suspender', () => abrir('suspender', f), 'adm-peligro')}
      {f.estadoSuscripcion !== 'CANCELADA' && item('Dar de baja', () => abrir('baja', f), 'adm-peligro')}
      {item('Eliminar definitivamente', () => abrir('eliminar', f), 'adm-peligro')}
    </div>}
  </div>;
}

function ConfiguracionCobro({ config, action, cerrar }) {
  const [planes, setPlanes] = useState(config.planes);
  const t = config.transferencia || {};
  const cambiar = (i, campo, valor) => setPlanes(ps => ps.map((p, j) => j === i ? { ...p, [campo]: valor } : p));
  return <Modal titulo="Planes y cobro por transferencia" subtitulo="Precios por tamaño de local y tus datos para que los comercios te paguen." onClose={cerrar} ancho>
    <ErrorMessage error={action.error} />
    <form className="adm-modal-cuerpo" style={{ padding: 0 }} onSubmit={async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); const r = await action.run('/superadmin/configuracion', { planes: planes.map(p => ({ nombre: p.nombre, precio: Number(p.precio) })), transferencia: { alias: f.alias, cbu: f.cbu, titular: f.titular, banco: f.banco } }, 'PUT'); if (r?.ok) cerrar(); }}>
      <h3>Planes</h3>
      {planes.map((p, i) => <div className="adm-plan-fila" key={i}>
        <label>Nombre<input value={p.nombre} onChange={e => cambiar(i, 'nombre', e.target.value)} required maxLength="40" placeholder="Ej.: Mediano" /></label>
        <label>Precio por mes<input type="number" min="1" value={p.precio} onChange={e => cambiar(i, 'precio', e.target.value)} required /></label>
        <button type="button" className="btn btn-secondary" aria-label={`Quitar plan ${p.nombre}`} disabled={planes.length <= 1} onClick={() => setPlanes(ps => ps.filter((_, j) => j !== i))}>Quitar</button>
      </div>)}
      <div><button type="button" className="btn btn-secondary btn-sm" disabled={planes.length >= 10} onClick={() => setPlanes(ps => [...ps, { nombre: '', precio: '' }])}>+ Agregar plan</button></div>
      <p className="adm-ayuda">Cambiar el precio de un plan <strong>no</strong> cambia lo que pagan los negocios que ya existen. A esos se les cambia desde <strong>Más → Cambiar plan o precio</strong>.</p>
      <h3>Tus datos para transferencias</h3>
      <div className="form-grid">
        <Field name="alias" title="Alias" value={t.alias} placeholder="mi.alias.mp" />
        <Field name="cbu" title="CVU o CBU" value={t.cbu} inputMode="numeric" placeholder="22 números" />
        <Field name="titular" title="Titular" value={t.titular} />
        <Field name="banco" title="Banco o billetera" value={t.banco} />
      </div>
      <PieModal busy={action.busy} onCancel={cerrar} texto="Guardar cambios" />
    </form>
  </Modal>;
}

function FormularioAlta({ planes, action, cerrar }) {
  const [plan, setPlan] = useState(planes[0]?.nombre || 'Personalizado');
  const [precio, setPrecio] = useState(planes[0]?.precio || 15000);
  function elegirPlan(nombre) { setPlan(nombre); const p = planes.find(x => x.nombre === nombre); if (p) setPrecio(p.precio); }
  function cambiarPrecio(valor) { setPrecio(valor); const p = planes.find(x => x.nombre === plan); if (p && Number(valor) !== Number(p.precio)) setPlan('Personalizado'); }
  return <Modal titulo="Nuevo negocio" subtitulo="Se crea el negocio con su dueño y empieza la prueba." onClose={cerrar} ancho>
    <ErrorMessage error={action.error} />
    <form className="adm-modal-cuerpo" style={{ padding: 0 }} onSubmit={async e => { e.preventDefault(); const r = await action.run('/superadmin/forrajerias', { ...Object.fromEntries(new FormData(e.currentTarget)), plan, precioMensual: precio }); if (r?.ok) cerrar(); }}>
      <h3>Negocio</h3>
      <div className="form-grid">
        <Field name="nombre" title="Nombre del negocio" required />
        <label>Rubro<select name="rubro" defaultValue="forrajeria">{RUBROS.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
      </div>
      <h3>Dueño</h3>
      <div className="form-grid">
        <Field name="duenoNombre" title="Nombre del dueño" required />
        <Field name="duenoUsuario" title="Usuario del dueño" required autoComplete="off" />
        <Field name="duenoPassword" title="Contraseña inicial" type="password" minLength="10" required autoComplete="new-password" />
      </div>
      <h3>Suscripción</h3>
      <div className="form-grid">
        <label>Plan<select value={plan} onChange={e => elegirPlan(e.target.value)}>{planes.map(p => <option key={p.nombre} value={p.nombre}>{p.nombre} · {money(p.precio)}</option>)}<option value="Personalizado">Personalizado</option></select></label>
        <label>Precio mensual (ARS)<input type="number" min="1" value={precio} onChange={e => cambiarPrecio(e.target.value)} required /></label>
        <Field name="diasPrueba" title="Días de prueba (0 = sin prueba)" type="number" min="0" value="7" required />
      </div>
      <label className="adm-check"><input type="checkbox" name="cargarEjemplos" /> Cargar productos de ejemplo del rubro (para la prueba gratis)</label>
      <p className="adm-ayuda">Durante la prueba no se cobra. Al terminar se cobra el precio mensual (pago automático con Mercado Pago o transferencia). Si no paga, <strong>a los 2 días se bloquea solo</strong>.</p>
      <PieModal busy={action.busy} onCancel={cerrar} texto="Crear negocio" />
    </form>
  </Modal>;
}

// Ventana de la acción elegida para un negocio.
function AccionNegocio({ accion, planes, action, cerrar }) {
  const { tipo, negocio: f } = accion;
  const base = `/superadmin/forrajerias/${f.id}`;
  const [plan, setPlan] = useState(f.suscripcion?.planNombre || 'Personalizado');
  const [precio, setPrecio] = useState(f.precioMensual);
  async function enviar(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    const pedidos = {
      pago: () => action.run(`${base}/pago-excepcional`, { monto: Number(d.monto), referencia: `${Date.now()}${d.referencia ? `-${d.referencia}` : ''}`.slice(0, 80), motivo: `${d.medio}${d.referencia ? ` (operación ${d.referencia})` : ''}${d.nota ? `: ${d.nota}` : ''}` }),
      plan: () => action.run(`${base}/precio`, { nuevoPrecio: Number(precio), plan }, 'PUT'),
      dias: () => action.run(`${base}/dias-adicionales`, { dias: Number(d.dias), motivo: d.motivo || 'Días otorgados desde el panel' }),
      fecha: () => action.run(`${base}/vencimiento`, { fecha: d.fecha }, 'PUT'),
      rubro: () => action.run(`${base}/rubro`, { rubro: d.rubro }, 'PUT'),
      carne: () => action.run(`${base}/vende-carne`, { vendeCarne: !f.vendeCarne }, 'PUT'),
      clave: () => action.run(`${base}/clave-dueno`, { password: d.password }, 'PUT'),
      suspender: () => action.run(`${base}/estado`, { nuevoEstado: 'SUSPENDIDA', motivo: d.motivo || 'Suspensión desde el panel de administración' }, 'PUT'),
      baja: () => action.run(`${base}/baja`, { motivo: d.motivo || '' })
    };
    const r = await pedidos[tipo]();
    if (r?.ok) cerrar();
  }
  const titulos = { pago: 'Registrar pago', plan: 'Cambiar plan o precio', dias: f.estadoSuscripcion === 'PRUEBA' ? 'Sumar días de prueba' : 'Otorgar días', fecha: 'Cambiar fecha de fin', rubro: 'Cambiar rubro', carne: f.vendeCarne ? 'Sacarle la parte de carne' : 'También vende carne', clave: 'Cambiar clave del dueño', suspender: 'Suspender negocio', baja: 'Dar de baja' };
  const botones = { carne: f.vendeCarne ? 'Sacar' : 'Darle acceso', pago: 'Registrar pago', clave: 'Cambiar clave', suspender: 'Suspender', baja: 'Dar de baja' };
  return <Modal titulo={titulos[tipo]} subtitulo={`${f.nombre} · ${f.suscripcion?.planNombre || 'Sin plan'} · ${money(f.precioMensual)} / mes`} onClose={cerrar}>
    <ErrorMessage error={action.error} />
    <form className="adm-modal-cuerpo" style={{ padding: 0 }} onSubmit={enviar}>
      {tipo === 'pago' && <><div className="form-grid">
        <Field name="monto" title="Importe recibido (ARS)" type="number" min="1" step="0.01" value={f.precioMensual} required />
        <label>Cómo pagó<select name="medio" defaultValue="Transferencia"><option>Transferencia</option><option>Efectivo</option><option>Mercado Pago</option><option>Otro</option></select></label>
        <Field name="referencia" title="N.º de operación (opcional)" maxLength="40" />
        <Field name="nota" title="Nota (opcional)" maxLength="120" />
      </div><p className="adm-ayuda">Pagado hasta hoy: <strong>{soloFecha(f.fechaVencimiento)}</strong>. Se le suma <strong>un mes</strong> (desde esa fecha o desde hoy si ya venció) y se habilita si estaba bloqueado.</p></>}
      {tipo === 'plan' && <><div className="form-grid">
        <label>Plan<select value={plan} onChange={e => { setPlan(e.target.value); const p = planes.find(x => x.nombre === e.target.value); if (p) setPrecio(p.precio); }}>{planes.map(p => <option key={p.nombre} value={p.nombre}>{p.nombre} · {money(p.precio)}</option>)}<option value="Personalizado">Personalizado</option>{!planes.some(p => p.nombre === plan) && plan !== 'Personalizado' && <option value={plan}>{plan}</option>}</select></label>
        <label>Precio mensual (ARS)<input type="number" min="1" value={precio} onChange={e => setPrecio(e.target.value)} required /></label>
      </div><p className="adm-ayuda">Si ya activó el pago automático, Mercado Pago cobra el precio nuevo desde el próximo mes.</p></>}
      {tipo === 'dias' && <><div className="form-grid">
        <Field name="dias" title="Días a sumar" type="number" min="1" max="3650" value="7" required />
        <Field name="motivo" title="Motivo (opcional)" maxLength="120" />
      </div><p className="adm-ayuda">{f.estadoSuscripcion === 'PRUEBA' ? 'Está en prueba: los días se suman a la prueba.' : 'Los días se suman a su fecha de fin y queda al día.'}</p></>}
      {tipo === 'fecha' && <><div className="form-grid">
        <Field name="fecha" title="Pagado hasta (inclusive)" type="date" value={fechaInput(f.fechaVencimiento)} required />
      </div><p className="adm-ayuda">Si ponés una fecha pasada, entra en los 2 días para pagar o se bloquea.</p></>}
      {tipo === 'rubro' && <><label>Rubro<select name="rubro" defaultValue={f.rubro || 'forrajeria'}>{RUBROS.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
        <p className="adm-ayuda">Solo cambia sugerencias y ejemplos. No toca productos ni ventas. Ahora: <strong>{nombreRubro(f.rubro)}</strong>.</p></>}
      {tipo === 'carne' && <p className="adm-ayuda">{f.vendeCarne
        ? <>Deja de ver <strong>Carne</strong> en su menú. No se borra nada: si se la volvés a dar, encuentra todo como estaba.</>
        : <>Le aparece <strong>Carne</strong> en el menú, para cargar medias reses y cortes y ver la ganancia. Sigue siendo <strong>{nombreRubro(f.rubro)}</strong> y sus productos y ventas quedan igual. Lo ve al volver a ingresar.</>}</p>}
      {tipo === 'clave' && <><p className="adm-ayuda">Usuario para entrar: <strong>{f.usuarios?.find(u => u.rol === 'dueño')?.usuario || '—'}</strong>. La contraseña anterior deja de funcionar en el momento.</p>
        <Field name="password" title="Contraseña nueva (mínimo 8)" type="text" minLength="8" required autoComplete="off" /></>}
      {tipo === 'suspender' && <><p className="adm-ayuda">Se <strong>bloquea en el momento</strong>: puede ver su historial y cerrar la caja, pero no vender. Lo volvés a habilitar con <strong>Más → Reactivar</strong>.</p>
        <Field name="motivo" title="Motivo (opcional)" maxLength="200" /></>}
      {tipo === 'baja' && <><p className="adm-ayuda">Se <strong>bloquea en el momento</strong> y se <strong>cancela su pago automático</strong> para que no se le siga cobrando. Sus datos no se borran.</p>
        <Field name="motivo" title="Motivo (opcional)" maxLength="200" /></>}
      <PieModal busy={action.busy} onCancel={cerrar} texto={botones[tipo]} peligro={tipo === 'suspender' || tipo === 'baja'} />
    </form>
  </Modal>;
}

// Eliminar un negocio por completo (pensado para los de prueba). Hay que escribir el nombre exacto para confirmar.
function EliminarNegocio({ negocio: f, action, cerrar }) {
  const ruta = `/superadmin/forrajerias/${f.id}/eliminar`;
  const { data, error } = useData(ruta);
  const [texto, setTexto] = useState('');
  const c = data?.cuenta;
  const coincide = texto.trim() === String(f.nombre).trim();
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  async function enviar(e) { e.preventDefault(); if (!coincide) return; const r = await action.run(ruta, { confirmacion: texto }); if (r?.ok) cerrar(); }
  return <Modal titulo="Eliminar definitivamente" subtitulo={f.nombre} onClose={cerrar}>
    <ErrorMessage error={action.error || error} />
    <form className="adm-modal-cuerpo" style={{ padding: 0 }} onSubmit={enviar}>
      <p className="adm-ayuda"><strong>Se borra todo y no se puede deshacer:</strong> el negocio, sus usuarios (el dueño ya no va a poder entrar), productos, fotos, ventas, cajas, fiados, proveedores, facturas cargadas, pagos y suscripción.</p>
      {c ? <p className="adm-ayuda">Tiene {plural(c.productos, 'producto', 'productos')}, {plural(c.ventas, 'venta', 'ventas')}, {plural(c.usuarios, 'usuario', 'usuarios')}, {plural(c.clientes, 'cliente de fiado', 'clientes de fiado')} y {plural(c.pagos, 'pago registrado', 'pagos registrados')}.</p> : !error && <p className="adm-ayuda">Contando lo que tiene…</p>}
      {data?.pagoAutomatico && <p className="adm-ayuda">Tiene <strong>pago automático</strong>: primero se cancela en Mercado Pago para que no le sigan cobrando.</p>}
      {c?.facturasReales > 0 && <p className="error" role="alert">No se puede eliminar: emitió facturas electrónicas reales a ARCA y se tienen que conservar. Podés darlo de baja.</p>}
      <p className="adm-ayuda">Si es un cliente real, usá <strong>Dar de baja</strong>: lo bloquea sin borrar sus datos.</p>
      <label>Para confirmar, escribí el nombre del negocio: <strong>{f.nombre}</strong><input value={texto} onChange={e => setTexto(e.target.value)} autoComplete="off" /></label>
      <div className="adm-modal-pie"><button type="button" className="btn btn-secondary" onClick={cerrar}>Cancelar</button><button className="btn btn-danger" disabled={action.busy || !coincide || !c || c.facturasReales > 0}>{action.busy ? 'Eliminando…' : 'Eliminar todo'}</button></div>
    </form>
  </Modal>;
}

// Estado de la copia diaria a Google Drive (la deja deploy/respaldo-drive.sh en el servidor).
function EstadoRespaldo() {
  const { data } = useData('/superadmin/respaldo');
  const r = data?.respaldo;
  if (!r) return null;
  if (!r.configurado) return <p className="muted" style={{ fontSize: 13, margin: 0 }}>Copia a Drive: no configurada en esta computadora.</p>;
  const caja = (fondo, borde) => ({ background: fondo, border: `1px solid ${borde}`, borderRadius: 12, padding: '10px 14px', fontSize: 14 });
  const horas = (Date.now() - new Date(r.fecha)) / 3600000;
  const cuando = new Date(r.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (r.estado === 'OK' && horas <= 36) return <div role="status" style={caja('var(--primary-light)', '#a7f3d0')}>✔ <strong>Copia a Drive al día</strong> · la última se hizo {haceCuanto(r.fecha)} ({cuando})</div>;
  const motivo = r.estado === 'OK' ? `La última copia buena fue ${haceCuanto(r.fecha)} (${cuando}) y no se hizo ninguna desde entonces.` : `Falló el ${cuando}: ${r.detalle || 'sin detalle'}.`;
  return <div role="alert" style={caja('var(--danger-light)', '#fecaca')}>✖ <strong>La copia a Drive no está al día.</strong> {motivo}</div>;
}

// Uso del sistema: último ingreso y ventas de los últimos 7 días. En amarillo si no está vendiendo.
const haceCuanto = d => {
  if (!d) return 'nunca';
  const dias = Math.floor((Date.now() - new Date(d)) / 86400000);
  return dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${dias} días`;
};
function Uso({ f }) {
  const u = f.uso || {};
  const diasDesdeAlta = (Date.now() - new Date(f.fechaInicio || f.createdAt)) / 86400000;
  const quieto = f.estadoSuscripcion !== 'CANCELADA' && !u.ventas7d && diasDesdeAlta > 3;
  return <><span className={`adm-principal${quieto ? ' adm-aviso' : ''}`}>{u.ventas7d ? `${u.ventas7d} ${u.ventas7d === 1 ? 'venta' : 'ventas'} en 7 días` : 'Sin ventas en 7 días'}</span>
    <span className="adm-secundario">Entró {haceCuanto(u.ultimoIngreso)} · {u.productos || 0} productos{u.ultimaVenta && !u.ventas7d ? ` · últ. venta ${haceCuanto(u.ultimaVenta)}` : ''}</span></>;
}

// Negocios que vencen (o se cortan) en los próximos 7 días, ordenados por fecha.
function VencenPronto({ negocios, mirar }) {
  const limite = Date.now() + 7 * 86400000;
  const fechaCorte = f => new Date(f.estadoSuscripcion === 'TOLERANCIA' ? f.fechaLimiteTolerancia : f.fechaVencimiento).getTime();
  const lista = negocios.filter(f => ['PRUEBA', 'ACTIVA', 'TOLERANCIA'].includes(f.estadoSuscripcion) && fechaCorte(f) <= limite).sort((a, b) => fechaCorte(a) - fechaCorte(b));
  if (!lista.length) return null;
  return <section className="prm-vencen" aria-label="Vencen en los próximos 7 días">
    <h2>Vencen en los próximos 7 días <small className="muted">({lista.length})</small></h2>
    <ul>{lista.map(f => <li key={f.id}>
      <span className="adm-principal">{f.nombre}{f.promotor && <span className="adm-secundario">Promotor: {f.promotor.nombre}</span>}</span>
      <EstadoSuscripcion estado={f.estadoSuscripcion} />
      <span><Vencimiento f={f} /></span>
      <span style={{ textAlign: 'right' }}><button className="btn btn-secondary btn-sm" onClick={() => mirar(f)}>Mirar</button></span>
    </li>)}</ul>
  </section>;
}

// Aviso: el mismo comercio (email o teléfono) ya había usado una prueba.
function AvisosPruebas({ lista }) {
  if (!lista?.length) return null;
  return <div className="prm-alerta" role="status">
    <strong>⚠ Negocios que ya usaron más de una prueba (últimos 60 días)</strong>
    <ul>{lista.map(f => <li key={f.id}><strong>{f.nombre}</strong> usó {f.numeroPrueba} pruebas · lo dio de alta {f.promotor?.nombre || 'un promotor'} el {soloFecha(f.createdAt)} · {f.telefono || f.emailContacto}</li>)}</ul>
  </div>;
}

// Ventanas de la pestaña Promotores.
function AccionPromotor({ ventana, action, cerrar }) {
  const { tipo, promotor: p } = ventana;
  async function enviar(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    const r = tipo === 'nuevo'
      ? await action.run('/superadmin/promotores', d)
      : await action.run(`/superadmin/promotores/${p.id}/clave`, { password: d.password }, 'PUT');
    if (r?.ok) cerrar();
  }
  return <Modal titulo={tipo === 'nuevo' ? 'Nuevo promotor' : `Cambiar clave de ${p.nombre}`} subtitulo={tipo === 'nuevo' ? 'Va a poder dar de alta negocios con prueba y ver el ranking.' : `Usuario: ${p.usuario}`} onClose={cerrar}>
    <ErrorMessage error={action.error} />
    <form className="adm-modal-cuerpo" style={{ padding: 0 }} onSubmit={enviar}>
      {tipo === 'nuevo' && <div className="form-grid">
        <Field name="nombre" title="Nombre y apellido" required maxLength="120" />
        <Field name="usuario" title="Usuario para entrar" required maxLength="80" autoComplete="off" autoCapitalize="none" />
        <Field name="email" title="Email (opcional)" type="email" maxLength="120" />
      </div>}
      <Field name="password" title={tipo === 'nuevo' ? 'Contraseña inicial (mínimo 8)' : 'Contraseña nueva (mínimo 8)'} type="text" minLength="8" required autoComplete="off" />
      <PieModal busy={action.busy} onCancel={cerrar} texto={tipo === 'nuevo' ? 'Crear promotor' : 'Cambiar clave'} />
    </form>
  </Modal>;
}

function PestanaPromotores({ datos, action }) {
  const [ventana, setVentana] = useState(null);
  const [verPagadas, setVerPagadas] = useState(false);
  const abrir = (tipo, promotor = null) => { action.limpiar(); setVentana({ tipo, promotor }); };
  const promotores = datos?.promotores || [];
  const comisiones = datos?.comisiones || [];
  const aCobrar = comisiones.filter(c => c.estado === 'A_COBRAR');
  const pagadas = comisiones.filter(c => c.estado === 'PAGADA');
  function marcarPagada(c) {
    const nota = window.prompt(`Marcar como pagada la comisión de ${money(c.monto)} a ${c.promotor?.nombre || 'el promotor'}.\nNota (opcional, ej.: transferencia):`, '');
    if (nota !== null) action.run(`/superadmin/comisiones/${c.id}/pagar`, { nota });
  }
  function cambiarEstado(p) {
    if (p.activo && !window.confirm(`¿Pausar a ${p.nombre}? No va a poder entrar; sus negocios siguen igual.`)) return;
    action.run(`/superadmin/promotores/${p.id}/estado`, { activo: !p.activo }, 'PUT');
  }
  const oculto = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' };
  return <>
    <div className="adm-cabecera">
      <div><h2>Promotores</h2><p className="muted">Dan de alta negocios con {datos?.diasPrueba || 2} días de prueba y cobran la primera cuota.</p></div>
      <div className="adm-cabecera-acciones"><button className="btn btn-primary" onClick={() => abrir('nuevo')}>+ Nuevo promotor</button></div>
    </div>
    <AvisosPruebas lista={datos?.pruebasRepetidas} />
    <form className="prm-panel prm-meta-form" onSubmit={e => { e.preventDefault(); action.run('/superadmin/meta-promotores', { cantidad: Number(new FormData(e.currentTarget).get('cantidad')) }, 'PUT'); }}>
      <label>Meta del mes (negocios que pagan)<input name="cantidad" type="number" min="0" max="1000" defaultValue={datos?.meta || 0} key={datos?.meta} /></label>
      <button className="btn btn-secondary" disabled={action.busy}>Guardar meta</button>
      <p className="prm-ayuda" style={{ flexBasis: '100%' }}>La ven todos los promotores con su avance. 0 = sin meta.</p>
    </form>
    <section className="adm-lista" aria-label="Lista de promotores">
      {promotores.length ? <table className="adm-tabla">
        <thead><tr><th>Promotor</th><th>Negocios</th><th>Vendidos</th><th>A cobrar</th><th className="adm-col-acciones"><span style={oculto}>Acciones</span></th></tr></thead>
        <tbody>{promotores.map(p => <tr key={p.id} className={p.activo ? '' : 'adm-fila-baja'}>
          <td data-label="Negocio"><span className="adm-principal">{p.nombre}{!p.activo && ' (pausado)'}</span><span className="adm-secundario">Usuario {p.usuario} · entró {haceCuanto(p.ultimoAcceso)}</span></td>
          <td data-label="Plan"><span className="adm-principal">{p.negocios} negocios</span><span className="adm-secundario">{p.enPrueba} en prueba · {p.alDia} al día</span></td>
          <td data-label="Estado"><span className="adm-principal">{p.vendidosMes} este mes</span><span className="adm-secundario">{p.vendidosTotal} en total</span></td>
          <td data-label="Pagado hasta"><span className="adm-principal">{money(p.aCobrar)}</span><span className="adm-secundario">a cobrar</span></td>
          <td className="adm-col-acciones"><div className="adm-acciones">
            <button className="btn btn-secondary btn-sm" disabled={action.busy} onClick={() => abrir('clave', p)}>Cambiar clave</button>
            <button className={`btn btn-sm ${p.activo ? 'btn-secondary' : 'btn-primary'}`} disabled={action.busy} onClick={() => cambiarEstado(p)}>{p.activo ? 'Pausar' : 'Activar'}</button>
          </div></td>
        </tr>)}</tbody>
      </table> : <p className="adm-vacio">Todavía no hay promotores. Creá el primero con <strong>+ Nuevo promotor</strong>.</p>}
    </section>
    <section className="prm-panel" aria-label="Comisiones a pagar">
      <h2>Comisiones a pagar <small className="muted">({aCobrar.length} · {money(aCobrar.reduce((s, c) => s + Number(c.monto), 0))})</small></h2>
      <p className="prm-ayuda">Se generan solas cuando un negocio paga su <strong>primera cuota</strong>. Marcalas cuando le pagues al promotor.</p>
      {aCobrar.length ? <div className="table-scroll"><table><thead><tr><th>Promotor</th><th>Negocio</th><th>Pagó el</th><th>Importe</th><th></th></tr></thead><tbody>
        {aCobrar.map(c => <tr key={c.id}><td>{c.promotor?.nombre || `#${c.promotorId}`}</td><td>{c.forrajeria?.nombre || `#${c.forrajeriaId}`}</td><td>{soloFecha(c.createdAt)}</td><td>{money(c.monto)}</td><td><button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => marcarPagada(c)}>Marcar pagada</button></td></tr>)}
      </tbody></table></div> : <p className="prm-vacio">No hay comisiones pendientes.</p>}
      {pagadas.length > 0 && <div><button type="button" className="btn btn-secondary btn-sm" onClick={() => setVerPagadas(v => !v)}>{verPagadas ? 'Ocultar pagadas' : `Ver pagadas (${pagadas.length})`}</button>
        {verPagadas && <div className="table-scroll" style={{ marginTop: 10 }}><table><thead><tr><th>Promotor</th><th>Negocio</th><th>Importe</th><th>Pagada el</th><th>Nota</th></tr></thead><tbody>
          {pagadas.map(c => <tr key={c.id}><td>{c.promotor?.nombre || `#${c.promotorId}`}</td><td>{c.forrajeria?.nombre || `#${c.forrajeriaId}`}</td><td>{money(c.monto)}</td><td>{soloFecha(c.fechaPagada)}</td><td>{c.nota || '—'}</td></tr>)}
        </tbody></table></div>}
      </div>}
    </section>
    {datos && <RankingPromotores ranking={datos.ranking} meta={datos.meta} />}
    {ventana && <AccionPromotor ventana={ventana} action={action} cerrar={() => setVentana(null)} />}
  </>;
}

// ---------- Catálogo de productos (referencia para todos los negocios, sin precios) ----------
// Productos que cargaron los negocios con un código que el catálogo no tiene. Se revisan y se agregan con un clic.
function SugerenciaFila({ s, onListo }) {
  const [d, setD] = useState({ nombre: s.nombre, marca: s.marca, contenido: s.contenido, categoria: s.categoria, conFoto: !!s.imagen });
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const campo = k => e => setD(v => ({ ...v, [k]: e.target.value }));
  async function hacer(accion) {
    setBusy(accion); setError('');
    try {
      const r = await apiFetch(`/catalogo-referencia/sugerencias/${accion}`, { method: 'POST', body: JSON.stringify({ codigo: s.codigo, ...d }) });
      onListo(s.clave, r.mensaje, accion === 'aprobar');
    } catch (e) { setError(e.message); setBusy(''); }
  }
  return <div className="cr-sug">
    <span className="cr-sug-foto">{s.imagen && d.conFoto ? <img src={s.imagen} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} /> : <small>Sin foto</small>}</span>
    <div className="cr-sug-datos">
      <input aria-label="Nombre" value={d.nombre} maxLength={200} onChange={campo('nombre')} />
      <div className="cr-sug-fila">
        <input aria-label="Marca" placeholder="Marca" value={d.marca} maxLength={100} onChange={campo('marca')} />
        <input aria-label="Contenido" placeholder="Contenido (500 g)" value={d.contenido} maxLength={40} onChange={campo('contenido')} />
        <input aria-label="Categoría" placeholder="Categoría" value={d.categoria} maxLength={100} onChange={campo('categoria')} />
      </div>
      <small className="muted">Código {s.codigo} · {s.negocios === 1 ? 'lo cargó 1 negocio' : `lo cargaron ${s.negocios} negocios`}{s.otrosNombres.length ? ` · también lo llamaron: ${s.otrosNombres.join(' / ')}` : ''}</small>
      {s.imagen && <label className="cr-sug-check"><input type="checkbox" checked={d.conFoto} onChange={e => setD(v => ({ ...v, conFoto: e.target.checked }))} /> Usar esta foto</label>}
      {error && <small className="error" role="alert">{error}</small>}
    </div>
    <div className="cr-sug-botones">
      <button type="button" className="btn btn-primary" disabled={!!busy || !d.nombre.trim()} onClick={() => hacer('aprobar')}>{busy === 'aprobar' ? 'Agregando…' : 'Agregar al catálogo'}</button>
      <button type="button" className="btn" disabled={!!busy} onClick={() => hacer('descartar')}>{busy === 'descartar' ? 'Descartando…' : 'Descartar'}</button>
    </div>
  </div>;
}
function SugerenciasNegocios({ onCambio }) {
  const datos = useData('/catalogo-referencia/sugerencias');
  const [hechos, setHechos] = useState([]), [aviso, setAviso] = useState('');
  const lista = (datos.data?.sugerencias || []).filter(s => !hechos.includes(s.clave));
  const total = Math.max(0, (datos.data?.total || 0) - hechos.length);
  function listo(clave, mensaje, agregado) {
    setHechos(h => [...h, clave]); setAviso(mensaje);
    if (agregado) onCambio();
  }
  return <section className="panel" style={{ display: 'grid', gap: 10 }}>
    <strong>Sugerencias de los negocios {datos.data ? `(${total})` : ''}</strong>
    <small className="muted">Productos con código de barras que cargaron los negocios y que el catálogo no tiene. Revisá el nombre y agregalo para que a los demás negocios se les complete solo. Se ve cuántos negocios lo cargaron, nunca cuáles ni sus precios.</small>
    {aviso && <small className="success" role="status" style={{ margin: 0 }}>{aviso}</small>}
    <ErrorMessage error={datos.error} />
    {datos.data && !lista.length && <small className="muted">No hay sugerencias nuevas.</small>}
    {lista.map(s => <SugerenciaFila key={s.clave} s={s} onListo={listo} />)}
    {total > lista.length && lista.length > 0 && <small className="muted">Se muestran {lista.length} de {total}. <button type="button" className="btn" onClick={() => { setHechos([]); datos.load(); }}>Ver más</button></small>}
  </section>;
}
function PestanaCatalogo() {
  const resumen = useData('/catalogo-referencia/resumen');
  const [archivo, setArchivo] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [resultado, setResultado] = useState(null);
  async function subir(e) {
    e.preventDefault();
    if (!archivo) return;
    setBusy(true); setError(''); setResultado(null);
    try {
      const body = new FormData(); body.append('archivo', archivo);
      setResultado(await apiFetch('/catalogo-referencia/importacion', { method: 'POST', body }));
      setArchivo(null); e.target.reset(); await resumen.load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const r = resumen.data;
  return <div className="cr-panel">
    <p className="muted" style={{ margin: 0 }}>Productos conocidos que completan solos los datos cuando un negocio carga un producto nuevo: escanea el código o escribe «puré» y aparecen nombre, marca, categoría y foto. <strong>No tiene precios</strong>: cada negocio pone los suyos.</p>
    <div className="cr-numeros">
      <div><strong>{r ? r.total.toLocaleString('es-AR') : '…'}</strong><small>productos en el catálogo</small></div>
      <div><strong>{r ? r.conFoto.toLocaleString('es-AR') : '…'}</strong><small>con foto</small></div>
      <div><strong style={{ fontSize: 16 }}>{r?.actualizado ? date(r.actualizado) : '—'}</strong><small>última actualización</small></div>
    </div>
    <form className="panel" onSubmit={subir} style={{ display: 'grid', gap: 10 }}>
      <strong>Subir o actualizar el catálogo</strong>
      <small className="muted">Planilla .xlsx o .csv con las columnas: <b>Código de barras</b>, <b>Nombre</b>, Marca, Contenido, Categoría y Foto (enlace). Los productos que ya estaban se actualizan; no se borra ninguno. Las fotos se bajan una sola vez.</small>
      <input type="file" accept=".xlsx,.xls,.csv" onChange={e => setArchivo(e.target.files?.[0] || null)} aria-label="Planilla del catálogo" />
      <div><button className="btn btn-primary" disabled={!archivo || busy}>{busy ? 'Cargando… (con fotos puede tardar unos minutos)' : 'Subir catálogo'}</button></div>
    </form>
    <ErrorMessage error={error || resumen.error} />
    {resultado && <div className="panel" role="status" style={{ display: 'grid', gap: 8 }}>
      <strong className="success" style={{ margin: 0 }}>{resultado.mensaje}</strong>
      <span>{resultado.actualizados.toLocaleString('es-AR')} actualizados · fotos: {resultado.fotos.bajadas} nuevas, {resultado.fotos.yaEstaban} ya estaban{resultado.fotos.fallidas ? `, ${resultado.fotos.fallidas} no se pudieron bajar` : ''}.</span>
      {resultado.erroresTotal > 0 && <><small>{resultado.erroresTotal} avisos{resultado.erroresTotal > resultado.errores.length ? ` (se muestran los primeros ${resultado.errores.length})` : ''}:</small><ul className="cr-errores">{resultado.errores.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
    </div>}
    <SugerenciasNegocios onCambio={resumen.load} />
  </div>;
}

export function AdminPage() {
  const { entrarAMirar } = useAuth();
  const lista = useData('/superadmin/forrajerias');
  const config = useData('/superadmin/configuracion');
  const resumen = useData('/superadmin/dashboard');
  const historial = useData('/superadmin/auditoria');
  const promos = useData('/superadmin/promotores');
  const recargar = async () => { await Promise.all([lista.load(), resumen.load(), historial.load(), promos.load()]); };
  const action = useAction(recargar);
  const accionConfig = useAction(config.load);
  const planes = config.data?.planes || [{ nombre: 'Chico', precio: 15000 }, { nombre: 'Grande', precio: 25000 }];
  const [ventana, setVentana] = useState(null);
  const [filtro, setFiltro] = useState('TODOS');
  const [busqueda, setBusqueda] = useState('');
  const [filtroPromotor, setFiltroPromotor] = useState('');
  const [pestana, setPestana] = useState('negocios');
  const [aviso, setAviso] = useState(null);

  // Aviso flotante con el resultado de cada acción.
  useEffect(() => { const texto = action.success || accionConfig.success; if (texto) setAviso({ texto }); }, [action.success, accionConfig.success]);
  useEffect(() => { if (!ventana && action.error) setAviso({ texto: action.error, error: true }); }, [action.error]);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(null), 4500); return () => clearTimeout(t); }, [aviso]);

  const abrir = (tipo, negocio = null) => { action.limpiar(); accionConfig.limpiar(); setVentana({ tipo, negocio }); };
  const cerrar = () => setVentana(null);
  // Entrar a mirar: abre el negocio como lo ve el dueño, sin poder cambiar nada.
  async function mirar(f) {
    const r = await action.run(`/superadmin/forrajerias/${f.id}/mirar`, {});
    if (r?.ok) entrarAMirar(r);
  }
  const negocios = lista.data?.forrajerias || [];
  const promotores = promos.data?.promotores || [];
  const cuenta = estado => negocios.filter(f => f.estadoSuscripcion === estado).length;
  const texto = busqueda.trim().toLowerCase();
  const visibles = negocios.filter(f => (filtro === 'TODOS' || f.estadoSuscripcion === filtro)
    && (!filtroPromotor || (filtroPromotor === 'ninguno' ? !f.promotorId : String(f.promotorId) === filtroPromotor))
    && (!texto || [f.nombre, f.suscripcion?.planNombre, nombreRubro(f.rubro), f.promotor?.nombre].some(v => String(v || '').toLowerCase().includes(texto))));
  const kpis = [['TODOS', 'Clientes', negocios.length], ['PRUEBA', 'En prueba', cuenta('PRUEBA')], ['ACTIVA', 'Al día', cuenta('ACTIVA')], ['TOLERANCIA', 'Para pagar', cuenta('TOLERANCIA')], ['SUSPENDIDA', 'Bloqueados', cuenta('SUSPENDIDA')], ['CANCELADA', 'De baja', cuenta('CANCELADA')]];
  const pendientesComision = (promos.data?.comisiones || []).filter(c => c.estado === 'A_COBRAR').length;
  const oculto = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' };

  return <div className="adm">
    <div className="adm-cabecera">
      <div><h1>Administración de negocios</h1><p className="muted">Clientes, suscripciones mensuales, promotores y acceso al sistema.</p></div>
      {pestana === 'negocios' && <div className="adm-cabecera-acciones">
        <button className="btn btn-secondary" onClick={() => abrir('config')} disabled={!config.data}>⚙ Planes y cobro</button>
        <button className="btn btn-primary" onClick={() => abrir('alta')}>+ Nuevo negocio</button>
      </div>}
    </div>
    <div className="prm-tabs" role="tablist" aria-label="Secciones">
      <button type="button" role="tab" aria-selected={pestana === 'negocios'} onClick={() => setPestana('negocios')}>Negocios</button>
      <button type="button" role="tab" aria-selected={pestana === 'promotores'} onClick={() => setPestana('promotores')}>Promotores{pendientesComision > 0 ? ` · ${pendientesComision} a pagar` : ''}</button>
      <button type="button" role="tab" aria-selected={pestana === 'catalogo'} onClick={() => setPestana('catalogo')}>Catálogo de productos</button>
    </div>
    <ErrorMessage error={lista.error || config.error || promos.error} />
    <EstadoRespaldo />

    {pestana === 'catalogo' ? <PestanaCatalogo /> : pestana === 'promotores' ? <PestanaPromotores datos={promos.data} action={action} /> : <>
      <AvisosPruebas lista={promos.data?.pruebasRepetidas} />
      <VencenPronto negocios={negocios} mirar={mirar} />

      <div className="adm-kpis">
        {kpis.map(([estado, titulo, n]) => <button type="button" key={estado} className="adm-kpi" aria-pressed={filtro === estado} onClick={() => setFiltro(estado)}><span>{estado !== 'TODOS' && <i className={`adm-punto adm-punto-${estado.toLowerCase()}`} />}{titulo}</span><strong>{n}</strong></button>)}
        <div className="adm-kpi adm-kpi-cobrado"><span>Cobrado</span><strong>{money(resumen.data?.metricas?.totalCobrado)}</strong></div>
      </div>

      <section className="adm-lista" aria-label="Negocios">
        <div className="adm-barra">
          <label className="adm-buscar"><span className="sr-only" style={oculto}>Buscar negocio</span><input type="search" placeholder="Buscar por nombre, plan o rubro…" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></label>
          {promotores.length > 0 && <label><span style={oculto}>Filtrar por promotor</span><select value={filtroPromotor} onChange={e => setFiltroPromotor(e.target.value)}><option value="">Todos los promotores</option>{promotores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}<option value="ninguno">Sin promotor</option></select></label>}
          <div className="adm-filtros" role="group" aria-label="Filtrar por estado">
            {FILTROS.map(([estado, nombre]) => <button type="button" key={estado} className="adm-filtro" aria-pressed={filtro === estado} onClick={() => setFiltro(estado)}>{nombre}<small>{estado === 'TODOS' ? negocios.length : cuenta(estado)}</small></button>)}
          </div>
        </div>
        {visibles.length ? <table className="adm-tabla">
          <thead><tr><th>Negocio</th><th>Plan</th><th>Estado</th><th>Pagado hasta</th><th>Uso</th><th className="adm-col-acciones"><span style={oculto}>Acciones</span></th></tr></thead>
          <tbody>{visibles.map(f => <tr key={f.id} className={f.estadoSuscripcion === 'CANCELADA' ? 'adm-fila-baja' : ''}>
            <td data-label="Negocio"><span className="adm-principal">{f.nombre}{f.numeroPrueba > 1 && <span className="prm-etiqueta">{f.numeroPrueba}.ª prueba</span>}</span><span className="adm-secundario">{nombreRubro(f.rubro)}{f.vendeCarne && f.rubro !== 'carniceria' ? ' + Carne' : ''} · desde {soloFecha(f.fechaInicio)}{f.promotor ? ` · Promotor: ${f.promotor.nombre}` : ''}</span></td>
            <td data-label="Plan"><span className="adm-principal">{f.suscripcion?.planNombre || '—'}</span><span className="adm-secundario">{money(f.precioMensual)} / mes</span></td>
            <td data-label="Estado"><EstadoSuscripcion estado={f.estadoSuscripcion} /></td>
            <td data-label="Pagado hasta"><Vencimiento f={f} /></td>
            <td data-label="Uso"><Uso f={f} /></td>
            <td className="adm-col-acciones"><div className="adm-acciones">
              <button className="btn btn-primary btn-sm" disabled={action.busy} onClick={() => abrir('pago', f)}>Registrar pago</button>
              <button className="btn btn-secondary btn-sm" disabled={action.busy} onClick={() => mirar(f)} title="Ver el sistema como lo ve el dueño, sin poder cambiar nada">Mirar</button>
              <MenuMas f={f} busy={action.busy} abrir={abrir} reactivar={() => action.run(`/superadmin/forrajerias/${f.id}/reactivar`, {})} />
            </div></td>
          </tr>)}</tbody>
        </table> : <p className="adm-vacio">{negocios.length ? 'No hay negocios con ese filtro.' : <>Todavía no hay negocios. Creá el primero con <strong>+ Nuevo negocio</strong>.</>}</p>}
      </section>

      <details className="adm-plegable"><summary><span>Pagos recientes<small>{(resumen.data?.pagosRecientes || []).length} registrados</small></span></summary>
        <Table columns={['Cliente', 'Fecha', 'Estado', 'Importe']} rows={(resumen.data?.pagosRecientes || []).map(p => [p.forrajeria?.nombre, date(p.createdAt), p.estado === 'approved' ? 'Aprobado' : p.estado, money(p.monto)])} />
      </details>
      <details className="adm-plegable"><summary><span>Auditoría administrativa<small>últimos movimientos</small></span></summary>
        <Table columns={['Fecha', 'Negocio', 'Acción', 'Detalle']} rows={(historial.data?.auditoria || []).map(a => [date(a.createdAt), negocios.find(f => f.id === a.forrajeriaId)?.nombre || a.forrajeriaId || '—', a.accion, a.detalles])} />
      </details>
    </>}

    {ventana?.tipo === 'alta' && <FormularioAlta planes={planes} action={action} cerrar={cerrar} />}
    {ventana?.tipo === 'config' && config.data && <ConfiguracionCobro config={config.data} action={accionConfig} cerrar={cerrar} />}
    {ventana?.tipo === 'eliminar' && ventana.negocio && <EliminarNegocio key={`eliminar-${ventana.negocio.id}`} negocio={ventana.negocio} action={action} cerrar={cerrar} />}
    {ventana?.negocio && ventana.tipo !== 'eliminar' && <AccionNegocio key={`${ventana.tipo}-${ventana.negocio.id}`} accion={ventana} planes={planes} action={action} cerrar={cerrar} />}
    {aviso && <div className={`adm-toast${aviso.error ? ' adm-toast-error' : ''}`} role={aviso.error ? 'alert' : 'status'}>{aviso.texto}</div>}
  </div>;
}

export {default as ProveedoresPage} from './ProveedoresPage';

export function UsuariosPage() {
  const {data,error,load}=useData('/usuarios'); const action=useAction(load);
  const {usuario,cambiarModoFacil}=useAuth(); const permisos=useData('/autorizaciones');
  // El propio se cambia por la sesión, para que la pantalla cambie en el momento.
  const facil=u=>u.id===usuario.id?cambiarModoFacil(!u.modoFacil).then(load).catch(()=>load()):action.run(`/usuarios/${u.id}/modo-facil`,{modoFacil:!u.modoFacil},'PUT');
  const queHizo=a=>a.accion==='llego_mercaderia'?`Sumar al stock lo que llegó${a.productos?` (${a.productos} producto${a.productos===1?'':'s'})`:''}`:a.accion==='anular_venta'?`Anular la venta ${a.ventaId?`#${a.ventaId}`:''}${a.motivo?` (${a.motivo})`:''}`:a.accion==='precio_manual_venta'||a.accion==='precio_venta'?`Cobrar ${pesos(a.precioCobrado)}${a.precioLista?` en lugar de ${pesos(a.precioLista)}`:''}${a.ventaId?` (venta #${a.ventaId})`:''}`:`Descuento de ${pesos(a.importe)}${a.ventaId?` (venta #${a.ventaId})`:''}`;
  return <><h1>Equipo de trabajo</h1><p>Acceso de vendedores a tu negocio.</p><ErrorMessage error={error}/><Status action={action}/><form className="panel" onSubmit={e=>{e.preventDefault();action.run('/usuarios/vendedores',Object.fromEntries(new FormData(e.currentTarget)));}}><h2>Crear vendedor</h2><div className="form-grid"><Field name="nombre" title="Nombre" required/><Field name="usuario" title="Usuario" required/><Field name="password" title="Contraseña inicial" type="password" minLength="10" required/><Field name="email" title="Correo" type="email"/></div><label className="eq-facil"><input type="checkbox" name="modoFacil"/> Modo fácil - letra grande (botones grandes y pasos simples)</label><div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Crear vendedor</button></div></form><div className="panel"><Table columns={['Nombre','Usuario','Rol','Modo fácil','Estado','']} rows={(data?.usuarios||[]).map(u=>[u.nombre,u.usuario,u.rol,<button type="button" role="switch" aria-checked={!!u.modoFacil} aria-label={`Modo fácil de ${u.nombre}`} className={`mf-switch mf-switch-tabla${u.modoFacil?' activo':''}`} disabled={action.busy} onClick={()=>facil(u)}><span className="mf-switch-perilla" aria-hidden="true"/> <span>{u.modoFacil?'Sí':'No'}</span></button>,u.activo?'Activo':'Desactivado',u.rol==='vendedor'?<button className="btn btn-secondary" disabled={action.busy} onClick={()=>action.run(`/usuarios/${u.id}/estado`,{activo:!u.activo},'PUT')}>{u.activo?'Desactivar':'Activar'}</button>:''])}/></div><div className="panel"><h2>Permisos dados con tu clave</h2><p>El vendedor necesita la clave del dueño para cambiar un precio, hacer un descuento, anular una venta o sumar al stock lo que llegó. Acá ves quién lo pidió y quién lo autorizó.</p><ErrorMessage error={permisos.error}/>{permisos.data&&!permisos.data.autorizaciones.length?<p>Todavía no hubo ninguno.</p>:<Table columns={['Fecha','Qué','Lo pidió','Lo autorizó']} rows={(permisos.data?.autorizaciones||[]).map(a=>[date(a.fecha),queHizo(a),a.pidio,a.rechazada?'Clave equivocada':a.autorizo])}/>}</div></>;
}

export {default as ReportesPage} from './ReportesPage';
