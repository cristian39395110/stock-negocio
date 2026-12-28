import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Beef, Plus, Scissors, Tags, TrendingUp, Truck } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { pesos } from '../services/mensajesFaciles';
import { uuidVenta } from '../services/offline';
import { enKilos, leerKilos, leerPlata, nombreRes, useCarniceria } from '../services/carniceria';
import SacarCorte from '../components/SacarCorte';
import '../styles/carniceria.css';

const FORMAS = [
  ['junto', 'Media res, sin pesar cada corte', 'Corto a medida que vendo. Quiero saber cuántos kilos de carne me quedan en total.'],
  ['partes', 'Media res, pesando cada corte', 'Peso cada corte cuando lo saco. Quiero saber cuánto me queda de cada uno.'],
  ['directo', 'Compro los cortes sueltos', 'No compro media res. Compro, por ejemplo, 10 kilos de nalga y los vendo.']
];
const COMUNES = ['Asado', 'Bola de lomo', 'Carne picada', 'Cuadrada', 'Lomo', 'Matambre', 'Nalga', 'Osobuco', 'Paleta', 'Peceto', 'Puchero', 'Vacío'];
const PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['ultimos7', 'Últimos 7 días'], ['mes', 'Este mes'], ['mesAnterior', 'Mes pasado']];

/** Una pregunta que se contesta una sola vez. */
function ElegirForma({ actual, onElegir, onVolver, busy }) {
  return (
    <section className="panel cn-tarjeta">
      <h2>¿Cómo comprás la carne?</h2>
      <p className="muted">Se contesta una sola vez. Después se puede cambiar.</p>
      <div className="cn-formas">{FORMAS.map(([id, titulo, detalle]) => <button key={id} type="button" disabled={busy} aria-pressed={actual === id} onClick={() => onElegir(id)}><Beef size={30} aria-hidden="true" /><strong>{titulo}</strong><span>{detalle}</span></button>)}</div>
      {onVolver && <button type="button" className="btn btn-secondary" onClick={onVolver}>Dejar como está</button>}
    </section>
  );
}

function CortesYPrecios({ cortes, onGuardar, busy }) {
  const inicio = () => cortes.length ? cortes.map(c => ({ ...c, precio: String(Math.round(Number(c.precio) * 100) / 100).replace('.', ',') })) : COMUNES.map(nombre => ({ nombre, precio: '' }));
  const [filas, setFilas] = useState(inicio);
  useEffect(() => { setFilas(inicio()); }, [cortes]);
  const cambiar = (i, campo, valor) => setFilas(fs => fs.map((f, j) => (j === i ? { ...f, [campo]: valor } : f)));
  return (
    <form className="panel cn-tarjeta" onSubmit={e => { e.preventDefault(); onGuardar(filas.filter(f => f.id || (f.nombre.trim() && f.precio.trim())).map(f => ({ id: f.id ?? null, nombre: f.nombre, precio: leerPlata(f.precio) }))); }}>
      <h2>Cortes y precio por kilo</h2>
      {!cortes.length && <p className="muted">Poné el precio de los que vendés. Los que dejes sin precio no se cargan.</p>}
      <div className="cn-cortes">{filas.map((f, i) => (
        <div key={f.id ?? `n${i}`}>
          <input aria-label={`Nombre del corte ${i + 1}`} maxLength={80} placeholder="Nombre del corte" value={f.nombre} onChange={e => cambiar(i, 'nombre', e.target.value)} />
          <span className="cn-pesos"><i aria-hidden="true">$</i><input aria-label={`Precio por kilo de ${f.nombre || `corte ${i + 1}`}`} inputMode="decimal" autoComplete="off" value={f.precio} onChange={e => cambiar(i, 'precio', e.target.value)} /></span>
        </div>
      ))}</div>
      <div className="cn-botones"><button type="button" className="btn btn-secondary" onClick={() => setFilas(fs => [...fs, { nombre: '', precio: '' }])}><Plus size={20} aria-hidden="true" /> Agregar otro corte</button><button type="submit" className="btn btn-primary" disabled={busy}>Guardar cortes y precios</button></div>
    </form>
  );
}

function LlegoRes({ modo, onGuardar, busy }) {
  const vacio = { kilos: '', pago: '', merma: '', nombre: 'Media res' };
  const [f, setF] = useState(vacio), [error, setError] = useState(''), clave = useRef(uuidVenta());
  const kilos = Number(leerKilos(f.kilos)), pago = Number(leerPlata(f.pago)), merma = Number(leerKilos(f.merma || '0'));
  const listo = kilos > 0 && pago > 0 && merma >= 0 && merma < kilos;
  const campo = (id, texto, ejemplo) => <label>{texto}<input inputMode="decimal" autoComplete="off" placeholder={ejemplo} value={f[id]} onChange={e => { setF({ ...f, [id]: e.target.value }); setError(''); }} /></label>;
  return (
    <form className="panel cn-tarjeta" onSubmit={async e => {
      e.preventDefault();
      if (!listo) return setError(!(kilos > 0) ? 'Poné los kilos que pesó.' : !(pago > 0) ? 'Poné cuánto pagaste.' : 'La merma tiene que ser menor que los kilos.');
      if (await onGuardar({ clave: clave.current, kilos: leerKilos(f.kilos), costoPagado: leerPlata(f.pago), merma: leerKilos(f.merma || '0'), nombre: f.nombre })) { clave.current = uuidVenta(); setF(vacio); }
      return undefined;
    }}>
      <h2>Llegó una media res</h2>
      <div className="cn-campos">
        {modo === 'partes' && <label>¿Qué llegó?<select value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })}>{['Media res', 'Cerdo', 'Cordero', 'Pollo', 'Otra pieza'].map(x => <option key={x}>{x}</option>)}</select></label>}
        {campo('kilos', 'Kilos que pesó', 'Ej.: 100')}{campo('pago', 'Cuánto pagué', 'Ej.: 500.000')}{campo('merma', 'Merma que calculo (kilos)', 'Ej.: 25')}
      </div>
      <p className="muted">{listo ? `Quedan ${enKilos(kilos - merma)} para vender. Cada kilo te sale ${pesos(Math.round(pago / (kilos - merma)))}${modo === 'partes' ? ', aproximado hasta terminarla' : ''}.` : 'La merma es lo que no se vende: hueso, grasa y lo que se pierde al cortar.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary" disabled={busy}><Truck size={22} aria-hidden="true" /> Guardar</button>
    </form>
  );
}

function Res({ r, dueno, onSacar, onTerminar, busy }) {
  const [seguro, setSeguro] = useState(false), fin = r.estado === 'terminada', parte = 100 * Number(r.cortado) / Number(r.kilos);
  return (
    <section className="panel cn-tarjeta">
      <header><h2>{nombreRes(r)}</h2><span className="muted">{enKilos(r.kilos)}{r.costoPagado != null && ` · ${pesos(r.costoPagado)}`} · {new Date(r.fecha).toLocaleDateString('es-AR')}</span></header>
      <div className="cn-barra" role="img" aria-label={`${enKilos(r.cortado)} ${r.modo === 'junto' ? 'para vender' : 'cortados'}, ${enKilos(r.resto)} ${fin ? 'de merma' : 'colgados'}`}><i style={{ width: `${parte}%` }} />{fin && <i className="cn-merma" style={{ width: `${100 - parte}%` }} />}</div>
      <p><b>{enKilos(r.cortado)}</b> {r.modo === 'junto' ? 'para vender' : 'cortados'} y <b>{enKilos(r.resto)}</b> {fin ? 'de merma' : 'colgados'}.</p>
      {r.cortes.length > 0 && <ul>{r.cortes.map(c => <li key={c.productoId}><span>{c.nombre}</span><b>{enKilos(c.kilos)}</b>{fin && c.costoReal != null && <small>costó {pesos(Math.round(c.costoReal))} el kilo</small>}</li>)}</ul>}
      {!fin && !seguro && <div className="cn-botones"><button type="button" className="btn btn-secondary" disabled={!(Number(r.resto) > 0)} onClick={onSacar}><Scissors size={20} aria-hidden="true" /> Sacar un corte</button>{dueno && <button type="button" className="btn btn-secondary" disabled={!r.cortes.length} onClick={() => setSeguro(true)}>Terminé esta media res</button>}</div>}
      {seguro && !fin && <div className="notice cn-aviso"><p>Los <b>{enKilos(r.resto)}</b> que quedan se anotan como merma. Vos habías calculado {enKilos(r.merma)}. Después no se pueden sacar más cortes de esta.</p>{Number(r.resto) > Number(r.merma) * 1.3 + 1 && <p><b>Es bastante más de lo que habías calculado. Fijate si falta sacar algún corte.</b></p>}<div className="cn-botones"><button type="button" className="btn btn-primary" disabled={busy} onClick={onTerminar}>Sí, terminé</button><button type="button" className="btn btn-secondary" onClick={() => setSeguro(false)}>Todavía no</button></div></div>}
    </section>
  );
}

function ComoVa({ datos, onCorregir, busy }) {
  const [periodo, setPeriodo] = useState('hoy'), [r, setR] = useState(null), [error, setError] = useState(''), [kilos, setKilos] = useState(null);
  useEffect(() => {
    let vivo = true;
    apiFetch(`/carniceria/resumen?periodo=${periodo}`).then(x => { if (vivo) { setR(x.resultado); setError(''); } }).catch(e => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [periodo, datos]);
  return <>
    <section className="panel cn-tarjeta">
      <header><h2>Ganancia de la carne</h2><label className="cn-periodo">Período<select value={periodo} onChange={e => setPeriodo(e.target.value)}>{PERIODOS.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select></label></header>
      {error && <p className="error" role="alert">{error}</p>}
      {r && <><dl className="cn-cuenta"><div><dt>Vendiste</dt><dd>{pesos(r.vendido)}</dd></div><div><dt>Esa carne te costó</dt><dd>{pesos(Math.round(r.costoVendido))}</dd></div><div className={Number(r.ganancia) < 0 ? 'cn-pierde' : 'cn-gana'}><dt>{Number(r.ganancia) < 0 ? 'Perdiste' : 'Ganaste'}{r.aproximada && ' (aproximado)'}</dt><dd>{pesos(Math.abs(Math.round(r.ganancia)))}</dd></div></dl>
        {r.aproximada && <p className="muted">{r.modo === 'junto' ? 'Sale de la merma que cargaste. Miralo en total y no corte por corte: todos los cortes llevan el mismo costo por kilo.' : 'Es aproximado hasta que toques “Terminé esta media res”. Ahí se sabe la merma real.'}</p>}</>}
    </section>
    {r?.cortes.length > 0 && <section className="panel cn-tarjeta"><h2>Qué se vendió</h2><ul>{r.cortes.map(c => <li key={c.nombre}><span>{c.nombre}</span><b>{pesos(c.total)}</b><small>{enKilos(c.kilos)}</small></li>)}</ul></section>}
    {datos.modo === 'junto' && Number(datos.kilosCarne) > 0 && <section className="panel cn-tarjeta">
      <h2>Quedan {enKilos(datos.kilosCarne)} de carne</h2>
      {kilos === null ? <><p className="muted">¿No coincide con lo que ves colgado? Corregilo.</p><button type="button" className="btn btn-secondary" onClick={() => setKilos('')}>Corregir los kilos</button></>
        : <form className="cn-campos" onSubmit={async e => { e.preventDefault(); if (kilos.trim() && await onCorregir(leerKilos(kilos))) setKilos(null); }}><label>¿Cuántos kilos quedan de verdad?<input autoFocus inputMode="decimal" value={kilos} onChange={e => setKilos(e.target.value)} /></label><div className="cn-botones"><button type="submit" className="btn btn-primary" disabled={busy || !kilos.trim()}>Guardar</button><button type="button" className="btn btn-secondary" onClick={() => setKilos(null)}>Dejar como está</button></div></form>}
    </section>}
  </>;
}

export default function CarniceriaPage() {
  const { esDueno, esSuperadmin } = useAuth(), dueno = esDueno || esSuperadmin;
  const { datos, error: errorCarga, cargar, colgadas } = useCarniceria();
  const [ver, setVer] = useState('llego'), [cambiar, setCambiar] = useState(false), [sacar, setSacar] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [mensaje, setMensaje] = useState('');
  async function hacer(ruta, method, body, texto) {
    setBusy(true); setError(''); setMensaje('');
    try { const r = await apiFetch(`/carniceria${ruta}`, { method, body: JSON.stringify(body) }); await cargar(); setMensaje(texto || r.mensaje); return true; }
    catch (e) { setError(e.message); return false; }
    finally { setBusy(false); }
  }
  const titulo = <h1 className="cn-titulo"><Beef size={30} aria-hidden="true" /> Carne</h1>;
  if (!datos) return <div className="cn">{titulo}{errorCarga ? <p className="error" role="alert">{errorCarga}</p> : <p className="muted" role="status">Cargando…</p>}</div>;
  const elegir = async modo => { if (await hacer('/modo', 'PUT', { modo }, 'Listo. Ahora revisá los cortes y sus precios.')) { setCambiar(false); setVer('cortes'); } };
  const avisos = <>{error && <p className="error" role="alert">{error}</p>}{mensaje && <p className="success" role="status">{mensaje}</p>}</>;
  if (!datos.modo || cambiar) return <div className="cn">{titulo}{avisos}{dueno ? <ElegirForma actual={datos.modo} busy={busy} onElegir={elegir} onVolver={datos.modo ? () => setCambiar(false) : null} /> : <p className="notice">Todavía no está configurado. Lo tiene que hacer el dueño.</p>}</div>;
  const pestana = !dueno ? 'llego' : datos.cortes.length ? ver : 'cortes';
  const pestanas = [['llego', 'Llegó carne', Truck], ['cortes', 'Cortes y precios', Tags], ['va', 'Cómo va', TrendingUp]];
  return (
    <div className="cn">
      {titulo}
      {dueno && datos.cortes.length > 0 && <div className="cn-pestanas" role="group" aria-label="Secciones de carne">{pestanas.map(([id, texto, Icono]) => <button key={id} type="button" aria-pressed={pestana === id} onClick={() => { setVer(id); setError(''); setMensaje(''); }}><Icono size={22} aria-hidden="true" /> {texto}</button>)}</div>}
      {avisos}
      {pestana === 'cortes' && <CortesYPrecios cortes={datos.cortes} busy={busy} onGuardar={async cortes => { const primera = !datos.cortes.length; if (await hacer('/cortes', 'PUT', { cortes }) && primera) setVer('llego'); }} />}
      {pestana === 'va' && <ComoVa datos={datos} busy={busy} onCorregir={kilos => hacer('/kilos', 'PUT', { kilos })} />}
      {pestana === 'llego' && <>
        {datos.modo === 'junto' && <section className="panel cn-tarjeta cn-quedan"><span>Carne para vender</span><strong>{enKilos(datos.kilosCarne)}</strong></section>}
        {datos.modo === 'directo' && <section className="panel cn-tarjeta"><h2>Llegaron cortes</h2><p>Cargá los kilos y lo que pagaste de cada corte, igual que cualquier mercadería.</p><Link className="btn btn-primary" to="/ingreso-mercaderia"><Truck size={22} aria-hidden="true" /> Cargar lo que llegó</Link></section>}
        {datos.modo === 'partes' && !colgadas.length && !dueno && <p className="notice">No hay ninguna media res colgada. Cuando llega una, la carga el dueño.</p>}
        {datos.modo !== 'directo' && dueno && <LlegoRes key={datos.modo} modo={datos.modo} busy={busy} onGuardar={b => hacer('/reses', 'POST', b, datos.modo === 'junto' ? 'Guardada. Ya podés vender.' : 'Guardada. Queda colgada hasta que saques un corte.')} />}
        <div className="cn-reses">{datos.reses.filter(r => dueno || r.estado === 'colgada').map(r => <Res key={r.id} r={r} dueno={dueno} busy={busy} onSacar={() => setSacar(r.id)} onTerminar={() => hacer(`/reses/${r.id}/terminar`, 'POST', {}, `${nombreRes(r)} terminada. El costo de cada corte ya es el real.`)} />)}</div>
      </>}
      {dueno && <p className="cn-forma muted">Forma de trabajar: <b>{FORMAS.find(f => f[0] === datos.modo)[1]}</b> <button type="button" className="btn btn-secondary" onClick={() => { setCambiar(true); setMensaje(''); setError(''); }}>Cambiar</button></p>}
      {sacar && <SacarCorte colgadas={colgadas} cortes={datos.cortes} resId={sacar} onCerrar={() => setSacar(null)} onListo={async ({ texto }) => { await cargar(); setSacar(null); setError(''); setMensaje(texto); }} />}
    </div>
  );
}
