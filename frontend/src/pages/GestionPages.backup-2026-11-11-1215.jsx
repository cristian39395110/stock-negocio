import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { RUBROS, nombreRubro } from '../services/rubros';
const money = n => Number(n || 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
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
  return { run, busy, error, success };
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
        {s.estado === 'PRUEBA' && <p>Tu período de prueba termina el <strong>{soloFecha(s.fechaVencimiento)}</strong>. Después se empieza a cobrar la suscripción mensual.</p>}
        {s.estado === 'ACTIVA' && <p>Pagado hasta el <strong>{soloFecha(s.fechaVencimiento)}</strong>.</p>}
        {s.estado === 'TOLERANCIA' && <p className="notice">Tu suscripción venció. Tenés hasta el <strong>{date(s.fechaLimiteTolerancia)}</strong> para pagar; después el sistema se bloquea.</p>}
        {s.estado === 'SUSPENDIDA' && <p className="notice">El sistema está bloqueado por falta de pago. Podés ver tu historial y cerrar la caja; al pagar se habilita de nuevo.</p>}
        {s.estado === 'CANCELADA' && <p className="notice">La suscripción está dada de baja. Para volver a usar el sistema, comunicate con el administrador.</p>}
        <button className="btn btn-secondary" onClick={load}>Actualizar estado</button>
      </div>
      {s.estado !== 'CANCELADA' && <div className="form-grid">
        <div className="panel">
          <h2>Débito automático</h2>
          <p>Se te cobra {money(s.precioMensual)} todos los meses con Mercado Pago, sin que tengas que hacer nada.{s.estado === 'PRUEBA' ? ' El primer cobro es cuando termina la prueba.' : ''}</p>
          {s.enlacePagoMercadoPago
            ? <a className="btn btn-primary" href={s.enlacePagoMercadoPago} target="_blank" rel="noopener noreferrer">Activar débito automático</a>
            : <p className="muted">{s.avisoDebito || 'El débito automático todavía no está disponible. Podés pagar por transferencia.'}</p>}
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
      <details className="panel"><summary>Pausar o cancelar el débito automático</summary>
        <p className="muted">Pausar o cancelar bloquea nuevas operaciones del sistema.</p>
        <div className="toolbar"><button className="btn btn-secondary" disabled={action.busy} onClick={()=>{if(confirm('Pausar la suscripción bloquea nuevas operaciones. ¿Continuar?'))action.run('/suscripciones/estado',{estado:'paused'});}}>Pausar suscripción</button><button className="btn btn-secondary" disabled={action.busy} onClick={()=>{if(confirm('¿Cancelar la suscripción y bloquear nuevas operaciones?'))action.run('/suscripciones/estado',{estado:'cancelled'});}}>Cancelar suscripción</button></div>
      </details>
    </>}</>;
}

// ---------- Panel del superadmin: negocios y suscripciones ----------
function ConfiguracionCobro({ config, onGuardado }) {
  const action = useAction(onGuardado);
  const [planes, setPlanes] = useState(config.planes);
  useEffect(() => { setPlanes(config.planes); }, [config]);
  const t = config.transferencia || {};
  const cambiar = (i, campo, valor) => setPlanes(ps => ps.map((p, j) => j === i ? { ...p, [campo]: valor } : p));
  return <details className="panel"><summary><strong>Planes y tus datos para cobrar por transferencia</strong></summary>
    <Status action={action} />
    <form onSubmit={e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); action.run('/superadmin/configuracion', { planes: planes.map(p => ({ nombre: p.nombre, precio: Number(p.precio) })), transferencia: { alias: f.alias, cbu: f.cbu, titular: f.titular, banco: f.banco } }, 'PUT'); }}>
      <h3>Planes (precio mensual por tamaño de local)</h3>
      {planes.map((p, i) => <div className="form-grid" key={i}>
        <label>Nombre del plan<input value={p.nombre} onChange={e => cambiar(i, 'nombre', e.target.value)} required maxLength="40" /></label>
        <label>Precio mensual (ARS)<input type="number" min="1" value={p.precio} onChange={e => cambiar(i, 'precio', e.target.value)} required /></label>
        <div className="toolbar"><button type="button" className="btn btn-secondary" disabled={planes.length <= 1} onClick={() => setPlanes(ps => ps.filter((_, j) => j !== i))}>Quitar</button></div>
      </div>)}
      <div className="toolbar"><button type="button" className="btn btn-secondary" disabled={planes.length >= 10} onClick={() => setPlanes(ps => [...ps, { nombre: '', precio: '' }])}>Agregar plan</button></div>
      <p className="muted">Cambiar el precio de un plan no cambia lo que pagan los negocios que ya existen: a esos se les cambia con "Plan o precio".</p>
      <h3>Tus datos para que los comercios te transfieran</h3>
      <div className="form-grid">
        <Field name="alias" title="Alias" value={t.alias} key={`a${t.alias}`} />
        <Field name="cbu" title="CVU o CBU" value={t.cbu} key={`c${t.cbu}`} inputMode="numeric" />
        <Field name="titular" title="Titular" value={t.titular} key={`t${t.titular}`} />
        <Field name="banco" title="Banco o billetera" value={t.banco} key={`b${t.banco}`} />
      </div>
      <div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Guardar planes y datos</button></div>
    </form>
  </details>;
}

function FormularioAlta({ planes, action }) {
  const [plan, setPlan] = useState(planes[0]?.nombre || 'Personalizado');
  const [precio, setPrecio] = useState(planes[0]?.precio || 15000);
  useEffect(() => { if (planes[0] && plan === planes[0].nombre) setPrecio(planes[0].precio); }, [planes]);
  function elegirPlan(nombre) { setPlan(nombre); const p = planes.find(x => x.nombre === nombre); if (p) setPrecio(p.precio); }
  function cambiarPrecio(valor) { setPrecio(valor); const p = planes.find(x => x.nombre === plan); if (p && Number(valor) !== Number(p.precio)) setPlan('Personalizado'); }
  return <form className="panel" onSubmit={async e => { e.preventDefault(); const form = e.currentTarget; const r = await action.run('/superadmin/forrajerias', { ...Object.fromEntries(new FormData(form)), plan, precioMensual: precio }); if (r?.ok) form.reset(); }}>
    <h2>Registrar negocio</h2>
    <div className="form-grid">
      {[['nombre','Nombre del negocio'],['duenoNombre','Nombre del dueño'],['duenoUsuario','Usuario del dueño']].map(([n,t]) => <Field key={n} name={n} title={t} required />)}
      <Field name="duenoPassword" title="Contraseña inicial" type="password" minLength="10" required />
      <Field name="emailContacto" title="Correo del dueño (para el débito automático)" type="email" />
      <label>Plan<select value={plan} onChange={e => elegirPlan(e.target.value)}>{planes.map(p => <option key={p.nombre} value={p.nombre}>{p.nombre} ({money(p.precio)} / mes)</option>)}<option value="Personalizado">Personalizado</option></select></label>
      <label>Precio mensual (ARS)<input type="number" min="1" value={precio} onChange={e => cambiarPrecio(e.target.value)} required /></label>
      <Field name="diasPrueba" title="Días de prueba (0 = sin prueba)" type="number" min="0" value="7" required />
      <label>Rubro<select name="rubro" aria-label="Rubro" defaultValue="forrajeria">{RUBROS.map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
      <label style={{display:"flex",alignItems:"center",gap:"8px"}}><input type="checkbox" name="cargarEjemplos" aria-label="Cargar productos de ejemplo" style={{width:"auto"}} /> Cargar productos de ejemplo del rubro (para la prueba gratis)</label>
    </div>
    <p className="muted">Durante los días de prueba no se cobra. Al terminar, se cobra el precio mensual (débito automático o transferencia). Si no paga, a los 2 días se bloquea solo.</p>
    <div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Crear negocio y dueño</button></div>
  </form>;
}

// Formulario de la acción elegida para un negocio (pago, plan, días o fecha de fin).
function AccionNegocio({ accion, planes, action, cerrar }) {
  const { tipo, negocio: f } = accion;
  const base = `/superadmin/forrajerias/${f.id}`;
  const [plan, setPlan] = useState(f.suscripcion?.planNombre || 'Personalizado');
  const [precio, setPrecio] = useState(f.precioMensual);
  async function enviar(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    let r;
    if (tipo === 'pago') r = await action.run(`${base}/pago-excepcional`, { monto: Number(d.monto), referencia: `${Date.now()}${d.referencia ? `-${d.referencia}` : ''}`.slice(0, 80), motivo: `${d.medio}${d.referencia ? ` (operación ${d.referencia})` : ''}${d.nota ? `: ${d.nota}` : ''}` });
    if (tipo === 'plan') r = await action.run(`${base}/precio`, { nuevoPrecio: Number(precio), plan }, 'PUT');
    if (tipo === 'dias') r = await action.run(`${base}/dias-adicionales`, { dias: Number(d.dias), motivo: d.motivo || 'Días otorgados desde el panel' });
    if (tipo === 'fecha') r = await action.run(`${base}/vencimiento`, { fecha: d.fecha }, 'PUT');
    if (r?.ok) cerrar();
  }
  const titulos = { pago: 'Registrar pago', plan: 'Cambiar plan o precio', dias: 'Otorgar días', fecha: 'Cambiar fecha de fin' };
  return <form className="panel" onSubmit={enviar}>
    <h2>{titulos[tipo]}: {f.nombre}</h2>
    {tipo === 'pago' && <><div className="form-grid">
      <Field name="monto" title="Importe recibido (ARS)" type="number" min="1" step="0.01" value={f.precioMensual} required />
      <label>Cómo pagó<select name="medio" defaultValue="Transferencia"><option>Transferencia</option><option>Efectivo</option><option>Mercado Pago</option><option>Otro</option></select></label>
      <Field name="referencia" title="N.º de operación (opcional)" maxLength="40" />
      <Field name="nota" title="Nota (opcional)" maxLength="120" />
    </div><p className="muted">Le suma un mes desde su fecha de fin actual (o desde hoy, si ya venció) y lo habilita si estaba bloqueado. Hoy está pagado hasta el {soloFecha(f.fechaVencimiento)}.</p></>}
    {tipo === 'plan' && <><div className="form-grid">
      <label>Plan<select value={plan} onChange={e => { setPlan(e.target.value); const p = planes.find(x => x.nombre === e.target.value); if (p) setPrecio(p.precio); }}>{planes.map(p => <option key={p.nombre} value={p.nombre}>{p.nombre} ({money(p.precio)} / mes)</option>)}<option value="Personalizado">Personalizado</option>{!planes.some(p => p.nombre === plan) && plan !== 'Personalizado' && <option value={plan}>{plan}</option>}</select></label>
      <label>Precio mensual (ARS)<input type="number" min="1" value={precio} onChange={e => setPrecio(e.target.value)} required /></label>
    </div><p className="muted">Si tiene débito automático, Mercado Pago cobra el precio nuevo a partir del próximo mes.</p></>}
    {tipo === 'dias' && <><div className="form-grid">
      <Field name="dias" title="Días a sumar" type="number" min="1" max="3650" value="7" required />
      <Field name="motivo" title="Motivo (opcional)" maxLength="120" />
    </div><p className="muted">{f.estadoSuscripcion === 'PRUEBA' ? 'Está en prueba: los días se suman a la prueba.' : 'Los días se suman a su fecha de fin y queda al día.'}</p></>}
    {tipo === 'fecha' && <><div className="form-grid">
      <Field name="fecha" title="Pagado hasta (inclusive)" type="date" value={fechaInput(f.fechaVencimiento)} required />
    </div><p className="muted">Si ponés una fecha pasada, entra en los 2 días para pagar o se bloquea.</p></>}
    <div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Guardar</button><button type="button" className="btn btn-secondary" onClick={cerrar}>Cancelar</button></div>
  </form>;
}

export function AdminPage() {
  const {data,error,load} = useData('/superadmin/forrajerias'); const action = useAction(load);
  const config = useData('/superadmin/configuracion');
  const planes = config.data?.planes || [{ nombre: 'Chico', precio: 15000 }, { nombre: 'Grande', precio: 25000 }];
  const [accion, setAccion] = useState(null);
  const abrir = (tipo, negocio) => { setAccion({ tipo, negocio }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const filas = (data?.forrajerias || []).map(f => {
    const bloqueado = ['SUSPENDIDA', 'CANCELADA'].includes(f.estadoSuscripcion);
    return [
      <><strong>{f.nombre}</strong><br /><select aria-label={`Rubro de ${f.nombre}`} value={f.rubro||'forrajeria'} disabled={action.busy} onChange={e=>{const rubro=e.target.value;if(confirm(`¿Cambiar el rubro de ${f.nombre} a ${nombreRubro(rubro)}? Solo cambia sugerencias y ejemplos; no toca productos ni ventas.`))action.run(`/superadmin/forrajerias/${f.id}/rubro`,{rubro},'PUT');}}>{RUBROS.map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></>,
      <>{f.suscripcion?.planNombre || '—'}<br /><strong>{money(f.precioMensual)}</strong> / mes</>,
      <EstadoSuscripcion estado={f.estadoSuscripcion} />,
      soloFecha(f.fechaInicio),
      soloFecha(f.fechaVencimiento),
      diasRestantes(f),
      <div className="actions">
        <button disabled={action.busy} className="btn btn-primary" onClick={() => abrir('pago', f)}>Registrar pago</button>
        <button disabled={action.busy} className="btn btn-secondary" onClick={() => abrir('plan', f)}>Plan o precio</button>
        <button disabled={action.busy || f.estadoSuscripcion === 'CANCELADA'} className="btn btn-secondary" onClick={() => abrir('dias', f)}>Otorgar días</button>
        <button disabled={action.busy} className="btn btn-secondary" onClick={() => abrir('fecha', f)}>Fecha de fin</button>
        {bloqueado
          ? <button disabled={action.busy} className="btn btn-secondary" onClick={() => action.run(`/superadmin/forrajerias/${f.id}/reactivar`, {})}>Reactivar</button>
          : <button disabled={action.busy} className="btn btn-secondary" onClick={() => { if (confirm(`¿Bloquear ahora a ${f.nombre}? Puede seguir viendo su historial.`)) action.run(`/superadmin/forrajerias/${f.id}/estado`,{nuevoEstado:'SUSPENDIDA',motivo:'Suspensión desde el panel de administración'},'PUT'); }}>Suspender</button>}
        {f.estadoSuscripcion !== 'CANCELADA' && <button disabled={action.busy} className="btn btn-secondary" onClick={() => { const motivo = prompt(`¿Dar de baja a ${f.nombre}? Se bloquea en el momento y se cancela su débito automático.\n\nMotivo (opcional):`, ''); if (motivo !== null) action.run(`/superadmin/forrajerias/${f.id}/baja`, { motivo }); }}>Dar de baja</button>}
      </div>
    ];
  });
  return <><h1>Administración de negocios</h1><p>Clientes, suscripciones mensuales y acceso al sistema.</p><ErrorMessage error={error || config.error} /><Status action={action} />
    {accion && <AccionNegocio key={`${accion.tipo}-${accion.negocio.id}`} accion={accion} planes={planes} action={action} cerrar={() => setAccion(null)} />}
    {config.data && <ConfiguracionCobro config={config.data} onGuardado={config.load} />}
    <FormularioAlta planes={planes} action={action} />
    <ResumenAdmin />
    <div className="panel"><h2>Negocios</h2><Table columns={['Negocio y rubro','Plan','Estado','Alta','Pagado hasta','Le quedan','Acciones']} rows={filas} /></div>
  </>;
}

export {default as ProveedoresPage} from './ProveedoresPage';

export function UsuariosPage() {
  const {data,error,load}=useData('/usuarios'); const action=useAction(load);
  return <><h1>Equipo de trabajo</h1><p>Acceso de vendedores a tu negocio.</p><ErrorMessage error={error}/><Status action={action}/><form className="panel" onSubmit={e=>{e.preventDefault();action.run('/usuarios/vendedores',Object.fromEntries(new FormData(e.currentTarget)));}}><h2>Crear vendedor</h2><div className="form-grid"><Field name="nombre" title="Nombre" required/><Field name="usuario" title="Usuario" required/><Field name="password" title="Contraseña inicial" type="password" minLength="10" required/><Field name="email" title="Correo" type="email"/></div><div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Crear vendedor</button></div></form><div className="panel"><Table columns={['Nombre','Usuario','Rol','Estado','']} rows={(data?.usuarios||[]).map(u=>[u.nombre,u.usuario,u.rol,u.activo?'Activo':'Desactivado',u.rol==='vendedor'?<button className="btn btn-secondary" disabled={action.busy} onClick={()=>action.run(`/usuarios/${u.id}/estado`,{activo:!u.activo},'PUT')}>{u.activo?'Desactivar':'Activar'}</button>:''])}/></div></>;
}

export {default as ReportesPage} from './ReportesPage';

function ResumenAdmin() {
  const {data,error}=useData('/superadmin/dashboard'); const history=useData('/superadmin/auditoria'); const m=data?.metricas;
  return <><ErrorMessage error={error||history.error}/>{m&&<div className="form-grid">{[['Clientes',m.totalForrajerias],['En prueba',m.prueba],['Al día',m.activas],['Para pagar',m.tolerancia],['Bloqueados',m.suspendidas],['De baja',m.canceladas],['Cobrado',money(m.totalCobrado)]].map(([t,n])=><div className="panel" key={t}><p>{t}</p><strong className="stat">{n}</strong></div>)}</div>}<div className="panel"><h2>Pagos recientes</h2><Table columns={['Cliente','Fecha','Estado','Importe']} rows={(data?.pagosRecientes||[]).map(p=>[p.forrajeria?.nombre,date(p.createdAt),p.estado === 'approved' ? 'Aprobado' : p.estado,money(p.monto)])}/></div><details className="panel"><summary>Auditoría administrativa</summary><Table columns={['Fecha','Negocio','Acción','Detalle']} rows={(history.data?.auditoria||[]).map(a=>[date(a.createdAt),a.forrajeriaId,a.accion,a.detalles])}/></details></>;
}
