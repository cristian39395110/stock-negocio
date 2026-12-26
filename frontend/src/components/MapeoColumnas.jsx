import React from 'react';

const CAMPOS_SISTEMA = [
  {id:'presentacion',label:'Nombre de presentación (caja, bolsa, bidón…) '},
  {id:'tipoComercial',label:'Tipo comercial (unidad, pack, bolsa, liquido)'},
  {id:'contenidoEnvase',label:'Unidades por caja / kilos por bolsa / litros por bidón'},
  {id:'cantidadComprada',label:'Cantidad de envases comprados (productos nuevos)'},
  {id:'costoEnvase',label:'Costo de la caja / bolsa / bidón'},
  {id:'codigoEnvase',label:'Código de barras del envase completo'},
  {id:'precioEnvase',label:'Precio de venta del envase completo'},
  {id:'precioUnidad',label:'Precio por unidad individual'},
  {id:'precioKilo',label:'Precio por kilo'},
  {id:'precioLitro',label:'Precio por litro'},
  { id: 'ignorar', label: '-- Ignorar Columna --' },
  { id: 'nombre', label: 'Nombre del Producto (Obligatorio)' },
  { id: 'codigo', label: 'Código de Barras / Código Interno' },
  { id: 'costo', label: 'Precio de Costo' },
  { id: 'precioVenta', label: 'Precio de Venta' },
  { id: 'marca', label: 'Marca' },
  { id: 'categoria', label: 'Categoría' },
  { id: 'stock', label: 'Stock Actual' },
  { id: 'unidad', label: 'Unidad de Medida' }
];

export const MapeoColumnas = ({
  columnas = [],
  muestra = [],
  mapeo = {},
  onChangeMapeo,
  configuracion,
  onChangeConfiguracion,
  hojas = [],
  hojaSeleccionada,
  onCambiarHoja
}) => {
  const handleSelectCampo = (columnaArchivo, campoSistema) => {
    onChangeMapeo({
      ...mapeo,
      [columnaArchivo]: campoSistema
    });
  };

  return (
    <div className="mapeo-container">
      {hojas.length > 1 && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <h3 style={{ marginBottom: '0.75rem', fontSize: '1.1rem' }}>Seleccionar Hoja de Excel</h3>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            {hojas.map((hoja, idx) => (
              <button
                key={idx}
                type="button"
                className={`btn ${hojaSeleccionada === hoja ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => onCambiarHoja(hoja)}
              >
                Hoja: {hoja}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Reglas y Parámetros Comerciales */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <h3 style={{ marginBottom: '1rem', fontSize: '1.1rem' }}>Reglas de Importación y Cálculo de Precios</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
              Modo de Importación:
            </label>
            <select
              value={configuracion.tipoAccion}
              onChange={(e) => onChangeConfiguracion({ ...configuracion, tipoAccion: e.target.value })}
              style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
            >
              <option value="importar_nuevos_y_actualizar">Opción C: Importar nuevos y actualizar existentes</option>
              <option value="cargar_nuevos">Opción A: Cargar productos nuevos (Solamente no existentes)</option>
              <option value="actualizar_existentes">Opción B: Actualizar existentes (Solamente los que coincidan)</option>
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
              El archivo contiene:
            </label>
            <select
              value={configuracion.tipoPrecioArchivo}
              onChange={(e) => onChangeConfiguracion({ ...configuracion, tipoPrecioArchivo: e.target.value })}
              style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
            >
              <option value="costo">Precios de Costo (Permite aplicar recargo o margen)</option>
              <option value="precio_venta">Precios de Venta Final (Actualización directa)</option>
            </select>
          </div>

          {configuracion.tipoPrecioArchivo === 'costo' && (
            <>
              <div>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                  Fórmula de Cálculo:
                </label>
                <select
                  value={configuracion.modoCalculo}
                  onChange={(e) => onChangeConfiguracion({ ...configuracion, modoCalculo: e.target.value })}
                  style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <option value="recargo">Recargo sobre costo: Costo × (1 + % / 100)</option>
                  <option value="margen">Margen bruto deseado: Costo / (1 - % / 100)</option>
                  <option value="directo">Sin recargo (Precio de venta = Costo)</option>
                </select>
              </div>

              {configuracion.modoCalculo !== 'directo' && (
                <div>
                  <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                    Porcentaje ({configuracion.modoCalculo === 'margen' ? 'Margen Bruto %' : 'Recargo %'}):
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    step="0.5"
                    value={configuracion.porcentajeRegla}
                    onChange={(e) => onChangeConfiguracion({ ...configuracion, porcentajeRegla: parseFloat(e.target.value) || 0 })}
                    style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  />
                </div>
              )}
            </>
          )}

          <div>
            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
              Redondeo Comercial:
            </label>
            <select
              value={configuracion.redondeoTipo}
              onChange={(e) => onChangeConfiguracion({ ...configuracion, redondeoTipo: e.target.value })}
              style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
            >
              <option value="sin_redondeo">Sin redondeo (Centavos exactos)</option>
              <option value="10">Múltiplo de $10</option>
              <option value="50">Múltiplo de $50</option>
              <option value="100">Múltiplo de $100</option>
              <option value="500">Múltiplo de $500</option>
              <option value="1000">Múltiplo de $1.000</option>
            </select>
          </div>

          {configuracion.redondeoTipo !== 'sin_redondeo' && (
            <div>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                Dirección del Redondeo:
              </label>
              <select
                value={configuracion.redondeoDireccion}
                onChange={(e) => onChangeConfiguracion({ ...configuracion, redondeoDireccion: e.target.value })}
                style={{ width: '100%', padding: '0.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
              >
                <option value="cercano">Al más cercano (Estándar)</option>
                <option value="arriba">Hacia arriba (Favor del comercio)</option>
                <option value="abajo">Hacia abajo</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Asignación de Columnas */}
      <div className="card">
        <h3 style={{ marginBottom: '0.5rem', fontSize: '1.1rem' }}>Asignación de Columnas Detectadas</h3>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
          Indique a qué campo del catálogo corresponde cada columna de la lista de precios enviada por el proveedor:
        </p>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Columna del Archivo</th>
                <th>Ejemplo / Primera Fila</th>
                <th>Mapear como Campo del Sistema</th>
              </tr>
            </thead>
            <tbody>
              {columnas.map((col, idx) => {
                const valorMuestra = muestra[0] ? muestra[0][col] : '-';
                const valorActual = mapeo[col] || 'ignorar';

                return (
                  <tr key={idx}>
                    <td style={{ fontWeight: 600 }}>{col}</td>
                    <td style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                      {String(valorMuestra || '').slice(0, 45)}
                    </td>
                    <td>
                      <select
                        value={valorActual}
                        onChange={(e) => handleSelectCampo(col, e.target.value)}
                        style={{
                          padding: '0.45rem',
                          borderRadius: 'var(--radius-sm)',
                          border: valorActual !== 'ignorar' ? '2px solid var(--primary)' : '1px solid var(--border)',
                          fontWeight: valorActual !== 'ignorar' ? 600 : 400
                        }}
                      >
                        {CAMPOS_SISTEMA.map((campo) => (
                          <option key={campo.id} value={campo.id}>
                            {campo.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
