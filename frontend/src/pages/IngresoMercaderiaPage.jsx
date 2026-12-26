import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useResource, Aviso } from '../components/ComercioUI';
import CargaRemitoIA from '../components/CargaRemitoIA';
import CargaRapidaFactura from '../components/CargaRapidaFactura';
import '../styles/comercio.css';

// Elección guardada en este navegador: carga rápida (nueva) o detallada (la de siempre).
function vistaGuardada() {
  try { return localStorage.getItem('ingreso.vista') === 'detallada' ? 'detallada' : 'rapida'; } catch { return 'rapida'; }
}

// Carga de remitos con IA en su propia página, separada del catálogo de productos.
export default function IngresoMercaderiaPage() {
  const navigate = useNavigate();
  const proveedores = useResource('/proveedores');
  const [mensaje, setMensaje] = useState('');
  const [vista, setVista] = useState(vistaGuardada);
  const lista = [...(proveedores.data?.proveedores || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  function cambiarVista(v) {
    setVista(v);
    setMensaje('');
    try { localStorage.setItem('ingreso.vista', v); } catch { /* sin almacenamiento: no se recuerda */ }
  }

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1>Ingreso de mercadería</h1>
          <p>
            {vista === 'rapida'
              ? 'Sacale una foto a la factura o a la lista del proveedor y actualizá stock y precios de una.'
              : 'Cargá el remito o la factura del proveedor con IA: revisás, ajustás precios y confirmás el ingreso al stock.'}
          </p>
        </div>
        <div role="tablist" aria-label="Tipo de carga" style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 12, background: '#e9e9e4' }}>
          {[['rapida', 'Carga rápida'], ['detallada', 'Carga detallada (la de siempre)']].map(([id, texto]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={vista === id}
              onClick={() => cambiarVista(id)}
              style={{
                minHeight: 40, padding: '0 14px', borderRadius: 9, border: 0, cursor: 'pointer', font: 'inherit', fontSize: 14,
                background: vista === id ? '#fff' : 'transparent', fontWeight: vista === id ? 700 : 500, color: vista === id ? '#1a1a1a' : '#4a4a46'
              }}
            >
              {texto}
            </button>
          ))}
        </div>
      </div>
      <Aviso error={proveedores.error} mensaje={mensaje} />
      {vista === 'rapida' ? (
        <CargaRapidaFactura
          proveedores={lista}
          onIngresado={() => setMensaje('')}
        />
      ) : (
        <CargaRemitoIA
          proveedores={lista}
          onClose={() => navigate('/productos')}
          onIngresado={() => setMensaje('Mercadería ingresada al stock.')}
        />
      )}
    </>
  );
}
