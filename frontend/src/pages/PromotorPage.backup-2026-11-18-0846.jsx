import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { RUBROS } from '../services/rubros';
import RankingPromotores from '../components/RankingPromotores';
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

// Lee una ubicación escrita o pegada a mano: coordenadas sueltas ("-32.9468, -60.6393", también con coma decimal
// "-32,9468; -60,6393"), en grados ("32°56'48.5"S 60°38'21.5"W") o un enlace largo de Google Maps.
// Devuelve { latitud, longitud } o { error }.
function leerCoordenadas(texto) {
  let t = String(texto || '').trim();
  if (!t) return { error: '' };
  try { t = decodeURIComponent(t); } catch { /* se usa tal cual */ }
  const num = s => Number(String(s).replace(',', '.'));
  let lat, lng;
  const dms = t.match(/(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.,]+)\s*(?:"|″|'')?\s*([NS])[\s,;]+(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.,]+)\s*(?:"|″|'')?\s*([EOW])/i);
  const m = t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/) // el pin del lugar, en enlaces de Google Maps
    || t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
    || t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
    || t.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*\)?$/)
    || t.match(/^\(?\s*(-?\d+,\d+)\s*[;\s]\s*(-?\d+,\d+)\s*\)?$/)
    || t.match(/^\(?\s*(-?\d+,\d+)\s*,\s+(-?\d+,\d+)\s*\)?$/);
  if (dms) {
    lat = (Number(dms[1]) + Number(dms[2]) / 60 + num(dms[3]) / 3600) * (/S/i.test(dms[4]) ? -1 : 1);
    lng = (Number(dms[5]) + Number(dms[6]) / 60 + num(dms[7]) / 3600) * (/[OW]/i.test(dms[8]) ? -1 : 1);
  } else if (m) {
    lat = num(m[1]); lng = num(m[2]);
  } else if (/goo\.gl|maps\.app/i.test(t)) {
    return { error: 'Ese es un enlace corto de Google Maps y no se puede leer. Copiá los números de las coordenadas (ver la ayuda de abajo).' };
  } else {
    return { error: 'No entiendo esa ubicación. Pegá los dos números de las coordenadas, por ejemplo: -32.9468, -60.6393' };
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    return { error: 'Esos números no son una ubicación válida. Revisalos y volvé a pegarlos.' };
  }
  return { latitud: Number(lat.toFixed(7)), longitud: Number(lng.toFixed(7)) };
}

// "Usar mi ubicación actual": toma el punto con el GPS del celular, estando en el local.
// Si el equipo no la toma (por ejemplo una compu sin GPS), se puede cargar a mano.
function Ubicacion({ valor, onChange }) {
  const [estado, setEstado] = useState({ buscando: false, error: '' });
  const [aMano, setAMano] = useState(false);
  const [texto, setTexto] = useState('');
  const [errorMano, setErrorMano] = useState('');
  function escribir(v) {
    setTexto(v);
    const r = leerCoordenadas(v);
    if (r.error === undefined) { onChange({ latitud: r.latitud, longitud: r.longitud, manual: true }); setErrorMano(''); }
    else { if (valor?.manual) onChange(null); setErrorMano(v.trim().length >= 4 ? r.error : ''); }
  }
  function buscarEnMapa(e) {
    const f = e.currentTarget.form?.elements;
    const q = [f?.direccion?.value, f?.nombre?.value].map(s => (s || '').trim()).filter(Boolean)[0];
    window.open(q ? `https://www.google.com/maps/search/${encodeURIComponent(q)}` : 'https://www.google.com/maps', '_blank', 'noopener');
  }
  function tomar() {
    if (!navigator.geolocation) { setEstado({ buscando: false, error: 'Este navegador no permite tomar la ubicación. Probá con Chrome en el celular.' }); return; }
    setEstado({ buscando: true, error: '' });
    navigator.geolocation.getCurrentPosition(
      pos => { onChange({ latitud: pos.coords.latitude, longitud: pos.coords.longitude, precision: Math.round(pos.coords.accuracy) }); setEstado({ buscando: false, error: '' }); setTexto(''); setErrorMano(''); },
      err => setEstado({
        buscando: false,
        error: err.code === 1
          ? 'No diste permiso para usar la ubicación. Tocá el candado de la barra de direcciones, permití "Ubicación" y volvé a intentar.'
          : err.code === 3 ? 'Tardó demasiado. Salí a la vereda o activá el GPS y volvé a intentar.' : 'No se pudo tomar la ubicación. Revisá que el GPS esté activado.'
      }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }
  return <div className={`prm-ubicacion${valor ? ' prm-ubicacion-ok' : ''}`}>
    <button type="button" className={`btn ${valor ? 'btn-secondary' : 'btn-primary'}`} onClick={tomar} disabled={estado.buscando}>{estado.buscando ? 'Buscando…' : valor && !valor.manual ? '📍 Volver a tomar' : '📍 Usar mi ubicación actual'}</button>
    {valor
      ? <p>✓ {valor.manual ? 'Ubicación cargada a mano' : `Ubicación tomada${valor.precision ? ` (precisión ±${valor.precision} m)` : ''}`}. <a href={`https://www.google.com/maps?q=${valor.latitud},${valor.longitud}`} target="_blank" rel="noopener noreferrer">Ver en el mapa</a></p>
      : <p className="prm-ayuda">Tocalo estando <strong>dentro del local</strong>. Es obligatorio.</p>}
    {estado.error && <p className="error" role="alert" style={{ flexBasis: '100%' }}>{estado.error}{!aMano && <> <button type="button" className="prm-link" onClick={() => setAMano(true)}>Cargarla a mano</button></>}</p>}
    {!aMano && !estado.error && <p className="prm-ubicacion-mano-link"><button type="button" className="prm-link" onClick={() => setAMano(true)}>¿No la toma? Cargarla a mano</button></p>}
    {aMano && <div className="prm-ubicacion-mano">
      <label>Pegá las coordenadas o el enlace de Google Maps
        <span className="prm-ubicacion-fila">
          <input value={texto} onChange={e => escribir(e.target.value)} autoComplete="off" spellCheck="false" inputMode="text" placeholder="Ej.: -32.9468, -60.6393" aria-invalid={!!errorMano} />
          <button type="button" className="btn btn-secondary" onClick={buscarEnMapa}>🗺️ Buscar en Google Maps</button>
        </span>
      </label>
      {errorMano && <p className="error" role="alert">{errorMano}</p>}
      <p className="prm-ayuda"><strong>En la compu:</strong> en Google Maps buscá el local, hacé clic derecho justo encima y tocá los números que aparecen arriba de todo (se copian solos). Después pegalos acá.<br />
        <strong>En el celular:</strong> mantené apretado sobre el local hasta que aparezca el pin, copiá los números del buscador y pegalos acá.</p>
    </div>}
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
    if (!ubicacion) { setError('Falta la ubicación: tocá «Usar mi ubicación actual» estando en el local, o cargala a mano.'); return; }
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
