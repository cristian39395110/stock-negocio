
import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeftRight, Banknote, Box, Calendar, CheckCircle2, Clock, Coins, CreditCard, History, LayoutGrid, List, Lock, LockOpen,
  Maximize2, MessageCircle, Minimize2, Minus, MoreHorizontal, NotebookPen, Pencil, Plus, Printer, Receipt, Scale, ScanLine, Scissors, ShoppingCart, Smartphone,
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
import PagoEfectivo, { VueltoEfectivo } from '../components/PagoEfectivo';
import { cajaVieja, useCajaActual } from '../services/cajaActual';
import { calcularVuelto } from '../services/vuelto';
import { pesos } from '../services/mensajesFaciles';
import { enlaceWhatsApp, imprimirTicket, textoLinea } from '../services/ticketVenta';
import { datosTransferencia, estadoMercadoPago } from '../services/cobros';
import { esSuelto, etiquetaUnidad, formatoCantidad, porImporte, precioLinea, sumarCantidades, textoSuelto } from '../services/ventaFraccionada';
import { dondeHay, separarCortes, useCarniceria } from '../services/carniceria';
import SacarCorte from '../components/SacarCorte';
import { configBalanza, esPlu, leerEtiqueta } from '../services/balanza';
import ConfigBalanza from '../components/ConfigBalanza';
import ClaveDueno from '../components/ClaveDueno';
import VentaFacil from '../components/facil/VentaFacil';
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

const ERROR_STOCK = /^Stock insuficiente/;
const SIN_PAGO = { texto: '', justo: false };
// Modo fácil: lo que se estaba vendiendo se conserva al ir a otra pantalla y volver (solo en memoria).
let ventaEnCurso = null;

/**
 * Muestra un renglón moviendo solo las listas que lo contienen (el carrito), nunca la página.
 * scrollIntoView movía toda la pantalla: por eso la vista terminaba abajo al agregar un producto.
 */
function mostrarDentroDelCarrito(el) {
  const seccion = el?.closest('section');
  for (let c = el?.parentElement; seccion && c; c = c === seccion ? null : c.parentElement) {
    if (c.scrollHeight <= c.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(c).overflowY)) continue;
    const r = el.getBoundingClientRect(), marco = c.getBoundingClientRect();
    // El pie con el total tapa la parte de abajo del carrito.
    const pie = c === seccion ? c.querySelector('.vc-cierre')?.offsetHeight || 0 : 0;
    if (r.top < marco.top) c.scrollTop -= marco.top - r.top;
    else if (r.bottom > marco.bottom - pie) c.scrollTop += r.bottom - (marco.bottom - pie);
  }
}

export default function VentasComercioPage() {
  const { usuario, esDueno, esSuperadmin, modoFacil } = useAuth();
  // El vendedor también puede, pero con la clave del dueño (ver pedirClave).
  const conClave = !(esDueno || esSuperadmin);
  const [parametros] = useSearchParams();
  const guardada = modoFacil && ventaEnCurso?.usuarioId === usuario?.id ? ventaEnCurso : null;
  const [paso, setPaso] = useState('elegir');
  const [pedirClave, setPedirClave] = useState(null);
  const [permisoDescuento, setPermisoDescuento] = useState(guardada?.permisoDescuento || null);
  const [descuentoPedido, setDescuentoPedido] = useState('');
  const catalogo = useResource('/productos');
  // El historial se recarga al cambiar esta versión (después de vender o sincronizar).
  const [versionHistorial, setVersionHistorial] = useState(0);
  const hayFaltantesRef = useRef(false);
  const history = { load: async () => setVersionHistorial(v => v + 1) };
  const [pestana, setPestana] = useState(parametros.get('ver') === 'hechas' ? 'historial' : 'vender');
  // Factura electrónica: si está activa, el aviso de venta aprobada ofrece "Facturar".
  const facturacion = useFacturacion();
  const [facturando, setFacturando] = useState(null);
  const [ventaAbrir, setVentaAbrir] = useState(null);
  const [ultimas, setUltimas] = useState([]);
  const [mostrarUltimas, setMostrarUltimas] = useState(false);

  const [q, setQ] = useState('');
  const [cart, setCart] = useState(guardada?.cart || []);
  const [medio, setMedio] = useState(guardada?.medio || 'efectivo');
  const [descuento, setDescuento] = useState(guardada?.descuento || '0');
  // Pago mixto: el vendedor carga el efectivo; el resto va por transferencia.
  const [efectivoMixto, setEfectivoMixto] = useState('');
  // Fiado: cliente elegido (con su deuda de hoy). versionFiados recarga la lista después de fiar.
  const [clienteFiado, setClienteFiado] = useState(guardada?.clienteFiado || null);
  const [versionFiados, setVersionFiados] = useState(0);
  // El vendedor o el dueño autorizó fiar aunque pase el tope (o, sin internet, con el plazo vencido).
  const [autorizoFiado, setAutorizoFiado] = useState(false);
  // Resultado del cobro, mostrado junto al botón de confirmar: { titulo, total, detalle, fiado }.
  const [confirmacion, setConfirmacion] = useState(null);
  const [errorCobro, setErrorCobro] = useState('');
  // Efectivo: con cuánto paga el cliente (opcional, solo para calcular el vuelto; no se guarda).
  const [pagoEfectivo, setPagoEfectivo] = useState(SIN_PAGO);
  // Aviso corto "Agregado: …", flotante para no mover la pantalla.
  const [agregado, setAgregado] = useState(null);
  // Carrito vacío (venta terminada o "Vaciar"): el próximo cliente no queda con el fiado del anterior.
  useEffect(() => {
    if (cart.length) return;
    setClienteFiado(null);
    setAutorizoFiado(false);
    setPagoEfectivo(SIN_PAGO);
    setMedio(m => (m === 'fiado' ? 'efectivo' : m));
    setPaso('elegir');
    setPermisoDescuento(null);
    setDescuentoPedido('');
    if (conClave) setDescuento('0');
  }, [cart.length]);
  useEffect(() => {
    ventaEnCurso = modoFacil && cart.length ? { usuarioId: usuario?.id, cart, medio, descuento, permisoDescuento, clienteFiado } : null;
  }, [modoFacil, usuario?.id, cart, medio, descuento, permisoDescuento, clienteFiado]);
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
  // undefined = todavía no se sabe; null = cerrada (no se puede vender).
  const { caja, actualizar: actualizarCaja } = useCajaActual(usuario, online);
  const cajaCerrada = caja === null;
  const [categoria, setCategoria] = useState('');
  const [orden, setOrden] = useState('nombre');
  const [vista, setVista] = useState('grilla');
  // Panel de venta fraccionada: { producto, presentacion, index? } (index = edición de una línea).
  const [fraccion, setFraccionEstado] = useState(null);
  // La referencia cambia en el momento: el celular vinculado puede mandar varias lecturas juntas.
  const fraccionRef = useRef(null);
  const [avisoFraccion, setAvisoFraccion] = useState('');
  function setFraccion(valor) {
    fraccionRef.current = valor;
    setFraccionEstado(valor);
    setAvisoFraccion('');
  }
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
    if (!escaneoMovilRef.current) mostrarDentroDelCarrito(document.querySelector(`[data-linea="${resaltada}"]`));
    const t = setTimeout(() => setResaltada(null), 1400);
    return () => clearTimeout(t);
  }, [resaltada]);

  useEffect(() => {
    if (!agregado) return undefined;
    const t = setTimeout(() => setAgregado(null), 1800);
    return () => clearTimeout(t);
  }, [agregado]);

  // Después de agregar, el cursor vuelve al buscador sin mover la página. En pantallas táctiles no,
  // porque se abriría el teclado y taparía media pantalla.
  const buscadorRef = useRef(null);
  function enfocarBuscador() {
    if (escaneoMovilRef.current || window.matchMedia?.('(pointer: coarse)').matches) return;
    requestAnimationFrame(() => {
      if (fraccionRef.current || cortandoRef.current) return; // se abrió la ventana de peso: el cursor queda ahí
      buscadorRef.current?.focus({ preventScroll: true });
      buscadorRef.current?.select();
    });
  }

  const confirmed = useRef(false);
  const intento = useRef(null);
  const [permisoOffline, setPermisoOffline] = useState(() => permisoVigente(usuario));
  // Sin internet se vende con la última copia del catálogo guardada en este dispositivo.
  const copiaCatalogo = !catalogo.data?.productos ? catalogoGuardado(usuario) : null;
  const products = separarCortes(catalogo.data?.productos || copiaCatalogo?.productos || []);
  // Carnicería que pesa cada corte: si no queda, se saca de la media res colgada sin salir de la venta.
  const carniceria = useCarniceria();
  const puedeCortar = online && carniceria.datos?.modo === 'partes' && carniceria.colgadas.length > 0;
  const [cortando, setCortandoEstado] = useState(null), cortandoRef = useRef(null);
  function setCortando(valor) { cortandoRef.current = valor; setCortandoEstado(valor); }
  async function corteListo({ productoId }) {
    const pedido = cortandoRef.current?.productoId;
    const [r] = await Promise.all([catalogo.load(), carniceria.cargar()]);
    setCortando(null);
    // Se tocó ese corte para venderlo: sigue con el peso que lleva el cliente.
    const p = pedido === productoId && r?.productos.find(x => x.id === productoId);
    if (p) setFraccion({ producto: p, presentacion: p.presentaciones[0] });
  }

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

  // Permisos del dueño (vendedor): valen para ese precio o ese descuento, 15 minutos y una sola vez.
  const permisos = [...cart.filter(i => i.precioManual && i.permiso).map(i => i.permiso), ...(Number(descuento) > 0 && permisoDescuento ? [permisoDescuento.permiso] : [])];
  if (permisos.length) body.permisos = permisos;
  // Sin internet el servidor no puede comprobar la clave del dueño.
  const bloqueoSinClave = !online && conClave && (cart.some(i => i.precioManual) || Number(descuento) > 0)
    ? 'Sin internet no se puede cobrar un precio cambiado ni un descuento. Volvé al precio normal o esperá la conexión.' : '';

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
          if (cancelled) return;
          setError(e.message);
          // Otro equipo vendió lo que quedaba: se actualiza el stock para marcar el renglón que no alcanza.
          if (ERROR_STOCK.test(e.message) && !hayFaltantesRef.current) catalogo.load();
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
    if (!escaneoMovilRef.current) {
      setAgregado({
        id: Date.now(),
        texto: `${nombreProducto(producto)}${cantidad === 1 ? '' : ` · ${formatoCantidad(Number(cantidad) * Number(presentacion.factor || 1), producto.unidadBase || producto.unidadVenta)}`}`
      });
      enfocarBuscador();
    }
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
      return rows.map(r => r === match ? { ...r, cantidad: nueva, precioManual: null, permiso: null, autorizo: null } : r);
    });
  }

  function cambiarCantidad(index, valor) {
    setCart(rows => rows.map((r, j) => j === index ? { ...r, cantidad: valor, precioManual: null, permiso: null, autorizo: null } : r));
  }

  function pasoCantidad(index, delta) {
    setCart(rows => rows.map((r, j) => {
      if (j !== index) return r;
      const siguiente = Math.max(1, Math.round(Number(r.cantidad || 0)) + delta);
      return { ...r, cantidad: siguiente, precioManual: null, permiso: null, autorizo: null };
    }));
  }

  function aplicarFraccion(cantidad) {
    if (!fraccion) return;
    if (fraccion.index !== undefined) {
      setCart(rows => rows.map((r, j) => j === fraccion.index ? { ...r, cantidad, precioManual: null, permiso: null, autorizo: null } : r));
    } else {
      add(fraccion.producto, fraccion.presentacion, cantidad);
      if (modoCaja) setQ('');
      setMessage('');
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
    const { index } = precioEditado, linea = cart[index];
    const poner = (extra = {}) => {
      setCart(rows => rows.map((r, j) => j === index ? { ...r, permiso: null, autorizo: null, precioManual: valor || null, ...extra } : r));
      setPrecioEditado(null);
      setError('');
    };
    if (!valor || !conClave) { poner(); return; }
    setPedirClave({
      titulo: `Cobrar ${pesos(valor)}`,
      detalle: `${formatoNumero(linea.cantidad)} × ${nombreProducto(linea.producto)}. Precio normal: ${pesos(precioLinea(linea.presentacion.precioVenta, linea.cantidad))}.`,
      accion: 'precio_venta',
      datos: { productoId: linea.producto.id, presentacionId: linea.presentacion.id, cantidad: String(linea.cantidad), precio: valor },
      onAutorizado: ({ permiso, autorizadoPor }) => { poner({ permiso, autorizo: autorizadoPor }); setPedirClave(null); }
    });
  }

  function aplicarDescuento() {
    const valor = String(descuentoPedido).trim().replace(',', '.');
    if (!(Number(valor) > 0)) { setErrorCobro('El descuento tiene que ser mayor que cero.'); return; }
    setErrorCobro('');
    if (!conClave) { setDescuento(valor); return; }
    setPedirClave({
      titulo: `Descuento de ${pesos(valor)}`, detalle: 'Se descuenta del total de esta venta.', accion: 'descuento', datos: { importe: valor },
      onAutorizado: ({ permiso, autorizadoPor }) => { setPermisoDescuento({ permiso, por: autorizadoPor }); setDescuento(valor); setPedirClave(null); }
    });
  }
  function quitarDescuento() { setDescuento('0'); setDescuentoPedido(''); setPermisoDescuento(null); }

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
  // Devuelve true si agregó el producto o si abrió la ventana para preguntar el peso.
  function scan(codigo) {
    const code = String(codigo || '').trim();
    // Con la ventana de "Sacar un corte" abierta no se agrega nada a la venta.
    if (!code || cortandoRef.current) return false;
    const found = buscarPorCodigo(code);

    // Con la ventana de peso abierta no se agrega nada más: primero hay que terminar ese producto.
    const abierta = fraccionRef.current;
    if (abierta) {
      // La cámara puede volver a leer el mismo código mientras se escribe el peso.
      if (found.some(x => x.p.id === abierta.producto.id)) return true;
      setAvisoFraccion(`No se agregó ${found.length === 1 ? nombreProducto(found[0].p) : `el código ${code}`}. Terminá con este producto y volvé a escanearlo.`);
      return false;
    }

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

    // Suelto: el código dice qué producto es, pero no cuánto pesa. Se pregunta.
    if (esSuelto(found[0].p, found[0].pr)) {
      setError('');
      setMessage('');
      setFraccion({ producto: found[0].p, presentacion: found[0].pr, escaneado: true });
      return true;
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
    const repetido = fraccionRef.current;
    const ok = scan(codigo);
    if (!ok) avisoError(); else if (!repetido) avisoOk();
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
    if (modoFacil) { setPaso(hayFaltantesRef.current ? 'elegir' : 'pagar'); return; }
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
      // Si la venta falló, puede ser que otra persona haya cerrado la caja.
      if (cobro) actualizarCaja();
    } finally {
      setBusy(false);
    }
  }

  async function sell() {
    if (confirmed.current) return;
    confirmed.current = true;
    const ticket = armarTicket();

    try {
      await action(async () => {
        if (!online) {
          if (medio === 'fiado' && (!clienteFiado || fiadoBloqueado(clienteFiado, provisional, false, autorizoFiado))) throw new Error('Elegí a quién fiar (o autorizá el fiado) antes de guardar.');
          guardarVentaOffline(usuario, { ...body, ...pagoMixto });
          if (medio === 'fiado') {
            // La deuda guardada suma esta compra, para la próxima venta sin conexión.
            sumarFiadoLocal(usuario, clienteFiado.id, provisional);
            confirmar({ ticket, telefono: clienteFiado.telefono, fiado: true, titulo: `Fiado aprobado a ${clienteFiado.nombre}`, total: provisional, detalle: `Sin internet: se suma a su cuenta solo, cuando vuelva la conexión. Ahora debe ${money(Number(clienteFiado.deuda || 0) + provisional)}.` });
          } else {
            confirmar({ ticket, vuelto: vueltoVenta, titulo: 'Venta guardada', total: provisional, detalle: `${nombreMedio(medio)} · Sin internet: se sube sola cuando vuelva la conexión (pendientes: ${pendientes(usuario).length}).` });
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
            ticket: { ...ticket, numero: r.venta?.id, total: r.venta?.total ?? ticket.total },
            vuelto: vueltoVenta,
            ...(medio === 'fiado' && clienteFiado
              ? { telefono: clienteFiado.telefono, fiado: true, titulo: `Fiado aprobado a ${clienteFiado.nombre}`, total: Number(r.venta.total), detalle: `Ahora debe ${money(Number(clienteFiado.deuda || 0) + Number(r.venta.total || 0))}.` }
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
        setPagoEfectivo(SIN_PAGO);
        setPair(false);
        // Después de fiar, la caja queda lista para el próximo cliente: sin cliente elegido y en efectivo.
        if (medio === 'fiado') { setClienteFiado(null); setAutorizoFiado(false); setMedio('efectivo'); }
      }, true);
    } finally {
      confirmed.current = false;
    }
  }

  const nombreMedio = m => (MEDIOS.find(([v]) => v === m)?.[1] || m);
  // Aviso de venta aprobada junto al botón de confirmar. Queda hasta "Nueva venta" o hasta agregar otro producto,
  // para llegar a imprimir el ticket o dar el vuelto.
  function confirmar(datos) {
    setMessage('');
    setErrorCobro('');
    setConfirmacion({ ...datos, id: Date.now() });
    // En el celular el carrito puede estar fuera de la pantalla: se lleva al aviso.
    setTimeout(() => document.querySelector('.vc-confirmacion')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  }
  function nuevaVenta() {
    setConfirmacion(null);
    setErrorCobro('');
    setMedio('efectivo');
    setQ('');
    if (window.innerWidth < 900) window.scrollTo({ top: 0, behavior: 'smooth' });
    enfocarBuscador();
  }

  // El ticket se arma con el carrito antes de vaciarlo: así también se puede imprimir una venta sin internet.
  function armarTicket() {
    return {
      negocio: usuario?.forrajeria?.nombre,
      numero: null,
      fecha: new Date().toISOString(),
      vendedor: usuario?.nombre,
      lineas: cart.map(i => {
        const d = quote?.detalles.find(x => x.productoId === i.producto.id && x.presentacionId === i.presentacion.id);
        return {
          nombre: nombreProducto(i.producto),
          detalle: textoLinea({
            unidadVenta: i.producto.unidadBase || i.producto.unidadVenta, factorConversion: i.presentacion.factor,
            cantidad: i.cantidad, precioUnitario: i.presentacion.precioVenta, nombrePresentacion: i.presentacion.nombre
          }),
          promo: d?.promocion || null,
          total: d?.total ?? totalLinea(i)
        };
      }),
      subtotal: quote?.subtotal ?? provisional,
      descuento: quote?.descuento ?? 0,
      total: quote?.total ?? provisional,
      medio,
      pagos: pagoMixto.pagos || null,
      cliente: medio === 'fiado' ? clienteFiado?.nombre : null,
      ...(vueltoVenta !== null ? { pagoCon: resultadoEfectivo.entregado / 100, vuelto: vueltoVenta } : {})
    };
  }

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

  // Efectivo: vuelto o cuánto falta. Es una cuenta para el mostrador: a la caja va el total de la venta.
  const resultadoEfectivo = calcularVuelto({ ...pagoEfectivo, totalCentavos });
  const vueltoVenta = medio === 'efectivo' && resultadoEfectivo.entregado !== null && resultadoEfectivo.alcanza ? resultadoEfectivo.vuelto / 100 : null;

  // Renglones que piden más de lo que hay. Si el producto está en varios renglones, se marca el que se pasa.
  // Mientras se guarda la venta no se marca nada: el stock ya bajó y el carrito todavía no se vació.
  const faltantesLinea = cart.map((i, index) => {
    const pedida = Number(i.cantidad);
    if (busy || !(pedida > 0)) return null;
    const producto = products.find(p => p.id === i.producto.id) || i.producto;
    const factor = Number(i.presentacion.factor || 1);
    const enOtros = cart.slice(0, index).reduce((s, r) => r.producto.id === producto.id ? s + Number(r.cantidad || 0) * Number(r.presentacion.factor || 1) : s, 0);
    const libre = Math.max(0, Number(producto.stock || 0) - enOtros);
    if (pedida * factor <= libre + 0.000001) return null;
    const decimal = i.presentacion.permiteDecimal === true;
    const hay = decimal ? Math.floor(libre / factor * 1000 + 0.0001) / 1000 : Math.floor(libre / factor + 0.000001);
    const texto = n => decimal ? formatoCantidad(n * factor, producto.unidadBase || producto.unidadVenta) : formatoNumero(n);
    return { hay, valor: decimal ? hay.toFixed(3) : hay, textoHay: hay > 0 ? texto(hay) : '0', textoPedida: texto(pedida) };
  });
  const hayFaltantes = faltantesLinea.some(Boolean);
  hayFaltantesRef.current = hayFaltantes;
  // El renglón ya explica la falta de stock: no se repite arriba (ese cartel corría la pantalla).
  const errorVisible = hayFaltantes && ERROR_STOCK.test(error) ? '' : error;

  const puedeConfirmar =
    !busy &&
    !cajaCerrada &&
    !bloqueoSinClave &&
    cart.length > 0 &&
    !(online && hayFaltantes) &&
    (medio !== 'efectivo' || resultadoEfectivo.alcanza) &&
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
  confirmarRef.current = () => { if (puedeConfirmar && !pedirClave && !fraccion && !cortando && (!modoFacil || paso === 'confirmar')) iniciarCobro(); };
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
  useLectorCodigo(scan, pestana === 'vender' && !cobro && !pedirClave);

  // El carrito ocupa solo el espacio visible debajo de su borde superior:
  // así "Confirmar venta" nunca queda fuera de la pantalla, haya avisos arriba o no.
  const carritoRef = useRef(null);
  useEffect(() => {
    const ajustarAltoCarrito = () => {
      const el = carritoRef.current;
      if (!el) return;
      if (window.innerWidth < 900) { el.style.maxHeight = ''; return; }
      const arriba = Math.max(el.getBoundingClientRect().top, 10);
      el.style.maxHeight = `${Math.max(260, window.innerHeight - arriba - 10)}px`;
    };
    ajustarAltoCarrito();
    window.addEventListener('scroll', ajustarAltoCarrito, { passive: true });
    window.addEventListener('resize', ajustarAltoCarrito);
    return () => {
      window.removeEventListener('scroll', ajustarAltoCarrito);
      window.removeEventListener('resize', ajustarAltoCarrito);
    };
  });

  // Pantallas chicas: la barra verde se oculta cuando el carrito ya está a la vista (no si apenas asoma abajo).
  const [carritoVisible, setCarritoVisible] = useState(false);
  useEffect(() => {
    const el = carritoRef.current;
    if (!el || !('IntersectionObserver' in window)) return undefined;
    const observador = new IntersectionObserver(([e]) => setCarritoVisible(e.isIntersecting), { rootMargin: '0px 0px -40% 0px' });
    observador.observe(el);
    return () => observador.disconnect();
  }, [pestana, modoCaja]);

  // Lo que queda de cada producto (unidad base).
  const impacto = [];
  for (const i of cart) {
    const base = Number(i.cantidad || 0) * Number(i.presentacion.factor || 1);
    if (!(base > 0)) continue;
    const previo = impacto.find(x => x.producto.id === i.producto.id);
    if (previo) previo.base += base;
    else impacto.push({ producto: i.producto, base });
  }

  const iconoMedio = { efectivo: Banknote, transferencia: ArrowLeftRight, debito: CreditCard, credito: CreditCard, mercado_pago: Wallet, mixto: Coins, fiado: NotebookPen };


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
            ref={buscadorRef}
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
        const suelto = esSuelto(i.producto, i.presentacion);
        const unidadBase = i.producto.unidadBase || i.producto.unidadVenta;
        const factor = Number(i.presentacion.factor || 1);
        const base = Number(i.cantidad || 0) * factor;
        const precioBase = Number(i.presentacion.precioVenta) / factor;
        const total = detail?.total ?? totalLinea(i);
        const editandoPrecio = precioEditado?.index === index;
        const clave = `${i.producto.id}-${i.presentacion.id}`;
        const falta = faltantesLinea[index];
        const Icono = iconoCategoria(`${i.producto.categoria || ''} ${i.producto.nombre || ''}`);
        // Precio de lista tachado cuando una promoción baja el total de la línea.
        const lista = Number(detail?.totalLista);
        const conPromo = !i.precioManual && Number.isFinite(lista) && detail?.total != null && lista - Number(detail.total) > 0.004;
        // Renglón en 3 filas cuando el detalle es largo (por peso, promo o precio cambiado): el detalle usa todo el ancho.
        const larga = fraccionable || !!detail?.promocion || conPromo || !!i.precioManual;

        return (
          <div
            className={`vc-linea${larga ? ' vc-linea-larga' : ''}${i.precioManual ? ' vc-linea-manual' : ''}${falta ? ' vc-linea-falta' : ''}${resaltada === clave ? ' vc-linea-nueva' : ''}`}
            key={clave}
            data-linea={clave}
          >
            <ImagenProducto
              src={i.producto.imagen}
              className="vc-linea-foto"
              alternativa={<span className="vc-linea-foto vc-linea-foto-vacia" aria-hidden="true"><Icono size={20} /></span>}
            />
            <strong className="vc-linea-producto">{nombreProducto(i.producto)}</strong>
            <div className="vc-linea-detalle">
              <small className={fraccionable ? '' : 'vc-detalle-corto'}>
                {suelto
                  ? `Suelto · ${formatoCantidad(base, unidadBase)} × ${pesos(precioBase)}/${etiquetaUnidad(unidadBase)} = ${pesos(precioLinea(i.presentacion.precioVenta, i.cantidad))}`
                  : fraccionable
                  ? `${i.presentacion.nombre} · ${formatoCantidad(base, unidadBase)} × ${money(precioBase)}/${etiquetaUnidad(unidadBase)} = ${money(precioLinea(i.presentacion.precioVenta, i.cantidad))}`
                  : modoCaja ? i.presentacion.nombre : `${money(i.presentacion.precioVenta)} c/u · ${i.presentacion.nombre}`}
              </small>
              {detail?.promocion && <small className="success vc-linea-promo">🏷 {detail.promocion}</small>}
              {i.precioManual && <small className="vc-manual">Precio modificado (lista {money(detail?.totalLista ?? precioLinea(i.presentacion.precioVenta, i.cantidad))}){i.autorizo ? ` · autorizó ${i.autorizo}` : ''}</small>}
            </div>

            <div className="vc-linea-cantidad">
              {!fraccionable && (
                <button type="button" aria-label={`Restar ${nombreProducto(i.producto)}`} onClick={() => pasoCantidad(index, -1)} disabled={Number(i.cantidad) <= 1}><Minus size={14} /></button>
              )}
              {/* Suelto: la cantidad se ve con su unidad y se corrige en la ventana (escribir 350 cargaba 350 kg). */}
              {suelto ? (
                <button
                  type="button"
                  className="vc-peso"
                  aria-label={`Cambiar cantidad de ${nombreProducto(i.producto)}: ${formatoCantidad(base, unidadBase)}`}
                  title="Cambiar por peso o por importe"
                  onClick={() => setFraccion({ producto: i.producto, presentacion: i.presentacion, index })}
                >
                  <Scale size={15} aria-hidden="true" /> {formatoCantidad(base, unidadBase)} <Pencil size={13} aria-hidden="true" />
                </button>
              ) : <input
                className={fraccionable ? 'vc-cant-decimal' : ''}
                aria-label={`Cantidad de ${nombreProducto(i.producto)} ${i.presentacion.nombre}`}
                type="number"
                min={fraccionable ? '0.001' : '1'}
                step={fraccionable ? '0.001' : '1'}
                value={i.cantidad}
                onChange={e => cambiarCantidad(index, e.target.value)}
              />}
              {!fraccionable && (
                <button type="button" aria-label={`Sumar ${nombreProducto(i.producto)}`} onClick={() => pasoCantidad(index, 1)}><Plus size={14} /></button>
              )}
              {fraccionable && !suelto && (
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
              {!editandoPrecio && (
                <button
                  type="button"
                  className="vc-icono"
                  aria-label={`Modificar precio de ${nombreProducto(i.producto)}`}
                  title={conClave ? 'Cobrar otro precio en esta venta (pide la clave del dueño)' : 'Cobrar otro precio en esta venta (no cambia el catálogo)'}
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
                  onClick={() => setCart(rows => rows.map((r, j) => j === index ? { ...r, precioManual: null, permiso: null, autorizo: null } : r))}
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

            {falta && (
              <div className={`vc-falta${suelto ? ' vc-falta-grande' : ''}`} role="alert">
                <span><AlertTriangle size={suelto ? 22 : 14} aria-hidden="true" /> {suelto ? `Pusiste ${falta.textoPedida} y hay ${falta.textoHay}` : `Hay ${falta.textoHay}, pediste ${falta.textoPedida}`}</span>
                {falta.hay > 0
                  ? <button type="button" onClick={() => cambiarCantidad(index, falta.valor)}>Usar {falta.textoHay}</button>
                  : <button type="button" onClick={() => setCart(rows => rows.filter((_, j) => j !== index))}>Quitar</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  // Descuento con importe y botón: el vendedor siempre (pide la clave) y el dueño en el modo fácil.
  const descuentoConClave = (
    <details className="vc-descuento-clave" open={Number(descuento) > 0 || undefined}>
      <summary>{Number(descuento) > 0 ? `Descuento de ${pesos(descuento)}${permisoDescuento ? ` · autorizó ${permisoDescuento.por}` : ''}` : `Hacer un descuento${conClave ? ' (con la clave del dueño)' : ''}`}</summary>
      {Number(descuento) > 0
        ? <button type="button" className="btn btn-secondary" onClick={quitarDescuento}>Quitar el descuento</button>
        : <span><input aria-label="Importe del descuento" inputMode="decimal" placeholder="$" value={descuentoPedido} onChange={e => setDescuentoPedido(e.target.value)} /><button type="button" className="btn btn-secondary" onClick={aplicarDescuento}>Aplicar descuento</button></span>}
    </details>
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
            <span>{esSuelto(ultimo.producto, ultimo.presentacion) ? `Suelto · ${pesos(textoSuelto(ultimo.producto, ultimo.presentacion).precio)} ${textoSuelto(ultimo.producto, ultimo.presentacion).porUnidad}` : `${ultimo.presentacion.nombre} · ${money(ultimo.presentacion.precioVenta)}`}</span>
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
            <Box size={16} aria-hidden="true" /> Lo que queda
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
            Descuento
            <input
              type="number"
              min="0"
              step="0.01"
              value={descuento}
              onChange={e => setDescuento(e.target.value)}
            />
          </label>
        )}
        {conClave && cart.length > 0 && descuentoConClave}
      </div>

      <div className="vc-medios">
        <span className="vc-medios-titulo">Medio de pago</span>
        <div className="vc-medios-botones" role="group" aria-label="Medio de pago">
          {MEDIOS.map(([v, t]) => {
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
        </div>
      </div>

      {medio === 'efectivo' && cart.length > 0 && (
        <PagoEfectivo pago={pagoEfectivo} onCambiar={setPagoEfectivo} totalCentavos={totalCentavos} />
      )}

      {/* Total y confirmación fijos al pie del carrito: siempre visibles. */}
      <div className="vc-cierre">
        {/* Resultado del cobro junto al botón: donde está mirando el vendedor. */}
        {confirmacion && (
          <div key={confirmacion.id} className={`vc-confirmacion${confirmacion.fiado ? ' vc-confirmacion-fiado' : ''}`} role="status" aria-live="assertive">
            <CheckCircle2 size={30} aria-hidden="true" />
            <div>
              <strong>{confirmacion.titulo}</strong>
              <b>{money(confirmacion.total)}</b>
              {confirmacion.vuelto != null && <p className="vc-confirmacion-vuelto">Vuelto <b>{money(confirmacion.vuelto)}</b></p>}
              {confirmacion.detalle && <small>{confirmacion.detalle}</small>}
              {facturacion?.activa && confirmacion.venta && (
                <button type="button" className="vc-facturar" onClick={() => setFacturando(confirmacion.venta)}>
                  <Receipt size={15} aria-hidden="true" /> Facturar
                </button>
              )}
            </div>
            <button type="button" aria-label="Cerrar aviso" onClick={() => setConfirmacion(null)}><X size={16} /></button>
            {confirmacion.ticket && (
              <div className="vc-despues">
                <button type="button" onClick={() => imprimirTicket(confirmacion.ticket)}><Printer size={15} aria-hidden="true" /> Imprimir ticket</button>
                <a href={enlaceWhatsApp(confirmacion.ticket, confirmacion.telefono)} target="_blank" rel="noreferrer"><MessageCircle size={15} aria-hidden="true" /> Enviar por WhatsApp</a>
                <button type="button" className="vc-nueva-venta" onClick={nuevaVenta}><Plus size={15} aria-hidden="true" /> Nueva venta</button>
              </div>
            )}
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
        {bloqueoSinClave && <p className="vc-error-cobro" role="alert">{bloqueoSinClave}</p>}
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
        {medio === 'efectivo' && cart.length > 0 && <VueltoEfectivo resultado={resultadoEfectivo} />}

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


  // Ventanas que se abren encima, iguales en los dos modos.
  const ventanas = (
    <>
      {cortando && <SacarCorte colgadas={carniceria.colgadas} cortes={carniceria.datos.cortes} productoId={cortando.productoId} onListo={corteListo} onCerrar={() => setCortando(null)} />}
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
          disponible={Math.max(0, Number((products.find(p => p.id === fraccion.producto.id) || fraccion.producto).stock || 0) - reservado(fraccion.producto.id, fraccion.index))}
          enCarrito={reservado(fraccion.producto.id, fraccion.index)}
          cantidadInicial={fraccion.index !== undefined ? cart[fraccion.index]?.cantidad : undefined}
          aviso={avisoFraccion}
          cerradas={fraccion.escaneado ? (fraccion.producto.presentaciones || []).filter(pr => pr.activo !== false && !pr.permiteDecimal) : []}
          onCerrada={pr => { add(fraccion.producto, pr); setFraccion(null); }}
          onConfirmar={aplicarFraccion}
          onCerrar={() => { setFraccion(null); enfocarBuscador(); }}
        />
      )}

      {escaneoMovil && !cobro && (
        <EscaneoCelular
          cart={cart}
          ultimoIndex={ultimo ? cart.findIndex(r => r.producto.id === ultimo.producto.id && r.presentacion.id === ultimo.presentacion.id) : -1}
          error={errorVisible || (hayFaltantes ? `No alcanza el stock de ${cart.filter((_, j) => faltantesLinea[j]).map(r => nombreProducto(r.producto)).join(', ')}.` : '')}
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
      {pedirClave && <ClaveDueno {...pedirClave} onCerrar={() => setPedirClave(null)} />}
    </>
  );

  if (modoFacil) {
    if (pestana === 'historial') {
      return (
        <div className="mf-pagina">
          <h1>Ventas hechas</h1>
          <button type="button" className="mf-btn" onClick={() => setPestana('vender')}><ShoppingCart size={26} aria-hidden="true" /> Volver a vender</button>
          <HistorialVentas
            usuario={usuario}
            esDueno={esDueno || esSuperadmin}
            productos={products}
            version={versionHistorial}
            ventaInicial={ventaAbrir}
            onAnulada={async () => { await catalogo.load(); }}
          />
        </div>
      );
    }
    return (
      <>
        <VentaFacil v={{
          cart, paso, setPaso, medio, setMedio, medios: MEDIOS, iconoMedio, total: Number(quote?.total ?? provisional), totalCentavos, confirmacion, nuevaVenta,
          faltantesLinea, errorVisible: errorVisible || catalogo.error, errorCobro, cajaCerrada, online, busy, bloqueoSinClave,
          calculando: quoting || quote?.signature !== signature,
          sinCortar: p => (puedeCortar && !(Number(p.stock) > 0) && carniceria.datos.cortes.some(c => c.id === p.id) ? dondeHay(carniceria.colgadas, p.id)[0] || null : null), puedeCortar, cortar: p => setCortando({ productoId: p?.id || null }),
          q, setQ, enterBusqueda, buscadorRef, visible, add, abrirCamara: abrirEscaneoMovil, fraccionar: (producto, presentacion) => setFraccion({ producto, presentacion }),
          pasoCantidad, cambiarCantidad, quitar: index => setCart(rows => rows.filter((_, j) => j !== index)),
          editarPeso: index => setFraccion({ producto: cart[index].producto, presentacion: cart[index].presentacion, index }),
          totalDe: i => quote?.detalles.find(d => d.productoId === i.producto.id && d.presentacionId === i.presentacion.id)?.total ?? totalLinea(i),
          promoDe: i => quote?.detalles.find(d => d.productoId === i.producto.id && d.presentacionId === i.presentacion.id)?.promocion,
          cambiarPrecio: index => setPrecioEditado({ index, valor: '' }),
          volverPrecio: index => setCart(rows => rows.map((r, j) => j === index ? { ...r, precioManual: null, permiso: null, autorizo: null } : r)),
          edicionPrecio: index => precioEditado?.index === index && (
            <div className="mf-tarjeta">
              <label className="mf-campo">¿Cuánto le cobrás por {formatoNumero(cart[index].cantidad)}?<input autoFocus inputMode="decimal" value={precioEditado.valor} onChange={e => setPrecioEditado({ index, valor: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') aplicarPrecioManual(); }} /></label>
              {conClave && <p>Va a pedir la clave del dueño.</p>}
              <div className="mf-botones"><button type="button" className="mf-btn mf-btn-principal" onClick={aplicarPrecioManual}><CheckCircle2 size={24} aria-hidden="true" /> Usar este precio</button><button type="button" className="mf-btn" onClick={() => setPrecioEditado(null)}><X size={24} aria-hidden="true" /> Dejar como estaba</button></div>
            </div>
          ),
          pagoEfectivo, setPagoEfectivo, resultadoEfectivo, vuelto: vueltoVenta, efectivoMixto, setEfectivoMixto, mixtoValido, transferencia: transferenciaCentavos / 100,
          clienteFiado, selectorFiado: (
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
          ),
          pagoListo: (medio !== 'efectivo' || resultadoEfectivo.alcanza) && (medio !== 'mixto' || mixtoValido) && (medio !== 'fiado' || (!!clienteFiado && !fiadoBloqueado(clienteFiado, quote?.total ?? provisional, online, autorizoFiado))),
          descuentos: Number(quote?.descuento || 0), campoDescuento: descuentoConClave, puedeConfirmar, confirmar: iniciarCobro,
          verHechas: () => { setVentaAbrir(null); setPestana('historial'); },
          puedeFacturar: !!facturacion?.activa, facturar: () => setFacturando(confirmacion.venta)
        }} />
        {ventanas}
        {facturando && <React.Suspense fallback={null}><FacturarVenta venta={facturando} config={facturacion} esDueno={!conClave} onCerrar={() => setFacturando(null)} /></React.Suspense>}
        {agregado && !escaneoMovil && <div key={agregado.id} className="vc-agregado" role="status"><CheckCircle2 size={24} aria-hidden="true" /> <span>Agregado: <b>{agregado.texto}</b></span></div>}
      </>
    );
  }

  return (
    <div className={`ventas-pagina vc${pestana === 'vender' ? ' vc-vender' : ''}`}>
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
        error={errorVisible || catalogo.error}
        mensaje={message}
      />

      {pestana === 'vender' && (
      <>
      <div className="vc-barra-caja">
        {cajaCerrada ? (
          <span className="vc-caja vc-caja-cerrada" role="alert"><Lock size={16} aria-hidden="true" /> La caja está cerrada. Para registrar ventas necesitás una caja abierta.</span>
        ) : caja ? (
          <span className="vc-caja vc-caja-abierta"><LockOpen size={15} aria-hidden="true" /> Caja abierta{caja.fechaApertura ? ` desde ${new Date(caja.fechaApertura).toLocaleString('es-AR', { hourCycle: 'h23', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        ) : (
          <span className="vc-caja muted">{online ? 'Comprobando la caja…' : 'Sin conexión: no se pudo comprobar la caja.'}</span>
        )}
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

      {cajaVieja(caja, ahora) && (
        <p className="notice vc-caja-vieja" role="status">
          <AlertTriangle size={16} aria-hidden="true" /> Esta caja lleva más de 24 horas abierta. Conviene rendirla y cerrarla, y abrir una nueva. Podés seguir vendiendo.
        </p>
      )}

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
          {puedeCortar && <button type="button" className="btn btn-secondary vc-sacar-corte" onClick={() => setCortando({})}><Scissors size={16} aria-hidden="true" /> Sacar un corte de la media res</button>}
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


      {ventanas}

      {agregado && !escaneoMovil && (
        <div key={agregado.id} className="vc-agregado" role="status"><CheckCircle2 size={17} aria-hidden="true" /> <span>Agregado: <b>{agregado.texto}</b></span></div>
      )}

      {/* Pantallas angostas: acceso directo al carrito sin recorrer toda la página. */}
      {cart.length > 0 && !escaneoMovil && !carritoVisible && (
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
