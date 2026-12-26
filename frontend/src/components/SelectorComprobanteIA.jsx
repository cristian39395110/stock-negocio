
import React, { useRef } from 'react';

export default function SelectorComprobanteIA({
  onSeleccionar,
  disabled = false
}) {
  const archivoRef = useRef(null);
  const camaraRef = useRef(null);

  function recibirArchivos(evento) {
    const archivos = Array.from(evento.target.files || []);

    if (archivos.length > 0) {
      onSeleccionar(archivos);
    }

    evento.target.value = '';
  }

  const estiloBoton = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 105,
    padding: 12,
    border: '2px dashed #94a3b8',
    borderRadius: 12,
    background: '#f8fafc',
    color: '#0f172a',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.6 : 1,
    textAlign: 'center'
  };

  return (
    <div style={{ width: '100%' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 10,
          width: '100%'
        }}
      >
        <button
          type="button"
          disabled={disabled}
          style={estiloBoton}
          onClick={() => archivoRef.current?.click()}
        >
          <span style={{ fontSize: 28 }}>📁</span>
          <strong>Subir archivo</strong>
          <small>Foto, PDF o Excel</small>
        </button>

        <button
          type="button"
          disabled={disabled}
          style={estiloBoton}
          onClick={() => camaraRef.current?.click()}
        >
          <span style={{ fontSize: 28 }}>📷</span>
          <strong>Sacar foto</strong>
          <small>Usar cámara del celular</small>
        </button>
      </div>

      <input
        ref={archivoRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,.pdf,.xlsx,.xls,image/*,application/pdf"
        multiple
        disabled={disabled}
        onChange={recibirArchivos}
        style={{ display: 'none' }}
      />

      <input
        ref={camaraRef}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled}
        onChange={recibirArchivos}
        style={{ display: 'none' }}
      />

      <p
        style={{
          marginTop: 10,
          fontSize: 12,
          color: '#64748b'
        }}
      >
        Podés agregar varias fotos del mismo comprobante.
        Los archivos se revisan antes de ingresar mercadería.
      </p>
    </div>
  );
}
