import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { RUBROS, nombreRubro } from '../services/rubros';
const money = n => Number(n || 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
const date = d => d ? new Date(d).toLocaleString('es-AR',{hourCycle:'h23'}) : '—';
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

export {default as CajaPage} from './CajaPage';

export function SuscripcionPage() {
  const {data,error,load} = useData('/suscripciones/mi-suscripcion'); const action=useAction(load); const s = data?.suscripcion;
  return <><h1>Mi suscripción</h1><p>Estado de tu servicio e historial de pagos.</p><ErrorMessage error={error} /><button className="btn btn-secondary" onClick={load}>Actualizar estado</button><Status action={action}/><div className="toolbar"><button className="btn btn-secondary" disabled={action.busy} onClick={()=>{if(confirm('Pausar la suscripcion bloquea nuevas operaciones. Continuar?'))action.run('/suscripciones/estado',{estado:'paused'});}}>Pausar suscripcion</button><button className="btn btn-secondary" disabled={action.busy} onClick={()=>{if(confirm('Cancelar la suscripcion y bloquear nuevas operaciones?'))action.run('/suscripciones/estado',{estado:'cancelled'});}}>Cancelar suscripcion</button></div>{s && <><div className="panel"><span className="eyebrow">{s.estado}</span><h2>{s.nombreForrajeria}</h2><p className="stat">{money(s.precioMensual)} <small>/ mes</small></p><p>Vencimiento: {date(s.fechaVencimiento)}</p><p>Fin de tolerancia: {date(s.fechaLimiteTolerancia)}</p>{s.enlacePagoMercadoPago ? <a className="btn btn-primary" href={s.enlacePagoMercadoPago} target="_blank" rel="noopener noreferrer">Pagar con Mercado Pago</a> : <p className="notice">El enlace de pago aún no está configurado. Contactá al administrador.</p>}</div><div className="panel"><h2>Historial de pagos</h2><Table columns={['Fecha','Estado','Importe','Período hasta']} rows={(s.historialPagos || []).map(p => [date(p.fechaAprobacion || p.createdAt),p.estado,money(p.monto),date(p.periodoFin)])} /></div></>}</>;
}

export function AdminPage() {
  const {data,error,load} = useData('/superadmin/forrajerias'); const action = useAction(load);
  return <><h1>Administración de negocios</h1><p>Clientes, planes mensuales y acceso al sistema.</p><ErrorMessage error={error} /><Status action={action} /><form className="panel" onSubmit={e => {e.preventDefault(); action.run('/superadmin/forrajerias',Object.fromEntries(new FormData(e.currentTarget)));}}><h2>Registrar negocio</h2><div className="form-grid">{[['nombre','Nombre del negocio'],['duenoNombre','Nombre del dueño'],['duenoUsuario','Usuario del dueño']].map(([n,t]) => <Field key={n} name={n} title={t} required />)}<Field name="duenoPassword" title="Contraseña inicial" type="password" minLength="10" required /><Field name="emailContacto" title="Correo de contacto" type="email" /><Field name="precioMensual" title="Precio mensual (ARS)" type="number" min="1" value="15000" required /><Field name="diasPrueba" title="Días de prueba" type="number" min="0" value="7" required /><label>Rubro<select name="rubro" aria-label="Rubro" defaultValue="forrajeria">{RUBROS.map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label><label style={{display:"flex",alignItems:"center",gap:"8px"}}><input type="checkbox" name="cargarEjemplos" aria-label="Cargar productos de ejemplo" style={{width:"auto"}} /> Cargar productos de ejemplo del rubro (para la prueba gratis)</label></div><div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Crear negocio y dueño</button></div></form><ResumenAdmin /><div className="panel"><Table columns={['Negocio','Rubro','Estado','Precio mensual','Vencimiento','Acciones']} rows={(data?.forrajerias || []).map(f => [f.nombre,<select aria-label={`Rubro de ${f.nombre}`} value={f.rubro||'forrajeria'} disabled={action.busy} onChange={e=>{const rubro=e.target.value;if(confirm(`¿Cambiar el rubro de ${f.nombre} a ${nombreRubro(rubro)}? Solo cambia sugerencias y ejemplos; no toca productos ni ventas.`))action.run(`/superadmin/forrajerias/${f.id}/rubro`,{rubro},'PUT');}}>{RUBROS.map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select>,f.estadoSuscripcion,money(f.precioMensual),date(f.fechaVencimiento),<div className="actions"><button disabled={action.busy} className="btn btn-secondary" onClick={() => { const precio = prompt('Nuevo precio mensual en pesos:',f.precioMensual); if (precio && Number(precio) > 0) action.run(`/superadmin/forrajerias/${f.id}/precio`,{nuevoPrecio:Number(precio)},'PUT'); }}>Cambiar precio</button><button disabled={action.busy} className="btn btn-secondary" onClick={() => { const dias = prompt('Días adicionales a otorgar:','7'); if (dias && Number.isInteger(Number(dias)) && Number(dias) > 0) action.run(`/superadmin/forrajerias/${f.id}/dias-adicionales`,{dias:Number(dias)}); }}>Otorgar días</button><button disabled={action.busy} className="btn btn-secondary" onClick={() => { if (confirm(`¿Suspender las operaciones de ${f.nombre}?`)) action.run(`/superadmin/forrajerias/${f.id}/estado`,{nuevoEstado:'SUSPENDIDA',motivo:'Suspensión desde el panel de administración'},'PUT'); }}>Suspender</button></div>])} /></div></>;
}

export {default as ProveedoresPage} from './ProveedoresPage';

export function UsuariosPage() {
  const {data,error,load}=useData('/usuarios'); const action=useAction(load);
  return <><h1>Equipo de trabajo</h1><p>Acceso de vendedores a tu negocio.</p><ErrorMessage error={error}/><Status action={action}/><form className="panel" onSubmit={e=>{e.preventDefault();action.run('/usuarios/vendedores',Object.fromEntries(new FormData(e.currentTarget)));}}><h2>Crear vendedor</h2><div className="form-grid"><Field name="nombre" title="Nombre" required/><Field name="usuario" title="Usuario" required/><Field name="password" title="Contraseña inicial" type="password" minLength="10" required/><Field name="email" title="Correo" type="email"/></div><div className="toolbar"><button className="btn btn-primary" disabled={action.busy}>Crear vendedor</button></div></form><div className="panel"><Table columns={['Nombre','Usuario','Rol','Estado','']} rows={(data?.usuarios||[]).map(u=>[u.nombre,u.usuario,u.rol,u.activo?'Activo':'Desactivado',u.rol==='vendedor'?<button className="btn btn-secondary" disabled={action.busy} onClick={()=>action.run(`/usuarios/${u.id}/estado`,{activo:!u.activo},'PUT')}>{u.activo?'Desactivar':'Activar'}</button>:''])}/></div></>;
}

export {default as ReportesPage} from './ReportesPage';

function ResumenAdmin() {
  const {data,error}=useData('/superadmin/dashboard'); const history=useData('/superadmin/auditoria'); const m=data?.metricas;
  return <><ErrorMessage error={error||history.error}/>{m&&<div className="form-grid">{[['Clientes',m.totalForrajerias],['Activas',m.activas],['Suspendidas',m.suspendidas],['Cobrado',money(m.totalCobrado)]].map(([t,n])=><div className="panel" key={t}><p>{t}</p><strong className="stat">{n}</strong></div>)}</div>}<div className="panel"><h2>Pagos recientes</h2><Table columns={['Cliente','Fecha','Estado','Importe']} rows={(data?.pagosRecientes||[]).map(p=>[p.forrajeria?.nombre,date(p.createdAt),p.estado,money(p.monto)])}/></div><div className="panel"><h2>Auditoría administrativa</h2><Table columns={['Fecha','Negocio','Acción','Detalle']} rows={(history.data?.auditoria||[]).map(a=>[date(a.createdAt),a.forrajeriaId,a.accion,a.detalles])}/></div></>;
}
