import React, { useState, useEffect } from 'react';
import { apiFetch } from '../services/api';
import { MapeoColumnas } from '../components/MapeoColumnas';
import { VistaPreviaImportacion } from '../components/VistaPreviaImportacion';
import { OpcionesImportacion } from '../components/OpcionesImportacion';
import { ColumnasDudosas, columnasDudosas } from '../components/ColumnasDudosas';
import './ImportacionesPage.css';

export const ImportacionesPage = () => {
  const [tokenVistaPrevia, setTokenVistaPrevia] = useState(null);
  const [tab, setTab] = useState('importar'); // 'importar' | 'historial'
  const [paso, setPaso] = useState(1); // 1: Archivo, 2: Mapeo, 3: Vista Previa
  const [archivoInfo, setArchivoInfo] = useState(null);
  const [columnas, setColumnas] = useState([]);
  const [muestra, setMuestra] = useState([]);
  const [hojaSeleccionada, setHojaSeleccionada] = useState('');
  const [mapeo, setMapeo] = useState({});
  const [dudas, setDudas] = useState([]); // columnas que no quedan claras: se preguntan
  const [configuracion, setConfiguracion] = useState({
    tipoAccion: 'importar_nuevos_y_actualizar',
    tipoPrecioArchivo: 'costo',
    modoCalculo: 'recargo',
    porcentajeRegla: 40,
    redondeoTipo: 'sin_redondeo',
    redondeoDireccion: 'cercano',
    incluyeImpuestos: false
  });
  const [simulacion, setSimulacion] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [exitoMsg, setExitoMsg] = useState(null);
  const [historial, setHistorial] = useState([]);

  // Cargar historial
  const cargarHistorial = async () => {
    try {
      const res = await apiFetch('/importaciones/historial');
      if (res.ok) setHistorial(res.importaciones);
    } catch (err) {
      console.error('Error al cargar historial:', err);
    }
  };

  useEffect(() => {
    if (tab === 'historial') {
      cargarHistorial();
    }
  }, [tab]);

  // Paso 1: Subida de Archivo
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setCargando(true);

    const formData = new FormData();
    formData.append('archivo', file);

    try {
      const res = await apiFetch('/importaciones/subir', {
        method: 'POST',
        body: formData
      });

      if (res.ok) {
        setArchivoInfo(res.archivo);
        setColumnas(res.columnas);
        setMuestra(res.muestra);
        if (res.archivo.hojas?.length > 0) {
          setHojaSeleccionada(res.archivo.hojas[0]);
        }

        // Auto-detección inteligente preliminar de columnas
        const mapeoAuto = {};
        res.columnas.forEach((col) => {
          const cLower = col.toLowerCase();
          if (cLower.includes('art') || cLower.includes('desc') || cLower.includes('nom')) mapeoAuto[col] = 'nombre';
          else if (cLower.includes('cod') || cLower.includes('barr')) mapeoAuto[col] = 'codigo';
          else if (cLower.includes('may') || cLower.includes('cost')) mapeoAuto[col] = 'costo';
          else if (cLower.includes('prec') || cLower.includes('vent') || cLower.includes('publ')) mapeoAuto[col] = 'precioVenta';
          else if (cLower.includes('marc') || cLower.includes('fabr')) mapeoAuto[col] = 'marca';
          else if (cLower.includes('cat') || cLower.includes('rubr')) mapeoAuto[col] = 'categoria';
          else if (cLower.includes('stock') || cLower.includes('disp') || cLower.includes('cant')) mapeoAuto[col] = 'stock';
          else if (cLower.includes('unid') || cLower.includes('med')) mapeoAuto[col] = 'unidad';
          else mapeoAuto[col] = 'ignorar';
        });
        setDudas(columnasDudosas(res.columnas, res.muestra, mapeoAuto));
        setMapeo(mapeoAuto);

        setPaso(2);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Error al procesar archivo');
    } finally {
      setCargando(false);
    }
  };

  // Cambio de hoja en Excel
  const handleCambiarHoja = async (hoja) => {
    setCargando(true);
    setHojaSeleccionada(hoja);
    try {
      const res = await apiFetch('/importaciones/cambiar-hoja', {
        method: 'POST',
        body: JSON.stringify({
          rutaTemporal: archivoInfo.rutaTemporal,
          hoja,
          filaInicioEncabezados: configuracion.filaInicioEncabezados || 1,
          filaInicioDatos: configuracion.filaInicioDatos || 2
        })
      });
      if (res.ok) {
        setColumnas(res.columnas);
        setMuestra(res.muestra);
      }
    } catch (err) {
      setErrorMsg('Error al cambiar de hoja: ' + err.message);
    } finally {
      setCargando(false);
    }
  };

  // Paso 2 -> Paso 3: Simular y obtener Vista Previa
  const handleGenerarVistaPrevia = async () => {
    // Validar que al menos haya una columna asignada a nombre
    const tieneNombre = Object.values(mapeo).includes('nombre');
    if (!tieneNombre) {
      setErrorMsg('Debe asignar obligatoriamente al menos una columna al "Nombre del Producto".');
      return;
    }

    setErrorMsg(null);
    setCargando(true);

    try {
      const res = await apiFetch('/importaciones/vista-previa', {
        method: 'POST',
        body: JSON.stringify({
          rutaTemporal: archivoInfo.rutaTemporal,
          formato: archivoInfo.esPDF ? 'pdf' : archivoInfo.extension.replace('.', ''),
          hoja: hojaSeleccionada,
          mapeo,
          ...configuracion
        })
      });

      if (res.ok) {
        setSimulacion(res.simulacion);
        setTokenVistaPrevia(res.tokenVistaPrevia);
        setPaso(3);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Error al generar vista previa');
    } finally {
      setCargando(false);
    }
  };

  // Paso 3: Confirmación Definitiva
  const handleConfirmarImportacion = async (filasConConfirmaciones) => {
    setCargando(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch('/importaciones/confirmar', {
        method: 'POST',
        body: JSON.stringify({
          nombreArchivo: archivoInfo.nombreOriginal,
          proveedorId: configuracion.proveedorId || null,
          formato: archivoInfo.esPDF ? 'pdf' : 'excel',
          tipoAccion: configuracion.tipoAccion,
          tipoPrecioArchivo: configuracion.tipoPrecioArchivo,
          modoCalculo: configuracion.modoCalculo,
          porcentajeRegla: configuracion.porcentajeRegla,
          redondeoTipo: configuracion.redondeoTipo,
          redondeoDireccion: configuracion.redondeoDireccion,
          filas: filasConConfirmaciones,
          tokenVistaPrevia
        })
      });

      if (res.ok) {
        setExitoMsg(res.mensaje);
        setPaso(1);
        setArchivoInfo(null);
        setSimulacion(null);
        setTab('historial');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Error al ejecutar la importación.');
    } finally {
      setCargando(false);
    }
  };

  // Reversión de importación
  const handleRevertir = async (importacionId) => {
    if (!window.confirm('¿Confirma que desea revertir los precios de esta importación? Los productos restaurarán sus valores anteriores sin alterar ventas históricas ni stock.')) {
      return;
    }

    setCargando(true);
    try {
      const res = await apiFetch(`/importaciones/${importacionId}/revertir`, {
        method: 'POST'
      });
      if (res.ok) {
        setExitoMsg(res.mensaje);
        cargarHistorial();
      }
    } catch (err) {
      setErrorMsg(err.message || 'Error al revertir importación.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="importaciones-container">
      <div className="importaciones-header">
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Importar lista de Excel</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Subí la lista del proveedor: ves qué precios subieron y creás los productos nuevos. Antes de guardar te muestra todo.
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '0.35rem' }}>
            ¿Tenés una foto o un PDF de una factura? Usá <strong>Ingreso de mercadería</strong>.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            type="button"
            className={`btn ${tab === 'importar' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('importar')}
          >
            Nueva Importación
          </button>
          <button
            type="button"
            className={`btn ${tab === 'historial' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('historial')}
          >
            Historial y Reversiones
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="card" style={{ backgroundColor: '#fef2f2', borderColor: '#ef4444', color: '#b91c1c', marginBottom: '1.5rem' }}>
          <strong>Error: </strong> {errorMsg}
        </div>
      )}

      {exitoMsg && (
        <div className="card" style={{ backgroundColor: '#f0fdf4', borderColor: '#22c55e', color: '#15803d', marginBottom: '1.5rem' }}>
          <strong>Éxito: </strong> {exitoMsg}
        </div>
      )}

      {tab === 'importar' && (
        <>
          {/* Indicador de pasos */}
          <div className="step-indicator">
            <div className={`step-item ${paso >= 1 ? 'active' : ''}`}>
              <div className="step-number">1</div>
              <span>Subir Archivo</span>
            </div>
            <span>→</span>
            <div className={`step-item ${paso >= 2 ? 'active' : ''}`}>
              <div className="step-number">2</div>
              <span>Mapeo y Reglas</span>
            </div>
            <span>→</span>
            <div className={`step-item ${paso === 3 ? 'active' : ''}`}>
              <div className="step-number">3</div>
              <span>Vista Previa y Confirmación</span>
            </div>
          </div>

          {/* PASO 1: SUBIR ARCHIVO */}
          {paso === 1 && (
            <div className="card">
              <label className="dropzone">
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv, .pdf"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                  disabled={cargando}
                />
                <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>📁</div>
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>
                  {cargando ? 'Analizando archivo...' : 'Arrastre o seleccione el archivo de precios'}
                </h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  Soporta listas en <strong>Excel (.xlsx, .xls)</strong>, <strong>CSV</strong> y <strong>PDF con tablas</strong>.
                </p>
                <button type="button" className="btn btn-primary" style={{ marginTop: '1.5rem' }} disabled={cargando}>
                  {cargando ? 'Cargando...' : 'Seleccionar Archivo desde la Computadora'}
                </button>
              </label>
            </div>
          )}

          {/* PASO 2: MAPEO DE COLUMNAS */}
          {paso === 2 && archivoInfo && (
            <div>
              {archivoInfo.requiereOcr && (
                <div className="ocr-warning-box">
                  <strong>⚠️ {archivoInfo.advertenciaPDF}</strong>
                </div>
              )}

              <ColumnasDudosas dudas={dudas} muestra={muestra} onContestar={(duda, columna, campo) => {
                const nuevo = { ...mapeo };
                if (duda.tipo === 'precio') nuevo[columna] = campo;
                else duda.columnas.forEach(c => { nuevo[c] = c === columna ? duda.campo : 'ignorar'; });
                setMapeo(nuevo);
                setDudas(ds => ds.filter(d => d !== duda));
                // Si el archivo solo trae el precio al que vende, se actualiza ese precio directo (sin recargo).
                if (duda.tipo === 'precio' && campo !== 'ignorar') setConfiguracion(c => ({ ...c, tipoPrecioArchivo: Object.values(nuevo).includes('costo') ? 'costo' : 'precio_venta' }));
              }} />
              <OpcionesImportacion configuracion={configuracion} onChange={setConfiguracion} mapeo={mapeo} onMapeo={setMapeo} onReleer={() => handleCambiarHoja(hojaSeleccionada)} />
              <MapeoColumnas
                columnas={columnas}
                muestra={muestra}
                mapeo={mapeo}
                onChangeMapeo={setMapeo}
                configuracion={configuracion}
                onChangeConfiguracion={setConfiguracion}
                hojas={archivoInfo.hojas || []}
                hojaSeleccionada={hojaSeleccionada}
                onCambiarHoja={handleCambiarHoja}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setPaso(1)}>
                  ← Cancelar y Cambiar Archivo
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleGenerarVistaPrevia}
                  disabled={cargando || dudas.length > 0}
                >
                  {dudas.length > 0 ? 'Contestá primero la pregunta de arriba' : cargando ? 'Calculando Vista Previa...' : 'Generar Vista Previa Obligatoria →'}
                </button>
              </div>
            </div>
          )}

          {/* PASO 3: VISTA PREVIA OBLIGATORIA */}
          {paso === 3 && simulacion && (
            <VistaPreviaImportacion
              simulacion={simulacion}
              onConfirmar={handleConfirmarImportacion}
              onVolver={() => setPaso(2)}
              cargando={cargando}
            />
          )}
        </>
      )}

      {/* TAB HISTORIAL Y REVERSIONES */}
      {tab === 'historial' && (
        <div className="card">
          <h3 style={{ marginBottom: '1rem', fontSize: '1.2rem' }}>Historial de Importaciones Realizadas</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
            Consulte cada lote procesado y revierta cambios de precios si no existen modificaciones conflictivas posteriores.
          </p>

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Fecha</th>
                  <th>Archivo</th>
                  <th>Usuario</th>
                  <th>Acción</th>
                  <th>Creados</th>
                  <th>Actualizados</th>
                  <th>Estado</th>
                  <th>Operación</th>
                </tr>
              </thead>
              <tbody>
                {historial.length === 0 ? (
                  <tr>
                    <td colSpan="9" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                      No se registraron importaciones previas en su negocio.
                    </td>
                  </tr>
                ) : (
                  historial.map((h) => (
                    <tr key={h.id}>
                      <td style={{ fontWeight: 600 }}>#{h.id}</td>
                      <td>{new Date(h.createdAt).toLocaleString('es-AR',{hourCycle:'h23'})}</td>
                      <td style={{ fontWeight: 600 }}>{h.nombreArchivo}</td>
                      <td>{h.usuario?.nombre || 'Usuario'}</td>
                      <td>
                        <span className="badge badge-prueba">{h.tipoAccion}</span>
                      </td>
                      <td style={{ color: '#15803d', fontWeight: 600 }}>+{h.productosCreados}</td>
                      <td style={{ color: '#2563eb', fontWeight: 600 }}>{h.productosActualizados}</td>
                      <td>
                        {h.estado === 'procesada' ? (
                          <span className="badge badge-activa">PROCESADA</span>
                        ) : (
                          <span className="badge badge-suspendida">REVERTIDA</span>
                        )}
                      </td>
                      <td>
                        {h.estado === 'procesada' && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleRevertir(h.id)}
                            disabled={cargando}
                          >
                            ↩ Revertir Precios
                          </button>
                        )}
                        {h.estado === 'revertida' && (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Revertida</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
