import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Camera, Check, CheckCircle2, ChevronDown, ChevronUp, FileText, ImagePlus,
  Package, Search, Trash2, TrendingDown, TrendingUp, X
} from 'lucide-react';
import { apiFetch } from '../services/api';
import { Aviso } from './ComercioUI';
import {
  TIPOS_COMPROBANTE, UMBRAL_POR_DEFECTO, PASOS_REDONDEO, buscarProductos, cuerpoIngreso,
  itemsLista, leerNumero, numeroGuardado, prepararFilas, preciosDeFila, proveedorDetectado, renglonesCompraDudosa, resumen, textoTipoNuevo,
  tipoComprobanteValido, tipoNuevoSugerido, unidadesPorBulto
} from '../services/cargaRapida';
import { interpretarRenglon, sugerirPresentacion } from '../services/remitoInterpretacion';
import { completarFotosComprobante } from '../services/fotosRemito';
import ListaPrecios from './ListaPrecios';
import PreguntaColumna from './PreguntaColumna';
import RemitoFacil from './facil/RemitoFacil';
import '../styles/cargaRapida.css';

// Carga rápida: foto de la factura o de la lista de precios → "Esto es lo que voy a hacer" → un botón.
// Usa los mismos endpoints que la carga detallada (que sigue disponible y no se modifica).

const uuid = () => crypto.randomUUID();
const GRUPOS = [['cerrado', 'Bolsa, tacho o pack cerrado'], ['suelto', 'Suelto: kilo, litro, metro'], ['unidad', 'Por unidad']];
const MAX_ARCHIVOS = 6;
const TIPOS_DOCUMENTO = '.pdf,.xlsx,.xls,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';

// Mismo redondeo que eligió el comercio en la carga detallada (se guarda en este navegador).
function redondeoGuardado() {
  const inicial = { paso: 100, direccion: 'arriba' };
  try {
    const g = JSON.parse(localStorage.getItem('remitoIA.redondeoVenta') || 'null');
    if (g && PASOS_REDONDEO.includes(Number(g.paso))) inicial.paso = Number(g.paso);
    if (g && ['arriba', 'cercano', 'abajo'].includes(g.direccion)) inicial.direccion = g.direccion;
  } catch { /* sin almacenamiento: valores por defecto */ }
  return inicial;
}

const pesos = n => {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  const decimales = Number.isInteger(v) ? 0 : 2;
  return `$ ${v.toLocaleString('es-AR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })}`;
};
const numeroCorto = n => (n === null || n === undefined || !Number.isFinite(Number(n)) ? '' : Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 }));
const pctAbs = v => `${Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;
// En palabras: "Subió 8 %", "Bajó 3 %", "Igual" (más claro que "+8 %" para quien no usa mucho la compu).
const variacionTexto = v => {
  if (v === null || v === undefined) return '';
  const pct = Math.abs(v).toLocaleString('es-AR', { maximumFractionDigits: 1 });
  return v > 0.05 ? `Subió ${pct} %` : v < -0.05 ? `Bajó ${pct} %` : 'Igual';
};
const textoRedondeo = r => (r.paso ? `Redondeo de a $${r.paso} ${r.direccion === 'arriba' ? 'hacia arriba' : r.direccion === 'abajo' ? 'hacia abajo' : 'al más cercano'}` : 'Sin redondeo');

// Achica las fotos grandes antes de subirlas: la factura se sigue leyendo bien y sube mucho más rápido.
async function achicarParaLectura(archivo) {
  if (!/^image\/(jpeg|png|webp)$/.test(archivo.type) || archivo.size < 1.2 * 1024 * 1024) return archivo;
  try {
    const imagen = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    const lado = 2200;
    const escala = Math.min(1, lado / Math.max(imagen.width, imagen.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(imagen.width * escala);
    canvas.height = Math.round(imagen.height * escala);
    canvas.getContext('2d').drawImage(imagen, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
    if (!blob || blob.size >= archivo.size) return archivo;
    return new File([blob], archivo.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return archivo;
  }
}

// facil: revisión de a un renglón, grande. modoInicial 'precios': entra directo a "Lista de precios".
export default function CargaRapidaFactura({ proveedores = [], onIngresado, facil = false, modoInicial = 'ingreso' }) {
  const [modo, setModo] = useState(modoInicial);
  // La IA no está segura de una columna del Excel: se pregunta. respuestas: { hoja: { campo: letra } }.
  const [pregunta, setPregunta] = useState(null);
  const respuestas = useRef({});
  const [viendoPrecios, setViendoPrecios] = useState(false);
  const [archivos, setArchivos] = useState([]);
  const [fase, setFase] = useState('subir');
  const [remito, setRemito] = useState(null);
  const [decisiones, setDecisiones] = useState({});
  const [ajustes, setAjustes] = useState({});
  const [reglas, setReglas] = useState({ actualizar: true, umbral: String(UMBRAL_POR_DEFECTO), bajar: false });
  const [pctsTodos, setPctsTodos] = useState({ cerrado: '', suelto: '', unidad: '' });
  const [datos, setDatos] = useState({ proveedorId: '', tipoComprobante: '', numeroComprobante: '' });
  const [listaProveedores, setListaProveedores] = useState(proveedores);
  const [pestana, setPestana] = useState('actualizan');
  const [busqueda, setBusqueda] = useState(null); // { filaId, texto, producto }
  const [eligiendoNuevo, setEligiendoNuevo] = useState(null);
  const [verTodosAjuste, setVerTodosAjuste] = useState(false);
  // Productos que no tiene: se crean todos de una (16/11/2026). loteNuevos = los marcados con ese botón.
  const [verSinParecido, setVerSinParecido] = useState(false);
  const [loteNuevos, setLoteNuevos] = useState([]);
  // ¿Compró por unidad o por bulto? Una sola respuesta para todo el comprobante ('unidad' | 'bulto').
  const [compra, setCompra] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [resultado, setResultado] = useState(null);
  const [fotos, setFotos] = useState(null); // 'buscando' | { agregadas } después de confirmar
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const clave = useRef(uuid());
  const inputFoto = useRef(null);
  const inputDoc = useRef(null);
  const redondeo = useMemo(redondeoGuardado, []);

  useEffect(() => { setListaProveedores(proveedores); }, [proveedores]);
  useEffect(() => { cargarHistorial(); }, []);
  useEffect(() => () => archivos.forEach(a => a.url && URL.revokeObjectURL(a.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const modoRemito = remito?.modoCarga === 'precios' ? 'precios' : 'ingreso';
  const reglasCalculo = useMemo(() => ({
    actualizar: reglas.actualizar,
    umbral: leerNumero(reglas.umbral) ?? 0,
    bajar: reglas.bajar,
    paso: redondeo.paso,
    direccion: redondeo.direccion,
    pctGrupo: pctsTodos
  }), [reglas, redondeo, pctsTodos]);

  const filas = useMemo(() => (remito ? prepararFilas(remito, decisiones, modoRemito, compra) : []), [remito, decisiones, modoRemito, compra]);
  const compraDudosa = useMemo(() => renglonesCompraDudosa(remito, modoRemito), [remito, modoRemito]);
  const faltaCompra = compraDudosa.length > 0 && !compra;
  const precios = useMemo(() => filas.map(f => preciosDeFila(f, reglasCalculo, ajustes)), [filas, reglasCalculo, ajustes]);
  const res = useMemo(() => resumen(filas, precios), [filas, precios]);
  const erroresPrecio = precios.flatMap(p => p.errores);

  async function ejecutar(fn) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMensaje('');
    try { await fn(); } catch (e) { setError(e.message || 'Ocurrió un error.'); } finally { setBusy(false); }
  }

  async function cargarHistorial() {
    try {
      const r = await apiFetch('/remitos-ia');
      setHistorial((r.remitos || []).slice(0, 5));
    } catch { /* el historial es opcional */ }
  }

  // ---------- Subir ----------

  async function agregarArchivos(lista, esDocumento) {
    const nuevos = [...lista];
    if (!nuevos.length) return;
    respuestas.current = {};
    setError('');
    if (esDocumento) {
      archivos.forEach(a => a.url && URL.revokeObjectURL(a.url));
      setArchivos([{ archivo: nuevos[0], nombre: nuevos[0].name, url: null }]);
      clave.current = uuid();
      return;
    }
    const soloFotos = archivos.filter(a => a.url);
    if (soloFotos.length + nuevos.length > MAX_ARCHIVOS) {
      setError(`Podés subir hasta ${MAX_ARCHIVOS} fotos por comprobante.`);
      return;
    }
    const achicadas = await Promise.all(nuevos.map(achicarParaLectura));
    setArchivos([...soloFotos, ...achicadas.map(a => ({ archivo: a, nombre: a.name, url: URL.createObjectURL(a) }))]);
    clave.current = uuid();
  }

  function quitarArchivo(i) {
    setArchivos(actual => {
      const a = actual[i];
      if (a?.url) URL.revokeObjectURL(a.url);
      return actual.filter((_, j) => j !== i);
    });
    clave.current = uuid();
  }

  function prepararRevision(r) {
    const datosDoc = r.datosDocumento || {};
    const detectado = r.proveedorId ? null : proveedorDetectado(datosDoc.proveedor, listaProveedores);
    setDatos({
      proveedorId: r.proveedorId ? String(r.proveedorId) : detectado ? String(detectado.id) : '',
      tipoComprobante: tipoComprobanteValido(r.tipoComprobante) || '',
      numeroComprobante: r.numeroComprobante || ''
    });
    setRemito(r);
    setViendoPrecios(false);
    setDecisiones({});
    setAjustes({});
    setPctsTodos({ cerrado: '', suelto: '', unidad: '' });
    setPestana('actualizan');
    setBusqueda(null);
    setEligiendoNuevo(null);
    setVerSinParecido(false);
    setLoteNuevos([]);
    setCompra(null);
    setFase('revisar');
  }

  async function leer() {
    if (!archivos.length) return;
    setFase('leyendo');
    let ok = false;
    await ejecutar(async () => {
      const form = new FormData();
      form.append('claveIdempotencia', clave.current);
      form.append('modo', modo);
      form.append('columnas', JSON.stringify(respuestas.current));
      archivos.forEach(a => form.append('imagenes', a.archivo));
      let r;
      try { r = await apiFetch('/remitos-ia/analizar', { method: 'POST', body: form }); }
      catch (e) {
        if (e.data?.codigo !== 'FALTA_COLUMNA') throw e;
        setPregunta(e.data.pregunta);
        return;
      }
      if (!r.remito) throw new Error('No se pudo leer el comprobante.');
      if (r.remito.estado === 'confirmado' || r.remito.estado === 'precios_actualizados') throw new Error('Este comprobante ya fue cargado.');
      prepararRevision(r.remito);
      ok = true;
      cargarHistorial();
    });
    if (!ok) setFase('subir');
  }

  function contestarColumna(columna) {
    const { hoja, campo } = pregunta;
    respuestas.current = { ...respuestas.current, [hoja]: { ...respuestas.current[hoja], [campo]: columna } };
    setPregunta(null);
    leer();
  }

  async function abrirAnterior(item) {
    await ejecutar(async () => {
      const r = await apiFetch(`/remitos-ia/${item.id}`);
      setModo(r.remito?.modoCarga === 'precios' ? 'precios' : 'ingreso');
      prepararRevision(r.remito);
    });
  }

  function empezarDeNuevo() {
    archivos.forEach(a => a.url && URL.revokeObjectURL(a.url));
    setArchivos([]);
    respuestas.current = {};
    setRemito(null);
    setResultado(null);
    setFotos(null);
    setFase('subir');
    clave.current = uuid();
    cargarHistorial();
  }

  async function descartar() {
    if (!remito) return;
    if (!window.confirm('¿Descartar esta carga? No se tocó el stock ni los precios.')) return;
    await ejecutar(async () => {
      await apiFetch(`/remitos-ia/${remito.id}`, { method: 'DELETE' });
      empezarDeNuevo();
    });
  }

  // ---------- Decisiones ----------

  const decidir = (filaId, cambios) => setDecisiones(d => ({ ...d, [filaId]: { ...(d[filaId] || {}), ...cambios } }));
  const deshacer = filaId => setDecisiones(d => { const c = { ...d }; delete c[filaId]; return c; });

  // De a muchos: "Crear los N como nuevos" y "Sí a los N" (sin tocar renglón por renglón).
  function crearTodosNuevos(lista) {
    const ids = lista.map(f => f.id);
    setDecisiones(d => {
      const c = { ...d };
      ids.forEach(id => { c[id] = { ...(c[id] || {}), accion: 'nuevo', tipo: 'auto' }; });
      return c;
    });
    setLoteNuevos(ids);
    setVerSinParecido(false);
    setEligiendoNuevo(null);
  }
  function deshacerNuevos() {
    setDecisiones(d => { const c = { ...d }; loteNuevos.forEach(id => { delete c[id]; }); return c; });
    setLoteNuevos([]);
  }
  function aceptarParecidos(lista) {
    setDecisiones(d => {
      const c = { ...d };
      lista.forEach(f => { c[f.id] = { ...(c[f.id] || {}), accion: 'vincular', productoId: f.sugerencia.producto.id, presentacionId: f.sugerencia.presentacion.id, aceptado: false }; });
      return c;
    });
    setBusqueda(null);
  }

  function vincular(fila, producto, presentacion) {
    decidir(fila.id, { accion: 'vincular', productoId: producto.id, presentacionId: presentacion.id, aceptado: false });
    setBusqueda(null);
  }

  function elegirProducto(fila, producto) {
    const detalle = remito.detalles.find(d => d.id === fila.id);
    const activas = (producto.presentaciones || []).filter(pr => pr.activo !== false);
    const sugerida = sugerirPresentacion(producto, interpretarRenglon(detalle)).presentacion
      || (activas.length === 1 ? activas[0] : null);
    if (sugerida) vincular(fila, producto, sugerida);
    else setBusqueda(b => ({ ...b, producto }));
  }

  function setAjuste(claveAjuste, campo, valor) {
    setAjustes(a => ({ ...a, [claveAjuste]: { [campo]: valor } }));
  }

  async function crearProveedor(nombre) {
    const limpio = String(nombre || '').trim().slice(0, 150);
    if (!limpio) return;
    await ejecutar(async () => {
      const r = await apiFetch('/proveedores', { method: 'POST', body: JSON.stringify({ nombre: limpio }) });
      if (!r.proveedor?.id) throw new Error('No se pudo crear el proveedor.');
      setListaProveedores(l => [...l.filter(p => Number(p.id) !== Number(r.proveedor.id)), r.proveedor].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
      setDatos(d => ({ ...d, proveedorId: String(r.proveedor.id) }));
      setMensaje(`Proveedor "${r.proveedor.nombre}" creado.`);
    });
  }

  // ---------- Confirmar ----------

  const faltaComprobante = modoRemito === 'ingreso' && (!datos.proveedorId || !datos.tipoComprobante || !String(datos.numeroComprobante).trim());
  const incluidos = res.reconocidos + res.nuevos;
  const motivoBloqueo = faltaCompra
    ? 'Contestá si compraste por unidad o por bulto'
    : res.pendientes
    ? `Falta${res.pendientes === 1 ? '' : 'n'} confirmar ${res.pendientes} cosa${res.pendientes === 1 ? '' : 's'}`
    : erroresPrecio.length ? 'Hay un precio o % inválido'
      : faltaComprobante ? 'Completá proveedor y número de comprobante'
        : !incluidos ? 'No hay productos para cargar' : '';

  // Después de confirmar se buscan fotos (por código de barras) de los productos que no tienen.
  function seguirFotos(promesa) {
    setFotos('buscando');
    Promise.resolve(promesa)
      .then(r => setFotos({ agregadas: r?.agregadas || 0, buscadas: r?.buscadas || 0 }))
      .catch(() => setFotos({ agregadas: 0, buscadas: 0 }));
  }

  // elegidos: productos marcados en la lista "Antes / Ahora" (solo lista de precios).
  async function confirmar(elegidos) {
    if (motivoBloqueo || !remito) return;
    // Muchos productos nuevos de golpe: una pregunta más para no equivocarse.
    if (modoRemito === 'ingreso' && res.nuevos >= 10 && !window.confirm(`Se van a crear ${res.nuevos} productos nuevos y entrar al stock. ¿Confirmás?`)) return;
    let hecho = null;
    await ejecutar(async () => {
      if (modoRemito === 'precios') {
        const items = itemsLista(remito, filas, precios, redondeo.direccion).filter(i => elegidos.includes(i.productoId));
        if (!items.length) throw new Error('No hay productos para actualizar.');
        const r = await apiFetch(`/remitos-ia/${remito.id}/actualizar-precios`, { method: 'POST', body: JSON.stringify({ items }) });
        hecho = { modo: 'precios', productos: r.resultado?.productos ?? items.length, precios: r.resultado?.precios ?? items.reduce((n, i) => n + i.precios.length, 0) };
        seguirFotos(completarFotosComprobante(
          filas.filter(f => f.estado === 'listo' && elegidos.includes(Number(f.producto.id))).map(f => ({ ...remito.detalles.find(d => d.id === f.id), revision: { productoId: f.producto.id } })),
          { soloProductoIds: new Set(elegidos) }
        ));
        return;
      }
      const cuerpo = cuerpoIngreso(remito, filas, precios, { ...datos, numeroComprobante: String(datos.numeroComprobante).trim() }, redondeo.direccion);
      const guardado = await apiFetch(`/remitos-ia/${remito.id}`, { method: 'PUT', body: JSON.stringify(cuerpo) });
      if (!guardado.remito) throw new Error('No se pudo guardar la revisión.');
      setRemito(guardado.remito);
      const r = await apiFetch(`/remitos-ia/${guardado.remito.id}/confirmar`, {
        method: 'POST',
        body: JSON.stringify({ aprobado: true, versionRevision: guardado.remito.versionRevision })
      });
      hecho = { modo: 'ingreso', productos: incluidos, precios: res.preciosCambian, nuevos: res.nuevos };
      if (onIngresado) await onIngresado(r.resultado);
      seguirFotos(completarFotosComprobante(guardado.remito.detalles));
    });
    if (hecho) {
      setResultado(hecho);
      setFase('listo');
      cargarHistorial();
    }
  }

  // ---------- Pantallas ----------

  if (fase === 'listo' && resultado) {
    return (
      <section className="cr">
        <div className="cr-listo">
          <CheckCircle2 size={48} aria-hidden="true" />
          <h2>Listo</h2>
          {resultado.modo === 'precios'
            ? <p>Se actualizaron <strong>{resultado.precios} precios</strong> de {resultado.productos} productos. El stock no se tocó.</p>
            : <p>Entraron al stock <strong>{resultado.productos} productos</strong>{resultado.nuevos ? ` (${resultado.nuevos} nuevos)` : ''} y se cambiaron <strong>{resultado.precios} precios</strong>.</p>}
          {fotos === 'buscando' && <p className="cr-fotos" role="status">Buscando fotos de los productos que no tienen… no cierres esta pantalla.</p>}
          {fotos && fotos !== 'buscando' && (
            <p className="cr-fotos" role="status">
              {fotos.agregadas
                ? `Se agregaron fotos a ${fotos.agregadas} producto${fotos.agregadas === 1 ? '' : 's'}.`
                : fotos.buscadas
                  ? 'No se encontraron fotos por código de barras. Podés cargarlas desde Productos y stock → Sin foto.'
                  : 'Los productos sin foto (o sin código de barras) los podés completar desde Productos y stock → Sin foto.'}
            </p>
          )}
          <button type="button" className="cr-btn cr-btn-primario" onClick={empezarDeNuevo}>Cargar otra</button>
        </div>
      </section>
    );
  }

  if (pregunta) return <PreguntaColumna pregunta={pregunta} busy={busy} onElegir={contestarColumna} onCancelar={() => { setPregunta(null); empezarDeNuevo(); }} />;

  if (fase !== 'revisar' || !remito) {
    return (
      <section className="cr">
        <Aviso error={error} mensaje={mensaje} />
        <div className="cr-bloque" hidden={facil}>
          <h2 className="cr-h2">¿Qué vas a cargar?</h2>
          <div className="cr-modos" role="radiogroup" aria-label="Qué vas a cargar">
            <button type="button" role="radio" aria-checked={modo === 'ingreso'} className={`cr-modo ${modo === 'ingreso' ? 'activo' : ''}`} onClick={() => setModo('ingreso')} disabled={fase === 'leyendo'}>
              <span className="cr-modo-icono"><Package size={24} aria-hidden="true" /></span>
              <span><strong>Factura o remito</strong><small>Llegó mercadería: suma el stock y actualiza los precios que subieron.</small></span>
            </button>
            <button type="button" role="radio" aria-checked={modo === 'precios'} className={`cr-modo ${modo === 'precios' ? 'activo' : ''}`} onClick={() => setModo('precios')} disabled={fase === 'leyendo'}>
              <span className="cr-modo-icono"><FileText size={24} aria-hidden="true" /></span>
              <span><strong>Lista de precios</strong><small>Compara con tus precios y los actualiza. No toca el stock.</small></span>
            </button>
          </div>
        </div>

        <div className="cr-subir">
          {fase === 'leyendo' ? (
            <div className="cr-leyendo" role="status">
              <span className="cr-spinner" aria-hidden="true" />
              <strong>Leyendo {modo === 'precios' ? 'la lista' : 'la factura'}…</strong>
              <small>Suele tardar menos de un minuto. No cierres esta pantalla.</small>
            </div>
          ) : (
            <>
              <Camera size={40} aria-hidden="true" className="cr-subir-icono" />
              <strong className="cr-subir-titulo">Subí {modo === 'precios' ? 'la lista de precios' : 'la factura'}</strong>
              <small>Foto, PDF o Excel. Si son varias hojas, sacá una foto de cada una.</small>
              {archivos.length > 0 && (
                <ul className="cr-archivos">
                  {archivos.map((a, i) => (
                    <li key={`${a.nombre}-${i}`}>
                      {a.url ? <img src={a.url} alt={`Hoja ${i + 1}`} /> : <span className="cr-doc"><FileText size={20} aria-hidden="true" />{a.nombre}</span>}
                      <button type="button" aria-label={`Quitar ${a.nombre}`} onClick={() => quitarArchivo(i)}><X size={16} aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="cr-subir-botones">
                {archivos.length > 0 ? (
                  <>
                    <button type="button" className="cr-btn cr-btn-primario cr-btn-grande" onClick={leer} disabled={busy}>Leer {modo === 'precios' ? 'lista' : 'factura'}</button>
                    {archivos.some(a => a.url) && archivos.length < MAX_ARCHIVOS && (
                      <button type="button" className="cr-btn" onClick={() => inputFoto.current?.click()}><ImagePlus size={18} aria-hidden="true" /> Sumar otra hoja</button>
                    )}
                  </>
                ) : (
                  <>
                    <button type="button" className="cr-btn cr-btn-primario cr-btn-grande" onClick={() => inputFoto.current?.click()}><Camera size={20} aria-hidden="true" /> Sacar foto</button>
                    <button type="button" className="cr-btn cr-btn-grande" onClick={() => inputDoc.current?.click()}><FileText size={20} aria-hidden="true" /> Subir PDF o Excel</button>
                  </>
                )}
              </div>
              <small className="cr-nota">El proveedor y el número de comprobante los leo yo.</small>
            </>
          )}
          <input ref={inputFoto} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple hidden
            onChange={e => { agregarArchivos(e.target.files, false); e.target.value = ''; }} />
          <input ref={inputDoc} type="file" accept={TIPOS_DOCUMENTO} hidden
            onChange={e => { agregarArchivos(e.target.files, true); e.target.value = ''; }} />
        </div>

        {historial.length > 0 && fase !== 'leyendo' && (
          <div className="cr-caja cr-historial">
            <h3>Últimas cargas</h3>
            <ul>
              {historial.map(h => {
                const pendiente = h.estado !== 'confirmado' && h.estado !== 'precios_actualizados';
                return (
                  <li key={h.id}>
                    <span>{h.modoCarga === 'precios' ? 'Lista de precios' : 'Factura/remito'} {h.numeroComprobante || `#${h.id}`}</span>
                    <span className="cr-gris">{new Date(h.createdAt).toLocaleDateString('es-AR')}</span>
                    {pendiente
                      ? <button type="button" className="cr-link" onClick={() => abrirAnterior(h)} disabled={busy}>Seguir</button>
                      : <span className="cr-ok">{h.estado === 'confirmado' ? 'Ingresada' : 'Actualizada'}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    );
  }

  // ---------- Revisión ----------

  const datosDoc = remito.datosDocumento || {};
  const proveedor = listaProveedores.find(p => String(p.id) === String(datos.proveedorId));
  const titulo = proveedor?.nombre || datosDoc.proveedor || (modoRemito === 'precios' ? 'Lista de precios' : 'Factura o remito');
  const esLista = modoRemito === 'precios';
  const pendientes = filas.filter(f => f.estado === 'dudoso' || f.estado === 'revisar');
  // No se parecen a nada de lo que tiene: candidatos a "Crear los N como nuevos".
  // Los que se parecen a un producto tuyo (mismo nombre o código, otro envase) nunca entran acá.
  const sinParecido = pendientes.filter(f => f.estado === 'dudoso' && !f.sugerencia && !f.parecido && f.puedeNuevo);
  const parecidos = pendientes.filter(f => f.estado === 'dudoso' && f.sugerencia);
  // Costos que cambiaron 40 % o más (posible error de lectura): se confirman de a uno o todos juntos.
  const cambiosGrandes = pendientes.filter(f => f.estado === 'revisar' && f.cambioGrande);
  const agruparNuevos = sinParecido.length >= 2;
  const pendientesEnLista = agruparNuevos && !verSinParecido ? pendientes.filter(f => !sinParecido.includes(f)) : pendientes;
  const nuevosDelLote = filas.filter(f => loteNuevos.includes(f.id) && f.estado === 'nuevo').length;
  const umbral = leerNumero(reglas.umbral) ?? 0;
  const resumenTodos = GRUPOS.filter(([g]) => String(pctsTodos[g] || '').trim()).map(([g, texto]) => `${texto.split(/[,:]/)[0]} ${pctsTodos[g]} %`).join(' · ');

  const filtros = {
    actualizan: (f, i) => f.estado === 'nuevo' || precios[i]?.cambian > 0,
    baja: f => f.estado === 'listo' && f.tendencia === 'baja',
    igual: (f, i) => f.estado === 'listo' && !(precios[i]?.cambian > 0) && f.tendencia !== 'baja',
    todos: f => f.estado !== 'noTenes'
  };
  const enPestana = (f, i) => filtros[pestana](f, i);
  const cuenta = id => filas.filter((f, i) => filtros[id](f, i)).length;

  const camposComprobante = (
        <div className="cr-caja cr-comprobante">
          <label>Proveedor
            <select value={datos.proveedorId} onChange={e => setDatos(d => ({ ...d, proveedorId: e.target.value }))}>
              <option value="">Elegí el proveedor</option>
              {listaProveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          {!datos.proveedorId && datosDoc.proveedor && (
            <button type="button" className="cr-btn cr-btn-suave" onClick={() => crearProveedor(datosDoc.proveedor)} disabled={busy}>
              Crear “{String(datosDoc.proveedor).slice(0, 40)}”
            </button>
          )}
          <label>Comprobante
            <select value={datos.tipoComprobante} onChange={e => setDatos(d => ({ ...d, tipoComprobante: e.target.value }))}>
              <option value="">Tipo</option>
              {TIPOS_COMPROBANTE.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>Número
            <input value={datos.numeroComprobante} onChange={e => setDatos(d => ({ ...d, numeroComprobante: e.target.value }))} placeholder="0001-00001234" />
          </label>
          {remito.posiblesDuplicados?.length > 0 && (
            <p className="cr-alerta"><AlertTriangle size={16} aria-hidden="true" /> Este comprobante parece ya cargado antes. Revisá antes de confirmar.</p>
          )}
        </div>
  );
  // Un producto por renglón, como los toma itemsLista. Sin cambio de precio: solo se guarda el costo nuevo.
  const filasPrecios = esLista ? itemsLista(remito, filas, precios, redondeo.direccion).map(item => {
    const i = remito.detalles.findIndex(d => d.id === item.detalleId);
    const cambian = precios[i].presentaciones.filter(p => p.cambia);
    return { id: item.productoId, nombre: filas[i].producto.nombre, precios: cambian.map(p => ({ id: p.id, nombre: p.nombre, antes: p.actual, ahora: p.precio })), nota: cambian.length ? '' : 'El precio de venta no cambia: solo se guarda el costo nuevo.' };
  }) : [];
  const listaPrecios = <ListaPrecios filas={filasPrecios} busy={busy} error={error} onVolver={facil ? descartar : () => setViendoPrecios(false)} onAplicar={confirmar} />;

  if (viendoPrecios && !motivoBloqueo) return <section className="cr">{listaPrecios}</section>;

  if (facil) {
    return (
      <section className="cr">
        <Aviso error={esLista ? '' : error} mensaje={mensaje} />
        {faltaCompra
          ? <PreguntaCompra renglon={compraDudosa[0]} cantidadRenglones={compraDudosa.length} compra={compra} busy={busy} onElegir={setCompra} />
          : <RemitoFacil
              filas={filas} precios={precios} esLista={esLista} busy={busy} productos={remito.productos || []}
              onDecidir={decidir} onDeshacer={deshacer} onVincular={vincular}
              onElegirProducto={(f, p) => {
                const activas = (p.presentaciones || []).filter(pr => pr.activo !== false);
                vincular(f, p, sugerirPresentacion(p, interpretarRenglon(remito.detalles.find(d => d.id === f.id))).presentacion || activas.find(pr => pr.requiereCerrado) || activas[0]);
              }}
              final={esLista ? listaPrecios : (
                <section className="mf-tarjeta">
                  <h2>Ya revisaste todo</h2>
                  <p>Falta decir de quién es la factura. Todavía no se sumó nada al stock.</p>
                  {camposComprobante}
                  {motivoBloqueo && <p className="mf-aviso">{motivoBloqueo}.</p>}
                  <button type="button" className="mf-btn mf-btn-principal" disabled={busy || !!motivoBloqueo} onClick={() => confirmar()}><CheckCircle2 size={26} aria-hidden="true" /> {busy ? 'Guardando…' : 'Terminar y sumar al stock'}</button>
                </section>
              )}
            />}
        <button type="button" className="mf-btn" onClick={descartar} disabled={busy}><Trash2 size={24} aria-hidden="true" /> Descartar todo y empezar de nuevo</button>
      </section>
    );
  }

  return (
    <section className={`cr cr-revision${esLista ? ' cr-precios-solo' : ''}`}>
      <header className="cr-cabecera">
        <div>
          <div className="cr-sobre">{esLista ? 'Lista de precios · comparada con tus precios' : 'Factura o remito'}</div>
          <h2 className="cr-titulo">{titulo}</h2>
          <div className="cr-sub">
            {[remito.tipoComprobante, remito.numeroComprobante].filter(Boolean).join(' ')}
            {remito.totalComprobante ? ` · Total ${pesos(Number(remito.totalComprobante))}` : ''}
            {esLista ? ' · El stock no se toca: solo precios.' : ''}
          </div>
        </div>
        <div className="cr-cabecera-botones">
          {archivos.find(a => a.url) && (
            <a className="cr-btn" href={archivos.find(a => a.url).url} target="_blank" rel="noreferrer">Ver la foto</a>
          )}
          <button type="button" className="cr-btn" onClick={descartar} disabled={busy}><Trash2 size={16} aria-hidden="true" /> Descartar</button>
        </div>
      </header>

      <Aviso error={error} mensaje={mensaje} />

      {!esLista && camposComprobante}

      {/* Cuántos renglones tiene el archivo y cuántos se leyeron (Excel): nunca se pierde uno en silencio. */}
      {datosDoc.lectura?.renglones > 0 && datosDoc.lectura.leidos >= datosDoc.lectura.renglones && (
        <p className="cr-compra-elegida"><Check size={16} aria-hidden="true" /> <span>Leí los <strong>{datosDoc.lectura.renglones}</strong> renglones del archivo.</span></p>
      )}
      {datosDoc.lectura?.renglones > 0 && datosDoc.lectura.leidos < datosDoc.lectura.renglones && (
        <p className="cr-alerta" role="alert"><AlertTriangle size={16} aria-hidden="true" /> Leí {datosDoc.lectura.leidos} de {datosDoc.lectura.renglones} renglones del archivo.</p>
      )}
      {/* La IA no leyó todos los renglones del Excel (remitoTextoIAService.analizarExcel): que se vea cuáles. */}
      {(datosDoc.advertencias || []).filter(a => typeof a === 'string' && a.startsWith('Faltaron')).map(a => (
        <p key={a} className="cr-alerta" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {a}</p>
      ))}

      {compraDudosa.length > 0 && (
        <PreguntaCompra renglon={compraDudosa[0]} cantidadRenglones={compraDudosa.length} compra={compra} busy={busy} onElegir={setCompra} />
      )}

      <div className="cr-tiles">
        <div className="cr-tile">
          <span>Productos {esLista ? 'en la lista' : 'en la factura'}</span>
          <strong>{res.total}</strong>
          <small>{res.pendientes ? `${res.reconocidos} reconocidos` : esLista && res.noTenes ? `${res.reconocidos} los tenés cargados` : `Reconocí ${res.reconocidos === res.total ? 'todos' : res.reconocidos}`}</small>
        </div>
        <div className="cr-tile cr-tile-sube">
          <span>Subieron</span>
          <strong>{res.sube}</strong>
          <small>{res.promedioSuba !== null ? `En promedio ${pctAbs(res.promedioSuba)} más caro` : 'Ninguno'}</small>
        </div>
        {esLista ? (
          <div className="cr-tile cr-tile-baja">
            <span>Bajaron</span>
            <strong>{res.baja}</strong>
            <small>{res.promedioBaja !== null ? `En promedio ${pctAbs(res.promedioBaja)} más barato` : 'Ninguno'}</small>
          </div>
        ) : (
          <div className="cr-tile cr-tile-stock">
            <span>Entra al stock</span>
            <strong className="cr-tile-texto">{res.ingreso.slice(0, 3).join(' · ') || '—'}{res.ingreso.length > 3 ? ` y ${res.ingreso.length - 3} más` : ''}</strong>
            <small>Cada uno en su unidad</small>
          </div>
        )}
        <div className="cr-tile">
          <span>Precios nuevos</span>
          <strong>{res.preciosCambian}</strong>
          <small>{res.actualizan ? `En ${res.actualizan} productos` : 'Ninguno por ahora'}</small>
        </div>
      </div>

      <div className="cr-dos">
        <div className="cr-caja">
          <h3>Esto es lo que voy a hacer</h3>
          {!esLista && (
            <p className="cr-check-fijo"><Check size={18} aria-hidden="true" /> <span><strong>Sumar el stock de {incluidos} productos</strong><small>Bolsas y tachos como cerrados, lo suelto en kilos o litros, los packs en unidades</small></span></p>
          )}
          <label className="cr-check">
            <input type="checkbox" checked={reglas.actualizar} onChange={e => setReglas(r => ({ ...r, actualizar: e.target.checked }))} />
            <span><strong>Actualizar el precio de los que subieron</strong><small>Cada presentación con su propio %. Si no tocás nada, uso el que ya tenía.</small></span>
          </label>
          <label className="cr-check">
            <input type="checkbox" checked={umbral > 0} onChange={e => setReglas(r => ({ ...r, umbral: e.target.checked ? String(UMBRAL_POR_DEFECTO) : '0' }))} />
            <span>
              <strong>No tocar los que subieron menos del{' '}
                <input className="cr-mini" aria-label="Porcentaje mínimo de suba" inputMode="decimal" value={reglas.umbral} onChange={e => setReglas(r => ({ ...r, umbral: e.target.value }))} /> %
              </strong>
              <small>{res.chicas ? `${res.chicas} producto${res.chicas === 1 ? '' : 's'}: solo se guarda el costo nuevo` : 'En este comprobante no hay ninguno'}</small>
            </span>
          </label>
          <label className="cr-check">
            <input type="checkbox" checked={reglas.bajar} onChange={e => setReglas(r => ({ ...r, bajar: e.target.checked }))} />
            <span><strong>Bajar el precio de los que bajaron</strong><small>{res.baja ? `${res.baja} producto${res.baja === 1 ? '' : 's'}. Si no lo tildás, ganás un poco más.` : 'En este comprobante no hay ninguno'}</small></span>
          </label>
        </div>

        {pendientes.length ? (
          <div className="cr-caja cr-pendientes">
            <h3>Solo necesito que me confirmes {pendientes.length} cosa{pendientes.length === 1 ? '' : 's'}</h3>
            {agruparNuevos && (
              <div className="cr-lote cr-lote-nuevos">
                <div className="cr-lote-texto">
                  <strong>{sinParecido.length} productos no los tenés cargados</strong>
                  <small>Se crean como productos nuevos con el nombre, el código y el costo que vienen en el comprobante. El precio de venta sale de tus márgenes y después lo podés cambiar.</small>
                </div>
                <div className="cr-lote-botones">
                  <button type="button" className="cr-btn cr-btn-primario cr-btn-grande" onClick={() => crearTodosNuevos(sinParecido)} disabled={busy}>
                    Crear los {sinParecido.length} como nuevos
                  </button>
                  <button type="button" className="cr-btn" aria-expanded={verSinParecido} onClick={() => setVerSinParecido(v => !v)} disabled={busy}>
                    {verSinParecido ? 'Ocultar la lista' : 'Ver la lista y elegir de a uno'}
                  </button>
                </div>
              </div>
            )}
            {parecidos.length >= 2 && (
              <div className="cr-lote">
                <div className="cr-lote-texto">
                  <strong>{parecidos.length} se parecen a productos que ya tenés</strong>
                  <small>Fijate abajo cada uno. Si están todos bien, aceptalos de una.</small>
                </div>
                <div className="cr-lote-botones">
                  <button type="button" className="cr-btn" onClick={() => aceptarParecidos(parecidos)} disabled={busy}>Sí a los {parecidos.length}</button>
                </div>
              </div>
            )}
            {cambiosGrandes.length >= 2 && (
              <div className="cr-lote">
                <div className="cr-lote-texto">
                  <strong>{cambiosGrandes.length} costos cambiaron mucho</strong>
                  <small>Subieron o bajaron 40 % o más respecto de lo que tenías. Mirá abajo cada uno: si están bien, aceptalos de una.</small>
                </div>
                <div className="cr-lote-botones">
                  <button type="button" className="cr-btn" onClick={() => cambiosGrandes.forEach(f => decidir(f.id, { aceptado: true, ...(f.producto && !f.decision?.accion ? { accion: 'vincular', productoId: f.producto.id, presentacionId: f.presentacion.id } : {}) }))} disabled={busy}>
                    Están bien los {cambiosGrandes.length}
                  </button>
                </div>
              </div>
            )}
            <ul>
              {pendientesEnLista.map(f => (
                <Pendiente
                  key={f.id}
                  fila={f}
                  esLista={esLista}
                  busy={busy}
                  busqueda={busqueda?.filaId === f.id ? busqueda : null}
                  eligiendoNuevo={eligiendoNuevo === f.id}
                  tipoSugerido={eligiendoNuevo === f.id ? tipoNuevoSugerido(remito.detalles.find(d => d.id === f.id), remito.productos) : null}
                  productos={remito.productos || []}
                  onSi={() => vincular(f, f.sugerencia.producto, f.sugerencia.presentacion)}
                  onBuscar={() => { setBusqueda({ filaId: f.id, texto: '', producto: null }); setEligiendoNuevo(null); }}
                  onTextoBusqueda={texto => setBusqueda(b => ({ ...b, texto, producto: null }))}
                  onCerrarBusqueda={() => setBusqueda(null)}
                  onElegirProducto={p => elegirProducto(f, p)}
                  onElegirPresentacion={(p, pr) => vincular(f, p, pr)}
                  onNuevo={() => { setEligiendoNuevo(f.id); setBusqueda(null); }}
                  onTipoNuevo={tipo => { decidir(f.id, { accion: 'nuevo', tipo }); setEligiendoNuevo(null); }}
                  onExcluir={() => decidir(f.id, { accion: 'excluir' })}
                  onAceptar={() => decidir(f.id, { aceptado: true, ...(f.producto && !f.decision?.accion ? { accion: 'vincular', productoId: f.producto.id, presentacionId: f.presentacion.id } : {}) })}
                  onCorregir={(campo, valor) => decidir(f.id, { [campo]: valor })}
                />
              ))}
            </ul>
            <p className="cr-gris">Cuando me confirmás un producto, la próxima vez de este proveedor lo reconozco solo.</p>
            {nuevosDelLote > 0 && <AvisoLote cantidad={nuevosDelLote} busy={busy} onVer={() => setPestana('actualizan')} onDeshacer={deshacerNuevos} />}
          </div>
        ) : (
          <div className="cr-caja cr-todo-bien">
            <CheckCircle2 size={34} aria-hidden="true" />
            <strong>{nuevosDelLote > 0 ? 'Listo, no falta confirmar nada' : 'Reconocí todo'}</strong>
            <span>No hace falta que confirmes nada. Si está bien, tocá <b>{esLista ? 'Actualizar precios' : 'Confirmar todo'}</b>.</span>
            {esLista && res.noTenes > 0 && <small>{res.noTenes} de la lista no los vendés: con esos no hago nada.</small>}
            {nuevosDelLote > 0 && <AvisoLote cantidad={nuevosDelLote} busy={busy} onVer={() => setPestana('actualizan')} onDeshacer={deshacerNuevos} />}
          </div>
        )}
      </div>

      <div className="cr-caja cr-todos">
        <button type="button" className="cr-todos-cabecera" aria-expanded={verTodosAjuste} onClick={() => setVerTodosAjuste(v => !v)}>
          <span>
            <strong>Cambiar el % a todos de una</strong>
            <small>{resumenTodos || 'Opcional. Pone el mismo % en todo el comprobante según cómo se vende.'}</small>
          </span>
          {verTodosAjuste ? <ChevronUp size={20} aria-hidden="true" /> : <ChevronDown size={20} aria-hidden="true" />}
        </button>
        {verTodosAjuste && (
          <div className="cr-todos-campos">
            {GRUPOS.map(([g, texto]) => (
              <label key={g}>{texto}
                <span className="cr-input-pct"><input inputMode="decimal" aria-label={`Porcentaje para ${texto}`} value={pctsTodos[g]} onChange={e => setPctsTodos(p => ({ ...p, [g]: e.target.value }))} placeholder="—" /><span aria-hidden="true">%</span></span>
              </label>
            ))}
            {resumenTodos && <button type="button" className="cr-btn" onClick={() => setPctsTodos({ cerrado: '', suelto: '', unidad: '' })}>Borrar</button>}
            <small className="cr-gris">
              Se aplica apenas lo escribís, a todos los productos del comprobante (también a los nuevos y a los que confirmes después).
              Si cambiás el % o el precio de uno a mano, manda el tuyo. El % queda guardado en el producto. {textoRedondeo(redondeo)}.
            </small>
          </div>
        )}
      </div>

      <div className="cr-caja cr-detalle">
        <div className="cr-detalle-cabecera">
          <div>
            <h3>{esLista ? 'Comparación' : 'Detalle'}</h3>
            <small className="cr-gris">Cambiá el % o el precio de cualquiera: si tocás uno, el otro se recalcula solo.</small>
          </div>
          <div className="cr-pestanas" role="tablist">
            {[['actualizan', 'Se actualizan'], ['baja', 'Bajaron'], ['igual', 'Igual o sin cambio'], ['todos', 'Todos']].map(([id, texto]) => (
              <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? 'activa' : ''} onClick={() => setPestana(id)}>
                {texto} ({cuenta(id)})
              </button>
            ))}
          </div>
        </div>
        <div className="cr-filas">
          {filas.map((f, i) => (enPestana(f, i) ? (
            <FilaDetalle key={f.id} fila={f} precios={precios[i]} esLista={esLista} ajustes={ajustes}
              onAjuste={setAjuste} onDeshacer={() => deshacer(f.id)} />
          ) : null))}
          {!filas.some(enPestana) && <p className="cr-vacio">No hay productos en esta pestaña.</p>}
        </div>
      </div>

      <footer className="cr-pie">
        <div className="cr-pie-texto">
          {motivoBloqueo
            ? <span className="cr-pie-falta"><AlertTriangle size={16} aria-hidden="true" /> {motivoBloqueo}</span>
            : esLista
              ? <span>Se actualizan <strong>{res.preciosCambian} precios</strong> de <strong>{res.actualizan} productos</strong> · el stock no se toca</span>
              : <span>Stock de <strong>{incluidos} productos</strong>{res.nuevos ? <> (<strong>{res.nuevos} {res.nuevos === 1 ? 'nuevo' : 'nuevos'}</strong>)</> : null} · <strong>{res.preciosCambian} precios</strong> nuevos</span>}
        </div>
        <button type="button" className="cr-btn cr-btn-primario cr-btn-grande" onClick={() => (esLista ? setViendoPrecios(true) : confirmar())} disabled={busy || !!motivoBloqueo}>
          {busy ? 'Guardando…' : esLista ? 'Actualizar precios' : 'Confirmar todo'}
        </button>
      </footer>
    </section>
  );
}

// Una sola pregunta para todo el comprobante cuando no queda claro si la cantidad es de unidades o de bultos
// (por ejemplo una columna UxB con el precio por unidad). Ejemplo con el primer renglón.
function PreguntaCompra({ renglon, cantidadRenglones, compra, busy, onElegir }) {
  const datos = renglon.datosExtraidos || {};
  const nombre = renglon.descripcionOriginal || datos.descripcion || 'el primer producto';
  const q = numeroGuardado(renglon.revision?.cantidad ?? datos.cantidad);
  const n = unidadesPorBulto(renglon);
  const cant = q > 0 ? numeroCorto(q) : 'la cantidad';
  if (compra) {
    return (
      <p className="cr-compra-elegida">
        <Check size={16} aria-hidden="true" /> <span>Compraste <strong>{compra === 'unidad' ? 'por unidad' : `por bulto (de a ${n})`}</strong></span>
        <button type="button" className="cr-link" onClick={() => onElegir(compra === 'unidad' ? 'bulto' : 'unidad')} disabled={busy}>
          Cambiar a {compra === 'unidad' ? 'por bulto' : 'por unidad'}
        </button>
      </p>
    );
  }
  return (
    <div className="cr-caja cr-pregunta-compra" role="group" aria-labelledby="cr-pregunta-compra-titulo">
      <h3 id="cr-pregunta-compra-titulo">¿Cómo compraste esta mercadería?</h3>
      <p>
        Por ejemplo <strong>{nombre}</strong>: dice cantidad <strong>{cant}</strong> y que viene de a <strong>{n}</strong>.
      </p>
      <div className="cr-pregunta-botones">
        <button type="button" className="cr-btn cr-btn-grande cr-opcion" onClick={() => onElegir('unidad')} disabled={busy}>
          <strong>Por unidad</strong>
          <small>{q > 0 ? `${cant} = ${cant} ${q === 1 ? 'unidad' : 'unidades'}` : 'La cantidad son unidades sueltas'}</small>
        </button>
        <button type="button" className="cr-btn cr-btn-grande cr-opcion" onClick={() => onElegir('bulto')} disabled={busy}>
          <strong>Por bulto</strong>
          <small>{q > 0 ? `${cant} = ${cant} ${q === 1 ? 'bulto' : 'bultos'} de ${n} (${numeroCorto(q * n)} unidades)` : `La cantidad son bultos de ${n}`}</small>
        </button>
      </div>
      <small className="cr-gris">
        Vale para {cantidadRenglones === 1 ? 'este producto' : `los ${cantidadRenglones} productos que vienen en bulto`}. Lo podés cambiar después. Si tu producto no tiene ese bulto, entra igual en unidades.
      </small>
    </div>
  );
}

// Después de "Crear los N como nuevos": se puede ver la lista o volver atrás de una.
function AvisoLote({ cantidad, busy, onVer, onDeshacer }) {
  return (
    <div className="cr-lote cr-lote-hecho" role="status">
      <div className="cr-lote-texto">
        <strong>Se van a crear {cantidad} productos nuevos</strong>
        <small>Están en la pestaña “Se actualizan”. Todavía no se guardó nada.</small>
      </div>
      <div className="cr-lote-botones">
        <button type="button" className="cr-btn" onClick={onVer} disabled={busy}>Ver la lista</button>
        <button type="button" className="cr-btn" onClick={onDeshacer} disabled={busy}>Deshacer los {cantidad}</button>
      </div>
    </div>
  );
}

function Pendiente({
  fila, esLista, busy, busqueda, eligiendoNuevo, tipoSugerido, productos,
  onSi, onBuscar, onTextoBusqueda, onCerrarBusqueda, onElegirProducto, onElegirPresentacion,
  onNuevo, onTipoNuevo, onExcluir, onAceptar, onCorregir
}) {
  const s = fila.sugerencia;
  const encontrados = busqueda ? buscarProductos(productos, busqueda.texto) : [];
  return (
    <li className="cr-pendiente">
      <div className="cr-pendiente-texto">
        <span className="cr-gris">“{fila.descripcion}”</span>
        {fila.estado === 'revisar'
          ? <span className="cr-motivo"><AlertTriangle size={15} aria-hidden="true" /> {fila.producto ? <><strong>{fila.producto.nombre}</strong>: </> : null}{fila.motivo}</span>
          : s ? <span>¿es <strong>{s.producto.nombre}</strong> <span className="cr-gris">({s.presentacion.nombre})</span>?</span>
            : fila.parecido ? (fila.parecido.otroTamano
              ? <span>Se parece a <strong>{fila.parecido.producto.nombre}</strong>, pero es de otro tamaño. Si es otro producto, tocá “Es nuevo”.</span>
              : <span>Se parece a <strong>{fila.parecido.producto.nombre}</strong>, pero no viene en la misma presentación. Si es ese, tocá “Buscar” y elegilo.</span>)
            : <span>{esLista ? 'No sé qué producto es.' : 'No lo encontré entre tus productos.'}</span>}
      </div>

      {fila.estado === 'revisar' && !esLista && !fila.repetido && (
        <div className="cr-corregir">
          <label>Cantidad<input inputMode="decimal" value={fila.decision?.cantidad ?? numeroCorto(fila.cantidad)} onChange={e => onCorregir('cantidad', e.target.value)} /></label>
          <label>Costo{fila.presentacion ? ` (${fila.presentacion.nombre})` : ''}<input inputMode="decimal" value={fila.decision?.costo ?? numeroCorto(fila.costo)} onChange={e => onCorregir('costo', e.target.value)} /></label>
        </div>
      )}

      <div className="cr-pendiente-botones">
        {fila.estado === 'dudoso' && s && <button type="button" className="cr-btn cr-btn-primario" onClick={onSi} disabled={busy}>Sí</button>}
        {fila.estado === 'revisar' && (fila.producto || fila.costoRaro) && !fila.bloqueante && !fila.repetido && (fila.cantidad > 0 || esLista) && fila.costo > 0 &&
          <button type="button" className="cr-btn cr-btn-primario" onClick={onAceptar} disabled={busy}>Está bien</button>}
        {!fila.repetido && <button type="button" className="cr-btn" onClick={onBuscar} disabled={busy}><Search size={15} aria-hidden="true" /> {s || fila.producto ? 'Es otro' : 'Buscar'}</button>}
        {fila.puedeNuevo && <button type="button" className="cr-btn" onClick={onNuevo} disabled={busy}>Es nuevo</button>}
        <button type="button" className="cr-btn" onClick={onExcluir} disabled={busy}>{esLista ? 'No lo vendo' : 'No cargar'}</button>
      </div>

      {eligiendoNuevo && (
        <div className="cr-elegir">
          <strong>¿Cómo lo vendés?</strong>
          <div className="cr-pendiente-botones">
            <button type="button" className="cr-btn cr-btn-suave" onClick={() => onTipoNuevo('auto')}>{textoTipoNuevo(tipoSugerido)}</button>
            {tipoSugerido && tipoSugerido !== 'unidad' && <button type="button" className="cr-btn" onClick={() => onTipoNuevo('unidad')}>Entero, por unidad</button>}
          </div>
          <small className="cr-gris">Los precios salen de tus márgenes habituales. Después los podés cambiar en Productos.</small>
        </div>
      )}

      {busqueda && (
        <div className="cr-elegir">
          <div className="cr-buscar">
            <Search size={16} aria-hidden="true" />
            <input autoFocus placeholder="Escribí parte del nombre" value={busqueda.texto} onChange={e => onTextoBusqueda(e.target.value)} aria-label="Buscar producto" />
            <button type="button" aria-label="Cerrar búsqueda" onClick={onCerrarBusqueda}><X size={16} aria-hidden="true" /></button>
          </div>
          {busqueda.producto ? (
            <>
              <small>¿En qué presentación vino <strong>{busqueda.producto.nombre}</strong>?</small>
              <div className="cr-pendiente-botones">
                {(busqueda.producto.presentaciones || []).filter(pr => pr.activo !== false).map(pr => (
                  <button key={pr.id} type="button" className="cr-btn" onClick={() => onElegirPresentacion(busqueda.producto, pr)}>{pr.nombre}</button>
                ))}
              </div>
            </>
          ) : (
            <ul className="cr-resultados">
              {encontrados.map(p => (
                <li key={p.id}><button type="button" onClick={() => onElegirProducto(p)}>{p.nombre}{p.marca ? <span className="cr-gris"> · {p.marca}</span> : null}</button></li>
              ))}
              {busqueda.texto && !encontrados.length && <li className="cr-gris">No encontré productos con ese nombre.</li>}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

// % y precio de cada presentación: si se toca uno, el otro se recalcula.
function PreciosEditables({ lista, ajustes, onAjuste, nuevo = false }) {
  return (
    <div className="cr-precios-lista">
      {lista.map(p => {
        const aj = ajustes[p.clave] || {};
        const nota = p.error ? p.error : nuevo ? 'precio de venta' : p.cambia ? `antes ${pesos(p.actual)}` : 'sin cambio';
        return (
          <div key={p.id} className={`cr-precio ${p.cambia ? 'cambia' : ''} ${p.error ? 'con-error' : ''}`}>
            <small className="cr-precio-nombre">{p.nombre}</small>
            <div className="cr-precio-inputs">
              <label className="cr-input-pct">
                <input inputMode="decimal" aria-label={`Porcentaje de ganancia ${p.nombre}`}
                  value={aj.pct !== undefined ? aj.pct : numeroCorto(p.pct)}
                  onChange={e => onAjuste(p.clave, 'pct', e.target.value)} />
                <span aria-hidden="true">%</span>
              </label>
              <label className="cr-input-precio">
                <span aria-hidden="true">$</span>
                <input inputMode="decimal" aria-label={`Precio ${p.nombre}`}
                  value={aj.precio !== undefined ? aj.precio : numeroCorto(p.precio)}
                  onChange={e => onAjuste(p.clave, 'precio', e.target.value)} />
              </label>
            </div>
            <small className="cr-antes">{nota}</small>
          </div>
        );
      })}
    </div>
  );
}

function FilaDetalle({ fila, precios, esLista, ajustes, onAjuste, onDeshacer }) {
  if (fila.estado === 'excluido') {
    return (
      <div className="cr-fila cr-fila-excluida">
        <div className="cr-fila-producto"><strong>{fila.descripcion}</strong><span className="cr-chip">No se carga</span></div>
        <button type="button" className="cr-link" onClick={onDeshacer}>Volver a incluir</button>
      </div>
    );
  }
  if (fila.estado === 'dudoso' || fila.estado === 'revisar') {
    return (
      <div className="cr-fila cr-fila-excluida">
        <div className="cr-fila-producto"><strong>{fila.descripcion}</strong><span className="cr-chip cr-chip-aviso">Falta confirmar (arriba)</span></div>
      </div>
    );
  }
  if (fila.estado === 'nuevo') {
    return (
      <div className="cr-fila">
        <div className="cr-fila-producto">
          <strong>{fila.alta?.datos?.nombre || fila.descripcion}</strong>
          <span className="cr-chip cr-chip-nuevo">Producto nuevo · {textoTipoNuevo(fila.tipoNuevo)}</span>
          <button type="button" className="cr-link" onClick={onDeshacer}>Deshacer</button>
        </div>
        <div className="cr-fila-costo"><small>Costo</small><span><strong>{pesos(fila.costo)}</strong></span></div>
        <div className="cr-fila-var" />
        <div className="cr-fila-precios">
          <PreciosEditables lista={precios.presentaciones} ajustes={ajustes} onAjuste={onAjuste} nuevo />
        </div>
        {!esLista && <div className="cr-fila-entra"><strong>{fila.ingreso?.principal}</strong><small>{fila.ingreso?.detalle}</small></div>}
      </div>
    );
  }
  if (fila.estado !== 'listo') return null;

  const sube = fila.tendencia === 'sube', baja = fila.tendencia === 'baja';
  // Producto por peso con un solo precio (fiambre, queso): se muestra cuánto sale por gramos.
  const soloKilo = fila.presentaciones.length === 1 && /kg|kilo/i.test(fila.producto.unidadBase || '');
  const kilo = precios.presentaciones.find(p => p.factor === 1);
  return (
    <div className="cr-fila">
      <div className="cr-fila-producto">
        <strong>{fila.producto.nombre}</strong>
        <span className="cr-chip">{fila.comoSeVende}</span>
        {fila.origen === 'elegido' && <button type="button" className="cr-link" onClick={onDeshacer}>Cambiar</button>}
      </div>
      <div className="cr-fila-costo">
        <small>{esLista ? 'Tu costo → lista' : `Costo (${fila.presentacion.nombre})`}</small>
        <span>{fila.costoCompraAnt !== null && <s>{pesos(fila.costoCompraAnt)}</s>} <strong>{pesos(fila.costo)}</strong></span>
      </div>
      <div className="cr-fila-var">
        {fila.variacion !== null
          ? <span className={`cr-var ${sube ? 'sube' : baja ? 'baja' : ''}`}>{sube ? <TrendingUp size={14} aria-hidden="true" /> : baja ? <TrendingDown size={14} aria-hidden="true" /> : null}{variacionTexto(fila.variacion)}</span>
          : <span className="cr-gris cr-sin">sin costo anterior</span>}
      </div>
      <div className="cr-fila-precios">
        <PreciosEditables lista={precios.presentaciones} ajustes={ajustes} onAjuste={onAjuste} />
        {soloKilo && kilo && (
          <small className="cr-gris">Al vender: 100 g = {pesos(Math.round(kilo.precio / 10))} · 250 g = {pesos(Math.round(kilo.precio / 4))}</small>
        )}
      </div>
      {!esLista && <div className="cr-fila-entra"><strong>{fila.ingreso?.principal}</strong><small>{fila.ingreso?.detalle}</small></div>}
    </div>
  );
}
