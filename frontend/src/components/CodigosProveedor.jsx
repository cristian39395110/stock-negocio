import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { nombreProducto } from '../services/productoDescripcion';

/**
 * Códigos de proveedor de un producto: el mismo artículo puede tener un código distinto en cada distribuidora.
 * Sirven para buscarlo por ese código y para reconocerlo en los remitos.
 */
export default function CodigosProveedor({ producto, proveedores = [], onCerrar }) {
  const [codigos, setCodigos] = useState([]);
  const [proveedorId, setProveedorId] = useState(producto.proveedorId ? String(producto.proveedorId) : '');
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false);

  async function cargar() {
    try {
      const r = await apiFetch(`/proveedores/codigos?productoId=${producto.id}`);
      setCodigos(r.codigos || []);
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, [producto.id]);

  async function agregar(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setMensaje('');
    try {
      const r = await apiFetch('/proveedores/codigos', { method: 'POST', body: JSON.stringify({ productoId: producto.id, proveedorId, codigo }) });
      setCodigos(r.codigos || []);
      setCodigo('');
      setMensaje(r.mensaje);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function quitar(c) {
    if (busy || !window.confirm(`¿Quitar el código ${c.codigo} de ${c.proveedor}?`)) return;
    setBusy(true); setError(''); setMensaje('');
    try {
      const r = await apiFetch(`/proveedores/codigos/${c.id}`, { method: 'DELETE' });
      setMensaje(r.mensaje);
      await cargar();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="productos-modal" role="dialog" aria-modal="true" aria-label={`Códigos de proveedor de ${producto.nombre}`}
      onKeyDown={e => { if (e.key === 'Escape' && !busy) onCerrar(); }}>
      <div className="productos-modal-caja">
        <button type="button" className="productos-modal-cerrar productos-modal-cerrar-flotante" aria-label="Cerrar" disabled={busy} onClick={onCerrar}>×</button>
        <h2>Códigos de proveedor</h2>
        <p><strong>{nombreProducto(producto)}</strong></p>
        <p className="muted">Cargá el código con el que cada distribuidora vende este artículo. Después podés buscarlo por ese código.</p>
        {error && <p className="error" role="alert">{error}</p>}
        {mensaje && <p className="success" role="status">{mensaje}</p>}

        <div className="table-scroll">
          <table>
            <thead><tr><th>Proveedor</th><th>Código</th><th>Origen</th><th></th></tr></thead>
            <tbody>
              {codigos.map(c => (
                <tr key={c.id}>
                  <td>{c.proveedor}</td>
                  <td>{c.codigo}</td>
                  <td>{c.origen === 'manual' ? 'Cargado a mano' : 'Aprendido de un remito'}</td>
                  <td><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => quitar(c)}>Quitar</button></td>
                </tr>
              ))}
              {!codigos.length && <tr><td colSpan={4}>Todavía no tiene códigos de proveedor.</td></tr>}
            </tbody>
          </table>
        </div>

        <form className="form-grid" onSubmit={agregar}>
          <label>Proveedor
            <select aria-label="Proveedor del código" value={proveedorId} onChange={e => setProveedorId(e.target.value)} required>
              <option value="">Elegí el proveedor</option>
              {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          <label>Código del proveedor
            <input aria-label="Código del proveedor" maxLength={100} value={codigo} onChange={e => setCodigo(e.target.value)} required />
          </label>
          <div className="toolbar">
            <button className="btn btn-primary" disabled={busy || !proveedorId || !codigo.trim()}>Agregar código</button>
          </div>
        </form>
        {!proveedores.length && <p className="muted">Primero cargá tus proveedores en la sección Proveedores.</p>}
      </div>
    </div>
  );
}
