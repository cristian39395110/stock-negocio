
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { money, cantidad as formatoCantidad } from './ComercioUI';
import ProductoForm from './ProductoForm';
import RemitoNuevoRapido from './RemitoNuevoRapido';
import SelectorComprobanteIA from './SelectorComprobanteIA';
import CamaraEscaner from './CamaraEscaner';
import {
  AlertTriangle, Boxes, Calendar, Camera, Check, CheckCircle2, ChevronDown,
  ChevronRight, DollarSign, Droplet, FileText, Layers, Package, PackageCheck, Pencil, Plus,
  Save, Search, Settings2, Sparkles, Trash2, Undo2, X
} from 'lucide-react';
import { calcularPrecio } from '../services/precioPorcentaje';
import {
  analizarCodigoBarras,
  buscarCoincidencias,
  coincidenciaInequivoca,
  contenidoDe,
  crearIndiceCodigos,
  interpretarCompra,
  interpretarRenglon,
  margenSobreVenta,
  mismasPalabras,
  recargoSobreCosto,
  sugerirPresentacion
} from '../services/remitoInterpretacion';
import { altaAutomatica, altaConUnidad } from '../services/plantillasProducto';
import { completarFotosComprobante } from '../services/fotosRemito';
import '../styles/remitosIA.css';
import '../styles/remitosIA-precios.css';

const uuid = () => crypto.randomUUID();

const normalizarNombre = valor =>
  String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(kilos?|kgs?|kg|litros?|lts?|lt|unidades?|uds?)\b/g, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function coincidenciaProducto(texto, productos = []) {
  const nombre = normalizarNombre(texto);

  if (!nombre) return [];

  const palabras = nombre.split(/\s+/).filter(x => x.length >= 3);

  return productos
    .map(producto => {
      const catalogo = normalizarNombre(producto.nombre);
      const palabrasCatalogo = catalogo
        .split(/\s+/)
        .filter(x => x.length >= 3);

      if (!catalogo) return null;

      const coincidencias = palabras.filter(palabra =>
        palabrasCatalogo.some(
          otra =>
            otra === palabra ||
            (palabra.length >= 5 &&
              otra.length >= 5 &&
              (otra.startsWith(palabra) || palabra.startsWith(otra)))
        )
      ).length;

      const puntuacion =
        nombre === catalogo
          ? 100
          : coincidencias > 0
            ? Math.round(
                (coincidencias / Math.max(
                  palabras.length,
                  palabrasCatalogo.length,
                  1
                )) * 90
              )
            : 0;

      return { producto, puntuacion };
    })
    .filter(x => x && x.puntuacion >= 35)
    .sort((a, b) => b.puntuacion - a.puntuacion)
    .slice(0, 5);
}

const numero = valor => {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
};

const porcentaje = valor =>
  valor === null || !Number.isFinite(valor)
    ? 'No calculable'
    : `${valor.toFixed(2)} %`;

const dinero = valor =>
  valor === null || !Number.isFinite(valor)
    ? 'Pendiente'
    : money(valor);

// Redondeo de los precios calculados en masa: de $100 en $100 un tornillo de $40 pasaría a $100,
// así que los precios chicos (ferretería, sueltos) se redondean de a $10.
// Todo precio que sale de un % de venta se redondea a $100 (pedido del negocio).
// Elegible desde el panel "% de venta" (cuánto y hacia dónde). Se recuerda en este navegador.
const PASOS_REDONDEO = [0, 10, 50, 100, 500, 1000];
const redondeoVenta = (() => {
  const inicial = { paso: 100, direccion: 'arriba' };
  try {
    const guardado = JSON.parse(localStorage.getItem('remitoIA.redondeoVenta') || 'null');
    if (guardado && PASOS_REDONDEO.includes(Number(guardado.paso))) inicial.paso = Number(guardado.paso);
    if (guardado && ['arriba', 'cercano', 'abajo'].includes(guardado.direccion)) inicial.direccion = guardado.direccion;
  } catch { /* sin almacenamiento: valores por defecto */ }
  return inicial;
})();
const textoRedondeo = () =>
  redondeoVenta.paso
    ? `redondeado a $${redondeoVenta.paso} ${redondeoVenta.direccion === 'arriba' ? 'hacia arriba' : redondeoVenta.direccion === 'abajo' ? 'hacia abajo' : 'al más cercano'}`
    : 'sin redondeo';

// Medidas que se pueden sumar a un producto nuevo desde la tabla, según su unidad.
const MEDIDAS_EXTRA = {
  L: [[0.5, '1/2 litro'], [0.25, '1/4 litro'], [2, '2 litros'], [5, '5 litros']],
  kg: [[0.5, '1/2 kilo'], [0.25, '1/4 kilo'], [5, '5 kilos']]
};

// Versión compacta para las celdas de la tabla.
const pct = valor =>
  valor === null || !Number.isFinite(valor)
    ? '—'
    : `${valor.toFixed(1)} %`;

/**
 * Preselecciona solo coincidencias inequívocas con presentación compatible.
 * Nunca confirma la fila: el dueño debe validarla antes del ingreso.
 */
function conPreseleccion(remito) {
  if (!remito || remito.estado === 'confirmado') return { remito, cantidad: 0 };

  const productos = remito.productos || [];
  const usadas = new Set(
    (remito.detalles || [])
      .filter(d => !d.excluido && d.revision?.productoId)
      .map(d => `${d.revision.productoId}:${d.revision.presentacionId}`)
  );
  let cantidad = 0;

  const detalles = (remito.detalles || []).map(d => {
    const v = d.revision || {};
    if (
      d.excluido || v.productoId || v.presentacionId || v.nuevo ||
      (d.estadoRevision && d.estadoRevision !== 'pendiente_revision')
    ) return d;

    const mejor = coincidenciaInequivoca(
      buscarCoincidencias(d, productos, d.candidatos || []),
      d
    );
    if (!mejor?.presentacion?.snapshot) return d;

    // El backend rechaza la misma presentación dos veces en un comprobante.
    const clave = `${mejor.producto.id}:${mejor.presentacion.id}`;
    if (usadas.has(clave)) return d;

    const compra = interpretarCompra({
      detalle: d,
      producto: mejor.producto,
      presentacion: mejor.presentacion
    });
    if (compra.errores.length) return d;

    usadas.add(clave);
    cantidad++;

    return {
      ...d,
      revision: {
        ...v,
        productoId: mejor.producto.id,
        presentacionId: mejor.presentacion.id,
        nuevo: null,
        snapshot: mejor.presentacion.snapshot,
        confirmado: false,
        costoRevisado: false,
        precio: { modo: 'mantener' },
        preciosPresentaciones: [],
        aprobarCodigoBarras: false,
        preseleccion: 'automatica'
      }
    };
  });

  return { remito: { ...remito, detalles }, cantidad };
}

// Filas que van al mismo producto: el mismo nuevo (por nombre) o la misma presentación de uno existente.
function filasRepetidas(detalles = []) {
  const grupos = new Map();
  detalles.forEach((d, i) => {
    const v = d.revision || {};
    if (d.excluido) return;
    const clave = v.nuevo && !v.productoId
      ? `n:${normalizarTexto(`${v.nuevo.nombre || ''} ${v.nuevo.marca || ''}`)}`
      : v.productoId ? `p:${v.productoId}:${v.presentacionId || ''}` : null;
    if (!clave) return;
    if (!grupos.has(clave)) grupos.set(clave, { nombre: v.nuevo?.nombre || d.descripcionOriginal, filas: [] });
    grupos.get(clave).filas.push(i);
  });
  return [...grupos.values()].filter(g => g.filas.length > 1);
}

const normalizarTexto = valor =>
  String(valor || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function precioConRecargo(costo, recargo, redondeo, direccion = redondeoVenta.direccion) {
  if (
    costo === null ||
    recargo === null ||
    !Number.isFinite(costo) ||
    !Number.isFinite(recargo)
  ) return null;

  try {
    const resultado = Number(calcularPrecio({
      costo: Math.round(costo * 10000) / 10000,
      porcentaje: recargo,
      redondeo,
      direccion
    }));
    return Number.isFinite(resultado) ? resultado : null;
  } catch (error) {
    console.error('[REMITO IA] Error calculando precio:', {
      costo,
      recargo,
      redondeo,
      mensaje: error.message
    });
    return null;
  }
}

export default function CargaRemitoIA({
  proveedores = [],
  onClose,
  onIngresado
}) {
  const [fotos, setFotos] = useState([]);
  const [remito, setRemito] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [pestanaInicio, setPestanaInicio] = useState('cargar');
  const [filtroHistorial, setFiltroHistorial] = useState({ texto: '', estado: 'todos' });
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false);
  const [nuevo, setNuevo] = useState(null);
  const [nuevoAvanzado, setNuevoAvanzado] = useState(false);

    const [listaProveedores, setListaProveedores] = useState(proveedores);
    useEffect(() => {
    setListaProveedores(actual => {
      const mapa = new Map();

      for (const p of proveedores) {
        mapa.set(Number(p.id), p);
      }

      for (const p of actual) {
        if (!mapa.has(Number(p.id))) {
          mapa.set(Number(p.id), p);
        }
      }

      return Array.from(mapa.values());
    });
  }, [proveedores]);
    const [mostrarNuevoProveedor, setMostrarNuevoProveedor] = useState(false);
  const [nombreNuevoProveedor, setNombreNuevoProveedor] = useState('');
  const [guardandoProveedor, setGuardandoProveedor] = useState(false);
  const [ampliada, setAmpliada] = useState(null);
  const [avanzados, setAvanzados] = useState({});
  const [busquedasProducto, setBusquedasProducto] = useState({});
  const [mostrarBusquedaProducto, setMostrarBusquedaProducto] = useState({});

  const [vistaRevision, setVistaRevision] = useState('tabla');
  // Vista simple (de entrada): solo producto, cantidad, costo, precio y "¿está bien?". Se recuerda por dispositivo.
  const [modoSimple, setModoSimple] = useState(() => {
    try { return localStorage.getItem('remitoIA.modoSimple') !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('remitoIA.modoSimple', modoSimple ? '1' : '0'); } catch { /* sin almacenamiento */ }
  }, [modoSimple]);
  const [filasSeleccionadas, setFilasSeleccionadas] = useState({});
  // % de venta por medida en cada bloque de la tabla; vacío = esa medida no se toca.
  const pctVacio = { envase: '', entero: '', medio: '', cuarto: '' };
  const [pctGeneral, setPctGeneral] = useState({ nuevos: pctVacio, tenes: pctVacio });
  // Vista simple: un solo % de ganancia para todo el bloque.
  const [pctSimple, setPctSimple] = useState({ nuevos: '', tenes: '' });
  // Qué se carga: mercadería (stock + costos + precios) o solo una lista de precios del proveedor.
  const [modoCarga, setModoCarga] = useState('ingreso');
  // pcts: % cambiados a mano por presentación, clave `${fila}:${presentacionId}` → texto escrito.
  const listaVacia = { filtro: 'todos', criterio: 'mantener', pct: '', pcts: {}, elegidos: {}, vinculos: {}, verNoTenes: false };
  const [lista, setLista] = useState(listaVacia);
  // Redondeo de los precios calculados por %: cuánto ($10, $100...) y hacia dónde. Vale para todos los bloques.
  const [redondeoSel, setRedondeoSel] = useState({ ...redondeoVenta });
  const cambiarRedondeo = cambio => {
    Object.assign(redondeoVenta, cambio);
    try { localStorage.setItem('remitoIA.redondeoVenta', JSON.stringify(redondeoVenta)); } catch { /* sin almacenamiento */ }
    setRedondeoSel({ ...redondeoVenta });
  };
  // Bloques de la tabla rápida abiertos: los que ya tenés arrancan cerrados.
  const [bloquesAbiertos, setBloquesAbiertos] = useState({ tenes: false, revisar: true, nuevos: true, excluidos: false });
  // Unidad con la que "Vincular y crear nuevos" arma los productos: 'auto' (lee el nombre), 'liquido', 'bolsa' o 'unidad'.
  const [unidadMasiva, setUnidadMasiva] = useState('auto');
  const [escanerFila, setEscanerFila] = useState(null);
  const [filtroTexto, setFiltroTexto] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('todos');
  const [filaAbierta, setFilaAbierta] = useState(null);
  // Texto que se está escribiendo en "% sobre precio anterior" (clave fila:presentación).
  const [pctBorrador, setPctBorrador] = useState({});

  // Se recalculan solo cuando cambia el catálogo o los renglones leídos,
  // no en cada edición de cantidad, costo o precio.
  const clavesRenglones = (remito?.detalles || [])
    .map(d => `${d.id}|${d.descripcionOriginal}|${(d.candidatos || []).length}`)
    .join('\n');

  const coincidenciasPorFila = useMemo(
    () => (remito?.detalles || []).map(d =>
      buscarCoincidencias(d, remito?.productos || [], d.candidatos || [])
    ),
    [remito?.productos, clavesRenglones]
  );

  // Una coincidencia de otro tamaño (Agro Can 15 kg contra tu Agro Can 20 kg) es otra bolsa con otro
  // precio: se trata como producto nuevo y se muestra como pista ("parecido a…"), no como coincidencia.
  const esOtroTamano = (c, d) => {
    if (c.fuerte) return false;
    if (c.incompatible) return true;
    const leido = contenidoDe([d?.descripcionOriginal, d?.datosExtraidos?.contenido].filter(Boolean).join(' '));
    const delProducto = contenidoDe(c.producto?.nombre || '');
    return !!(leido && delProducto && leido.unidad === delProducto.unidad && Math.abs(leido.valor - delProducto.valor) > 0.001);
  };
  const coincidenciasReales = useMemo(
    () => coincidenciasPorFila.map((lista, i) => (lista || []).filter(c => !esOtroTamano(c, remito?.detalles?.[i]))),
    [coincidenciasPorFila]
  );
  const parecidosOtroTamano = useMemo(
    () => coincidenciasPorFila.map((lista, i) => (lista || []).filter(c => esOtroTamano(c, remito?.detalles?.[i]))),
    [coincidenciasPorFila]
  );

  // Apenas termina el análisis: vincula lo que ya tenés y arma los nuevos (lo que no se parece a nada
  // o solo se parece en otro tamaño). Para revisar queda solo lo dudoso. Todo es borrador hasta confirmar.
  const autoArmar = useRef(false);
  useEffect(() => {
    if (!autoArmar.current || !remito || busy || remito.estado === 'confirmado') return;
    autoArmar.current = false;
    crearNuevosSeleccionados({ todas: true, automatico: true });
  }, [remito?.id, busy, coincidenciasReales]);

  const indiceCodigos = useMemo(
    () => crearIndiceCodigos(remito?.productos || []),
    [remito?.productos]
  );

  function preseleccionarCoincidenciasSeguras() {
    if (!remito || busy) return;
    const resultado = conPreseleccion(remito);
    setRemito(resultado.remito);
    setError('');
    setMensaje(
      resultado.cantidad
        ? `Se preseleccionaron ${resultado.cantidad} coincidencias inequívocas. Verificalas y validá cada fila antes de confirmar.`
        : 'No hay coincidencias inequívocas pendientes. Elegí manualmente los productos restantes.'
    );
  }

  function indicesSeleccionados() {
    return (remito?.detalles || [])
      .map((d, i) => ({ d, i }))
      .filter(({ d, i }) => !d.excluido && filasSeleccionadas[i] === true)
      .map(({ i }) => i);
  }

  
  function vincularCoincidenciasExactas() {
    if (!remito || busy) return;

    let vinculados = 0;

    setRemito(actual => {
      if (!actual) return actual;

      const utilizados = new Set(
        actual.detalles
          .filter(d => !d.excluido && d.revision?.productoId)
          .map(d => Number(d.revision.productoId))
      );

      const nuevosDetalles = actual.detalles.map(d => {
        const revision = d.revision || {};

        if (
          d.excluido ||
          revision.nuevo ||
          revision.productoId ||
          revision.presentacionId
        ) return d;

        const descripcion = normalizarNombre(
          d.descripcionOriginal || d.datosExtraidos?.descripcion
        );

        const candidatosValidos = (d.candidatos || []).filter(c => {
          const producto = actual.productos.find(
            p => Number(p.id) === Number(c.productoId)
          );

          const presentacion = producto?.presentaciones?.find(
            pr => Number(pr.id) === Number(c.presentacionId)
          );

          if (!producto || !presentacion || presentacion.activo === false) {
            return false;
          }

          if (c.diferencias?.length) return false;

          const nombre = normalizarNombre(producto.nombre);

          if (!descripcion || descripcion !== nombre) return false;

          const texto = `${d.descripcionOriginal || ''} ${d.datosExtraidos?.contenido || ''}`;

          const peso = texto.match(
            /(\d+(?:[.,]\d+)?)\s*(kg|kilos?|litros?|lts?)\b/i
          );

          // Si el remito indica contenido, debe coincidir.
          if (peso) {
            const contenido = Number(peso[1].replace(',', '.'));
            const factor = Number(presentacion.factor);

            if (
              !Number.isFinite(factor) ||
              Math.abs(contenido - factor) > 0.001
            ) return false;
          } else {
            // Sin contenido comprobable no vinculamos automáticamente.
            return false;
          }

          return true;
        });

        if (candidatosValidos.length !== 1) return d;

        const candidato = candidatosValidos[0];

        if (utilizados.has(Number(candidato.productoId))) return d;

        const producto = actual.productos.find(
          p => Number(p.id) === Number(candidato.productoId)
        );

        const presentacion = producto?.presentaciones.find(
          pr => Number(pr.id) === Number(candidato.presentacionId)
        );

        utilizados.add(Number(candidato.productoId));
        vinculados++;

        return {
          ...d,
          revision: {
            ...revision,
            productoId: producto.id,
            presentacionId: presentacion.id,
            nuevo: null,
            snapshot: presentacion.snapshot || null,
            confirmado: false,
            costoRevisado: false,
            precio: { modo: 'mantener' },
            preciosPresentaciones: [],
            aprobarCodigoBarras: false
          }
        };
      });

      return { ...actual, detalles: nuevosDetalles };
    });

    setError('');
    setMensaje(
      'Se aplicaron únicamente las coincidencias exactas y únicas. Revisá los productos vinculados antes de confirmar.'
    );
  }


  function seleccionarTodasLasFilas(valor) {
    if (!valor) {
      setFilasSeleccionadas({});
      return;
    }

    const seleccion = {};
    (remito?.detalles || []).forEach((d, i) => {
      if (!d.excluido) seleccion[i] = true;
    });
    setFilasSeleccionadas(seleccion);
  }


// % por medida (envase completo, 1 L/kg/un, 1/2, 1/4) a las filas seleccionadas del bloque, o a todo el bloque.
// Una medida con el campo vacío no se toca. Después cada precio se puede ajustar en su fila.
function aplicarRecargosMasivos(bloque, indicesBloque, valoresFijos = null) {
  const marcadas = valoresFijos ? [] : indicesBloque.filter(i => filasSeleccionadas[i] === true);
  const indices = marcadas.length ? marcadas : indicesBloque;
  const valores = valoresFijos || Object.fromEntries(
    Object.entries(pctGeneral[bloque]).map(([k, t]) => [k, String(t).trim() === '' ? null : numero(String(t).replace(',', '.'))])
  );

  if (!indices.length) {
    setError('No hay productos para aplicar el porcentaje.');
    return;
  }
  if (Object.values(valores).every(x => x === null)) {
    setError('Escribí al menos un porcentaje.');
    return;
  }
  if (Object.values(valores).some(x => x !== null && !(x >= 0))) {
    setError('Ingresá porcentajes válidos.');
    return;
  }

  const recargoPara = factor => {
    if (factor > 1) return valores.envase;
    if (Math.abs(factor - 1) < 0.0005) return valores.entero;
    if (Math.abs(factor - 0.5) < 0.0005) return valores.medio;
    if (Math.abs(factor - 0.25) < 0.0005) return valores.cuarto;
    return null;
  };

  setRemito(actual => ({
    ...actual,
    detalles: actual.detalles.map((d, i) => {
      if (!indices.includes(i) || d.excluido) return d;

      const v = d.revision || {};

      // Producto nuevo: el precio de cada presentación sale del costo del remito llevado a su tamaño
      // (pack ÷ unidades, bidón ÷ litros, rollo ÷ metros) con el % de envase o de suelto.
      if (v.nuevo) {
        const lista = v.nuevo.presentaciones || [];
        const compra = lista[Number(v.nuevo.presentacionCompraIndex) || 0];
        const factorCompra = numero(compra?.factor);
        const costoBase = numero(v.costoCompra) > 0 && factorCompra > 0 ? numero(v.costoCompra) / factorCompra : null;
        if (costoBase === null) return d;
        const presentaciones = lista.map(pr => {
          const factor = numero(pr.factor);
          const recargo = recargoPara(factor);
          if (pr.activo === false || !(factor > 0) || recargo === null) return pr;
          const precio = precioConRecargo(costoBase * factor, recargo, redondeoVenta.paso);
          return precio > 0 ? { ...pr, precioVenta: String(precio), porcentajeRecargo: recargo, redondeoPrecio: redondeoVenta.paso } : pr;
        });
        const base = presentaciones.find(pr => Number(pr.factor) === 1 && !pr.requiereCerrado && pr.activo !== false);
        return {
          ...d,
          revision: {
            ...v,
            confirmado: false,
            nuevo: { ...v.nuevo, presentaciones, ...(base ? { precioVenta: base.precioVenta } : {}) }
          }
        };
      }

      const producto = actual.productos.find(
        p => Number(p.id) === Number(v.productoId)
      );

      const compra = producto?.presentaciones?.find(
        p => Number(p.id) === Number(v.presentacionId)
      );

      if (!compra || !(numero(v.costoCompra) > 0)) {
        return d;
      }

      const decisiones = [...(v.preciosPresentaciones || [])];

      for (const pr of producto.presentaciones || []) {
        if (pr.activo === false) continue;

        const factor = numero(pr.factor);
        const recargo = recargoPara(factor);
        if (!(factor > 0) || recargo === null) continue;

        const entrada = {
          presentacionId: Number(pr.id),
          precio: { modo: 'recargo', valor: recargo, redondeo: redondeoVenta.paso, direccion: redondeoVenta.direccion, aprobado: false }
        };

        const posicion = decisiones.findIndex(
          x => Number(x.presentacionId) === Number(pr.id)
        );

        if (posicion >= 0) {
          decisiones[posicion] = entrada;
        } else {
          decisiones.push(entrada);
        }
      }

      return {
        ...d,
        revision: {
          ...v,
          confirmado: false,
          precio: { modo: 'mantener' },
          preciosPresentaciones: decisiones
        }
      };
    })
  }));

  setError('');
  setMensaje(
    `Porcentaje aplicado a ${indices.length} productos (${textoRedondeo()}). ` +
    'Los nuevos quedan listos; en los que ya tenías, aprobá los precios antes de ingresar la mercadería.'
  );
}


  // Un solo paso para todo el remito, en orden: 1) vincula las filas que son productos que ya tenés
  // (solo coincidencias inequívocas, como "Preseleccionar coincidencias seguras") y 2) crea los nuevos
  // de las filas que quedan, con lo mismo que propone la carga rápida. Con filas seleccionadas, solo esas.
  // No crea filas que se parecen a un producto existente (eso se vincula a mano) ni las que necesitan datos.
  function crearNuevosSeleccionados({ todas = false, automatico = false } = {}) {
    if (!remito || (busy && !automatico)) return;
    const seleccion = todas ? [] : indicesSeleccionados();
    const elegida = i => !seleccion.length || seleccion.includes(i);
    // Ve todas las filas (para no usar dos veces la misma presentación), pero solo se toman los
    // vínculos de las filas elegidas.
    const vinculado = conPreseleccion(remito);
    const filas = remito.detalles.map((d, i) => (elegida(i) ? vinculado.remito.detalles[i] : d));
    const vinculados = filas.filter((d, i) => d.revision?.productoId && !remito.detalles[i].revision?.productoId).length;
    // Con una unidad elegida, los nuevos ya armados con otra unidad se rearman (de las filas elegidas).
    const rearmar = i => {
      const v = filas[i].revision || {};
      return unidadMasiva !== 'auto' && !!v.nuevo && v.nuevo.tipoComercial !== unidadMasiva;
    };
    const candidatas = filas.map((_, i) => i).filter(i => {
      const d = filas[i], v = d.revision || {};
      return elegida(i) && !d.excluido && ((!v.nuevo && !v.productoId) || rearmar(i));
    });

    let creados = 0;
    const pendientes = [], parecidos = [], dudosos = [];
    const detallesFinales = filas.map((d, i) => {
      if (!candidatas.includes(i)) return d;
      const v = d.revision || {};
      if (!v.nuevo && (coincidenciasReales[i] || []).some(c => c.fuerte || c.puntos >= 75)) {
        parecidos.push(i + 1);
        return d;
      }
      const datosAlta = {
        nombre: v.nuevo?.nombre || d.descripcionOriginal,
        datosExtraidos: d.datosExtraidos || {},
        costoEnvase: v.costoCompra,
        productos: remito.productos || []
      };
      const alta = unidadMasiva === 'auto'
        ? altaAutomatica(datosAlta)
        : altaConUnidad({ ...datosAlta, tipo: unidadMasiva, respetarNombre: true });
      const armado = alta.datos ? cambiosProductoNuevo(alta.datos) : { error: alta.errores[0] };
      if (armado.error) {
        pendientes.push(`fila ${i + 1}: ${armado.error}`);
        return d;
      }
      creados++;
      if (alta.dudas.length) dudosos.push(i + 1);
      return { ...d, revision: { ...v, ...armado.cambios } };
    });
    setRemito(actual => ({ ...actual, detalles: detallesFinales }));

    const partes = [];
    if (automatico) partes.push('Clasificación automática lista: revisá el resumen de arriba.');
    if (vinculados) partes.push(`Se vincularon ${vinculados} productos que ya tenías (verificalos).`);
    partes.push(`Se armaron ${creados} productos nuevos con tus márgenes habituales.`);
    if (dudosos.length) partes.push(`Mirá el envase de las filas ${dudosos.join(', ')}: puede ser precio por litro o por kilo.`);
    if (parecidos.length) partes.push(`Filas ${parecidos.join(', ')}: se parecen a productos que ya tenés; vinculalas o creálas a mano.`);
    if (pendientes.length) partes.push(`Para completar a mano: ${pendientes.slice(0, 4).join('; ')}${pendientes.length > 4 ? ` y ${pendientes.length - 4} más` : ''}.`);
    setError('');
    setMensaje(partes.join(' '));
  }

  // Junta cada grupo de filas repetidas en la primera: suma cantidades y promedia el costo por lo comprado.
  // Las demás quedan excluidas (se pueden volver a incluir). El servidor no acepta el mismo producto dos veces.
  function unificarRepetidos() {
    if (!remito || busy) return;
    const grupos = filasRepetidas(remito.detalles);
    if (!grupos.length) return;
    const cambios = {};
    for (const { filas } of grupos) {
      const datos = filas.map(i => ({ cant: numero(remito.detalles[i].revision?.cantidad) || 0, costo: numero(remito.detalles[i].revision?.costoCompra) }));
      const cantidad = datos.reduce((s, x) => s + x.cant, 0);
      const conCosto = datos.filter(x => x.costo > 0);
      const unidades = conCosto.reduce((s, x) => s + x.cant, 0);
      const costo = unidades > 0 ? conCosto.reduce((s, x) => s + x.cant * x.costo, 0) / unidades : null;
      const [primera, ...resto] = filas;
      cambios[primera] = { cantidad: String(Math.round(cantidad * 1000) / 1000), ...(costo ? { costoCompra: String(Math.round(costo * 100) / 100) } : {}) };
      for (const i of resto) cambios[i] = 'excluir';
    }
    setRemito(actual => ({
      ...actual,
      detalles: actual.detalles.map((d, i) => {
        if (cambios[i] === 'excluir') return { ...d, excluido: true };
        if (!cambios[i]) return d;
        return { ...d, revision: { ...(d.revision || {}), ...cambios[i], confirmado: false, costoRevisado: false } };
      })
    }));
    setFilasSeleccionadas(s => Object.fromEntries(Object.entries(s).filter(([i]) => cambios[i] !== 'excluir')));
    if (filtroTexto) setFiltroTexto('');
    setError('');
    setMensaje(`Se unificaron ${grupos.length} productos repetidos. Revisá la cantidad y validá esas filas.`);
  }

  // Aprueba los precios cambiados (con precio válido) de un producto existente; null si no se puede calcular.
  function decisionesAprobadas(v, productos) {
    const p = productos.find(x => Number(x.id) === Number(v.productoId));
    const compra = p?.presentaciones?.find(x => Number(x.id) === Number(v.presentacionId));
    const factorCompra = numero(compra?.factor);
    if (!compra || !(numero(v.costoCompra) > 0) || !(factorCompra > 0)) return null;
    const costoBase = numero(v.costoCompra) / factorCompra;

    return (v.preciosPresentaciones || []).map(x => {
      const pr = p.presentaciones.find(y => Number(y.id) === Number(x.presentacionId));
      if (!pr || x.precio?.modo === 'mantener') return x;

      const decision = x.precio || {};
      const costoNuevo = costoBase * Number(pr.factor);
      let precioFinal = null;
      if (decision.modo === 'recargo') {
        const recargo = numero(decision.valor);
        if (recargo !== null && recargo >= 0) {
          precioFinal = precioConRecargo(costoNuevo, recargo, decision.redondeo ?? pr.redondeoPrecio, decision.direccion);
        }
      } else if (decision.modo === 'manual') {
        precioFinal = numero(decision.valor);
      } else if (decision.modo === 'anterior') {
        precioFinal = precioConRecargo(costoNuevo, numero(pr.porcentajeRecargo), decision.redondeo ?? pr.redondeoPrecio, decision.direccion);
      }
      return precioFinal > 0 ? { ...x, precio: { ...decision, aprobado: true } } : x;
    });
  }

  // "OK a todo el bloque": aprueba los precios cambiados y valida cada fila que cumple los controles
  // (cantidad, costo, precios y unidades). Las que tienen algún problema quedan pendientes con su aviso.
  function okBloque(indices) {
    if (!remito || busy) return;
    let ok = 0;
    const detallesNuevos = remito.detalles.map((d, i) => {
      if (!indices.includes(i) || d.excluido || estaListo(d)) return d;
      const v = d.revision || {};
      let revision = v;
      if (v.productoId && !v.nuevo) {
        const decisiones = decisionesAprobadas(v, remito.productos || []);
        if (!decisiones) return d;
        revision = { ...v, preciosPresentaciones: decisiones };
      }
      const candidata = { ...d, revision: { ...revision, costoRevisado: true, confirmado: true } };
      if (!estaListo(candidata, i)) return d;
      ok++;
      return candidata;
    });
    setRemito(actual => ({ ...actual, detalles: detallesNuevos }));
    const quedan = indices.filter(i => !remito.detalles[i].excluido && !estaListo(detallesNuevos[i], i)).length;
    setError('');
    setMensaje(
      `Se dio OK a ${ok} productos.` +
      (quedan ? ` ${quedan} quedan pendientes: abrí su fila para ver qué falta.` : '')
    );
  }

  function aprobarPreciosSeleccionados() {
    const indices = indicesSeleccionados();

    if (!indices.length) {
      setError('Seleccioná productos para aprobar precios.');
      return;
    }



    setRemito(actual => ({
      ...actual,
      detalles: actual.detalles.map((d, i) => {
        if (!indices.includes(i) || d.excluido) return d;

        const v = d.revision || {};
        if (v.nuevo) return d;

        const decisiones = decisionesAprobadas(v, actual.productos);
        if (!decisiones) return d;

        return {
          ...d,
          revision: {
            ...v,
            confirmado: false,
            preciosPresentaciones: decisiones
          }
        };
      })
    }));

    setError('');
    setMensaje(
      'Aprobación de precios aplicada a las presentaciones válidas. Revisá el resultado antes de confirmar el ingreso.'
    );
  }

  function validarFilasSeleccionadas() {
    const indices = indicesSeleccionados();

    if (!indices.length) {
      setError('Seleccioná productos para revisar.');
      return;
    }

    setRemito(actual => ({
      ...actual,
      detalles: actual.detalles.map((d, i) => {
        if (!indices.includes(i)) return d;

        const v = d.revision || {};
        const p = actual.productos.find(
          x => Number(x.id) === Number(v.productoId)
        );
        const pr = p?.presentaciones?.find(
          x => Number(x.id) === Number(v.presentacionId)
        );

        if (
          v.nuevo ||
          !p || !pr ||
          !(numero(v.cantidad) > 0) ||
          !(numero(v.costoCompra) > 0)
        ) return d;

        const decisionesValidas = (v.preciosPresentaciones || [])
          .every(x => {
            const decision = x.precio || {};
            return decision.modo === 'mantener' ||
              decision.aprobado === true;
          });

        if (!decisionesValidas) return d;

        // Unidades incompatibles o códigos en conflicto quedan pendientes.
        if (revisarFila(d, i).errores.length) return d;

        return {
          ...d,
          revision: {
            ...v,
            costoRevisado: true,
            confirmado: true
          }
        };
      })
    }));

    setError('');
    setMensaje(
      'Se marcaron como revisados los productos que cumplen las validaciones básicas. Comprobá los pendientes.'
    );
  }

  const clave = useRef(uuid());
  const bloqueado = useRef(false);
  const urls = useRef([]);

  const navegacionPendiente = useRef(null);

  useEffect(() => {
    if (!remito || navegacionPendiente.current === null) return;

    const indiceAceptado = navegacionPendiente.current;

    const pendientesActuales = remito.detalles
      .map((d, i) => ({ d, i }))
      .filter(({ d }) => !d.excluido && !estaListo(d))
      .map(({ i }) => i);

    // Esperar hasta que el producto realmente esté aceptado.
    if (pendientesActuales.includes(indiceAceptado)) return;

    navegacionPendiente.current = null;

    // Buscar el siguiente pendiente después del producto aceptado.
    // Si no hay, buscar desde el principio.
    const siguienteIndice =
      pendientesActuales.find(i => i > indiceAceptado) ??
      pendientesActuales[0];

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const destino = siguienteIndice !== undefined
          ? document.getElementById(
              `remito-producto-${siguienteIndice}`
            )
          : document.querySelector('.remitos-ia-confirmacion');

        destino?.scrollIntoView({
          behavior: 'auto',
          block: 'start'
        });
      });
    });
  }, [remito]);

  useEffect(() => {
    cargarHistorial();
    return () => urls.current.forEach(URL.revokeObjectURL);
  }, []);

  // Solo remitos sin confirmar: no tocaron stock, costos ni precios.
  async function borrarRemito(item) {
    if (busy || item.estado === 'confirmado') return;
    const nombre = item.numeroComprobante ? `el remito N° ${item.numeroComprobante}` : `la carga #${item.id}`;
    if (!window.confirm(`¿Borrar ${nombre}? No ingresó al stock; se pierde lo que revisaste.`)) return;
    try {
      await apiFetch(`/remitos-ia/${item.id}`, { method: 'DELETE' });
      if (remito?.id === item.id) {
        setRemito(null);
        setNuevo(null);
        setNuevoAvanzado(false);
        setAvanzados({});
        setPestanaInicio('anteriores');
      }
      setMensaje(`Se borró ${nombre}.`);
      setError('');
      await cargarHistorial();
    } catch (e) {
      setError(e.message);
    }
  }

  async function cargarHistorial() {
    try {
      const r = await apiFetch('/remitos-ia');
      setHistorial(r.remitos || []);
    } catch (e) {
      setError(e.message);
    }
  }

  async function ejecutar(fn) {
    if (bloqueado.current) return;
    bloqueado.current = true;
    setBusy(true);
    setError('');
    setMensaje('');

    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      bloqueado.current = false;
      setBusy(false);
    }
  }

function agregar(files) {
  const arr = Array.from(files || []);
  if (!arr.length) return;

  const todos = [...fotos.map(f => f.archivo), ...arr];

  const imagenes = [
    'image/jpeg',
    'image/png',
    'image/webp'
  ];

  const documentos = [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ];

  const tiposPermitidos = [...imagenes, ...documentos];
  const docs = todos.filter(f => documentos.includes(f.type));

  if (
    todos.length > 6 ||
    todos.some(f =>
      f.size > 8 * 1024 * 1024 ||
      !tiposPermitidos.includes(f.type)
    ) ||
    todos.reduce((s, f) => s + f.size, 0) >
      24 * 1024 * 1024
  ) {
    setError('Máximo 6 archivos, 8 MB cada uno y 24 MB en total.');
    return;
  }

  if (docs.length && todos.length > 1) {
    setError(
      'Podés cargar varias fotografías o un solo PDF/Excel.'
    );
    return;
  }

  const nuevas = arr.map(archivo => ({
    archivo,
    url: imagenes.includes(archivo.type)
      ? URL.createObjectURL(archivo)
      : null
  }));

  urls.current.push(
    ...nuevas.filter(f => f.url).map(f => f.url)
  );

  setFotos(actual => [...actual, ...nuevas]);
  clave.current = uuid();
  setError('');
}

  function eliminar(i) {
    const foto = fotos[i];
    if (!foto) return;

    URL.revokeObjectURL(foto.url);
    setFotos(actual => actual.filter((_, j) => j !== i));
    if (ampliada === foto.url) setAmpliada(null);
    clave.current = uuid();
  }

  function actualizar(i, cambios) {
    setRemito(r => ({
      ...r,
      detalles: r.detalles.map((d, j) =>
        i === j
          ? { ...d, revision: { ...d.revision, ...cambios } }
          : d
      )
    }));
  }

  function excluir(i, valor) {
    setRemito(r => ({
      ...r,
      detalles: r.detalles.map((d, j) =>
        i === j ? { ...d, excluido: valor } : d
      )
    }));
  }

  async function analizar() {
    await ejecutar(async () => {
      const form = new FormData();
      form.append('claveIdempotencia', clave.current);
      form.append('modo', modoCarga);
      fotos.forEach(f => form.append('imagenes', f.archivo));

      const r = await apiFetch('/remitos-ia/analizar', {
        method: 'POST',
        body: form
      });
      autoArmar.current = r.remito?.estado !== 'confirmado' && r.remito?.modoCarga !== 'precios';
      setLista(listaVacia);

      const preparado = conPreseleccion(r.remito);
      setRemito(preparado.remito);
      setAvanzados({});
      await cargarHistorial();

      if (preparado.cantidad) {
        setMensaje(
          `Se preseleccionaron ${preparado.cantidad} coincidencias inequívocas. Verificalas antes de confirmar.`
        );
      }
    });
  }

  async function guardar() {
    const r = await apiFetch(`/remitos-ia/${remito.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...remito,
        detalles: remito.detalles.map(d => ({
          id: d.id,
          excluido: d.excluido,
          revision: d.revision
        }))
      })
    });

    setRemito(r.remito);
    return r.remito;
  }

  // opciones.manual: el dueño eligió el producto buscándolo en el inventario.
  // En ese caso se propone renombrarlo con el nombre del remito.
  function seleccionar(i, productoId, presentacionId, opciones = {}) {
    const p = remito.productos.find(
      p => p.id === Number(productoId)
    );
    const pr = p?.presentaciones.find(
      pr => pr.id === Number(presentacionId)
    );

    // Evita aceptar inadvertidamente una bolsa de 22 kg
    // cuando el remito dice 15 kg.
    if (pr) {
      const detalle = remito.detalles[i];
      const texto = `${detalle?.descripcionOriginal || ''} ${detalle?.datosExtraidos?.contenido || ''}`;
      const unidad = String(p?.unidadBase || '').toLowerCase();

      const patron = unidad === 'kg'
        ? /(\d+(?:[.,]\d+)?)\s*(kg|kilos?|gr|gramos?|g)\b/i
        : ['litro', 'l'].includes(unidad)
          ? /(\d+(?:[.,]\d+)?)\s*(litros?|lts?|lt|l|ml|mililitros?)\b/i
          : null;

      const detectado = patron?.exec(texto);

      let contenidoDetectado = null;

      if (detectado) {
        contenidoDetectado = Number(
          detectado[1].replace(',', '.')
        );

        const unidadDetectada = detectado[2].toLowerCase();

        if (/^(gr|gramos?|g)$/.test(unidadDetectada)) {
          contenidoDetectado /= 1000;
        }

        if (/^(ml|mililitros?)$/.test(unidadDetectada)) {
          contenidoDetectado /= 1000;
        }
      }

      if (
        detectado &&
        Number(pr.factor) > 0 &&
        Math.abs(
          contenidoDetectado -
          Number(pr.factor)
        ) > 0.001
      ) {
        if (!window.confirm(
          `Atención: el remito indica ${detectado[1]} ${unidad}, pero elegiste ${pr.factor} ${unidad}. ¿Confirmás que es la presentación correcta?`
        )) return;
      }
    }

    // Cambiar solo la presentación conserva la decisión de renombrar.
    const revisionActual = remito.detalles[i]?.revision || {};
    const cambiaProducto =
      Number(revisionActual.productoId) !== Number(p?.id);
    const nombreRemito = String(
      remito.detalles[i]?.descripcionOriginal || ''
    ).trim().slice(0, 200);

    actualizar(i, {
      productoId: p?.id || null,
      presentacionId: pr?.id || null,
      nuevo: null,
      confirmado: false,
      costoRevisado: false,
      snapshot: pr?.snapshot || null,
      precio: { modo: 'mantener' },
      preciosPresentaciones: [],
      aprobarCodigoBarras: false,
      preseleccion: null,
      ...(cambiaProducto
        ? {
            presentacionCodigoId: null,
            actualizarNombre:
              opciones.manual === true &&
              !!p &&
              !!nombreRemito &&
              mismoNombre(nombreRemito, p.nombre) === false,
            nombreProducto: nombreRemito
          }
        : {})
    });
  }

  const mismoNombre = (a, b) =>
    String(a || '').trim().toLowerCase() ===
    String(b || '').trim().toLowerCase();

  function cambiarRenombre(i, d, cambios) {
    const v = d.revision || {};
    actualizar(i, {
      nombreProducto:
        v.nombreProducto ??
        String(d.descripcionOriginal || '').trim().slice(0, 200),
      ...cambios,
      confirmado: false
    });
  }

  function renderRenombre(i, d, producto, bloqueado) {
    const v = d.revision || {};
    const activo = v.actualizarNombre === true;

    return (
      <div className="ria-renombre">
        <label className="remito-tabla-check">
          <input
            type="checkbox"
            aria-label={`Renombrar producto fila ${i + 1}`}
            checked={activo}
            disabled={bloqueado}
            onChange={e =>
              cambiarRenombre(i, d, { actualizarNombre: e.target.checked })
            }
          />
          Renombrar con el nombre del remito
        </label>

        {activo && (
          <>
            <input
              type="text"
              maxLength={200}
              aria-label={`Nombre nuevo fila ${i + 1}`}
              value={v.nombreProducto ?? ''}
              disabled={bloqueado}
              onChange={e =>
                cambiarRenombre(i, d, { nombreProducto: e.target.value })
              }
            />
            <small className="ria-gris">
              {producto.nombre} → {String(v.nombreProducto || '').trim() || '…'}
            </small>
          </>
        )}
      </div>
    );
  }

  function desvincular(i) {
    actualizar(i, {
      productoId: null,
      presentacionId: null,
      snapshot: null,
      confirmado: false,
      costoRevisado: false,
      precio: { modo: 'mantener' },
      preciosPresentaciones: [],
      aprobarCodigoBarras: false,
      preseleccion: null,
      actualizarNombre: false,
      presentacionCodigoId: null
    });
  }

  function descartarNuevo(i) {
    actualizar(i, {
      nuevo: null,
      confirmado: false,
      costoRevisado: false,
      aprobarCodigoBarras: false
    });
  }

  /**
   * Interpretación de unidades, código de barras y bloqueos de una fila.
   * errores: impiden validar (el backend también los rechazaría).
   */
  function revisarFila(d, i) {
    const v = d.revision || {};
    const a = datosFila(d);
    const esNuevo = !!v.nuevo;

    const presCompraNuevo = esNuevo
      ? (v.nuevo.presentaciones || [])[Number(v.nuevo.presentacionCompraIndex) || 0] || null
      : null;

    const compra = interpretarCompra({
      detalle: d,
      producto: esNuevo
        ? {
            unidadBase: v.nuevo.unidadBase,
            controlEnvases: v.nuevo.controlEnvases,
            permiteDecimal: v.nuevo.permiteDecimal,
            presentaciones: v.nuevo.presentaciones
          }
        : a.p || null,
      presentacion: esNuevo ? presCompraNuevo : a.pr || null,
      cantidad: v.cantidad,
      costo: v.costoCompra
    });

    const codigoTexto = String(
      v.codigoBarras ?? d.datosExtraidos?.codigoBarras ?? ''
    ).trim();

    const otrosRenglones = (remito?.detalles || [])
      .map((x, j) => ({ x, j }))
      .filter(({ x, j }) =>
        j !== i && !x.excluido && x.revision?.aprobarCodigoBarras === true
      )
      .map(({ x, j }) => ({
        codigo: String(x.revision?.codigoBarras ?? '').trim(),
        fila: j + 1
      }))
      .filter(o => o.codigo);

    // Presentación que recibe el código: la elegida o, si no, la de compra.
    const presCodigo = esNuevo
      ? (Number.isInteger(v.presentacionCodigoIndex)
          ? (v.nuevo.presentaciones || [])[v.presentacionCodigoIndex]
          : null) || presCompraNuevo
      : (v.presentacionCodigoId
          ? a.p?.presentaciones?.find(pr => Number(pr.id) === Number(v.presentacionCodigoId))
          : null) || a.pr || null;

    const codigo = analizarCodigoBarras({
      codigo: codigoTexto,
      indice: indiceCodigos,
      producto: esNuevo ? null : a.p || null,
      presentacion: esNuevo ? null : presCodigo,
      detalle: d,
      otrosRenglones
    });

    const errores = [...compra.errores];

    if (v.aprobarCodigoBarras === true && !codigo.aprobable) {
      errores.push(`Código de barras: ${codigo.mensaje}`);
    }

    // Mismas reglas que valida el backend al renombrar.
    if (!esNuevo && a.p && v.actualizarNombre === true) {
      const nombre = String(v.nombreProducto || '').trim();
      const ocupado = (remito?.productos || []).find(
        x => Number(x.id) !== Number(a.p.id) && mismoNombre(x.nombre, nombre)
      );
      const otroRenglon = (remito?.detalles || []).find((x, j) =>
        j !== i && !x.excluido &&
        x.revision?.actualizarNombre === true &&
        Number(x.revision?.productoId) === Number(a.p.id) &&
        !mismoNombre(x.revision?.nombreProducto, nombre)
      );

      if (!nombre) errores.push('Escribí el nombre nuevo del producto.');
      else if (ocupado) errores.push(`Ya existe otro producto llamado "${ocupado.nombre}".`);
      if (otroRenglon) errores.push('Otro renglón renombra este producto con un nombre distinto.');
    }

    return { v, a, esNuevo, presCompraNuevo, presCodigo, compra, codigoTexto, codigo, errores };
  }

  function motivosPendientes(d, r) {
    if (d.excluido) return [];

    const { v, a, esNuevo, errores } = r;
    const motivos = [];

    if (esNuevo) {
      if (!v.nuevo?.nombre || !v.nuevo?.presentaciones?.length) {
        motivos.push('Completá el producto nuevo');
      }
    } else if (!a.p) {
      motivos.push('Asociá un producto o creá uno nuevo');
    } else if (!a.pr) {
      motivos.push('Elegí la presentación de compra');
    }

    if (!(a.cantidad > 0)) motivos.push('Ingresá la cantidad');
    if (!(a.costoCompra > 0)) motivos.push('Ingresá el costo');

    motivos.push(...errores);

    if (!esNuevo && a.p && a.pr) {
      for (const item of a.presentaciones) {
        if (!precioValido(item)) {
          motivos.push(`Aprobá o descartá el precio de ${item.nombre}`);
        }
      }
    }

    if (esNuevo) {
      for (const pr of v.nuevo.presentaciones || []) {
        if (pr.activo !== false && !(numero(pr.precioVenta) > 0)) {
          motivos.push(`Poné el precio de ${pr.nombre}`);
        }
      }
    }

    return motivos;
  }


    function confirmarProductoSugerido(i, producto) {
    if (!producto) return;

    const presentaciones = (producto.presentaciones || [])
      .filter(p => p.activo !== false);

    setBusquedasProducto(actual => ({
      ...actual,
      [i]: producto.nombre
    }));

    setMostrarBusquedaProducto(actual => ({
      ...actual,
      [i]: false
    }));

    seleccionar(i, producto.id, '', { manual: true });

    // La presentación se confirma por separado.
    // No se actualiza stock hasta confirmar el remito.
  }

  function resultadosBusqueda(i, detalle) {
    const texto = busquedasProducto[i] ?? '';

    if (texto.trim()) {
      const consulta = normalizarNombre(texto);

      return (remito.productos || [])
        .filter(p =>
          normalizarNombre(p.nombre).includes(consulta) ||
          String(p.nombre || '')
            .toLowerCase()
            .includes(texto.trim().toLowerCase())
        )
        .slice(0, 30);
    }

    return coincidenciaProducto(
      detalle.descripcionOriginal,
      remito.productos || []
    ).map(x => x.producto);
  }
  function datosFila(d) {
    const v = d.revision || {};

    const p = remito.productos.find(
      p => p.id === Number(v.productoId)
    );

    const pr = p?.presentaciones.find(
      pr => pr.id === Number(v.presentacionId)
    );

    const cantidad = numero(v.cantidad);
    const costoCompra = numero(v.costoCompra);
    const factorCompra = numero(pr?.factor);

    const costoBase =
      costoCompra !== null &&
      factorCompra !== null &&
      factorCompra > 0
        ? costoCompra / factorCompra
        : null;

    const costoAnteriorCompra =
      p && pr
        ? numero(p.costo) * factorCompra
        : null;

    const presentaciones = p?.presentaciones.map(item => {
      const factor = numero(item.factor);

      const costoNuevo =
        costoBase !== null && factor !== null
          ? costoBase * factor
          : null;

      const costoAnterior =
        numero(p.costo) !== null && factor !== null
          ? numero(p.costo) * factor
          : null;

      const venta = numero(item.precioVenta);

      const recargoAnterior =
        costoAnterior > 0 && venta !== null
          ? (venta - costoAnterior) / costoAnterior * 100
          : null;

      const recargoConfigurado =
        numero(item.porcentajeRecargo);

      const recargoParaSugerir =
        recargoConfigurado !== null
          ? recargoConfigurado
          : recargoAnterior;

      const sugerido = precioConRecargo(
        costoNuevo,
        recargoParaSugerir,
        item.redondeoPrecio
      );

      const recargoManteniendo =
        costoNuevo > 0 && venta !== null
          ? (venta - costoNuevo) / costoNuevo * 100
          : null;

      return {
        ...item,
        factor,
        costoNuevo,
        costoAnterior,
        venta,
        recargoAnterior,
        recargoConfigurado,
        recargoParaSugerir,
        sugerido,
        recargoManteniendo,
        esCompra: item.id === pr?.id
      };
    }) || [];

    const elegida = presentaciones.find(x => x.esCompra);

    const decisiones = v.preciosPresentaciones || [];

    const conDecision = presentaciones.map(item => {
      const guardada = decisiones.find(
        x => Number(x.presentacionId) === Number(item.id)
      );

      const decision = guardada?.precio ||
        (item.esCompra && !decisiones.length
          ? v.precio
          : null) ||
        { modo: 'mantener' };

      const redondeo =
        decision.redondeo ?? item.redondeoPrecio ?? 0;

      let precioFinal = item.venta;

      if (decision.modo === 'manual') {
        precioFinal = numero(decision.valor);
      }

      if (decision.modo === 'anterior') {
        precioFinal = precioConRecargo(
          item.costoNuevo,
          item.recargoConfigurado,
          redondeo,
          decision.direccion
        );
      }

    
      if (decision.modo === 'recargo') {
        precioFinal = precioConRecargo(
          item.costoNuevo,
          numero(decision.valor),
          redondeo,
          decision.direccion
        );
      }

      
      return {
        ...item,
        decision,
        precioFinal,
        redondeo,
        cambiaPrecio:
          decision.modo !== 'mantener' &&
          precioFinal !== item.venta
      };
    });

    const variacionCosto =
      costoAnteriorCompra > 0 && costoCompra !== null
        ? (costoCompra - costoAnteriorCompra) /
          costoAnteriorCompra * 100
        : null;

    return {
      p,
      pr,
      cantidad,
      costoCompra,
      costoBase,
      costoAnteriorCompra,
      variacionCosto,
      presentaciones: conDecision,
      elegida,
      totalCompra:
        cantidad !== null && costoCompra !== null
          ? cantidad * costoCompra
          : null
    };
  }

    // Ajustar precios de venta de $100 en $100.
  // 940 + => 1000; otro + => 1100.
  // 940 - => 900; otro - => 800.
  function ajustarPrecioEnCientos(precioActual, direccion) {
    const actual = Number(precioActual);

    if (!Number.isFinite(actual) || actual < 0) {
      return null;
    }

    if (direccion === 'subir') {
      return (Math.floor(actual / 100) + 1) * 100;
    }

    if (direccion === 'bajar') {
      return Math.max(100, (Math.ceil(actual / 100) - 1) * 100);
    }

    return null;
  }

  function ajustarPrecioFila(i, item, direccion) {
    const base = item.precioFinal ?? item.venta;
    const nuevoPrecio = ajustarPrecioEnCientos(base, direccion);

    if (nuevoPrecio === null) return;

    cambiarPrecioPresentacion(i, item.id, {
      modo: 'manual',
      valor: nuevoPrecio,
      aprobado: false
    });
  }

  function cambiarPrecioPresentacion(i, presentacionId, cambios) {
    setRemito(actual => ({
      ...actual,
      detalles: actual.detalles.map((d, j) => {
        if (i !== j) return d;

        const revision = d.revision || {};
        const anteriores = revision.preciosPresentaciones || [];

        const existente = anteriores.find(
          x => Number(x.presentacionId) === Number(presentacionId)
        );

        const anterior = existente?.precio || {
          modo: 'mantener',
          aprobado: false
        };

        const modificaPrecio =
          Object.keys(cambios).some(
            campo => campo !== 'aprobado'
          );

        const precio = {
          ...anterior,
          ...cambios,
          aprobado: modificaPrecio
            ? false
            : cambios.aprobado === true
              ? true
              : cambios.aprobado === false
                ? false
                : anterior.aprobado === true
        };

        const nuevos = anteriores.filter(
          x => Number(x.presentacionId) !== Number(presentacionId)
        );

        nuevos.push({
          presentacionId: Number(presentacionId),
          precio
        });

        return {
          ...d,
          revision: {
            ...revision,
            confirmado: false,
            precio: { modo: 'mantener' },
            preciosPresentaciones: nuevos
          }
        };
      })
    }));
  }

  function cambiarCosto(i, valor) {
    setRemito(actual => ({
      ...actual,
      detalles: actual.detalles.map((d, j) => {
        if (i !== j) return d;

        const revision = d.revision || {};

        return {
          ...d,
          revision: {
            ...revision,
            costoCompra: valor,
            costoRevisado: false,
            confirmado: false,
            precio: { modo: 'mantener' },
            preciosPresentaciones:
              (revision.preciosPresentaciones || []).map(x => ({
                ...x,
                precio: {
                  ...x.precio,
                  aprobado: false
                }
              }))
          }
        };
      })
    }));
  }

  function cambiarCantidad(i, valor) {
    actualizar(i, {
      cantidad: valor,
      confirmado: false,
      costoRevisado: false
    });
  }

  function precioValido(item) {
   
    const decision = item.decision || { modo: 'mantener' };

    if (decision.modo === 'mantener') return true;

    if (decision.aprobado !== true) return false;

    if (
      item.precioFinal === null ||
      !Number.isFinite(item.precioFinal) ||
      item.precioFinal <= 0
    ) return false;

    if (decision.modo === 'manual') {
      return numero(decision.valor) > 0;
    }

    if (decision.modo === 'recargo') {
      return numero(decision.valor) !== null &&
        numero(decision.valor) >= 0;
    }

    if (decision.modo === 'anterior') {
      return item.recargoConfigurado !== null;
    }

    return false;
  }

  // i: posición de la fila (para una copia modificada que todavía no está en el remito).
  function estaListo(d, i = detalles.indexOf(d)) {
    if (d.excluido) return true;

    const v = d.revision || {};
    const a = datosFila(d);

    if (
      !v.confirmado ||
      !v.costoRevisado ||
      !(a.cantidad > 0) ||
      !(a.costoCompra > 0)
    ) return false;

    if (revisarFila(d, i).errores.length) return false;

    if (v.nuevo) {
      return !!v.nuevo.nombre &&
        Array.isArray(v.nuevo.presentaciones) &&
        v.nuevo.presentaciones.length > 0;
    }

    if (!a.p || !a.pr) return false;

    if (
      a.presentaciones.some(
        item => !precioValido(item)
      )
    ) return false;

    return a.presentaciones.every(precioValido);
  }

  const detalles = remito?.detalles || [];

  const incluidos = detalles.filter(d => !d.excluido);

  const pendientes = incluidos.filter(d => !estaListo(d));

  const excluidos = detalles.filter(d => d.excluido);

  const puedeConfirmar =
    !!remito &&
    incluidos.length > 0 &&
    pendientes.length === 0 &&
    !busy;

  async function abrirAnterior(id) {
    await ejecutar(async () => {
      const r = await apiFetch(`/remitos-ia/${id}`);
      setLista(listaVacia);
      const preparado = conPreseleccion(r.remito);
      setRemito(preparado.remito);
      setNuevo(null);
      setNuevoAvanzado(false);
      setAvanzados({});

      if (preparado.cantidad) {
        setMensaje(
          `Se preseleccionaron ${preparado.cantidad} coincidencias inequívocas. Verificalas antes de confirmar.`
        );
      }
    });
  }

 
  async function recargarDatos() {
    if (!remito || busy) return;

    await ejecutar(async () => {
      const respuesta = await apiFetch(
        `/remitos-ia/${remito.id}`,
        {
          method: 'GET'
        }
      );

      if (!respuesta.remito) {
        throw new Error(
          'No se pudo obtener la información actualizada del remito.'
        );
      }

      setRemito(respuesta.remito);
      setNuevo(null);
      setNuevoAvanzado(false);
      setAvanzados({});

      setMensaje(
        'Remito actualizado correctamente.'
      );
    });
  }


  async function guardarBorrador() {
    if (!remito) return;

    await ejecutar(async () => {
      await guardar();
      setMensaje('Borrador guardado correctamente.');
      await cargarHistorial();
    });
  }

 
  // Fotos de los productos del comprobante: se buscan recién cuando el stock y los precios
  // ya quedaron guardados, en segundo plano. Si algo falla, solo quedan sin foto.
  function agregarFotosEnSegundoPlano(detallesComprobante, opciones) {
    completarFotosComprobante(detallesComprobante, opciones)
      .then(({ agregadas }) => {
        if (agregadas) setMensaje(m => `${m ? `${m} ` : ''}Se agregaron fotos a ${agregadas} producto${agregadas === 1 ? '' : 's'}.`);
      })
      .catch(() => {});
  }

  async function confirmarIngreso() {
    if (!remito || busy || !puedeConfirmar) return;
    let confirmados = null;

    await ejecutar(async () => {
      // Primero guardamos todas las revisiones y precios.
      const guardado = await apiFetch(
        `/remitos-ia/${remito.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...remito,
            detalles: remito.detalles.map(d => ({
              id: d.id,
              excluido: d.excluido === true,
              revision: d.revision
            }))
          })
        }
      );

      if (!guardado.remito) {
        throw new Error(
          'No se pudo obtener la versión actualizada del remito.'
        );
      }

      // Guardar incrementa versionRevision en el backend.
      // Debemos confirmar usando la nueva versión.
      const actualizado = guardado.remito;
      setRemito(actualizado);

      const resultado = await apiFetch(
        `/remitos-ia/${actualizado.id}/confirmar`,
        {
          method: 'POST',
          body: JSON.stringify({
            aprobado: true,
            versionRevision: actualizado.versionRevision
          })
        }
      );

      setMensaje('Mercadería ingresada correctamente.');
      confirmados = actualizado.detalles;

      if (onIngresado) {
        await onIngresado(resultado.resultado);
      }

      await cargarHistorial();
    });

    if (confirmados) agregarFotosEnSegundoPlano(confirmados);
  }


  function prepararNuevo(i) {
    const d = detalles[i];
    if (!d) return;

    setNuevo(i);
    setNuevoAvanzado(false);

    // En la tabla el formulario se abre en un modal: poner el foco en su primer campo.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document
          .getElementById('remito-nuevo-tabla')
          ?.querySelector('input, select, textarea')
          ?.focus();
      });
    });
  }

  /**
   * El formulario avanzado puede no enviar presentaciones explícitas
   * ni indicar cuál es la de compra. Se completan igual que en el backend.
   */
  function guardarNuevoAvanzado(i, datos) {
    const contenido = Number(datos.contenidoEnvase);
    let presentaciones = Array.isArray(datos.presentaciones)
      ? datos.presentaciones
      : [];

    if (!presentaciones.length) {
      presentaciones = [
        {
          nombre: datos.unidadBase || 'unidad',
          factor: 1,
          precioVenta: datos.precioVenta,
          codigo: datos.codigo,
          permiteDecimal: datos.permiteDecimal === true,
          esBase: true
        },
        ...(datos.modoCarga !== 'directo' &&
          datos.tipoComercial !== 'unidad' &&
          contenido > 1
          ? [{
              nombre: datos.nombreEnvase || 'Envase',
              factor: contenido,
              precioVenta: datos.precioEnvase,
              requiereCerrado: datos.controlEnvases !== false,
              codigo: datos.codigoEnvase
            }]
          : [])
      ];
    }

    const activas = presentaciones
      .map((p, indice) => ({ p, indice }))
      .filter(x => x.p.activo !== false);

    const compra =
      activas.find(x => x.p.requiereCerrado) ||
      activas.find(x => contenido > 1 && Number(x.p.factor) === contenido) ||
      (datos.tipoComercial === 'unidad'
        ? activas.find(x => Number(x.p.factor) === 1)
        : null);

    guardarNuevoRapido(i, {
      ...datos,
      presentaciones,
      presentacionCompraIndex:
        datos.presentacionCompraIndex ?? compra?.indice
    });
  }


  // Cambios de la fila para un producto nuevo (lo usan el formulario y "Crear nuevos seleccionados").
  function cambiosProductoNuevo(datos) {
    const presentaciones = Array.isArray(datos.presentaciones)
      ? datos.presentaciones
      : [];

    if (!presentaciones.length) {
      return { error: 'El producto nuevo necesita al menos una presentación activa.' };
    }

    const indiceSolicitado = Number(datos.presentacionCompraIndex);

    const indiceCompra = Number.isInteger(indiceSolicitado)
      && indiceSolicitado >= 0
      && indiceSolicitado < presentaciones.length
        ? indiceSolicitado
        : presentaciones.findIndex(p => p.requiereCerrado);

    if (indiceCompra < 0) {
      return {
        error: 'Seleccioná una presentación de compra válida. ' +
          'Revisá el contenido de la bolsa, bidón, caja o unidad.'
      };
    }

    const {
      presentacionCompraIndex,
      ...nuevoProducto
    } = datos;

    return {
      cambios: {
        productoId: null,
        presentacionId: null,
        snapshot: null,
        nuevo: {
          ...nuevoProducto,
          presentaciones,
          presentacionCompraIndex: indiceCompra
        },
        precio: { modo: 'mantener' },
        preciosPresentaciones: [],
        aprobarCodigoBarras: false,
        presentacionCodigoIndex: null,
        confirmado: false,
        costoRevisado: false
      }
    };
  }

  function guardarNuevoRapido(i, datos) {
    const { error: problema, cambios } = cambiosProductoNuevo(datos);
    if (problema) {
      setError(problema);
      return;
    }

    actualizar(i, cambios);

    setError('');
    setNuevo(null);
    setNuevoAvanzado(false);

    // Al cerrar el formulario de creación, mantener visible
    // la validación del MISMO producto.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const producto = document.getElementById(
          `remito-producto-${i}`
        );

        const validacion = producto?.querySelector(
          '.remito-producto-validacion'
        );

        validacion?.scrollIntoView({
          behavior: 'auto',
          block: 'center'
        });
      });
    });
  }


  async function crearProveedorDesdeRemito() {
    const nombre = nombreNuevoProveedor.trim();

    if (!nombre) {
      setError('Ingresá el nombre del proveedor.');
      return;
    }

    if (nombre.length > 150) {
      setError('El nombre admite hasta 150 caracteres.');
      return;
    }

    if (guardandoProveedor || busy) return;

    setGuardandoProveedor(true);
    setError('');
    setMensaje('');

    try {
      const respuesta = await apiFetch('/proveedores', {
        method: 'POST',
        body: JSON.stringify({ nombre })
      });

      const creado = respuesta.proveedor;

      if (!creado?.id) {
        throw new Error(
          'El servidor no devolvió el proveedor creado.'
        );
      }

      setListaProveedores(actual => {
        const sinDuplicados = actual.filter(
          p => Number(p.id) !== Number(creado.id)
        );

        return [...sinDuplicados, creado].sort(
          (a, b) => a.nombre.localeCompare(b.nombre, 'es')
        );
      });

      setRemito(actual => actual ? {
        ...actual,
        proveedorId: Number(creado.id)
      } : actual);

      setNombreNuevoProveedor('');
      setMostrarNuevoProveedor(false);

      setMensaje(
        `Proveedor "${creado.nombre}" creado y seleccionado.`
      );
    } catch (e) {
      setError(
        e.message || 'No se pudo crear el proveedor.'
      );
    } finally {
      setGuardandoProveedor(false);
    }
  }

  function cambiarProveedor(valor) {
    setRemito(actual => ({
      ...actual,
      proveedorId: valor ? Number(valor) : null
    }));
  }

  function cambiarComprobante(campo, valor) {
    setRemito(actual => ({
      ...actual,
      [campo]: valor
    }));
  }

  function renderPrecio(i, item) {
    const decision = item.decision || { modo: 'mantener' };

    const modo = decision.modo || 'mantener';

    const redondeo = String(
      decision.redondeo ??
      item.redondeoPrecio ??
      0
    );

    const porcentajeSugerido =
      item.recargoParaSugerir !== null
        ? item.recargoParaSugerir
        : 30;

    const cambiarModo = valor => {
      if (valor === 'mantener') {
        cambiarPrecioPresentacion(i, item.id, {
          modo: 'mantener',
          aprobado: false
        });
      } else if (valor === 'sugerido') {
        cambiarPrecioPresentacion(i, item.id, {
          modo: 'recargo',
          valor:
            porcentajeSugerido === null ||
            porcentajeSugerido === undefined ||
            porcentajeSugerido === ''
              ? ''
              : Number(Number(porcentajeSugerido).toFixed(2)),
          redondeo: Number(redondeo),
          aprobado: false
        });
      } else {
        cambiarPrecioPresentacion(i, item.id, {
          modo: 'manual',
          valor: item.precioFinal || item.venta || '',
          aprobado: false
        });
      }
    };

    return (
      <div
        className="remito-precio-presentacion"
        key={item.id}
      >
        <div className="remito-precio-titulo">
          <strong>{item.nombre}</strong>
          <small>
            Consume {item.factor} unidades de inventario
          </small>
        </div>

        <div className="remito-precio-comparacion">
          <div>
            <small>Costo anterior estimado</small>
            <strong>{dinero(item.costoAnterior)}</strong>
          </div>

          <div>
            <small>Costo nuevo</small>
            <strong>{dinero(item.costoNuevo)}</strong>
          </div>

          <div>
            <small>Venta actual</small>
            <strong>{dinero(item.venta)}</strong>
          </div>

          <div>
            <small>Venta sugerida</small>
            <strong>{dinero(item.sugerido)}</strong>
          </div>
        </div>

        <div className="remito-precio-decision">
          <label>
            <input
              type="radio"
              name={`precio-${i}-${item.id}`}
              checked={modo === 'mantener'}
              onChange={() => cambiarModo('mantener')}
            />
            Mantener precio actual
          </label>

          <label>
            <input
              type="radio"
              name={`precio-${i}-${item.id}`}
              checked={modo === 'recargo' || modo === 'anterior'}
              onChange={() => cambiarModo('sugerido')}
            />
            Aplicar precio sugerido
          </label>

          <label>
            <input
              type="radio"
              name={`precio-${i}-${item.id}`}
              checked={modo === 'manual'}
              onChange={() => cambiarModo('manual')}
            />
            Elegir precio manual
          </label>
        </div>

        {(modo === 'recargo' || modo === 'anterior') && (
          <div className="remito-precio-campos">
            <label>
              Recargo %
              <input
                type="number"
                min="0"
                step="0.01"
                value={
                  decision.valor ??
                  porcentajeSugerido
                }
                onChange={e =>
                  cambiarPrecioPresentacion(i, item.id, {
                    modo: 'recargo',
                    valor: e.target.value,
                    redondeo: Number(redondeo)
                  })
                }
              />
            </label>

            <label>
              Redondear a
              <select
                value={redondeo}
                onChange={e =>
                  cambiarPrecioPresentacion(i, item.id, {
                    redondeo: Number(e.target.value)
                  })
                }
              >
                <option value="0">Sin redondeo</option>
                <option value="100">$100</option>
                <option value="500">$500</option>
                <option value="1000">$1.000</option>
              </select>
            </label>
          </div>
        )}

        {modo === 'manual' && (
          <label className="remito-precio-manual">
            Nuevo precio de venta
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={decision.valor ?? ''}
              onChange={e =>
                cambiarPrecioPresentacion(i, item.id, {
                  modo: 'manual',
                  valor: e.target.value
                })
              }
            />
          </label>
        )}

        <div className="remito-precio-final">
          <span>Precio elegido</span>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap'
            }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || item.precioFinal === null}
              onClick={() => ajustarPrecioFila(i, item, 'bajar')}
              title="Bajar al siguiente escalón de $100"
            >
              − $100
            </button>

            <strong>{dinero(item.precioFinal)}</strong>

            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || item.precioFinal === null}
              onClick={() => ajustarPrecioFila(i, item, 'subir')}
              title="Subir al siguiente escalón de $100"
            >
              + $100
            </button>
          </div>
        </div>

        {item.venta !== null &&
          item.precioFinal !== null &&
          Number.isFinite(item.precioFinal) && (
          <div
            style={{
              marginTop: 10,
              padding: '10px 12px',
              borderRadius: 8,
              fontWeight: 700,
              background:
                item.precioFinal > item.venta
                  ? '#fee2e2'
                  : item.precioFinal < item.venta
                    ? '#fef3c7'
                    : '#dcfce7',
              color:
                item.precioFinal > item.venta
                  ? '#991b1b'
                  : item.precioFinal < item.venta
                    ? '#92400e'
                    : '#166534'
            }}
          >
            {item.precioFinal > item.venta
              ? '↑ Precio subió'
              : item.precioFinal < item.venta
                ? '↓ Precio bajó'
                : '✓ Precio se mantuvo'}

            {' — '}

            {dinero(item.venta)}
            {' → '}
            {dinero(item.precioFinal)}

            {item.venta > 0 && (
              <>
                {' ('}
                {item.precioFinal > item.venta ? '+' : ''}
                {(
                  (item.precioFinal - item.venta) /
                  item.venta * 100
                ).toFixed(2)}
                {' %)'}
              </>
            )}
          </div>
        )}

        {modo !== 'mantener' && (
          <label className="remito-precio-aprobacion">
            <input
              type="checkbox"
              checked={decision.aprobado === true}
              onChange={e =>
                cambiarPrecioPresentacion(i, item.id, {
                  aprobado: e.target.checked
                })
              }
            />
            Apruebo este precio de venta
          </label>
        )}
      </div>
    );
  }


  


// ---------- Solo actualizar precios (lista del proveedor) ----------
// Compara la lista con lo que ya tenés: qué subió, qué bajó y cuál sería el precio de venta nuevo.
// No toca stock ni crea productos.
function filasListaPrecios() {
  const fijo = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  return (remito?.detalles || []).map((d, i) => {
    if (d.excluido) return null;
    const v = d.revision || {};
    const reales = (coincidenciasReales[i] || []).filter(c => c.presentacion);
    const elegidoManual = lista.vinculos[i];
    let p = null, pr = null;
    if (elegidoManual === 'ninguno') {
      p = null;
    } else if (elegidoManual) {
      const c = reales.find(x => Number(x.producto.id) === Number(elegidoManual));
      p = c?.producto || null;
      pr = c?.presentacion || null;
    } else if (v.productoId) {
      p = (remito.productos || []).find(x => Number(x.id) === Number(v.productoId)) || null;
      pr = p?.presentaciones?.find(x => Number(x.id) === Number(v.presentacionId)) || null;
    }
    const costo = numero(v.costoCompra ?? d.datosExtraidos?.costoUnitario);
    const tipo = p && pr ? 'tenes' : elegidoManual === 'ninguno' || !reales.length ? 'noTenes' : 'revisar';
    if (tipo !== 'tenes') return { d, i, tipo, reales, costo };

    const factorCompra = numero(pr.factor);
    const costoBaseAnt = numero(p.costo);
    const costoBaseNuevo = costo > 0 && factorCompra > 0 ? fijo(costo / factorCompra, 4) : null;
    const costoAntCompra = costoBaseAnt > 0 && factorCompra > 0 ? fijo(costoBaseAnt * factorCompra) : null;
    const variacion = costoBaseNuevo && costoBaseAnt > 0 ? (costoBaseNuevo / costoBaseAnt - 1) * 100 : null;
    const tendencia = variacion === null ? 'sin' : variacion > 0.05 ? 'sube' : variacion < -0.05 ? 'baja' : 'igual';
    const pctMio = numero(String(lista.pct).replace(',', '.'));

    const precios = (p.presentaciones || [])
      .filter(x => x.activo !== false && numero(x.factor) > 0)
      .sort((a, b) => numero(b.factor) - numero(a.factor))
      .map(x => {
        const factor = numero(x.factor);
        const actual = numero(x.precioVenta);
        const pctGuardado = numero(x.porcentajeRecargo);
        const pctActual = pctGuardado !== null
          ? pctGuardado
          : actual > 0 && costoBaseAnt > 0 ? fijo((actual / (costoBaseAnt * factor) - 1) * 100) : null;
        const pctBase = lista.criterio === 'mio' ? pctMio : lista.criterio === 'mantener' ? pctActual : null;
        // Un % escrito a mano para esta presentación tiene prioridad sobre el general.
        const clave = `${i}:${x.id}`;
        const manual = lista.criterio !== 'costo' && lista.pcts?.[clave] !== undefined;
        const pctManual = manual ? numero(String(lista.pcts[clave]).trim().replace(',', '.')) : null;
        const pct = manual ? pctManual : pctBase;
        const nuevo = costoBaseNuevo && pct !== null && pct >= 0
          ? precioConRecargo(fijo(costoBaseNuevo * factor, 4), pct, redondeoVenta.paso, redondeoVenta.direccion)
          : null;
        const cambia = nuevo > 0 && Math.abs(nuevo - (actual || 0)) >= 0.01;
        return { pr: x, factor, actual, pct, pctBase, clave, manual, nuevo: cambia ? nuevo : null };
      });

    const elegidoPorDefecto = tendencia === 'sube' || tendencia === 'baja';
    const elegido = (lista.elegidos[i] ?? elegidoPorDefecto) && costoBaseNuevo > 0;
    return { d, i, tipo, p, pr, costo, costoAntCompra, costoBaseNuevo, variacion, tendencia, precios, elegido, reales };
  }).filter(Boolean);
}

async function aplicarListaPrecios(filas) {
  const elegidas = filas.filter(f => f.tipo === 'tenes' && f.elegido);
  if (!elegidas.length) {
    setError('Tildá al menos un producto para actualizar.');
    return;
  }
  const repetido = elegidas.find((f, k) => elegidas.findIndex(o => o.p.id === f.p.id) !== k);
  if (repetido) {
    setError(`"${repetido.p.nombre}" está tildado dos veces. Dejá una sola fila.`);
    return;
  }
  const cambian = elegidas.reduce((s, f) => s + f.precios.filter(x => x.nuevo).length, 0);
  const texto = lista.criterio === 'costo'
    ? `¿Actualizar el costo de ${elegidas.length} productos? Los precios de venta no cambian.`
    : `¿Actualizar ${elegidas.length} productos? Cambian ${cambian} precios de venta. El stock no se toca.`;
  if (!window.confirm(texto)) return;
  const items = elegidas.map(f => ({
    detalleId: f.d.id,
    productoId: f.p.id,
    presentacionId: f.pr.id,
    costoCompra: String(f.costo),
    precios: f.precios.filter(x => x.nuevo).map(x => ({
      presentacionId: x.pr.id,
      precio: { modo: 'recargo', valor: x.pct, redondeo: redondeoVenta.paso, direccion: redondeoVenta.direccion }
    }))
  }));
  // Productos que ya tenés (stock viejo) en esta lista: se les agrega foto si no tienen.
  const conocidos = filas.filter(f => f.tipo === 'tenes' && f.p?.id);
  let aplicado = false;
  await ejecutar(async () => {
    const r = await apiFetch(`/remitos-ia/${remito.id}/actualizar-precios`, { method: 'POST', body: JSON.stringify({ items }) });
    const res = r.resultado || {};
    const actualizado = await apiFetch(`/remitos-ia/${remito.id}`);
    setRemito(actualizado.remito);
    setLista(listaVacia);
    setMensaje(`Listo: se actualizaron ${res.productos ?? elegidas.length} productos y ${res.precios ?? cambian} precios de venta.`);
    await cargarHistorial();
    aplicado = true;
  });
  if (aplicado && conocidos.length) {
    agregarFotosEnSegundoPlano(
      conocidos.map(f => ({ ...f.d, revision: { ...(f.d.revision || {}), productoId: f.p.id } })),
      { soloProductoIds: new Set(conocidos.map(f => Number(f.p.id))) }
    );
  }
}

function renderRevisionPrecios() {
  const volver = () => { setRemito(null); setLista(listaVacia); };
  const fechaDoc = remito.fechaComprobante ? new Date(`${remito.fechaComprobante}T12:00:00`).toLocaleDateString('es-AR') : null;
  const cab = (
    <div className="rp-cabecera">
      <div>
        <h3>Lista de precios {remito.numeroComprobante ? `N° ${remito.numeroComprobante}` : ''}</h3>
        <small>{fechaDoc ? `Fecha: ${fechaDoc} · ` : ''}Solo actualiza precios: no suma stock.</small>
      </div>
      <div className="rp-cabecera-acciones">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={volver}>Volver</button>
        {remito.estado !== 'precios_actualizados' && (
          <button type="button" className="btn btn-secondary ria-hist-borrar" disabled={busy} onClick={() => borrarRemito(remito)}>
            <Trash2 size={15} /> Borrar
          </button>
        )}
      </div>
    </div>
  );

  if (remito.estado === 'precios_actualizados') {
    return (
      <section className="panel rp">
        {cab}
        <div className="rp-listo" role="status">
          <CheckCircle2 size={22} />
          <div>
            <b>Esta lista ya actualizó tus precios.</b>
            <small>{remito.confirmadoEn ? `El ${new Date(remito.confirmadoEn).toLocaleString('es-AR')}. ` : ''}Los cambios quedaron en el historial de precios de cada producto.</small>
          </div>
        </div>
        <button type="button" className="btn btn-primary rp-otra" onClick={() => { volver(); setPestanaInicio('cargar'); }}>
          Cargar otra lista o remito
        </button>
      </section>
    );
  }

  const filas = filasListaPrecios();
  const tenes = filas.filter(f => f.tipo === 'tenes');
  const revisar = filas.filter(f => f.tipo === 'revisar');
  const noTenes = filas.filter(f => f.tipo === 'noTenes');
  const cuenta = k => tenes.filter(f => f.tendencia === k).length;
  const visibles = tenes.filter(f => lista.filtro === 'todos' || f.tendencia === lista.filtro);
  const elegidas = tenes.filter(f => f.elegido);
  const cambian = elegidas.reduce((s, f) => s + f.precios.filter(x => x.nuevo).length, 0);
  const pctTxt = x => `${x > 0 ? '+' : ''}${x.toFixed(1).replace('.', ',')} %`;
  const elegir = (i, valor) => setLista(l => ({ ...l, elegidos: { ...l.elegidos, [i]: valor } }));
  const todasVisibles = visibles.length > 0 && visibles.every(f => f.elegido);
  const cambiarPctManual = (clave, texto) => setLista(l => ({ ...l, pcts: { ...(l.pcts || {}), [clave]: texto } }));
  const quitarPctManual = clave => setLista(l => { const { [clave]: _, ...resto } = l.pcts || {}; return { ...l, pcts: resto }; });
  const cantidadManuales = Object.keys(lista.pcts || {}).length;

  const chip = (clave, texto, n, clase) => (
    <button
      type="button"
      className={`rp-chip ${clase}${lista.filtro === clave ? ' activo' : ''}`}
      aria-pressed={lista.filtro === clave}
      onClick={() => setLista(l => ({ ...l, filtro: clave }))}
    >
      {texto} <b>{n}</b>
    </button>
  );

  return (
    <section className="panel rp">
      {cab}

      <div className="rp-chips" role="group" aria-label="Filtrar por cambio de costo">
        {chip('todos', 'Todos', tenes.length, '')}
        {chip('sube', '▲ Subieron', cuenta('sube'), 'rp-sube')}
        {chip('baja', '▼ Bajaron', cuenta('baja'), 'rp-baja')}
        {chip('igual', '= Igual', cuenta('igual'), 'rp-igual')}
      </div>

      <div className="rp-ajustes">
        <span className="rp-ajustes-titulo">Precio de venta nuevo</span>
        <div className="rp-opciones" role="radiogroup" aria-label="Cómo calcular el precio de venta">
          {[
            ['mantener', 'Mantener mi % de ganancia', 'Cada producto conserva el % que tiene hoy'],
            ['mio', 'Un % para todos', 'Usá el mismo % para todo (después podés cambiar alguno)'],
            ['costo', 'Solo el costo', 'No cambia ningún precio de venta']
          ].map(([clave, titulo, ayuda]) => (
            <label key={clave} className={`rp-opcion${lista.criterio === clave ? ' activa' : ''}`}>
              <input
                type="radio"
                name="rp-criterio"
                checked={lista.criterio === clave}
                onChange={() => setLista(l => ({ ...l, criterio: clave }))}
              />
              <span><b>{titulo}</b><small>{ayuda}</small></span>
            </label>
          ))}
        </div>
        <div className="rp-ajustes-fila">
          {lista.criterio === 'mio' && (
            <label className="rp-campo">
              % de ganancia
              <span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="30"
                  value={lista.pct}
                  onChange={e => setLista(l => ({ ...l, pct: e.target.value }))}
                />%
              </span>
            </label>
          )}
          {lista.criterio !== 'costo' && cantidadManuales > 0 && (
            <button type="button" className="ria2-link rp-quitar-manuales" onClick={() => setLista(l => ({ ...l, pcts: {} }))}>
              Quitar los {cantidadManuales} % cambiados a mano
            </button>
          )}
          {lista.criterio !== 'costo' && (
            <>
              <label className="rp-campo">
                Redondeo
                <select value={redondeoSel.paso} onChange={e => cambiarRedondeo({ paso: Number(e.target.value) })}>
                  {PASOS_REDONDEO.map(p => <option key={p} value={p}>{p ? `$${p}` : 'Sin redondeo'}</option>)}
                </select>
              </label>
              <label className="rp-campo">
                Hacia
                <select value={redondeoSel.direccion} disabled={!redondeoSel.paso} onChange={e => cambiarRedondeo({ direccion: e.target.value })}>
                  <option value="arriba">Arriba</option>
                  <option value="cercano">Más cercano</option>
                  <option value="abajo">Abajo</option>
                </select>
              </label>
            </>
          )}
        </div>
      </div>

      {visibles.length > 0 && (
        <label className="rp-todos">
          <input type="checkbox" checked={todasVisibles} onChange={e => visibles.forEach(f => elegir(f.i, e.target.checked))} />
          Tildar {lista.filtro === 'todos' ? 'todos' : 'estos'} ({visibles.length})
        </label>
      )}

      {tenes.length === 0 && (
        <p className="muted rp-vacio">No encontramos en la lista productos que ya tengas cargados.</p>
      )}
      {tenes.length > 0 && visibles.length === 0 && <p className="muted rp-vacio">No hay productos con ese filtro.</p>}

      <div className="rp-lista">
        {visibles.map(f => (
          <article key={f.d.id || f.i} className={`rp-item rp-item-${f.tendencia}${f.elegido ? ' elegido' : ''}`}>
            <label className="rp-item-sel">
              <input
                type="checkbox"
                aria-label={`Actualizar ${f.p.nombre}`}
                checked={f.elegido}
                disabled={!(f.costoBaseNuevo > 0)}
                onChange={e => elegir(f.i, e.target.checked)}
              />
            </label>
            <div className="rp-item-cuerpo">
              <div className="rp-item-nombre">
                <b>{f.p.nombre}</b>
                <small>En la lista: {f.d.descripcionOriginal} · {f.pr.nombre}</small>
              </div>
              <div className="rp-item-costo">
                <span className="rp-etq">Costo</span>
                <span>{f.costoAntCompra !== null ? money(f.costoAntCompra) : '—'} → <b>{f.costo > 0 ? money(f.costo) : '—'}</b></span>
                {f.variacion !== null && (
                  <span className={`rp-var rp-${f.tendencia}`}>
                    {f.tendencia === 'sube' ? '▲ ' : f.tendencia === 'baja' ? '▼ ' : '= '}
                    {f.tendencia === 'igual' ? 'Igual' : pctTxt(f.variacion)}
                  </span>
                )}
              </div>
              {lista.criterio !== 'costo' && (
                <ul className="rp-precios">
                  {f.precios.slice(0, 4).map(x => (
                    <li key={x.pr.id}>
                      <span className="rp-etq">{x.pr.nombre}</span>
                      <span>
                        {x.actual > 0 ? money(x.actual) : '—'}
                        {x.nuevo ? <> → <b>{money(x.nuevo)}</b></> : <small className="muted"> (sin cambio)</small>}
                      </span>
                      <span className={`rp-pct-edit${x.manual ? ' manual' : ''}`}>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`% de ganancia ${f.p.nombre} ${x.pr.nombre}`}
                          title={x.manual ? 'Cambiado a mano para esta presentación' : 'Tocá para cambiar el % solo de esta presentación'}
                          placeholder="—"
                          value={x.manual ? lista.pcts[x.clave] : x.pctBase !== null ? String(Number(x.pctBase.toFixed(2))).replace('.', ',') : ''}
                          onChange={e => cambiarPctManual(x.clave, e.target.value)}
                        />%
                        {x.manual && (
                          <button type="button" className="rp-pct-reset" title="Volver al % general" aria-label={`Volver al % general ${x.pr.nombre}`} onClick={() => quitarPctManual(x.clave)}>
                            ↺
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </article>
        ))}
      </div>

      {revisar.length > 0 && (
        <div className="rp-grupo rp-grupo-revisar">
          <h4><AlertTriangle size={16} /> Para revisar ({revisar.length})</h4>
          <p className="muted">Se parecen a algo tuyo. Elegí cuál es, o marcá que no lo tenés.</p>
          {revisar.map(f => (
            <div key={f.d.id || f.i} className="rp-revisar">
              <span>{f.d.descripcionOriginal}{f.costo > 0 ? ` · ${money(f.costo)}` : ''}</span>
              <select
                aria-label={`Producto para ${f.d.descripcionOriginal}`}
                value=""
                onChange={e => setLista(l => ({ ...l, vinculos: { ...l.vinculos, [f.i]: e.target.value } }))}
              >
                <option value="">¿Cuál es?</option>
                {f.reales.map(c => <option key={c.producto.id} value={c.producto.id}>{c.producto.nombre}</option>)}
                <option value="ninguno">No lo tengo</option>
              </select>
            </div>
          ))}
        </div>
      )}

      {noTenes.length > 0 && (
        <div className="rp-grupo rp-grupo-no">
          <button type="button" className="rp-grupo-titulo" onClick={() => setLista(l => ({ ...l, verNoTenes: !l.verNoTenes }))}>
            {lista.verNoTenes ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            No los tenés cargados ({noTenes.length})
          </button>
          {lista.verNoTenes && (
            <>
              <p className="muted">No se actualizan. Para darlos de alta, cargá la factura como ingreso de mercadería.</p>
              <ul>
                {noTenes.map(f => (
                  <li key={f.d.id || f.i}>
                    {f.d.descripcionOriginal}{f.costo > 0 ? ` · ${money(f.costo)}` : ''}
                    {lista.vinculos[f.i] === 'ninguno' && (
                      <button type="button" className="ria2-link" onClick={() => setLista(l => { const { [f.i]: _, ...resto } = l.vinculos; return { ...l, vinculos: resto }; })}>
                        deshacer
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <div className="rp-pie">
        <span>
          <b>{elegidas.length}</b> productos tildados
          {lista.criterio !== 'costo' && <> · <b>{cambian}</b> precios cambian</>}
        </span>
        <button type="button" className="btn btn-primary" disabled={busy || !elegidas.length} onClick={() => aplicarListaPrecios(filas)}>
          {busy ? 'Actualizando…' : lista.criterio === 'costo' ? 'Actualizar costos' : 'Actualizar precios'}
        </button>
      </div>
    </section>
  );
}

function renderTablaRevision() {
  const filas = detalles.map((d, i) => {
    const r = revisarFila(d, i);
    return { d, i, r, motivos: motivosPendientes(d, r), listo: estaListo(d) };
  });

  const unidadCorta = u => {
    const t = String(u || '').toLowerCase();
    if (t.startsWith('kg') || t.startsWith('kilo')) return 'kg';
    if (t.startsWith('l')) return 'L';
    if (t.startsWith('unidad') || t === 'un') return 'un';
    return t;
  };

  const estadoDe = ({ d, i, r, motivos, listo }) => {
    if (d.excluido) return { clave: 'excluido', texto: 'Excluido' };
    if (listo) return { clave: 'ok', texto: 'Ok' };
    if (!motivos.length) return { clave: 'validar', texto: 'Validar' };
    if (!r.esNuevo && !r.a.p && !(coincidenciasReales[i] || []).length) {
      return { clave: 'nuevo', texto: 'Nuevo' };
    }
    return { clave: 'revisar', texto: 'Revisar' };
  };

  // Búsqueda y filtro solo cambian lo que se muestra: los índices se conservan.
  const texto = normalizarNombre(filtroTexto);
  const visibles = filas.filter(fila => {
    const { d, r, listo } = fila;
    if (texto) {
      const campos = [
        d.descripcionOriginal,
        r.a.p?.nombre,
        r.v.nuevo?.nombre,
        r.codigoTexto
      ].map(normalizarNombre).join(' ');
      if (!campos.includes(texto) && !String(r.codigoTexto).includes(filtroTexto.trim())) return false;
    }
    if (filtroEstado === 'pendientes') return !d.excluido && !listo;
    if (filtroEstado === 'listos') return !d.excluido && listo;
    if (filtroEstado === 'sinProducto') return !d.excluido && !r.a.p && !r.esNuevo;
    if (filtroEstado === 'nuevos') return !d.excluido && r.esNuevo;
    if (filtroEstado === 'excluidos') return d.excluido;
    return true;
  });

  // Bloques de la tabla rápida: lo que ya tenés, lo que hay que decidir, lo nuevo y lo excluido.
  const BLOQUES = [
    { clave: 'tenes', titulo: 'Ya los tenés', ayuda: 'Coincidencia segura con tu inventario', Icono: CheckCircle2 },
    { clave: 'revisar', titulo: 'Para revisar', ayuda: 'Se parecen a algo tuyo o falta elegir: decidí si es tuyo o es nuevo', Icono: AlertTriangle },
    { clave: 'nuevos', titulo: 'Productos nuevos', ayuda: 'Se crean al confirmar el ingreso', Icono: Plus },
    { clave: 'excluidos', titulo: 'Excluidos', ayuda: 'No ingresan al stock', Icono: X }
  ];
  const bloqueDe = ({ d, r }) => (d.excluido ? 'excluidos' : r.esNuevo ? 'nuevos' : r.a.p ? 'tenes' : 'revisar');

  const renderBarraPct = (bloque, indices) => {
    const marcadas = indices.filter(i => filasSeleccionadas[i] === true).length;
    const aplicar = () => aplicarRecargosMasivos(bloque, indices);
    return (
      <div className="ria2-pct-general">
        <span className="ria2-pct-titulo">% de venta</span>
        {[
          ['envase', 'Envase / bolsa completa', 'Bolsas, bidones, packs y concentrados (todo lo que trae más de 1 L, 1 kg o 1 unidad)'],
          ['entero', '1 L · 1 kg · 1 un', 'El litro, el kilo o la unidad suelta'],
          ['medio', '1/2', 'Medio litro o medio kilo'],
          ['cuarto', '1/4', 'Cuarto litro o cuarto kilo']
        ].map(([clave, texto, ayuda]) => (
          <label key={clave} title={`${ayuda}. Vacío: no se toca.`}>
            {texto}
            <span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="—"
                aria-label={`Porcentaje ${texto} (${bloque})`}
                value={pctGeneral[bloque][clave]}
                disabled={busy}
                onChange={e => setPctGeneral(p => ({ ...p, [bloque]: { ...p[bloque], [clave]: e.target.value } }))}
                onKeyDown={e => { if (e.key === 'Enter') aplicar(); }}
              />%
            </span>
          </label>
        ))}
        <label title="Cuánto se redondea el precio que sale del porcentaje">
          Redondeo
          <span>
            <select
              aria-label={`Redondeo (${bloque})`}
              value={redondeoSel.paso}
              disabled={busy}
              onChange={e => cambiarRedondeo({ paso: Number(e.target.value) })}
            >
              {PASOS_REDONDEO.map(p => (
                <option key={p} value={p}>{p ? `$${p}` : 'Sin redondeo'}</option>
              ))}
            </select>
          </span>
        </label>
        <label title="Hacia dónde se redondea">
          Hacia
          <span>
            <select
              aria-label={`Dirección del redondeo (${bloque})`}
              value={redondeoSel.direccion}
              disabled={busy || !redondeoSel.paso}
              onChange={e => cambiarRedondeo({ direccion: e.target.value })}
            >
              <option value="arriba">Arriba</option>
              <option value="cercano">Más cercano</option>
              <option value="abajo">Abajo</option>
            </select>
          </span>
        </label>
        <button type="button" className="ria2-boton ria2-boton-crear" disabled={busy} onClick={aplicar}>
          Aplicar{marcadas > 0 ? ` a ${marcadas} seleccionados` : ' a todo el bloque'}
        </button>
        <small>
          Precios {textoRedondeo()}. Después podés cambiar cada precio en su fila.
          {bloque === 'tenes' && ' Los precios de lo que ya tenés quedan para aprobar (o usá "OK a todo el bloque").'}
        </small>
      </div>
    );
  };

  // Vista simple: "¿Mismo % de ganancia para todos?" → un número y un botón (todas las medidas, con tu redondeo).
  const renderPctSimple = (bloque, indices) => {
    const texto = pctSimple[bloque] ?? '';
    const aplicar = () => {
      const p = String(texto).trim() === '' ? null : numero(String(texto).replace(',', '.'));
      if (p === null || !(p >= 0)) { setError('Escribí el % de ganancia (por ejemplo 40).'); return; }
      aplicarRecargosMasivos(bloque, indices, { envase: p, entero: p, medio: p, cuarto: p });
    };
    return (
      <div className="ria2-pct-simple">
        <label>
          <span>{bloque === 'nuevos' ? '¿Mismo % de ganancia para todos los nuevos?' : '¿Querés ponerle a todos el mismo % de ganancia?'}</span>
          <span className="ria2-pct-simple-campo">
            <input
              type="text"
              inputMode="decimal"
              placeholder="Ej.: 40"
              aria-label={`Porcentaje de ganancia para todos (${bloque})`}
              value={texto}
              disabled={busy}
              onChange={e => setPctSimple(s => ({ ...s, [bloque]: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter') aplicar(); }}
            />%
          </span>
        </label>
        <button type="button" className="ria2-boton ria2-boton-crear" disabled={busy} onClick={aplicar}>
          Aplicar a todos ({indices.length})
        </button>
        <small>Sobre el costo nuevo, {textoRedondeo()}. Después podés cambiar cualquier precio en su fila.</small>
      </div>
    );
  };

  const renderBloques = () => {
    if (!visibles.length) return null;
    return BLOQUES.map(({ clave, titulo, ayuda, Icono }) => {
      const delBloque = visibles.filter(f => bloqueDe(f) === clave);
      if (!delBloque.length) return null;
      // Con una búsqueda escrita se muestran todos los bloques para no esconder resultados.
      const abierto = !!filtroTexto.trim() || bloquesAbiertos[clave];
      const indices = delBloque.map(f => f.i);
      const sinOk = delBloque.filter(f => !f.listo).length;
      // Productos de este bloque que subieron de costo y todavía tienen el precio viejo.
      const paraSubir = clave === 'nuevos' || clave === 'excluidos' ? 0 : delBloque.filter(f => preciosParaSubir(f.d).length).length;
      return (
        <React.Fragment key={clave}>
          <tr className={`ria2-bloque ria2-bloque-${clave}`}>
            <td colSpan={18}>
              <div className="ria2-bloque-cab">
                <button
                  type="button"
                  className="ria2-bloque-titulo"
                  aria-expanded={abierto}
                  onClick={() => setBloquesAbiertos(b => ({ ...b, [clave]: !abierto }))}
                >
                  {abierto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <Icono size={15} /> {titulo} <b>({delBloque.length})</b>
                </button>
                {clave !== 'excluidos' && (sinOk
                  ? <span className="ria2-bloque-pend">{sinOk} sin OK</span>
                  : <span className="ria2-bloque-listo"><Check size={13} /> todo OK</span>)}
                <small>{ayuda}</small>
                {clave !== 'excluidos' && clave !== 'revisar' && sinOk > 0 && (
                  <button
                    type="button"
                    className="ria2-boton ria2-boton-ok"
                    disabled={busy}
                    title="Aprueba los precios y valida todas las filas de este bloque que no tengan problemas"
                    onClick={() => okBloque(indices)}
                  >
                    <Check size={14} /> {modoSimple ? `Todos estos están bien (${sinOk})` : `OK a todo el bloque (${sinOk})`}
                  </button>
                )}
                {paraSubir > 0 && (
                  <button
                    type="button"
                    className="ria2-boton ria2-boton-subir"
                    disabled={busy}
                    title="A los productos que aumentaron de costo les pone el precio que mantiene tu ganancia (con tu redondeo)"
                    onClick={() => subirPreciosQueAumentaron(indices)}
                  >
                    ▲ Subir precios de los que aumentaron ({paraSubir})
                  </button>
                )}
              </div>
              {abierto && !modoSimple && (clave === 'nuevos' || clave === 'tenes') && renderBarraPct(clave, indices)}
              {abierto && modoSimple && (clave === 'nuevos' || clave === 'tenes') && renderPctSimple(clave, indices)}
            </td>
          </tr>
          {abierto && delBloque.map(modoSimple ? renderFilaSimple : renderFila)}
        </React.Fragment>
      );
    });
  };

  const seleccionablesVisibles = visibles.filter(({ d }) => !d.excluido);
  const todosVisiblesSeleccionados =
    seleccionablesVisibles.length > 0 &&
    seleccionablesVisibles.every(({ i }) => filasSeleccionadas[i] === true);

  const seleccionarVisibles = valor => {
    setFilasSeleccionadas(actual => {
      const nuevo = { ...actual };
      for (const { i } of seleccionablesVisibles) nuevo[i] = valor;
      return nuevo;
    });
  };

  const seleccionarFila = (i, valor) => {
    setFilasSeleccionadas(actual => ({ ...actual, [i]: valor }));
  };

  const limpiarFiltros = () => {
    setFiltroTexto('');
    setFiltroEstado('todos');
    setFilasSeleccionadas({});
  };

  const abrirDetalle = i => {
    setVistaRevision('tarjetas');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document
          .getElementById(`remito-producto-${i}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  };

  const alternarPanel = i => setFilaAbierta(actual => (actual === i ? null : i));

  // "Copiar % de ese": toma el % de venta del producto parecido (otro tamaño) para cada medida
  // (bolsa / kilo / 1/2 / 1/4) y lo aplica a este producto nuevo.
  const copiarPorcentajes = (i, producto) => {
    const costoBase = numero(producto.costo);
    const pctDe = pr => {
      const guardado = numero(pr.porcentajeRecargo);
      if (guardado !== null) return guardado;
      const precio = numero(pr.precioVenta), f = numero(pr.factor);
      return costoBase > 0 && precio > 0 && f > 0 ? Math.round((precio / (costoBase * f) - 1) * 1000) / 10 : null;
    };
    const valores = { envase: null, entero: null, medio: null, cuarto: null };
    for (const pr of producto.presentaciones || []) {
      if (pr.activo === false) continue;
      const f = numero(pr.factor), p = pctDe(pr);
      if (p === null || !(f > 0)) continue;
      if (f > 1 && valores.envase === null) valores.envase = p;
      else if (Math.abs(f - 1) < 0.0005) valores.entero = p;
      else if (Math.abs(f - 0.5) < 0.0005) valores.medio = p;
      else if (Math.abs(f - 0.25) < 0.0005) valores.cuarto = p;
    }
    if (Object.values(valores).every(x => x === null)) {
      setError(`${producto.nombre} no tiene porcentajes para copiar.`);
      return;
    }
    aplicarRecargosMasivos('nuevos', [i], valores);
  };

  const cambiarModoPrecio = (i, item, modo) => {
    if (modo === 'mantener') {
      cambiarPrecioPresentacion(i, item.id, { modo: 'mantener', aprobado: false });
      return;
    }
    if (modo === 'recargo') {
      cambiarPrecioPresentacion(i, item.id, {
        modo: 'recargo',
        valor: numero(item.recargoParaSugerir) ?? 0,
        redondeo: redondeoVenta.paso,
        direccion: redondeoVenta.direccion,
        aprobado: false
      });
      return;
    }
    cambiarPrecioPresentacion(i, item.id, {
      modo: 'manual',
      valor: item.precioFinal ?? item.venta ?? '',
      aprobado: false
    });
  };

  const validarFila = i => {
    actualizar(i, { costoRevisado: true, confirmado: true });
    setError('');
  };

  // Precio que mantiene tu ganancia con el costo nuevo (con tu redondeo). null si no se puede calcular.
  const precioQueMantiene = item => {
    const costo = numero(item.costoNuevo), recargo = numero(item.recargoParaSugerir);
    if (!(costo > 0) || recargo === null) return null;
    const precio = precioConRecargo(costo, recargo, redondeoVenta.paso);
    return precio > 0 ? precio : null;
  };
  const variacionCostoDe = item => {
    const antes = numero(item.costoAnterior), ahora = numero(item.costoNuevo);
    return antes > 0 && ahora > 0 ? (ahora - antes) / antes * 100 : null;
  };
  // Un clic: aplica el precio que mantiene la ganancia y lo deja aprobado.
  const aplicarPrecioQueMantiene = (i, item) => {
    cambiarPrecioPresentacion(i, item.id, {
      modo: 'recargo',
      valor: Math.round(numero(item.recargoParaSugerir) * 100) / 100,
      redondeo: redondeoVenta.paso,
      direccion: redondeoVenta.direccion
    });
    cambiarPrecioPresentacion(i, item.id, { aprobado: true });
  };
  // Precios de una fila cuyo costo subió y todavía no se tocaron: candidatos a "subir todos".
  const preciosParaSubir = d => {
    if (d.excluido || d.revision?.nuevo) return [];
    const a = datosFila(d);
    if (!a?.p) return [];
    return (a.presentaciones || []).filter(item => {
      if ((item.decision?.modo || 'mantener') !== 'mantener') return false;
      const variacion = variacionCostoDe(item), precio = precioQueMantiene(item);
      return variacion > 0.05 && precio > numero(item.venta);
    });
  };
  const subirPreciosQueAumentaron = indices => {
    let filas = 0, precios = 0;
    for (const i of indices) {
      const lista = preciosParaSubir(remito.detalles[i]);
      if (!lista.length) continue;
      filas++; precios += lista.length;
      for (const item of lista) aplicarPrecioQueMantiene(i, item);
    }
    setError('');
    setMensaje(filas
      ? `Listo: se subieron ${precios} ${precios === 1 ? 'precio' : 'precios'} en ${filas} ${filas === 1 ? 'producto' : 'productos'}, manteniendo tu ganancia. Revisalos y tocá "OK".`
      : 'No hay precios para subir: ninguno aumentó de costo.');
  };

  // Selector de coincidencia: sugeridos, inventario completo, crear o ver detalle.
  const elegirCoincidencia = (i, d, r, valor) => {
    if (!valor || valor.startsWith('c:')) {
      if (!valor && r.a.p) desvincular(i);
      return;
    }
    if (valor === '__nuevo') { prepararNuevo(i); return; }
    if (valor === '__detalle') { setFilaAbierta(i); return; }

    const [origen, id] = valor.split(':');
    const producto = remito.productos.find(p => Number(p.id) === Number(id));
    if (!producto) return;

    if (origen === 's') {
      const c = (coincidenciasPorFila[i] || []).find(x => Number(x.producto.id) === Number(id));
      seleccionar(i, producto.id, c?.presentacion?.id || '');
      return;
    }

    // Elegido del inventario completo: asignación manual (propone renombrar).
    const sugerida = sugerirPresentacion(producto, interpretarRenglon(d)).presentacion;
    seleccionar(i, producto.id, sugerida?.id || '', { manual: true });
  };

  const textoLectura = lectura => [
    lectura.envase,
    lectura.contenido ? `${lectura.contenido.valor} ${lectura.contenido.unidad}` : null,
    lectura.unidadesPorEnvase ? `${lectura.unidadesPorEnvase} unidades` : null
  ].filter(Boolean).join(' · ');

  const productosOrdenados = (remito.productos || [])
    .slice()
    .sort((x, y) => String(x.nombre).localeCompare(String(y.nombre), 'es'));

  const renderCoincidencia = (i, d, r) => {
    const { v, a, esNuevo } = r;
    const bloqueado = busy || d.excluido;

    if (esNuevo) {
      // Solo como pista si el nombre (sin el tamaño) es casi igual: "Whiskas Pescado" no es "Sabrositos Pescado".
      const parecido = (parecidosOtroTamano[i] || []).find(c => c.puntos >= 75)?.producto;
      // Aunque la IA no haya encontrado coincidencia, se puede asociar a un producto que ya existe.
      const posibles = [...(coincidenciasReales[i] || []), ...(parecidosOtroTamano[i] || [])]
        .filter((c, k, lista) => lista.findIndex(x => Number(x.producto.id) === Number(c.producto.id)) === k);
      return (
        <div className="ria2-nuevo-celda">
          <label
            className="ria2-pill ria2-pill-nuevo"
            title="Producto nuevo. Desplegá para modificarlo o asociarlo a uno que ya tenés"
          >
            <Plus size={13} />
            <select
              aria-label={`Producto nuevo o asociar, fila ${i + 1}`}
              value="__actual"
              disabled={bloqueado}
              onChange={e => {
                const valor = e.target.value;
                if (valor === '__editar') { prepararNuevo(i); return; }
                if (valor === '__sinVincular') { descartarNuevo(i); return; }
                // El buscador del detalle aparece en filas sin asociar: deja de ser "nuevo" y se abre para buscar.
                if (valor === '__detalle') { descartarNuevo(i); setFilaAbierta(i); return; }
                elegirCoincidencia(i, d, r, valor);
              }}
            >
              <option value="__actual">Nuevo: {v.nuevo.nombre}</option>
              <option value="__editar">Modificar el producto nuevo…</option>
              {posibles.length > 0 && (
                <optgroup label="¿Es uno de estos? Asociar">
                  {posibles.map(c => (
                    <option key={c.producto.id} value={`s:${c.producto.id}`}>{c.producto.nombre}</option>
                  ))}
                </optgroup>
              )}
              <option value="__detalle">Buscar en mi inventario…</option>
              <option value="__sinVincular">No es nuevo: dejar sin asociar</option>
              <optgroup label="Asociar a un producto que ya tengo">
                {productosOrdenados.map(p => (
                  <option key={p.id} value={`m:${p.id}`}>{p.nombre}</option>
                ))}
              </optgroup>
            </select>
          </label>
          {parecido && (
            <small className="ria2-parecido" title="Mismo producto en otro tamaño: es otra bolsa, se crea aparte">
              Parecido a <b>{parecido.nombre}</b> (otro tamaño)
              {' · '}
              <button type="button" className="ria2-link" disabled={bloqueado} onClick={() => copiarPorcentajes(i, parecido)}>
                Copiar % de ese
              </button>
              {' · '}
              <button type="button" className="ria2-link" disabled={bloqueado} onClick={() => descartarNuevo(i)}>
                No es nuevo
              </button>
            </small>
          )}
        </div>
      );
    }

    const sugeridos = (coincidenciasReales[i] || [])
      .filter(c => Number(c.producto.id) !== Number(a.p?.id));
    const otroTamano = (parecidosOtroTamano[i] || [])
      .filter(c => Number(c.producto.id) !== Number(a.p?.id));

    const clase = a.p
      ? v.preseleccion === 'automatica' ? 'ria2-pill-auto' : 'ria2-pill-ok'
      : sugeridos.length ? 'ria2-pill-revisar' : 'ria2-pill-nuevo';

    const Icono = a.p ? CheckCircle2 : sugeridos.length ? AlertTriangle : Plus;

    // Nombre distinto entre el remito y tu inventario: se ofrece igualarlo ahí mismo (sin abrir el detalle).
    const nombreRemito = String(d.descripcionOriginal || '').trim();
    // Solo si cambian las palabras: el mismo nombre en otro orden o con otras mayúsculas no se ofrece.
    const nombreDistinto = a.p && nombreRemito && !mismasPalabras(a.p.nombre, nombreRemito);
    const renombrando = v.actualizarNombre === true;
    const renombre = nombreDistinto && (renombrando ? (
      <div className="ria2-renombre-fila">
        <input
          type="text"
          maxLength={200}
          aria-label={`Nuevo nombre del producto, fila ${i + 1}`}
          value={v.nombreProducto ?? nombreRemito}
          disabled={bloqueado}
          onChange={e => cambiarRenombre(i, d, { nombreProducto: e.target.value })}
        />
        <small>
          Así se va a llamar en tu inventario (podés corregirlo).{' '}
          <button type="button" className="ria2-link" disabled={bloqueado} onClick={() => cambiarRenombre(i, d, { actualizarNombre: false })}>
            Dejar "{a.p.nombre}"
          </button>
        </small>
      </div>
    ) : (
      <small className="ria2-renombre-oferta">
        En tu inventario se llama distinto.{' '}
        <button type="button" className="ria2-link" disabled={bloqueado} onClick={() => cambiarRenombre(i, d, { actualizarNombre: true, nombreProducto: v.nombreProducto ?? nombreRemito })}>
          ✎ Ponerle el nombre del remito
        </button>
      </small>
    ));

    return (
      <div className="ria2-nuevo-celda">
      <label
        className={`ria2-pill ${clase}`}
        title={a.p ? a.p.nombre : 'Elegí una coincidencia, buscá en el inventario o creá un producto nuevo'}
      >
        <Icono size={13} />
        <select
          aria-label={`Coincidencia fila ${i + 1}`}
          value={a.p ? `c:${a.p.id}` : ''}
          disabled={bloqueado}
          onChange={e => elegirCoincidencia(i, d, r, e.target.value)}
        >
          {a.p && <option value={`c:${a.p.id}`}>{a.p.nombre}</option>}
          <option value="">
            {a.p
              ? '— Quitar vínculo —'
              : sugeridos.length
                ? `Posibles coincidencias (${sugeridos.length})`
                : 'Crear nuevo producto'}
          </option>
          {sugeridos.length > 0 && (
            <optgroup label="Sugeridos">
              {sugeridos.map(c => (
                <option key={c.producto.id} value={`s:${c.producto.id}`}>
                  {c.producto.nombre} ({c.fuerte ? '★' : `${c.puntos}%`})
                </option>
              ))}
            </optgroup>
          )}
          {otroTamano.length > 0 && (
            <optgroup label="Mismo producto, otro tamaño">
              {otroTamano.map(c => (
                <option key={c.producto.id} value={`s:${c.producto.id}`}>
                  {c.producto.nombre}
                </option>
              ))}
            </optgroup>
          )}
          <option value="__nuevo">+ Crear producto nuevo</option>
          <option value="__detalle">Ver detalle y buscar…</option>
          <optgroup label="Todo el inventario">
            {productosOrdenados.map(p => (
              <option key={p.id} value={`m:${p.id}`}>{p.nombre}</option>
            ))}
          </optgroup>
        </select>
      </label>
      {renombre}
      </div>
    );
  };

  const renderPrecioCompacto = (i, d, item, u) => {
    if (!item) return <span className="ria2-vacio">—</span>;

    const decision = item.decision || { modo: 'mantener' };
    const modo = decision.modo || 'mantener';
    const modificado = modo !== 'mantener';
    const aprobado = decision.aprobado === true;
    const bloqueado = busy || d.excluido;
    const etiqueta = Number(item.factor) === 1
      ? u
      : String(item.nombre || '').split(' ')[0].toLowerCase();

    // Precio anterior para comparar y % de ganancia sobre el costo del remito
    // llevado a esta presentación (pack ÷ unidades, bolsa ÷ kilos).
    const anterior = numero(item.venta);
    const costo = numero(item.costoNuevo);
    const clavePct = `${i}:${item.id}`;
    const pctActual = modo === 'recargo'
      ? numero(decision.valor)
      : modificado && costo > 0 && numero(item.precioFinal) > 0
        ? Math.round((item.precioFinal / costo - 1) * 1000) / 10
        : null;
    const cambiarPct = texto => {
      setPctBorrador(b => ({ ...b, [clavePct]: texto }));
      const limpio = String(texto).trim().replace(',', '.');
      if (limpio === '') {
        cambiarPrecioPresentacion(i, item.id, { modo: 'mantener', aprobado: false });
        return;
      }
      const porcentaje = Number(limpio);
      if (!Number.isFinite(porcentaje) || porcentaje < 0) return;
      cambiarPrecioPresentacion(i, item.id, { modo: 'recargo', valor: porcentaje, redondeo: redondeoVenta.paso, direccion: redondeoVenta.direccion });
    };

    return (
      <div className="ria2-precio-celda">
      <div
        className={`ria2-precio${aprobado ? ' ria2-precio-ok' : modificado ? ' ria2-precio-pend' : ''}`}
        title={`${item.nombre} · ${item.factor} ${u} · actual ${dinero(item.venta)} · recomendado ${dinero(item.sugerido)}`}
      >
        <input
          type="number"
          min="0.01"
          step="0.01"
          aria-label={`Precio ${item.nombre} fila ${i + 1}`}
          value={modo === 'manual' ? decision.valor ?? '' : item.precioFinal ?? ''}
          disabled={bloqueado}
          onChange={e =>
            cambiarPrecioPresentacion(i, item.id, { modo: 'manual', valor: e.target.value })
          }
        />
        <small>({etiqueta})</small>
        <input
          type="checkbox"
          aria-label={`Aprobar precio ${item.nombre} fila ${i + 1}`}
          title={modificado ? 'Aprobar este precio' : 'Tildá si el precio actual está bien (se mantiene sin cambios)'}
          checked={aprobado}
          disabled={bloqueado || !(numero(item.precioFinal) > 0)}
          onChange={e => cambiarPrecioPresentacion(i, item.id, { aprobado: e.target.checked })}
        />
      </div>
      {(anterior > 0 || costo > 0) && (
        <div className="ria2-precio-ant">
          {costo > 0 && <span title={`Costo del remito por ${etiqueta}`}>costo {money(costo)}</span>}
          {anterior > 0 && <span title={`Precio de venta actual por ${etiqueta}`}>antes {money(anterior)}</span>}
          {costo > 0 && <label title="Ganancia sobre el costo del remito">+
            <input
              type="text"
              inputMode="decimal"
              // Sin cambios: muestra (en gris) lo que hoy le ganás con el costo nuevo, no un "0" que confunde.
              placeholder={anterior > 0 && costo > 0 ? String(Math.round((anterior / costo - 1) * 100)) : '0'}
              aria-label={`Porcentaje sobre costo ${item.nombre} fila ${i + 1}`}
              value={pctBorrador[clavePct] ?? (pctActual === null ? '' : String(pctActual).replace('.', ','))}
              disabled={bloqueado}
              onChange={e => cambiarPct(e.target.value)}
              onBlur={() => setPctBorrador(b => { const { [clavePct]: _, ...resto } = b; return resto; })}
            />%
          </label>}
        </div>
      )}
      {renderAvisoPrecio(i, item, { modificado, aprobado, bloqueado, anterior })}
      </div>
    );
  };

  // Debajo de cada precio, en palabras simples: qué pasó con el costo y qué hacer con un clic.
  const renderAvisoPrecio = (i, item, { modificado, aprobado, bloqueado, anterior }) => {
    const final = numero(item.precioFinal);
    if (modificado && anterior > 0 && final > 0) {
      const dif = (final - anterior) / anterior * 100;
      const clase = final > anterior ? 'sube' : final < anterior ? 'baja' : 'igual';
      return (
        <div className={`ria2-cambio-precio ${clase}`}>
          <span>
            {final > anterior ? '↑ Sube' : final < anterior ? '↓ Baja' : '= Igual'}: {money(anterior)} → <b>{money(final)}</b>
            {final !== anterior && ` (${dif > 0 ? '+' : ''}${dif.toFixed(1).replace('.', ',')}%)`}
          </span>
          {!aprobado && <button type="button" className="ria2-aplicar" disabled={bloqueado} onClick={() => cambiarPrecioPresentacion(i, item.id, { aprobado: true })}>Aprobar</button>}
          <button type="button" className="ria2-link" disabled={bloqueado} onClick={() => cambiarModoPrecio(i, item, 'mantener')}>Dejar el de antes</button>
        </div>
      );
    }
    const variacion = variacionCostoDe(item);
    if (modificado || variacion === null || Math.abs(variacion) <= 0.05) return null;
    const precio = precioQueMantiene(item);
    const pct = `${Math.abs(variacion).toFixed(1).replace('.', ',')}%`;
    const conviene = precio > 0 && (variacion > 0 ? precio > anterior : precio < anterior);
    return (
      <div className={`ria2-cambio-precio ${variacion > 0 ? 'sube' : 'baja'}`}>
        <span>{variacion > 0 ? `▲ Costo +${pct}` : `▼ Costo −${pct}`}{!conviene && variacion > 0 ? ' · tu precio ya lo cubre' : ''}</span>
        {conviene && (
          <button type="button" className="ria2-aplicar" disabled={bloqueado} title="Mantiene tu ganancia de siempre" onClick={() => aplicarPrecioQueMantiene(i, item)}>
            {variacion > 0 ? 'Subir' : 'Bajar'} a {money(precio)}
          </button>
        )}
      </div>
    );
  };

  // Producto nuevo: el precio se edita directo en el borrador del producto, igual
  // que en "Ver detalle", con el % de ganancia sobre el costo del remito.
  const renderPrecioNuevo = (i, d, pr, u, costoBase) => {
    if (!pr) return <span className="ria2-vacio">—</span>;
    const etiqueta = Number(pr.factor) === 1 ? u : String(pr.nombre || '').split(' ')[0].toLowerCase();
    const bloqueado = busy || d.excluido;
    const lista = d.revision?.nuevo?.presentaciones || [];
    const j = lista.indexOf(pr);
    const costo = costoBase > 0 && numero(pr.factor) > 0 ? costoBase * numero(pr.factor) : null;
    const venta = numero(pr.precioVenta);
    const clavePct = `${i}:n${j}`;
    const pctActual = costo > 0 && venta > 0 ? Math.round((venta / costo - 1) * 1000) / 10 : null;
    // El % queda guardado en la presentación para sugerir precios en próximas compras.
    const cambiarPrecio = (precioVenta, porcentajeRecargo = null) => actualizar(i, {
      nuevo: {
        ...d.revision.nuevo,
        ...(Number(pr.factor) === 1 && !pr.requiereCerrado ? { precioVenta: String(precioVenta) } : {}),
        presentaciones: lista.map((x, k) => (k === j ? { ...x, precioVenta: String(precioVenta), porcentajeRecargo } : x))
      },
      confirmado: false
    });
    const cambiarPct = texto => {
      setPctBorrador(b => ({ ...b, [clavePct]: texto }));
      const porcentaje = Number(String(texto).trim().replace(',', '.'));
      if (String(texto).trim() === '' || !Number.isFinite(porcentaje) || porcentaje < 0) return;
      const precio = precioConRecargo(costo, porcentaje, redondeoVenta.paso);
      if (precio > 0) cambiarPrecio(precio, porcentaje);
    };

    return (
      <div className="ria2-precio-celda">
        <div className="ria2-precio ria2-precio-ok" title={`${pr.nombre} · producto nuevo`}>
          <input
            type="number"
            min="0.01"
            step="0.01"
            aria-label={`Precio ${pr.nombre} fila ${i + 1}`}
            value={pr.precioVenta ?? ''}
            disabled={bloqueado || j < 0}
            onChange={e => cambiarPrecio(e.target.value)}
          />
          <small>({etiqueta})</small>
        </div>
        {costo > 0 && (
          <div className="ria2-precio-ant">
            <span title={`Costo del remito por ${etiqueta}`}>costo {money(costo)}</span>
            <label title="Ganancia sobre el costo del remito">+
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                aria-label={`Porcentaje sobre costo ${pr.nombre} fila ${i + 1}`}
                value={pctBorrador[clavePct] ?? (pctActual === null ? '' : String(pctActual).replace('.', ','))}
                disabled={bloqueado || j < 0}
                onChange={e => cambiarPct(e.target.value)}
                onBlur={() => setPctBorrador(b => { const { [clavePct]: _, ...resto } = b; return resto; })}
              />%
            </label>
          </div>
        )}
      </div>
    );
  };

  // Suma (o reactiva) una medida al producto nuevo, con el mismo % que la presentación de compra.
  const agregarMedidaNueva = (i, d, factor, nombre, costoBase, pct) => {
    const lista = d.revision?.nuevo?.presentaciones || [];
    const precio = costoBase > 0 && pct !== null ? precioConRecargo(costoBase * factor, pct, redondeoVenta.paso) : null;
    const existente = lista.findIndex(x => Math.abs(numero(x.factor) - factor) < 0.0005);
    const nueva = {
      nombre,
      factor,
      precioVenta: precio > 0 ? String(precio) : '',
      permiteDecimal: false,
      requiereCerrado: false,
      activo: true,
      modoPrecio: 'manual',
      porcentajeRecargo: precio > 0 ? pct : null,
      redondeoPrecio: redondeoVenta.paso,
      codigo: ''
    };
    actualizar(i, {
      nuevo: {
        ...d.revision.nuevo,
        presentaciones: existente >= 0
          ? lista.map((x, k) => (k === existente ? { ...x, activo: true, precioVenta: x.precioVenta || nueva.precioVenta } : x))
          : [...lista, nueva]
      },
      confirmado: false
    });
  };

  // Contenido por envase de un producto nuevo: corrige lo leído o indica cuánto rinde un concentrado
  // (1 L que hace 50 L de producto). Cambia el costo por litro/kilo/unidad y cada precio conserva su %.
  const cambiarContenidoNuevo = (i, d, texto, u) => {
    const clave = `${i}:rinde`;
    setPctBorrador(b => ({ ...b, [clave]: texto }));
    const nuevoFactor = numero(String(texto).trim().replace(',', '.'));
    if (!(nuevoFactor > 0) || nuevoFactor > 10000) return;
    const v = d.revision || {};
    const lista = v.nuevo?.presentaciones || [];
    const idx = Number(v.nuevo?.presentacionCompraIndex) || 0;
    const compra = lista[idx];
    const factorViejo = numero(compra?.factor);
    if (!compra || !(factorViejo > 0) || Math.abs(factorViejo - nuevoFactor) < 0.0005) return;
    const costo = numero(v.costoCompra);
    const baseVieja = costo > 0 ? costo / factorViejo : null;
    const baseNueva = costo > 0 ? costo / nuevoFactor : null;
    const leido = compra.leido || { nombre: compra.nombre, factor: factorViejo };
    const recalcular = (pr, factor) => {
      const venta = numero(pr.precioVenta);
      const pct = numero(pr.porcentajeRecargo) ??
        (baseVieja && venta > 0 ? Math.round((venta / (baseVieja * numero(pr.factor)) - 1) * 1000) / 10 : null);
      const precio = baseNueva && pct !== null ? precioConRecargo(baseNueva * factor, pct, redondeoVenta.paso) : null;
      return precio > 0 ? { precioVenta: String(precio), porcentajeRecargo: pct } : {};
    };
    let presentaciones = lista.map((pr, k) => {
      if (k !== idx) return pr.activo === false ? pr : { ...pr, ...recalcular(pr, numero(pr.factor)) };
      const igualQueLeido = Math.abs(leido.factor - nuevoFactor) < 0.0005;
      // A granel la compra es "1 litro": si rinde más, es un concentrado que se corta con agua.
      const origen = !pr.requiereCerrado && Number(leido.factor) === 1 && nuevoFactor > 1
        ? `Concentrado 1 ${u}`
        : leido.nombre;
      return {
        ...pr,
        ...recalcular(pr, nuevoFactor),
        factor: nuevoFactor,
        nombre: igualQueLeido ? leido.nombre : `${origen} · rinde ${formatoCantidad(nuevoFactor)} ${u}`,
        leido
      };
    });
    // Para vender suelto hace falta la presentación de 1 litro / kilo / metro.
    const suelta = { L: '1 litro', kg: '1 kilo', m: '1 metro' }[u];
    if (suelta && nuevoFactor > 1 && !presentaciones.some((pr, k) => k !== idx && Number(pr.factor) === 1 && pr.activo !== false)) {
      const pctCompra = numero(presentaciones[idx].porcentajeRecargo);
      const precio = baseNueva && pctCompra !== null ? precioConRecargo(baseNueva, pctCompra, redondeoVenta.paso) : null;
      presentaciones = [...presentaciones, {
        nombre: suelta, factor: 1, precioVenta: precio > 0 ? String(precio) : '', permiteDecimal: true,
        requiereCerrado: false, activo: true, modoPrecio: 'manual', porcentajeRecargo: pctCompra, redondeoPrecio: redondeoVenta.paso, codigo: ''
      }];
    }
    // En líquidos también el medio litro, con el mismo % que el litro.
    if (u === 'L' && nuevoFactor > 1 && !presentaciones.some(pr => Math.abs(Number(pr.factor) - 0.5) < 0.0005 && pr.activo !== false)) {
      const litro = presentaciones.find((pr, k) => k !== idx && Number(pr.factor) === 1);
      const pct = numero(litro?.porcentajeRecargo) ?? numero(presentaciones[idx].porcentajeRecargo);
      const precio = baseNueva && pct !== null ? precioConRecargo(baseNueva * 0.5, pct, redondeoVenta.paso) : null;
      presentaciones = [...presentaciones, {
        nombre: '1/2 litro', factor: 0.5, precioVenta: precio > 0 ? String(precio) : '', permiteDecimal: false,
        requiereCerrado: false, activo: true, modoPrecio: 'manual', porcentajeRecargo: pct, redondeoPrecio: redondeoVenta.paso, codigo: ''
      }];
    }
    const base = presentaciones.find((pr, k) => k !== idx && Number(pr.factor) === 1 && pr.activo !== false);
    actualizar(i, {
      nuevo: { ...v.nuevo, presentaciones, contenidoEnvase: nuevoFactor, ...(base ? { precioVenta: base.precioVenta } : {}) },
      confirmado: false,
      costoRevisado: false
    });
  };

  // Unidad de un producto nuevo (un / L / kg): lo rearma como se vende, p. ej. "Bidones por 5 lts"
  // son envases vacíos por unidad, o un "por mayor" que en realidad es por litro.
  const cambiarUnidadNueva = (i, d, tipo) => {
    const v = d.revision || {};
    const alta = altaConUnidad({
      nombre: v.nuevo?.nombre || d.descripcionOriginal,
      datosExtraidos: d.datosExtraidos || {},
      costoEnvase: v.costoCompra,
      productos: remito?.productos || [],
      tipo
    });
    const armado = alta.datos ? cambiosProductoNuevo(alta.datos) : { error: alta.errores[0] };
    if (armado.error) {
      setError(`Fila ${i + 1}: ${armado.error}`);
      return;
    }
    setPctBorrador(b => Object.fromEntries(Object.entries(b).filter(([k]) => !k.startsWith(`${i}:`))));
    setError('');
    actualizar(i, armado.cambios);
  };

  const renderAgregarMedida = (i, d, u, costoBase, pct, hayOtras = false) => {
    const lista = d.revision?.nuevo?.presentaciones || [];
    const opciones = (MEDIDAS_EXTRA[u] || []).filter(([f]) =>
      !lista.some(x => x.activo !== false && Math.abs(numero(x.factor) - f) < 0.0005)
    );
    if (!opciones.length) return hayOtras ? null : <span className="ria2-vacio">—</span>;
    return (
      <select
        className="ria2-agregar-medida"
        aria-label={`Agregar presentación fila ${i + 1}`}
        title="Sumar otra forma de venta a este producto nuevo"
        value=""
        disabled={busy || d.excluido}
        onChange={e => {
          const op = opciones.find(([f]) => String(f) === e.target.value);
          if (op) agregarMedidaNueva(i, d, op[0], op[1], costoBase, pct);
        }}
      >
        <option value="">+ Agregar medida…</option>
        {opciones.map(([f, nombre]) => <option key={f} value={f}>{nombre}</option>)}
      </select>
    );
  };

  const renderCandidato = (i, c, principal) => (
    <div key={c.producto.id} className={`ria-candidato${principal ? ' ria-candidato-principal' : ''}`}>
      <div className="ria-candidato-titulo">
        <strong>{c.producto.nombre}</strong>
        <span className="ria-puntos" title="Grado de coincidencia">{c.fuerte ? '★' : `${c.puntos}%`}</span>
      </div>
      <small>
        {c.presentacion
          ? `Presentación: ${c.presentacion.nombre} (${Number(c.presentacion.factor)} ${c.producto.unidadBase || ''})`
          : 'Presentación a elegir'}
      </small>
      {c.razones.slice(0, 2).map(razon => <small key={razon} className="ria-ok">✓ {razon}</small>)}
      {c.diferencias.map(dif => <small key={dif} className="ria-aviso">⚠ {dif}</small>)}
      <button
        type="button"
        className={principal ? 'btn btn-primary' : 'btn btn-secondary'}
        disabled={busy}
        onClick={() => seleccionar(i, c.producto.id, c.presentacion?.id || '')}
      >
        Usar {principal ? 'esta coincidencia' : ''}
      </button>
    </div>
  );

  const renderPrecioPresentacion = (i, d, item, unidad) => {
    const decisionItem = item.decision || { modo: 'mantener' };
    const modo = decisionItem.modo || 'mantener';
    const modificado = modo !== 'mantener';
    const aprobado = decisionItem.aprobado === true;
    const precioCorrecto = numero(item.precioFinal) > 0;
    const bloqueado = busy || d.excluido;
    const ganancia =
      Number.isFinite(item.precioFinal) && Number.isFinite(item.costoNuevo)
        ? item.precioFinal - item.costoNuevo
        : null;
    const margen = margenSobreVenta(item.precioFinal, item.costoNuevo);

    return (
      <div
        key={item.id}
        className={[
          'ria-pres',
          item.esCompra ? 'ria-pres-compra' : '',
          modificado ? (aprobado ? 'ria-pres-aprobada' : 'ria-pres-pendiente') : ''
        ].join(' ')}
      >
        <div className="ria-pres-titulo">
          <strong title={item.nombre}>{item.nombre}</strong>
          <span>{item.factor} {unidad}{item.esCompra && <em>Compra</em>}</span>
        </div>

        <dl className="ria-pres-datos">
          <div><dt>Costo ant.</dt><dd>{dinero(item.costoAnterior)}</dd></div>
          <div><dt>Costo nuevo</dt><dd>{dinero(item.costoNuevo)}</dd></div>
          <div><dt>Precio actual</dt><dd>{dinero(item.venta)}</dd></div>
          <div><dt>Recargo ant.</dt><dd>{pct(item.recargoAnterior)}</dd></div>
        </dl>

        <div className="ria-pres-edicion">
          <label>
            <span>Recargo nuevo %</span>
            <input
              type="number"
              min="0"
              step="0.01"
              aria-label={`Recargo nuevo ${item.nombre} fila ${i + 1}`}
              placeholder={
                item.recargoParaSugerir !== null && Number.isFinite(item.recargoParaSugerir)
                  ? item.recargoParaSugerir.toFixed(1)
                  : ''
              }
              value={modo === 'recargo' ? decisionItem.valor ?? '' : ''}
              disabled={bloqueado}
              onChange={e =>
                cambiarPrecioPresentacion(i, item.id, {
                  modo: 'recargo',
                  valor: e.target.value,
                  redondeo: redondeoVenta.paso,
                  direccion: redondeoVenta.direccion
                })
              }
            />
          </label>
          <div>
            <span>Recomendado</span>
            <button
              type="button"
              className="ria-link"
              title="Usar el precio recomendado (requiere aprobación)"
              disabled={bloqueado || !(item.sugerido > 0)}
              onClick={() => cambiarModoPrecio(i, item, 'recargo')}
            >
              {dinero(item.sugerido)}
            </button>
          </div>
        </div>

        <div className="ria-pres-final">
          <span>Precio final</span>
          <div className="ria-pres-ajuste">
            <button
              type="button"
              className="btn btn-secondary"
              aria-label={`Bajar $100 ${item.nombre} fila ${i + 1}`}
              disabled={bloqueado || !precioCorrecto}
              onClick={() => ajustarPrecioFila(i, item, 'bajar')}
            >
              −$100
            </button>
            <input
              type="number"
              min="0.01"
              step="0.01"
              aria-label={`Precio final ${item.nombre} fila ${i + 1}`}
              value={modo === 'manual' ? decisionItem.valor ?? '' : item.precioFinal ?? ''}
              disabled={bloqueado}
              onChange={e =>
                cambiarPrecioPresentacion(i, item.id, { modo: 'manual', valor: e.target.value })
              }
            />
            <button
              type="button"
              className="btn btn-secondary"
              aria-label={`Subir $100 ${item.nombre} fila ${i + 1}`}
              disabled={bloqueado || !precioCorrecto}
              onClick={() => ajustarPrecioFila(i, item, 'subir')}
            >
              +$100
            </button>
          </div>
        </div>

        <dl className="ria-pres-datos">
          <div><dt>Ganancia</dt><dd className={ganancia < 0 ? 'ria-negativo' : ''}>{dinero(ganancia)}</dd></div>
          <div><dt>Margen</dt><dd className={margen < 0 ? 'ria-negativo' : ''}>{pct(margen)}</dd></div>
        </dl>

        <div className="ria-pres-aprobar">
          <label>
            <input
              type="checkbox"
              aria-label={`Aprobar ${item.nombre} en detalle fila ${i + 1}`}
              checked={modificado && aprobado}
              disabled={bloqueado || !modificado || !precioCorrecto}
              onChange={e => cambiarPrecioPresentacion(i, item.id, { aprobado: e.target.checked })}
            />
            {modificado ? (aprobado ? 'Aprobado' : 'Aprobar') : 'Sin cambios'}
          </label>
          {modificado && (
            <button
              type="button"
              className="ria-link"
              disabled={bloqueado}
              onClick={() => cambiarModoPrecio(i, item, 'mantener')}
            >
              Mantener actual
            </button>
          )}
        </div>
      </div>
    );
  };

  // Panel con todo lo que no entra en una línea de la tabla.
  const renderPanel = ({ d, i, r, motivos, listo }) => {
    const { v, a, esNuevo, presCompraNuevo, compra, codigoTexto, codigo } = r;
    const datos = d.datosExtraidos || {};
    const bloqueado = busy || d.excluido;
    const identificado = !!(a.p && a.pr);
    const [mejor, ...alternativas] = coincidenciasPorFila[i] || [];
    const precios = (a.presentaciones || []).filter(item => item.activo !== false);
    const destinoCodigo = r.presCodigo?.nombre || 'la presentación de compra';

    // Opciones para el destino del código (bolsa, kilo suelto, etc.).
    const opcionesCodigo = esNuevo
      ? (v.nuevo.presentaciones || [])
          .map((pr, indice) => ({ valor: String(indice), nombre: pr.nombre, activo: pr.activo !== false }))
          .filter(x => x.activo)
      : (a.p?.presentaciones || [])
          .filter(pr => pr.activo !== false)
          .map(pr => ({ valor: String(pr.id), nombre: `${pr.nombre} (${Number(pr.factor)} ${a.p.unidadBase || ''})` }));

    const valorCodigo = esNuevo
      ? String(Number.isInteger(v.presentacionCodigoIndex) ? v.presentacionCodigoIndex : Number(v.nuevo.presentacionCompraIndex) || 0)
      : String(v.presentacionCodigoId || a.pr?.id || '');

    const cambiarDestinoCodigo = valor => {
      const cambios = esNuevo
        ? { presentacionCodigoIndex: Number(valor) === Number(v.nuevo.presentacionCompraIndex) ? null : Number(valor) }
        : { presentacionCodigoId: Number(valor) === Number(a.pr?.id) ? null : Number(valor) };
      actualizar(i, { ...cambios, aprobarCodigoBarras: false, confirmado: false });
    };

    return (
      <div className="ria2-panel">
        <section>
          <h4>Producto detectado</h4>
          <strong>{d.descripcionOriginal || 'Producto sin identificar'}</strong>
          {(datos.marca || datos.variante) && (
            <small>{[datos.marca, datos.variante].filter(Boolean).join(' · ')}</small>
          )}
          <small className="ria-gris">
            IA: {datos.cantidad ?? '—'} × {datos.costoUnitario !== null && datos.costoUnitario !== undefined ? money(datos.costoUnitario) : '—'}
            {datos.subtotal ? ` = ${money(datos.subtotal)}` : ''}
          </small>
          {datos.codigoProveedor && <small className="ria-gris">Cód. proveedor: {datos.codigoProveedor}</small>}
          {datos.advertencias && <small className="ria-aviso">⚠ {datos.advertencias}</small>}
          {a.p && !esNuevo && renderRenombre(i, d, a.p, bloqueado)}
        </section>

        <section>
          <h4>Coincidencia en inventario</h4>
          {esNuevo ? (
            <>
              <span className="ria-chip ria-chip-nuevo">Producto nuevo</span>
              <strong>{v.nuevo.nombre}</strong>
              <div className="ria-botones">
                <button type="button" className="btn btn-secondary" disabled={bloqueado} onClick={() => prepararNuevo(i)}>Modificar</button>
                <button type="button" className="btn btn-secondary" disabled={bloqueado} onClick={() => descartarNuevo(i)}>Descartar</button>
              </div>
            </>
          ) : a.p ? (
            <>
              <span className={`ria-chip ${v.preseleccion === 'automatica' ? 'ria-chip-auto' : 'ria-chip-ya_registrado'}`}>
                {v.preseleccion === 'automatica' ? 'Preseleccionado: verificá' : 'Vinculado'}
              </span>
              <strong>{a.p.nombre}</strong>
              <button type="button" className="btn btn-secondary" disabled={bloqueado} onClick={() => desvincular(i)}>
                Cambiar producto
              </button>
            </>
          ) : (
            <>
              {mejor
                ? renderCandidato(i, mejor, true)
                : <small className="ria-aviso">Sin coincidencias en el inventario.</small>}
              {alternativas.length > 0 && (
                <details className="ria-alternativas">
                  <summary>Alternativas ({alternativas.length})</summary>
                  {alternativas.map(c => renderCandidato(i, c, false))}
                </details>
              )}
            </>
          )}

          {!esNuevo && (
            <div className="ria-buscar">
              <input
                type="search"
                placeholder="Buscar en inventario por nombre…"
                aria-label={`Buscar producto fila ${i + 1}`}
                value={busquedasProducto[i] ?? ''}
                disabled={bloqueado}
                onChange={e => setBusquedasProducto(actual => ({ ...actual, [i]: e.target.value }))}
              />
              {String(busquedasProducto[i] || '').trim() && (
                <div className="ria2-resultados">
                  {resultadosBusqueda(i, d).length === 0
                    ? <small className="ria-gris">No se encontraron productos.</small>
                    : resultadosBusqueda(i, d).slice(0, 8).map(producto => (
                      <button
                        key={producto.id}
                        type="button"
                        disabled={bloqueado}
                        onClick={() => {
                          const sugerida = sugerirPresentacion(producto, interpretarRenglon(d)).presentacion;
                          seleccionar(i, producto.id, sugerida?.id || '', { manual: true });
                          setBusquedasProducto(actual => ({ ...actual, [i]: '' }));
                        }}
                      >
                        {producto.nombre}
                      </button>
                    ))}
                </div>
              )}
              <button type="button" className="btn btn-secondary" disabled={bloqueado} onClick={() => prepararNuevo(i)}>
                + Crear producto nuevo
              </button>
            </div>
          )}
        </section>

        <section>
          <h4>Código de barras</h4>
          <div className="ria-codigo-entrada">
            <input
              type="text"
              inputMode="numeric"
              maxLength={100}
              autoComplete="off"
              aria-label={`Código de barras detalle fila ${i + 1}`}
              placeholder="Escanear o escribir"
              value={v.codigoBarras ?? datos.codigoBarras ?? ''}
              disabled={bloqueado}
              onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
              onChange={e => actualizar(i, { codigoBarras: e.target.value, aprobarCodigoBarras: false, confirmado: false })}
            />
            <button
              type="button"
              className="btn btn-secondary ria-icono"
              title="Escanear con la cámara"
              aria-label={`Escanear código fila ${i + 1}`}
              disabled={bloqueado}
              onClick={() => setEscanerFila(i)}
            >
              <Camera size={15} />
            </button>
          </div>
          {datos.codigoBarras && String(datos.codigoBarras) !== codigoTexto && (
            <small className="ria-gris">Detectado por IA: {datos.codigoBarras}</small>
          )}
          {(esNuevo || identificado) && opcionesCodigo.length > 1 && (
            <label className="ria2-campo">
              <span>Asociar el código a</span>
              <select
                aria-label={`Presentación del código fila ${i + 1}`}
                value={valorCodigo}
                disabled={bloqueado}
                onChange={e => cambiarDestinoCodigo(e.target.value)}
              >
                {opcionesCodigo.map(x => (
                  <option key={x.valor} value={x.valor}>{x.nombre}</option>
                ))}
              </select>
            </label>
          )}
          {codigoTexto && <span className={`ria-chip ria-chip-${codigo.estado}`}>{codigo.mensaje}</span>}
          {codigoTexto && codigo.advertencias.map(aviso => <small key={aviso} className="ria-aviso">⚠ {aviso}</small>)}
          <label className="remito-tabla-check">
            <input
              type="checkbox"
              aria-label={`Guardar código fila ${i + 1}`}
              checked={v.aprobarCodigoBarras === true}
              disabled={
                bloqueado ||
                (!esNuevo && !identificado) ||
                !codigoTexto ||
                (!codigo.aprobable && v.aprobarCodigoBarras !== true)
              }
              onChange={e => actualizar(i, { codigoBarras: codigoTexto, aprobarCodigoBarras: e.target.checked, confirmado: false })}
            />
            Guardar en {destinoCodigo}
          </label>
        </section>

        <section>
          <h4>Compra</h4>
          {!a.p && !esNuevo && <small className="ria-gris">Lectura: {textoLectura(compra.lectura)}</small>}
          {compra.resumen && (
            <span className={`ria-conversion${compra.estimado ? ' ria-conversion-estimada' : ''}`}>
              {compra.resumen}{compra.estimado ? ' (estimado)' : ''}
            </span>
          )}
          {compra.errores.map(t => <small key={t} className="ria-error">✕ {t}</small>)}
          {compra.advertencias.map(t => <small key={t} className="ria-aviso">⚠ {t}</small>)}
          {a.costoBase !== null && a.p && (
            <small className="ria-gris">Costo por {a.p.unidadBase}: {money(a.costoBase)}</small>
          )}
          {numero(d.ultimaCompraComparable) > 0 && (
            <small className="ria-gris">Última compra: {money(d.ultimaCompraComparable)}</small>
          )}
          {(a.p?.controlEnvases || v.nuevo?.controlEnvases) && <small className="ria-chip">Control de envases</small>}
        </section>

        {!esNuevo && precios.length > 0 && (
          <section className="ria2-panel-precios">
            <h4>Precios por presentación</h4>
            <div className="ria-precios-fila">
              {precios.map(item => renderPrecioPresentacion(i, d, item, a.p?.unidadBase || ''))}
            </div>
          </section>
        )}

        <section>
          <h4>Validación</h4>
          {listo
            ? <span className="ria-estado ria-estado-lista">✓ Listo para ingresar</span>
            : motivos.length
              ? <ul className="ria-motivos">{motivos.map(m => <li key={m}>{m}</li>)}</ul>
              : <span className="ria-estado ria-estado-validar">Listo para validar</span>}
          <button
            type="button"
            className="btn btn-primary"
            disabled={bloqueado || listo || motivos.length > 0}
            onClick={() => validarFila(i)}
          >
            {listo ? '✓ Revisado' : '✓ Validar fila'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => abrirDetalle(i)}>
            Revisar detalle
          </button>
          <label className="remito-tabla-check">
            <input type="checkbox" checked={!!d.excluido} disabled={busy} onChange={e => excluir(i, e.target.checked)} />
            No ingresar
          </label>
        </section>
      </div>
    );
  };

  const renderFila = fila => {
    const { d, i, r } = fila;
    const { v, a, esNuevo, presCompraNuevo, compra, codigoTexto, codigo } = r;
    const bloqueado = busy || d.excluido;
    const estado = estadoDe(fila);
    const abierta = filaAbierta === i;
    const u = unidadCorta(a.p?.unidadBase || v.nuevo?.unidadBase || compra.unidadBase || '');

    const precios = (a.presentaciones || []).filter(item => item.activo !== false);
    const principal =
      precios.find(item => item.esCompra) ||
      precios.slice().sort((x, y) => Number(y.factor) - Number(x.factor))[0] ||
      null;
    const secundaria =
      precios.find(item => item !== principal && Number(item.factor) === 1) ||
      precios.find(item => item !== principal) ||
      null;
    const extras = Math.max(0, precios.length - (principal ? 1 : 0) - (secundaria ? 1 : 0));

    const presNuevas = (v.nuevo?.presentaciones || []).filter(pr => pr.activo !== false);
    // Una presentación del mismo tamaño que la de compra (bidón 1 L y "1 litro") repetiría
    // el mismo precio: la secundaria tiene que ser de otra medida.
    const otrasNuevas = presNuevas
      .filter(pr => pr !== presCompraNuevo && Number(pr.factor) !== Number(presCompraNuevo?.factor))
      .sort((x, y) => Number(x.factor) - Number(y.factor));
    const secundariaNueva = esNuevo
      ? otrasNuevas.find(pr => Number(pr.factor) === 1) || otrasNuevas[0] || null
      : null;

    const stockActual = esNuevo ? 0 : numero(a.p?.stock);
    const stockNuevo =
      stockActual !== null && compra.stockIngresado !== null && (!!(a.p && a.pr) || esNuevo)
        ? Math.round((stockActual + compra.stockIngresado) * 1000) / 1000
        : null;

    const factor = numero(a.pr?.factor ?? presCompraNuevo?.factor) ?? compra.factor;
    const costoCompraNuevo = esNuevo ? a.costoCompra : principal?.costoNuevo ?? null;
    const precioPrincipal = esNuevo ? numero(presCompraNuevo?.precioVenta) : principal?.precioFinal ?? null;
    const costoBaseNuevo = esNuevo && costoCompraNuevo > 0 && factor > 0 ? costoCompraNuevo / factor : null;
    const pctCompraNuevo = esNuevo && costoCompraNuevo > 0 && precioPrincipal > 0
      ? Math.round((precioPrincipal / costoCompraNuevo - 1) * 1000) / 10
      : null;
    const margen = margenSobreVenta(precioPrincipal, costoCompraNuevo);

    const IconoConversion = u === 'L' ? Droplet : u === 'kg' ? Package : Boxes;
    const iconoEstado = {
      ok: <CheckCircle2 size={13} />,
      revisar: <AlertTriangle size={13} />,
      nuevo: <Plus size={13} />,
      validar: <Check size={13} />,
      excluido: <X size={13} />
    }[estado.clave];

    return (
      <React.Fragment key={d.id || i}>
        <tr className={`ria2-fila ria2-fila-${estado.clave}${abierta ? ' ria2-fila-abierta' : ''}`}>
          <td className="c-sel">
            <input
              type="checkbox"
              aria-label={`Seleccionar fila ${i + 1}`}
              checked={filasSeleccionadas[i] === true}
              disabled={bloqueado}
              onChange={e => seleccionarFila(i, e.target.checked)}
            />
          </td>

          <td className="c-num">{i + 1}</td>

          <td className="c-prod" title={d.descripcionOriginal}>
            <span className="ria2-prod">{d.descripcionOriginal || 'Producto sin identificar'}</span>
            {!esNuevo && a.p && a.variacionCosto !== null && Number.isFinite(a.variacionCosto) && (
              <small
                className={`ria2-costo-cambio ${a.variacionCosto > 0.05 ? 'ria2-costo-sube' : a.variacionCosto < -0.05 ? 'ria2-costo-baja' : 'ria2-costo-igual'}`}
                title={`Costo neto de compra: antes ${money(a.costoAnteriorCompra)} → ahora ${money(a.costoCompra)}`}
              >
                {a.variacionCosto > 0.05
                  ? `▲ Costo subió ${a.variacionCosto.toFixed(1).replace('.', ',')} %`
                  : a.variacionCosto < -0.05
                    ? `▼ Costo bajó ${Math.abs(a.variacionCosto).toFixed(1).replace('.', ',')} %`
                    : '= Mismo costo'}
                {' '}({money(a.costoAnteriorCompra)} → {money(a.costoCompra)})
              </small>
            )}
            {a.p && v.actualizarNombre === true && (
              <small className="ria2-renombra" title={`Se renombrará: ${a.p.nombre} → ${v.nombreProducto || ''}`}>
                ✎ renombra producto
              </small>
            )}
          </td>

          <td className="c-coinc">{renderCoincidencia(i, d, r)}</td>

          <td className="c-cod">
            <div className="ria2-cod">
              <input
                type="text"
                inputMode="numeric"
                maxLength={100}
                autoComplete="off"
                aria-label={`Código de barras fila ${i + 1}`}
                placeholder="Ingresar código..."
                value={v.codigoBarras ?? d.datosExtraidos?.codigoBarras ?? ''}
                disabled={bloqueado}
                onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                onChange={e => actualizar(i, { codigoBarras: e.target.value, aprobarCodigoBarras: false, confirmado: false })}
              />
              {codigoTexto && !codigo.aprobable && (
                <span className="ria2-cod-estado ria2-cod-mal" title={codigo.mensaje}><AlertTriangle size={13} /></span>
              )}
              {codigoTexto && codigo.aprobable && v.aprobarCodigoBarras === true && (
                <span className="ria2-cod-estado ria2-cod-ok" title={`Se guardará: ${codigo.mensaje}`}><Check size={13} /></span>
              )}
            </div>
          </td>

          <td className="c-cant">
            <input
              type="number"
              min="0.001"
              step="0.001"
              aria-label={`Cantidad fila ${i + 1}`}
              value={v.cantidad ?? ''}
              disabled={bloqueado}
              onChange={e => cambiarCantidad(i, e.target.value)}
            />
          </td>

          <td className="c-pres">
            {a.p && !esNuevo ? (
              <select
                aria-label={`Presentación de compra fila ${i + 1}`}
                value={v.presentacionId || ''}
                disabled={bloqueado}
                onChange={e => seleccionar(i, v.productoId, e.target.value)}
              >
                <option value="">Elegir…</option>
                {(a.p.presentaciones || [])
                  .filter(pr => pr.activo !== false)
                  .map(pr => (
                    <option key={pr.id} value={pr.id}>
                      {pr.nombre}{pr.requiereCerrado ? ' · cerrado' : ''}
                    </option>
                  ))}
              </select>
            ) : (
              <span className="ria2-texto" title={textoLectura(compra.lectura)}>
                {esNuevo ? presCompraNuevo?.nombre || '—' : compra.lectura.envase}
              </span>
            )}
          </td>

          <td className="c-cont">
            {esNuevo && presCompraNuevo ? (
              <label className="ria2-rinde" title={`Cuánto trae o rinde cada envase. Ej.: si 1 L de concentrado hace 50 L, poné 50 y el costo queda por ${u || 'unidad'} de producto terminado.`}>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`Contenido por envase fila ${i + 1}`}
                  value={pctBorrador[`${i}:rinde`] ?? String(factor ?? '').replace('.', ',')}
                  disabled={bloqueado}
                  onChange={e => cambiarContenidoNuevo(i, d, e.target.value, u)}
                  onBlur={() => setPctBorrador(b => { const { [`${i}:rinde`]: _, ...resto } = b; return resto; })}
                />
                {['liquido', 'bolsa', 'unidad'].includes(v.nuevo?.tipoComercial) ? (
                  <select
                    aria-label={`Unidad de venta fila ${i + 1}`}
                    title="Cómo se vende: por unidad, por litro o por kilo"
                    value={v.nuevo.tipoComercial}
                    disabled={bloqueado}
                    onChange={e => cambiarUnidadNueva(i, d, e.target.value)}
                  >
                    <option value="unidad">un</option>
                    <option value="liquido">L</option>
                    <option value="bolsa">kg</option>
                  </select>
                ) : u}
                <small>contenido / rinde</small>
              </label>
            ) : factor > 0 ? `${formatoCantidad(factor)} ${u}` : '—'}
          </td>

          <td className="c-conv">
            {compra.stockIngresado !== null ? (
              <span
                className={`ria2-conv${compra.estimado ? ' ria2-conv-est' : ''}${compra.errores.length ? ' ria2-conv-error' : compra.advertencias.length ? ' ria2-conv-aviso' : ''}`}
                title={[compra.resumen, ...compra.errores, ...compra.advertencias].filter(Boolean).join('\n')}
              >
                <IconoConversion size={14} />
                {formatoCantidad(numero(v.cantidad))} × {formatoCantidad(factor)} {u} = <b>{formatoCantidad(compra.stockIngresado)} {u}</b>
                {(compra.errores.length > 0 || compra.advertencias.length > 0) && <AlertTriangle size={12} />}
              </span>
            ) : (
              <span className="ria2-vacio">—</span>
            )}
          </td>

          <td className="c-stock">
            {stockNuevo !== null
              ? <span className="ria2-stock">{formatoCantidad(stockActual)} → <b>{formatoCantidad(stockNuevo)}</b></span>
              : <span className="ria2-vacio">—</span>}
          </td>

          <td className="c-money">{esNuevo ? '—' : a.costoAnteriorCompra !== null && Number.isFinite(a.costoAnteriorCompra) ? money(a.costoAnteriorCompra) : '—'}</td>

          <td className="c-costo">
            <input
              type="number"
              min="0.01"
              step="0.01"
              aria-label={`Costo nuevo fila ${i + 1}`}
              value={v.costoCompra ?? ''}
              disabled={bloqueado}
              onChange={e => cambiarCosto(i, e.target.value)}
            />
          </td>

          <td className={`c-var ${a.variacionCosto > 0 ? 'ria2-sube' : a.variacionCosto < 0 ? 'ria2-baja' : ''}`}>
            {a.variacionCosto !== null && Number.isFinite(a.variacionCosto)
              ? `${a.variacionCosto > 0 ? '+' : ''}${a.variacionCosto.toFixed(1)}%`
              : '—'}
          </td>

          <td className="c-precio">
            {esNuevo ? renderPrecioNuevo(i, d, presCompraNuevo, u, costoBaseNuevo) : renderPrecioCompacto(i, d, principal, u)}
          </td>

          <td className="c-precio">
            <div className="ria2-precio-sec">
              {esNuevo ? (
                // Producto nuevo: todas sus otras medidas (1 litro, 1/2 litro…) y la opción de sumar más.
                <div className="ria2-precios-nuevos">
                  {[secundariaNueva, ...otrasNuevas.filter(pr => pr !== secundariaNueva)].filter(Boolean).map(pr => (
                    <React.Fragment key={`${pr.nombre}-${pr.factor}`}>{renderPrecioNuevo(i, d, pr, u, costoBaseNuevo)}</React.Fragment>
                  ))}
                  {renderAgregarMedida(i, d, u, costoBaseNuevo, pctCompraNuevo, !!secundariaNueva)}
                </div>
              ) : renderPrecioCompacto(i, d, secundaria, u)}
              {extras > 0 && (
                <button
                  type="button"
                  className="ria2-mas"
                  title={`${extras} presentaciones más`}
                  onClick={() => setFilaAbierta(i)}
                >
                  +{extras}
                </button>
              )}
            </div>
          </td>

          <td className={`c-margen ${margen < 0 ? 'ria2-sube' : margen !== null ? 'ria2-baja' : ''}`}>
            {pct(margen)}
          </td>

          <td className="c-estado">
            {estado.clave === 'validar' ? (
              <button
                type="button"
                className="ria2-estado ria2-estado-validar"
                disabled={bloqueado}
                onClick={() => validarFila(i)}
                title="Validar fila"
              >
                {iconoEstado} Validar
              </button>
            ) : (
              <button
                type="button"
                className={`ria2-estado ria2-estado-${estado.clave}`}
                onClick={() => setFilaAbierta(i)}
                title={fila.motivos.join('\n') || estado.texto}
              >
                {iconoEstado} {estado.texto}
              </button>
            )}
          </td>

          <td className="c-acc">
            <button
              type="button"
              className="ria2-icono"
              aria-label={`Editar fila ${i + 1}`}
              title="Ver y editar todos los datos de la fila"
              aria-expanded={abierta}
              onClick={() => alternarPanel(i)}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              className={`ria2-icono ${d.excluido ? 'ria2-icono-restaurar' : 'ria2-icono-borrar'}`}
              aria-label={`${d.excluido ? 'Volver a incluir' : 'No ingresar'} fila ${i + 1}`}
              title={d.excluido ? 'Volver a incluir en el ingreso' : 'No ingresar este producto'}
              disabled={busy}
              onClick={() => excluir(i, !d.excluido)}
            >
              {d.excluido ? <Undo2 size={14} /> : <Trash2 size={14} />}
            </button>
          </td>
        </tr>

        {abierta && (
          <tr className="ria2-detalle">
            <td colSpan={18}>{renderPanel(fila)}</td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  // Vista simple: una fila por producto con lo justo para alguien que no maneja computadoras.
  // Usa las mismas piezas que la tabla completa (coincidencia, precios, OK); el resto queda en el lápiz.
  const TEXTO_ESTADO_SIMPLE = { ok: '✓ Listo', validar: 'Está bien', revisar: 'Revisar', nuevo: 'Nuevo', excluido: 'No entra' };
  const renderFilaSimple = fila => {
    const { d, i, r } = fila;
    const { v, a, esNuevo, presCompraNuevo, compra } = r;
    const bloqueado = busy || d.excluido;
    const estado = estadoDe(fila);
    const abierta = filaAbierta === i;
    const u = unidadCorta(a.p?.unidadBase || v.nuevo?.unidadBase || compra.unidadBase || '');
    const precios = (a.presentaciones || []).filter(item => item.activo !== false);
    const principal = precios.find(item => item.esCompra) || precios.slice().sort((x, y) => Number(y.factor) - Number(x.factor))[0] || null;
    // El otro precio (la unidad si viene en pack, o el pack si viene por unidad): siempre a la vista.
    const secundaria = precios.find(item => item !== principal && Number(item.factor) === 1) || precios.find(item => item !== principal) || null;
    const factor = numero(a.pr?.factor ?? presCompraNuevo?.factor) ?? compra.factor;
    const costoBaseNuevo = esNuevo && a.costoCompra > 0 && factor > 0 ? a.costoCompra / factor : null;
    const variacion = !esNuevo && a.p && Number.isFinite(a.variacionCosto) ? a.variacionCosto : null;
    const envase = esNuevo ? presCompraNuevo?.nombre : a.pr?.nombre || compra.lectura?.envase;

    return (
      <React.Fragment key={d.id || i}>
        <tr className={`ria2-fila ria2-simple ria2-fila-${estado.clave}${abierta ? ' ria2-fila-abierta' : ''}`}>
          <td className="s-prod">
            <span className="s-num">{i + 1}</span>
            <div>
              <strong>{d.descripcionOriginal || 'Producto sin identificar'}</strong>
              <small>Así viene en el remito</small>
            </div>
          </td>
          <td className="s-coinc">{renderCoincidencia(i, d, r)}</td>
          <td className="s-cant">
            <input
              type="number"
              min="0.001"
              step="0.001"
              aria-label={`Cantidad fila ${i + 1}`}
              value={v.cantidad ?? ''}
              disabled={bloqueado}
              onChange={e => cambiarCantidad(i, e.target.value)}
            />
            {/* Producto que ya tenés: en qué viene (unidad, pack, bolsa…). Sin elegirla no se puede dar el OK. */}
            {a.p && !esNuevo ? (
              <label className={`s-vende s-viene${!v.presentacionId ? ' s-falta' : ''}`}>
                Viene en
                <select
                  aria-label={`Presentación de compra fila ${i + 1}`}
                  value={v.presentacionId || ''}
                  disabled={bloqueado}
                  onChange={e => seleccionar(i, v.productoId, e.target.value)}
                >
                  <option value="">Elegí…</option>
                  {(a.p.presentaciones || []).filter(pr => pr.activo !== false).map(pr => (
                    <option key={pr.id} value={pr.id}>{pr.nombre}</option>
                  ))}
                </select>
              </label>
            ) : envase && <small>{envase}</small>}
            {compra.stockIngresado !== null && factor > 1 && <small>= {formatoCantidad(compra.stockIngresado)} {u}</small>}
            {/* Producto nuevo: cómo se vende, a la vista. Si el sistema se equivocó, se corrige con un toque. */}
            {esNuevo && ['unidad', 'bolsa', 'liquido'].includes(v.nuevo?.tipoComercial) && (
              <label className="s-vende">
                Se vende por
                <select
                  aria-label={`Se vende por, fila ${i + 1}`}
                  value={v.nuevo.tipoComercial}
                  disabled={bloqueado}
                  onChange={e => cambiarUnidadNueva(i, d, e.target.value)}
                >
                  <option value="unidad">unidad</option>
                  <option value="bolsa">kilo (suelto)</option>
                  <option value="liquido">litro (suelto)</option>
                </select>
              </label>
            )}
          </td>
          <td className="s-costo">
            <input
              type="number"
              min="0.01"
              step="0.01"
              aria-label={`Costo nuevo fila ${i + 1}`}
              value={v.costoCompra ?? ''}
              disabled={bloqueado}
              onChange={e => cambiarCosto(i, e.target.value)}
            />
            {variacion !== null && (
              <small className={variacion > 0.05 ? 's-sube' : variacion < -0.05 ? 's-baja' : 's-igual'}>
                {variacion > 0.05 ? `▲ subió ${variacion.toFixed(1).replace('.', ',')}%` : variacion < -0.05 ? `▼ bajó ${Math.abs(variacion).toFixed(1).replace('.', ',')}%` : '= igual que antes'}
              </small>
            )}
            {variacion !== null && Math.abs(variacion) > 0.05 && <small>antes {money(a.costoAnteriorCompra)}</small>}
            {esNuevo && <small>producto nuevo</small>}
          </td>
          <td className="s-precio">
            {esNuevo ? renderPrecioNuevo(i, d, presCompraNuevo, u, costoBaseNuevo) : renderPrecioCompacto(i, d, principal, u)}
            {!esNuevo && secundaria && renderPrecioCompacto(i, d, secundaria, u)}
          </td>
          <td className="s-estado">
            {estado.clave === 'validar' ? (
              <button type="button" className="ria2-estado ria2-estado-validar s-ok" disabled={bloqueado} onClick={() => validarFila(i)} title="Revisé este producto y está bien">
                <Check size={15} /> {TEXTO_ESTADO_SIMPLE.validar}
              </button>
            ) : (
              <button type="button" className={`ria2-estado ria2-estado-${estado.clave}`} onClick={() => setFilaAbierta(i)} title={fila.motivos.join('\n') || estado.texto}>
                {TEXTO_ESTADO_SIMPLE[estado.clave] || estado.texto}
              </button>
            )}
            {estado.clave !== 'ok' && estado.clave !== 'validar' && fila.motivos[0] && <small className="s-motivo">{fila.motivos[0]}</small>}
            <span className="s-acciones">
              <button type="button" className="ria2-icono" aria-label={`Editar fila ${i + 1}`} title="Ver más datos de este producto" aria-expanded={abierta} onClick={() => alternarPanel(i)}>
                <Pencil size={14} />
              </button>
              <button
                type="button"
                className={`ria2-icono ${d.excluido ? 'ria2-icono-restaurar' : 'ria2-icono-borrar'}`}
                aria-label={`${d.excluido ? 'Volver a incluir' : 'No ingresar'} fila ${i + 1}`}
                title={d.excluido ? 'Volver a incluir en el ingreso' : 'No ingresar este producto'}
                disabled={busy}
                onClick={() => excluir(i, !d.excluido)}
              >
                {d.excluido ? <Undo2 size={14} /> : <Trash2 size={14} />}
              </button>
            </span>
          </td>
        </tr>
        {abierta && (
          <tr className="ria2-detalle">
            <td colSpan={6}>{renderPanel(fila)}</td>
          </tr>
        )}
      </React.Fragment>
    );
  };

  // Totales del ingreso por unidad de inventario.
  const totales = {};
  for (const { d, r } of filas) {
    // Las filas sin producto asignado solo tienen una estimación: no suman.
    if (d.excluido || r.compra.estimado || r.compra.stockIngresado === null) continue;
    const u = unidadCorta(r.a.p?.unidadBase || r.v.nuevo?.unidadBase || r.compra.unidadBase || 'un') || 'un';
    totales[u] = (totales[u] || 0) + r.compra.stockIngresado;
  }
  const textoTotales = Object.entries(totales)
    .map(([u, n]) => `${formatoCantidad(n)} ${u}`)
    .join(' / ') || '—';

  const renombres = incluidos.filter(
    d => d.revision?.productoId && d.revision?.actualizarNombre === true
  ).length;

  const seleccionados = Object.entries(filasSeleccionadas)
    .filter(([i, valor]) => valor && !detalles[Number(i)]?.excluido).length;

  const proveedor = listaProveedores.find(p => Number(p.id) === Number(remito.proveedorId));
  const fecha = remito.fechaComprobante
    ? String(remito.fechaComprobante).slice(0, 10).split('-').reverse().join('/')
    : 'Sin fecha';

  const sinProducto = detalles.filter(d => !d.excluido && !d.revision?.nuevo && !d.revision?.productoId).length;
  const hayNuevos = detalles.some(d => !d.excluido && d.revision?.nuevo);
  const repetidos = filasRepetidas(detalles);

  // Avisos del control de cuentas del servidor (no los comentarios libres de la IA, que pueden
  // afirmar cosas falsas como "la suma coincide").
  const avisosLectura = (() => {
    let doc = remito.datosDocumento;
    if (typeof doc === 'string') { try { doc = JSON.parse(doc); } catch { doc = null; } }
    return (Array.isArray(doc?.advertencias) ? doc.advertencias : [])
      .filter(t => typeof t === 'string' && /^(La suma de los renglones|Se corrigieron|Se armaron|Se reacomodaron)/.test(t));
  })();

  const resumen = { tenes: 0, nuevos: 0, revisar: 0, sube: 0, baja: 0 };
  for (const f of filas) {
    if (f.d.excluido) continue;
    resumen[bloqueDe(f)]++;
    const vc = f.r.a.variacionCosto;
    if (!f.r.esNuevo && f.r.a.p && Number.isFinite(vc)) {
      if (vc > 0.05) resumen.sube++;
      else if (vc < -0.05) resumen.baja++;
    }
  }
  const pendientesDeArmar = filas.filter(f => !f.d.excluido && !f.r.esNuevo && !f.r.a.p && !(coincidenciasReales[f.i] || []).length).length;

  return (
    <div className="remito-tabla-panel ria2">
      {remito.estado !== 'confirmado' && (
        <div className="ria2-resumen" role="status">
          <b>{filas.filter(f => !f.d.excluido).length} productos:</b>
          <span className="ria2-resumen-tenes">✓ {resumen.tenes} ya los tenés</span>
          <span className="ria2-resumen-nuevos">✚ {resumen.nuevos} nuevos</span>
          <span className={resumen.revisar ? 'ria2-resumen-revisar' : 'ria2-resumen-cero'}>⚠ {resumen.revisar} para revisar</span>
          {(resumen.sube > 0 || resumen.baja > 0) && (
            <span className="ria2-resumen-costos">
              Costos: {resumen.sube > 0 && <span className="ria2-costo-sube">▲ {resumen.sube} subieron</span>}
              {resumen.sube > 0 && resumen.baja > 0 && ' · '}
              {resumen.baja > 0 && <span className="ria2-costo-baja">▼ {resumen.baja} bajaron</span>}
            </span>
          )}
          {pendientesDeArmar > 0 && (
            <button type="button" className="ria2-boton ria2-boton-crear" disabled={busy} onClick={() => crearNuevosSeleccionados({ todas: true })}>
              <Plus size={14} /> Crear los {pendientesDeArmar} nuevos
            </button>
          )}
        </div>
      )}
      <div className="ria2-info">
        <div className="ria2-info-remito">
          <FileText size={26} />
          <div>
            <b>{remito.tipoComprobante || 'Remito'} N° {remito.numeroComprobante || 's/n'}</b>
            <small>Proveedor: {proveedor?.nombre || 'Sin proveedor'}</small>
          </div>
        </div>
        <div className="ria2-info-dato"><Calendar size={16} /> Fecha: <b>{fecha}</b></div>
        <div className="ria2-info-dato"><Layers size={16} /> Productos detectados: <b>{detalles.length}</b></div>

        <label className="ria2-buscar">
          <Search size={15} />
          <input
            type="search"
            placeholder="Buscar producto..."
            aria-label="Buscar producto en el remito"
            value={filtroTexto}
            onChange={e => setFiltroTexto(e.target.value)}
          />
        </label>

        <select
          className="ria2-filtro"
          aria-label="Filtrar filas"
          value={filtroEstado}
          onChange={e => setFiltroEstado(e.target.value)}
        >
          <option value="todos">Todos</option>
          <option value="pendientes">Pendientes</option>
          <option value="listos">Listos</option>
          <option value="sinProducto">Sin producto asignado</option>
          <option value="nuevos">Productos nuevos</option>
          <option value="excluidos">Excluidos</option>
        </select>

        <label className="ria2-boton">
          <input
            type="checkbox"
            checked={todosVisiblesSeleccionados}
            disabled={busy}
            onChange={e => seleccionarVisibles(e.target.checked)}
          />
          Seleccionar todo
        </label>

        <button type="button" className="ria2-boton" onClick={limpiarFiltros}>Limpiar</button>

        {(sinProducto > 0 || hayNuevos) && (
          <select
            className="ria2-filtro"
            aria-label="Unidad de los productos nuevos"
            title="Cómo se venden los productos nuevos de este remito. Lo que el nombre deja claro (packs, bolsas de 15 kg, bidones de 5 L) se respeta igual. Los nuevos ya armados con otra unidad se rearman (los seleccionados, o todos si no hay selección)."
            value={unidadMasiva}
            disabled={busy}
            onChange={e => setUnidadMasiva(e.target.value)}
          >
            <option value="auto">Nuevos: automático</option>
            <option value="liquido">Nuevos: litros sueltos</option>
            <option value="bolsa">Nuevos: kilos sueltos</option>
            <option value="unidad">Nuevos: por unidad</option>
          </select>
        )}

        {(sinProducto > 0 || (hayNuevos && unidadMasiva !== 'auto')) && (
          <button
            type="button"
            className="ria2-boton ria2-boton-crear"
            disabled={busy}
            title="Primero vincula los productos que ya tenés y después arma los nuevos con tus márgenes habituales (de las filas seleccionadas, o de todas las que no tienen producto)"
            onClick={crearNuevosSeleccionados}
          >
            <Plus size={14} /> Vincular y crear nuevos{sinProducto > 0 ? ` (${sinProducto})` : ''}
          </button>
        )}
      </div>

      {repetidos.length > 0 && (
        <div className="ria2-aviso-lectura ria2-repetidos" role="alert">
          <AlertTriangle size={16} />
          <div>
            <p><b>Estos productos están repetidos:</b></p>
            <ul>
              {repetidos.map(g => {
                const total = g.filas.reduce((s, i) => s + (numero(detalles[i].revision?.cantidad) || 0), 0);
                return (
                  <li key={g.filas[0]}>
                    {g.nombre}: {g.filas.length} filas ({g.filas.map(i => i + 1).join(', ')}), {formatoCantidad(total)} en total
                    {' '}<button type="button" className="ria-link" onClick={() => { setFiltroEstado('todos'); setFiltroTexto(g.nombre); }}>Ver filas</button>
                  </li>
                );
              })}
            </ul>
            <p>¿Los unifico en una sola fila cada uno? Las otras filas quedan excluidas.</p>
            <button type="button" className="ria2-boton ria2-boton-crear" disabled={busy} onClick={unificarRepetidos}>Sí, unificar</button>
          </div>
        </div>
      )}

      {avisosLectura.length > 0 && (
        <div className={`ria2-aviso-lectura${avisosLectura.some(t => t.startsWith('La suma')) ? ' ria2-aviso-grave' : ''}`} role="alert">
          <AlertTriangle size={16} />
          <div>{avisosLectura.map(t => <p key={t}>{t}</p>)}</div>
        </div>
      )}

      <div className="ria2-modo" role="group" aria-label="Cómo ver la tabla">
        <button type="button" className={modoSimple ? 'activo' : ''} aria-pressed={modoSimple} onClick={() => setModoSimple(true)}>
          Vista simple
        </button>
        <button type="button" className={!modoSimple ? 'activo' : ''} aria-pressed={!modoSimple} onClick={() => setModoSimple(false)}>
          Vista completa (todas las columnas)
        </button>
        {modoSimple && <small>Revisá cada fila: si está bien, tocá <b>"Está bien"</b>. Al final, <b>"Cargar mercadería"</b>.</small>}
      </div>

      <div className={`remito-tabla-scroll ria2-scroll${modoSimple ? ' ria2-scroll-simple' : ''}`}>
        <table className={`ria2-tabla remito-tabla-excel${modoSimple ? ' ria2-tabla-simple' : ''}`}>
          {modoSimple ? (
            <thead>
              <tr>
                <th className="s-prod">Producto</th>
                <th className="s-coinc">En tu inventario es…</th>
                <th className="s-cant">Cantidad</th>
                <th className="s-costo">Costo</th>
                <th className="s-precio">Precio de venta</th>
                <th className="s-estado">¿Está bien?</th>
              </tr>
            </thead>
          ) : (
          <thead>
            <tr>
              <th rowSpan={2} className="c-sel">
                <input
                  type="checkbox"
                  aria-label="Seleccionar todos"
                  checked={todosVisiblesSeleccionados}
                  disabled={busy}
                  onChange={e => seleccionarVisibles(e.target.checked)}
                />
              </th>
              <th rowSpan={2} className="c-num">#</th>
              <th rowSpan={2} className="c-prod">Producto detectado (IA)</th>
              <th rowSpan={2} className="c-coinc">Coincidencia / Inventario</th>
              <th rowSpan={2} className="c-cod">Código de barras</th>
              <th rowSpan={2} className="c-cant">Cant.<br />(compra)</th>
              <th rowSpan={2} className="c-pres">Present.</th>
              <th rowSpan={2} className="c-cont">Contenido<br />por envase</th>
              <th rowSpan={2} className="c-conv">Conversión<br />(unid. inventario)</th>
              <th rowSpan={2} className="c-stock">Stock actual<br />→ nuevo</th>
              <th rowSpan={2} className="c-money">Costo<br />ant.</th>
              <th rowSpan={2} className="c-costo">Costo<br />nuevo</th>
              <th rowSpan={2} className="c-var">Var. %</th>
              <th colSpan={2} className="c-precios">Precios de venta (por presentación)</th>
              <th rowSpan={2} className="c-margen">Margen</th>
              <th rowSpan={2} className="c-estado">Estado</th>
              <th rowSpan={2} className="c-acc">Acciones</th>
            </tr>
            <tr>
              <th className="c-precio">Principal</th>
              <th className="c-precio">Secundaria</th>
            </tr>
          </thead>
          )}
          <tbody>
            {renderBloques()}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={18} className="ria2-sin-filas">No hay productos con ese filtro.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {nuevo !== null && detalles[nuevo] && (
        <div
          className="ria-modal ria-modal-nuevo"
          role="dialog"
          aria-modal="true"
          aria-label={`Producto nuevo fila ${nuevo + 1}`}
          onKeyDown={e => { if (e.key === 'Escape' && !busy) setNuevo(null); }}
        >
        <div className="ria-modal-caja remito-nuevo-contenedor" id="remito-nuevo-tabla">
          <div className="ria-modal-nuevo-titulo">
            <h3>Producto nuevo (fila {nuevo + 1}): {detalles[nuevo].descripcionOriginal}</h3>
            <button type="button" className="ria-modal-cerrar" aria-label="Cerrar producto nuevo" disabled={busy} onClick={() => setNuevo(null)}>
              <X size={18} />
            </button>
          </div>
          {!nuevoAvanzado ? (
            <RemitoNuevoRapido
              detalle={detalles[nuevo]}
              catalogo={remito.productos || []}
              disabled={busy}
              onSave={datos => guardarNuevoRapido(nuevo, datos)}
              onCancel={() => setNuevo(null)}
              onAvanzado={() => setNuevoAvanzado(true)}
            />
          ) : (
            <ProductoForm
              producto={{ nombre: detalles[nuevo].descripcionOriginal || '', presentaciones: [] }}
              proveedores={proveedores}
              busy={busy}
              onSave={datos => guardarNuevoAvanzado(nuevo, datos)}
              onCancel={() => setNuevoAvanzado(false)}
            />
          )}
        </div>
        </div>
      )}

      <div className={`ria2-pie${modoSimple ? ' ria2-pie-simple' : ''}`}>
        {!modoSimple && (
        <div className="ria2-pie-dato ria2-pie-verde">
          <PackageCheck size={18} /> <span>Seleccionados:</span> <b>{seleccionados}</b>
        </div>
        )}
        <div className="ria2-pie-dato ria2-pie-azul">
          <Layers size={18} /> <span>Total a ingresar:</span> <b>{textoTotales}</b>
        </div>
        <div className="ria2-pie-dato ria2-pie-azul">
          <DollarSign size={18} /> <span>Costo total:</span> <b>{money(totalEstimado)}</b>
        </div>

        {renombres > 0 && (
          <div className="ria2-pie-dato ria2-pie-violeta" title="Productos que tomarán el nombre del remito al confirmar">
            <Pencil size={16} /> <span>Se renombrarán {renombres} productos</span>
          </div>
        )}

        {/* Vista simple: un solo paso antes de cargar (valida todas las filas que no tienen problemas). */}
        {modoSimple && pendientes.length > 0 && (
          <button
            type="button"
            className="ria2-boton ria2-boton-ok ria2-todo-bien"
            disabled={busy}
            title="Marca como revisados todos los productos que no tienen nada para corregir"
            onClick={() => okBloque(filas.filter(f => !f.d.excluido).map(f => f.i))}
          >
            <Check size={16} /> Revisé todo: está bien
          </button>
        )}

        {!modoSimple && (
        <details className="ria2-ajustes">
          <summary><Settings2 size={16} /> Ajustes de precios <ChevronDown size={15} /></summary>
          <div className="ria2-ajustes-menu">
            <p className="ria-gris">Se aplican a las filas seleccionadas (también a los productos nuevos).</p>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={crearNuevosSeleccionados}>Vincular y crear nuevos</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={aprobarPreciosSeleccionados}>Aprobar precios seleccionados</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={validarFilasSeleccionadas}>Revisar seleccionados</button>
            <hr />
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={vincularCoincidenciasExactas}>Vincular coincidencias exactas</button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={preseleccionarCoincidenciasSeguras}
              title="Preselecciona solo coincidencias sin ambigüedad y con presentación compatible"
            >
              Preseleccionar coincidencias seguras
            </button>
          </div>
        </details>
        )}

        <button type="button" className="ria2-boton" disabled={busy} onClick={guardarBorrador}>
          <Save size={16} /> Guardar borrador
        </button>

        <button
          type="button"
          className="ria2-confirmar"
          disabled={!puedeConfirmar}
          onClick={confirmarIngreso}
          title={pendientes.length ? `Faltan ${pendientes.length} productos por revisar` : 'Confirmar el ingreso al inventario'}
        >
          <PackageCheck size={18} /> {busy ? 'Confirmando...' : modoSimple ? 'Cargar mercadería' : 'Confirmar ingreso'}
          {pendientes.length > 0 && <small>({pendientes.length} {modoSimple ? 'sin revisar' : 'pendientes'})</small>}
        </button>
      </div>

      <p className="muted ria2-nota">
        Una fila por producto. Con el lápiz se abre el detalle: alternativas, renombrar, código de barras y
        todas las presentaciones. El stock y el costo se actualizan al confirmar; cada precio cambia
        solo si lo aprobás (Principal y Secundaria se aprueban por separado). Recargo es sobre el costo;
        margen es sobre el precio de venta.
      </p>
    </div>
  );
}

  function renderDetalle(d, i) {
    const v = d.revision || {};
    const a = datosFila(d);
    const esNuevo = !!v.nuevo;
    const listo = estaListo(d);

    return (
      <article
        key={d.id || i}
        id={`remito-producto-${i}`}
        className={`remito-producto-card ${
          d.excluido ? 'remito-producto-excluido' : ''
        }`}
        style={{ scrollMarginTop: 20 }}
      >
        <div className="remito-producto-encabezado">
          <div>
            <small>Producto {i + 1} de {detalles.length}</small>
            <h3>{d.descripcionOriginal || 'Producto sin nombre'}</h3>
            <p>
              {listo
                ? '✓ Revisado y listo'
                : d.excluido
                ? 'Excluido del ingreso'
                : 'Pendiente de revisión'}
            </p>
          </div>

          <label className="remito-producto-excluir">
            <input
              type="checkbox"
              checked={!!d.excluido}
              onChange={e => excluir(i, e.target.checked)}
              disabled={busy}
            />
            No ingresar
          </label>
        </div>

        {!d.excluido && (
          <>
            <div className="remito-producto-datos">
              <label>
                Cantidad recibida
                <input
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={v.cantidad ?? ''}
                  onChange={e =>
                    cambiarCantidad(i, e.target.value)
                  }
                  disabled={busy}
                />
              </label>

              <label>
                Costo de compra por presentación
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={v.costoCompra ?? ''}
                  onChange={e =>
                    cambiarCosto(i, e.target.value)
                  }
                  disabled={busy}
                />
              </label>
            </div>

            <div className="remito-producto-identificacion">
              <h4>¿Qué producto es?</h4>

              <div
                style={{
                  marginBottom: 14,
                  padding: 14,
                  border: '1px solid #93c5fd',
                  borderRadius: 10,
                  background: '#eff6ff'
                }}
              >
                <strong>📦 Código de barras del producto</strong>

                <p className="muted">
                  Revisá que sea el código de barras real
                  y no el código interno del proveedor.
                </p>

                <label>
                  Código detectado o ingresado manualmente

                  <input
                    type="text"
                    maxLength={100}
                    placeholder="Ej.: 7791234567890"
                    value={
                      v.codigoBarras ??
                      d.datosExtraidos?.codigoBarras ??
                      ''
                    }
                    onChange={e =>
                      actualizar(i, {
                        codigoBarras: e.target.value,
                        aprobarCodigoBarras: false,
                        confirmado: false
                      })
                    }
                    disabled={busy}
                  />
                </label>

                {a.p && a.pr && !esNuevo && (
                  <p style={{ marginTop: 10 }}>
                    Se guardará en:
                    <strong>
                      {' '}{a.p.nombre} — {revisarFila(d, i).presCodigo?.nombre || a.pr.nombre}
                    </strong>
                  </p>
                )}

                {esNuevo && (
                  <p className="muted" style={{ marginTop: 10 }}>
                    Se asociará a la presentación de compra
                    del producto nuevo.
                  </p>
                )}

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    marginTop: 12
                  }}
                >
                  <input
                    type="checkbox"
                    checked={v.aprobarCodigoBarras === true}
                    disabled={
                      busy ||
                      (!esNuevo && (!a.p || !a.pr)) ||
                      !String(
                        v.codigoBarras ??
                        d.datosExtraidos?.codigoBarras ??
                        ''
                      ).trim()
                    }
                    onChange={e =>
                      actualizar(i, {
                        codigoBarras: String(
                          v.codigoBarras ??
                          d.datosExtraidos?.codigoBarras ??
                          ''
                        ).trim(),
                        aprobarCodigoBarras: e.target.checked,
                        confirmado: false
                      })
                    }
                  />

                  <span>
                    Apruebo guardar este código de barras
                    en la presentación seleccionada
                  </span>
                </label>
              </div>

              {esNuevo ? (
                <div className="remito-producto-elegido">
                  <strong>Producto nuevo</strong>
                  <p>{v.nuevo.nombre}</p>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => prepararNuevo(i)}
                    disabled={busy}
                  >
                    Modificar producto nuevo
                  </button>
                </div>
              ) : a.p && a.pr ? (
                <div className="remito-producto-elegido">
                  <strong>{a.p.nombre}</strong>
                  <p>Presentación: {a.pr.nombre}</p>

                  {renderRenombre(i, d, a.p, busy)}

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => prepararNuevo(i)}
                    disabled={busy}
                  >
                    Crear como producto nuevo
                  </button>
                </div>
              ) : (
                <p>
                  Seleccioná un producto existente o creá uno nuevo.
                </p>
              )}

              {!esNuevo && (
                <div className="remito-producto-selectores">
                  <div style={{ width: '100%' }}>
                    <strong>Producto existente</strong>

                    {!a.p && !busquedasProducto[i] && (
                      <div style={{
                        marginTop: 10,
                        marginBottom: 12,
                        padding: 12,
                        border: '1px solid #cbd5e1',
                        borderRadius: 10
                      }}>
                        <strong>Productos recomendados del inventario</strong>

                        {!d.candidatos?.length ? (
                          <p className="muted">
                            No encontramos coincidencias.
                            Buscá el producto escribiendo su nombre.
                          </p>
                        ) : (
                          d.candidatos.map((candidato, j) => (
                            <div
                              key={`${candidato.productoId}-${candidato.presentacionId}-${j}`}
                              style={{
                                padding: 12,
                                marginTop: 10,
                                border: '1px solid #e2e8f0',
                                borderRadius: 8
                              }}
                            >
                              <strong>{candidato.nombre}</strong>

                              <p>
                                Presentación: {candidato.presentacion}
                                {' — '}
                                {candidato.factor} {candidato.unidad}
                              </p>

                              <small>
                                Puntuación de coincidencia: {candidato.puntos}
                              </small>

                              {(candidato.razones || []).map((razon, k) => (
                                <p key={k} style={{ color: '#166534' }}>
                                  ✓ {razon}
                                </p>
                              ))}

                              {(candidato.diferencias || []).map((diferencia, k) => (
                                <p key={k} style={{ color: '#b45309' }}>
                                  ⚠ {diferencia}
                                </p>
                              ))}

                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busy}
                                onClick={() => {
                                  seleccionar(
                                    i,
                                    candidato.productoId,
                                    candidato.presentacionId
                                  );
                                }}
                              >
                                Usar este producto y presentación
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                    <label style={{
                      display: 'block',
                      marginTop: 10
                    }}>
                      Buscar por nombre
                      <input
                        type="search"
                        placeholder="Escribí el producto..."
                        value={busquedasProducto[i] ?? ''}
                        disabled={busy}
                        onChange={e => {
                          setBusquedasProducto(actual => ({
                            ...actual,
                            [i]: e.target.value
                          }));

                          setMostrarBusquedaProducto(actual => ({
                            ...actual,
                            [i]: true
                          }));
                        }}
                      />
                    </label>

                    {mostrarBusquedaProducto[i] &&
                      busquedasProducto[i]?.trim() && (
                      <div style={{
                        maxHeight: 220,
                        overflowY: 'auto',
                        border: '1px solid #cbd5e1',
                        borderRadius: 8,
                        marginTop: 5
                      }}>
                        {resultadosBusqueda(i, d).length === 0 ? (
                          <p style={{ padding: 12 }}>
                            No se encontraron productos.
                          </p>
                        ) : (
                          resultadosBusqueda(i, d).map(producto => (
                            <button
                              key={producto.id}
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                confirmarProductoSugerido(i, producto)
                              }
                              style={{
                                display: 'block',
                                width: '100%',
                                textAlign: 'left',
                                padding: 12,
                                border: 'none',
                                borderBottom: '1px solid #e2e8f0',
                                background: 'transparent',
                                cursor: 'pointer'
                              }}
                            >
                              {producto.nombre}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {a.p && (
                    <label>
                      Presentación comprada
                      <select
                        value={v.presentacionId || ''}
                        onChange={e =>
                          seleccionar(
                            i,
                            v.productoId,
                            e.target.value
                          )
                        }
                        disabled={busy}
                      >
                        <option value="">
                          Seleccionar presentación
                        </option>
                        {(a.p.presentaciones || []).map(pr => (
                          <option key={pr.id} value={pr.id}>
                            {pr.nombre} — {pr.factor}{' '}
                            {a.p.unidadBase}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => prepararNuevo(i)}
                    disabled={busy}
                  >
                    + Crear producto nuevo
                  </button>
                </div>
              )}
            </div>

            {nuevo === i && (
              <div className="remito-nuevo-contenedor">
                {!nuevoAvanzado ? (
                  <RemitoNuevoRapido
                    detalle={d}
                    catalogo={remito.productos || []}
                    disabled={busy}
                    onSave={datos =>
                      guardarNuevoRapido(i, datos)
                    }
                    onCancel={() => setNuevo(null)}
                    onAvanzado={() =>
                      setNuevoAvanzado(true)
                    }
                  />
                ) : (
                  <ProductoForm
                    producto={{
                      nombre: d.descripcionOriginal || '',
                      presentaciones: []
                    }}
                    proveedores={proveedores}
                    busy={busy}
                    onSave={datos =>
                      guardarNuevoAvanzado(i, datos)
                    }
                    onCancel={() =>
                      setNuevoAvanzado(false)
                    }
                  />
                )}
              </div>
            )}

{(a.p && !esNuevo) && (
  <section className="remito-producto-costos">
                <h4>Comparación de costos</h4>

                <div className="remito-producto-comparacion">
                  <div>
                    <small>Costo registrado anteriormente</small>
                    <strong>
                      {dinero(a.costoAnteriorCompra)}
                    </strong>
                  </div>

                  <div>
                    <small>Costo de este remito</small>
                    <strong>
                      {dinero(a.costoCompra)}
                    </strong>
                  </div>

                  <div>
                    <small>Variación del costo</small>
                    <strong>
                      {porcentaje(a.variacionCosto)}
                    </strong>
                  </div>
                </div>

                <p className="muted">
                  El costo anterior se estima con el costo
                  registrado del inventario. No necesariamente
                  corresponde a la última factura.
                </p>

                <h4>Precios de venta por presentación</h4>

                <p className="muted">
                  Podés conservar cada precio actual o aprobar
                  uno nuevo. El stock y el costo de compra se
                  actualizarán igualmente al confirmar el remito.
                </p>

                <div className="remito-precios-lista">
                  {a.presentaciones
                    .filter(p => p.activo !== false)
                    .map(p => renderPrecio(i, p))}
                </div>
              </section>
            )}

            {esNuevo && (
              <div className="remito-producto-resumen-nuevo">
                <h4>Presentaciones que se crearán</h4>

                {(v.nuevo.presentaciones || []).map(
                  (pr, j) => (
                    <p key={j}>
                      {pr.nombre}: {dinero(numero(pr.precioVenta))}
                    </p>
                  )
                )}

                <small>
                  El stock se cargará al confirmar el remito.
                </small>
              </div>
            )}

            <div className="remito-producto-validacion">
              <label>
                <input
                  type="checkbox"
                  checked={v.costoRevisado === true}
                  onChange={e =>
                    actualizar(i, {
                      costoRevisado: e.target.checked,
                      confirmado: false
                    })
                  }
                  disabled={busy}
                />
                Revisé cantidad y costo de compra
              </label>

              <label>
                <input
                  type="checkbox"
                  checked={v.confirmado === true}
                               onChange={e => {
                     navegacionPendiente.current =
                       e.target.checked ? i : null;

                     actualizar(i, {
                       confirmado: e.target.checked
                     });
                   }}
                  disabled={
                    busy ||
                    !v.costoRevisado ||
                    !(a.cantidad > 0) ||
                    !(a.costoCompra > 0) ||
                    (!esNuevo && (!a.p || !a.pr)) ||
                    (!esNuevo &&
                      !a.presentaciones.every(precioValido))
                  }
                />
                Acepto este producto para ingresar al stock
              </label>
            </div>

            {listo && (
              <p className="remito-producto-listo">
                ✓ Producto revisado correctamente
              </p>
            )}
          </>
        )}
      </article>
    );
  }

  const totalEstimado = incluidos.reduce((s, d) => {
    const a = datosFila(d);
    return s + (a.totalCompra || 0);
  }, 0);

  const cantidadListos = incluidos.filter(d => estaListo(d)).length;

  return (
    <div className="remitos-ia-contenedor">
      <div className="ria2-cabecera">
        <div className="ria2-titulo">
          <Sparkles size={22} />
          <h2>Carga de Remito con IA</h2>
          <span className="ria2-etiqueta">
            {remito ? (remito.modoCarga === 'precios' ? 'Actualización de precios' : 'Revisión de mercadería') : 'Subí fotos, PDF o Excel'}
          </span>
        </div>

        {remito && remito.modoCarga !== 'precios' && (
          <div className="ria2-chips">
            <span className="ria2-chip">
              <Sparkles size={14} /> IA: {detalles.length} productos detectados
            </span>
            <span className="ria2-chip ria2-chip-verde">
              <CheckCircle2 size={14} /> Coincidencias: {incluidos.filter(d => d.revision?.productoId).length}
            </span>
            <span className="ria2-chip ria2-chip-naranja">
              <AlertTriangle size={14} /> Nuevos: {incluidos.filter(d => !d.revision?.productoId).length}
            </span>
          </div>
        )}

        {onClose && (
          <button
            type="button"
            className="ria2-cerrar"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar"
            title="Cerrar"
          >
            <X size={18} /> Cerrar
          </button>
        )}
      </div>

      <ol className="ria2-pasos" aria-label="Progreso de la carga">
        {[
          'Adjuntar remito',
          'Extraer con IA',
          'Revisar y ajustar',
          'Confirmar ingreso'
        ].map((paso, n) => {
          const actual = !remito
            ? (busy ? 1 : 0)
            : remito.estado === 'confirmado'
              ? 4
              : puedeConfirmar ? 3 : 2;
          const clase = n < actual ? 'hecho' : n === actual ? 'actual' : '';
          return (
            <li key={paso} className={clase} aria-current={n === actual ? 'step' : undefined}>
              <span>{n < actual ? <Check size={14} /> : n + 1}</span>
              {paso}
            </li>
          );
        })}
      </ol>

      {!remito && (
        <div className="ria-inicio-pestanas" role="tablist" aria-label="Remitos">
          <button type="button" role="tab" aria-selected={pestanaInicio === 'cargar'} className={pestanaInicio === 'cargar' ? 'activa' : ''} onClick={() => setPestanaInicio('cargar')}>
            <Plus size={15} /> Cargar remito
          </button>
          <button type="button" role="tab" aria-selected={pestanaInicio === 'anteriores'} className={pestanaInicio === 'anteriores' ? 'activa' : ''} onClick={() => setPestanaInicio('anteriores')}>
            Remitos anteriores{historial.length > 0 && <span className="ria-inicio-contador">{historial.length}</span>}
            {historial.some(h => !['confirmado', 'precios_actualizados'].includes(h.estado)) && <span className="ria-inicio-pend" title="Hay remitos sin confirmar" />}
          </button>
        </div>
      )}

      {!remito && pestanaInicio === 'cargar' && (
        <section className="panel remitos-ia-subida">
          <h3>1. ¿Qué vas a cargar?</h3>
          <div className="rp-modo" role="radiogroup" aria-label="Tipo de carga">
            {[
              ['ingreso', PackageCheck, 'Llegó mercadería', 'Remito o factura: suma stock y actualiza costos y precios'],
              ['precios', DollarSign, 'Solo actualizar precios', 'Lista de precios del proveedor: no toca el stock']
            ].map(([clave, Icono, titulo, ayuda]) => (
              <label key={clave} className={`rp-modo-op${modoCarga === clave ? ' activa' : ''}`}>
                <input type="radio" name="modo-carga" checked={modoCarga === clave} disabled={busy} onChange={() => setModoCarga(clave)} />
                <Icono size={22} />
                <span><b>{titulo}</b><small>{ayuda}</small></span>
              </label>
            ))}
          </div>
          <h3>2. Subí el {modoCarga === 'precios' ? 'archivo de la lista' : 'comprobante'}</h3>

      <p className="muted">
  Podés subir hasta 6 fotografías o un archivo PDF o Excel.
  Verificá que los productos, cantidades y costos sean legibles.
</p>

          <SelectorComprobanteIA
  disabled={busy}
  onSeleccionar={archivos => agregar(archivos)}
/>

          {fotos.length > 0 && (
            <div className="remitos-ia-fotos">
         {fotos.map((foto, i) => (
  <div
    className="remitos-ia-foto"
    key={`${foto.archivo.name}-${i}`}
  >
    {foto.url ? (
      <button
        type="button"
        onClick={() => setAmpliada(foto.url)}
        title="Ampliar fotografía"
      >
        <img
          src={foto.url}
          alt={`Página ${i + 1} del remito`}
        />
      </button>
    ) : (
      <div
        style={{
          padding: 16,
          maxWidth: 220,
          overflowWrap: 'anywhere',
          textAlign: 'center'
        }}
      >
        <strong>📄 Documento</strong>
        <p>{foto.archivo.name}</p>
      </div>
    )}

    <button
      type="button"
      className="btn btn-secondary"
      disabled={busy}
      onClick={() => eliminar(i)}
    >
      Quitar
    </button>
  </div>
))}
            </div>
          )}

          <div className="remitos-ia-acciones">
            <button
              type="button"
              className="btn btn-primary"
              onClick={analizar}
              disabled={busy || fotos.length === 0}
            >
              {busy ? 'Procesando...' : modoCarga === 'precios' ? 'Analizar lista de precios con IA' : 'Analizar remito con IA'}
            </button>
          </div>
        </section>
      )}

      {!remito && pestanaInicio === 'anteriores' && (() => {
        const texto = filtroHistorial.texto.trim().toLowerCase();
        const lista = historial.filter(item =>
          (filtroHistorial.estado === 'todos' ||
            (filtroHistorial.estado === 'pendientes'
              ? !['confirmado', 'precios_actualizados'].includes(item.estado)
              : ['confirmado', 'precios_actualizados'].includes(item.estado))) &&
          (!texto || String(item.numeroComprobante || '').toLowerCase().includes(texto) || String(item.id).includes(texto))
        );
        const fecha = valor => valor
          ? new Date(valor).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
          : '';
        return (
          <section className="panel remitos-ia-historial">
            <div className="ria-hist-cabecera">
              <h3>Remitos anteriores</h3>
              <label className="ria-hist-buscar">
                <Search size={15} />
                <input
                  aria-label="Buscar por número de comprobante"
                  placeholder="Buscar N° de remito o factura…"
                  value={filtroHistorial.texto}
                  onChange={e => setFiltroHistorial(f => ({ ...f, texto: e.target.value }))}
                />
              </label>
              <select
                aria-label="Filtrar remitos por estado"
                value={filtroHistorial.estado}
                onChange={e => setFiltroHistorial(f => ({ ...f, estado: e.target.value }))}
              >
                <option value="todos">Todos</option>
                <option value="pendientes">Sin confirmar</option>
                <option value="confirmados">Confirmados</option>
              </select>
            </div>

            {historial.length === 0 && <p className="muted">Todavía no cargaste remitos.</p>}
            {historial.length > 0 && lista.length === 0 && <p className="muted">No hay remitos con ese filtro.</p>}

            <div className="remitos-ia-historial-lista">
              {lista.map(item => {
                const confirmado = item.estado === 'confirmado' || item.estado === 'precios_actualizados';
                return (
                  <div className="remitos-ia-historial-item" key={item.id}>
                    <div className="ria-hist-datos">
                      <strong>{item.numeroComprobante ? `N° ${item.numeroComprobante}` : 'Sin número'}</strong>
                      <small>{fecha(item.createdAt)}{!item.numeroComprobante && ` · carga #${item.id}`}</small>
                    </div>
                    <span className={`ria-hist-estado${confirmado ? ' ok' : ''}`}>
                      {item.estado === 'precios_actualizados'
                        ? 'Precios actualizados'
                        : confirmado ? 'Confirmado' : item.estado === 'analizado' ? (item.modoCarga === 'precios' ? 'Lista sin aplicar' : 'Sin confirmar') : item.estado || 'Sin estado'}
                    </span>
                    <div className="ria-hist-acciones">
                      <button
                        type="button"
                        className={confirmado ? 'btn btn-secondary' : 'btn btn-primary'}
                        onClick={() => abrirAnterior(item.id)}
                        disabled={busy}
                      >
                        {confirmado ? 'Ver' : 'Continuar'}
                      </button>
                      {!confirmado && (
                        <button
                          type="button"
                          className="btn btn-secondary ria-hist-borrar"
                          aria-label={`Borrar remito ${item.numeroComprobante || item.id}`}
                          title="Borrar este remito sin confirmar"
                          onClick={() => borrarRemito(item)}
                          disabled={busy}
                        >
                          <Trash2 size={15} /> Borrar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {remito && remito.estado !== 'confirmado' && remito.posiblesDuplicados?.length > 0 && (() => {
        const dups = remito.posiblesDuplicados;
        const confirmados = dups.filter(d => d.estado === 'confirmado');
        const grave = confirmados.length > 0;
        const fechaCorta = v => (v ? new Date(v).toLocaleDateString('es-AR') : '');
        const describir = d =>
          `${d.numeroComprobante ? `comprobante ${d.numeroComprobante}` : `carga #${d.id}`}` +
          (d.estado === 'confirmado'
            ? `, confirmado${d.confirmadoEn ? ` el ${fechaCorta(d.confirmadoEn)}` : ''}`
            : `, borrador sin confirmar${d.cargadoEn ? ` del ${fechaCorta(d.cargadoEn)}` : ''}`) +
          ` (remito #${d.id}${d.motivo === 'mismo_archivo' ? ', mismo archivo' : ''})`;
        return (
          <div
            role="alert"
            style={{
              margin: '0 0 16px',
              padding: '14px 16px',
              borderRadius: 10,
              border: `2px solid ${grave ? '#dc2626' : '#d97706'}`,
              background: grave ? '#fef2f2' : '#fffbeb',
              color: grave ? '#7f1d1d' : '#78350f'
            }}
          >
            <strong style={{ display: 'block', fontSize: '1.05rem', marginBottom: 6 }}>
              {grave ? '⚠ Este remito ya fue cargado' : '⚠ Ya hay una carga sin confirmar de este remito'}
            </strong>
            <ul style={{ margin: '0 0 10px 18px', padding: 0 }}>
              {(grave ? confirmados : dups).map(d => (
                <li key={d.id}>{describir(d)}</li>
              ))}
            </ul>
            <div style={{ marginBottom: 10 }}>
              {grave
                ? 'Si lo confirmás de nuevo, la mercadería se sumaría dos veces al stock. Revisá antes de seguir.'
                : 'Podés seguir con esta carga y borrar la anterior desde "Remitos anteriores", o descartar esta.'}
            </div>
            <button
              type="button"
              className="btn-danger"
              disabled={busy}
              onClick={() => borrarRemito(remito)}
            >
              Descartar esta carga
            </button>
          </div>
        );
      })()}

      {remito && remito.modoCarga === 'precios' && renderRevisionPrecios()}

      {remito && remito.modoCarga !== 'precios' && (
        <>
          <section className="panel remitos-ia-datos">
            <div className="remitos-ia-seccion-titulo">
              <div>
                <h3>2. Datos del comprobante</h3>
                <p className="muted">
                  Revisá el proveedor y el número del remito.
                </p>
              </div>

              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => {
                  setRemito(null);
                  setNuevo(null);
                  setNuevoAvanzado(false);
                  setAvanzados({});
                }}
              >
                Volver
              </button>
              {remito.estado !== 'confirmado' && (
                <button
                  type="button"
                  className="btn btn-secondary ria-hist-borrar"
                  disabled={busy}
                  onClick={() => borrarRemito(remito)}
                >
                  <Trash2 size={15} /> Borrar remito
                </button>
              )}
            </div>

            <div className="remitos-ia-campos">
            
              <div className="remito-proveedor-contenedor">
                <label>
                  Proveedor
                  <select
                    value={remito.proveedorId ?? ''}
                    onChange={e =>
                      cambiarProveedor(e.target.value)
                    }
                    disabled={busy || guardandoProveedor}
                  >
                    <option value="">
                      Sin proveedor seleccionado
                    </option>

                    {listaProveedores.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </select>
                </label>

                {!mostrarNuevoProveedor && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      setMostrarNuevoProveedor(true)
                    }
                    disabled={busy}
                    style={{ marginTop: 10 }}
                  >
                    + Nuevo proveedor
                  </button>
                )}

                {mostrarNuevoProveedor && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 14,
                      border: '1px solid #cbd5e1',
                      borderRadius: 10,
                      background: '#f8fafc'
                    }}
                  >
                    <strong>Registrar proveedor</strong>

                    <label
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 7,
                        marginTop: 12
                      }}
                    >
                      Nombre del proveedor
                      <input
                        type="text"
                        maxLength={150}
                        value={nombreNuevoProveedor}
                        onChange={e =>
                          setNombreNuevoProveedor(e.target.value)
                        }
                        placeholder="Ej.: Distribuidora San Luis"
                        disabled={guardandoProveedor}
                      />
                    </label>

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 10,
                        marginTop: 12
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={crearProveedorDesdeRemito}
                        disabled={
                          guardandoProveedor ||
                          !nombreNuevoProveedor.trim()
                        }
                      >
                        {guardandoProveedor
                          ? 'Guardando...'
                          : 'Guardar proveedor'}
                      </button>

                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setMostrarNuevoProveedor(false);
                          setNombreNuevoProveedor('');
                        }}
                        disabled={guardandoProveedor}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>


              <label>
                Tipo de comprobante
                <select
                  value={remito.tipoComprobante ?? ''}
                  onChange={e =>
                    cambiarComprobante(
                      'tipoComprobante',
                      e.target.value
                    )
                  }
                  disabled={busy}
                >
                  <option value="">Seleccionar tipo</option>
                  <option value="Factura">Factura</option>
                  <option value="Factura A">Factura A</option>
                  <option value="Factura B">Factura B</option>
                  <option value="Factura C">Factura C</option>
                  <option value="Remito">Remito</option>
                  <option value="Otro">Otro</option>
                </select>
              </label>

              <label>
                Número de comprobante
                <input
                  type="text"
                  value={remito.numeroComprobante ?? ''}
                  onChange={e =>
                    cambiarComprobante(
                      'numeroComprobante',
                      e.target.value
                    )
                  }
                  disabled={busy}
                  placeholder="Ej.: 26-200-000133"
                />
              </label>

              <label>
                Fecha del comprobante
                <input
                  type="date"
                  value={remito.fechaComprobante ?? ''}
                  onChange={e =>
                    cambiarComprobante(
                      'fechaComprobante',
                      e.target.value
                    )
                  }
                  disabled={busy}
                />
              </label>
            </div>

            <div className="remitos-ia-acciones">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={guardarBorrador}
                disabled={busy}
              >
                Guardar borrador
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={recargarDatos}
                disabled={busy}
              >
                Actualizar productos del catálogo
              </button>
            </div>
          </section>

          <section className="remitos-ia-productos">
            <div className="remitos-ia-seccion-titulo">
              <div>
                <h3>3. Revisar mercadería</h3>

                <p className="muted">
                  Revisá cada producto, su costo y
                  sus precios de venta.
                </p>
              </div>

              <div className="remitos-ia-progreso">
                <strong>
                  {cantidadListos} de {incluidos.length}
                </strong>
                <span>productos revisados</span>
              </div>
            </div>

            {detalles.length === 0 && (
              <p className="muted">
                La IA no encontró productos en este remito.
              </p>
            )}


            {detalles.every(d => estaListo(d)) && (
              <p className="remito-producto-listo">
                ✓ Terminaste de revisar todos los productos.
              </p>
            )}

            <div className="remito-vista-selector">
              <button
                type="button"
                className={
                  vistaRevision === 'tabla'
                    ? 'btn btn-primary'
                    : 'btn btn-secondary'
                }
                onClick={() => setVistaRevision('tabla')}
              >
                Tabla rápida
              </button>

              <button
                type="button"
                className={
                  vistaRevision === 'tarjetas'
                    ? 'btn btn-primary'
                    : 'btn btn-secondary'
                }
                onClick={() => setVistaRevision('tarjetas')}
              >
                Revisión detallada
              </button>
            </div>

            {vistaRevision === 'tabla' ? (
              renderTablaRevision()
            ) : (
              <>
                {detalles.map((d, i) =>
                  !estaListo(d) && !d.excluido
                    ? renderDetalle(d, i)
                    : null
                )}
              </>
            )}

            {vistaRevision === 'tarjetas' &&
              detalles.some(d => estaListo(d) && !d.excluido) && (
              <details className="panel">
                <summary style={{
                  cursor: 'pointer',
                  fontWeight: 700,
                  padding: '8px 0'
                }}>
                  ✓ Ver productos aceptados (
                  {detalles.filter(d =>
                    estaListo(d) && !d.excluido
                  ).length})
                </summary>

                <div style={{ marginTop: 16 }}>
                  {detalles.map((d, i) =>
                    estaListo(d) && !d.excluido
                      ? renderDetalle(d, i)
                      : null
                  )}
                </div>
              </details>
            )}

            {vistaRevision === 'tarjetas' &&
              detalles.some(d => d.excluido) && (
              <details className="panel">
                <summary style={{
                  cursor: 'pointer',
                  fontWeight: 700,
                  padding: '8px 0'
                }}>
                  Ver productos excluidos (
                  {detalles.filter(d => d.excluido).length})
                </summary>

                <div style={{ marginTop: 16 }}>
                  {detalles.map((d, i) =>
                    d.excluido
                      ? renderDetalle(d, i)
                      : null
                  )}
                </div>
              </details>
            )}

          </section>

          {/* En la tabla, confirmar y guardar están en el pie fijo. */}
          {vistaRevision !== 'tabla' && (
          <section className="panel remitos-ia-confirmacion">
            <h3>4. Resumen del ingreso</h3>

            <div className="remitos-ia-resumen-grid">
              <div>
                <small>Productos incluidos</small>
                <strong>{incluidos.length}</strong>
              </div>

              <div>
                <small>Productos revisados</small>
                <strong>{cantidadListos}</strong>
              </div>

              <div>
                <small>Productos pendientes</small>
                <strong>{pendientes.length}</strong>
              </div>

              <div>
                <small>Productos excluidos</small>
                <strong>{excluidos.length}</strong>
              </div>
            </div>

            <div className="remitos-ia-total">
              <span>Costo total estimado</span>
              <strong>{money(totalEstimado)}</strong>
            </div>

            {pendientes.length > 0 && (
              <p className="muted">
                Tenés {pendientes.length}{' '}
                {pendientes.length === 1
                  ? 'producto pendiente'
                  : 'productos pendientes'}.
                Revisalos antes de confirmar.
              </p>
            )}

            <p className="muted">
              Al confirmar se actualizarán el stock
              y los costos de compra. Los precios de venta
              solamente cambiarán cuando los hayas
              aprobado expresamente.
            </p>

            {incluidos.some(d => d.revision?.productoId && d.revision?.actualizarNombre === true) && (
              <p className="muted">
                Se renombrarán{' '}
                {incluidos.filter(d => d.revision?.productoId && d.revision?.actualizarNombre === true).length}
                {' '}productos con el nombre del remito.
              </p>
            )}

            <div className="remitos-ia-acciones">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={guardarBorrador}
                disabled={busy}
              >
                Guardar y continuar después
              </button>

              <button
                type="button"
                className="btn btn-primary"
                disabled={!puedeConfirmar}
                onClick={confirmarIngreso}
              >
                {busy
                  ? 'Confirmando...'
                  : 'Confirmar ingreso de mercadería'}
              </button>
            </div>
          </section>
          )}
        </>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {mensaje && (
        <p className="success" role="status">
          {mensaje}
        </p>
      )}

      {ampliada && (
        <div
          className="remitos-ia-imagen-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Fotografía ampliada"
        >
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setAmpliada(null)}
          >
            Cerrar imagen
          </button>

          <img
            src={ampliada}
            alt="Remito ampliado"
          />
        </div>
      )}

      {escanerFila !== null && detalles[escanerFila] && (
        <div
          className="ria-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Escanear código de barras"
        >
          <div className="ria-modal-caja">
            <p>
              <strong>Fila {escanerFila + 1}:</strong>{' '}
              {detalles[escanerFila].descripcionOriginal}
            </p>

            <CamaraEscaner
              onCodigo={codigo => {
                actualizar(escanerFila, {
                  codigoBarras: String(codigo || '').trim(),
                  aprobarCodigoBarras: false,
                  confirmado: false
                });
                setEscanerFila(null);
              }}
              onCerrar={() => setEscanerFila(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
