
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, MoreHorizontal, Search, X } from 'lucide-react';
import FotoFacil from '../components/facil/FotoFacil';
import { nombreProducto } from '../services/productoDescripcion';
import useProductosInventario from '../services/useProductosInventario';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import { useResource, Aviso, cantidad } from '../components/ComercioUI';
import ProductoForm from '../components/ProductoForm';
import AltaRapidaProducto from '../components/AltaRapidaProducto';
import StockForm from '../components/StockForm';
import AjustePrecioProducto from '../components/AjustePrecioProducto';
import CodigosProveedor from '../components/CodigosProveedor';
import FotosProductos from '../components/FotosProductos';
import { FRACCIONADOS } from '../services/plantillasProducto';
import { achicarImagen, aplicarFoto } from '../services/imagenProducto';
import ImagenProducto from '../components/ImagenProducto';
import '../styles/comercio.css';
import '../styles/productosStock.css';

const POR_PAGINA = 10;

// Importe sin decimales cuando es entero: "$ 41.500" (con centavos solo si los tiene).
const pesos = v => {
  const n = Number(v || 0);
  const d = Number.isInteger(n) ? 0 : 2;
  return `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

const estadoStock = p => {
  const stock = Number(p.stock), minimo = Number(p.stockMinimo);
  if (!(stock > 0)) return { clave: 'sin', texto: 'Sin stock' };
  if (stock <= minimo) return { clave: 'bajo', texto: 'Bajo' };
  return { clave: 'bien', texto: 'Bien' };
};

// Resumen de envases: "9 cerradas · 1 abierta (7 kg)".
function textoEnvases(p) {
  const inv = p.inventario;
  if (!inv) return Number(p.stockMinimo) > 0 ? `Mínimo ${cantidad(p.stockMinimo)} ${p.unidadBase}` : '';
  const abiertos = (inv.abiertos || []).length;
  const partes = [`${inv.cerrados} cerrado${Number(inv.cerrados) === 1 ? '' : 's'}`];
  if (abiertos) partes.push(`${abiertos} abierto${abiertos === 1 ? '' : 's'}${Number(inv.contenidoAbierto) > 0 ? ` (${cantidad(inv.contenidoAbierto)} ${p.unidadBase})` : ''}`);
  return partes.join(' · ');
}

// Costo de la presentación más grande (la bolsa, el tacho, el pack) y por unidad base.
function costos(p) {
  const costo = Number(p.costo);
  if (!(costo > 0)) return null;
  const grande = [...(p.presentaciones || [])].filter(pr => Number(pr.factor) > 1).sort((a, b) => Number(b.factor) - Number(a.factor))[0];
  return grande
    ? { principal: pesos(Math.round(costo * Number(grande.factor))), detalle: `${grande.nombre} · ${pesos(Math.round(costo * 100) / 100)} por ${p.unidadBase}` }
    : { principal: pesos(Math.round(costo * 100) / 100), detalle: `por ${p.unidadBase}` };
}

export default function ProductosComercioPage() {
  const { esDueno, usuario, modoFacil } = useAuth();
  const [parametros] = useSearchParams();
  const [fotoDe, setFotoDe] = useState(null); // modo fácil: foto con vista previa
  const navigate = useNavigate();
  const proveedoresResource = useResource('/proveedores');
  const [proveedoresAgregados, setProveedoresAgregados] = useState([]);

  const [q, setQ] = useState('');
  const [categoria, setCategoria] = useState('');
  const [marca, setMarca] = useState('');
  const [proveedorId, setProveedorId] = useState('');
  // Filtro de los recuadros de arriba: todos, stock bajo (lo filtra el servidor), sin stock o sin foto.
  const [filtro, setFiltro] = useState('todos');
  const [pagina, setPagina] = useState(1);
  const filtroLocal = filtro === 'sinStock' || filtro === 'sinFoto';
  const consulta = new URLSearchParams({
    ...(filtroLocal ? {} : { pagina: String(pagina) }),
    busqueda: q, categoria, marca, proveedorId,
    bajoStock: String(filtro === 'bajo')
  });
  const resource = useProductosInventario(`/productos?${consulta}`);

  const [edit, setEdit] = useState(null);
  const [stock, setStock] = useState(null);
  const [precio, setPrecio] = useState(null);
  const [codigosDe, setCodigosDe] = useState(null);
  const [menuDe, setMenuDe] = useState(null);
  const [verFotos, setVerFotos] = useState(false);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false);
  // Alta rápida: necesita el catálogo completo para márgenes habituales y duplicados.
  const [rapida, setRapida] = useState(null);
  // Catálogo completo para los contadores de arriba y la sección de fotos.
  const [catalogo, setCatalogo] = useState(null);
  const [filtrosConocidos, setFiltrosConocidos] = useState({ categorias: [], marcas: [] });
  const fotoPara = useRef(null);
  const inputFoto = useRef(null);

  const cargarCatalogo = useCallback(async () => {
    try { const r = await apiFetch('/productos'); setCatalogo(r.productos || []); } catch { /* los contadores son opcionales */ }
  }, []);
  useEffect(() => { cargarCatalogo(); }, [cargarCatalogo]);
  useEffect(() => { if (esDueno && parametros.get('nuevo')) abrirAltaRapida(); }, []);
  useEffect(() => {
    if (resource.data?.filtros) setFiltrosConocidos({ categorias: resource.data.filtros.categorias || [], marcas: resource.data.filtros.marcas || [] });
  }, [resource.data]);
  useEffect(() => {
    if (!menuDe) return undefined;
    const cerrar = e => { if (!e.target.closest?.('.ps-menu')) setMenuDe(null); };
    const esc = e => { if (e.key === 'Escape') setMenuDe(null); };
    document.addEventListener('mousedown', cerrar);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', cerrar); document.removeEventListener('keydown', esc); };
  }, [menuDe]);

  async function recargar() {
    await Promise.all([resource.load(), cargarCatalogo()]);
  }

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
    await recargar();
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
      await recargar();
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

  // Foto rápida desde la fila: se elige y se guarda al instante.
  function elegirFoto(p) {
    if (modoFacil) { setFotoDe(p); return; }
    fotoPara.current = p;
    inputFoto.current?.click();
  }
  async function alElegirFoto(e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    const p = fotoPara.current;
    if (!archivo || !p) return;
    setBusy(true); setError('');
    try {
      const blob = await achicarImagen(archivo);
      await aplicarFoto(p.id, { blob });
      setMensaje(`Foto guardada: ${nombreProducto(p)}.`);
      await recargar();
    } catch (err) {
      setError(err.message || 'No se pudo guardar la foto.');
    } finally {
      setBusy(false);
    }
  }

  async function guardarFotoFacil(foto) {
    if (!foto) { setFotoDe(null); return; } // dijo que la de ahora está bien
    setBusy(true); setError('');
    try { await aplicarFoto(fotoDe.id, foto); setMensaje(`Foto guardada: ${nombreProducto(fotoDe)}.`); setFotoDe(null); await recargar(); }
    catch (err) { setError(err.message || 'No se pudo guardar la foto.'); }
    finally { setBusy(false); }
  }

  const proveedores = [...new Map([...(proveedoresResource.data?.proveedores || []), ...proveedoresAgregados].map(p => [p.id, p])).values()]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  const categorias = resource.data?.filtros?.categorias || filtrosConocidos.categorias;
  const marcas = resource.data?.filtros?.marcas || filtrosConocidos.marcas;
  const recibidos = resource.loading || resource.error ? [] : resource.data?.productos || [];
  // Sin stock y sin foto se filtran acá (el servidor devuelve todos los que coinciden con la búsqueda).
  const filtrados = filtro === 'sinStock' ? recibidos.filter(p => !(Number(p.stock) > 0))
    : filtro === 'sinFoto' ? recibidos.filter(p => !p.imagen) : recibidos;
  const total = filtroLocal ? filtrados.length : resource.data?.total || 0;
  const totalPaginas = filtroLocal ? Math.max(1, Math.ceil(total / POR_PAGINA)) : resource.data?.paginas || 1;
  const paginaActual = filtroLocal ? Math.min(pagina, totalPaginas) : resource.data?.pagina || pagina;
  const productos = filtroLocal ? filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA) : filtrados;

  const cuentas = catalogo ? {
    todos: catalogo.length,
    bajo: catalogo.filter(p => Number(p.stock) <= Number(p.stockMinimo)).length,
    sinStock: catalogo.filter(p => !(Number(p.stock) > 0)).length,
    sinFoto: catalogo.filter(p => !p.imagen).length,
    valor: catalogo.reduce((s, p) => s + (Number(p.stock) > 0 && Number(p.costo) > 0 ? Number(p.stock) * Number(p.costo) : 0), 0)
  } : null;

  async function eliminar(p) {
    if(busy || !window.confirm(`¿Eliminar ${p.nombre}? Las ventas históricas se conservan y su código de barras queda libre para cargarlo de nuevo.`))return;
    setBusy(true);setError('');
    try {const r=await apiFetch(`/productos/${p.id}`,{method:'DELETE'});setMensaje(r.mensaje);await recargar();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }

  const cambiarFiltro = (setter, valor) => {
    setter(valor);
    setPagina(1);
  };

  const abrir = (accion, p) => {
    setMenuDe(null);
    setError('');
    setEdit(accion === 'editar' ? p : null);
    setStock(accion === 'stock' ? p : null);
    setPrecio(accion === 'precio' ? p : null);
    setCodigosDe(accion === 'codigos' ? p : null);
  };

  if (verFotos) {
    return (
      <FotosProductos
        productos={catalogo || []}
        rubro={usuario?.forrajeria?.rubro}
        onVolver={async () => { setVerFotos(false); await recargar(); }}
        onFotoGuardada={() => {}}
      />
    );
  }

  const recuadros = [
    { id: 'todos', texto: 'Todos', valor: cuentas?.todos, clase: '' },
    { id: 'bajo', texto: 'Stock bajo', valor: cuentas?.bajo, clase: 'ps-recuadro-bajo' },
    { id: 'sinStock', texto: 'Sin stock', valor: cuentas?.sinStock, clase: 'ps-recuadro-sin' },
    { id: 'sinFoto', texto: 'Sin foto', valor: cuentas?.sinFoto, clase: 'ps-recuadro-foto' }
  ];

  return (
    <div className="ps">
      <div className="ps-cabecera">
        <div>
          <h1>Productos y stock</h1>
          <p className="ps-sub">
            {cuentas ? `${cuentas.todos} producto${cuentas.todos === 1 ? '' : 's'}` : 'Un inventario compartido para unidades, cajas, packs y productos fraccionados.'}
            {cuentas && esDueno && cuentas.valor > 0 && <> · el stock vale <strong>{pesos(Math.round(cuentas.valor))}</strong> al costo</>}
          </p>
        </div>
        {esDueno && (
          <div className="ps-cabecera-botones">
            <button type="button" className="ps-btn" onClick={() => navigate('/ingreso-mercaderia')}>
              <Camera size={18} aria-hidden="true" />Cargar remito con IA
            </button>
            <button
              type="button"
              className="ps-btn"
              onClick={() => { setEdit({}); setStock(null); setRapida(null); setError(''); }}
            >
              + Nuevo producto
            </button>
            <button type="button" className="ps-btn ps-btn-primario" onClick={abrirAltaRapida} title="Cargar un producto en una sola pantalla">
              ⚡ Alta rápida
            </button>
          </div>
        )}
      </div>

      <Aviso
        error={error || resource.error || proveedoresResource.error}
        mensaje={mensaje}
      />

      <div className="ps-recuadros">
        {recuadros.map(r => {
          const activo = filtro === r.id;
          const contenido = (
            <>
              <span className="ps-recuadro-texto">{r.texto}</span>
              <strong>{r.valor ?? '—'}</strong>
            </>
          );
          // "Stock bajo" sigue siendo una casilla ("Solo stock bajo") para lectores de pantalla y pruebas.
          if (r.id === 'bajo') {
            return (
              <label key={r.id} className={`ps-recuadro ${r.clase}${activo ? ' activo' : ''}`}>
                <input type="checkbox" className="ps-recuadro-casilla" aria-label="Solo stock bajo" checked={activo}
                  onChange={e => cambiarFiltro(setFiltro, e.target.checked ? 'bajo' : 'todos')} />
                {contenido}
              </label>
            );
          }
          return (
            <div key={r.id} className={`ps-recuadro ${r.clase}${activo ? ' activo' : ''}`}>
              <button type="button" className="ps-recuadro-boton" aria-pressed={activo} onClick={() => cambiarFiltro(setFiltro, r.id)}>{contenido}</button>
              {r.id === 'sinFoto' && esDueno && cuentas?.sinFoto > 0 && (
                <button type="button" className="ps-recuadro-accion" onClick={() => setVerFotos(true)}>Ponerles foto</button>
              )}
            </div>
          );
        })}
      </div>

      <div className="ps-filtros">
        <label className="ps-buscar">
          <Search size={20} aria-hidden="true" />
          <input
            placeholder="Buscar por nombre, marca, medida o código (de barras o del proveedor)..."
            aria-label="Buscar producto"
            value={q}
            onChange={e => cambiarFiltro(setQ, e.target.value)}
          />
        </label>
        <select aria-label="Filtrar por categoría" value={categoria} onChange={e => cambiarFiltro(setCategoria, e.target.value)}>
          <option value="">Todas las categorías</option>
          {categorias.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Filtrar por marca" value={marca} onChange={e => cambiarFiltro(setMarca, e.target.value)}>
          <option value="">Todas las marcas</option>
          {marcas.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select aria-label="Filtrar por proveedor" value={proveedorId} onChange={e => cambiarFiltro(setProveedorId, e.target.value)}>
          <option value="">Todos los proveedores</option>
          {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      </div>

      {rapida && (
        <AltaRapidaProducto
          modo="catalogo"
          facil={modoFacil}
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
        <div className="productos-modal productos-modal-stock" role="dialog" aria-modal="true" aria-label={`Sumar o corregir stock de ${stock.nombre}`}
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
          onAplicado={async msg => { setPrecio(null); setMensaje(msg); setError(''); await recargar(); }}
        />
      )}

      {codigosDe && (
        <CodigosProveedor producto={codigosDe} proveedores={proveedores} onCerrar={() => setCodigosDe(null)} />
      )}

      {fotoDe && (
        <div className="productos-modal" role="dialog" aria-modal="true" aria-label={`Foto de ${fotoDe.nombre}`}>
          <div className="productos-modal-caja">
            <h3>Foto de {nombreProducto(fotoDe)}</h3>
            {error && <p className="error" role="alert">{error}</p>}
            <FotoFacil actual={fotoDe.imagen} onCambiar={guardarFotoFacil} disabled={busy} />
            <button type="button" className="mf-btn" style={{ marginTop: 12 }} disabled={busy} onClick={() => setFotoDe(null)}><X size={24} aria-hidden="true" /> Cerrar sin cambiar</button>
          </div>
        </div>
      )}

      <input ref={inputFoto} type="file" accept="image/*" capture="environment" hidden onChange={alElegirFoto} />

      <div className="ps-lista">
        <table className="ps-tabla">
          <thead>
            <tr>
              <th className="ps-col-foto"><span className="ps-oculto">Foto</span></th>
              <th className="ps-col-producto">Producto</th>
              <th className="ps-col-precios">Precios de venta</th>
              <th className="ps-col-stock">Stock</th>
              {esDueno && <th className="ps-col-costo">Costo</th>}
              {esDueno && <th className="ps-col-acciones"><span className="ps-oculto">Acciones</span></th>}
            </tr>
          </thead>

          <tbody>
            {productos.map(p => {
              const estado = estadoStock(p);
              const envases = textoEnvases(p);
              const costo = esDueno ? costos(p) : null;
              const prs = (p.presentaciones || []).length
                ? [...p.presentaciones].sort((a, b) => Number(b.factor) - Number(a.factor))
                : [{ id: 'base', nombre: p.unidadBase || 'unidad', precioVenta: p.precioVenta }];
              const vacia = esDueno
                ? <button type="button" className="ps-foto ps-foto-vacia" aria-label={`Agregar foto a ${nombreProducto(p)}`} disabled={busy} onClick={() => elegirFoto(p)}><Camera size={20} aria-hidden="true" /><span>Foto</span></button>
                : <span className="ps-foto ps-foto-vacia ps-foto-muda" aria-hidden="true"><Camera size={20} /></span>;

              return (
                <tr key={p.id}>
                  <td className="ps-celda-foto">
                    <ImagenProducto src={p.imagen} alt={`Foto de ${nombreProducto(p)}`} className="ps-foto" alternativa={vacia} />
                  </td>

                  <td className="ps-celda-producto">
                    <strong>{nombreProducto(p)}</strong>
                    {(p.marca || p.categoria) && <span className="ps-gris">{[p.marca, p.categoria].filter(Boolean).join(' · ')}</span>}
                    {p.codigo && <span className="ps-gris ps-codigo">Código: {p.codigo}</span>}
                  </td>

                  <td className="ps-celda-precios">
                    <div className="ps-precios">
                      {prs.map(pr => (
                        <span key={pr.id} className="ps-precio">
                          <span>Precio de venta · {pr.nombre}</span>
                          <strong>{pesos(pr.precioVenta)}</strong>
                        </span>
                      ))}
                    </div>
                  </td>

                  <td className="ps-celda-stock">
                    <div className="ps-stock">
                      <strong>{cantidad(p.stock)} {p.unidadBase}</strong>
                      <span className={`ps-estado ps-estado-${estado.clave}`}>{estado.texto}</span>
                    </div>
                    {envases && <span className="ps-gris">{envases}</span>}
                  </td>

                  {esDueno && (
                    <td className="ps-celda-costo">
                      {costo ? <><span className="ps-costo-etiqueta">Costo</span><strong>{costo.principal}</strong><span className="ps-gris">{costo.detalle}</span></> : <span className="ps-gris">Sin costo</span>}
                    </td>
                  )}

                  {esDueno && (
                    <td className="ps-celda-acciones">
                      <div className="ps-acciones">
                        <button type="button" className="ps-btn ps-btn-chico" onClick={() => abrir('editar', p)}>Editar</button>
                        <button type="button" className="ps-btn ps-btn-chico productos-btn-precio" onClick={() => abrir('precio', p)}>Subir precio</button>
                        <button type="button" className="ps-btn ps-btn-chico" onClick={() => abrir('stock', p)}>Sumar o corregir stock</button>
                        {modoFacil ? <>
                          <button type="button" className="ps-btn ps-btn-chico" onClick={() => elegirFoto(p)}>{p.imagen ? 'Cambiar foto' : 'Agregar foto'}</button>
                          <button type="button" className="ps-btn ps-btn-chico" onClick={() => abrir('codigos', p)}>Códigos de proveedor</button>
                          <button type="button" className="ps-btn ps-btn-chico ps-peligro" disabled={busy} onClick={() => eliminar(p)}>Eliminar producto</button>
                        </> : <div className="ps-menu">
                          <button type="button" className="ps-btn ps-btn-chico ps-btn-icono" aria-label={`Más acciones para ${nombreProducto(p)}`}
                            aria-expanded={menuDe === p.id} onClick={() => setMenuDe(m => (m === p.id ? null : p.id))}>
                            <MoreHorizontal size={18} aria-hidden="true" />
                          </button>
                          {menuDe === p.id && (
                            <div className="ps-menu-lista">
                              <button type="button" onClick={() => abrir('codigos', p)}>Códigos de proveedor</button>
                              <button type="button" onClick={() => { setMenuDe(null); elegirFoto(p); }}>{p.imagen ? 'Cambiar foto' : 'Agregar foto'}</button>
                              <button type="button" className="ps-peligro" disabled={busy} onClick={() => { setMenuDe(null); eliminar(p); }}>Eliminar producto</button>
                            </div>
                          )}
                        </div>}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}

            {!productos.length && (
              <tr>
                <td colSpan={esDueno ? 6 : 4} className="ps-vacio">
                  {resource.loading ? 'Cargando productos…'
                    : filtro === 'sinFoto' ? 'Todos los productos de esta búsqueda tienen foto.'
                      : filtro === 'sinStock' ? 'No hay productos sin stock en esta búsqueda.'
                        : 'No hay productos para mostrar.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <div className="ps-paginacion">
          <span>
            {total === 0
              ? '0 productos'
              : `${(paginaActual - 1) * POR_PAGINA + 1}–${Math.min(paginaActual * POR_PAGINA, total)} de ${total} productos`}
          </span>
          <div className="ps-paginacion-botones">
            <button type="button" className="ps-btn ps-btn-chico" disabled={resource.loading || paginaActual <= 1} onClick={() => setPagina(Math.max(1, paginaActual - 1))}>
              Anterior
            </button>
            <span>Página {paginaActual} de {totalPaginas}</span>
            <button type="button" className="ps-btn ps-btn-chico" disabled={resource.loading || paginaActual >= totalPaginas} onClick={() => setPagina(Math.min(totalPaginas, paginaActual + 1))}>
              Siguiente
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
