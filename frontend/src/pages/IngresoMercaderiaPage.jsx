import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, ScanLine } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import LlegoMercaderia from '../components/LlegoMercaderia';
import { useResource, Aviso } from '../components/ComercioUI';
import CargaRemitoIA from '../components/CargaRemitoIA';
import CargaRapidaFactura from '../components/CargaRapidaFactura';
import '../styles/comercio.css';

// Elección guardada en este navegador: carga rápida, escanear y contar, o detallada (la de siempre).
function vistaGuardada() {
  try { const v = localStorage.getItem('ingreso.vista'); return ['detallada', 'contar'].includes(v) ? v : 'rapida'; } catch { return 'rapida'; }
}

// Carga de remitos con IA en su propia página, separada del catálogo de productos.
export default function IngresoMercaderiaPage() {
  return useAuth().usuario?.rol === 'vendedor' ? <ContarComoVendedor /> : <IngresoDelDueno />;
}

// El vendedor solo cuenta lo que llegó; se suma al stock cuando el dueño escribe su clave.
function ContarComoVendedor() {
  const { modoFacil } = useAuth();
  return <div className={modoFacil ? 'mf-pagina' : ''}><h1>Llegó mercadería</h1><p>Escaneá y contá lo que llegó. Se suma al stock cuando el dueño escribe su clave.</p><LlegoMercaderia facil={modoFacil} /></div>;
}

function IngresoDelDueno() {
  const navigate = useNavigate();
  const proveedores = useResource('/proveedores');
  const [mensaje, setMensaje] = useState('');
  const { modoFacil } = useAuth();
  const [parametros] = useSearchParams();
  const soloPrecios = parametros.get('ver') === 'lista';
  const [conFactura, setConFactura] = useState(soloPrecios); // modo fácil
  const [vista, setVista] = useState(vistaGuardada);
  const lista = [...(proveedores.data?.proveedores || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  function cambiarVista(v) {
    setVista(v);
    setMensaje('');
    try { localStorage.setItem('ingreso.vista', v); } catch { /* sin almacenamiento: no se recuerda */ }
  }

  if (modoFacil) {
    return (
      <div className="mf-pagina">
        <h1>{soloPrecios ? 'Precios nuevos' : 'Llegó mercadería'}</h1>
        {!soloPrecios && (
          <div className="mf-botones" role="group" aria-label="Cómo la cargás">
            <button type="button" aria-pressed={!conFactura} className={`mf-btn${conFactura ? '' : ' mf-elegido'}`} onClick={() => setConFactura(false)}><ScanLine size={26} aria-hidden="true" /> Escanear y contar</button>
            <button type="button" aria-pressed={conFactura} className={`mf-btn${conFactura ? ' mf-elegido' : ''}`} onClick={() => setConFactura(true)}><FileText size={26} aria-hidden="true" /> Foto de la factura o remito</button>
          </div>
        )}
        <Aviso error={proveedores.error} />
        {conFactura ? <CargaRapidaFactura key={soloPrecios ? 'precios' : 'ingreso'} facil modoInicial={soloPrecios ? 'precios' : 'ingreso'} proveedores={lista} /> : <LlegoMercaderia facil proveedores={lista} />}
      </div>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h1>Ingreso de mercadería</h1>
          <p>
            {vista === 'contar'
              ? 'Escaneá lo que llegó, uno atrás de otro. Revisás la lista al final y recién ahí se suma al stock.'
              : vista === 'rapida'
              ? 'Sacale una foto a la factura o a la lista del proveedor y actualizá stock y precios de una.'
              : 'Cargá el remito o la factura del proveedor con IA: revisás, ajustás precios y confirmás el ingreso al stock.'}
          </p>
        </div>
        <div role="tablist" aria-label="Tipo de carga" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 12, background: '#e9e9e4' }}>
          {[['rapida', 'Carga rápida'], ['contar', 'Escanear y contar'], ['detallada', 'Carga detallada (la de siempre)']].map(([id, texto]) => (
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
      {vista === 'contar' ? <LlegoMercaderia proveedores={lista} /> : vista === 'rapida' ? (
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
