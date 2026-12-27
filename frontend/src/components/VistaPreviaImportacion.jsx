import React, { useMemo, useState } from 'react';
import '../styles/listaPrecios.css';

// Vista previa de "Importar lista Excel" (16/11/2026): resumen de cuántos suben, bajan, quedan igual
// o son nuevos, filtros, % de aumento por producto y una casilla para no aplicar un renglón.
// Respaldo de la versión anterior: VistaPreviaImportacion.backup-2026-11-16-1023.jsx

const numero = v => (v === null || v === undefined || v === '' ? null : Number(v));

// % de cambio: del costo si el producto ya tenía costo; si no, del precio de venta.
function variacion(f) {
  const costoAnt = numero(f.costoAnterior), costoNuevo = numero(f.costoNuevo);
  if (costoAnt > 0 && costoNuevo !== null) return ((costoNuevo - costoAnt) / costoAnt) * 100;
  const pvAnt = numero(f.precioVentaAnterior), pvNuevo = numero(f.precioVentaNuevo);
  if (pvAnt > 0 && pvNuevo !== null) return ((pvNuevo - pvAnt) / pvAnt) * 100;
  return null;
}

function grupoDe(f) {
  if (f.accion === 'crear') return 'nuevos';
  if (f.accion === 'actualizar') {
    const v = variacion(f);
    if (v !== null && v > 0.05) return 'suben';
    if (v !== null && v < -0.05) return 'bajan';
    return 'igual';
  }
  return 'otros'; // no existe, ignorado, error
}

const sePuedeAplicar = f => (f.accion === 'crear' || f.accion === 'actualizar') && !f.mensajeError;

const formatearMoneda = val => {
  if (val === null || val === undefined) return '-';
  return `$ ${Number(val).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};
const formatearPct = v => `${v > 0 ? '+' : ''}${v.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

const PESTANAS = [
  ['suben', 'Suben'],
  ['bajan', 'Bajan'],
  ['nuevos', 'Nuevos'],
  ['igual', 'Sin cambio'],
  ['otros', 'No se cargan'],
  ['todos', 'Todos']
];

export const VistaPreviaImportacion = ({
  simulacion,
  onConfirmar,
  onVolver,
  cargando
}) => {
  const { resumen = {}, filas = [] } = simulacion || {};
  const [sugerenciasConfirmadas, setSugerenciasConfirmadas] = useState({});
  // Renglones que el dueño destildó: no se aplican.
  const [omitidas, setOmitidas] = useState({});
  const [orden, setOrden] = useState('aumento');

  const datos = useMemo(() => filas.map(f => ({ ...f, grupo: grupoDe(f), pct: variacion(f) })), [filas]);
  const cuenta = id => (id === 'todos' ? datos.length : datos.filter(f => f.grupo === id).length);
  const [pestana, setPestana] = useState(() => (['suben', 'nuevos', 'bajan'].find(id => datos.some(f => f.grupo === id)) || 'todos'));

  const suben = datos.filter(f => f.grupo === 'suben');
  const bajan = datos.filter(f => f.grupo === 'bajan');
  const promedio = lista => (lista.length ? lista.reduce((s, f) => s + f.pct, 0) / lista.length : 0);
  const maximo = suben.length ? Math.max(...suben.map(f => f.pct)) : 0;

  const visibles = datos
    .filter(f => pestana === 'todos' || f.grupo === pestana)
    .sort((a, b) => (orden === 'aumento' ? (b.pct ?? -Infinity) - (a.pct ?? -Infinity) : a.numeroFila - b.numeroFila));
  const aplicablesVisibles = visibles.filter(sePuedeAplicar);
  const todosTildados = aplicablesVisibles.every(f => !omitidas[f.numeroFila]);

  const toggleSugerencia = numeroFila => setSugerenciasConfirmadas(prev => ({ ...prev, [numeroFila]: !prev[numeroFila] }));
  const toggleOmitida = numeroFila => setOmitidas(prev => ({ ...prev, [numeroFila]: !prev[numeroFila] }));
  const tildarVisibles = tildar => setOmitidas(prev => {
    const nuevo = { ...prev };
    aplicablesVisibles.forEach(f => { nuevo[f.numeroFila] = !tildar; });
    return nuevo;
  });

  const muchos = datos.filter(f => sePuedeAplicar(f) && f.pct > 30).length;
  const aplicar = datos.filter(f => sePuedeAplicar(f) && !omitidas[f.numeroFila]);
  const seActualizan = aplicar.filter(f => f.accion === 'actualizar' && (f.grupo === 'suben' || f.grupo === 'bajan')).length;
  const seCrean = aplicar.filter(f => f.accion === 'crear').length;
  const destildados = datos.filter(f => sePuedeAplicar(f) && omitidas[f.numeroFila]).length;

  const handleConfirmarFinal = () => {
    const filasFinales = filas.map(f => ({
      ...f,
      sugerenciaConfirmada: Boolean(sugerenciasConfirmadas[f.numeroFila]),
      omitida: Boolean(omitidas[f.numeroFila])
    }));
    onConfirmar(filasFinales);
  };

  const tarjeta = (titulo, valor, detalle, color) => (
    <div className="card" style={{ borderLeft: `4px solid ${color}` }}>
      <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>{titulo}</div>
      <div style={{ fontSize: '1.9rem', fontWeight: 800, color }}>{valor}</div>
      <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{detalle}</div>
    </div>
  );

  return (
    <div className="vista-previa-container">
      {/* Resumen */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        {tarjeta('Suben de precio', suben.length, suben.length ? `promedio ${formatearPct(promedio(suben))} · el que más ${formatearPct(maximo)}` : 'ninguno', '#9a3412')}
        {tarjeta('Bajan de precio', bajan.length, bajan.length ? `promedio ${formatearPct(promedio(bajan))}` : 'ninguno', '#1d4ed8')}
        {tarjeta('Sin cambio', cuenta('igual'), 'no se toca nada', '#334155')}
        {tarjeta('Productos nuevos', cuenta('nuevos'), 'se crean al confirmar', '#047857')}
        {cuenta('otros') > 0 && tarjeta('No se cargan', cuenta('otros'), 'no existen, se ignoran o tienen error', '#6d28d9')}
        {resumen.codigosDuplicadosEnArchivo?.length > 0 && tarjeta('Repetidos en el archivo', resumen.codigosDuplicadosEnArchivo.length, 'mismo código en dos filas', '#b91c1c')}
      </div>

      {muchos > 0 && <p className="lp-alerta" role="status">⚠ {muchos === 1 ? 'Hay 1 producto que sube' : `Hay ${muchos} productos que suben`} más del 30 %. Fijate si están bien antes de aplicar.</p>}

      {/* Filtros */}
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
        <div role="tablist" aria-label="Filtrar productos" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {PESTANAS.filter(([id]) => id === 'todos' || cuenta(id) > 0).map(([id, texto]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              className={`btn ${pestana === id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setPestana(id)}
            >
              {texto} ({cuenta(id)})
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.5rem' }}>
          Ordenar
          <select value={orden} onChange={e => setOrden(e.target.value)}>
            <option value="aumento">Mayor aumento primero</option>
            <option value="archivo">Como viene en el archivo</option>
          </select>
        </label>
      </div>

      {/* Tabla */}
      <div className="card" style={{ marginBottom: '1.25rem' }}>
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>
                  {aplicablesVisibles.length > 0 ? (
                    <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <input type="checkbox" checked={todosTildados} onChange={() => tildarVisibles(!todosTildados)} aria-label="Tildar o destildar todos los de esta pestaña" />
                      Aplicar
                    </label>
                  ) : 'Aplicar'}
                </th>
                <th>Producto</th>
                <th>Qué pasa</th>
                <th>Costo</th>
                <th>Cambio</th>
                <th>Precio de venta</th>
                <th>¿Es el mismo producto?</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map(f => {
                const puede = sePuedeAplicar(f);
                const omitida = Boolean(omitidas[f.numeroFila]);
                return (
                  <tr key={f.numeroFila} style={{ backgroundColor: f.esDuplicado ? '#fff1f2' : undefined, opacity: puede && omitida ? 0.55 : 1 }}>
                    <td>
                      {puede ? (
                        <input
                          type="checkbox"
                          checked={!omitida}
                          onChange={() => toggleOmitida(f.numeroFila)}
                          aria-label={`Aplicar ${f.nombre}`}
                          style={{ width: 20, height: 20 }}
                        />
                      ) : '—'}
                    </td>
                    <td style={{ fontWeight: 600, whiteSpace: 'normal', minWidth: 220 }}>
                      {f.nombre}
                      <small style={{ display: 'block', fontWeight: 400, color: 'var(--text-muted)' }}>Fila {f.numeroFila}{f.codigo ? ` · ${f.codigo}` : ''}</small>
                      {f.configuracionComercial && <small style={{ display: 'block', fontWeight: 400 }}>{f.configuracionComercial.nombreEnvase}: {f.configuracionComercial.contenidoEnvase} {f.configuracionComercial.unidadBase} · Precio envase: {formatearMoneda(f.configuracionComercial.precioEnvase)} · Stock inicial: {f.configuracionComercial.stockInicial ?? 'Sin cambios'}</small>}
                      {f.mensajeError && <small className="error" style={{ display: 'block' }}>{f.mensajeError}</small>}
                    </td>
                    <td>
                      {f.accion === 'crear' && <span className="badge badge-activa">+ NUEVO</span>}
                      {f.accion === 'actualizar' && <span className="badge badge-prueba">ACTUALIZAR</span>}
                      {f.accion === 'sin_coincidencia' && <span className="badge badge-tolerancia">NO EXISTE</span>}
                      {f.accion === 'ignorado' && <span className="badge badge-cancelada">YA LO TENÉS</span>}
                      {f.accion === 'error' && <span className="badge badge-suspendida">ERROR</span>}
                      {f.esDuplicado && <span className="badge badge-suspendida" style={{ marginLeft: '0.35rem' }}>REPETIDO</span>}
                    </td>
                    <td>
                      {f.costoAnterior !== null && f.costoAnterior !== undefined
                        ? <span>Antes {formatearMoneda(f.costoAnterior)}<br />Ahora <strong>{formatearMoneda(f.costoNuevo)}</strong></span>
                        : <span>{formatearMoneda(f.costoNuevo)}</span>}
                    </td>
                    <td>
                      {f.grupo === 'suben' && <span style={{ fontWeight: 700, color: '#9a3412', background: '#fff1e6', padding: '3px 9px', borderRadius: 999, ...(f.pct > 30 ? { color: '#fff', background: '#b91c1c' } : {}) }}>{f.pct > 30 ? '⚠' : '▲'} {formatearPct(f.pct)}</span>}
                      {f.grupo === 'bajan' && <span style={{ fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', padding: '3px 9px', borderRadius: 999 }}>▼ {formatearPct(f.pct)}</span>}
                      {f.grupo === 'igual' && <span style={{ color: 'var(--text-muted)' }}>igual</span>}
                      {(f.grupo === 'nuevos' || f.grupo === 'otros') && '—'}
                    </td>
                    <td>
                      {f.precioVentaAnterior !== null && f.precioVentaAnterior !== undefined
                        ? <span>Antes {formatearMoneda(f.precioVentaAnterior)}<br />Ahora <strong>{formatearMoneda(f.precioVentaNuevo)}</strong></span>
                        : <strong>{formatearMoneda(f.precioVentaNuevo)}</strong>}
                    </td>
                    <td>
                      {f.sugerenciaCoincidencia ? (
                        <div style={{ fontSize: '0.8rem', background: '#f8fafc', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid #cbd5e1', whiteSpace: 'normal', minWidth: 180 }}>
                          <div>Se parece a <strong>{f.sugerenciaCoincidencia.nombre}</strong> ({f.sugerenciaCoincidencia.score}%)</div>
                          <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.35rem', marginTop: '0.35rem', cursor: 'pointer', color: '#1e40af' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(sugerenciasConfirmadas[f.numeroFila])}
                              onChange={() => toggleSugerencia(f.numeroFila)}
                            />
                            Sí, es el mismo
                          </label>
                        </div>
                      ) : '-'}
                    </td>
                  </tr>
                );
              })}
              {!visibles.length && (
                <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No hay productos en esta pestaña.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmación */}
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '1rem' }}>
          Se cambia{seActualizan === 1 ? '' : 'n'} <strong>{seActualizan} precio{seActualizan === 1 ? '' : 's'}</strong> · se crea{seCrean === 1 ? '' : 'n'} <strong>{seCrean} producto{seCrean === 1 ? '' : 's'}</strong>
          {destildados > 0 && <> · <strong>{destildados}</strong> sin tildar (no se tocan)</>}
        </span>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={onVolver} disabled={cargando}>
            ← Volver a columnas
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleConfirmarFinal}
            disabled={cargando}
            style={{ padding: '0.75rem 1.75rem', fontSize: '1rem' }}
          >
            {cargando ? 'Guardando…' : `Aplicar a ${seActualizan + seCrean} producto${seActualizan + seCrean === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
};
