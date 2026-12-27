import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CheckCircle2, CirclePlus, Minus, Pencil, Plus, ScanLine, Trash2, Truck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import { useResource, cantidad as formatoNumero } from './ComercioUI';
import { coincideProducto, nombreProducto } from '../services/productoDescripcion';
import { useLectorCodigo } from '../services/lectorCodigo';
import { avisoError, avisoOk } from '../services/avisoEscaneo';
import { aplicarFoto } from '../services/imagenProducto';
import { leerNumero } from '../services/cargaRapida';
import { buscarCodigo, cuerpoIngresoContado, formasDeLlegar, nuevaClave, preciosSugeridos, verRenglon } from '../services/llegoMercaderia';
import { mensajeFacil, pesos } from '../services/mensajesFaciles';
import AltaRapidaProducto from './AltaRapidaProducto';
import CamaraEscaner from './CamaraEscaner';
import ClaveDueno from './ClaveDueno';
import ImagenProducto from './ImagenProducto';
import '../styles/llegoMercaderia.css';

const leerBorrador = k => { try { return JSON.parse(sessionStorage.getItem(k)) || null; } catch { return null; } };

/**
 * "Llegó mercadería" → Escanear y contar. Nada se suma al stock hasta "Terminar y sumar al stock".
 *  El vendedor solo cuenta: no ve costos ni precios, y al terminar el dueño escribe su clave.
 *  facil: de a un producto, con preguntas grandes. Si no, se escanean varios seguidos y se revisa la lista al final.
 */
export default function LlegoMercaderia({ facil = false, proveedores = [] }) {
  const { usuario } = useAuth();
  const soloCuenta = usuario?.rol === 'vendedor';
  const [pidiendo, setPidiendo] = useState(false);
  const llave = `llego.${usuario?.id}`;
  const catalogo = useResource('/productos');
  const productos = catalogo.data?.productos || [];
  const [borrador] = useState(() => leerBorrador(llave));
  const clave = useRef(borrador?.clave || nuevaClave());
  const [renglones, setRenglones] = useState(borrador?.renglones || []);
  const [q, setQ] = useState('');
  const [proxima, setProxima] = useState('1');
  const [camara, setCamara] = useState(false);
  const [guiado, setGuiado] = useState(null); // modo fácil: { paso, renglon, editando }
  const [alta, setAlta] = useState(null); // producto que no estaba cargado: { codigo, nombre, cantidad }
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busy, setBusy] = useState(false);
  const [hecho, setHecho] = useState(null);
  const buscador = useRef(null);

  // Lo contado no se pierde al cambiar de pantalla.
  useEffect(() => {
    try { if (renglones.length) sessionStorage.setItem(llave, JSON.stringify({ clave: clave.current, renglones })); else sessionStorage.removeItem(llave); } catch { /* sin almacenamiento */ }
  }, [renglones, llave]);

  const filas = renglones.map(r => verRenglon(r, productos)).filter(Boolean);
  const total = filas.reduce((s, f) => s + f.total, 0);
  const pendiente = filas.find(f => f.falta);

  const cambiar = (id, datos) => setRenglones(l => l.map(r => (r.id === id ? { ...r, ...datos } : r)));
  const sacar = id => setRenglones(l => l.filter(r => r.id !== id));
  const de = (producto, presentacion) => renglones.find(r => r.productoId === producto.id && r.presentacionId === presentacion.id);
  const irArriba = () => window.scrollTo(0, 0);

  function guardarRenglon(r) {
    setRenglones(l => (l.some(x => x.id === r.id) ? l.map(x => (x.id === r.id ? r : x)) : [r, ...l]).filter((x, i, todos) => todos.findIndex(y => y.productoId === x.productoId && y.presentacionId === x.presentacionId) === i));
    setGuiado(null);
    setError('');
    setAviso('');
  }

  function empezar(producto, presentacion, elegida, costoSabido = false) {
    setQ(''); setError(''); setCamara(false);
    if (!facil) {
      const suma = leerNumero(proxima) || 1;
      setRenglones(l => {
        const previo = l.find(r => r.productoId === producto.id && r.presentacionId === presentacion.id);
        if (previo) return [{ ...previo, cantidad: String(Math.round(((leerNumero(previo.cantidad) || 0) + suma) * 1000) / 1000) }, ...l.filter(r => r !== previo)];
        return [{ id: nuevaClave(), productoId: producto.id, presentacionId: presentacion.id, cantidad: String(suma), costo: null, decision: null, precios: {} }, ...l];
      });
      setProxima('1');
      setAviso(`Anotado: ${formatoNumero(suma)} × ${nombreProducto(producto)}`);
      return;
    }
    const previo = de(producto, presentacion);
    const renglon = previo || { id: nuevaClave(), productoId: producto.id, presentacionId: presentacion.id, cantidad: '1', costo: null, decision: null, precios: {} };
    setGuiado({ paso: elegida || previo ? 'cantidad' : 'forma', renglon, producto, yaEstaba: !!previo, costoSabido });
    irArriba();
  }

  function leer(codigo) {
    if (guiado) { avisoError(); setError('Primero terminá con este producto y después escaneá el que sigue.'); return; }
    if (!catalogo.data) { setError('Esperá un segundo que se cargan tus productos y probá de nuevo.'); return; }
    const c = String(codigo || '').trim();
    const hallado = buscarCodigo(productos, c);
    if (hallado) { avisoOk(); empezar(hallado.producto, hallado.presentacion, hallado.exacta); return; }
    avisoError();
    if (soloCuenta) { setAviso(''); setError(`El código ${c} no está cargado. Apartá ese producto y avisale al dueño.`); return; }
    setCamara(false); setAviso('');
    setAlta({ codigo: c, cantidad: proxima });
    irArriba();
  }
  useLectorCodigo(leer, !alta && !hecho && !busy && !pidiendo);

  function enter(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const t = q.trim();
    if (/^\d{4,}$/.test(t)) leer(t);
    else if (hallados.length === 1) elegir(hallados[0]);
  }
  const elegir = p => { const formas = formasDeLlegar(p); empezar(p, formas[0], formas.length === 1); };

  async function crear(cuerpo, { foto } = {}) {
    const r = await apiFetch('/productos', { method: 'POST', body: JSON.stringify(cuerpo) });
    let sinFoto = '';
    if (foto && r.producto?.id) await aplicarFoto(r.producto.id, foto).catch(() => { sinFoto = 'El producto quedó cargado, pero la foto no se pudo guardar.'; });
    const lista = await catalogo.load();
    const p = lista?.productos?.find(x => x.id === r.producto?.id);
    setAlta(null);
    if (!p) { setError('El producto se cargó, pero no lo pude traer. Escanealo de nuevo.'); return; }
    const formas = formasDeLlegar(p);
    // El costo se acaba de escribir: no se vuelve a preguntar.
    empezar(p, formas.reduce((a, b) => (Number(b.factor) > Number(a.factor) ? b : a)), true, true);
    if (sinFoto) setError(sinFoto);
  }

  async function enviar(permiso) {
    const r = await apiFetch('/productos/ingreso-mercaderia', { method: 'POST', body: JSON.stringify({ ...cuerpoIngresoContado(clave.current, filas), ...(permiso ? { permisos: [permiso] } : {}) }) });
    setHecho({ productos: r.resultado.productos, precios: r.resultado.precios, total });
    setPidiendo(false);
    setRenglones([]);
    clave.current = nuevaClave();
    catalogo.load();
    irArriba();
  }
  async function terminar() {
    if (busy || pendiente || !filas.length) return;
    setError('');
    if (soloCuenta) { setPidiendo(true); return; }
    setBusy(true);
    try { await enviar(); } catch (e) { setError(facil ? mensajeFacil(e.message) : e.message); }
    finally { setBusy(false); }
  }

  const btn = facil ? 'mf-btn' : 'btn btn-secondary', btnSi = facil ? 'mf-btn mf-btn-principal' : 'btn btn-primary', t = facil ? 26 : 18;
  const texto = q.trim();
  const hallados = texto.length < 2 ? [] : productos.filter(p => coincideProducto(p, texto)).slice(0, 8);

  if (hecho) {
    return (
      <div className="lm-hecho" role="status">
        <CheckCircle2 size={72} aria-hidden="true" />
        <h2>Listo, ya está en el stock</h2>
        <p>Entraron {hecho.productos} producto{hecho.productos === 1 ? '' : 's'}{!soloCuenta && ` por ${pesos(hecho.total)}`}{hecho.precios > 0 ? ` y cambiaron ${hecho.precios} precio${hecho.precios === 1 ? '' : 's'} de venta` : ''}.</p>
        <button type="button" className={btnSi} onClick={() => setHecho(null)}><Truck size={t} aria-hidden="true" /> Cargar más mercadería</button>
      </div>
    );
  }

  if (alta) {
    return (
      <div className="lm">
        <p className="lm-nuevo" role="status">{alta.codigo ? `El código ${alta.codigo} no está entre tus productos.` : 'Ese producto no está cargado.'} Cargalo acá y seguimos contando.</p>
        <AltaRapidaProducto facil={facil} paraIngreso productos={productos} proveedores={proveedores} inicial={{ codigo: alta.codigo || '', nombre: alta.nombre || '' }} onGuardar={crear} onCancelar={() => setAlta(null)} />
      </div>
    );
  }

  return (
    <div className="lm">
      {(error || catalogo.error) && <p className="error" role="alert">{facil ? mensajeFacil(error || catalogo.error) : error || catalogo.error}</p>}
      {guiado ? (
        <Guiado key={guiado.renglon.id} inicio={guiado} productos={productos} existentes={renglones} soloCuenta={soloCuenta} onListo={guardarRenglon} onCancelar={() => setGuiado(null)} />
      ) : (
        <section className="lm-buscar">
          <label className={facil ? 'mf-campo' : 'lm-campo lm-campo-ancho'}>Escaneá el producto o escribí el nombre
            <input ref={buscador} autoFocus autoComplete="off" aria-label="Escaneá el producto o escribí el nombre" value={q} onChange={e => setQ(e.target.value)} onKeyDown={enter} />
          </label>
          {!facil && <label className="lm-campo">Cantidad del próximo<input aria-label="Cantidad del próximo" inputMode="decimal" value={proxima} onChange={e => setProxima(e.target.value)} onFocus={e => e.target.select()} /></label>}
          <button type="button" className={btn} onClick={() => setCamara(c => !c)}><ScanLine size={t} aria-hidden="true" /> {camara ? 'Cerrar la cámara' : 'Escanear con la cámara'}</button>
          {camara && <CamaraEscaner onCodigo={leer} onCerrar={() => setCamara(false)} />}
          {!facil && <small>Escaneá uno atrás de otro: cada lectura suma 1. Si llegaron 24, escribí 24 en “Cantidad del próximo” y escaneá una sola vez.</small>}
          {texto.length >= 2 && (
            <ul className="lm-hallados">
              {hallados.map(p => <li key={p.id}><button type="button" className={btn} onClick={() => elegir(p)}><ImagenProducto src={p.imagen} className="lm-foto-chica" /> {nombreProducto(p)}</button></li>)}
              {soloCuenta && catalogo.data && !hallados.length && <li>No encontramos “{texto}”. Apartá ese producto y avisale al dueño.</li>}
              {!soloCuenta && catalogo.data && !/^\d+$/.test(texto) && <li><button type="button" className={btn} onClick={() => { setAlta({ nombre: texto, cantidad: proxima }); setQ(''); }}><CirclePlus size={t} aria-hidden="true" /> No está: cargar “{texto}” como producto nuevo</button></li>}
            </ul>
          )}
          {aviso && <p className="lm-anotado" role="status"><Check size={18} aria-hidden="true" /> {aviso}</p>}
        </section>
      )}

      <section className="lm-lista" aria-label="Lo que va llegando">
        <h2>Lo que va llegando ({filas.length})</h2>
        {!filas.length && <p>Todavía no hay nada. {facil ? 'Escaneá el primer producto.' : 'Empezá a escanear.'}</p>}
        <ul>
          {filas.map(f => {
            const nombre = nombreProducto(f.producto), formas = formasDeLlegar(f.producto);
            return (
              <li key={f.id} className={f.falta ? 'lm-falta' : ''}>
                <ImagenProducto src={f.producto.imagen} className="lm-foto-chica" alternativa={<span className="lm-foto-chica" aria-hidden="true" />} />
                <strong className="lm-nombre">{nombre}</strong>
                {facil ? (
                  <p className="lm-datos">{formatoNumero(f.numero)} × {f.presentacion.nombre}{!soloCuenta && <> · Costo {pesos(f.costoFinal)}</>}{f.precios.map(p => <span key={p.id}> · Precio de venta: {pesos(p.ahora)}</span>)}</p>
                ) : (
                  <div className="lm-campos">
                    {formas.length > 1 && <label>Llegó en<select aria-label={`Cómo llegó ${nombre}`} value={f.presentacion.id} onChange={e => cambiar(f.id, { presentacionId: Number(e.target.value), costo: null, decision: null, precios: {} })}>{formas.filter(x => x.id === f.presentacion.id || !de(f.producto, x)).map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
                    <label>Cuántos<input aria-label={`Cuántos llegaron de ${nombre}`} inputMode="decimal" value={f.cantidad} onChange={e => cambiar(f.id, { cantidad: e.target.value })} /></label>
                    {!soloCuenta && <label>Costo de cada uno<input aria-label={`Costo de ${nombre}`} inputMode="decimal" placeholder={String(f.costoAntes)} value={f.costo ?? ''} onChange={e => cambiar(f.id, { costo: e.target.value || null, decision: null, precios: {} })} /></label>}
                  </div>
                )}
                {!soloCuenta && <strong className="lm-total-linea">{pesos(f.total)}</strong>}
                <div className="lm-acciones">
                  {facil && <button type="button" className={btn} disabled={!!guiado} aria-label={`Corregir ${nombre}`} onClick={() => { setGuiado({ paso: 'cantidad', renglon: renglones.find(r => r.id === f.id), producto: f.producto, corrigiendo: true }); irArriba(); }}><Pencil size={t} aria-hidden="true" /> Corregir</button>}
                  <button type="button" className={btn} aria-label={`Sacar ${nombre}`} onClick={() => sacar(f.id)}><Trash2 size={t} aria-hidden="true" /> Sacar</button>
                </div>
                {!facil && f.sugeridos.length > 0 && <PreguntaPrecio fila={f} onDecidir={(decision, precios = {}) => cambiar(f.id, { decision, precios })} />}
              </li>
            );
          })}
        </ul>
        <div className="lm-pie">
          {soloCuenta ? <p>Al terminar, el dueño escribe su clave.</p> : <p><span>Total</span> <strong>{pesos(total)}</strong></p>}
          {pendiente && <p className="lm-pendiente" role="status">En {nombreProducto(pendiente.producto)} falta {pendiente.falta}.</p>}
          <button type="button" className={`${btnSi} lm-terminar`} disabled={busy || !!guiado || !filas.length || !!pendiente} onClick={terminar}><CheckCircle2 size={t} aria-hidden="true" /> {busy ? 'Guardando…' : 'Terminar y sumar al stock'}</button>
        </div>
      </section>
      {pidiendo && <ClaveDueno titulo="Sumar al stock lo que llegó" accion="llego_mercaderia" datos={cuerpoIngresoContado(clave.current, filas)}
        detalle={`${filas.slice(0, 8).map(f => `${formatoNumero(f.numero)} × ${nombreProducto(f.producto)}${formasDeLlegar(f.producto).length > 1 ? ` (${f.presentacion.nombre})` : ''}`).join(' · ')}${filas.length > 8 ? ` · y ${filas.length - 8} más` : ''}`}
        onAutorizado={({ permiso }) => enviar(permiso)} onCerrar={() => setPidiendo(false)} />}
    </div>
  );
}

/** Cambió el costo: qué hacemos con el precio de venta. */
function PreguntaPrecio({ fila, facil = false, onDecidir }) {
  const { sugeridos, decision, costoAntes, costoFinal } = fila;
  const [otro, setOtro] = useState(decision === 'otro');
  const sube = costoFinal > costoAntes, [primero, ...resto] = sugeridos;
  const btn = facil ? 'mf-btn' : 'btn btn-secondary', btnSi = facil ? 'mf-btn mf-btn-principal' : 'btn btn-primary';
  if (decision && !facil) {
    return <p className="lm-decidido">{!fila.precios.length ? 'El precio de venta queda igual.' : `Precio de venta nuevo: ${fila.precios.map(s => `${s.nombre} ${pesos(s.ahora)}`).join(' · ')}.`} <button type="button" className="ap-link" onClick={() => { setOtro(false); onDecidir(null); }}>Cambiar</button></p>;
  }
  return (
    <div className="lm-pregunta">
      <p className={facil ? 'mf-pregunta' : ''}>Antes {pesos(costoAntes)}, ahora {pesos(costoFinal)}. {otro ? '¿A cuánto lo vendés?' : <>¿{sube ? 'Subimos' : 'Bajamos'} el precio de venta{resto.length ? ` de ${primero.nombre}` : ''} a <strong>{pesos(primero.ahora)}</strong>?</>}</p>
      {!otro && <p>Hoy lo vendés a {pesos(primero.antes)}.{resto.length > 0 && ` También ${sube ? 'subirían' : 'bajarían'}: ${resto.map(s => `${s.nombre} de ${pesos(s.antes)} a ${pesos(s.ahora)}`).join(', ')}.`}</p>}
      {otro ? (
        <OtroPrecio fila={fila} facil={facil} btn={btn} btnSi={btnSi} onDecidir={onDecidir} onVolver={() => { setOtro(false); onDecidir(null); }} />
      ) : (
        <div className={facil ? 'mf-botones' : 'lm-botones'}>
          <button type="button" className={btnSi} onClick={() => onDecidir('subir')}>{sube ? 'Sí, subir' : 'Sí, bajar'}</button>
          <button type="button" className={btn} onClick={() => setOtro(true)}>Elegir otro precio</button>
          <button type="button" className={btn} onClick={() => onDecidir('igual')}>Dejar igual</button>
        </div>
      )}
    </div>
  );
}
function OtroPrecio({ fila, facil, btn, btnSi, onDecidir, onVolver }) {
  const [valores, setValores] = useState(() => Object.fromEntries(fila.sugeridos.map(s => [s.id, String(s.ahora)])));
  const bien = fila.sugeridos.every(s => leerNumero(valores[s.id]) > 0);
  return (
    <>
      {fila.sugeridos.map(s => <label key={s.id} className={facil ? 'mf-campo' : 'lm-campo'}>Precio de venta ({s.nombre})<input aria-label={`Precio de venta de ${s.nombre}`} inputMode="decimal" value={valores[s.id]} onChange={e => setValores(v => ({ ...v, [s.id]: e.target.value }))} /></label>)}
      <div className={facil ? 'mf-botones' : 'lm-botones'}>
        <button type="button" className={btnSi} disabled={!bien} onClick={() => { onDecidir('otro', valores); }}>Usar este precio</button>
        <button type="button" className={btn} onClick={onVolver}>Volver</button>
      </div>
    </>
  );
}

/** Modo fácil: una pregunta por vez para un producto. */
function Guiado({ inicio, productos, existentes, soloCuenta = false, onListo, onCancelar }) {
  const [paso, setPaso] = useState(inicio.paso);
  const [r, setR] = useState(inicio.renglon);
  const [costo, setCosto] = useState('');
  const producto = productos.find(p => p.id === r.productoId) || inicio.producto;
  const formas = formasDeLlegar(producto), pr = formas.find(f => f.id === r.presentacionId) || formas[0];
  const fila = verRenglon(r, [producto]);
  const n = leerNumero(r.cantidad), decimal = pr.permiteDecimal === true;
  const cantidadBien = n > 0 && (decimal || Number.isInteger(n));
  const mover = d => setR(x => ({ ...x, cantidad: String(Math.max(1, Math.round((leerNumero(x.cantidad) || 0) + d))) }));
  const costoActual = fila?.costoAntes || 0, vigente = fila?.costoFinal || 0;
  const conCosto = valor => {
    const nuevo = { ...r, costo: valor, decision: null, precios: {} };
    setR(nuevo);
    if (preciosSugeridos(producto, pr, valor).length) setPaso('precio'); else onListo(nuevo);
  };
  const seguir = () => {
    if (inicio.costoSabido || soloCuenta) onListo(r);
    else if (!(costoActual > 0)) setPaso('costoNuevo');
    else setPaso('costo');
  };
  return (
    <section className="mf-tarjeta lm-guiado" aria-label={`Cargando ${nombreProducto(producto)}`}>
      <ImagenProducto src={producto.imagen} alt="" className="mf-foto-producto" />
      <h2>{nombreProducto(producto)}</h2>
      {paso === 'forma' && <>
        <p className="mf-pregunta">¿Cómo llegó?</p>
        <div className="mf-botones">{formas.map(f => <button key={f.id} type="button" className="mf-btn" onClick={() => {
          const previo = existentes.find(x => x.productoId === producto.id && x.presentacionId === f.id);
          setR(previo || { ...r, presentacionId: f.id });
          setPaso('cantidad');
        }}>{f.nombre}</button>)}</div>
      </>}
      {paso === 'cantidad' && <>
        <p className="mf-pregunta">¿Cuántos llegaron?{formas.length > 1 ? ` (${pr.nombre})` : ''}</p>
        {inicio.yaEstaba && <p>Ya lo habías anotado. Poné cuántos llegaron en total.</p>}
        <div className="lm-contador">
          <button type="button" aria-label="Uno menos" disabled={!(n > 1)} onClick={() => mover(-1)}><Minus size={36} aria-hidden="true" /></button>
          <input aria-label="¿Cuántos llegaron?" inputMode={decimal ? 'decimal' : 'numeric'} value={r.cantidad} onFocus={e => e.target.select()} onChange={e => setR({ ...r, cantidad: e.target.value })} onKeyDown={e => { if (e.key === 'Enter' && cantidadBien) seguir(); }} />
          <button type="button" aria-label="Uno más" onClick={() => mover(1)}><Plus size={36} aria-hidden="true" /></button>
        </div>
        <button type="button" className="mf-btn mf-btn-principal" disabled={!cantidadBien} onClick={seguir}><Check size={26} aria-hidden="true" /> Seguir</button>
      </>}
      {paso === 'costo' && <>
        <p className="mf-pregunta">¿{r.costo ? 'Te costó esto' : 'Te costó lo mismo'}? <strong>{pesos(vigente)}</strong></p>
        <p>Es lo que pagás por {formas.length > 1 ? `cada ${pr.nombre}` : 'cada uno'}.</p>
        <div className="mf-botones">
          <button type="button" className="mf-btn mf-btn-principal" onClick={() => (r.costo && r.decision ? onListo(r) : conCosto(r.costo))}>Sí</button>
          <button type="button" className="mf-btn" onClick={() => { setCosto(''); setPaso('costoNuevo'); }}>No</button>
        </div>
      </>}
      {paso === 'costoNuevo' && <>
        <label className="mf-campo mf-pregunta">¿Cuánto te costó {formas.length > 1 ? `cada ${pr.nombre}` : 'cada uno'}?
          <input autoFocus inputMode="decimal" value={costo} onChange={e => setCosto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && leerNumero(costo) > 0) conCosto(costo); }} />
        </label>
        <button type="button" className="mf-btn mf-btn-principal" disabled={!(leerNumero(costo) > 0)} onClick={() => conCosto(costo)}><Check size={26} aria-hidden="true" /> Seguir</button>
      </>}
      {paso === 'precio' && fila && <PreguntaPrecio facil fila={fila} onDecidir={(decision, precios = {}) => { if (decision) onListo({ ...r, decision, precios }); }} />}
      <div className="mf-botones">
        {paso !== inicio.paso && <button type="button" className="mf-btn" onClick={() => setPaso(paso === 'precio' ? 'costoNuevo' : 'cantidad')}><ArrowLeft size={26} aria-hidden="true" /> Volver</button>}
        <button type="button" className="mf-btn" onClick={onCancelar}>{inicio.corrigiendo ? 'Dejar como estaba' : 'Cancelar este producto'}</button>
      </div>
    </section>
  );
}
