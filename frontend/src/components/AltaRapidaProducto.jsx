import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Box, ScanLine, CheckCircle2, Droplet, Package, Ruler, Scale, Sparkles, X, Zap } from 'lucide-react';
import { money } from './ComercioUI';
import { useAuth } from '../context/AuthContext';
import { configRubro } from '../services/rubros';
import {
  TIPOS_RAPIDOS, MEDIDAS_LIQUIDO, ENVASES, FRACCIONADOS, buscarDuplicados, calcularPresentaciones, cuerpoProducto, datosRemito,
  detectarTipo, margenesAprendidos, nombreEnvase, presentacionesBase, stockInicial, validarAlta
} from '../services/plantillasProducto';
import { useLectorCodigo } from '../services/lectorCodigo';
import FotoProducto from './FotoProducto';
import FotoFacil from './facil/FotoFacil';
import CamaraEscaner from './CamaraEscaner';
import { pesos } from '../services/mensajesFaciles';
import SugerenciasCatalogo from './SugerenciasCatalogo';
import { buscarDatosCodigo, codigoBuscable } from '../services/buscarCodigoBarras';
import '../styles/altaProducto.css';

// Rubros que venden fraccionado: el nombre sugerido ("Dog Chow 15 kg") propone el tipo.
const RUBROS_FRACCIONADOS = ['forrajeria', 'limpieza'];

const ICONOS = { liquido: Droplet, pack: Package, bolsa: Scale, unidad: Box, metro: Ruler };

// Cómo se llama el envase en los textos: "bolsa", "caja", "rollo"…
function palabraEnvase(tipo, envase) {
  if (tipo === 'pack') return 'pack';
  if (tipo === 'bolsa') return { caja: 'caja', bulto: 'bulto' }[envase] || 'bolsa';
  if (tipo === 'metro') return envase === 'bobina' ? 'bobina' : 'rollo';
  return 'envase';
}
// Redondeo del precio: "valor:direccion" ("100:arriba" = al múltiplo de $100 siguiente).
const REDONDEOS = [
  ['0', 'Sin redondeo'],
  ...[10, 50, 100, 500].flatMap(v => [[`${v}:arriba`, `↑ a $${v}`], [`${v}:abajo`, `↓ a $${v}`]])
];
const claveRedondeo = (valor, direccion) => (Number(valor) > 0 ? `${Number(valor)}:${direccion === 'abajo' ? 'abajo' : 'arriba'}` : '0');
const leerRedondeo = clave => {
  const [valor, direccion] = String(clave).split(':');
  return { valor: Number(valor) || 0, direccion: direccion === 'abajo' ? 'abajo' : 'arriba' };
};
// Código escrito a mano: se busca solo cuando deja de escribir y tiene un largo comercial
// (EAN-13, UPC, ITF-14). El EAN-8 espera más, porque puede ser el comienzo de uno más largo.
const esperaBusqueda = c => (/^\d{12,14}$/.test(c) ? 700 : /^\d{8}$/.test(c) ? 1500 : null);
const num = v => Number(String(v ?? '').replace(',', '.'));
const fmt = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });

/**
 * Alta rápida en una pantalla.
 * modo "catalogo": crea el producto con su stock inicial (onGuardar recibe el cuerpo para POST /productos).
 * facil: a la vista solo nombre o código, foto, costo, precio y cuántos hay; el resto, en "Más opciones" con lo detectado.
 * paraIngreso: el producto se crea sin stock, porque la cantidad se cuenta después en "Llegó mercadería".
 * modo "remito": arma el producto nuevo de un renglón; el stock ingresa al confirmar el remito.
 */
export default function AltaRapidaProducto({
  modo = 'catalogo',
  productos = [],
  proveedores = [],
  inicial = {},
  onGuardar,
  onCancelar,
  onAvanzado,
  disabled = false,
  facil = false,
  paraIngreso = false
}) {
  // El rubro del negocio ordena los tipos y sugiere categorías.
  const rubroId = useAuth()?.usuario?.forrajeria?.rubro || 'forrajeria';
  const rubro = configRubro(rubroId);
  const tipos = [...rubro.tipos, ...TIPOS_RAPIDOS.map(t => t.id).filter(id => !rubro.tipos.includes(id))]
    .map(id => ({ ...TIPOS_RAPIDOS.find(t => t.id === id), ...rubro.textosTipo?.[id] }))
    .filter(t => t.id);

  // Detección inicial (una sola vez) a partir del nombre y de lo que leyó la IA del remito.
  const [detectado] = useState(() => detectarTipo(inicial.nombre || '', inicial.datosExtraidos || {}));

  const [nombre, setNombre] = useState(inicial.nombre || '');
  const [codigo, setCodigo] = useState(inicial.codigo || '');
  const [marca, setMarca] = useState('');
  const [categoria, setCategoria] = useState('');
  const [proveedorId, setProveedorId] = useState(inicial.proveedorId ? String(inicial.proveedorId) : '');
  const [tipo, setTipo] = useState(detectado.tipo);
  const [tipoElegido, setTipoElegido] = useState(false);
  const [contenido, setContenido] = useState(detectado.tipo === 'unidad' ? '1' : String(detectado.contenido || ''));
  const [envaseLeido, setEnvaseLeido] = useState(detectado.envase);
  const [costoEnvase, setCostoEnvase] = useState(inicial.costoEnvase != null ? String(inicial.costoEnvase) : '');
  const [envases, setEnvases] = useState('');
  const [abierto, setAbierto] = useState('');
  const [stockMinimo, setStockMinimo] = useState('');
  const [presentaciones, setPresentaciones] = useState(() => presentacionesBase(detectado.tipo, detectado.contenido, detectado.envase));
  const aprendidos = useMemo(() => margenesAprendidos(productos, tipo), [productos, tipo]);
  const [margenes, setMargenes] = useState(null);
  const [redondeos, setRedondeos] = useState({ envase: 100, suelto: 10, direccion: 'arriba' });
  const [medidaExtra, setMedidaExtra] = useState('');
  const [confirmarDuplicado, setConfirmarDuplicado] = useState(false);
  const [revisado, setRevisado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorServidor, setErrorServidor] = useState('');

  const margenesActuales = margenes || { envase: aprendidos.envase, suelto: aprendidos.suelto };
  const contenidoEfectivo = tipo === 'unidad' ? 1 : contenido;

  // Cualquier cambio vuelve a pedir la revisión final.
  const cambiar = setter => valor => { setter(valor); setRevisado(false); setErrorServidor(''); };

  function aplicarTipo(nuevoTipo, nuevoContenido = contenido, envase = envaseLeido) {
    setTipo(nuevoTipo);
    setMargenes(null);
    const c = nuevoTipo === 'unidad' ? 1 : num(nuevoContenido) || '';
    if (nuevoTipo === 'unidad') setContenido('1');
    setPresentaciones(presentacionesBase(nuevoTipo, c || 1, envase));
    setRevisado(false);
  }

  // El nombre propone tipo y contenido mientras el usuario no haya elegido el tipo a mano.
  function cambiarNombre(valor) {
    setNombre(valor);
    setRevisado(false);
    if (tipoElegido) return;
    const d = detectarTipo(valor, inicial.datosExtraidos || {});
    if (d.tipo !== tipo || (d.tipo !== 'unidad' && String(d.contenido) !== String(contenido))) {
      setEnvaseLeido(d.envase);
      setContenido(d.tipo === 'unidad' ? '1' : String(d.contenido));
      setTipo(d.tipo);
      setMargenes(null);
      setPresentaciones(presentacionesBase(d.tipo, d.contenido, d.envase));
    }
  }

  function cambiarContenido(valor) {
    setContenido(valor);
    setRevisado(false);
    const c = num(valor);
    // Solo cambia el envase completo; las demás formas de venta se conservan.
    setPresentaciones(lista => lista.map(p => p.clave === 'envase'
      ? { ...p, factor: c > 0 ? c : p.factor, nombre: nombreEnvase(tipo, c > 0 ? c : p.factor, envaseLeido) }
      : p));
  }

  function cambiarEnvase(valor) {
    setEnvaseLeido(valor);
    setRevisado(false);
    setPresentaciones(lista => lista.map(p => p.clave === 'envase' ? { ...p, nombre: nombreEnvase(tipo, p.factor, valor) } : p));
  }

  function alternar(clave) {
    setPresentaciones(lista => lista.map(p => p.clave === clave && !p.fija ? { ...p, activa: !p.activa } : p));
    setRevisado(false);
  }

  function precioManual(clave, valor) {
    setPresentaciones(lista => lista.map(p => p.clave === clave ? { ...p, precioManual: valor } : p));
    setRevisado(false);
  }

  // Margen y redondeo propios de una presentación (no cambian a las demás).
  function ajustarPresentacion(clave, cambios) {
    setPresentaciones(lista => lista.map(p => p.clave === clave ? { ...p, ...cambios } : p));
    setRevisado(false);
  }

  function cambiarRedondeoGeneral(clave) {
    const { valor, direccion } = leerRedondeo(clave);
    // El envase completo de bolsas y packs se redondea como mínimo a $100; un producto por unidad, a lo elegido.
    setRedondeos({ envase: valor === 0 || tipo === 'unidad' ? valor : Math.max(100, valor), suelto: valor, direccion });
    setRevisado(false);
  }

  function agregarMedida() {
    const f = num(medidaExtra);
    if (!(f > 0) || f > 10000 || presentaciones.some(p => Math.abs(num(p.factor) - f) < 0.0005)) return;
    const unidad = tipo === 'liquido' ? (f === 1 ? 'litro' : 'litros') : tipo === 'metro' ? (f === 1 ? 'metro' : 'metros') : tipo === 'bolsa' ? 'kg' : 'unidades';
    setPresentaciones(lista => {
      const envase = lista.filter(p => p.clave === 'envase');
      const resto = lista.filter(p => p.clave !== 'envase');
      return [...resto, { clave: `x${f}`, nombre: `${fmt(f)} ${unidad}`, factor: f, tipoMargen: 'suelto', permiteDecimal: false, activa: true }, ...envase]
        .sort((a, b) => (a.clave === 'envase') - (b.clave === 'envase') || num(a.factor) - num(b.factor));
    });
    setMedidaExtra('');
    setRevisado(false);
  }

  const calculadas = calcularPresentaciones({
    presentaciones,
    costoEnvase,
    contenido: contenidoEfectivo,
    margenes: margenesActuales,
    redondeos
  });

  // Código de barras: lector USB sin hacer clic + datos sugeridos de bases públicas.
  const [sugerencia, setSugerencia] = useState(null);
  const [foto, setFoto] = useState(null);
  const [fotoSugerida, setFotoSugerida] = useState(null);
  const ultimaBusqueda = useRef('');
  const actuales = useRef({});
  actuales.current = { nombre, marca, categoria };

  async function buscarDatos(valor) {
    const c = String(valor || '').trim();
    if (c === ultimaBusqueda.current) return;
    ultimaBusqueda.current = c;
    // Si el código ya es de otro producto, lo avisa la validación de abajo.
    if (!codigoBuscable(c) || buscarDuplicados(productos, '', c).porCodigo.length || !navigator.onLine) {
      setSugerencia(null);
      return;
    }
    setSugerencia({ estado: 'buscando' });
    const datos = await buscarDatosCodigo(c, rubroId);
    if (ultimaBusqueda.current !== c) return;
    if (!datos) { setSugerencia({ estado: 'sin-datos' }); return; }
    aplicarDatos(datos, false);
  }

  // Completa con los datos encontrados (por código o elegidos del catálogo). Nunca precios, costos ni stock.
  // reemplazarNombre: al elegir del catálogo lo escrito era solo para buscar ("pure"), así que se reemplaza.
  function aplicarDatos(datos, reemplazarNombre) {
    const completados = [];
    if (reemplazarNombre || !actuales.current.nombre.trim()) {
      completados.push('nombre');
      if (RUBROS_FRACCIONADOS.includes(rubroId)) cambiarNombre(datos.nombre);
      else { setNombre(datos.nombre); setRevisado(false); }
    }
    if (datos.marca && !actuales.current.marca.trim()) { completados.push('marca'); cambiar(setMarca)(datos.marca); }
    if (datos.categoria && !String(actuales.current.categoria || '').trim()) { completados.push('categoría'); cambiar(setCategoria)(datos.categoria); }
    if (datos.imagen) setFotoSugerida({ url: datos.imagen, fuente: datos.fuente });
    setSugerencia({ estado: 'sugerido', datos, completados });
  }
  function elegirDelCatalogo(p) {
    clearTimeout(temporizador.current);
    if (p.codigo) { cambiar(setCodigo)(p.codigo); ultimaBusqueda.current = p.codigo; }
    aplicarDatos({ ...p, fuente: p.fuente === 'Supermercado' ? 'Supermercado' : 'Catálogo de productos' }, true);
  }

  useLectorCodigo(valor => {
    clearTimeout(temporizador.current);
    cambiar(setCodigo)(valor.trim());
    buscarDatos(valor);
  }, modo === 'catalogo');

  const temporizador = useRef(null);
  useEffect(() => () => clearTimeout(temporizador.current), []);
  // Viene de escanear un código que no estaba cargado: se buscan sus datos apenas se abre.
  useEffect(() => { if (modo === 'catalogo' && inicial.codigo) buscarDatos(inicial.codigo); }, []);
  const [camara, setCamara] = useState(false);

  function escribirCodigo(valor) {
    const c = valor.trim();
    cambiar(setCodigo)(c);
    ultimaBusqueda.current = '';
    setSugerencia(null);
    clearTimeout(temporizador.current);
    const espera = esperaBusqueda(c);
    if (espera) temporizador.current = setTimeout(() => buscarDatos(c), espera);
  }

  const duplicados = buscarDuplicados(productos, nombre, codigo);
  const form = {
    nombre, codigo, marca, categoria, proveedorId, tipo, contenido: contenidoEfectivo,
    costoEnvase, envases, abierto, stockMinimo, confirmarDuplicado
  };
  const errores = validarAlta(form, calculadas, { modo, duplicados });

  const unidad = TIPOS_RAPIDOS.find(t => t.id === tipo) || TIPOS_RAPIDOS.find(t => t.id === 'unidad');
  const envaseTexto = palabraEnvase(tipo, envaseLeido);
  const costoBase = num(costoEnvase) > 0 && num(contenidoEfectivo) > 0 ? num(costoEnvase) / num(contenidoEfectivo) : null;
  const nombreDelEnvase = calculadas.find(p => p.clave === 'envase')?.nombre || 'unidad';
  const stock = stockInicial(form);
  const cantidadRemito = num(inicial.cantidad);

  // En el modo fácil no hay casilla de revisión: se guarda con lo que está a la vista.
  const listo = facil || revisado;
  // Con envase (bolsa, pack…) el costo es del envase: el precio que se pide es el de ese mismo envase.
  const principal = calculadas.find(p => p.clave === 'envase') || calculadas.find(p => p.esBase);

  async function guardar(e) {
    e.preventDefault();
    if (errores.length || !listo || guardando || disabled) return;
    setGuardando(true);
    setErrorServidor('');
    try {
      if (modo === 'remito') await onGuardar(datosRemito(form, calculadas));
      else await onGuardar(cuerpoProducto(form, calculadas), { foto });
    } catch (err) {
      setErrorServidor(err.message || 'No se pudo guardar el producto.');
      setRevisado(false);
    } finally {
      setGuardando(false);
    }
  }

  const avisoDatos = sugerencia && (
    <p className="ap-detectado" role="status" aria-live="polite">
          <Sparkles size={14} />
          {sugerencia.estado === 'buscando' && 'Buscando datos del código…'}
          {sugerencia.estado === 'sin-datos' && 'No encontramos este código en el catálogo ni en internet. Completá el nombre a mano.'}
          {sugerencia.estado === 'sugerido' && (sugerencia.completados.length
            ? `Completamos ${sugerencia.completados.map(c => c === 'categoria' ? 'categoría' : c).join(', ').replace(/, ([^,]*)$/, ' y $1')} con datos de ${sugerencia.datos.fuente}. Revisalos antes de guardar.`
            : `${sugerencia.datos.fuente} sugiere "${sugerencia.datos.nombre}". No cambiamos lo que ya escribiste.`)}
          {sugerencia.estado === 'sugerido' && !sugerencia.completados.includes('nombre') && nombre !== sugerencia.datos.nombre && (
            <button type="button" className="ap-link" onClick={() => cambiarNombre(sugerencia.datos.nombre)}>usar nombre sugerido</button>
          )}
    </p>
  );
  const elegirTipo = <>
      <div className="ap-tipos" role="group" aria-label="Tipo de producto">
        {tipos.map(t => {
          const Icono = ICONOS[t.id];
          return (
            <button
              key={t.id}
              type="button"
              className={tipo === t.id ? 'activo' : ''}
              aria-pressed={tipo === t.id}
              onClick={() => { setTipoElegido(true); aplicarTipo(t.id); }}
            >
              <Icono size={20} />
              <b>{t.titulo}</b>
              <small>{t.detalle}</small>
            </button>
          );
        })}
      </div>
      {!tipoElegido && nombre && (
        <p className="ap-detectado"><Sparkles size={14} /> Tipo detectado por el nombre. Cambialo si no corresponde.</p>
      )}
  </>;
  const campoEnvase = <>
        {ENVASES[tipo] && (
          <label className="ap-campo">
            Viene en
            <select aria-label="Tipo de envase" value={envaseTexto} onChange={e => cambiarEnvase(e.target.value)}>
              {ENVASES[tipo].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
        )}
        {tipo !== 'unidad' && (
          <label className="ap-campo">
            {tipo === 'pack' ? 'Unidades por pack' : `Contenido de cada ${envaseTexto} (${unidad.corta})`}
            <input aria-label="Contenido por envase" inputMode="decimal" value={contenido} onChange={e => cambiarContenido(e.target.value)} />
          </label>
        )}
  </>;
  const campoAbierto = <>
            {tipo !== 'unidad' && (
              <label className="ap-campo">
                {tipo === 'pack' ? 'Unidades sueltas' : `Abierto (${unidad.corta})`}
                <input aria-label="Contenido abierto" inputMode="decimal" value={abierto} placeholder="0" onChange={e => cambiar(setAbierto)(e.target.value)} />
              </label>
            )}
            <label className="ap-campo">
              Avisar con menos de ({unidad.corta})
              <input aria-label="Stock mínimo" inputMode="decimal" value={stockMinimo} placeholder="0" onChange={e => cambiar(setStockMinimo)(e.target.value)} />
            </label>
  </>;
  const venta = (
      <section className="ap-venta">
        <div className="ap-venta-titulo">
          <h4>¿Cómo lo vendés?</h4>
          <div className="ap-margenes">
            {tipo !== 'unidad' && (
              <label>
                Margen {tipo === 'pack' ? 'pack' : 'envase'} %
                <input aria-label="Margen envase completo %" inputMode="decimal" value={margenesActuales.envase} onChange={e => { setMargenes({ ...margenesActuales, envase: e.target.value }); setRevisado(false); }} />
              </label>
            )}
            <label>
              Margen {tipo === 'unidad' ? '' : tipo === 'pack' ? 'unidad' : 'suelto'} %
              <input
                aria-label={tipo === 'unidad' ? 'Margen %' : 'Margen suelto %'}
                inputMode="decimal"
                value={tipo === 'unidad' ? margenesActuales.envase : margenesActuales.suelto}
                onChange={e => { setMargenes(tipo === 'unidad' ? { ...margenesActuales, envase: e.target.value } : { ...margenesActuales, suelto: e.target.value }); setRevisado(false); }}
              />
            </label>
            <label>
              Redondeo
              <select aria-label="Redondeo" value={claveRedondeo(redondeos.suelto, redondeos.direccion)} onChange={e => cambiarRedondeoGeneral(e.target.value)}>
                {REDONDEOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            <small className="ap-gris">
              {aprendidos.aprendido ? 'Márgenes tomados de tus productos parecidos.' : 'Márgenes por defecto: cambialos si querés.'}
              {' '}Cada presentación puede tener su propio margen y redondeo.
            </small>
          </div>
        </div>

        <div className="ap-presentaciones">
          {calculadas.map(p => (
            <div key={p.clave} className={`ap-pres${p.activa ? ' activa' : ''}`}>
              <label className="ap-pres-check">
                <input type="checkbox" aria-label={`Vender ${p.nombre}`} checked={!!p.activa} disabled={p.fija} onChange={() => alternar(p.clave)} />
                <b>{p.nombre}</b>
              </label>
              <div className="ap-pres-ajuste">
                <label>
                  Margen %
                  <input
                    aria-label={`Margen % ${p.nombre}`}
                    inputMode="decimal"
                    className={p.margenPropio !== undefined && p.margenPropio !== '' ? 'propio' : ''}
                    value={p.margenPropio !== undefined && p.margenPropio !== '' ? p.margenPropio : p.margen ?? ''}
                    onChange={e => ajustarPresentacion(p.clave, { margenPropio: e.target.value, precioManual: '' })}
                  />
                </label>
                <label>
                  Redondeo
                  <select
                    aria-label={`Redondeo ${p.nombre}`}
                    className={p.redondeoPropio ? 'propio' : ''}
                    value={claveRedondeo(p.redondeo, p.direccion)}
                    onChange={e => ajustarPresentacion(p.clave, { redondeoPropio: leerRedondeo(e.target.value), precioManual: '' })}
                  >
                    {REDONDEOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              </div>
              <input
                aria-label={`Precio ${p.nombre}`}
                inputMode="decimal"
                className={p.precioManual !== undefined && p.precioManual !== '' ? 'manual' : ''}
                value={p.precioManual !== undefined && p.precioManual !== '' ? p.precioManual : p.sugerido ?? ''}
                placeholder="Precio"
                onChange={e => precioManual(p.clave, e.target.value)}
              />
              <small>
                {p.precioManual !== undefined && p.precioManual !== ''
                  ? <>Precio a mano · <button type="button" className="ap-link" onClick={() => precioManual(p.clave, '')}>usar sugerido</button></>
                  : p.ajustePropio
                    ? <button type="button" className="ap-link" onClick={() => ajustarPresentacion(p.clave, { margenPropio: '', redondeoPropio: null })}>usar margen y redondeo generales</button>
                    : 'Sugerido con lo general'}
              </small>
              {p.fija && <small className="ap-gris">{tipo === 'unidad' ? 'Única forma de venta' : 'Necesario para el control de envases'}</small>}
            </div>
          ))}
        </div>

        {FRACCIONADOS.includes(tipo) && (
          <div className="ap-extra">
            <input aria-label="Otra medida" inputMode="decimal" placeholder={`Otra medida (${unidad.corta})`} value={medidaExtra} onChange={e => setMedidaExtra(e.target.value)} />
            <button type="button" className="btn btn-secondary" onClick={agregarMedida} disabled={!(num(medidaExtra) > 0)}>+ Agregar medida</button>
            {tipo === 'liquido' && <small className="ap-gris">Sugeridas: ½, {MEDIDAS_LIQUIDO.join(', ')} L. Todas descuentan del mismo stock.</small>}
          </div>
        )}
      </section>
  );
  const datosExtra = (
        <details className="ap-mas">
          <summary>Más datos (opcional): marca, categoría y proveedor</summary>
          <div className="ap-fila">
            <label className="ap-campo">Marca<input aria-label="Marca" maxLength={100} value={marca} onChange={e => cambiar(setMarca)(e.target.value)} /></label>
            <label className="ap-campo">Categoría<input aria-label="Categoría" list="ap-categorias" maxLength={100} value={categoria} onChange={e => cambiar(setCategoria)(e.target.value)} placeholder={rubro.categorias[0]} /></label>
            <datalist id="ap-categorias">
              {[...new Set([...rubro.categorias, ...productos.map(p => p.categoria).filter(Boolean)])].map(c => <option key={c} value={c} />)}
            </datalist>
            <label className="ap-campo">
              Proveedor
              <select aria-label="Proveedor" value={proveedorId} onChange={e => cambiar(setProveedorId)(e.target.value)}>
                <option value="">Sin proveedor</option>
                {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
          </div>
        </details>
  );
  const duplicado = duplicados.porNombre.length > 0 && !duplicados.porCodigo.length && (
        <label className="ap-duplicado">
          <AlertTriangle size={16} />
          <span>Ya existe "{duplicados.porNombre[0].nombre}". Si es el mismo producto, no lo crees de nuevo.</span>
          <input type="checkbox" aria-label="Es otro producto, crearlo igual" checked={confirmarDuplicado} onChange={e => cambiar(setConfirmarDuplicado)(e.target.checked)} />
          Es otro producto
        </label>
  );
  const camaraCodigo = camara && <CamaraEscaner onCodigo={c => { setCamara(false); cambiar(setCodigo)(c); buscarDatos(c); }} onCerrar={() => setCamara(false)} />;

  if (facil) {
    return (
      <form className="ap mf-alta" onSubmit={guardar} aria-label="Alta rápida de producto">
        <h2>Producto nuevo</h2>
        <button type="button" className="mf-btn" onClick={() => setCamara(c => !c)}><ScanLine size={26} aria-hidden="true" /> {camara ? 'Cerrar la cámara' : 'Escanear el código'}</button>
        {camaraCodigo}
        {codigo && <p>Código: <strong>{codigo}</strong></p>}
        <div className="mf-campo">
          <label htmlFor="mf-alta-nombre">Nombre del producto</label>
          <input id="mf-alta-nombre" maxLength={200} value={nombre} onChange={e => cambiarNombre(e.target.value)} autoComplete="off" />
          <SugerenciasCatalogo texto={nombre} activo={!codigo.trim()} onElegir={elegirDelCatalogo} />
        </div>
        {avisoDatos}
        <FotoFacil sugerida={fotoSugerida} valor={foto} onCambiar={setFoto} disabled={guardando} />
        <label className="mf-campo">{tipo === 'unidad' ? 'Costo (lo que pagás vos)' : `Costo de cada ${envaseTexto} (lo que pagás vos)`}
          <input aria-label="Costo" inputMode="decimal" value={costoEnvase} onChange={e => cambiar(setCostoEnvase)(e.target.value)} />
        </label>
        <label className="mf-campo">{tipo === 'unidad' ? 'Precio de venta' : `Precio de venta de cada ${envaseTexto}`}
          <input aria-label="Precio de venta" inputMode="decimal" value={principal.precioManual !== undefined && principal.precioManual !== '' ? principal.precioManual : String(principal.sugerido ?? '').replace(/\.00$/, '')} onChange={e => precioManual(principal.clave, e.target.value)} />
        </label>
        {!principal.precioManual && principal.sugerido && <p>Te sugiero {pesos(principal.sugerido)}, con tu ganancia habitual. Si querés, cambialo.</p>}
        {calculadas.length > 1 && num(costoEnvase) > 0 && <p>También se vende: {calculadas.filter(p => p.activa && p !== principal).map(p => `${p.nombre} a ${p.precioFinal ? pesos(p.precioFinal) : '—'}`).join(' · ')}. Lo cambiás en “Más opciones”.</p>}
        {!paraIngreso && (
          <label className="mf-campo">{tipo === 'unidad' ? 'Cuántos tenés' : `Cuántos tenés (cada uno es 1 ${envaseTexto})`}
            <input aria-label="Cuántos tenés" inputMode="numeric" value={envases} placeholder="0" onChange={e => cambiar(setEnvases)(e.target.value)} />
          </label>
        )}
        <details className="ap-mas">
          <summary>Más opciones</summary>
          {elegirTipo}
          <div className="ap-fila">{campoEnvase}{!paraIngreso && campoAbierto}</div>
          {venta}
          <label className="ap-campo">Código de barras<input inputMode="numeric" maxLength={100} value={codigo} onChange={e => escribirCodigo(e.target.value)} /></label>
          {datosExtra}
        </details>
        {duplicado}
        {errores.length > 0 && nombre && costoEnvase && <ul className="ap-errores" role="alert">{errores.map(e => <li key={e}>{e}</li>)}</ul>}
        {errorServidor && <p className="error" role="alert">{errorServidor}</p>}
        <div className="mf-botones">
          <button type="submit" className="mf-btn mf-btn-principal" disabled={disabled || guardando || errores.length > 0}><CheckCircle2 size={26} aria-hidden="true" /> {guardando ? 'Guardando…' : paraIngreso ? 'Guardar y seguir contando' : 'Guardar producto'}</button>
          <button type="button" className="mf-btn" onClick={onCancelar}><X size={26} aria-hidden="true" /> Cancelar</button>
        </div>
      </form>
    );
  }

  return (
    <form className="ap" onSubmit={guardar} aria-label="Alta rápida de producto">
      <header className="ap-cabecera">
        <h3><Zap size={18} /> {modo === 'remito' ? 'Producto nuevo · Carga rápida' : 'Alta rápida de producto'}</h3>
        <button type="button" className="ap-cerrar" onClick={onCancelar} aria-label="Cerrar"><X size={18} /> Cerrar</button>
      </header>

      <div className="ap-fila">
        <label className="ap-campo ap-ancho">
          Nombre del producto
          <input aria-label="Nombre del producto" maxLength={200} value={nombre} onChange={e => cambiarNombre(e.target.value)} placeholder={rubro.ejemploNombre} autoComplete="off" />
          {modo === 'catalogo' && <SugerenciasCatalogo texto={nombre} activo={!codigo.trim()} onElegir={elegirDelCatalogo} />}
        </label>
        {modo === 'catalogo' && (
          <label className="ap-campo">
            Código de barras (opcional) · escaneá o escribilo
            <input
              aria-label="Código de barras"
              inputMode="numeric"
              maxLength={100}
              value={codigo}
              onChange={e => escribirCodigo(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(temporizador.current); buscarDatos(e.currentTarget.value); } }}
              onBlur={e => { clearTimeout(temporizador.current); buscarDatos(e.target.value); }}
            />
          </label>
        )}
      </div>
      {avisoDatos}
      {modo === 'catalogo' && (
        <FotoProducto compacto sugerida={fotoSugerida} valor={foto} onCambiar={setFoto} codigo={codigo} rubro={rubroId} />
      )}

      {elegirTipo}

      <div className="ap-fila">
        {campoEnvase}
        <label className="ap-campo">
          {tipo === 'unidad' ? 'Costo por unidad ($)' : `Costo de cada ${envaseTexto} ($)`}
          <input aria-label="Costo del envase" inputMode="decimal" value={costoEnvase} onChange={e => cambiar(setCostoEnvase)(e.target.value)} />
        </label>
        {modo === 'catalogo' && !paraIngreso && (
          <>
            <label className="ap-campo">
              {tipo === 'unidad' ? 'Unidades que tenés' : `${envaseTexto[0].toUpperCase()}${envaseTexto.slice(1)}s ${['bolsa', 'caja', 'bobina'].includes(envaseTexto) ? 'cerradas' : 'cerrados'} que tenés`}
              <input aria-label="Envases que tenés" inputMode="numeric" value={envases} placeholder="0" onChange={e => cambiar(setEnvases)(e.target.value)} />
            </label>
            {campoAbierto}
          </>
        )}
      </div>

      {venta}

      {modo === 'catalogo' && datosExtra}

      <div className="ap-resumen" aria-live="polite">
        <strong><CheckCircle2 size={16} /> Resumen</strong>
        {modo === 'catalogo' ? (
          <span>
            Stock inicial: <b>{fmt(stock)} {unidad.unidad === 'unidad' ? (stock === 1 ? 'unidad' : 'unidades') : unidad.corta}</b>
            {tipo !== 'unidad' && num(envases) > 0 && ` (${fmt(num(envases))} × ${nombreDelEnvase}${num(abierto) > 0 ? ` + ${fmt(num(abierto))} ${tipo === 'pack' ? 'sueltas' : unidad.corta + ' abiertos'}` : ''})`}
          </span>
        ) : (
          <span>
            Stock a ingresar: <b>{tipo === 'unidad'
              ? `${fmt(cantidadRemito || 0)} unidades`
              : `${fmt(cantidadRemito || 0)} × ${fmt(num(contenido) || 0)} ${unidad.corta} = ${fmt((cantidadRemito || 0) * (num(contenido) || 0))} ${unidad.corta}`}</b>
          </span>
        )}
        {costoBase !== null && tipo !== 'unidad' && <span>Costo por {unidad.unidad === 'unidad' ? 'unidad' : unidad.corta}: <b>{money(costoBase)}</b></span>}
        <span>
          Vende:{' '}
          {calculadas.filter(p => p.activa).map(p => `${p.nombre} ${p.precioFinal ? money(p.precioFinal) : '—'}`).join(' · ') || '—'}
        </span>
      </div>

      {duplicado}

      {errores.length > 0 && (nombre || costoEnvase) && (
        <ul className="ap-errores" role="alert">
          {errores.map(e => <li key={e}>{e}</li>)}
        </ul>
      )}
      {errorServidor && <p className="error" role="alert">{errorServidor}</p>}

      <label className="ap-revisado">
        <input
          type="checkbox"
          aria-label={modo === 'remito' ? 'Apruebo los precios indicados' : 'Revisé los datos antes de guardar'}
          checked={revisado}
          disabled={errores.length > 0}
          onChange={e => setRevisado(e.target.checked)}
        />
        {modo === 'remito' ? 'Apruebo los precios indicados' : 'Revisé los datos antes de guardar'}
      </label>

      <footer className="ap-acciones">
        {onAvanzado && <button type="button" className="btn btn-secondary" onClick={() => onAvanzado({ nombre: nombre.trim() })}>Más opciones (formulario completo)</button>}
        <button type="button" className="btn btn-secondary" onClick={onCancelar}>Cancelar</button>
        <button type="submit" className="ap-guardar" disabled={disabled || guardando || errores.length > 0 || !listo}>
          {guardando ? 'Guardando…' : modo === 'remito' ? 'Aceptar producto nuevo' : 'Guardar producto'}
        </button>
      </footer>

      {modo === 'remito' && <small className="ap-gris">El producto se crea al confirmar todo el remito. El stock se ingresa una sola vez.</small>}
    </form>
  );
}
