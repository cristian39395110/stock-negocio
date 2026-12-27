import React, { useEffect, useMemo, useRef, useState } from 'react';
import ListaPrecios from '../components/ListaPrecios';
import { AlertTriangle, Search, Tag, Truck } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useResource, Aviso, money } from '../components/ComercioUI';
import '../styles/precios.css';

// Solo dos formas de subir: sobre el precio de venta actual o sobre el precio del proveedor (costo).
const OPERACIONES = [
  ['aumentar_porcentaje', '% sobre precio actual', 'Cada presentación sube sobre su propio precio de venta.'],
  ['recargo_costo', '% sobre precio del proveedor', 'Costo del proveedor × (1 + %). El kilo o la unidad se calculan desde el costo de la bolsa o del pack.']
];
// Grupos con % propio (los arma el servidor por presentación). Vacío = ese tipo no cambia.
const TIPOS = [
  ['cerrado', 'Envase cerrado', 'Bolsa, bidón, tambor, pack o caja completa'],
  ['suelto', 'Suelto', 'Kilo, litro, 500 ml, 2 litros…'],
  ['unidad', 'Por unidad', 'Lo que se vende de a uno']
];
const ETIQUETA_TIPO = Object.fromEntries(TIPOS.map(([k, t]) => [k, t]));
const REDONDEOS = [['sin_redondeo', 'Sin redondeo'], ['10', 'A $10'], ['50', 'A $50'], ['100', 'A $100'], ['500', 'A $500'], ['1000', 'A $1.000']];
const numero = v => Number(String(v ?? '').trim().replace(',', '.'));
const normalizar = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const ActualizacionPreciosPage = () => {
  const proveedores = useResource('/proveedores');
  const [proveedorId, setProveedorId] = useState('');
  const [operacion, setOperacion] = useState('aumentar_porcentaje');
  const [porcentaje, setPorcentaje] = useState('');
  const [modoPct, setModoPct] = useState('unico');
  const [pcts, setPcts] = useState({ cerrado: '', suelto: '', unidad: '' });
  const [redondeoTipo, setRedondeoTipo] = useState('sin_redondeo');
  const [redondeoDireccion, setRedondeoDireccion] = useState('arriba');
  const [motivo, setMotivo] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [productos, setProductos] = useState([]);
  const [seleccion, setSeleccion] = useState(() => new Set());
  const [cargando, setCargando] = useState(false);
  const [confirmacion, setConfirmacion] = useState(null);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const pedido = useRef(0);

  const valido = texto => { const v = numero(texto); return String(texto).trim() !== '' && Number.isFinite(v) && v >= 0 && v <= 999; };
  const valor = numero(porcentaje);
  const cargados = TIPOS.map(([k]) => k).filter(k => String(pcts[k]).trim() !== '');
  const porcentajeValido = modoPct === 'tipos'
    ? cargados.length > 0 && cargados.every(k => valido(pcts[k]))
    : valido(porcentaje);
  const porcentajesTipo = Object.fromEntries(TIPOS.map(([k]) => [k, cargados.includes(k) && valido(pcts[k]) ? numero(pcts[k]) : null]));
  const parametrosBase = modoPct === 'tipos'
    ? { operacion, valor: 0, porcentajes: porcentajeValido ? porcentajesTipo : { cerrado: 0 }, redondeoTipo, redondeoDireccion }
    : { operacion, valor: porcentajeValido ? valor : 0, redondeoTipo, redondeoDireccion };
  const textoPorcentaje = modoPct === 'tipos'
    ? TIPOS.filter(([k]) => porcentajesTipo[k] !== null).map(([k, t]) => `${t.toLowerCase()} ${String(porcentajesTipo[k]).replace('.', ',')} %`).join(', ')
    : `${String(porcentaje).replace('.', ',')} %`;

  // Al cambiar proveedor, % o redondeo se recalcula la lista (el servidor hace la cuenta).
  useEffect(() => {
    if (!proveedorId) { setProductos([]); return; }
    const id = ++pedido.current;
    const espera = setTimeout(async () => {
      setCargando(true);
      try {
        const res = await apiFetch('/precios/actualizacion-masiva/simular', {
          method: 'POST',
          body: JSON.stringify({ alcance: 'proveedor', proveedorId: Number(proveedorId), ...parametrosBase })
        });
        if (id !== pedido.current) return;
        setProductos(res.vistaPrevia || []);
        setError('');
      } catch (err) {
        if (id === pedido.current) setError(err.message || 'No se pudieron cargar los productos del proveedor.');
      } finally {
        if (id === pedido.current) setCargando(false);
      }
    }, 350);
    return () => clearTimeout(espera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proveedorId, operacion, porcentaje, modoPct, JSON.stringify(pcts), redondeoTipo, redondeoDireccion]);

  function elegirProveedor(id) {
    setProveedorId(id);
    setSeleccion(new Set());
    setBusqueda('');
    setMensaje('');
  }

  const visibles = useMemo(() => {
    const q = normalizar(busqueda);
    return q ? productos.filter(p => normalizar(`${p.nombre} ${p.marca || ''} ${p.codigo || ''}`).includes(q)) : productos;
  }, [productos, busqueda]);

  const todosVisibles = visibles.length > 0 && visibles.every(p => seleccion.has(p.id));
  const lineaCompleta = productos.length > 0 && productos.every(p => seleccion.has(p.id));
  const elegidos = productos.filter(p => seleccion.has(p.id));
  const cambios = elegidos.filter(p => p.presentaciones.some(x => x.nuevoPrecio !== x.precioActual) || p.nuevoPrecio !== p.precioActual);
  const sinCosto = elegidos.filter(p => p.sinCosto);

  function alternar(id) {
    setSeleccion(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function alternarVisibles(marcar) {
    setSeleccion(s => { const n = new Set(s); visibles.forEach(p => marcar ? n.add(p.id) : n.delete(p.id)); return n; });
  }

  // Cuerpo exacto que se simula y luego se aplica (el token de vista previa lo exige).
  const cuerpoAplicar = () => ({
    ...(lineaCompleta
      ? { alcance: 'proveedor', proveedorId: Number(proveedorId) }
      : { alcance: 'seleccion', proveedorId: Number(proveedorId), productoIds: elegidos.map(p => p.id) }),
    ...parametrosBase,
    motivo: (motivo.trim() || `${OPERACIONES.find(o => o[0] === operacion)[1]}: ${textoPorcentaje}`).slice(0, 255)
  });

  async function prepararConfirmacion() {
    if (!porcentajeValido || !elegidos.length || cargando) return;
    setCargando(true); setError(''); setMensaje('');
    try {
      const cuerpo = cuerpoAplicar();
      const res = await apiFetch('/precios/actualizacion-masiva/simular', { method: 'POST', body: JSON.stringify(cuerpo) });
      setConfirmacion({ cuerpo, token: res.tokenVistaPrevia, vista: res.vistaPrevia || [] });
    } catch (err) {
      setError(err.message || 'No se pudo preparar la actualización.');
    } finally {
      setCargando(false);
    }
  }

  // ids: los que quedaron marcados en la lista. Si se sacó alguno se vuelve a calcular solo con esos:
  // el servidor aplica exactamente lo que se simuló (tokenVistaPrevia).
  async function aplicar(ids) {
    if (!confirmacion) return;
    setCargando(true); setError('');
    try {
      let { cuerpo, token } = confirmacion;
      if (ids.length !== confirmacion.vista.length) {
        cuerpo = { ...cuerpo, alcance: 'seleccion', productoIds: ids };
        const nueva = await apiFetch('/precios/actualizacion-masiva/simular', { method: 'POST', body: JSON.stringify(cuerpo) });
        const precios = v => JSON.stringify(v.map(p => [p.id, p.precioActual, p.nuevoPrecio, p.presentaciones.map(x => [x.id, x.precioActual, x.nuevoPrecio])]).sort((a, b) => a[0] - b[0]));
        if (precios(nueva.vistaPrevia) !== precios(confirmacion.vista.filter(p => ids.includes(p.id)))) throw new Error('Algún precio cambió mientras mirabas la lista. Volvé a calcular.');
        token = nueva.tokenVistaPrevia;
      }
      const res = await apiFetch('/precios/actualizacion-masiva/aplicar', {
        method: 'POST',
        body: JSON.stringify({ ...cuerpo, tokenVistaPrevia: token })
      });
      setMensaje(res.mensaje || 'Precios actualizados.');
      setConfirmacion(null);
      setSeleccion(new Set());
      setPorcentaje('');
      setPcts({ cerrado: '', suelto: '', unidad: '' });
      setMotivo('');
    } catch (err) {
      setError(err.message || 'No se pudieron aplicar los precios.');
      setConfirmacion(null);
    } finally {
      setCargando(false);
    }
  }

  const listaProveedores = proveedores.data?.proveedores || [];
  const nombreProveedor = listaProveedores.find(p => String(p.id) === String(proveedorId))?.nombre || '';
  // Solo los que cambian: "Antes" y "Ahora" de cada presentación.
  const filasConfirmar = (confirmacion?.vista || []).map(p => ({
    id: p.id, nombre: p.nombre,
    precios: (p.presentaciones.length ? p.presentaciones : [{ id: 'base', nombre: p.unidadBase || 'Precio', precioActual: p.precioActual, nuevoPrecio: p.nuevoPrecio }])
      .filter(x => x.nuevoPrecio !== x.precioActual).map(x => ({ id: x.id, nombre: x.nombre, antes: x.precioActual, ahora: x.nuevoPrecio }))
  })).filter(f => f.precios.length);

  return (
    <div className="precios">
      <h1>Actualizar precios</h1>
      <p className="muted">Elegí un proveedor, marcá los productos (o toda la línea) y subí un porcentaje. Nada cambia hasta que confirmes.</p>
      <Aviso error={error || proveedores.error} mensaje={mensaje} />

      <section className="panel precios-config">
        <label className="precios-proveedor">
          <span><Truck size={16} /> Proveedor</span>
          <select aria-label="Proveedor" value={proveedorId} onChange={e => elegirProveedor(e.target.value)}>
            <option value="">Elegí un proveedor…</option>
            {listaProveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>

        <div className="precios-operaciones" role="radiogroup" aria-label="Sobre qué precio">
          {OPERACIONES.map(([clave, titulo, ayuda]) => (
            <button
              key={clave}
              type="button"
              role="radio"
              aria-checked={operacion === clave}
              className={operacion === clave ? 'activa' : ''}
              onClick={() => setOperacion(clave)}
            >
              <strong>{titulo}</strong>
              <small>{ayuda}</small>
            </button>
          ))}
        </div>

        <div className="precios-modo-pct" role="radiogroup" aria-label="Cómo aplicar el porcentaje">
          <button type="button" role="radio" aria-checked={modoPct === 'unico'} className={modoPct === 'unico' ? 'activa' : ''} onClick={() => setModoPct('unico')}>Mismo % para todo</button>
          <button type="button" role="radio" aria-checked={modoPct === 'tipos'} className={modoPct === 'tipos' ? 'activa' : ''} onClick={() => setModoPct('tipos')}>% distinto por tipo</button>
        </div>

        {modoPct === 'tipos' && (
          <div className="precios-tipos">
            {TIPOS.map(([clave, titulo, ayuda]) => (
              <label key={clave} className={`precios-tipo precios-tipo-${clave}`}>
                <strong>{titulo}</strong>
                <small>{ayuda}</small>
                <span className="precios-pct">
                  <input aria-label={`Porcentaje ${titulo}`} inputMode="decimal" placeholder="Sin cambio" value={pcts[clave]}
                    onChange={e => setPcts(p => ({ ...p, [clave]: e.target.value }))} />
                  <b>%</b>
                </span>
              </label>
            ))}
          </div>
        )}

        <div className="precios-campos">
          {modoPct === 'unico' && <label>Porcentaje
            <span className="precios-pct">
              <input aria-label="Porcentaje" inputMode="decimal" placeholder="Ej.: 15" value={porcentaje} onChange={e => setPorcentaje(e.target.value)} />
              <b>%</b>
            </span>
          </label>}
          <label>Redondeo
            <select aria-label="Redondeo" value={redondeoTipo} onChange={e => setRedondeoTipo(e.target.value)}>
              {REDONDEOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          {redondeoTipo !== 'sin_redondeo' && (
            <label>Hacia
              <select aria-label="Dirección del redondeo" value={redondeoDireccion} onChange={e => setRedondeoDireccion(e.target.value)}>
                <option value="arriba">Arriba</option>
                <option value="cercano">El más cercano</option>
                <option value="abajo">Abajo</option>
              </select>
            </label>
          )}
          <label className="precios-motivo">Motivo (opcional)
            <input aria-label="Motivo" maxLength={200} placeholder="Ej.: Lista de noviembre" value={motivo} onChange={e => setMotivo(e.target.value)} />
          </label>
        </div>
        {(modoPct === 'unico' ? porcentaje.trim() !== '' : cargados.length > 0) && !porcentajeValido && <p className="precios-error" role="alert">Ingresá un porcentaje entre 0 y 999.</p>}
        {modoPct === 'tipos' && <p className="muted precios-ayuda">Dejá vacío el tipo que no quieras cambiar. Ej.: bolsa cerrada 30 % y suelto 50 %.</p>}
      </section>

      {proveedorId && (
        <section className="panel precios-lista-panel">
          <div className="precios-lista-cabecera">
            <h2>Productos de {nombreProveedor} <small>({productos.length})</small></h2>
            <label className="precios-buscar">
              <Search size={16} />
              <input aria-label="Buscar producto" placeholder="Buscar producto…" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </label>
            <label className="precios-todos">
              <input type="checkbox" aria-label="Seleccionar toda la línea" checked={todosVisibles} disabled={!visibles.length} onChange={e => alternarVisibles(e.target.checked)} />
              {busqueda ? 'Marcar los encontrados' : 'Toda la línea del proveedor'}
            </label>
          </div>

          {cargando && !productos.length && <p className="muted">Cargando productos…</p>}
          {!cargando && !productos.length && <p className="muted">Este proveedor no tiene productos asociados.</p>}

          <div className="precios-lista">
            {visibles.map(p => {
              const marcado = seleccion.has(p.id);
              return (
                <article key={p.id} className={`precios-item${marcado ? ' marcado' : ''}`}>
                  <label className="precios-item-titulo">
                    <input type="checkbox" aria-label={`Seleccionar ${p.nombre}`} checked={marcado} onChange={() => alternar(p.id)} />
                    <span>
                      <strong>{p.nombre}</strong>
                      <small>{[p.marca, p.categoria].filter(Boolean).join(' · ')}</small>
                    </span>
                    {p.sinCosto && operacion === 'recargo_costo' && (
                      <em className="precios-aviso" title="Sin costo del proveedor: no se modifica"><AlertTriangle size={13} /> sin costo</em>
                    )}
                  </label>
                  <table className="precios-pres">
                    <thead>
                      <tr><th>Presentación</th><th>Costo</th><th>Actual</th><th>{porcentajeValido ? 'Nuevo' : 'Nuevo (poné un %)'}</th></tr>
                    </thead>
                    <tbody>
                      {(p.presentaciones.length ? p.presentaciones : [{ id: 'base', nombre: p.unidadBase || 'Precio', costo: p.costo, precioActual: p.precioActual, nuevoPrecio: p.nuevoPrecio }]).map(x => {
                        const sube = x.nuevoPrecio > x.precioActual, baja = x.nuevoPrecio < x.precioActual;
                        return (
                          <tr key={x.id}>
                            <td data-label="Presentación">{x.nombre}{x.grupo && <em className={`precios-grupo precios-grupo-${x.grupo}`}>{ETIQUETA_TIPO[x.grupo]}</em>}</td>
                            <td data-label="Costo">{x.costo > 0 ? money(x.costo) : '—'}</td>
                            <td data-label="Actual">{money(x.precioActual)}</td>
                            <td data-label="Nuevo" className={sube ? 'sube' : baja ? 'baja' : ''}>
                              {porcentajeValido ? money(x.nuevoPrecio) : '—'}
                              {porcentajeValido && x.precioActual > 0 && (sube || baja) && <small> {sube ? '+' : ''}{Number(x.variacionPorcentual ?? ((x.nuevoPrecio / x.precioActual - 1) * 100)).toFixed(1).replace('.', ',')} %</small>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {proveedorId && (
        <div className="precios-pie">
          <span><Tag size={16} /> <b>{elegidos.length}</b> de {productos.length} seleccionados{lineaCompleta ? ' · toda la línea' : ''}</span>
          {sinCosto.length > 0 && operacion === 'recargo_costo' && <span className="precios-aviso"><AlertTriangle size={14} /> {sinCosto.length} sin costo: no se modifican</span>}
          <button
            type="button"
            className="btn btn-primary"
            disabled={cargando || !porcentajeValido || !elegidos.length || !cambios.length}
            onClick={prepararConfirmacion}
          >
            Aplicar {porcentajeValido ? (modoPct === 'tipos' ? '% por tipo' : `${String(porcentaje).replace('.', ',')} %`) : ''} a {elegidos.length} producto{elegidos.length === 1 ? '' : 's'}
          </button>
        </div>
      )}

      {confirmacion && (
        <div className="precios-modal" role="dialog" aria-modal="true" aria-label="Confirmar precios">
          <div className="precios-modal-caja">
            <p>{nombreProveedor} · {OPERACIONES.find(o => o[0] === operacion)[1]}: <b>{textoPorcentaje}</b> · Redondeo: {REDONDEOS.find(r => r[0] === redondeoTipo)[1]}</p>
            <ListaPrecios filas={filasConfirmar} busy={cargando} onVolver={() => setConfirmacion(null)} onAplicar={aplicar} />
          </div>
        </div>
      )}
    </div>
  );
};
