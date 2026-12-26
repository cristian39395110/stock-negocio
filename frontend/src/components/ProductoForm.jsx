
import React, { useEffect, useRef, useState } from "react";
import { Campo, money } from "./ComercioUI";
import CamaraEscaner from "./CamaraEscaner";
import PrecioPorcentaje from "./PrecioPorcentaje";
import PrecioPresentacion from "./PrecioPresentacion";
import CompraFraccionada from './CompraFraccionada';
import { useAuth } from "../context/AuthContext";
import { cargaInicial, borradorCarga, esFraccionado } from '../services/cargaFraccionada';
import SelectorProveedor from './SelectorProveedor';
import FotoProducto from './FotoProducto';
import { useLectorCodigo } from '../services/lectorCodigo';
import { buscarDatosCodigo, codigoBuscable, productoConCodigo } from '../services/buscarCodigoBarras';
import SugerenciasCatalogo from './SugerenciasCatalogo';
import { nombreProducto } from '../services/productoDescripcion';
import { apiFetch } from '../services/api';

// Enter dentro de un campo de código no envía el formulario.
const sinEnviar = e => { if (e.key === 'Enter') e.preventDefault(); };

const TIPOS = [
  { id: "unidad", icono: "📦", titulo: "Por unidad", descripcion: "Escobas, galletitas, juguetes..." },
  { id: "pack", icono: "🗃️", titulo: "Caja o pack", descripcion: "Compro cajas y vendo unidades" },
  { id: "peso", icono: "🧀", titulo: "Por peso (suelto)", descripcion: "Fiambre, queso, verdura, carne" },
  { id: "bolsa", icono: "⚖️", titulo: "Bolsa y kilos", descripcion: "Alimento balanceado por bolsa o kilo" },
  { id: "liquido", icono: "🧴", titulo: "Bidón y litros", descripcion: "Productos de limpieza fraccionados" },
  { id: "otras", icono: "⚙️", titulo: "Otras formas", descripcion: "Presentaciones personalizadas" }
];

const numero = valor => Number(valor || 0);
const dec = valor => String(valor).replace(",", ".");
let secuenciaPrecio = 0;
const clavePrecioNueva = () => `precio-${++secuenciaPrecio}`;

function DatosFisicos({ f, set }) {
  return <>
    <Campo label="Cantidad o contenido físico (opcional)" type="number" min="0.001" step="0.001"
      required={!!f.unidadMedida} value={f.contenidoFisico}
      onChange={e => set('contenidoFisico', e.target.value)} />
    <Campo label="Unidad de medida (podés escribir otra)" list="producto-medidas" maxLength={60}
      required={f.contenidoFisico !== ''} value={f.unidadMedida}
      onChange={e => set('unidadMedida', e.target.value)} />
    <datalist id="producto-medidas">{['g', 'kg', 'ml', 'L', 'unidades', 'm', 'cm', 'mm', 'm²', 'm³'].map(v => <option key={v} value={v} />)}</datalist>
    <Campo label="Envase físico (podés escribir otro)" list="producto-envases" maxLength={60}
      value={f.tipoEnvase} onChange={e => set('tipoEnvase', e.target.value)} />
    <datalist id="producto-envases">{['Botella', 'Paquete', 'Bolsa', 'Caja', 'Bidón', 'Lata', 'Rollo', 'Unidad'].map(v => <option key={v} value={v} />)}</datalist>
    <small>Estos datos describen el producto. El stock se calcula con las unidades y presentaciones de inventario.</small>
  </>;
}

export default function ProductoForm({
  producto,
  onSave,
  onCancel,
  busy,
  proveedores = [],
  onProveedorCreado,
  errorProveedores,
  onRecargarProveedores,
  onAbrirExistente,
  errorGuardar = ''
}) {
  const edit = !!producto.id;
  const { esDueno, esSuperadmin, usuario } = useAuth();
  const autorizado = esDueno || esSuperadmin;
  const borradores = useRef({});
  const [errorCarga, setErrorCarga] = useState('');
  const [creandoProveedor, setCreandoProveedor] = useState(false);

  const [f, setF] = useState(() => ({
    ...producto,
    proveedorId: producto.proveedorId ?? '',
    modoCarga: edit ? (producto.controlEnvases ? 'envases' : 'directo') : 'envases',
    cantidadDisponible: '',
    tipoComercial: producto.tipoComercial || "unidad",
    unidadBase: producto.unidadBase || producto.unidadVenta || "unidad",
    contenidoEnvase: producto.contenidoEnvase || producto.presentaciones?.find(p => p.requiereCerrado)?.factor || 1,
    contenidoFisico: producto.contenidoFisico ?? '',
    unidadMedida: producto.unidadMedida || '',
    tipoEnvase: producto.tipoEnvase || '',
    cantidadComprada: 0,
    costoCompra: 0,
    precioVenta: producto.precioVenta || 0,
    precioEnvase: 0,
    stockMinimo: producto.stockMinimo || 0,
    controlEnvases: !!producto.controlEnvases,
    permiteDecimal: !!producto.permiteDecimal,
    presentaciones: [...(producto.presentaciones || []), ...(producto.presentacionesInactivas || [])].map(p => ({
      ...p,
      clavePrecio: clavePrecioNueva(),
      codigo: p.codigos?.[0]?.codigo || ""
    })),
    ...(!edit && esFraccionado(producto.tipoComercial) ? cargaInicial(producto.tipoComercial) : {})
  }));
  // Cómo estaba el producto al abrir el formulario. Sirve para cambiar cuánto trae una presentación
  // (la bolsa dice 20 kg pero trae 22) sin tocar su nombre, y para corregir los cerrados que ya hay en stock.
  const original = useRef({
    costo: producto.costo,
    stock: producto.stock,
    costoAuto: false,
    capacidades: producto.inventario?.capacidades || [],
    factores: Object.fromEntries([...(producto.presentaciones || []), ...(producto.presentacionesInactivas || [])]
      .filter(p => p.id).map(p => [p.id, Number(p.factor)]))
  });
const [mostrarAvanzado, setMostrarAvanzado] = useState(false);
const [campoEscaneo, setCampoEscaneo] = useState(null);

const abrirEscaner = (campo, indice = null) => {
  setCampoEscaneo({ campo, indice });
};

const recibirCodigo = codigo => {
  if (!campoEscaneo || !codigo) return;

  const codigoLimpio = String(codigo).trim();

  if (!codigoLimpio) return;

  if (campoEscaneo.indice !== null) {
    actualizarPresentacion(
      campoEscaneo.indice,
      campoEscaneo.campo,
      codigoLimpio
    );
  } else {
    set(campoEscaneo.campo, codigoLimpio);
    if (campoEscaneo.campo === 'codigo') buscarDatos(codigoLimpio);
  }

  setCampoEscaneo(null);
};

  // Aviso del código principal: buscando / ya existe / datos sugeridos / sin datos.
  const [avisoCodigo, setAvisoCodigo] = useState(null);
  // Foto: elección pendiente (se sube al guardar) y foto sugerida por el código.
  const [foto, setFoto] = useState(null);
  const [fotoSugerida, setFotoSugerida] = useState(null);
  const ultimaBusqueda = useRef('');
  const fActual = useRef(f);
  fActual.current = f;
  // Catálogo completo (la lista de la pantalla es paginada): se pide una sola vez.
  const catalogo = useRef(null);
  const catalogoCompleto = () => {
    if (!catalogo.current) {
      catalogo.current = apiFetch('/productos')
        .then(r => r.productos || [])
        .catch(() => { catalogo.current = null; return []; });
    }
    return catalogo.current;
  };

  async function buscarDatos(codigo) {
    const c = String(codigo || '').trim();
    if (c === ultimaBusqueda.current) return;
    ultimaBusqueda.current = c;
    if (!c) { setAvisoCodigo(null); return; }

    setAvisoCodigo({ estado: 'buscando' });
    const existente = productoConCodigo(await catalogoCompleto(), c, producto.id);
    if (ultimaBusqueda.current !== c) return;
    if (existente) { setAvisoCodigo({ estado: 'existe', producto: existente }); return; }
    if (edit || !codigoBuscable(c) || !navigator.onLine) { setAvisoCodigo(null); return; }

    const datos = await buscarDatosCodigo(c, usuario?.forrajeria?.rubro);
    if (ultimaBusqueda.current !== c) return; // cambiaron el código mientras se buscaba
    if (!datos) { setAvisoCodigo({ estado: 'sin-datos' }); return; }
    aplicarDatos(datos);
  }

  // Solo se completan los campos vacíos; nunca precios, costos ni stock. "General" cuenta como categoría vacía.
  // conNombre: al elegir del catálogo lo escrito era solo para buscar ("pure"), así que el nombre se reemplaza.
  function aplicarDatos(datos, conNombre = false) {
    const vacio = campo => !String(fActual.current[campo] || '').trim() || (campo === 'categoria' && fActual.current.categoria === 'General');
    const completados = ['nombre', 'marca', 'categoria'].filter(campo => datos[campo] && (vacio(campo) || (conNombre && campo === 'nombre')));
    if (completados.length) {
      setF(actual => {
        const nuevo = { ...actual };
        for (const campo of completados) if ((conNombre && campo === 'nombre') || !String(actual[campo] || '').trim() || (campo === 'categoria' && actual.categoria === 'General')) nuevo[campo] = datos[campo];
        return nuevo;
      });
    }
    if (datos.imagen) setFotoSugerida({ url: datos.imagen, fuente: datos.fuente });
    setAvisoCodigo({ estado: 'sugerido', datos, completados });
  }

  // Código escrito a mano: se busca solo cuando deja de escribir y tiene un largo comercial
  // (EAN-13, UPC, ITF-14). El EAN-8 espera más, porque puede ser el comienzo de uno más largo.
  const temporizador = useRef(null);
  useEffect(() => () => clearTimeout(temporizador.current), []);
  function programarBusqueda(valor) {
    clearTimeout(temporizador.current);
    const c = String(valor || '').trim();
    const espera = /^\d{12,14}$/.test(c) ? 700 : /^\d{8}$/.test(c) ? 1500 : null;
    if (espera) temporizador.current = setTimeout(() => buscarDatos(c), espera);
  }
  function buscarAhora(valor) {
    clearTimeout(temporizador.current);
    buscarDatos(valor);
  }

  // Lector USB: funciona sin hacer clic. Si el cursor está en un campo de código
  // de envase o de presentación, el código va ahí; si no, al código del producto.
  useLectorCodigo((codigo, destino) => {
    clearTimeout(temporizador.current);
    if (campoEscaneo) { recibirCodigo(codigo); return; }
    const campo = destino?.dataset?.campoCodigo || '';
    if (campo === 'codigoEnvase') { set('codigoEnvase', codigo); return; }
    if (campo.startsWith('presentacion:')) {
      const i = Number(campo.split(':')[1]);
      actualizarPresentacion(i, 'codigo', codigo);
      if (fActual.current.presentaciones[i]?.esBase) buscarDatos(codigo);
      return;
    }
    set('codigo', codigo);
    buscarDatos(codigo);
  }, autorizado);

  const set = (campo, valor) => {
    setF(actual => ({
      ...actual,
      [campo]: valor,
      ...(campo === 'contenidoEnvase' && !edit ? {
        presentaciones: actual.presentaciones.map(p => p.esEnvaseCarga ? { ...p, factor: valor } : p)
      } : {}),
      ...(campo === 'codigo' ? {
        presentaciones:actual.presentaciones.map(p=>p.esBase ? {...p,codigo:valor} : p)
      } : {}),
      ...(campo === "precioVenta"
        ? {
            presentaciones: actual.presentaciones.map(p =>
              p.esBase ? { ...p, precioVenta: valor } : p
            )
          }
        : {})
    }));
  };

  // "Por peso (suelto)": es un producto en kilos con stock directo (sin bolsas ni envases).
  const cambiarTipo = tipo => {
    if (tipo === 'peso') {
      cambiarCarga('bolsa', 'directo');
      setF(actual => ({ ...actual, porPeso: true }));
      return;
    }
    cambiarCarga(tipo, 'envases');
    setF(actual => ({ ...actual, porPeso: false }));
  };

  const cambiarCarga = (tipo, modo) => {
    borradores.current[`${f.tipoComercial}:${f.modoCarga}`] = borradorCarga(f);
    const guardado = borradores.current[`${tipo}:${modo}`];
    const carga = guardado || cargaInicial(tipo, modo);
    if(!guardado) {
      carga.codigo = f.codigo || f.presentaciones.find(p => p.esBase)?.codigo || '';
      carga.presentaciones = carga.presentaciones.map(p => p.esBase ? { ...p, codigo: carga.codigo } : p);
    }
    setF(actual => ({ ...actual, ...carga, tipoComercial: tipo }));
    setCampoEscaneo(null);
    setErrorCarga('');
  };

  const actualizarPresentacion = (index, campo, valor) => {
    setF(actual => ({
      ...actual,
      ...(campo === "precioVenta" &&
      actual.presentaciones[index].esBase
        ? { precioVenta: valor }
        : {}),
      ...(campo === 'codigo' && actual.presentaciones[index].esBase ? {codigo:valor} : {}),
      presentaciones: actual.presentaciones.map((p, i) =>
        i === index ? { ...p, [campo]: valor } : p
      )
    }));
  };

  const agregarPresentacion = () => {
    const iniciales = !edit && !f.presentaciones.length && f.tipoComercial !== "otras"
      ? [{ clavePrecio: clavePrecioNueva(), nombre: unidad, factor: 1, precioVenta: f.precioVenta, codigo: f.codigo || "", esBase: true, permiteDecimal: f.permiteDecimal },
        ...(tieneEnvase ? [{ clavePrecio: clavePrecioNueva(), esEnvaseCarga: true, nombre: f.nombreEnvase || "Envase completo", factor: f.contenidoEnvase, precioVenta: f.precioEnvase, codigo: f.codigoEnvase || "", requiereCerrado: f.controlEnvases }] : [])]
      : f.presentaciones;
    set("presentaciones", [
      ...iniciales,
      {
        clavePrecio: clavePrecioNueva(),
        esBase: !iniciales.length,
        nombre: iniciales.length ? "Presentación" : "Unidad base",
        factor: iniciales.length ? 2 : 1,
        precioVenta: 0,
        codigo: "",
        permiteDecimal: false,
        requiereCerrado: false
      }
    ]);
  };

  const quitarPresentacion = index => {
    set(
      "presentaciones",
      f.presentaciones.filter((_, i) => i !== index)
    );
  };

  const esUnidad = f.tipoComercial === "unidad";
  const esBolsa = f.tipoComercial === "bolsa";
  const esLiquido = f.tipoComercial === "liquido";
  const esPack = f.tipoComercial === "pack";
  const fraccionado = esFraccionado(f.tipoComercial);
  const directo = fraccionado && f.modoCarga === 'directo';
  const tieneEnvase = !esUnidad && !directo;

  const nombreEnvase = esBolsa
    ? "bolsas"
    : esLiquido
    ? "bidones"
    : esPack
    ? "cajas o packs"
    : "envases";

  const unidad = f.unidadBase || "unidad";

  // ---- Cambiar cuánto trae una presentación que ya existe ----
  const envaseSingular = esBolsa ? 'bolsa' : esLiquido ? 'bidón' : 'envase';
  const envasesCerrados = esBolsa ? 'bolsas cerradas' : esLiquido ? 'bidones cerrados' : 'envases cerrados';
  const mismoValor = (a, b) => Math.abs(a - b) < 0.0005;
  const factorAntes = p => (p.id ? original.current.factores[p.id] : undefined);
  // Cerrados en stock que tienen el contenido anterior de esta presentación (solo si se lo cambió).
  const cerradosDe = (p, controla = f.controlEnvases) => {
    const antes = factorAntes(p);
    if (!edit || !controla || !p.requiereCerrado || !(antes > 0) || mismoValor(numero(dec(p.factor)), antes)) return 0;
    return Number(original.current.capacidades.find(c => mismoValor(Number(c.capacidad), antes))?.cerrados || 0);
  };
  const enteroValido = v => /^\d+$/.test(String(v ?? '').trim());
  // Cuántos cerrados salen si los kilos estaban bien (75 de 20 = 1.500 kg → 68 de 22).
  const cerradosPorKilos = p => Math.floor(cerradosDe(p) * factorAntes(p) / numero(dec(p.factor)) + 1e-9);
  // Respuestas sobre los cerrados que ya hay (corregirEnvases):
  //  'kilos' → los kilos estaban bien: quedan cerradosReales del contenido nuevo; el costo por kilo no cambia.
  //  true    → las bolsas estaban bien: las mismas pasan al contenido nuevo y el mismo valor se reparte en los kilos nuevos.
  //  false   → quedan como estaban; el contenido nuevo es para las compras nuevas.
  const correccion = (presentaciones, controla = f.controlEnvases) => {
    const stock = numero(original.current.stock);
    let porBolsas = 0, porKilos = 0;
    for (const p of presentaciones) {
      const n = cerradosDe(p, controla), antes = factorAntes(p), nuevo = numero(dec(p.factor));
      if (!n) continue;
      if (p.corregirEnvases === true) porBolsas += n * (nuevo - antes);
      if (p.corregirEnvases === 'kilos' && enteroValido(p.cerradosReales)) porKilos += Number(p.cerradosReales) * nuevo - n * antes;
    }
    const redondear = v => Math.round(v * 1000) / 1000;
    const base = stock + porKilos;
    const stockNuevo = redondear(base + porBolsas);
    const costo = porBolsas && stockNuevo > 0
      ? (Math.round(numero(original.current.costo) * base / stockNuevo * 10000) / 10000).toFixed(4)
      : null;
    return { stock, stockNuevo, costo };
  };
  const conCostoCorregido = actual => {
    const { costo } = correccion(actual.presentaciones, actual.controlEnvases);
    if (costo !== null) { original.current.costoAuto = true; return { ...actual, costo }; }
    if (original.current.costoAuto) { original.current.costoAuto = false; return { ...actual, costo: original.current.costo }; }
    return actual;
  };
  const cambiarContenido = (index, valor) => setF(actual => conCostoCorregido({
    ...actual,
    ...(actual.presentaciones[index].requiereCerrado ? { contenidoEnvase: valor } : {}),
    // Si cambia el número, hay que volver a contestar la pregunta de los cerrados.
    presentaciones: actual.presentaciones.map((p, i) => {
      if (i !== index) return p;
      const { corregirEnvases, cerradosReales, ...resto } = p;
      return { ...resto, factor: valor };
    })
  }));
  const responderCerrados = (index, corregir) => setF(actual => conCostoCorregido({
    ...actual,
    presentaciones: actual.presentaciones.map((p, i) => i !== index ? p : {
      ...p,
      corregirEnvases: corregir,
      cerradosReales: corregir === 'kilos' ? (enteroValido(p.cerradosReales) ? p.cerradosReales : String(cerradosPorKilos(p))) : undefined
    })
  }));
  const cambiarCerradosReales = (index, valor) => setF(actual => conCostoCorregido({
    ...actual,
    presentaciones: actual.presentaciones.map((p, i) => i === index ? { ...p, cerradosReales: valor } : p)
  }));
  const etiquetaContenido = p => {
    if (p.requiereCerrado && unidad !== 'unidad') return `${unidad === 'kg' ? 'Kilos' : unidad === 'litro' ? 'Litros' : `Cantidad de ${unidad}`} que trae cada ${envaseSingular}`;
    if (edit && p.id && !p.esBase && unidad === 'unidad') return 'Unidades que trae';
    return `Cantidad de ${unidad} que descuenta`;
  };

  const abiertos = (f.envasesAbiertos || []).reduce(
    (s, v) => s + numero(dec(v)),
    0
  );

  const stockTotal = edit ? correccion(f.presentaciones).stockNuevo : directo ? numero(f.cantidadDisponible) :
    numero(f.cantidadComprada) *
    numero(f.contenidoEnvase || 1) +
    abiertos;

  const costoUnitario = edit ? numero(f.costo) : tieneEnvase
    ? numero(f.costoCompra) / (numero(f.contenidoEnvase) || 1)
    : numero(f.costoCompra);

  const guardar = e => {
    e.preventDefault();
    if (creandoProveedor || busy) return;

    setErrorCarga('');
    if(f.presentaciones.length && !f.presentaciones.some(p => p.activo !== false)) {
      setErrorCarga('Activá al menos una presentación de venta.'); return;
    }
    const sinContestar = f.presentaciones.find(p => cerradosDe(p) > 0 && ![true, false, 'kilos'].includes(p.corregirEnvases));
    if (sinContestar) {
      setErrorCarga(`Contestá qué pasa con las ${cerradosDe(sinContestar)} ${envasesCerrados} que ya tenés ahora que traen ${numero(dec(sinContestar.factor))} ${unidad}.`);
      return;
    }
    if (f.presentaciones.some(p => cerradosDe(p) > 0 && p.corregirEnvases === 'kilos' && !enteroValido(p.cerradosReales))) {
      setErrorCarga(`Escribí cuántas ${envasesCerrados} tenés (número entero).`);
      return;
    }
    const body = { ...f };
    delete body.porPeso; // solo de pantalla: se guarda como producto en kilos con stock directo
    delete body.presentacionesInactivas;
    delete body.imagen; // la foto va por su propio endpoint (aplicarFoto)
    body.presentaciones = f.presentaciones.map(({ clavePrecio, sugerida, esEnvaseCarga, corregirEnvases, cerradosReales, ...p }) => ({
      ...p,
      ...(cerradosDe({ ...p, corregirEnvases }) > 0
        ? { corregirEnvases, ...(corregirEnvases === 'kilos' ? { cerradosReales: Number(cerradosReales) } : {}) }
        : {}),
      precioVenta: p.precioVenta === '' && p.activo === false ? 0 : p.precioVenta
    }));
    if (!edit && directo) {
      body.contenidoEnvase = 1;
      body.cantidadComprada = f.cantidadDisponible;
      body.envasesAbiertos = [];
      body.controlEnvases = false;
      delete body.codigoEnvase;
      delete body.precioEnvase;
    }
    if(edit || !fraccionado) delete body.modoCarga;
    if(!directo || edit) delete body.cantidadDisponible;

    // Las presentaciones explícitas también se admiten en líquidos y fraccionados.
    if (!edit && !f.presentaciones.length && f.tipoComercial !== "otras") {
      delete body.presentaciones;
    }
    // El producto usa el importe confirmado; cada presentación conserva su propia configuración.
    body.modoCalculoPrecio = "manual";

    if (edit) {
      delete body.costoCompra;
      delete body.cantidadComprada;
    }

    if (autorizado) onSave(body, { foto });
  };

  if (!autorizado) return null;

  return (
    <form className="panel producto-form-nuevo" onSubmit={guardar}>
      <div className="producto-form-header">
        <div>
          <h2>{edit ? "Editar producto" : "Cargar nuevo producto"}</h2>
          <p>Completá los datos de tu mercadería.</p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
        >
          Cerrar
        </button>
      </div>

      <section className="producto-seccion">
        <h3>1. ¿Qué producto vas a cargar?</h3>

        <div className="producto-campos">
          <Campo
            label="Nombre del producto"
            required
            value={f.nombre || ""}
            onChange={e => set("nombre", e.target.value)}
            autoComplete="off"
          />
          {!edit && <SugerenciasCatalogo texto={f.nombre} activo={!String(f.codigo || '').trim()} onElegir={p => {
            clearTimeout(temporizador.current);
            if (p.codigo) { set("codigo", p.codigo); ultimaBusqueda.current = p.codigo; }
            aplicarDatos({ ...p, fuente: 'Catálogo de productos' }, true);
            // Si el negocio ya tiene un producto con ese código, se avisa (como al escanearlo).
            catalogoCompleto().then(lista => { const existente = p.codigo && productoConCodigo(lista, p.codigo, producto.id); if (existente && ultimaBusqueda.current === p.codigo) setAvisoCodigo({ estado: 'existe', producto: existente }); });
          }} />}

       {/* Los datos físicos se definen en la carga de inventario,
    según el tipo comercial seleccionado. */}

          {(!f.presentaciones.length || fraccionado) && (
            <div className="producto-codigo">
              <Campo
                label="Código de barras (opcional) · escaneá con el lector o escribilo"
                value={f.codigo || ""}
                data-campo-codigo="codigo"
                onChange={e => {
                  set("codigo", e.target.value);
                  ultimaBusqueda.current = '';
                  setAvisoCodigo(null);
                  programarBusqueda(e.target.value);
                }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); buscarAhora(e.currentTarget.value); } }}
                onBlur={e => buscarAhora(e.target.value)}
              />

              <button
                type="button"
                className="btn btn-secondary"
               onClick={() => abrirEscaner("codigo")}
              >
                📷 Escanear
              </button>
            </div>
          )}
        </div>

        {avisoCodigo && (
          <div className={`aviso-codigo aviso-codigo-${avisoCodigo.estado}`} role="status" aria-live="polite">
            {avisoCodigo.estado === 'buscando' && <span>Buscando datos del código…</span>}
            {avisoCodigo.estado === 'existe' && <>
              <span>Este código ya está cargado en <b>{nombreProducto(avisoCodigo.producto)}</b>. No hace falta cargarlo de nuevo.</span>
              {onAbrirExistente && (
                <button type="button" className="btn btn-secondary" onClick={() => onAbrirExistente(avisoCodigo.producto)}>
                  Abrir ese producto
                </button>
              )}
            </>}
            {avisoCodigo.estado === 'sugerido' && <>
              <span>
                {avisoCodigo.completados.length
                  ? <>Completamos {avisoCodigo.completados.map(c => c === 'categoria' ? 'categoría' : c).join(', ').replace(/, ([^,]*)$/, ' y $1')} con datos de {avisoCodigo.datos.fuente}. Revisalos antes de guardar.</>
                  : <>{avisoCodigo.datos.fuente} sugiere <b>{avisoCodigo.datos.nombre}</b>. No cambiamos lo que ya escribiste.</>}
              </span>
              {!avisoCodigo.completados.includes('nombre') && f.nombre !== avisoCodigo.datos.nombre && (
                <button type="button" className="btn btn-secondary" onClick={() => set('nombre', avisoCodigo.datos.nombre)}>
                  Usar nombre sugerido
                </button>
              )}
            </>}
            {avisoCodigo.estado === 'sin-datos' && <span>No encontramos este código en el catálogo ni en internet. Completá el nombre a mano.</span>}
          </div>
        )}

        <FotoProducto
          actual={producto.imagen || null}
          sugerida={fotoSugerida}
          valor={foto}
          onCambiar={setFoto}
          codigo={f.codigo || f.presentaciones.find(p => p.esBase)?.codigo || ''}
          rubro={usuario?.forrajeria?.rubro}
        />

        <Campo label="Descripción (opcional)" value={f.descripcion || ''} onChange={e=>set('descripcion',e.target.value)}/>
      <SelectorProveedor value={f.proveedorId} onChange={valor => set('proveedorId', valor)}
        proveedores={proveedores} onCreado={onProveedorCreado} onBusyChange={setCreandoProveedor}
        busy={busy} errorCarga={errorProveedores} onRecargar={onRecargarProveedores} />

      <details className="producto-seccion">
        <summary>Marca y categoría (opcionales)</summary>

        <div className="producto-campos">
          <Campo
            label="Marca"
            value={f.marca || ""}
            onChange={e => set("marca", e.target.value)}
          />

          <Campo
            label="Categoría"
            value={f.categoria || ""}
            onChange={e => set("categoria", e.target.value)}
          />
        </div>
      </details>

      {campoEscaneo && (
  <div className="producto-camara">
    <CamaraEscaner
      onCodigo={recibirCodigo}
      onCerrar={() => setCampoEscaneo(null)}
    />
  </div>
)}
      </section>

      {fraccionado && <CompraFraccionada f={f} edit={edit} set={set} cambiarCarga={cambiarCarga} cambiarTipo={cambiarTipo} tipos={TIPOS} tipoActual={f.porPeso ? 'peso' : f.tipoComercial}/>}
      {!fraccionado && <>
      {!edit && (
        <section className="producto-seccion">
          <h3>2. ¿Cómo comprás y vendés este producto?</h3>

          <div className="producto-tipos">
            {TIPOS.map(tipo => (
              <label
                key={tipo.id}
                className={
                  "producto-tipo " +
                  ((f.porPeso ? 'peso' : f.tipoComercial) === tipo.id ? "seleccionado" : "")
                }
              >
                <input
                  type="radio"
                  name="tipoComercial"
                  checked={(f.porPeso ? 'peso' : f.tipoComercial) === tipo.id}
                  onChange={() => cambiarTipo(tipo.id)}
                />
                <span className="producto-tipo-icono">{tipo.icono}</span>
                <strong>{tipo.titulo}</strong>
                <small>{tipo.descripcion}</small>
              </label>
            ))}
          </div>
        </section>
      )}

      {fraccionado && !edit && <section className="producto-seccion">
        <h3>¿Cómo querés cargar el inventario?</h3>
        <div className="producto-campos">
          <label className="check-field"><input type="radio" name="modoCarga" checked={directo}
            onChange={() => cambiarCarga(f.tipoComercial, 'directo')} />
            {esLiquido ? 'Cargar litros disponibles' : 'Cargar kilos disponibles'}
          </label>
          <label className="check-field"><input type="radio" name="modoCarga" checked={!directo}
            onChange={() => cambiarCarga(f.tipoComercial, 'envases')} />
            {esLiquido ? 'Controlar bidones cerrados y abiertos' : 'Controlar bolsas cerradas y abiertas'}
          </label>
        </div>
      </section>}
      {fraccionado && edit && <p className="muted">Inventario {directo ? `directo en ${unidad}` : 'con control de envases'}. Las existencias se modifican desde Inventario.</p>}

      <section className="producto-seccion">
        <h3>{fraccionado ? "Costo de compra" : "3. Precios de compra y venta"}</h3>
        {!fraccionado && <PrecioPorcentaje key={`${f.tipoComercial}:${f.modoCarga}`} f={f} setF={setF} edit={edit} />}

        <div className="producto-campos">
          <Campo
            label={
              tieneEnvase && !edit
                ? `¿Cuánto te cuesta cada ${esBolsa ? "bolsa" : esLiquido ? "bidón" : "caja o pack"}?`
                : `Costo por ${unidad}`
            }
            type="number"
            min="0"
            step="0.0001"
            required
            value={edit ? f.costo : f.costoCompra}
            onChange={e =>
              set(edit ? "costo" : "costoCompra", e.target.value)
            }
          />

          {(!fraccionado || !f.presentaciones.length) && <Campo
            label={
              esBolsa
                ? "¿A cuánto vendés el kilo?"
                : esLiquido
                ? "¿A cuánto vendés el litro?"
                : "¿A cuánto vendés cada unidad?"
            }
            type="number"
            min="0"
            step="0.01"
            required
            value={f.precioVenta}
            onChange={e => set("precioVenta", e.target.value)}
          />}

          {!edit && tieneEnvase && !f.presentaciones.length && (
            <Campo
              label="Precio de venta del envase completo"
              type="number"
              min="0"
              step="0.01"
              required={f.tipoComercial !== "otras"}
              value={f.precioEnvase}
              onChange={e => set("precioEnvase", e.target.value)}
            />
          )}
        </div>
      </section>

      <section className="producto-seccion">
        <h3>{fraccionado ? 'Cantidad comprada e inventario' : '4. ¿Cuánta mercadería tenés?'}</h3>

        <div className="producto-campos">
          {!edit && directo && <Campo
            label={esLiquido ? '¿Cuántos litros tenés disponibles?' : '¿Cuántos kilos tenés disponibles?'}
            type="number" min="0" step="0.001" required value={f.cantidadDisponible}
            onChange={e => set('cantidadDisponible', e.target.value)} />}
          {!edit && tieneEnvase && (
            <>
              <Campo
             label={`Cantidad de ${nombreEnvase} cerrados`}
                type="number"
                min="0"
                step="1"
                required
                value={f.cantidadComprada}
                onChange={e => set("cantidadComprada", e.target.value)}
              />

              <Campo
                label={
                  esBolsa
                    ? "¿Cuántos kilos trae cada bolsa?"
                    : esLiquido
                    ? "¿Cuántos litros trae cada bidón?"
                    : "¿Cuántas unidades trae cada caja?"
                }
                type="number"
                min="0.001"
                step={f.permiteDecimal ? "0.001" : "1"}
                required
                value={f.contenidoEnvase}
                onChange={e => set("contenidoEnvase", e.target.value)}
              />

              {!fraccionado && <Campo
                label="Nombre del envase"
                value={f.nombreEnvase || ""}
                onChange={e => set("nombreEnvase", e.target.value)}
              />}

       {f.tipoComercial !== "otras" && !f.presentaciones.length && (
  <div className="producto-codigo">
    <Campo
      label="Código de barras de la caja, bolsa o bidón (opcional)"
      value={f.codigoEnvase || ""}
      data-campo-codigo="codigoEnvase"
      onKeyDown={sinEnviar}
      onChange={e => set("codigoEnvase", e.target.value)}
    />

    <button
      type="button"
      className="btn btn-secondary"
      onClick={() => abrirEscaner("codigoEnvase")}
    >
      📷 Escanear código del envase
    </button>
  </div>
)}
            </>
          )}

          {!edit && esUnidad && (
            <Campo
              label="¿Cuántas unidades tenés?"
              type="number"
              min="0"
              step="1"
              required
              value={f.cantidadComprada}
              onChange={e => set("cantidadComprada", e.target.value)}
            />
          )}

          <Campo
            label="Avisar cuando quede menos de"
            type="number"
            min="0"
            step="0.001"
            value={f.stockMinimo}
            onChange={e => set("stockMinimo", e.target.value)}
          />
        </div>

        {!edit && tieneEnvase && (
          <div className="producto-resumen">
            <strong>Resumen de tu mercadería</strong>
            <p>
              Stock disponible: <b>{stockTotal} {unidad}</b>
            </p>
            <p>
              Costo por {unidad}: <b>{money(costoUnitario)}</b>
            </p>
            <p>Costo total: <b>{money(stockTotal * costoUnitario)}</b></p>
          </div>
        )}
        {!edit && directo && <div className="producto-resumen">
          <strong>Resumen de tu mercadería</strong>
          <p>Stock disponible: <b>{stockTotal} {unidad}</b></p>
          <p>Costo total: <b>{money(stockTotal * costoUnitario)}</b></p>
        </div>}
      </section>

      {!edit && tieneEnvase && (
        <section className="producto-seccion">
          <button
            type="button"
            className="producto-desplegable"
            onClick={() => setMostrarAvanzado(!mostrarAvanzado)}
          >
            {mostrarAvanzado ? "−" : "+"} Opciones de fraccionamiento
          </button>

          {mostrarAvanzado && (
            <div className="producto-opciones">
              {!fraccionado && <label className="check-field">
                <input
                  type="checkbox"
                  checked={f.controlEnvases}
                  onChange={e =>
                    set("controlEnvases", e.target.checked)
                  }
                />
                Controlar envases cerrados y abiertos
              </label>}

              {f.controlEnvases && (
                <label>
                  Contenido de cada envase abierto (uno por línea)
                  <textarea
                    rows="3"
                    placeholder="19"
                    value={f.abiertosTexto || ""}
                    onChange={e => {
                      const texto = e.target.value;
                      setF(actual => ({
                        ...actual,
                        abiertosTexto: texto,
                        envasesAbiertos: texto
                          .split("\n")
                          .map(v => v.trim())
                          .filter(Boolean)
                      }));
                    }}
                  />
                </label>
              )}

              {!fraccionado && <label className="check-field">
                <input
                  type="checkbox"
                  checked={f.permiteDecimal}
                  onChange={e =>
                    set("permiteDecimal", e.target.checked)
                  }
                />
                Permitir cantidades decimales
              </label>}
            </div>
          )}
        </section>
      )}

      {!edit && esUnidad && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={f.permiteDecimal}
            onChange={e => set("permiteDecimal", e.target.checked)}
          />
          Permitir cantidades decimales
        </label>
      )}

      </>}
      {(
        <section className="producto-seccion">
          <h3>{fraccionado ? "3. Cómo vendo y cuánto quiero ganar" : "Presentaciones de venta"}</h3>
          {fraccionado && <p className="muted">Cada presentación descuenta del mismo stock en {unidad}. Los precios son independientes.</p>}

          {f.presentaciones.map((p, i) => (
            <div className="producto-presentacion" key={p.id || p.clavePrecio}>
              {fraccionado && <label className="check-field"><input type="checkbox"
                checked={p.activo !== false} onChange={e => actualizarPresentacion(i, 'activo', e.target.checked)} />
                Vender {p.nombre || 'esta presentación'}
              </label>}
              <fieldset disabled={p.activo === false} style={{border: 0, padding: 0, margin: 0, minWidth: 0, display: 'contents'}}>
              <Campo
                label="Nombre de la presentación"
                value={p.nombre || ""}
                required
                onChange={e =>
                  actualizarPresentacion(i, "nombre", e.target.value)
                }
              />
              {fraccionado && <small>Consume {numero(dec(p.factor))} {unidad} del inventario compartido. {p.requiereCerrado ? `${esBolsa ? 'Bolsa completa: requiere una cerrada' : 'Bidón completo: requiere uno cerrado'} de esta capacidad.` : 'Venta fraccionada: consume primero el contenido abierto.'}</small>}

              {/* En las existentes se puede cambiar cuánto trae (menos la base, que es la unidad del stock); el nombre no se toca. */}
              {!p.sugerida && (!fraccionado || (!p.id && !p.esEnvaseCarga) || (edit && p.id && !p.esBase)) && <Campo
                label={etiquetaContenido(p)}
                type="number"
                min={f.permiteDecimal ? "0.001" : "1"}
                step={f.permiteDecimal ? "0.001" : "1"}
                disabled={!!p.esBase}
                value={p.factor}
                required
                onChange={e => edit && p.id
                  ? cambiarContenido(i, e.target.value)
                  : actualizarPresentacion(i, "factor", e.target.value)
                }
              />}
              {edit && p.id && !p.esBase && factorAntes(p) > 0 && numero(dec(p.factor)) > 0 && !mismoValor(numero(dec(p.factor)), factorAntes(p)) && (() => {
                const cerrados = cerradosDe(p), antes = factorAntes(p), nuevo = numero(dec(p.factor));
                if (!cerrados) return <small className="producto-contenido-nota">Antes traía {antes} {unidad === 'unidad' ? 'unidades' : unidad}. El nombre «{p.nombre}» no cambia, así el remito lo sigue reconociendo. Las ventas anteriores no se modifican.</small>;
                const sugeridas = cerradosPorKilos(p);
                const kilosCerrados = Math.round(cerrados * antes * 1000) / 1000;
                const conBolsas = correccion(f.presentaciones.map((x, j) => j === i ? { ...x, corregirEnvases: true } : x));
                const { stock, stockNuevo } = correccion(f.presentaciones);
                const reales = enteroValido(p.cerradosReales) ? Number(p.cerradosReales) : null;
                const diferencia = Math.round((stockNuevo - stock) * 1000) / 1000;
                const boton = (valor, texto) => <button type="button" className={`btn ${p.corregirEnvases === valor ? 'btn-primary' : 'btn-secondary'}`}
                  aria-pressed={p.corregirEnvases === valor} onClick={() => responderCerrados(i, valor)}>{texto}</button>;
                return <div className="producto-resumen producto-correccion" role="group" aria-label={`${envasesCerrados} que ya tenés`}>
                  <p><b>Tenés {cerrados} {envasesCerrados} de {antes} {unidad} ({kilosCerrados} {unidad}).</b> Ahora cada {envaseSingular} trae {nuevo} {unidad}. ¿Qué está bien?</p>
                  <div className="producto-correccion-botones">
                    {boton('kilos', `Los ${unidad === 'kg' ? 'kilos' : unidad === 'litro' ? 'litros' : unidad} están bien → son ${sugeridas} de ${nuevo} ${unidad}`)}
                    {boton(true, `Las ${esBolsa ? 'bolsas' : esLiquido ? 'bidones' : 'cantidades'} están bien → son ${cerrados} de ${nuevo} ${unidad}`)}
                    {boton(false, 'No, solo las próximas')}
                  </div>
                  {p.corregirEnvases === 'kilos' && <>
                    <label className="producto-correccion-cantidad">{envasesCerrados[0].toUpperCase() + envasesCerrados.slice(1)} que tenés
                      <input type="number" min="0" step="1" value={p.cerradosReales ?? ''} onChange={e => cambiarCerradosReales(i, e.target.value)} />
                    </label>
                    <p>{kilosCerrados} ÷ {nuevo} = {sugeridas}. Si contaste otra cantidad en el local, cambiala.</p>
                    {reales !== null && <p>Quedan <b>{reales} {envasesCerrados} de {nuevo} {unidad} = {Math.round(reales * nuevo * 1000) / 1000} {unidad}</b>.
                      Stock: {stock} → <b>{stockNuevo} {unidad}</b>{diferencia ? ` (${diferencia > 0 ? '+' : '−'}${Math.abs(diferencia)} ${unidad} de ajuste)` : ''}.
                      Las abiertas no se tocan y no se agrega ninguna abierta. El costo por {unidad} no cambia. Queda anotado en los movimientos de stock.</p>}
                  </>}
                  {p.corregirEnvases === true && <p>Stock: {stock} → <b>{conBolsas.stockNuevo} {unidad}</b> · Costo por {unidad}: {money(original.current.costo)} → <b>{money(conBolsas.costo ?? original.current.costo)}</b> (lo que pagaste se reparte en los {unidad} reales). Queda anotado en los movimientos de stock.</p>}
                  {p.corregirEnvases === false && <p>Las {cerrados} de {antes} {unidad} quedan como están: se pueden vender sueltas, pero no como «{p.nombre}» completa. Las compras nuevas entran de {nuevo} {unidad}.</p>}
                  {![true, false, 'kilos'].includes(p.corregirEnvases) && <small>El nombre «{p.nombre}» no cambia, así el remito lo sigue reconociendo.</small>}
                </div>;
              })()}

              {fraccionado ? <PrecioPresentacion p={p} edit={edit} costoAnterior={producto.costoAnteriorRevision}
                costo={edit ? f.costo : f.costoCompra} divisor={!edit && tieneEnvase ? f.contenidoEnvase : 1}
                onChange={valor => setF(actual => ({...actual,
                  ...(valor.esBase ? {precioVenta:valor.precioVenta} : {}),
                  presentaciones:actual.presentaciones.map((row,j)=>j===i ? valor : row)}))}/>
                : <Campo label="Precio de venta" type="number" min="0" step="0.01" value={p.precioVenta}
                  required={p.activo !== false} onChange={e=>actualizarPresentacion(i,'precioVenta',e.target.value)}/>}

            <details open={!fraccionado && !p.sugerida}>
              <summary>Código de barras (opcional)</summary>
            <div className="producto-codigo">
  <Campo
    label="Código de barras de esta presentación (opcional)"
    value={p.codigo || ""}
    data-campo-codigo={`presentacion:${i}`}
    onKeyDown={sinEnviar}
    onChange={e => {
      actualizarPresentacion(i, "codigo", e.target.value);
      // El código de la presentación base es el del producto: también busca datos y foto.
      if (p.esBase) {
        ultimaBusqueda.current = '';
        setAvisoCodigo(null);
        programarBusqueda(e.target.value);
      }
    }}
    onBlur={e => { if (p.esBase && e.target.value.trim()) buscarAhora(e.target.value); }}
  />

  <button
    type="button"
    className="btn btn-secondary"
    onClick={() => abrirEscaner("codigo", i)}
  >
    📷 Escanear presentación
  </button>
</div>
            </details>

              {!p.id && !p.sugerida && (
                <>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={!!p.permiteDecimal}
                      onChange={e =>
                        actualizarPresentacion(
                          i, "permiteDecimal", e.target.checked
                        )
                      }
                    />
                    Permitir decimales
                  </label>

                  {(!fraccionado || f.controlEnvases) && <label className="check-field">
                    <input
                      type="checkbox"
                      checked={!!p.requiereCerrado}
                      onChange={e =>
                        actualizarPresentacion(
                          i, "requiereCerrado", e.target.checked
                        )
                      }
                    />
                    Requiere envase cerrado
                  </label>}

                  {!p.esBase && <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => quitarPresentacion(i)}
                  >
                    Quitar presentación
                  </button>}
                </>
              )}
              </fieldset>
            </div>
          ))}

          <button
            type="button"
            className="btn btn-secondary"
            onClick={agregarPresentacion}
          >
            + Agregar presentación
          </button>
        </section>
      )}


      {fraccionado && <section className="producto-seccion producto-resumen">
        <h3>4. Resumen antes de guardar</h3>
        {!directo && <><p>{esBolsa ? 'Bolsas cerradas' : 'Bidones cerrados'}: <b>{edit ? f.inventario?.cerrados ?? 0 : f.cantidadComprada}</b></p>
          {edit && f.inventario?.capacidades?.length ? f.inventario.capacidades.map(c=><p key={c.capacidad}>Capacidad: <b>{c.capacidad} {unidad}</b> · {c.cerrados} cerrados y {c.abiertos} abiertos</p>) : <p>Capacidad: <b>{f.contenidoEnvase} {unidad}</b></p>}
          <p>Contenido abierto: <b>{edit ? f.inventario?.contenidoAbierto ?? 0 : abiertos} {unidad}</b></p>
          <p>Costo por {esBolsa ? 'bolsa' : 'bidón'} de {f.contenidoEnvase} {unidad}: <b>{money(costoUnitario * numero(f.contenidoEnvase))}</b></p></>}
        <p>Stock total: <b>{stockTotal} {unidad}</b></p>
        <p>Costo por {unidad}: <b>{money(costoUnitario)}</b></p>
        <p>Costo total de mercadería: <b>{money(stockTotal * costoUnitario)}</b></p>
        {f.presentaciones.filter(p=>p.activo !== false).map(p=><p key={p.id || p.clavePrecio}>{p.nombre}: <b>{p.precioVenta === '' ? 'Pendiente' : money(p.precioVenta)}</b>{p.requiereCerrado ? ' · Requiere cerrado' : ' · Venta fraccionada'}</p>)}
        {edit && <small>Las correcciones físicas se realizan desde Inventario. Guardar este formulario conserva las existencias.</small>}
      </section>}

      {errorCarga && <p className="error" role="alert">{errorCarga}</p>}
      {/* Error del servidor al guardar: junto al botón, para que no quede escondido arriba de la página. */}
      {errorGuardar && !errorCarga && <p className="error" role="alert">No se pudo guardar: {errorGuardar}</p>}
      <div className="producto-acciones">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || creandoProveedor}
        >
          {busy ? "Guardando..." : "Guardar producto"}
        </button>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCancel}
          disabled={busy}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
