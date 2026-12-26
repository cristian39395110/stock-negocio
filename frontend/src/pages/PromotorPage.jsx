import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { RUBROS } from '../services/rubros';
import RankingPromotores from '../components/RankingPromotores';
import MapaUbicacion from '../components/MapaUbicacion';
import '../styles/promotores.css';

// Pantalla del promotor: da de alta negocios (con 2 días de prueba), ve los suyos, el ranking,
// la meta del mes y sus comisiones (la primera cuota de cada negocio). No puede dar de baja ni cambiar precios.
const money = n => Number(n || 0).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const fecha = d => d ? new Date(d).toLocaleDateString('es-AR') : '—';
const fechaHora = d => d ? new Date(d).toLocaleString('es-AR', { hourCycle: 'h23', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const ESTADOS = { PRUEBA: 'En prueba', ACTIVA: 'Al día', TOLERANCIA: 'Tiene que pagar', SUSPENDIDA: 'Cortado', CANCELADA: 'De baja' };
const ordinal = n => `${n}.ª`;

// Cuándo vence, en palabras.
function vencimiento(f) {
  if (f.estadoSuscripcion === 'CANCELADA') return { texto: 'Dado de baja' };
  if (f.estadoSuscripcion === 'SUSPENDIDA') return { texto: 'Cortado por falta de pago', clase: 'prm-urgente' };
  if (f.estadoSuscripcion === 'TOLERANCIA') return { texto: `Se corta el ${fechaHora(f.fechaLimiteTolerancia)}`, clase: 'prm-urgente' };
  const dias = Math.ceil((new Date(f.fechaVencimiento) - Date.now()) / 86400000);
  const cuando = dias <= 0 ? 'hoy' : dias === 1 ? 'mañana' : `en ${dias} días`;
  if (f.estadoSuscripcion === 'PRUEBA') return { texto: `Prueba hasta el ${fechaHora(f.fechaVencimiento)} (${cuando})`, clase: dias <= 1 ? 'prm-aviso' : '' };
  return { texto: `Pagado hasta el ${fecha(f.fechaVencimiento)}` };
}

function Copiar({ texto, children = 'Copiar' }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* sin portapapeles */ } }}>{ok ? 'Copiado ✓' : children}</button>;
}

// "Usar mi ubicación actual": toma el punto con el GPS del celular, estando en el local.
// Si el equipo no la toma (por ejemplo una compu sin GPS), se busca el local en el mapa y se lo toca.
function Ubicacion({ valor, onChange }) {
  const [estado, setEstado] = useState({ buscando: false, error: '' });
  const [verMapa, setVerMapa] = useState(false);
  const [buscarAlAbrir, setBuscarAlAbrir] = useState('');
  function abrirMapa(e) {
    if (verMapa) { setVerMapa(false); return; }
    const f = e.currentTarget.form?.elements;
    setBuscarAlAbrir((f?.direccion?.value || '').trim());
    setVerMapa(true);
  }
  function tomar() {
    if (!navigator.geolocation) { setEstado({ buscando: false, error: 'Este navegador no permite tomar la ubicación. Buscá el local en el mapa.' }); return; }
    setEstado({ buscando: true, error: '' });
    navigator.geolocation.getCurrentPosition(
      pos => { onChange({ latitud: pos.coords.latitude, longitud: pos.coords.longitude, precision: Math.round(pos.coords.accuracy) }); setEstado({ buscando: false, error: '' }); },
      err => setEstado({
        buscando: false,
        error: err.code === 1
          ? 'No diste permiso para usar la ubicación. Tocá el candado de la barra de direcciones, permití "Ubicación" y volvé a intentar, o buscá el local en el mapa.'
          : err.code === 3 ? 'Tardó demasiado. Salí a la vereda o activá el GPS y volvé a intentar, o buscá el local en el mapa.' : 'No se pudo tomar la ubicación. Buscá el local en el mapa.'
      }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }
  return <div className={`prm-ubicacion${valor ? ' prm-ubicacion-ok' : ''}`}>
    <button type="button" className={`btn ${valor ? 'btn-secondary' : 'btn-primary'}`} onClick={tomar} disabled={estado.buscando}>{estado.buscando ? 'Buscando…' : valor && !valor.manual ? '📍 Volver a tomar' : '📍 Usar mi ubicación actual'}</button>
    <button type="button" className={`btn ${estado.error && !verMapa ? 'btn-primary' : 'btn-secondary'}`} onClick={abrirMapa} aria-expanded={verMapa}>{verMapa ? 'Cerrar mapa' : '🗺️ Buscarlo en el mapa'}</button>
    {valor
      ? <p>✓ {valor.mapa ? 'Ubicación marcada en el mapa' : valor.manual ? 'Ubicación cargada a mano' : `Ubicación tomada${valor.precision ? ` (precisión ±${valor.precision} m)` : ''}`}. <a href={`https://www.google.com/maps?q=${valor.latitud},${valor.longitud}`} target="_blank" rel="noopener noreferrer">Ver en Google Maps</a></p>
      : <p className="prm-ayuda">Estando <strong>dentro del local</strong> usá tu ubicación; si no la toma, buscalo en el mapa. Es obligatorio.</p>}
    {estado.error && !valor && <p className="error" role="alert" style={{ flexBasis: '100%' }}>{estado.error}</p>}
    {verMapa && <MapaUbicacion valor={valor} onChange={onChange} buscarAlAbrir={buscarAlAbrir} />}
  </div>;
}

function NuevoNegocio({ planes, diasPrueba, onListo, onCancelar }) {
  const [plan, setPlan] = useState(planes[0]?.id || '');
  const [ubicacion, setUbicacion] = useState(null);
  const [verClave, setVerClave] = useState(false);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    if (!ubicacion) { setError('Falta la ubicación: tocá «Usar mi ubicación actual» estando en el local, o buscalo en el mapa y tocá encima.'); return; }
    setEnviando(true); setError('');
    try {
      const r = await apiFetch('/promotor/negocios', { method: 'POST', body: JSON.stringify({ ...d, plan, latitud: ubicacion.latitud, longitud: ubicacion.longitud }) });
      onListo({ ...r, telefono: d.telefono });
    } catch (err) { setError(err.message); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    finally { setEnviando(false); }
  }
  return <form className="prm-panel prm-form" onSubmit={enviar}>
    <div><h2>Nuevo negocio</h2><p className="prm-ayuda">Queda con <strong>{diasPrueba} días de prueba gratis</strong>. Si no paga, tiene 2 días más para hacerlo y después se corta solo.</p></div>
    {error && <p className="error" role="alert">{error}</p>}
    <h3>Negocio</h3>
    <div className="form-grid">
      <label>Nombre del negocio<input name="nombre" required maxLength="150" autoComplete="off" placeholder="Ej.: Forrajería Don Pedro" /></label>
      <label>Rubro<select name="rubro" defaultValue="forrajeria">{RUBROS.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
      <label>Teléfono o WhatsApp<input name="telefono" type="tel" required inputMode="tel" autoComplete="off" placeholder="Ej.: 341 555-1234" /></label>
      <label>Dirección (opcional)<input name="direccion" maxLength="255" autoComplete="off" placeholder="Calle, número y localidad" /></label>
    </div>
    <h3>Ubicación</h3>
    <Ubicacion valor={ubicacion} onChange={setUbicacion} />
    <h3>Plan</h3>
    <div className="prm-planes" role="radiogroup" aria-label="Plan">
      {planes.map(p => <label key={p.id} className="prm-plan"><input type="radio" name="planElegido" value={p.id} checked={plan === p.id} onChange={() => setPlan(p.id)} /><strong>Negocio {p.nombre.toLowerCase()}</strong><span>{money(p.precio)}</span><small>por mes</small></label>)}
    </div>
    <h3>Acceso del dueño</h3>
    <div className="form-grid">
      <label>Email (con esto entra al sistema)<input name="email" type="email" required maxLength="120" autoComplete="off" autoCapitalize="none" placeholder="dueño@ejemplo.com" /></label>
      <label>Contraseña (mínimo 8)<span className="prm-clave"><input name="password" type={verClave ? 'text' : 'password'} required minLength="8" autoComplete="new-password" /><button type="button" className="btn btn-secondary" onClick={() => setVerClave(v => !v)} aria-label={verClave ? 'Ocultar contraseña' : 'Ver contraseña'}>{verClave ? 'Ocultar' : 'Ver'}</button></span></label>
    </div>
    <label className="adm-check" style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" name="cargarEjemplos" style={{ width: 'auto' }} /> Cargar productos de ejemplo del rubro (para mostrar el sistema)</label>
    <div className="prm-acciones">
      <button type="button" className="btn btn-secondary" onClick={onCancelar}>Cancelar</button>
      <button className="btn btn-primary" disabled={enviando || !planes.length}>{enviando ? 'Creando…' : 'Crear negocio'}</button>
    </div>
  </form>;
}

// Alta lista: los datos que hay que pasarle al dueño.
function AltaLista({ alta, onCerrar }) {
  const sitio = window.location.origin;
  const mensaje = `¡Listo! Ya podés usar Cuenta Clara en ${alta.negocio.nombre}.\nEntrá a ${sitio}\nUsuario: ${alta.acceso.usuario}\nContraseña: la que elegimos juntos.\nPrueba gratis hasta el ${fechaHora(alta.negocio.pruebaHasta)}.`;
  const tel = String(alta.telefono || '').replace(/\D/g, '');
  const whatsapp = tel.length >= 8 ? `https://wa.me/${tel.length <= 10 ? `549${tel}` : tel}?text=${encodeURIComponent(mensaje)}` : null;
  return <div className="prm-panel prm-listo" role="status">
    <h2>✓ {alta.negocio.nombre} quedó creado</h2>
    <div className="prm-datos">
      <span>Entrar en: <code>{sitio}</code></span>
      <span>Usuario: <code>{alta.acceso.usuario}</code></span>
      <span>Contraseña: la que pusiste recién</span>
      <span>Plan: {alta.negocio.plan} · {money(alta.negocio.precioMensual)} por mes</span>
      <span>Prueba hasta: <strong>{fechaHora(alta.negocio.pruebaHasta)}</strong></span>
    </div>
    <div className="prm-acciones" style={{ justifyContent: 'flex-start' }}>
      <Copiar texto={mensaje}>Copiar mensaje para el dueño</Copiar>
      {whatsapp && <a className="btn btn-secondary btn-sm" href={whatsapp} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>}
      <button type="button" className="btn btn-primary btn-sm" onClick={onCerrar}>Listo</button>
    </div>
  </div>;
}

export default function PromotorPage() {
  const { usuario } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [formulario, setFormulario] = useState(false);
  const [alta, setAlta] = useState(null);
  async function cargar() { try { setData(await apiFetch('/promotor/panel')); setError(''); } catch (e) { setError(e.message); } }
  useEffect(() => { cargar(); }, []);

  const negocios = data?.negocios || [];
  const comisiones = data?.comisiones || [];
  const meta = data?.meta || 0;
  const mio = data?.ranking?.mes?.find(f => f.promotorId === usuario.id);
  const vendidosMes = mio?.cantidad || 0;
  const aCobrar = comisiones.filter(c => c.estado === 'A_COBRAR').reduce((s, c) => s + Number(c.monto), 0);
  const primerNombre = String(usuario.nombre || '').split(' ')[0];

  return <div className="prm">
    <div className="prm-cabecera">
      <div><h1>Hola, {primerNombre}</h1><p className="muted">Tus negocios, el ranking y tus comisiones.</p></div>
      {!formulario && <button className="btn btn-primary prm-boton-grande" onClick={() => { setAlta(null); setFormulario(true); }} disabled={!data}>+ Nuevo negocio</button>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}

    {alta && <AltaLista alta={alta} onCerrar={() => setAlta(null)} />}
    {formulario && data && <NuevoNegocio planes={data.planes} diasPrueba={data.diasPrueba} onCancelar={() => setFormulario(false)} onListo={r => { setFormulario(false); setAlta(r); cargar(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}

    {data && <>
      <div className="prm-kpis">
        <div className="prm-kpi prm-kpi-meta">
          <span>Este mes</span>
          <strong>{vendidosMes}{meta > 0 && <small> de {meta}</small>}</strong>
          {meta > 0 && <div className="prm-progreso" role="progressbar" aria-valuemin="0" aria-valuemax={meta} aria-valuenow={Math.min(vendidosMes, meta)} aria-label="Avance de la meta del mes"><i style={{ width: `${Math.min(100, Math.round(vendidosMes / meta * 100))}%` }} /></div>}
          <small>{meta > 0 ? (vendidosMes >= meta ? '¡Llegaste a la meta! 🎉' : `Te ${meta - vendidosMes === 1 ? 'falta 1' : `faltan ${meta - vendidosMes}`} para la meta`) : 'negocios que pagaron'}{mio ? ` · puesto ${mio.puesto}.º` : ''}</small>
        </div>
        <div className="prm-kpi"><span>Comisiones a cobrar</span><strong>{money(aCobrar)}</strong><small>{comisiones.filter(c => c.estado === 'A_COBRAR').length} sin cobrar</small></div>
        <div className="prm-kpi"><span>En prueba</span><strong>{negocios.filter(f => f.estadoSuscripcion === 'PRUEBA').length}</strong><small>esperando el primer pago</small></div>
        <div className="prm-kpi"><span>Al día</span><strong>{negocios.filter(f => f.estadoSuscripcion === 'ACTIVA').length}</strong><small>de {negocios.length} negocios</small></div>
      </div>

      <section className="prm-panel" aria-label="Mis negocios">
        <h2>Mis negocios</h2>
        {negocios.length ? <div className="prm-negocios">{negocios.map(f => {
          const v = vencimiento(f);
          return <div className="prm-negocio" key={f.id}>
            <span className="prm-negocio-nombre">{f.nombre}{f.numeroPrueba > 1 && <span className="prm-etiqueta">{ordinal(f.numeroPrueba)} prueba</span>}{f.comision && <span className="prm-etiqueta prm-etiqueta-ok">{f.comision.estado === 'PAGADA' ? 'Comisión cobrada' : `Comisión ${money(f.comision.monto)}`}</span>}</span>
            <span className={`badge badge-${String(f.estadoSuscripcion).toLowerCase()}`}>{ESTADOS[f.estadoSuscripcion] || f.estadoSuscripcion}</span>
            <small>{f.suscripcion?.planNombre || 'Plan'} · {money(f.precioMensual)}/mes · {f.telefono || 'sin teléfono'}</small>
            <small className={v.clase} style={{ gridColumn: '1 / -1' }}>{v.texto}</small>
          </div>;
        })}</div> : <p className="prm-vacio">Todavía no diste de alta ningún negocio. Tocá <strong>+ Nuevo negocio</strong> estando en el local.</p>}
      </section>

      <RankingPromotores ranking={data.ranking} meta={meta} miId={usuario.id} />

      <section className="prm-panel" aria-label="Precios">
        <h2>Precios</h2>
        <p className="prm-ayuda">Los fija el administrador. Elegís el plan al dar de alta el negocio.</p>
        <div className="prm-planes">{data.planes.map(p => <div key={p.id} className="prm-plan" style={{ cursor: 'default' }}><strong>Negocio {p.nombre.toLowerCase()}</strong><span>{money(p.precio)}</span><small>por mes</small></div>)}</div>
      </section>

      <section className="prm-panel" aria-label="Mis comisiones">
        <h2>Mis comisiones</h2>
        <p className="prm-ayuda">Cobrás la <strong>primera cuota</strong> de cada negocio que diste de alta. Aparece acá apenas el negocio paga.</p>
        {comisiones.length ? <div className="table-scroll"><table><thead><tr><th>Negocio</th><th>Pagó el</th><th>Importe</th><th>Estado</th></tr></thead><tbody>
          {comisiones.map(c => <tr key={c.id}><td>{c.negocio}</td><td>{fecha(c.createdAt)}</td><td>{money(c.monto)}</td><td>{c.estado === 'PAGADA' ? `Cobrada el ${fecha(c.fechaPagada)}` : 'A cobrar'}</td></tr>)}
        </tbody></table></div> : <p className="prm-vacio">Todavía no hay comisiones.</p>}
      </section>
    </>}
  </div>;
}
