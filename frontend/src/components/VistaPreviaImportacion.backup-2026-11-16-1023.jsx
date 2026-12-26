import React, { useState } from 'react';

export const VistaPreviaImportacion = ({
  simulacion,
  onConfirmar,
  onVolver,
  cargando
}) => {
  const { resumen = {}, filas = [] } = simulacion || {};
  const [sugerenciasConfirmadas, setSugerenciasConfirmadas] = useState({});

  const toggleSugerencia = (numeroFila) => {
    setSugerenciasConfirmadas((prev) => ({
      ...prev,
      [numeroFila]: !prev[numeroFila]
    }));
  };

  const handleConfirmarFinal = () => {
    // Preparar filas con el flag de sugerencia confirmada
    const filasFinales = filas.map((f) => ({
      ...f,
      sugerenciaConfirmada: Boolean(sugerenciasConfirmadas[f.numeroFila])
    }));
    onConfirmar(filasFinales);
  };

  const formatearMoneda = (val) => {
    if (val === null || val === undefined) return '-';
    return `$ ${Number(val).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <div className="vista-previa-container">
      {/* Tarjetas de Métricas Resumen */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
        <div className="card" style={{ borderLeft: '4px solid var(--primary)' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>FILAS LEÍDAS</div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800 }}>{resumen.totalFilas || 0}</div>
        </div>

        <div className="card" style={{ borderLeft: '4px solid #10b981' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>PRODUCTOS NUEVOS</div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#059669' }}>{resumen.productosNuevos || 0}</div>
        </div>

        <div className="card" style={{ borderLeft: '4px solid #3b82f6' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>COINCIDENCIAS</div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#2563eb' }}>{resumen.productosEncontrados || 0}</div>
        </div>

        <div className="card" style={{ borderLeft: '4px solid #f59e0b' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>CAMBIOS DE PRECIO</div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#d97706' }}>
            {resumen.cambiosPrecioVenta || 0}
          </div>
        </div>

        <div className="card" style={{ borderLeft: '4px solid #8b5cf6' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600 }}>SIN COINCIDENCIA</div>
          <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#7c3aed' }}>{resumen.productosSinCoincidencia || 0}</div>
        </div>

        {resumen.codigosDuplicadosEnArchivo?.length > 0 && (
          <div className="card" style={{ borderLeft: '4px solid #ef4444', backgroundColor: '#fef2f2' }}>
            <div style={{ color: '#991b1b', fontSize: '0.8rem', fontWeight: 600 }}>DUPLICADOS EN ARCHIVO</div>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#b91c1c' }}>
              {resumen.codigosDuplicadosEnArchivo.length}
            </div>
          </div>
        )}
      </div>

      {/* Tabla detallada de filas */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1.1rem' }}>Detalle Fila por Fila (Diferencias Detectadas)</h3>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Fila</th>
                <th>Código</th>
                <th>Nombre del Producto</th>
                <th>Estado / Acción</th>
                <th>Costo Anterior → Nuevo</th>
                <th>Precio Venta Anterior → Nuevo</th>
                <th>Coincidencia Sugerida</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f, idx) => {
                const esAumento = f.precioVentaNuevo > f.precioVentaAnterior;
                const esDisminucion = f.precioVentaAnterior && f.precioVentaNuevo < f.precioVentaAnterior;

                return (
                  <tr key={idx} style={{ backgroundColor: f.esDuplicado ? '#fff1f2' : undefined }}>
                    <td style={{ fontWeight: 600 }}>#{f.numeroFila}</td>
                    <td style={{ fontFamily: 'monospace' }}>{f.codigo || '-'}</td>
                    <td style={{ fontWeight: 600 }}>{f.nombre}{f.configuracionComercial&&<small style={{display:'block',fontWeight:400}}>{f.configuracionComercial.nombreEnvase}: {f.configuracionComercial.contenidoEnvase} {f.configuracionComercial.unidadBase} · Precio envase: {formatearMoneda(f.configuracionComercial.precioEnvase)} · Stock inicial: {f.configuracionComercial.stockInicial??'Sin cambios'}</small>}{f.mensajeError&&<small className="error" style={{display:'block'}}>{f.mensajeError}</small>}</td>
                    <td>
                      {f.accion === 'crear' && (
                        <span className="badge badge-activa">+ NUEVO</span>
                      )}
                      {f.accion === 'actualizar' && (
                        <span className="badge badge-prueba">ACTUALIZAR</span>
                      )}
                      {f.accion === 'sin_coincidencia' && (
                        <span className="badge badge-tolerancia">NO EXISTE</span>
                      )}
                      {f.accion === 'ignorado' && (
                        <span className="badge badge-cancelada">IGNORADO</span>
                      )}
                      {f.accion === 'error' && (
                        <span className="badge badge-suspendida">ERROR</span>
                      )}
                      {f.esDuplicado && (
                        <span className="badge badge-suspendida" style={{ marginLeft: '0.35rem' }}>
                          DUPLICADO
                        </span>
                      )}
                    </td>
                    <td>
                      {f.costoAnterior !== null ? (
                        <span>
                          {formatearMoneda(f.costoAnterior)} → <strong>{formatearMoneda(f.costoNuevo)}</strong>
                        </span>
                      ) : (
                        <span>{formatearMoneda(f.costoNuevo)}</span>
                      )}
                    </td>
                    <td>
                      {f.precioVentaAnterior !== null ? (
                        <span style={{ color: esAumento ? '#15803d' : esDisminucion ? '#b91c1c' : 'inherit' }}>
                          {formatearMoneda(f.precioVentaAnterior)} → <strong>{formatearMoneda(f.precioVentaNuevo)}</strong>
                          {esAumento && ' ▲'}
                          {esDisminucion && ' ▼'}
                        </span>
                      ) : (
                        <strong>{formatearMoneda(f.precioVentaNuevo)}</strong>
                      )}
                    </td>
                    <td>
                      {f.sugerenciaCoincidencia ? (
                        <div style={{ fontSize: '0.8rem', background: '#f8fafc', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid #cbd5e1' }}>
                          <div>Sugerido: <strong>{f.sugerenciaCoincidencia.nombre}</strong> ({f.sugerenciaCoincidencia.score}% similitud)</div>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.35rem', cursor: 'pointer', color: '#1e40af' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(sugerenciasConfirmadas[f.numeroFila])}
                              onChange={() => toggleSugerencia(f.numeroFila)}
                            />
                            Confirmar unión manual
                          </label>
                        </div>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Botonera de Confirmación */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', alignItems: 'center' }}>
        <button type="button" className="btn btn-secondary" onClick={onVolver} disabled={cargando}>
          ← Modificar Mapeo
        </button>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleConfirmarFinal}
          disabled={cargando}
          style={{ padding: '0.75rem 1.75rem', fontSize: '1rem' }}
        >
          {cargando ? 'Procesando e Importando...' : '✓ Confirmar y Aplicar Importación'}
        </button>
      </div>
    </div>
  );
};
