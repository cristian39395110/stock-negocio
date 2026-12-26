import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useResource, Aviso } from '../components/ComercioUI';
import CargaRemitoIA from '../components/CargaRemitoIA';
import '../styles/comercio.css';

// Carga de remitos con IA en su propia página, separada del catálogo de productos.
export default function IngresoMercaderiaPage() {
  const navigate = useNavigate();
  const proveedores = useResource('/proveedores');
  const [mensaje, setMensaje] = useState('');
  const lista = [...(proveedores.data?.proveedores || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return (
    <>
      <h1>Ingreso de mercadería</h1>
      <p>Cargá el remito o la factura del proveedor con IA: revisás, ajustás precios y confirmás el ingreso al stock.</p>
      <Aviso error={proveedores.error} mensaje={mensaje} />
      <CargaRemitoIA
        proveedores={lista}
        onClose={() => navigate('/productos')}
        onIngresado={() => setMensaje('Mercadería ingresada al stock.')}
      />
    </>
  );
}
