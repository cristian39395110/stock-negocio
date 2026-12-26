
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { nombreProducto } from '../services/productoDescripcion';
import useProductosInventario from '../services/useProductosInventario';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import { useResource, Aviso, money, cantidad } from '../components/ComercioUI';
import ProductoForm from '../components/ProductoForm';
import AltaRapidaProducto from '../components/AltaRapidaProducto';
import StockForm from '../components/StockForm';
import AjustePrecioProducto from '../components/AjustePrecioProducto';
import CodigosProveedor from '../components/CodigosProveedor';
import { FRACCIONADOS } from '../services/plantillasProducto';
import { aplicarFoto } from '../services/imagenProducto';
import ImagenProducto from '../components/ImagenProducto';
import '../styles/comercio.css';

const POR_PAGINA = 10;

export default function ProductosComercioPage() {
  const { esDueno } = useAuth();
  const navigate = useNavigate();
  const proveedoresResource = useResource('/proveedores');
  const [proveedoresAgregados, setProveedoresAgregados] = useState([]);

  const [q, setQ] = useState('');
  const [categoria, setCategoria] = useState('');
  const [marca, setMarca] = useState('');
  const [proveedorId, setProveedorId] = useState('');
  const [stockBajo, setStockBajo] = useState(false);
  const [pagina, setPagina] = useState(1);
  const consulta=new URLSearchParams({pagina:String(pagina),busqueda:q,categoria,marca,proveedorId,bajoStock:String(stockBajo)});
  const resource=useProductosInventario(`/productos?${consulta}`);

  const [edit, setEdit] = useState(null);
  const [stock, setStock] = useState(null);
  const [precio, setPrecio] = useState(null);
  const [codigosDe, setCodigosDe] = useState(null);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false);
  // Alta rápida: necesita el catálogo completo para márgenes habituales y duplicados.
  const [rapida, setRapida] = useState(null);

  async function abrirAltaRapida() {
    setError('');
    setEdit(null);
    setStock(null);
    try {
      const r = await apiFetch('/productos');
      setRapida({ productos: r.productos || [] });
    } catch (e) {
      setError(e.message);
    }
  }

  // La foto se sube después de guardar el producto; si falla, el producto igual queda guardado.
  async function guardarFoto(productoId, foto) {
    if (!foto) return '';
    try { await aplicarFoto(productoId, foto); return ''; }
    catch (e) { return ` (La foto no se pudo guardar: ${e.message} Probá de nuevo desde Editar.)`; }
  }

  async function guardarAltaRapida(body, extra = {}) {
    const r = await apiFetch('/productos', { method: 'POST', body: JSON.stringify(body) });
    const avisoFoto = await guardarFoto(r.producto?.id, extra.foto);
    setMensaje((r.mensaje || 'Producto creado.') + avisoFoto);
    setRapida(null);
    await resource.load();
  }

  async function save(body, adjust = false, extra = {}) {
    setBusy(true);
    setError('');

    try {
      const id = adjust ? stock.id : edit.id;

      const r = await apiFetch(
        adjust
          ? `/productos/${id}/stock`
          : id
            ? `/productos/${id}`
            : '/productos',
        {
          method: adjust || !id ? 'POST' : 'PUT',
          body: JSON.stringify(body)
        }
      );

      const avisoFoto = adjust ? '' : await guardarFoto(id || r.producto?.id, extra.foto);
      setMensaje(r.mensaje + avisoFoto);
      setEdit(null);
      setStock(null);
      await resource.load();
      if(adjust && Number(stock.costo)!==Number(r.producto.costo) && FRACCIONADOS.includes(stock.tipoComercial)) {
        const actualizado=await apiFetch(`/productos/${id}`);
        if(actualizado.producto.presentaciones.some(p=>p.modoPrecio==='porcentaje')) {
          setEdit({...actualizado.producto,costoAnteriorRevision:stock.costo});
          setMensaje('Inventario registrado. Revisá los precios sugeridos por el nuevo costo; los precios anteriores se conservan hasta que confirmes.');
        }
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const proveedores = [...new Map([...(proveedoresResource.data?.proveedores || []), ...proveedoresAgregados].map(p => [p.id, p])).values()]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  const categorias=resource.data?.filtros?.categorias || [];
  const marcas=resource.data?.filtros?.marcas || [];
  const total=resource.data?.total || 0;
  const totalPaginas=resource.data?.paginas || 1;
  const paginaActual=resource.data?.pagina || pagina;
  const productos=resource.loading || resource.error?[]:resource.data?.productos || [];

  async function eliminar(p) {
    if(busy || !window.confirm(`¿Eliminar ${p.nombre}? Las ventas históricas se conservan y su código de barras queda libre para cargarlo de nuevo.`))return;
    setBusy(true);setError('');
    try {const r=await apiFetch(`/productos/${p.id}`,{method:'DELETE'});setMensaje(r.mensaje);await resource.load();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }

  const cambiarFiltro = (setter, valor) => {
    setter(valor);
    setPagina(1);
  };

  return (
    <>
      <h1>Productos y stock</h1>

      <p>
        Un inventario compartido para unidades, cajas,
        packs y productos fraccionados.
      </p>

      <Aviso
        error={error || resource.error || proveedoresResource.error}
        mensaje={mensaje}
      />

      <div className="productos-filtros panel">
        <div className="productos-filtros-superior">
          <input
            placeholder="Buscar por nombre, marca, medida o código (de barras o del proveedor)..."
            aria-label="Buscar producto"
            value={q}
            onChange={e => cambiarFiltro(setQ, e.target.value)}
          />

          {esDueno && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={abrirAltaRapida}
              title="Cargar un producto en una sola pantalla"
            >
              ⚡ Alta rápida
            </button>
          )}

          {esDueno && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setEdit({});
                setStock(null);
                setRapida(null);
                setError('');
              }}
            >
              + Nuevo producto
            </button>
          )}

          {esDueno && <button type="button" className="btn btn-secondary" onClick={()=>navigate('/ingreso-mercaderia')}>Cargar remito con IA</button>}
        </div>

        <div className="productos-filtros-opciones">
          <select
            aria-label="Filtrar por categoría"
            value={categoria}
            onChange={e =>
              cambiarFiltro(setCategoria, e.target.value)
            }
          >
            <option value="">Todas las categorías</option>
            {categorias.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            aria-label="Filtrar por marca"
            value={marca}
            onChange={e =>
              cambiarFiltro(setMarca, e.target.value)
            }
          >
            <option value="">Todas las marcas</option>
            {marcas.map(m => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          <select aria-label="Filtrar por proveedor" value={proveedorId}
            onChange={e => cambiarFiltro(setProveedorId, e.target.value)}>
            <option value="">Todos los proveedores</option>
            {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>

          <label className="productos-check">
            <input
              type="checkbox"
              checked={stockBajo}
              onChange={e =>
                cambiarFiltro(setStockBajo, e.target.checked)
              }
            />
            Solo stock bajo
          </label>
        </div>
      </div>

      {rapida && (
        <AltaRapidaProducto
          modo="catalogo"
          productos={rapida.productos}
          proveedores={proveedores}
          disabled={busy}
          onGuardar={guardarAltaRapida}
          onCancelar={() => setRapida(null)}
          onAvanzado={({ nombre }) => { setRapida(null); setEdit(nombre ? { nombre } : {}); }}
        />
      )}
      {edit && (
        <ProductoForm
          key={edit.id || 'nuevo'}
          producto={edit}
          onSave={(body, extra) => save(body, false, extra)}
          onCancel={() => setEdit(null)}
          busy={busy}
          proveedores={proveedores}
          onProveedorCreado={p => setProveedoresAgregados(actual => [...actual, p])}
          errorProveedores={proveedoresResource.error}
          onRecargarProveedores={proveedoresResource.load}
          onAbrirExistente={p => setEdit(p)}
          errorGuardar={error}
        />
      )}

      {stock && (
        <div className="productos-modal productos-modal-stock" role="dialog" aria-modal="true" aria-label={`Ingreso o ajuste de ${stock.nombre}`}
          onKeyDown={e => { if (e.key === 'Escape' && !busy) setStock(null); }}>
          <div className="productos-modal-caja">
            <button type="button" className="productos-modal-cerrar productos-modal-cerrar-flotante" aria-label="Cerrar" disabled={busy} onClick={() => setStock(null)}>×</button>
            {error && <p className="error" role="alert">{error}</p>}
            <StockForm
              key={stock.id}
              producto={stock}
              onSave={b => save(b, true)}
              onCancel={() => setStock(null)}
              busy={busy}
            />
          </div>
        </div>
      )}

      {precio && (
        <AjustePrecioProducto
          producto={precio}
          onCerrar={() => setPrecio(null)}
          onAplicado={async msg => { setPrecio(null); setMensaje(msg); setError(''); await resource.load(); }}
        />
      )}

      {codigosDe && (
        <CodigosProveedor producto={codigosDe} proveedores={proveedores} onCerrar={() => setCodigosDe(null)} />
      )}

      <div className="panel productos-tabla-panel">
        <div className="productos-tabla-scroll">
          <table className="productos-tabla">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Presentaciones y precios</th>
                <th>Stock</th>
                {esDueno && <th>Costo</th>}
                {esDueno && <th>Acciones</th>}
              </tr>
            </thead>

            <tbody>
              {productos.map(p => {
                const bajo =
                  Number(p.stock) <= Number(p.stockMinimo);

                return (
                  <tr key={p.id}>
                    <td>
                      <div className="producto-celda-nombre">
                        <ImagenProducto
                          src={p.imagen}
                          className="producto-miniatura"
                          alternativa={<span className="producto-miniatura producto-miniatura-vacia" aria-hidden="true" />}
                        />
                        <div>
                          <strong>{nombreProducto(p)}</strong>

                          {(p.marca || p.categoria) && (
                            <div className="productos-dato-secundario">
                              {[p.marca, p.categoria]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}

                          {p.codigo && (
                            <div className="productos-dato-secundario">
                              Código: {p.codigo}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className="productos-presentaciones">
                        {(p.presentaciones || []).length
                          ? p.presentaciones.map(pr => (
                              <div
                                key={pr.id}
                                className="productos-presentacion"
                              >
                                <span>
                                  {pr.nombre}
                                  <small>
                                    {cantidad(pr.factor)} {p.unidadBase}
                                  </small>
                                </span>

                                <strong>
                                  {money(pr.precioVenta)}
                                </strong>

                                {esDueno && Number(p.costo) > 0 && (
                                  <small className="productos-presentacion-costo">
                                    costo {money(Number(p.costo) * Number(pr.factor))}
                                  </small>
                                )}
                              </div>
                            ))
                          : (
                            <strong>
                              {money(p.precioVenta)}
                            </strong>
                          )}
                      </div>
                    </td>

                    <td>
                      <strong className={
                        bajo
                          ? 'productos-stock-bajo'
                          : 'productos-stock-normal'
                      }>
                        {cantidad(p.stock)} {p.unidadBase}
                      </strong>

                      {bajo && (
                        <div className="productos-alerta">
                          Stock bajo
                        </div>
                      )}

                   {p.inventario && (
  <div className="productos-dato-secundario">
    <div>
      {p.inventario.cerrados} cerrados
      {' · '}
      {(p.inventario.abiertos || []).length} abiertos
    </div>

    {Number(p.inventario.contenidoAbierto) > 0 && (
      <div>
        {cantidad(p.inventario.contenidoAbierto)} {p.unidadBase} sueltos
      </div>
    )}
  </div>
)}
                    </td>

                    {esDueno && (
                      <td>
                        {money(p.costo)}
                        <div className="productos-dato-secundario">
                          por {p.unidadBase}
                        </div>
                      </td>
                    )}

                    {esDueno && (
                      <td>
                        <div className="productos-acciones">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => {
                              setEdit(p);
                              setStock(null);
                              setError('');
                            }}
                          >
                            Editar
                          </button>

                          <button
                            type="button"
                            className="btn btn-secondary productos-btn-precio"
                            onClick={() => {
                              setPrecio(p);
                              setStock(null);
                              setEdit(null);
                              setError('');
                            }}
                          >
                            Subir precio
                          </button>

                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => {
                              setStock(p);
                              setEdit(null);
                              setError('');
                            }}
                          >
                            Ingreso / ajuste
                          </button>
                          <button type="button" className="btn btn-secondary" onClick={() => { setCodigosDe(p); setEdit(null); setStock(null); setError(''); }}>Códigos de proveedor</button>
                          <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>eliminar(p)}>Eliminar producto</button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}

              {!productos.length && (
                <tr>
                  <td
                    colSpan={esDueno ? 5 : 3}
                    className="productos-vacio"
                  >
                    {resource.loading?'Cargando productos…':'No hay productos para mostrar.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="productos-paginacion">
          <span>
            {total === 0
              ? '0 productos'
              : `${(paginaActual - 1) * POR_PAGINA + 1}–${Math.min(
                  paginaActual * POR_PAGINA,
                  total
                )} de ${total} productos`}
          </span>

          <div className="productos-paginacion-botones">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={resource.loading || paginaActual <= 1}
              onClick={() => setPagina(Math.max(1, paginaActual - 1))}
            >
              Anterior
            </button>

            <span>
              Página {paginaActual} de {totalPaginas}
            </span>

            <button
              type="button"
              className="btn btn-secondary"
              disabled={resource.loading || paginaActual >= totalPaginas}
              onClick={() =>
                setPagina(Math.min(totalPaginas, paginaActual + 1))
              }
            >
              Siguiente
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
