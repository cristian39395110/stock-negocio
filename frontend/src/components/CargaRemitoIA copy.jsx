
import React, { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { money } from './ComercioUI';
import ProductoForm from './ProductoForm';
import RemitoNuevoRapido from './RemitoNuevoRapido';
import SelectorComprobanteIA from './SelectorComprobanteIA';
import { calcularPrecio } from '../services/precioPorcentaje';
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

function precioConRecargo(costo, recargo, redondeo) {
  if (
    costo === null ||
    recargo === null ||
    !Number.isFinite(costo) ||
    !Number.isFinite(recargo)
  ) return null;

  try {
    const resultado = Number(calcularPrecio({
      costo,
      porcentaje: recargo,
      redondeo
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
      fotos.forEach(f => form.append('imagenes', f.archivo));

      const r = await apiFetch('/remitos-ia/analizar', {
        method: 'POST',
        body: form
      });

      setRemito(r.remito);
      setAvanzados({});
      await cargarHistorial();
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

  function seleccionar(i, productoId, presentacionId) {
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
        ? /(\d+(?:[.,]\d+)?)\s*(?:kg|kilos?)\b/i
        : ['litro', 'l'].includes(unidad)
        ? /(\d+(?:[.,]\d+)?)\s*(?:l|lt|litros?)\b/i
        : null;

      const detectado = patron?.exec(texto);

      if (
        detectado &&
        Number(pr.factor) > 0 &&
        Math.abs(
          Number(detectado[1].replace(',', '.')) -
          Number(pr.factor)
        ) > 0.001
      ) {
        if (!window.confirm(
          `Atención: el remito indica ${detectado[1]} ${unidad}, pero elegiste ${pr.factor} ${unidad}. ¿Confirmás que es la presentación correcta?`
        )) return;
      }
    }

    actualizar(i, {
      productoId: p?.id || null,
      presentacionId: pr?.id || null,
      nuevo: null,
      confirmado: false,
      costoRevisado: false,
      snapshot: pr?.snapshot || null,
      precio: { modo: 'mantener' },
      preciosPresentaciones: [],
      aprobarCodigoBarras: false
    });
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

    seleccionar(i, producto.id, '');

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
          redondeo
        );
      }

      if (decision.modo === 'recargo') {
        precioFinal = precioConRecargo(
          item.costoNuevo,
          numero(decision.valor),
          redondeo
        );
      }
      if (decision.modo === 'recargo') {
        precioFinal = precioConRecargo(
          item.costoNuevo,
          numero(decision.valor),
          redondeo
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

  function estaListo(d) {
    if (d.excluido) return true;

    const v = d.revision || {};
    const a = datosFila(d);

    if (
      !v.confirmado ||
      !v.costoRevisado ||
      !(a.cantidad > 0) ||
      !(a.costoCompra > 0)
    ) return false;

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
      setRemito(r.remito);
      setNuevo(null);
      setNuevoAvanzado(false);
      setAvanzados({});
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

 
  async function confirmarIngreso() {
    if (!remito || busy || !puedeConfirmar) return;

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

      if (onIngresado) {
        await onIngresado(resultado.resultado);
      }

      await cargarHistorial();
    });
  }


  function prepararNuevo(i) {
    const d = detalles[i];
    if (!d) return;

    setNuevo(i);
    setNuevoAvanzado(false);
  }


  function guardarNuevoRapido(i, datos) {
    const presentaciones = Array.isArray(datos.presentaciones)
      ? datos.presentaciones
      : [];

    if (!presentaciones.length) {
      setError(
        'El producto nuevo necesita al menos una presentación activa.'
      );
      return;
    }

    const indiceSolicitado = Number(datos.presentacionCompraIndex);

    const indiceCompra = Number.isInteger(indiceSolicitado)
      && indiceSolicitado >= 0
      && indiceSolicitado < presentaciones.length
        ? indiceSolicitado
        : presentaciones.findIndex(p => p.requiereCerrado);

    if (indiceCompra < 0) {
      setError(
        'Seleccioná una presentación de compra válida. ' +
        'Revisá el contenido de la bolsa, bidón, caja o unidad.'
      );
      return;
    }

    const {
      presentacionCompraIndex,
      ...nuevoProducto
    } = datos;

    actualizar(i, {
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
      confirmado: false,
      costoRevisado: false
    });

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
          <strong>{dinero(item.precioFinal)}</strong>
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
                      {' '}{a.p.nombre} — {a.pr.nombre}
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
                      guardarNuevoRapido(i, datos)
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

  const cantidadListos = incluidos.filter(estaListo).length;

  return (
    <div className="remitos-ia-contenedor">
      <div className="remitos-ia-encabezado">
        <div>
          <h2>Carga de mercadería con IA</h2>
          <p>
            Subí las fotos del remito, revisá los productos
            y confirmá el ingreso al inventario.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cerrar
          </button>
        )}
      </div>

      {!remito && (
        <section className="panel remitos-ia-subida">
          <h3>1. Cargar comprobante</h3>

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
              {busy ? 'Procesando...' : 'Analizar remito con IA'}
            </button>
          </div>
        </section>
      )}

      {!remito && historial.length > 0 && (
        <section className="panel remitos-ia-historial">
          <h3>Remitos anteriores</h3>

          <p className="muted">
            Podés continuar un borrador pendiente.
          </p>

          <div className="remitos-ia-historial-lista">
            {historial.map(item => (
              <div
                className="remitos-ia-historial-item"
                key={item.id}
              >
                <div>
                  <strong>Remito #{item.id}</strong>
                  <small>
                    {' '}
                    {item.estado || 'Sin estado'}
                  </small>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => abrirAnterior(item.id)}
                  disabled={busy}
                >
                  Ver remito
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {remito && (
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

            {detalles.map((d, i) =>
              !estaListo(d) && !d.excluido
                ? renderDetalle(d, i)
                : null
            )}

            {detalles.some(d => estaListo(d) && !d.excluido) && (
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

            {detalles.some(d => d.excluido) && (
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
    </div>
  );
}
