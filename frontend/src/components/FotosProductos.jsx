import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Barcode, Camera, Check, ImagePlus, Upload } from 'lucide-react';
import { achicarImagen, aplicarFoto } from '../services/imagenProducto';
import { buscarDatosCodigo, codigoBuscable } from '../services/buscarCodigoBarras';
import { nombreProducto } from '../services/productoDescripcion';

// "Ponerle foto a tus productos": los productos sin foto, para cargarlas rápido.
// Compu: grilla (arrastrar, elegir o pegar). Celular: de a uno con la cámara.
// Cada foto se guarda apenas se elige; no toca precios ni stock.

/** Código de barras del producto (el del producto o el de alguna presentación). */
export function codigoDe(p) {
  if (codigoBuscable(p?.codigo)) return String(p.codigo).trim();
  for (const pr of p?.presentaciones || []) {
    if (codigoBuscable(pr.codigo)) return String(pr.codigo).trim();
    const c = (pr.codigos || []).map(x => String(x.codigo || '').trim()).find(codigoBuscable);
    if (c) return c;
  }
  return '';
}

function useEsCelular() {
  const consulta = '(max-width: 700px)';
  const [es, setEs] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia?.(consulta);
    if (!m) return undefined;
    const cambio = () => setEs(m.matches);
    m.addEventListener?.('change', cambio);
    return () => m.removeEventListener?.('change', cambio);
  }, []);
  return es;
}

export default function FotosProductos({ productos = [], rubro, onVolver, onFotoGuardada }) {
  // La lista queda fija mientras se trabaja: los que reciben foto se marcan, no desaparecen.
  const [lista] = useState(() => productos.filter(p => !p.imagen));
  const [hechas, setHechas] = useState({}); // id → url de vista previa
  const [salteados, setSalteados] = useState({});
  const [trabajando, setTrabajando] = useState(null); // id del producto que se está guardando
  const [masivo, setMasivo] = useState(null); // { hechas, total } de "Buscar fotos por código"
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [arrastrando, setArrastrando] = useState(null);
  const destino = useRef(null);
  const inputCamara = useRef(null);
  const inputArchivo = useRef(null);
  const esCelular = useEsCelular();
  const vistas = useRef([]);

  useEffect(() => () => vistas.current.forEach(u => URL.revokeObjectURL(u)), []);

  const conCodigo = useMemo(() => lista.filter(p => !hechas[p.id] && codigoDe(p)), [lista, hechas]);
  const cantidadHechas = Object.keys(hechas).length;
  const pendientes = lista.filter(p => !hechas[p.id] && !salteados[p.id]);
  const actual = pendientes[0] || null;

  async function guardar(p, fuente) {
    setTrabajando(p.id);
    setError('');
    try {
      const blob = await achicarImagen(fuente);
      await aplicarFoto(p.id, { blob });
      const url = URL.createObjectURL(blob);
      vistas.current.push(url);
      setHechas(h => ({ ...h, [p.id]: url }));
      setMensaje(`Foto guardada: ${nombreProducto(p)}.`);
      onFotoGuardada?.();
      return true;
    } catch (e) {
      setError(`${nombreProducto(p)}: ${e.message || 'no se pudo guardar la foto.'}`);
      return false;
    } finally {
      setTrabajando(null);
    }
  }

  async function porCodigo(p, { silencioso = false } = {}) {
    const codigo = codigoDe(p);
    if (!codigo) return false;
    if (!silencioso) { setTrabajando(p.id); setError(''); }
    try {
      const datos = await buscarDatosCodigo(codigo, rubro, { secuencial: true });
      if (!datos?.imagen) {
        if (!silencioso) setError(`No encontramos una foto pública para ${nombreProducto(p)} (código ${codigo}).`);
        return false;
      }
      return await guardar(p, datos.imagen);
    } catch {
      if (!silencioso) setError(`No se pudo buscar la foto de ${nombreProducto(p)}.`);
      return false;
    } finally {
      if (!silencioso) setTrabajando(null);
    }
  }

  async function buscarTodosPorCodigo() {
    const objetivo = conCodigo;
    if (!objetivo.length) return;
    setMasivo({ hechas: 0, encontradas: 0, total: objetivo.length });
    let encontradas = 0;
    for (const [i, p] of objetivo.entries()) {
      if (await porCodigo(p, { silencioso: true })) encontradas++;
      setMasivo({ hechas: i + 1, encontradas, total: objetivo.length });
    }
    setMasivo(null);
    setError('');
    setMensaje(`Se encontraron ${encontradas} foto${encontradas === 1 ? '' : 's'} de ${objetivo.length} productos con código de barras.`);
  }

  function elegirPara(p, conCamara) {
    destino.current = p;
    (conCamara ? inputCamara : inputArchivo).current?.click();
  }

  async function alElegir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (archivo && destino.current) await guardar(destino.current, archivo);
  }

  async function alSoltar(e, p) {
    e.preventDefault();
    setArrastrando(null);
    const archivo = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'));
    if (archivo) await guardar(p, archivo);
    else setError('Soltá un archivo de imagen (JPG, PNG o WEBP).');
  }

  async function alPegar(e, p) {
    const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    await guardar(p, item.getAsFile());
  }

  const avance = lista.length ? Math.round((cantidadHechas / lista.length) * 100) : 100;
  const entradas = (
    <>
      <input ref={inputCamara} type="file" accept="image/*" capture="environment" hidden onChange={alElegir} />
      <input ref={inputArchivo} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={alElegir} />
    </>
  );

  return (
    <section className="pf">
      <div className="pf-cabecera">
        <div>
          <button type="button" className="ps-link" onClick={onVolver}>← Volver a Productos y stock</button>
          <h1>Ponerle foto a tus productos</h1>
          <p className="ps-gris">
            {lista.length
              ? esCelular
                ? 'Sacale una foto a cada producto. Se guarda sola y pasa al siguiente.'
                : 'Arrastrá una foto sobre cada producto, hacé clic para elegirla, o hacé clic y pegala con Ctrl + V.'
              : 'Todos tus productos tienen foto.'}
          </p>
        </div>
        {!esCelular && conCodigo.length > 0 && (
          <button type="button" className="ps-btn ps-btn-primario" onClick={buscarTodosPorCodigo} disabled={!!masivo || !!trabajando}>
            <Barcode size={18} aria-hidden="true" />
            {masivo ? `Buscando… ${masivo.hechas} de ${masivo.total}` : `Buscar fotos por código de barras (${conCodigo.length})`}
          </button>
        )}
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {mensaje && !error && <p role="status" className="success">{mensaje}</p>}

      {lista.length > 0 && (
        <div className="pf-avance">
          <strong>{cantidadHechas} de {lista.length} con foto</strong>
          <div className="pf-barra" role="progressbar" aria-valuemin={0} aria-valuemax={lista.length} aria-valuenow={cantidadHechas} aria-label="Productos con foto nueva">
            <div style={{ width: `${avance}%` }} />
          </div>
          {!esCelular && <span className="ps-gris">Se guarda cada una al instante</span>}
        </div>
      )}

      {entradas}

      {esCelular ? (
        actual ? (
          <div className="pf-uno">
            <div className="pf-uno-caja">
              <span className="pf-sobre">Sacale foto a</span>
              <strong className="pf-uno-nombre">{nombreProducto(actual)}</strong>
              <span className="ps-gris">{[actual.categoria, actual.marca].filter(Boolean).join(' · ')}</span>
              <button type="button" className="pf-zona pf-zona-grande" onClick={() => elegirPara(actual, true)} disabled={trabajando === actual.id}>
                <Camera size={56} aria-hidden="true" />
                <strong>{trabajando === actual.id ? 'Guardando…' : 'Sacar foto'}</strong>
                <span>Poné el producto de frente, con buena luz</span>
              </button>
              <div className="pf-uno-botones">
                <button type="button" className="ps-btn" onClick={() => elegirPara(actual, false)} disabled={!!trabajando}><ImagePlus size={17} aria-hidden="true" /> De la galería</button>
                {codigoDe(actual) && <button type="button" className="ps-btn" onClick={() => porCodigo(actual)} disabled={!!trabajando}><Barcode size={17} aria-hidden="true" /> Buscar por código</button>}
              </div>
            </div>
            <button type="button" className="ps-btn pf-saltear" onClick={() => setSalteados(s => ({ ...s, [actual.id]: true }))} disabled={!!trabajando}>Saltear este →</button>
            {pendientes.length > 1 && (
              <p className="pf-siguen"><span>Siguen:</span>{pendientes.slice(1, 3).map(p => <span key={p.id} className="pf-chip">{nombreProducto(p)}</span>)}</p>
            )}
          </div>
        ) : (
          <div className="pf-fin">
            <Check size={40} aria-hidden="true" />
            <strong>{cantidadHechas ? `¡Listo! Pusiste ${cantidadHechas} foto${cantidadHechas === 1 ? '' : 's'}.` : 'No quedan productos para hoy.'}</strong>
            {Object.keys(salteados).length > 0 && <button type="button" className="ps-btn" onClick={() => setSalteados({})}>Ver los salteados ({Object.keys(salteados).length})</button>}
            <button type="button" className="ps-btn ps-btn-primario" onClick={onVolver}>Volver a Productos y stock</button>
          </div>
        )
      ) : (
        <div className="pf-grilla">
          {lista.map(p => {
            const vista = hechas[p.id];
            const codigo = codigoDe(p);
            return (
              <div key={p.id} className="pf-tarjeta">
                {vista ? (
                  <div className="pf-foto">
                    <img src={vista} alt={`Foto de ${nombreProducto(p)}`} />
                    <span className="pf-guardada"><Check size={13} aria-hidden="true" /> Guardada</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`pf-zona${arrastrando === p.id ? ' activa' : ''}`}
                    onClick={() => elegirPara(p, false)}
                    onDragOver={e => { e.preventDefault(); setArrastrando(p.id); }}
                    onDragLeave={() => setArrastrando(a => (a === p.id ? null : a))}
                    onDrop={e => alSoltar(e, p)}
                    onPaste={e => alPegar(e, p)}
                    disabled={trabajando === p.id}
                    aria-label={`Elegir foto para ${nombreProducto(p)}`}
                  >
                    <Upload size={30} aria-hidden="true" />
                    <span>{trabajando === p.id ? 'Guardando…' : 'Arrastrá o elegí una foto'}</span>
                  </button>
                )}
                <div className="pf-datos">
                  <strong>{nombreProducto(p)}</strong>
                  <span className="ps-gris">{[p.categoria, codigo ? 'tiene código' : 'sin código'].filter(Boolean).join(' · ')}</span>
                </div>
                {!vista && codigo && (
                  <button type="button" className="ps-btn ps-btn-chico" onClick={() => porCodigo(p)} disabled={!!trabajando || !!masivo}>
                    <Barcode size={15} aria-hidden="true" /> Buscar por código
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
