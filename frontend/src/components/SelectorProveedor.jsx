import React, { useState } from 'react';
import { Campo } from './ComercioUI';
import { apiFetch } from '../services/api';
import ProveedorCampos, {proveedorVacio} from './ProveedorCampos';

const VACIO = proveedorVacio;

export default function SelectorProveedor({ value, onChange, proveedores = [], onCreado, onBusyChange, busy, errorCarga, onRecargar }) {
  const [busqueda, setBusqueda] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const [datos, setDatos] = useState(VACIO);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const seleccion = String(value || '');
  const visibles = proveedores.filter(p => String(p.id) === seleccion || p.nombre.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es')));

  async function crear() {
    if (creando || busy) return;
    if (!datos.nombre.trim()) { setError('Ingresá el nombre del proveedor.'); return; }
    setCreando(true); onBusyChange(true); setError(''); setMensaje('');
    try {
      const r = await apiFetch('/proveedores', {method:'POST', body:JSON.stringify(datos)});
      onCreado(r.proveedor);
      onChange(String(r.proveedor.id));
      setBusqueda(''); setNuevo(false); setDatos(VACIO);
      setMensaje(`Proveedor ${r.proveedor.nombre} creado y seleccionado.`);
    } catch (e) { setError(e.message); }
    finally { setCreando(false); onBusyChange(false); }
  }

  return <section className="producto-seccion">
    <h3>Proveedor (opcional)</h3>
    {errorCarga && <p className="error" role="alert">{errorCarga} <button type="button" className="btn btn-secondary" onClick={onRecargar}>Reintentar proveedores</button></p>}
    <div className="producto-campos">
      <Campo label="Buscar proveedor por nombre" type="search" value={busqueda} disabled={busy || creando}
        onChange={e => setBusqueda(e.target.value)} />
      <label>Proveedor del producto
        <select aria-label="Proveedor del producto" value={seleccion} disabled={busy || creando} onChange={e => { onChange(e.target.value); setMensaje(''); }}>
          <option value="">Sin proveedor</option>
          {seleccion && !proveedores.some(p => String(p.id) === seleccion) && <option value={seleccion}>Proveedor actual no disponible en la lista</option>}
          {visibles.map(p => <option key={p.id} value={p.id}>{p.nombre}{p.cuit ? ` · ${p.cuit}` : ''}</option>)}
        </select>
      </label>
    </div>
    {busqueda.trim() && !proveedores.some(p => p.nombre.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es'))) && <p className="muted">No hay proveedores que coincidan con la búsqueda.</p>}
    <button type="button" className="btn btn-secondary" disabled={busy || creando}
      onClick={() => { setNuevo(!nuevo); setError(''); setMensaje(''); }}> {nuevo ? 'Cancelar nuevo proveedor' : '+ Crear proveedor'} </button>
    {nuevo && <div className="producto-opciones" role="group" aria-label="Nuevo proveedor"
      onKeyDown={e => { if(e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); crear(); } }}>
      <p>El proveedor se guardará sin cerrar el producto.</p>
      <fieldset disabled={busy || creando} style={{border:0, padding:0, margin:0, minWidth:0}}>
        <div className="producto-campos">
          <ProveedorCampos datos={datos} rapido onChange={(campo,valor)=>setDatos(actual=>({...actual,[campo]:valor}))}/>
        </div>
      </fieldset>
      <button type="button" className="btn btn-primary" disabled={busy || creando} onClick={crear}>{creando ? 'Guardando proveedor…' : 'Guardar proveedor'}</button>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {mensaje && <p className="success" role="status">{mensaje}</p>}
  </section>;
}
