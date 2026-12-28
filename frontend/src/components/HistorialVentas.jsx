import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, ListFilter, Pencil, Printer, Receipt, RotateCcw, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import ClaveDueno from './ClaveDueno';
import { money } from './ComercioUI';
import { NOMBRE_MEDIO as MEDIOS, imprimirTicket, precioModificado, textoLinea, ticketDeVenta } from '../services/ticketVenta';
import { facturasDeVentas, useFacturacion, verComprobante } from '../services/facturacion';
// Ventanas de factura electrónica: se descargan recién cuando se usan.
const FacturarVenta = React.lazy(() => import('./FacturarVenta'));
const ComprobanteVista = React.lazy(() => import('./ComprobanteVista'));

const POR_PAGINA = 20;
const PERIODOS = { hoy: 'Hoy', ayer: 'Ayer', semana: 'Últimos 7 días', mes: 'Este mes', rango: 'Elegir fechas', todo: 'Todas' };

// Rango de fechas local (día completo) para cada período.
function rango(periodo, desde, hasta) {
  const inicio = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const fin = d => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
  const hoy = new Date();
  if (periodo === 'hoy') return [inicio(hoy), fin(hoy)];
  if (periodo === 'ayer') { const a = new Date(hoy); a.setDate(a.getDate() - 1); return [inicio(a), fin(a)]; }
  if (periodo === 'semana') { const a = new Date(hoy); a.setDate(a.getDate() - 6); return [inicio(a), fin(hoy)]; }
  if (periodo === 'mes') return [inicio(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), fin(hoy)];
  if (periodo === 'rango') return [desde ? inicio(`${desde}T00:00`) : null, hasta ? fin(`${hasta}T00:00`) : null];
  return [null, null];
}

const motivoAnulacion = v => (String(v.observaciones || '').match(/\[Anulada: ([^\]]*)\]/) || [])[1] || null;
const fechaHora = f => f ? new Date(f).toLocaleString('es-AR', { hourCycle: 'h23', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

export default function HistorialVentas({ usuario, esDueno, productos = [], version = 0, ventaInicial, onAnulada }) {
  const { modoFacil } = useAuth();
  const [periodo, setPeriodo] = useState('hoy');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [medio, setMedio] = useState('');
  const [estado, setEstado] = useState('');
  const [vendedor, setVendedor] = useState('');
  const [soloCambios, setSoloCambios] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState({ ventas: [], paginas: 1, totalRegistros: 0 });
  const [usuarios, setUsuarios] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [seleccion, setSeleccion] = useState(ventaInicial || null);
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [pidiendoClave, setPidiendoClave] = useState(false);
  const [devoluciones, setDevoluciones] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [recarga, setRecarga] = useState(0);

  useEffect(() => { if (ventaInicial) setSeleccion(ventaInicial); }, [ventaInicial]);

  // Factura electrónica de la venta abierta: undefined = cargando, null = sin factura.
  const facturacion = useFacturacion();
  const [factura, setFactura] = useState(undefined);
  const [facturando, setFacturando] = useState(false);
  const [viendoFactura, setViendoFactura] = useState(null);
  const [recargaFactura, setRecargaFactura] = useState(0);
  useEffect(() => {
    setFactura(undefined);
    if (!seleccion?.id || !(facturacion?.activa || facturacion?.tieneCertificado)) return;
    let vivo = true;
    facturasDeVentas([seleccion.id]).then(m => { if (vivo) setFactura(m[seleccion.id] || null); }).catch(() => { if (vivo) setFactura(null); });
    return () => { vivo = false; };
  }, [seleccion?.id, facturacion?.activa, facturacion?.tieneCertificado, recargaFactura]);

  useEffect(() => {
    if (!esDueno) return;
    apiFetch('/usuarios').then(r => setUsuarios(r.usuarios || [])).catch(() => setUsuarios([]));
  }, [esDueno]);

  useEffect(() => { setPagina(1); }, [periodo, desde, hasta, medio, estado, vendedor]);

  useEffect(() => {
    let cancelado = false;
    const [d, h] = rango(periodo, desde, hasta);
    const params = new URLSearchParams({ pagina: String(pagina), porPagina: String(POR_PAGINA) });
    if (d) params.set('desde', d.toISOString());
    if (h) params.set('hasta', h.toISOString());
    if (medio) params.set('medioPago', medio);
    if (estado) params.set('estado', estado);
    if (vendedor) params.set('usuarioId', vendedor);
    setCargando(true);
    apiFetch(`/ventas?${params}`)
      .then(r => { if (!cancelado) { setDatos({ ventas: r.ventas || [], paginas: r.paginas || 1, totalRegistros: r.totalRegistros ?? (r.ventas || []).length }); setError(''); } })
      .catch(e => { if (!cancelado) setError(e.message); })
      .finally(() => { if (!cancelado) setCargando(false); });
    return () => { cancelado = true; };
  }, [periodo, desde, hasta, medio, estado, vendedor, pagina, version, recarga]);

  const visibles = soloCambios
    ? datos.ventas.filter(v => v.estado === 'anulada' || (v.detalles || []).some(precioModificado))
    : datos.ventas;

  const totalPagina = visibles
    .filter(v => v.estado === 'confirmada')
    .reduce((s, v) => s + Number(v.total || 0), 0);

  const puedeAnular = v =>
    v?.estado === 'confirmada' && (esDueno || Number(v.usuarioId) === Number(usuario?.id));

  function abrir(v) {
    setSeleccion(v);
    setAnulando(false);
    setMotivo('');
    setDevoluciones({});
    setMensaje('');
  }

  // Líneas que necesitan indicar si vuelven cerradas o abiertas (productos con control de envases).
  const lineasEnvase = (seleccion?.detalles || []).map(d => {
    const p = productos.find(x => x.id === d.productoId);
    if (!p?.controlEnvases) return null;
    const pr = (p.presentaciones || []).find(x => x.id === d.presentacionId);
    return { d, permiteCerrado: !!pr?.requiereCerrado };
  }).filter(Boolean);

  // El vendedor necesita la clave del dueño también para sus propias ventas (lo controla el servidor).
  function confirmarAnulacion(e) {
    e.preventDefault();
    if (!motivo.trim()) { setError('Indicá el motivo de la anulación.'); return; }
    if (esDueno) anular(); else setPidiendoClave(true);
  }
  async function anular(autorizacion) {
    const estados = {};
    for (const { d, permiteCerrado } of lineasEnvase) estados[d.id] = permiteCerrado ? devoluciones[d.id] || 'abierto' : 'abierto';
    setCargando(true);
    try {
      const r = await apiFetch(`/ventas/${seleccion.id}/anular`, {
        method: 'POST',
        body: JSON.stringify({ motivo: motivo.trim(), devoluciones: estados, ...(autorizacion ? { permisos: [autorizacion.permiso] } : {}) })
      });
      setMensaje(r.mensaje || 'Venta anulada y stock devuelto.');
      setSeleccion({ ...seleccion, estado: 'anulada', anuladoPor: usuario?.nombre, fechaAnulacion: new Date().toISOString(), observaciones: `[Anulada: ${motivo.trim()}${autorizacion ? ` · autorizó ${autorizacion.autorizadoPor}` : ''}]` });
      setAnulando(false);
      setPidiendoClave(false);
      setError('');
      setRecarga(n => n + 1);
      if (onAnulada) await onAnulada();
    } catch (err) {
      if (autorizacion) throw err; // se muestra en la ventana de la clave
      setError(err.message);
    } finally {
      setCargando(false);
    }
  }

  const filtros = (
      <div className="hv-filtros">
        <label>
          Período
          <select aria-label="Período" value={periodo} onChange={e => setPeriodo(e.target.value)}>
            {Object.entries(PERIODOS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        {periodo === 'rango' && (
          <>
            <label>Desde<input type="date" aria-label="Desde" value={desde} onChange={e => setDesde(e.target.value)} /></label>
            <label>Hasta<input type="date" aria-label="Hasta" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
          </>
        )}
        <label>
          Medio
          <select aria-label="Filtrar por medio" value={medio} onChange={e => setMedio(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(MEDIOS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        <label>
          Estado
          <select aria-label="Filtrar por estado" value={estado} onChange={e => setEstado(e.target.value)}>
            <option value="">Todas</option>
            <option value="confirmada">Confirmadas</option>
            <option value="anulada">Anuladas</option>
          </select>
        </label>
        {esDueno && (
          <label>
            Vendedor
            <select aria-label="Filtrar por vendedor" value={vendedor} onChange={e => setVendedor(e.target.value)}>
              <option value="">Todos</option>
              {usuarios.map(u => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          </label>
        )}
        {esDueno && (
          <label className="hv-check">
            <input type="checkbox" checked={soloCambios} onChange={e => setSoloCambios(e.target.checked)} />
            Solo con cambios (anuladas o precio modificado)
          </label>
        )}
      </div>
  );

  return (
    <div className="hv">
      {/* En modo fácil los filtros están guardados; el botón dice qué se está viendo. */}
      {modoFacil
        ? <details className="hv-filtrar"><summary><ListFilter size={24} aria-hidden="true" /> Filtrar <span>{PERIODOS[periodo]}{medio || estado || vendedor || soloCambios ? ' y otros filtros' : ''}</span></summary>{filtros}</details>
        : filtros}

      {!esDueno && <p className="muted hv-nota">Ves únicamente las ventas que registraste vos.</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="hv-resumen">
        <span>{datos.totalRegistros} ventas{datos.paginas > 1 ? ` · página ${pagina} de ${datos.paginas}` : ''}</span>
        <span>Confirmado en esta página: <b>{money(totalPagina)}</b></span>
      </div>

      <div className="hv-lista" aria-busy={cargando}>
        {!visibles.length && !cargando && <p className="muted">No hay ventas para ese filtro.</p>}
        {visibles.map(v => {
          const cambios = (v.detalles || []).some(precioModificado);
          return (
            <button
              key={v.id}
              type="button"
              className={`hv-fila${v.estado === 'anulada' ? ' hv-anulada' : ''}${seleccion?.id === v.id ? ' hv-activa' : ''}`}
              onClick={() => abrir(v)}
              aria-label={`Venta ${v.id}`}
            >
              <b>#{v.id}</b>
              <span>{fechaHora(v.createdAt)}</span>
              <span className="hv-vendedor">{v.vendedor?.nombre || '—'}</span>
              <span>{MEDIOS[v.medioPago] || v.medioPago}{v.medioPago === 'mixto' && v.montoEfectivo != null && <small className="hv-mixto"> {money(v.montoEfectivo)} ef. + {money(v.montoTransferencia)} tr.</small>}</span>
              <span className="hv-marcas">
                {cambios && <em className="hv-marca hv-marca-precio"><Pencil size={11} /> Precio modificado</em>}
                {v.estado === 'anulada' && <em className="hv-marca hv-marca-anulada"><RotateCcw size={11} /> Anulada{v.anuladoPor ? ` por ${v.anuladoPor}` : ''}</em>}
              </span>
              <strong>{money(v.total)}</strong>
            </button>
          );
        })}
      </div>

      {datos.paginas > 1 && (
        <div className="hv-paginas">
          <button type="button" className="btn btn-secondary" disabled={pagina <= 1 || cargando} onClick={() => setPagina(p => p - 1)}><ChevronLeft size={16} /> Anterior</button>
          <span>Página {pagina} de {datos.paginas}</span>
          <button type="button" className="btn btn-secondary" disabled={pagina >= datos.paginas || cargando} onClick={() => setPagina(p => p + 1)}>Siguiente <ChevronRight size={16} /></button>
        </div>
      )}

      {seleccion && (
        <div className="hv-fondo" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setSeleccion(null); }}>
          <aside className="hv-detalle" role="dialog" aria-modal="true" aria-label={`Detalle de la venta ${seleccion.id}`}>
            <header>
              <div>
                <h3><Receipt size={18} /> Venta #{seleccion.id}</h3>
                <small>{new Date(seleccion.createdAt).toLocaleString('es-AR',{hourCycle:'h23'})} · {seleccion.vendedor?.nombre || '—'} · {MEDIOS[seleccion.medioPago] || seleccion.medioPago}{seleccion.medioPago === 'mixto' && seleccion.montoEfectivo != null && ` (${money(seleccion.montoEfectivo)} efectivo + ${money(seleccion.montoTransferencia)} transferencia)`}</small>
              </div>
              <button type="button" className="hv-cerrar" aria-label="Cerrar detalle" onClick={() => setSeleccion(null)}><X size={modoFacil ? 34 : 18} /></button>
            </header>

            {seleccion.estado === 'anulada' && (
              <div className="hv-aviso-anulada">
                <AlertTriangle size={16} />
                <div>
                  <b>Anulada{seleccion.anuladoPor ? ` por ${seleccion.anuladoPor}` : ''}</b>
                  {seleccion.fechaAnulacion && <small>{new Date(seleccion.fechaAnulacion).toLocaleString('es-AR',{hourCycle:'h23'})}</small>}
                  {motivoAnulacion(seleccion) && <small>Motivo: {motivoAnulacion(seleccion)}</small>}
                </div>
              </div>
            )}

            <ul className="hv-lineas">
              {(seleccion.detalles || []).map(d => (
                <li key={d.id}>
                  <div>
                    <strong>{d.nombreProducto}</strong>
                    <small>{textoLinea(d)}</small>
                    {d.descripcionPromocion && (
                      <small className={precioModificado(d) ? 'hv-manual' : 'hv-promo'}>{modoFacil ? d.descripcionPromocion.replace(/\(lista (\d+(?:\.\d+)?)\)/, (_, n) => `(lista ${money(n)})`) : d.descripcionPromocion}</small>
                    )}
                    {d.estadoDevolucion && <small className="muted">Devuelto {d.estadoDevolucion}</small>}
                  </div>
                  <b>{money(d.totalVenta)}</b>
                </li>
              ))}
            </ul>

            <dl className="hv-totales">
              <div><dt>Subtotal</dt><dd>{money(seleccion.subtotal)}</dd></div>
              <div><dt>Descuentos</dt><dd>{money(seleccion.descuento)}</dd></div>
              <div className="hv-total"><dt>Total</dt><dd>{money(seleccion.total)}</dd></div>
            </dl>

            <button type="button" className="btn btn-secondary hv-ticket" onClick={() => imprimirTicket(ticketDeVenta(seleccion, usuario?.forrajeria?.nombre))}>
              <Printer size={16} aria-hidden="true" /> Imprimir ticket
            </button>

            {factura && (
              <button type="button" className="hv-factura" onClick={async () => setViendoFactura(await verComprobante(factura.id))}>
                <Receipt size={16} /> {factura.nombre} {factura.numero} · Ver
              </button>
            )}
            {factura === null && facturacion?.activa && seleccion.estado !== 'anulada' && (
              <button type="button" className="hv-factura hv-factura-nueva" onClick={() => setFacturando(true)}>
                <Receipt size={16} /> Facturar esta venta
              </button>
            )}
            <React.Suspense fallback={null}>
              {facturando && (
                <FacturarVenta venta={{ id: seleccion.id, total: Number(seleccion.total) }} config={facturacion} esDueno={esDueno}
                  onCerrar={() => { setFacturando(false); setRecargaFactura(n => n + 1); }} />
              )}
              {viendoFactura && <ComprobanteVista comprobante={viendoFactura} onCerrar={() => setViendoFactura(null)} />}
            </React.Suspense>

            {mensaje && <p className="success" role="status">{mensaje}</p>}

            {puedeAnular(seleccion) && !anulando && (
              <button type="button" className="hv-anular" onClick={() => { setAnulando(true); setMensaje(''); }}>
                <RotateCcw size={16} /> Anular / devolver
              </button>
            )}

            {anulando && (
              <form className="hv-form-anular" onSubmit={confirmarAnulacion}>
                <label>
                  Motivo de la anulación
                  <textarea
                    aria-label="Motivo de la anulación"
                    required
                    maxLength={250}
                    value={motivo}
                    onChange={e => setMotivo(e.target.value)}
                    placeholder="Ej.: el cliente devolvió el producto"
                  />
                </label>

                {lineasEnvase.map(({ d, permiteCerrado }) => (
                  <label key={d.id} className="hv-devolucion">
                    {d.nombreProducto} · {d.nombrePresentacion}
                    {permiteCerrado ? (
                      <select
                        aria-label={`Devolución de ${d.nombreProducto} ${d.nombrePresentacion}`}
                        value={devoluciones[d.id] || 'abierto'}
                        onChange={e => setDevoluciones(x => ({ ...x, [d.id]: e.target.value }))}
                      >
                        <option value="abierto">Vuelve abierto</option>
                        <option value="cerrado">Vuelve cerrado</option>
                      </select>
                    ) : (
                      <small className="muted">Vuelve como contenido abierto</small>
                    )}
                  </label>
                ))}

                <p className="muted">
                  El stock se repone exactamente y la caja descuenta {money(seleccion.total)}.
                  {!esDueno && ' Hace falta la clave del dueño, y queda anotado que la pediste vos.'}
                </p>

                <div className="hv-form-botones">
                  <button type="button" className="btn btn-secondary" onClick={() => setAnulando(false)}>Cancelar</button>
                  <button type="submit" className="hv-anular" disabled={cargando || !motivo.trim()}>Confirmar anulación</button>
                </div>
              </form>
            )}
          </aside>
        </div>
      )}
      {pidiendoClave && (
        <ClaveDueno titulo={`Anular la venta #${seleccion.id}`} detalle={`Se devuelven ${money(seleccion.total)} y los productos vuelven al stock.`}
          accion="anular_venta" datos={{ ventaId: seleccion.id }} onAutorizado={anular} onCerrar={() => setPidiendoClave(false)} />
      )}
    </div>
  );
}
