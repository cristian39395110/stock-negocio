
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight, Banknote, Box, Calendar, CheckCircle2, Clock, Coins, CreditCard, History, LayoutGrid, List, Receipt,
  Maximize2, Minimize2, Minus, MoreHorizontal, NotebookPen, Pencil, Plus, Scale, ScanLine, ShoppingCart, Smartphone,
  Trash2, Wallet, Wifi, WifiOff, X
} from 'lucide-react';
import { nombreProducto, coincideProducto } from '../services/productoDescripcion';
import { useAuth } from '../context/AuthContext';
import { buscarEnCatalogo } from '../services/buscarCodigoBarras';
import { apiFetch } from '../services/api';
import {
  autorizarOffline,
  catalogoGuardado,
  guardarCatalogo,
  guardarVentaOffline,
  permisoVigente,
  sincronizarPendientes,
  pendientes,
  uuidVenta,
  actualizarClientesFiado,
  sumarFiadoLocal
} from '../services/offline';
import SelectorProductosVenta, { iconoCategoria } from '../components/SelectorProductosVenta';
import VentaFraccionada from '../components/VentaFraccionada';
import HistorialVentas from '../components/HistorialVentas';
import { useResource, Aviso, money, cantidad as formatoNumero } from '../components/ComercioUI';
import { useLectorCodigo } from '../services/lectorCodigo';
import CamaraEscaner from '../components/CamaraEscaner';
import EscaneoCelular from '../components/EscaneoCelular';
import { avisoError, avisoOk } from '../services/avisoEscaneo';
import VincularEscaner from '../components/VincularEscaner';
import CobroVenta from '../components/CobroVenta';
import SelectorClienteFiado, { fiadoBloqueado } from '../components/SelectorClienteFiado';
import ImagenProducto from '../components/ImagenProducto';
import { datosTransferencia, estadoMercadoPago } from '../services/cobros';
import { etiquetaUnidad, formatoCantidad, porImporte, precioLinea, sumarCantidades } from '../services/ventaFraccionada';
import { configBalanza, esPlu, leerEtiqueta } from '../services/balanza';
import ConfigBalanza from '../components/ConfigBalanza';
import { useFacturacion } from '../services/facturacion';
// La ventana de factura (con el generador de QR) se descarga recién cuando se usa: no agranda la app.
const FacturarVenta = React.lazy(() => import('../components/FacturarVenta'));
import '../styles/ventas.css';
import '../styles/comercio.css';

const MEDIOS = [
  ['efectivo', 'Efectivo'],
  ['transferencia', 'Transferencia'],
  ['debito', 'Débito'],
  ['credito', 'Crédito'],
  ['mercado_pago', 'Mercado Pago'],
  ['mixto', 'Efectivo + transferencia'],
  ['fiado', 'Fiado']
];

export default function VentasComercioPage() {
  const { usuario, esDueno, esSuperadmin } = useAuth();
  const puedeModificarPrecio = esDueno || esSuperadmin;
  const catalogo = useResource('/productos');
  // El historial se recarga al cambiar esta versión (después de vender o sincronizar).
  const [versionHistorial, setVersionHistorial] = useState(0);
  const history = { load: async () => setVersionHistorial(v => v + 1) };
  const [pestana, setPestana] = useState('vender');
  // Factura electrónica: si está activa, el aviso de venta aprobada ofrece "Facturar".
  const facturacion = useFacturacion();
  const [facturando, setFacturando] = useState(null);
  const [ventaAbrir, setVentaAbrir] = useState(null);
  const [ultimas, setUltimas] = useState([]);
  const [mostrarUltimas, setMostrarUltimas] = useState(false);

  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]);
  const [medio, setMedio] = useState('efectivo');
  const [descuento, setDescuento] = useState('0');
  // Pago mixto: el vendedor carga el efectivo; el resto va por transferencia.
  const [efectivoMixto, setEfectivoMixto] = useState('');
  // Fiado: cliente elegido (con su deuda de hoy). versionFiados recarga la lista después de fiar.
  const [clienteFiado, setClienteFiado] = useState(null);
  const [versionFiados, setVersionFiados] = useState(0);
  // El vendedor o el dueño autorizó fiar aunque pase el tope (o, sin internet, con el plazo vencido).
  const [autorizoFiado, setAutorizoFiado] = useState(false);
  // Resultado del cobro, mostrado junto al botón de confirmar: { titulo, total, detalle, fiado }.
  const [confirmacion, setConfirmacion] = useState(null);
  const [errorCobro, setErrorCobro] = useState('');
  // Carrito vacío (venta terminada o "Vaciar"): el próximo cliente no queda con el fiado del anterior.
  useEffect(() => {
    if (cart.length) return;
    setClienteFiado(null);
    setAutorizoFiado(false);
    setMedio(m => (m === 'fiado' ? 'efectivo' : m));
  }, [cart.length]);
  function elegirClienteFiado(c) {
    if (!c || c.id !== clienteFiado?.id) setAutorizoFiado(false);
    setClienteFiado(c);
  }
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [camera, setCamera] = useState(false);
  const [pair, setPair] = useState(false);
  const [mostrarCelular, setMostrarCelular] = useState(false);
  // Celular o tablet (pantalla táctil angosta): la cámara se abre en el modo escaneo a pantalla completa.
  const [esCelular, setEsCelular] = useState(() => window.matchMedia?.('(max-width: 1000px) and (pointer: coarse)').matches || false);
  const [escaneoMovil, setEscaneoMovil] = useState(false);
  const escaneoMovilRef = useRef(false);
  escaneoMovilRef.current = escaneoMovil;
  useEffect(() => {
    const consulta = window.matchMedia?.('(max-width: 1000px) and (pointer: coarse)');
    if (!consulta) return undefined;
    const cambio = () => setEsCelular(consulta.matches);
    consulta.addEventListener?.('change', cambio);
    return () => consulta.removeEventListener?.('change', cambio);
  }, []);
  const [online, setOnline] = useState(navigator.onLine);
  const [categoria, setCategoria] = useState('');
  const [orden, setOrden] = useState('nombre');
  const [vista, setVista] = useState('grilla');
  // Panel de venta fraccionada: { producto, presentacion, index? } (index = edición de una línea).
  const [fraccion, setFraccion] = useState(null);
  // Edición de precio manual de una línea: { index, valor }.
  const [precioEditado, setPrecioEditado] = useState(null);
  const [confirmarVaciar, setConfirmarVaciar] = useState(false);
  const [ahora, setAhora] = useState(() => new Date());
  // Modo caja rápida: el ticket ocupa el centro (ideal para escanear todo). Se recuerda por dispositivo.
  const [modoCaja, setModoCaja] = useState(() => {
    try { return localStorage.getItem('ventas.modoCaja') === '1'; } catch { return false; }
  });
  // Última línea agregada: se resalta y se muestra aunque la lista sea larga.
  const [resaltada, setResaltada] = useState(null);
  // Último producto agregado: en Caja rápida se muestra con su foto grande.
  const [ultimo, setUltimo] = useState(null);
  // Cobro en curso (transferencia o QR de Mercado Pago) antes de registrar la venta.
  const [cobro, setCobro] = useState(null);
  const [datosCobro, setDatosCobro] = useState({});
  const [mpCobros, setMpCobros] = useState({});

  useEffect(() => {
    let activo = true;
    datosTransferencia().then(d => { if (activo) setDatosCobro(d || {}); });
    estadoMercadoPago().then(e => { if (activo) setMpCobros(e || {}); });
    return () => { activo = false; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem('ventas.modoCaja', modoCaja ? '1' : '0'); } catch { /* sin almacenamiento */ }
  }, [modoCaja]);

  useEffect(() => {
    if (!resaltada) return undefined;
    // En el modo escaneo del celular la página no se mueve (el producto se muestra debajo de la cámara).
    if (!escaneoMovilRef.current) document.querySelector(`[data-linea="${resaltada}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const t = setTimeout(() => setResaltada(null), 1400);
    return () => clearTimeout(t);
  }, [resaltada]);

  const confirmed = useRef(false);
  const intento = useRef(null);
  const [permisoOffline, setPermisoOffline] = useState(() => permisoVigente(usuario));
  // Sin internet se vende con la última copia del catálogo guardada en este dispositivo.
  const copiaCatalogo = !catalogo.data?.productos ? catalogoGuardado(usuario) : null;
  const products = catalogo.data?.productos || copiaCatalogo?.productos || [];

  useEffect(() => {
    if (catalogo.data?.productos) guardarCatalogo(usuario, catalogo.data.productos);
  }, [catalogo.data, usuario]);

  // Con internet y caja abierta, el permiso de 48 h se pide solo y se renueva
  // cuando le quedan menos de 24 h. Si la caja está cerrada, no se emite.
  useEffect(() => {
    if (!online || !usuario) return;
    const vigente = permisoVigente(usuario);
    setPermisoOffline(vigente);
    const restante = vigente ? new Date(vigente.validoHasta).getTime() - Date.now() : 0;
    if (vigente && restante > 24 * 3600000) return;
    let cancelado = false;
    autorizarOffline(usuario)
      .then(() => { if (!cancelado) setPermisoOffline(permisoVigente(usuario)); })
      .catch(() => {});
    return () => { cancelado = true; };
  }, [online, usuario]);

  // Con internet se guarda la lista de clientes de fiado en el dispositivo: si se corta, se puede fiar igual.
  useEffect(() => {
    if (!online || !usuario) return;
    actualizarClientesFiado(usuario).catch(() => {});
  }, [online, usuario]);
  // Cuando la sincronización automática sube lo anotado sin internet, se refrescan stock, historial y fiados.
  useEffect(() => {
    const refrescar = () => { catalogo.load(); setVersionHistorial(v => v + 1); setVersionFiados(v => v + 1); };
    window.addEventListener('cuentaclara:sincronizado', refrescar);
    return () => window.removeEventListener('cuentaclara:sincronizado', refrescar);
  }, []);

  const body = {
    detalles: cart.map(i => ({
      productoId: i.producto.id,
      presentacionId: i.presentacion.id,
      cantidad: i.cantidad,
      // Solo se envía cuando el dueño fijó un precio para la línea.
      ...(i.precioManual ? { precioManual: i.precioManual } : {})
    })),
    medioPago: medio,
    descuento,
    // Solo en fiado: a quién se le fía (forma parte de la firma del intento de venta).
    ...(medio === 'fiado' && clienteFiado ? { clienteCuentaId: clienteFiado.id, ...(autorizoFiado ? { autorizarExceso: true } : {}) } : {})
  };

  const signature = JSON.stringify(body);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const reloj = setInterval(() => setAhora(new Date()), 30000);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      clearInterval(reloj);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setQuote(null);

    if (!cart.length || !online) {
      setQuoting(false);
      return;
    }

    setQuoting(true);
    const timer = setTimeout(() => {
      apiFetch('/ventas/cotizar', {
        method: 'POST',
        body: signature
      })
        .then(r => {
          if (!cancelled) {
            setQuote({ ...r.cotizacion, signature });
            setError('');
          }
        })
        .catch(e => {
          if (!cancelled) setError(e.message);
        })
        .finally(() => {
          if (!cancelled) setQuoting(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [signature, online]);

  // cantidad: 1 por defecto (comportamiento anterior); el panel fraccionado envía "0.400", etc.
  function add(producto, presentacion, cantidad = 1) {
    setError('');
    setErrorCobro('');
    setConfirmacion(null);
    setResaltada(`${producto.id}-${presentacion.id}`);
    setUltimo({ producto, presentacion });
    setCart(rows => {
      const match = rows.find(
        r => r.producto.id === producto.id &&
          r.presentacion.id === presentacion.id
      );
      if (!match) return [...rows, { producto, presentacion, cantidad }];
      const nueva = cantidad === 1 && !presentacion.permiteDecimal
        ? Number(match.cantidad) + 1
        : sumarCantidades(match.cantidad, cantidad) ?? Number(match.cantidad) + Number(cantidad);
      // Cambiar la cantidad invalida un precio manual anterior.
      return rows.map(r => r === match ? { ...r, cantidad: nueva, precioManual: null } : r);
    });
  }

  function cambiarCantidad(index, valor) {
    setCart(rows => rows.map((r, j) => j === index ? { ...r, cantidad: valor, precioManual: null } : r));
  }

  function pasoCantidad(index, delta) {
    setCart(rows => rows.map((r, j) => {
      if (j !== index) return r;
      const siguiente = Math.max(1, Math.round(Number(r.cantidad || 0)) + delta);
      return { ...r, cantidad: siguiente, precioManual: null };
    }));
  }

  function aplicarFraccion(cantidad) {
    if (!fraccion) return;
    if (fraccion.index !== undefined) {
      setCart(rows => rows.map((r, j) => j === fraccion.index ? { ...r, cantidad, precioManual: null } : r));
    } else {
      add(fraccion.producto, fraccion.presentacion, cantidad);
      if (modoCaja) setQ('');
      setMessage(`Agregado: ${nombreProducto(fraccion.producto)} · ${formatoCantidad(Number(cantidad) * Number(fraccion.presentacion.factor || 1), fraccion.producto.unidadBase)}`);
    }
    setFraccion(null);
  }

  function aplicarPrecioManual() {
    if (!precioEditado) return;
    const valor = String(precioEditado.valor || '').trim().replace(',', '.');
    if (valor && !(Number(valor) > 0)) {
      setError('El precio de la línea debe ser mayor que cero.');
      return;
    }
    setCart(rows => rows.map((r, j) => j === precioEditado.index ? { ...r, precioManual: valor || null } : r));
    setPrecioEditado(null);
    setError('');
  }

  // Stock que ya ocupan otras líneas del carrito para el mismo producto.
  function reservado(productoId, excepto) {
    return cart.reduce((s, r, j) =>
      j !== excepto && r.producto.id === productoId
        ? s + Number(r.cantidad || 0) * Number(r.presentacion.factor || 1)
        : s, 0);
  }

  function buscarPorCodigo(codigo) {
    const code = String(codigo || '').trim();
    const found = [];
    if (!code) return found;

    for (const p of products) {
      for (const pr of p.presentaciones || []) {
        if (
          (pr.codigos || []).some(c => String(c.codigo) === code) ||
          (pr.esBase && String(p.codigo || '') === code)
        ) {
          found.push({ p, pr });
        }
      }
    }
    return found;
  }

  // Lector USB, cámara, celular vinculado o código escrito a mano: todos llegan acá.
  // Devuelve true si agregó el producto.
  function scan(codigo) {
    const code = String(codigo || '').trim();
    if (!code) return false;
    const found = buscarPorCodigo(code);

    // Etiqueta impresa por la balanza (fiambre, verdura…): trae el número del producto y el peso o el importe.
    const etiqueta = !found.length ? leerEtiqueta(code, configBalanza(usuario)) : null;
    if (etiqueta) return agregarDeBalanza(code, etiqueta);

    if (!found.length) {
      setMessage('');
      setError(`El código ${code} no está cargado en ningún producto. Cargalo desde Productos.`);
      // Si está en el catálogo de productos, se dice cuál es: al cargarlo con ese código se completa solo.
      if ((esDueno || esSuperadmin) && /^\d{8,14}$/.test(code)) {
        buscarEnCatalogo(code).then(p => {
          if (p) setError(actual => String(actual || "").startsWith(`El código ${code} `) ? `El código ${code} no está cargado. Es «${p.nombre}»: cargalo en Productos → Alta rápida escaneándolo y se completa solo (nombre, marca y foto).` : actual);
        });
      }
      return false;
    }
    if (found.length > 1) {
      setMessage('');
      setError(`El código ${code} está en más de un producto (${found.map(x => nombreProducto(x.p)).join(', ')}). Elegilo de la lista.`);
      return false;
    }

    // La línea se resalta en el carrito: no hace falta un cartel que corra la pantalla.
    add(found[0].p, found[0].pr);
    setMessage('');
    return true;
  }

  // Producto de la etiqueta de balanza: el que tiene ese número (PLU) como código. Se agrega con el peso de la etiqueta.
  function agregarDeBalanza(code, etiqueta) {
    setMessage('');
    const encontrados = [];
    for (const p of products) {
      const prs = p.presentaciones || [];
      const coincide = prs.some(pr => (pr.codigos || []).some(c => esPlu(c.codigo, etiqueta.plu))) || esPlu(p.codigo, etiqueta.plu);
      // Siempre se vende la presentación base (1 kg): el peso de la etiqueta va en kilos.
      const base = prs.find(pr => pr.esBase && pr.activo !== false) || prs.find(pr => Number(pr.factor) === 1 && pr.activo !== false);
      if (coincide && base) encontrados.push({ p, pr: base });
    }
    if (!encontrados.length) {
      setError(`Etiqueta de balanza del producto N.º ${etiqueta.plu}: ningún producto tiene ese número. Cargalo en el producto como "Código de la balanza".`);
      return false;
    }
    if (encontrados.length > 1) {
      setError(`El número de balanza ${etiqueta.plu} está en más de un producto (${encontrados.map(x => nombreProducto(x.p)).join(', ')}).`);
      return false;
    }
    const { p, pr } = encontrados[0];
    if (!pr.permiteDecimal && !p.permiteDecimal) {
      setError(`${nombreProducto(p)} no se vende por peso: no se puede usar con la etiqueta de la balanza.`);
      return false;
    }
    let cantidad;
    if (etiqueta.gramos !== undefined) {
      cantidad = (etiqueta.gramos / 1000 / Number(pr.factor || 1)).toFixed(3);
    } else {
      const r = porImporte({ importe: etiqueta.importe.toFixed(2), factor: pr.factor, precioVenta: pr.precioVenta, stock: p.stock });
      if (r.error && !r.cantidad) { setError(`Etiqueta de balanza (${nombreProducto(p)}): ${r.error}`); return false; }
      cantidad = r.cantidad;
    }
    if (!(Number(cantidad) > 0)) { setError(`La etiqueta ${code} no trae peso.`); return false; }
    add(p, pr, cantidad);
    return true;
  }

  // Modo escaneo del celular: mismo escaneo, con pitido y vibración (distintos si el código no existe).
  function escanearCelular(codigo) {
    if (scan(codigo)) avisoOk(); else avisoError();
  }

  function abrirEscaneoMovil() {
    setError('');
    setMostrarCelular(false);
    setCamera(false);
    setPair(false);
    setEscaneoMovil(true);
  }

  function cobrarDesdeEscaneo() {
    setEscaneoMovil(false);
    setError('');
    // Al cerrar el modo escaneo, se baja hasta el medio de pago y "Confirmar venta".
    setTimeout(() => document.getElementById('vc-carrito')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  // cobro=true: el error se muestra junto al botón de confirmar (donde está mirando el vendedor).
  async function action(fn, cobro = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    if (cobro) setErrorCobro('');
    try {
      await fn();
    } catch (e) {
      if (cobro) setErrorCobro(e.message); else setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function sell() {
    if (confirmed.current) return;
    confirmed.current = true;

    try {
      await action(async () => {
        if (!online) {
          if (medio === 'fiado' && (!clienteFiado || fiadoBloqueado(clienteFiado, provisional, false, autorizoFiado))) throw new Error('Elegí a quién fiar (o autorizá el fiado) antes de guardar.');
          guardarVentaOffline(usuario, { ...body, ...pagoMixto });
          if (medio === 'fiado') {
            // La deuda guardada suma esta compra, para la próxima venta sin conexión.
            sumarFiadoLocal(usuario, clienteFiado.id, provisional);
            confirmar({ fiado: true, titulo: `Fiado aprobado a ${clienteFiado.nombre}`, total: provisional, detalle: `Sin internet: se suma a su cuenta solo, cuando vuelva la conexión. Ahora debe ${money(Number(clienteFiado.deuda || 0) + provisional)}.` });
          } else {
            confirmar({ titulo: 'Venta guardada', total: provisional, detalle: `${nombreMedio(medio)} · Sin internet: se sube sola cuando vuelva la conexión (pendientes: ${pendientes(usuario).length}).` });
          }
        } else {
          if (!quote || quote.signature !== signature) {
            throw new Error('Esperá la cotización actualizada.');
          }

          if (intento.current?.signature !== signature) {
            intento.current = {
              signature,
              uuid: uuidVenta()
            };
          }

          const r = await apiFetch('/ventas', {
            method: 'POST',
            body: JSON.stringify({
              ...body,
              ...pagoMixto,
              totalEsperado: quote.total,
              offlineUuid: intento.current.uuid
            })
          });

          // Aviso al lado del botón (no arriba de todo), igual para efectivo, fiado o cualquier medio.
          // La venta va en el aviso para poder facturarla con un toque (factura electrónica).
          confirmar({
            venta: r.venta?.id ? { id: r.venta.id, total: Number(r.venta.total) } : null,
            ...(medio === 'fiado' && clienteFiado
              ? { fiado: true, titulo: `Fiado aprobado a ${clienteFiado.nombre}`, total: Number(r.venta.total), detalle: `Ahora debe ${money(Number(clienteFiado.deuda || 0) + Number(r.venta.total || 0))}.` }
              : { titulo: 'Venta aprobada', total: Number(r.venta.total), detalle: medio === 'mixto' && pagoMixto.pagos ? `Efectivo ${money(pagoMixto.pagos.efectivo)} + transferencia ${money(pagoMixto.pagos.transferencia)}` : nombreMedio(medio) })
          });
          intento.current = null;
          if (medio === 'fiado') setVersionFiados(v => v + 1);
          await catalogo.load();
          await history.load();
        }

        setCart([]);
        setDescuento('0');
        setEfectivoMixto('');
        setPair(false);
        // Después de fiar, la caja queda lista para el próximo cliente: sin cliente elegido y en efectivo.
        if (medio === 'fiado') { setClienteFiado(null); setAutorizoFiado(false); setMedio('efectivo'); }
      }, true);
    } finally {
      confirmed.current = false;
    }
  }

  const nombreMedio = m => (MEDIOS.find(([v]) => v === m)?.[1] || m);
  // Aviso de venta aprobada junto al botón de confirmar. Se va solo, o al agregar otro producto.
  const relojConfirmacion = useRef(null);
  function confirmar(datos) {
    setMessage('');
    setErrorCobro('');
    setConfirmacion({ ...datos, id: Date.now() });
    clearTimeout(relojConfirmacion.current);
    relojConfirmacion.current = setTimeout(() => setConfirmacion(null), 9000);
    // En el celular el carrito puede estar fuera de la pantalla: se lleva al aviso.
    setTimeout(() => document.querySelector('.vc-confirmacion')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  }
  useEffect(() => () => clearTimeout(relojConfirmacion.current), []);

  // Últimas 5 ventas para el mostrador (el vendedor recibe solo las suyas).
  async function cargarUltimas() {
    setMostrarUltimas(m => !m);
    try {
      const r = await apiFetch('/ventas?pagina=1&porPagina=5');
      setUltimas(r.ventas || []);
    } catch (e) {
      setError(e.message);
    }
  }

  function verVenta(v) {
    setVentaAbrir(v);
    setPestana('historial');
    setMostrarUltimas(false);
  }

  function abrirCamara() {
    setCamera(true);
    setPair(false);
    setMostrarCelular(true);
  }

  function vincularCelular() {
    setPair(true);
    setCamera(false);
    setMostrarCelular(true);
  }

  const categorias = [...new Set(products.map(p => p.categoria).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));

  const visible = products
    .filter(p => coincideProducto(p, q))
    .filter(p => !categoria || p.categoria === categoria)
    .slice()
    .sort((a, b) =>
      orden === 'stock'
        ? Number(b.stock || 0) - Number(a.stock || 0)
        : nombreProducto(a).localeCompare(nombreProducto(b), 'es')
    )
    .slice(0, 40);

  const totalLinea = i =>
    i.precioManual
      ? Number(i.precioManual)
      : Number(precioLinea(i.presentacion.precioVenta, i.cantidad) ?? Number(i.presentacion.precioVenta) * Number(i.cantidad));

  const provisional = cart.reduce((sum, i) => sum + (Number.isFinite(totalLinea(i)) ? totalLinea(i) : 0), 0);

  const cantidadInvalida = cart.some(
    i => !Number.isFinite(Number(i.cantidad)) || Number(i.cantidad) <= 0
  );

  // Al elegir pago mixto, el cursor va directo al monto en efectivo.
  useEffect(() => {
    if (medio !== 'mixto') return;
    const id = requestAnimationFrame(() => document.querySelector('.vc-mixto input')?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [medio]);

  // Pago mixto en centavos: efectivo que carga el vendedor + transferencia por el resto.
  const totalCentavos = Math.round(Number(quote?.total ?? provisional) * 100);
  const efectivoCentavos = Math.round(Number(String(efectivoMixto).trim().replace(',', '.')) * 100);
  const transferenciaCentavos = totalCentavos - efectivoCentavos;
  const mixtoValido = efectivoMixto.trim() !== '' && Number.isFinite(efectivoCentavos) && efectivoCentavos > 0 && transferenciaCentavos > 0;
  const pagoMixto = medio === 'mixto' && mixtoValido
    ? { pagos: { efectivo: (efectivoCentavos / 100).toFixed(2), transferencia: (transferenciaCentavos / 100).toFixed(2) } }
    : {};

  const puedeConfirmar =
    !busy &&
    cart.length > 0 &&
    !(online && (quoting || !quote || quote.signature !== signature)) &&
    !cantidadInvalida &&
    (medio !== 'mixto' || mixtoValido) &&
    (medio !== 'fiado' || (!!clienteFiado && !fiadoBloqueado(clienteFiado, quote?.total ?? provisional, online, autorizoFiado)));

  // F12 confirma la venta (mismo control que el botón).
  const confirmarRef = useRef(() => {});
  // Transferencia, pago mixto y QR de Mercado Pago pasan primero por la ventana de cobro.
  function iniciarCobro() {
    if (!puedeConfirmar || cobro) return;
    const total = Number(quote?.total ?? provisional);
    if (medio === 'transferencia') { setCobro({ tipo: 'transferencia', monto: total }); return; }
    if (medio === 'mixto') { setCobro({ tipo: 'transferencia', monto: transferenciaCentavos / 100 }); return; }
    if (medio === 'mercado_pago' && online && mpCobros.vinculado) { setCobro({ tipo: 'mercado_pago', monto: total }); return; }
    sell();
  }
  confirmarRef.current = () => { if (puedeConfirmar) iniciarCobro(); };
  useEffect(() => {
    const tecla = e => {
      if (e.key === 'F12') {
        e.preventDefault();
        confirmarRef.current();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  // Lector USB activo en toda la pestaña Vender: no hace falta hacer clic en ningún campo.
  // Con la ventana de cobro abierta el lector no agrega productos (no cambia el total a mitad del pago).
  useLectorCodigo(scan, pestana === 'vender' && !cobro);

  // El carrito ocupa solo el espacio visible debajo de su borde superior:
  // así "Confirmar venta" nunca queda fuera de la pantalla, haya avisos arriba o no.
  const carritoRef = useRef(null);
  useEffect(() => {
    const ajustarAltoCarrito = () => {
      const el = carritoRef.current;
      if (!el) return;
      if (window.innerWidth <= 1000) { el.style.maxHeight = ''; return; }
      const arriba = Math.max(el.getBoundingClientRect().top, 10);
      el.style.maxHeight = `${Math.max(320, window.innerHeight - arriba - 10)}px`;
    };
    ajustarAltoCarrito();
    window.addEventListener('scroll', ajustarAltoCarrito, { passive: true });
    window.addEventListener('resize', ajustarAltoCarrito);
    return () => {
      window.removeEventListener('scroll', ajustarAltoCarrito);
      window.removeEventListener('resize', ajustarAltoCarrito);
    };
  });

  // Impacto en inventario por producto (unidad base).
  const impacto = [];
  for (const i of cart) {
    const base = Number(i.cantidad || 0) * Number(i.presentacion.factor || 1);
    if (!(base > 0)) continue;
    const previo = impacto.find(x => x.producto.id === i.producto.id);
    if (previo) previo.base += base;
    else impacto.push({ producto: i.producto, base });
  }

  const iconoMedio = { efectivo: Banknote, transferencia: ArrowLeftRight, mercado_pago: Wallet, mixto: Coins, fiado: NotebookPen };


  // ---- Partes de la pantalla (se reutilizan en la vista con productos y en caja rápida) ----

  const resultadosCaja = modoCaja && q.trim()
    ? products.filter(p => coincideProducto(p, q.trim())).slice(0, 8)
    : [];

  function enterBusqueda(e) {
    if (e.key === 'Escape') { setQ(''); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const texto = q.trim();
    if (!texto) return;
    // Código escrito a mano + Enter: se agrega directo (o avisa si no existe).
    if (buscarPorCodigo(texto).length || /^\d{4,}$/.test(texto)) { scan(texto); setQ(''); }
  }

  const barraBusqueda = (
    <>
      <div className="venta-busqueda-escaneo vc-busqueda">
        <div className="venta-busqueda-producto">
          <label htmlFor="venta-buscar-producto" className="vc-oculto">Buscar producto</label>
          <ScanLine size={18} className="vc-busqueda-icono" aria-hidden="true" />
          <input
            id="venta-buscar-producto"
            aria-label="Buscar por nombre"
            autoFocus
            autoComplete="off"
            placeholder="Escaneá o buscá por nombre o código…"
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={enterBusqueda}
          />
        </div>

        {esCelular ? (
          <button type="button" className="btn btn-secondary venta-boton-celular" onClick={abrirEscaneoMovil}>
            <ScanLine size={16} /> Escanear
          </button>
        ) : (
        <button
          type="button"
          className="btn btn-secondary venta-boton-celular"
          aria-expanded={mostrarCelular}
          onClick={() => {
            if (mostrarCelular) {
              setMostrarCelular(false);
              setCamera(false);
              setPair(false);
            } else {
              setMostrarCelular(true);
            }
          }}
        >
          <Smartphone size={16} /> Celular
          <span>{mostrarCelular ? ' ▲' : ' ▼'}</span>
        </button>
        )}

        <button
          type="button"
          className={`btn btn-secondary vc-boton-modo${modoCaja ? ' activo' : ''}`}
          aria-pressed={modoCaja}
          title={modoCaja ? 'Volver a la vista con tarjetas de productos' : 'Ticket grande en el centro, ideal para escanear todo'}
          onClick={() => setModoCaja(m => !m)}
        >
          {modoCaja ? <><Minimize2 size={16} /> Ver productos</> : <><Maximize2 size={16} /> Caja rápida</>}
        </button>
      </div>
      <small className="vc-ayuda-lector">
        El lector USB funciona sin hacer clic. También podés escribir el código y apretar Enter.
      </small>
    </>
  );

  const panelCelular = mostrarCelular && (
    <div className="venta-opciones-celular">
      <p>
        Elegí cómo querés utilizar el celular para escanear.
      </p>

      <div className="venta-opciones-celular-botones">
        <button
          type="button"
          className={'btn btn-secondary ' + (camera ? 'venta-opcion-activa' : '')}
          onClick={abrirCamara}
        >
          📷 Usar cámara de este dispositivo
        </button>

        <button
          type="button"
          className={'btn btn-secondary ' + (pair ? 'venta-opcion-activa' : '')}
          onClick={vincularCelular}
        >
          📲 Vincular otro celular como lector
        </button>
      </div>

      {camera && (
        <div className="venta-escaner-contenido">
          <CamaraEscaner onCodigo={scan} onCerrar={() => setCamera(false)} />
        </div>
      )}

      {pair && (
        <div className="venta-escaner-contenido">
          <VincularEscaner onCodigo={scan} onCerrar={() => setPair(false)} />
        </div>
      )}
    </div>
  );

  const tituloCarrito = (
    <div className="vc-carrito-titulo">
      <h2><ShoppingCart size={22} /> {modoCaja ? 'Ticket' : 'Carrito de venta'} <span className="vc-contador">{cart.length}</span></h2>
      {cart.length > 0 && (
        confirmarVaciar ? (
          <span className="vc-vaciar-confirmar">
            ¿Vaciar?
            <button type="button" className="btn btn-secondary" onClick={() => { setCart([]); setConfirmarVaciar(false); }}>Sí</button>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmarVaciar(false)}>No</button>
          </span>
        ) : (
          <button type="button" className="vc-vaciar" onClick={() => setConfirmarVaciar(true)}>
            <Trash2 size={15} /> Vaciar
          </button>
        )
      )}
    </div>
  );

  const lineasCarrito = !cart.length ? (
    <p className="muted vc-vacio">
      {modoCaja ? 'Escaneá un producto o escribí su nombre arriba para empezar.' : 'Agregá productos para comenzar.'}
    </p>
  ) : (
    <div className="vc-tabla">
      {modoCaja && (
        <div className="vc-linea vc-linea-cabecera" aria-hidden="true">
          <span /><span>Producto</span><span>Cantidad</span><span>Precio</span><span>Subtotal</span><span />
        </div>
      )}
      {cart.map((i, index) => {
        const detail = quote?.detalles.find(
          d =>
            d.productoId === i.producto.id &&
            d.presentacionId === i.presentacion.id
        );
        const fraccionable = i.presentacion.permiteDecimal === true;
        const unidadBase = i.producto.unidadBase || i.producto.unidadVenta;
        const factor = Number(i.presentacion.factor || 1);
        const base = Number(i.cantidad || 0) * factor;
        const precioBase = Number(i.presentacion.precioVenta) / factor;
        const total = detail?.total ?? totalLinea(i);
        const editandoPrecio = precioEditado?.index === index;
        const clave = `${i.producto.id}-${i.presentacion.id}`;
        // Precio de lista tachado cuando una promoción baja el total de la línea.
        const lista = Number(detail?.totalLista);
        const conPromo = !i.precioManual && Number.isFinite(lista) && detail?.total != null && lista - Number(detail.total) > 0.004;
        // Renglón en 3 filas cuando el detalle es largo (por peso, promo o precio cambiado): el detalle usa todo el ancho.
        const larga = fraccionable || !!detail?.promocion || conPromo || !!i.precioManual;

        return (
          <div
            className={`vc-linea${larga ? ' vc-linea-larga' : ''}${i.precioManual ? ' vc-linea-manual' : ''}${resaltada === clave ? ' vc-linea-nueva' : ''}`}
            key={clave}
            data-linea={clave}
          >
            <ImagenProducto
              src={i.producto.imagen}
              className="vc-linea-foto"
              alternativa={<span className="vc-linea-foto vc-linea-foto-vacia" aria-hidden="true" />}
            />
            <strong className="vc-linea-producto">{nombreProducto(i.producto)}</strong>
            <div className="vc-linea-detalle">
              <small className={fraccionable ? '' : 'vc-detalle-corto'}>
                {fraccionable
                  ? `${i.presentacion.nombre} · ${formatoCantidad(base, unidadBase)} × ${money(precioBase)}/${etiquetaUnidad(unidadBase)} = ${money(precioLinea(i.presentacion.precioVenta, i.cantidad))}`
                  : modoCaja ? i.presentacion.nombre : `${money(i.presentacion.precioVenta)} c/u · ${i.presentacion.nombre}`}
              </small>
              {detail?.promocion && <small className="success vc-linea-promo">🏷 {detail.promocion}</small>}
              {i.precioManual && <small className="vc-manual">Precio modificado (lista {money(detail?.totalLista ?? precioLinea(i.presentacion.precioVenta, i.cantidad))})</small>}
            </div>

            <div className="vc-linea-cantidad">
              {!fraccionable && (
                <button type="button" aria-label={`Restar ${nombreProducto(i.producto)}`} onClick={() => pasoCantidad(index, -1)} disabled={Number(i.cantidad) <= 1}><Minus size={14} /></button>
              )}
              <input
                className={fraccionable ? 'vc-cant-decimal' : ''}
                aria-label={`Cantidad de ${nombreProducto(i.producto)} ${i.presentacion.nombre}`}
                type="number"
                min={fraccionable ? '0.001' : '1'}
                step={fraccionable ? '0.001' : '1'}
                value={i.cantidad}
                onChange={e => cambiarCantidad(index, e.target.value)}
              />
              {!fraccionable && (
                <button type="button" aria-label={`Sumar ${nombreProducto(i.producto)}`} onClick={() => pasoCantidad(index, 1)}><Plus size={14} /></button>
              )}
              {fraccionable && (
                <button
                  type="button"
                  className="vc-fraccion"
                  aria-label={`Editar gramos o importe de ${nombreProducto(i.producto)}`}
                  title="Editar por peso o por importe"
                  onClick={() => setFraccion({ producto: i.producto, presentacion: i.presentacion, index })}
                >
                  <Scale size={14} />
                </button>
              )}
            </div>

            <span className="vc-linea-unitario">
              {fraccionable ? `${money(precioBase)}/${etiquetaUnidad(unidadBase)}` : money(i.presentacion.precioVenta)}
            </span>

            <div className="vc-linea-total">
              {editandoPrecio ? (
                <span className="vc-precio-edicion">
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    autoFocus
                    aria-label={`Precio de la línea ${nombreProducto(i.producto)}`}
                    value={precioEditado.valor}
                    onChange={e => setPrecioEditado({ index, valor: e.target.value })}
                    onKeyDown={e => {
                      if (e.key === 'Enter') aplicarPrecioManual();
                      if (e.key === 'Escape') setPrecioEditado(null);
                    }}
                  />
                  <button type="button" aria-label="Aplicar precio" onClick={aplicarPrecioManual}><CheckCircle2 size={15} /></button>
                </span>
              ) : (
                <>
                  {conPromo && <s className="vc-precio-lista" aria-label={`Precio de lista ${money(lista)}`}>{money(lista)}</s>}
                  <strong>{money(total)}</strong>
                </>
              )}
              {puedeModificarPrecio && !editandoPrecio && (
                <button
                  type="button"
                  className="vc-icono"
                  aria-label={`Modificar precio de ${nombreProducto(i.producto)}`}
                  title="Cobrar otro precio en esta venta (no cambia el catálogo)"
                  onClick={() => setPrecioEditado({ index, valor: i.precioManual || String(total ?? '') })}
                >
                  <Pencil size={13} />
                </button>
              )}
              {i.precioManual && !editandoPrecio && (
                <button
                  type="button"
                  className="vc-icono"
                  aria-label={`Quitar precio modificado de ${nombreProducto(i.producto)}`}
                  title="Volver al precio de lista"
                  onClick={() => setCart(rows => rows.map((r, j) => j === index ? { ...r, precioManual: null } : r))}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <button
              type="button"
              title="Quitar producto"
              aria-label={`Quitar ${nombreProducto(i.producto)}`}
              className="vc-quitar"
              onClick={() => setCart(rows => rows.filter((_, j) => j !== index))}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );

  const faltantes = impacto.filter(x => Number(x.producto.stock || 0) - x.base < 0).length;

  const resumenCobro = (
    <>
      {/* Caja rápida: foto grande del último producto escaneado, para ver que entró el correcto. */}
      {modoCaja && ultimo && cart.some(r => r.producto.id === ultimo.producto.id && r.presentacion.id === ultimo.presentacion.id) && (
        <div className="vc-ultimo" aria-live="polite">
          <ImagenProducto
            src={ultimo.producto.imagen}
            className="vc-ultimo-foto"
            alternativa={<span className="vc-ultimo-foto vc-ultimo-sin-foto" aria-hidden="true"><Box size={34} /></span>}
          />
          <div>
            <small>Último escaneado</small>
            <strong>{nombreProducto(ultimo.producto)}</strong>
            <span>{ultimo.presentacion.nombre} · {money(ultimo.presentacion.precioVenta)}</span>
          </div>
        </div>
      )}
      {quote?.combos?.length > 0 && (
        <div className="vc-combos" role="status">
          {quote.combos.map(c => (
            <span key={c.id}>
              🎁 <b>{c.nombre}</b>{c.veces > 1 ? ` ×${c.veces}` : ''} aplicado · el cliente ahorra <b>{money(c.ahorro)}</b>
            </span>
          ))}
        </div>
      )}

      {/* Plegado: no le quita lugar a la lista. Si falta stock, se avisa en el título. */}
      {impacto.length > 0 && (
        <details className="vc-impacto">
          <summary>
            <Box size={16} aria-hidden="true" /> Impacto en inventario
            {faltantes > 0 && <b className="vc-impacto-falta"> · {faltantes} sin stock suficiente</b>}
          </summary>
          <div>
            {impacto.map(x => {
              const unidadBase = x.producto.unidadBase || x.producto.unidadVenta;
              const queda = Number(x.producto.stock || 0) - x.base;
              return (
                <small key={x.producto.id} className={queda < 0 ? 'vc-impacto-falta' : ''}>
                  {nombreProducto(x.producto)}: <b>−{formatoNumero(x.base)} {unidadBase}</b>
                  {' '}(quedan {formatoNumero(Math.max(queda, 0))} {unidadBase}){queda < 0 ? ' · stock insuficiente' : ''}
                </small>
              );
            })}
          </div>
        </details>
      )}

      <div className="vc-totales">
        <div><span>Subtotal</span><strong>{money(quote?.subtotal ?? provisional)}</strong></div>
        <div title="Se aplica la mejor promoción de cada línea, sin acumularlas.">
          <span>Descuentos y promociones</span><strong>{money(quote?.descuento || 0)}</strong>
        </div>
        {esDueno && (
          <label className="vc-descuento">
            Descuento adicional autorizado
            <input
              type="number"
              min="0"
              step="0.01"
              value={descuento}
              onChange={e => setDescuento(e.target.value)}
            />
          </label>
        )}
      </div>

      <div className="vc-medios">
        <span className="vc-medios-titulo">Medio de pago</span>
        <div className="vc-medios-botones">
          {MEDIOS.filter(([v]) => iconoMedio[v]).map(([v, t]) => {
            const Icono = iconoMedio[v];
            return (
              <button
                type="button"
                key={v}
                className={medio === v ? 'activo' : ''}
                aria-pressed={medio === v}
                onClick={() => setMedio(v)}
              >
                <Icono size={18} /> {v === 'mixto' ? 'Mixto' : t}
              </button>
            );
          })}
          <label className={`vc-medio-otro${['debito', 'credito'].includes(medio) ? ' activo' : ''}`}>
            <CreditCard size={18} aria-hidden="true" />
            <span className="vc-oculto">Medio de pago</span>
            <select
              aria-label="Medio de pago"
              value={medio}
              onChange={e => setMedio(e.target.value)}
            >
              {MEDIOS.map(([v, t]) => (
                <option value={v} key={v}>{t}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Total y confirmación fijos al pie del carrito: siempre visibles. */}
      <div className="vc-cierre">
        {/* Resultado del cobro junto al botón: donde está mirando el vendedor. */}
        {confirmacion && (
          <div key={confirmacion.id} className={`vc-confirmacion${confirmacion.fiado ? ' vc-confirmacion-fiado' : ''}`} role="status" aria-live="assertive">
            <CheckCircle2 size={30} aria-hidden="true" />
            <div>
              <strong>{confirmacion.titulo}</strong>
              <b>{money(confirmacion.total)}</b>
              {confirmacion.detalle && <small>{confirmacion.detalle}</small>}
              {facturacion?.activa && confirmacion.venta && (
                <button type="button" className="vc-facturar" onClick={() => { clearTimeout(relojConfirmacion.current); setFacturando(confirmacion.venta); }}>
                  <Receipt size={15} aria-hidden="true" /> Facturar
                </button>
              )}
            </div>
            <button type="button" aria-label="Cerrar aviso" onClick={() => setConfirmacion(null)}><X size={16} /></button>
          </div>
        )}
        {facturando && (
          <React.Suspense fallback={null}>
            <FacturarVenta
              venta={facturando}
              config={facturacion}
              esDueno={esDueno || esSuperadmin}
              onCerrar={() => { setFacturando(null); setConfirmacion(null); }}
            />
          </React.Suspense>
        )}
        {errorCobro && <p className="vc-error-cobro" role="alert">{errorCobro}</p>}
        {/* Pago mixto dentro del pie fijo: siempre a la vista junto al total. */}
        {medio === 'mixto' && (
          <div className="vc-mixto">
            <label>
              <span><Banknote size={16} /> Efectivo</span>
              <input
                aria-label="Monto en efectivo"
                inputMode="decimal"
                placeholder="0"
                value={efectivoMixto}
                onChange={e => setEfectivoMixto(e.target.value)}
              />
            </label>
            <div className="vc-mixto-resto">
              <span><ArrowLeftRight size={16} /> Transferencia</span>
              <strong aria-label="Monto por transferencia">
                {efectivoMixto.trim() && Number.isFinite(transferenciaCentavos) ? money(Math.max(0, transferenciaCentavos) / 100) : '—'}
              </strong>
            </div>
            {efectivoMixto.trim() !== '' && !mixtoValido && cart.length > 0 && (
              <small className="vc-mixto-error" role="alert">
                El efectivo tiene que ser mayor a $0 y menor que el total ({money(totalCentavos / 100)}).
              </small>
            )}
          </div>
        )}
        {medio === 'fiado' && (
          <SelectorClienteFiado
            usuario={usuario}
            cliente={clienteFiado}
            onCambiar={elegirClienteFiado}
            autorizado={autorizoFiado}
            onAutorizar={setAutorizoFiado}
            total={quote?.total ?? provisional}
            online={online}
            version={versionFiados}
          />
        )}
        <div className="sale-total vc-total">
          <span>{medio === 'fiado' ? 'Total fiado' : 'Total a cobrar'}{!online ? ' provisional' : ''}</span>
          <strong className="stat">
            {money(quote?.total ?? provisional)}
          </strong>
        </div>

        <button
          type="button"
          className="btn btn-primary vc-confirmar"
          disabled={!puedeConfirmar}
          onClick={iniciarCobro}
        >
          <CheckCircle2 size={20} aria-hidden="true" />
          {busy
            ? 'Guardando…'
            : medio === 'fiado'
              ? (clienteFiado ? `Fiar a ${clienteFiado.nombre.split(' ')[0]}` : 'Elegí a quién fiar')
              : online
                ? 'Confirmar venta'
                : 'Guardar venta offline'}
          <span aria-hidden="true" className="vc-atajo"> (F12)</span>
        </button>
      </div>
    </>
  );


  return (
    <div className="ventas-pagina vc">
      <header className="vc-cabecera">
        <h1><ShoppingCart size={26} /> Venta en Caja</h1>

        <div className="vc-pestanas" role="tablist" aria-label="Secciones de ventas">
          <button type="button" role="tab" aria-selected={pestana === 'vender'} className={pestana === 'vender' ? 'activa' : ''} onClick={() => { setMessage(''); setPestana('vender'); }}>
            <ShoppingCart size={16} /> Vender {cart.length > 0 && <span className="vc-contador">{cart.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={pestana === 'historial'} className={pestana === 'historial' ? 'activa' : ''} onClick={() => { setVentaAbrir(null); setMessage(''); setPestana('historial'); }}>
            <History size={16} /> Historial
          </button>
        </div>

        <div className="vc-cabecera-datos">
          <div className="vc-ultimas">
            <button type="button" aria-expanded={mostrarUltimas} onClick={cargarUltimas}>
              <Receipt size={15} /> Últimas ventas
            </button>
            {mostrarUltimas && (
              <div className="vc-ultimas-menu" role="menu">
                {!ultimas.length && <small className="muted">Todavía no hay ventas.</small>}
                {ultimas.map(v => (
                  <button key={v.id} type="button" role="menuitem" onClick={() => verVenta(v)}>
                    <b>#{v.id}</b>
                    <span>{new Date(v.createdAt).toLocaleTimeString('es-AR', { hourCycle: 'h23',  hour: '2-digit', minute: '2-digit' })}</span>
                    <span className={v.estado === 'anulada' ? 'vc-ultima-anulada' : ''}>{v.estado === 'anulada' ? 'Anulada' : money(v.total)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <span><Calendar size={15} /> {ahora.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
          <span><Clock size={15} /> {ahora.toLocaleTimeString('es-AR', { hourCycle: 'h23',  hour: '2-digit', minute: '2-digit' })}</span>
          <span className={online ? 'vc-online' : 'vc-offline'}>
            {online ? <Wifi size={15} /> : <WifiOff size={15} />} {online ? 'Online' : 'Sin conexión'}
          </span>
          <span
            className={permisoOffline ? 'vc-permiso-ok' : 'vc-permiso-no'}
            title="Hasta cuándo se puede vender sin internet en este dispositivo"
          >
            <WifiOff size={15} />
            {permisoOffline
              ? `Sin internet hasta ${new Date(permisoOffline.validoHasta).toLocaleString('es-AR', { hourCycle: 'h23', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
              : 'Sin internet: abrí la caja con conexión'}
          </span>
        </div>
      </header>

      <Aviso
        error={error || catalogo.error}
        mensaje={message}
      />

      {pestana === 'vender' && (
      <>
      <div className="vc-barra-caja">
        <span className="muted">Para registrar ventas necesitás una caja abierta.</span>
        <Link className="btn btn-secondary" to="/caja">Ir a Caja</Link>
        <details className="venta-opciones-extra">
          <summary>Más opciones · Ventas sin internet · Balanza</summary>
          <div className="toolbar">
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary"
              onClick={() =>
                action(async () => {
                  const hasta = await autorizarOffline(usuario);
                  setPermisoOffline(permisoVigente(usuario));
                  setMessage(
                    `Autorización offline hasta ${new Date(hasta).toLocaleString('es-AR',{hourCycle:'h23'})}`
                  );
                })
              }
            >
              Autorizar ventas offline
            </button>

            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary"
              onClick={() =>
                action(async () => {
                  const n = await sincronizarPendientes(usuario);
                  setMessage(`${n} ventas sincronizadas.`);
                  await catalogo.load();
                  await history.load();
                })
              }
            >
              Sincronizar pendientes
            </button>
          </div>
          <ConfigBalanza usuario={usuario} />
        </details>
      </div>

      {!online && (
        <p className="notice">
          Sin conexión. Los precios y promociones se verificarán
          al sincronizar. La autorización debe seguir vigente.
          Sincronizá antes de cerrar el turno; si se cierra
          desde otro dispositivo, las ventas se conservarán pendientes.
          {copiaCatalogo && ` Usando el catálogo guardado el ${new Date(copiaCatalogo.guardadoEl).toLocaleString('es-AR',{hourCycle:'h23'})}: el stock real se controla al sincronizar.`}
        </p>
      )}

      <div className={`sale-layout vc-layout${modoCaja ? ' vc-modo-caja' : ''}`}>
        <section className={modoCaja ? 'panel vc-ticket' : 'panel venta-panel-productos vc-productos'}>
          {barraBusqueda}
          {panelCelular}

          {modoCaja ? (
            <>
              {q.trim() && (
                <div className="vc-resultados">
                  {resultadosCaja.length ? (
                    <SelectorProductosVenta
                      productos={resultadosCaja}
                      onAgregar={(producto, presentacion) => { add(producto, presentacion); setQ(''); }}
                      onFraccionar={(producto, presentacion) => setFraccion({ producto, presentacion })}
                      vista="lista"
                    />
                  ) : (
                    <p className="muted">No hay productos que coincidan con “{q.trim()}”.</p>
                  )}
                </div>
              )}
              {tituloCarrito}
              {lineasCarrito}
            </>
          ) : (
            <>
              <div className="vc-categorias" role="group" aria-label="Categorías">
                <button
                  type="button"
                  className={!categoria ? 'activa' : ''}
                  aria-pressed={!categoria}
                  onClick={() => setCategoria('')}
                >
                  <LayoutGrid size={20} /> Todos
                </button>
                {categorias.slice(0, 8).map(c => {
                  const Icono = iconoCategoria(c);
                  return (
                    <button
                      type="button"
                      key={c}
                      className={categoria === c ? 'activa' : ''}
                      aria-pressed={categoria === c}
                      onClick={() => setCategoria(c)}
                    >
                      <Icono size={20} /> {c}
                    </button>
                  );
                })}
                {categorias.length > 8 && (
                  <label className="vc-categoria-mas">
                    <MoreHorizontal size={20} />
                    <select
                      aria-label="Otras categorías"
                      value={categorias.slice(8).includes(categoria) ? categoria : ''}
                      onChange={e => setCategoria(e.target.value)}
                    >
                      <option value="">Otros</option>
                      {categorias.slice(8).map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                )}
              </div>

              <div className="vc-productos-titulo">
                <h2>Productos</h2>
                <label>
                  Ordenar:
                  <select value={orden} onChange={e => setOrden(e.target.value)} aria-label="Ordenar productos">
                    <option value="nombre">Nombre</option>
                    <option value="stock">Mayor stock</option>
                  </select>
                </label>
                <div className="vc-vistas" role="group" aria-label="Vista">
                  <button type="button" aria-label="Vista en grilla" aria-pressed={vista === 'grilla'} className={vista === 'grilla' ? 'activa' : ''} onClick={() => setVista('grilla')}><LayoutGrid size={16} /></button>
                  <button type="button" aria-label="Vista en lista" aria-pressed={vista === 'lista'} className={vista === 'lista' ? 'activa' : ''} onClick={() => setVista('lista')}><List size={16} /></button>
                </div>
              </div>

              <SelectorProductosVenta
                productos={visible}
                onAgregar={add}
                onFraccionar={(producto, presentacion) => setFraccion({ producto, presentacion })}
                vista={vista}
              />
            </>
          )}
        </section>

        <section className={`panel vc-carrito${modoCaja ? ' vc-cobro' : ''}`} id="vc-carrito" ref={carritoRef}>
          {!modoCaja && tituloCarrito}
          {!modoCaja && lineasCarrito}
          {resumenCobro}
        </section>
      </div>


      {cobro && (
        <CobroVenta
          tipo={cobro.tipo}
          monto={cobro.monto}
          datos={datosCobro}
          mp={mpCobros}
          online={online}
          esDueno={esDueno || esSuperadmin}
          onAprobado={() => { setCobro(null); sell(); }}
          onCancelar={() => setCobro(null)}
        />
      )}

      {fraccion && (
        <VentaFraccionada
          producto={fraccion.producto}
          presentacion={fraccion.presentacion}
          disponible={Math.max(0, Number(fraccion.producto.stock || 0) - reservado(fraccion.producto.id, fraccion.index))}
          cantidadInicial={fraccion.index !== undefined ? cart[fraccion.index]?.cantidad : undefined}
          onConfirmar={aplicarFraccion}
          onCerrar={() => setFraccion(null)}
        />
      )}

      {escaneoMovil && !cobro && (
        <EscaneoCelular
          cart={cart}
          ultimoIndex={ultimo ? cart.findIndex(r => r.producto.id === ultimo.producto.id && r.presentacion.id === ultimo.presentacion.id) : -1}
          error={error}
          total={Number(quote?.total ?? provisional)}
          totalLinea={totalLinea}
          onCodigo={escanearCelular}
          onSumar={index => pasoCantidad(index, 1)}
          onRestar={index => pasoCantidad(index, -1)}
          onQuitar={index => { setCart(rows => rows.filter((_, j) => j !== index)); setUltimo(null); }}
          onCobrar={cobrarDesdeEscaneo}
          onCerrar={() => { setEscaneoMovil(false); setError(''); }}
        />
      )}

      {/* Pantallas angostas: acceso directo al carrito sin recorrer toda la página. */}
      {cart.length > 0 && !escaneoMovil && (
        <button
          type="button"
          className="vc-barra-carrito"
          onClick={() => document.getElementById('vc-carrito')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <ShoppingCart size={18} /> Carrito ({cart.length})
          <b>{money(quote?.total ?? provisional)}</b>
          <span>Ver carrito ↓</span>
        </button>
      )}
      </>
      )}

      {pestana === 'historial' && (
        <HistorialVentas
          usuario={usuario}
          esDueno={esDueno || esSuperadmin}
          productos={products}
          version={versionHistorial}
          ventaInicial={ventaAbrir}
          onAnulada={async () => { await catalogo.load(); }}
        />
      )}
    </div>
  );
}
