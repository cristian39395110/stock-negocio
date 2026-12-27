// Carga rápida de facturas, remitos y listas de precios.
// Lógica pura (sin red ni React): reconoce cada renglón con las mismas reglas que la carga
// detallada, calcula el precio de cada presentación con su propio % y arma exactamente lo que
// ya aceptan los endpoints existentes (/remitos-ia/:id PUT, /confirmar y /actualizar-precios).
// El servidor vuelve a validar y recalcular todo.

import { calcularPrecio } from './precioPorcentaje.js';
import {
  buscarCoincidencias,
  coincidenciaInequivoca,
  interpretarCompra,
  gtinValido,
  interpretarRenglon,
  mismasPalabras,
  normalizar,
  otroTamano,
  similitudNombres
} from './remitoInterpretacion.js';
import { altaAutomatica, altaConUnidad } from './plantillasProducto.js';

export const PASOS_REDONDEO = [0, 10, 50, 100, 500, 1000];
export const UMBRAL_POR_DEFECTO = 5;

const redondear = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Número escrito por el usuario: "41.500", "41500", "3,5", "$ 1.680,50". */
export function leerNumero(valor) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  let t = String(valor).replace(/[$\s%]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Número guardado por el sistema (lo que leyó la IA o el Excel, lo que guardó el servidor): siempre en
 * formato de computadora, con punto decimal. "599.906" es 599,906 y no quinientos noventa y nueve mil
 * (16/11/2026: los costos con 3 decimales salían mil veces más altos). Lo que escribe el dueño en un
 * casillero se lee con leerNumero ("1.234,50").
 */
export function numeroGuardado(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  const t = String(valor ?? '').trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return leerNumero(t);
}

export const unidadDe = p => {
  const u = normalizar(p?.unidadBase || p?.unidadVenta || 'unidad');
  if (/^(l|lt|lts|litros?)$/.test(u)) return 'litro';
  if (/^(kg|kgs|kilos?)$/.test(u)) return 'kg';
  if (/^(m|mts|metros?)$/.test(u)) return 'metro';
  return 'unidad';
};

const activas = p => (p?.presentaciones || []).filter(pr => pr.activo !== false && Number(pr.factor) > 0);

/**
 * Grupo para "Cambiar el % a todos":
 * - cerrado: bolsa, tacho, bidón o pack que se vende cerrado.
 * - suelto: kilo, litro, metro o medidas sueltas (1/2 L, 2 L…).
 * - unidad: productos por unidad, incluida la unidad que sale de un pack.
 */
const NOMBRE_ENVASE = /\b(bolsas?|bols[oó]n|bultos?|cajas?|tachos?|tambor(es)?|bid[oó]n(es)?|baldes?|rollos?|bobinas?|packs?|fardos?|bolsitas?)\b/i;

export function grupoPresentacion(producto, presentacion) {
  const factor = Number(presentacion.factor);
  if (unidadDe(producto) === 'unidad') return factor > 1 ? 'cerrado' : 'unidad';
  if (presentacion.requiereCerrado) return 'cerrado';
  // Productos sin control de envases abiertos: la bolsa o el tacho se reconocen por el nombre
  // ("Bolsa 15 kg", "Tacho 200 L"); las medidas sueltas ("2 litros", "1/2 kilo") no lo llevan.
  if (factor > 1 && NOMBRE_ENVASE.test(String(presentacion.nombre || ''))) return 'cerrado';
  return 'suelto';
}

/** Cómo se vende el producto, en pocas palabras. */
export function comoSeVende(producto) {
  const prs = activas(producto).sort((a, b) => Number(b.factor) - Number(a.factor));
  if (prs.length > 1) return prs.map(pr => pr.nombre).join(' · ');
  const unidad = unidadDe(producto);
  if (unidad === 'kg') return 'Por peso (kilo)';
  if (unidad === 'litro') return 'Por litro';
  if (unidad === 'metro') return 'Por metro';
  return 'Por unidad';
}

const unidadCorta = { kg: 'kg', litro: 'L', metro: 'm', unidad: 'u.' };

/** Costo por unidad base con la misma precisión que el servidor (4 decimales). */
const costoBaseDe = (costoCompra, factor) => (costoCompra > 0 && factor > 0 ? redondear(costoCompra / factor, 4) : null);

/** Precio con el mismo cálculo que el servidor (recargo sobre costo + redondeo). */
export function precioConPct(costoPresentacion, pct, redondeo, direccion = 'arriba') {
  if (!(costoPresentacion > 0) || pct === null || !Number.isFinite(pct) || pct < 0) return null;
  try {
    const n = Number(calcularPrecio({
      costo: String(redondear(costoPresentacion, 4)),
      porcentaje: String(redondear(pct, 2)),
      redondeo,
      direccion
    }));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** % de recargo que deja un precio sobre un costo. */
export const pctDe = (precio, costo) => (precio > 0 && costo > 0 ? redondear((precio / costo - 1) * 100, 2) : null);

/**
 * % actual de una presentación: el guardado, si con él se llega al precio que tiene hoy;
 * si quedó viejo (el precio se cambió por otro lado), el que deja su precio sobre el costo anterior.
 */
export function pctActualDe(producto, pr) {
  const costoAnt = Number(producto.costo) * Number(pr.factor);
  const derivado = pctDe(Number(pr.precioVenta), costoAnt);
  const guardado = leerNumero(pr.porcentajeRecargo);
  if (guardado !== null && guardado >= 0) {
    if (derivado === null) return guardado;
    // El redondeo del precio puede correr el % un poco: se tolera lo que suma un paso de redondeo.
    const paso = Number(pr.redondeoPrecio) > 0 ? Number(pr.redondeoPrecio) : 100;
    const tolerancia = Math.max(1, (paso / costoAnt) * 100 + 0.5);
    if (Math.abs(derivado - guardado) <= tolerancia) return guardado;
  }
  return derivado === null ? null : Math.round(derivado);
}

// ---------- Proveedor y comprobante ----------

/** Proveedor de la lista que coincide con el nombre leído por la IA (solo si hay uno claro). */
export function proveedorDetectado(nombreLeido, proveedores = []) {
  const leido = normalizar(nombreLeido);
  if (!leido || leido.length < 3) return null;
  const palabras = leido.split(' ').filter(x => x.length >= 3 && !['sa', 'srl', 'sas', 'distribuidora', 'mayorista'].includes(x));
  const puntaje = prov => {
    const n = normalizar(prov.nombre);
    if (!n) return 0;
    if (n === leido) return 100;
    if (n.length >= 4 && (leido.includes(n) || n.includes(leido))) return 85;
    const suyas = n.split(' ').filter(x => x.length >= 3);
    if (!palabras.length || !suyas.length) return 0;
    const comunes = palabras.filter(w => suyas.includes(w)).length;
    return Math.round((comunes / Math.max(palabras.length, suyas.length)) * 80);
  };
  const ordenados = proveedores.map(p => ({ p, s: puntaje(p) })).filter(x => x.s >= 60).sort((a, b) => b.s - a.s);
  if (!ordenados.length) return null;
  if (ordenados[1] && ordenados[0].s - ordenados[1].s < 15) return null;
  return ordenados[0].p;
}

export const TIPOS_COMPROBANTE = ['Factura A', 'Factura B', 'Factura C', 'Factura', 'Remito', 'Otro'];

/** Tipo de comprobante en el formato que acepta el servidor. */
export function tipoComprobanteValido(texto) {
  const t = normalizar(texto);
  if (!t) return '';
  if (t.includes('remito')) return 'Remito';
  const letra = t.match(/factura\s*([abc])\b/);
  if (letra) return `Factura ${letra[1].toUpperCase()}`;
  if (t.includes('factura')) return 'Factura';
  return 'Otro';
}

/** Cambio de costo (en %) desde el cual se pide confirmar el renglón. */
export const CAMBIO_GRANDE = 40;

/**
 * Costo típico del comprobante (mediana de lo leído), con 5 renglones o más. Sirve para frenar un
 * costo de un producto NUEVO (sin costo anterior) leído mil veces más alto o más bajo: "599.906" en
 * vez de 599,906 (16/11/2026).
 */
export function medianaDeCostos(detalles = []) {
  const costos = detalles.map(d => numeroGuardado(d.revision?.costoCompra ?? d.datosExtraidos?.costoUnitario)).filter(c => c > 0).sort((a, b) => a - b);
  if (costos.length < 5) return null;
  const m = Math.floor(costos.length / 2);
  return costos.length % 2 ? costos[m] : (costos[m - 1] + costos[m]) / 2;
}
const VECES_RARO = 50;
function costoRaro(costo, mediana) {
  if (!(costo > 0) || !(mediana > 0)) return null;
  if (costo < mediana * VECES_RARO && costo > mediana / VECES_RARO) return null;
  return `El costo (${pesosCorto(costo)}) es muy distinto al del resto del comprobante (la mayoría ronda ${pesosCorto(Math.round(mediana))}). ¿Está bien?`;
}
const pesosCorto = n => `$ ${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

// ---------- ¿Por unidad o por bulto? (16/11/2026) ----------
// Cada proveedor manda el comprobante distinto: "x10", "caja 24", una columna UxB… Primero se
// identifica el producto (nombre o código) y después se resuelve cuánto entró.

const numeroCorto = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });
const conDatos = (d, cambios) => ({ ...d, datosExtraidos: { ...(d.datosExtraidos || {}), ...cambios } });
/** El renglón leído como compra suelta: el pack es solo un dato (no se busca "Pack x10"). */
const comoUnidad = d => conDatos(d, { unidadesPorEnvase: null, sinPack: true, precioPor: 'unidad' });
/** El renglón leído como compra por bulto de n: cantidad en bultos y costo por bulto. */
const comoBulto = (d, n, cambiaPrecio) => conDatos(d, { unidadesPorEnvase: n, precioPor: 'envase', ...(cambiaPrecio ? { subtotal: null } : {}) });

/** Unidades por bulto del renglón (pack, caja, UxB), o null si no viene en bulto. */
export function unidadesPorBulto(d) {
  const lectura = interpretarRenglon(d);
  return lectura.unidadesPorEnvase > 1 ? lectura.unidadesPorEnvase : null;
}

/**
 * Cómo se toma la compra de un renglón que viene en bulto:
 * - precio por bulto ("caja x12 $24.000"): por bulto, sin preguntar;
 * - lista de precios: el precio es por unidad;
 * - si no, lo que el dueño contestó para todo el comprobante (compra = 'unidad' | 'bulto').
 *   Sin respuesta ('auto') se lee como siempre y la pantalla no deja confirmar hasta que conteste.
 */
function modoCompraDe(d, compra, modo) {
  const n = unidadesPorBulto(d);
  if (!n) return { modo: null, n: null };
  if (d.datosExtraidos?.precioPor === 'envase') return { modo: 'bulto', n, cambiaPrecio: false };
  if (modo === 'precios') return { modo: 'unidad', n };
  if (compra === 'bulto') return { modo: 'bulto', n, cambiaPrecio: true };
  if (compra === 'unidad') return { modo: 'unidad', n };
  return { modo: 'auto', n, pendiente: true };
}

/** Renglones en los que hay que preguntar si se compró por unidad o por bulto (solo facturas y remitos). */
export function renglonesCompraDudosa(remito, modo = 'ingreso') {
  if (modo !== 'ingreso') return [];
  return (remito?.detalles || []).filter(d => !d.revision?.confirmado && unidadesPorBulto(d) && d.datosExtraidos?.precioPor !== 'envase');
}

// ---------- Renglones ----------

/**
 * Prepara un renglón del comprobante.
 * decision (lo que eligió el dueño en esta pantalla):
 *   { accion: 'vincular', productoId, presentacionId } | { accion: 'nuevo', tipo: 'auto'|'unidad' }
 *   | { accion: 'excluir' }, más { cantidad, costo } si los corrigió y { aceptado: true } si
 *   dijo "Está bien" a un aviso (por ejemplo, el subtotal no cierra).
 * usadas: presentaciones ya tomadas por renglones anteriores (el servidor no acepta repetidas).
 */
export function prepararFila(d, { productos = [], modo = 'ingreso', decision = {}, usadas = new Set(), compra = null, mediana = null } = {}) {
  const v = d.revision || {};
  // Lo leído del comprobante. Si el renglón viene en bulto (pack de N), se pasa a lo que corresponde
  // según cómo se compró: por unidad, por bulto o, si el producto no tiene el bulto, en unidades.
  const qLeida = numeroGuardado(v.cantidad ?? d.datosExtraidos?.cantidad);
  const cLeido = numeroGuardado(v.costoCompra ?? d.datosExtraidos?.costoUnitario);
  // Una revisión ya guardada (confirmada) trae cantidad y costo de su presentación: no se convierten de nuevo.
  const mc = v.confirmado ? { modo: null, n: null } : modoCompraDe(d, compra, modo);
  const dUnidad = mc.n ? comoUnidad(d) : d;
  const dBulto = mc.n ? comoBulto(d, mc.n, mc.cambiaPrecio) : d;
  const cBulto = mc.modo === 'bulto' && mc.cambiaPrecio && cLeido > 0 ? redondear(cLeido * mc.n, 4) : cLeido;
  let dLeido = mc.modo === 'unidad' ? dUnidad : mc.modo === 'bulto' ? dBulto : d;
  let cantidad = leerNumero(decision.cantidad) ?? qLeida;
  let costo = leerNumero(decision.costo) ?? (mc.modo === 'bulto' ? cBulto : cLeido);
  const base = {
    id: d.id,
    descripcion: d.descripcionOriginal || d.datosExtraidos?.descripcion || '(sin descripción)',
    cantidad,
    costo,
    decision,
    ...(mc.pendiente ? { compraPendiente: true } : {})
  };

  if (decision.accion === 'excluir' || (d.excluido && !decision.accion)) return { ...base, estado: 'excluido' };

  // Identificar: primero como vino; si no hay un producto claro y vino en bulto, también como unidad
  // (el producto existe pero no tiene esa presentación: "YERBA 500 gr" solo con "1 unidad").
  const textoRenglon = [d.descripcionOriginal || d.datosExtraidos?.descripcion, d.datosExtraidos?.marca, d.datosExtraidos?.variante].filter(Boolean).join(' ');
  // La IA revisó los renglones dudosos al leer (remitoIAService.renglonDudoso): si dijo que no es
  // ninguno, solo vale lo seguro (código, asociación confirmada o exactamente el mismo nombre); si
  // eligió uno, ese es el único que se puede sugerir. Sin listas de productos escritas a mano.
  const ia = d.datosExtraidos?.recomendacionIA || null;
  const mismoNombre = r => mismasPalabras(textoRenglon, [r.producto.nombre, r.producto.marca].filter(Boolean).join(' '));
  const permitido = r => !ia || r.fuerte || mismoNombre(r) || (ia.productoId !== null && ia.productoId !== undefined && Number(ia.productoId) === Number(r.producto.id));
  const buscar = dx => buscarCoincidencias(dx, productos, d.candidatos || []).filter(permitido);

  let resultados = buscar(dLeido);
  let porUnidad = null;
  if ((mc.modo === 'bulto' || mc.modo === 'auto') && !coincidenciaInequivoca(resultados, dLeido)) {
    porUnidad = buscar(dUnidad);
    if (coincidenciaInequivoca(porUnidad, dUnidad)) resultados = porUnidad;
  }
  const viaUnidad = porUnidad !== null && resultados === porUnidad;
  // El puntaje del servidor es generoso ("YERBA MAROLIO" ~ "YERBA PLAYADITO"): para preguntar o frenar
  // se mira además el parecido de los nombres acá (marca, especie, variante).
  const nombreParecido = r => r.fuerte ? 100 : (similitudNombres(textoRenglon, [r.producto.nombre, r.producto.marca].filter(Boolean).join(' '))?.puntos ?? 0);
  const posibles = resultados.filter(r => r.presentacion && !r.incompatible && (r.fuerte || (!otroTamano(r.producto, d) && nombreParecido(r) >= 60)));
  const sugerencia = posibles[0] && posibles[0].puntos >= 45 ? { producto: posibles[0].producto, presentacion: posibles[0].presentacion } : null;
  // Mismo código o casi el mismo nombre que un producto tuyo (aunque no cuadre el envase o el tamaño):
  // nunca se ofrece "crear como nuevo" de una; se pregunta.
  const parecidoR = [...resultados, ...(porUnidad || [])].find(r => r.fuerte || nombreParecido(r) >= 80) || null;
  const parecido = parecidoR ? { producto: parecidoR.producto, otroTamano: !parecidoR.fuerte && otroTamano(parecidoR.producto, d) } : null;

  // Producto nuevo (solo en facturas: una lista de precios no crea productos).
  if (decision.accion === 'nuevo' && modo === 'ingreso') {
    const nombre = d.descripcionOriginal || d.datosExtraidos?.descripcion;
    let alta;
    if (decision.tipo === 'unidad') {
      alta = altaConUnidad({ nombre, datosExtraidos: dUnidad.datosExtraidos || {}, costoEnvase: costo, productos, tipo: 'unidad' });
    } else if (mc.modo === 'unidad') {
      // Comprado suelto: el producto igual queda con "1 unidad" y el pack, para vender de las dos formas.
      alta = altaAutomatica({ nombre, datosExtraidos: d.datosExtraidos || {}, costoEnvase: costo > 0 ? redondear(costo * mc.n, 4) : costo, productos });
      if (alta.datos) {
        const indiceUnidad = alta.datos.presentaciones.findIndex(p => Number(p.factor) === 1);
        if (indiceUnidad >= 0) alta = { ...alta, datos: { ...alta.datos, presentacionCompraIndex: indiceUnidad } };
      }
    } else {
      alta = altaAutomatica({ nombre, datosExtraidos: dLeido.datosExtraidos || {}, costoEnvase: costo, productos });
    }
    if (!alta.datos) return { ...base, estado: 'revisar', motivo: alta.errores?.[0] || 'No se pudo armar el producto nuevo.', sugerencia, puedeNuevo: true };
    if (!(cantidad > 0) || !(costo > 0)) return { ...base, estado: 'revisar', motivo: 'Falta la cantidad o el costo.', sugerencia, puedeNuevo: true, alta };
    // Producto nuevo: no hay costo anterior, se compara con el resto del comprobante.
    const raro = costoRaro(escrito(decision.costo) ? leerNumero(decision.costo) : cLeido, mediana);
    if (raro && !decision.aceptado) return { ...base, estado: 'revisar', motivo: raro, sugerencia, puedeNuevo: true, alta, costoRaro: true };
    const enCompra = alta.datos.presentaciones[alta.datos.presentacionCompraIndex] || alta.datos.presentaciones[0];
    return {
      ...base,
      estado: 'nuevo',
      alta,
      tipoNuevo: alta.tipo,
      ingreso: textoIngreso(cantidad, enCompra?.nombre, Number(enCompra?.factor) || 1, alta.datos.unidadBase)
    };
  }

  let producto = null, presentacion = null, origen = null;
  if (decision.accion === 'vincular') {
    producto = productos.find(p => Number(p.id) === Number(decision.productoId)) || null;
    presentacion = producto?.presentaciones?.find(pr => Number(pr.id) === Number(decision.presentacionId)) || null;
    origen = 'elegido';
  } else if (v.productoId && v.presentacionId && !v.nuevo) {
    producto = productos.find(p => Number(p.id) === Number(v.productoId)) || null;
    presentacion = producto?.presentaciones?.find(pr => Number(pr.id) === Number(v.presentacionId)) || null;
    origen = 'guardado';
  } else {
    const mejor = coincidenciaInequivoca(resultados, viaUnidad ? dUnidad : dLeido);
    if (mejor?.presentacion) {
      producto = mejor.producto;
      presentacion = mejor.presentacion;
      origen = 'automatico';
    }
  }

  if (!producto || !presentacion) {
    if (modo === 'precios' && !sugerencia) return { ...base, estado: 'noTenes' };
    return {
      ...base,
      estado: 'dudoso',
      sugerencia,
      puedeNuevo: modo === 'ingreso',
      ...(!sugerencia && parecido ? { parecido } : {})
    };
  }

  // Vino en bulto y se carga en "1 unidad" (el producto no tiene ese bulto o el dueño eligió la unidad):
  // 3 bultos de 10 a $24.999 = 30 unidades a $2.499,90.
  let conversion = null;
  // Sin respuesta todavía y encontrado como unidad: se muestra por unidad (confirmar sigue bloqueado).
  if (mc.modo === 'auto' && Number(presentacion.factor) === 1 && unidadDe(producto) === 'unidad') dLeido = dUnidad;
  if (mc.modo === 'bulto' && Number(presentacion.factor) === 1 && unidadDe(producto) === 'unidad') {
    // Si el dueño dijo "por bulto" sobre un precio por unidad, el subtotal leído ya no sirve para controlar.
    dLeido = mc.cambiaPrecio ? conDatos(dUnidad, { subtotal: null }) : dUnidad;
    conversion = { bultos: qLeida, porBulto: mc.n };
    if (!escrito(decision.cantidad) && qLeida > 0) cantidad = redondear(qLeida * mc.n, 3);
    if (!escrito(decision.costo) && cBulto > 0) costo = redondear(cBulto / mc.n, 4);
    base.cantidad = cantidad;
    base.costo = costo;
  }

  const clave = `${producto.id}:${presentacion.id}`;
  if (usadas.has(clave)) {
    return { ...base, estado: 'revisar', motivo: `"${producto.nombre}" aparece dos veces en el comprobante. Dejá uno solo o usá la carga detallada.`, sugerencia, repetido: true };
  }
  usadas.add(clave);

  const fila = { ...base, producto, presentacion, origen, ...comparacion(producto, presentacion, costo) };
  fila.comoSeVende = comoSeVende(producto);

  if (!(costo > 0)) return { ...fila, estado: modo === 'precios' ? 'noTenes' : 'revisar', motivo: 'No se pudo leer el costo.' };

  if (modo === 'ingreso') {
    if (!(cantidad > 0)) return { ...fila, estado: 'revisar', motivo: 'No se pudo leer la cantidad.' };
    const lecturaCompra = interpretarCompra({ detalle: dLeido, producto, presentacion, cantidad, costo });
    fila.ingreso = textoIngreso(cantidad, presentacion.nombre, Number(presentacion.factor), producto.unidadBase);
    if (conversion && conversion.bultos > 0) {
      fila.conversion = conversion;
      fila.ingreso = { ...fila.ingreso, detalle: `${numeroCorto(conversion.bultos)} ${conversion.bultos === 1 ? 'bulto' : 'bultos'} de ${conversion.porBulto}` };
    }
    if (lecturaCompra.errores.length) return { ...fila, estado: 'revisar', motivo: lecturaCompra.errores[0], bloqueante: true };
    if (lecturaCompra.advertencias.length && !decision.aceptado) return { ...fila, estado: 'revisar', motivo: lecturaCompra.advertencias[0] };
  }

  // Red de seguridad para cualquier comprobante (Excel, foto o PDF): un costo que cambia 40 % o más
  // contra lo que tenías casi siempre es un error de lectura (por unidad o por bulto, un cero de más).
  // No entra solo: se pregunta con un toque ("Está bien").
  if (fila.variacion !== null && Math.abs(fila.variacion) >= CAMBIO_GRANDE && !decision.aceptado) {
    const pct = Math.abs(fila.variacion).toLocaleString('es-AR', { maximumFractionDigits: 0 });
    return {
      ...fila,
      estado: 'revisar',
      cambioGrande: true,
      motivo: `El costo ${fila.variacion > 0 ? 'subió' : 'bajó'} ${pct} % respecto de lo que tenías (${pesosCorto(fila.costoCompraAnt)} → ${pesosCorto(costo)}). ¿Está bien?`
    };
  }
  // Sin costo anterior para comparar: contra el resto del comprobante.
  if (fila.variacion === null && !decision.aceptado) {
    const raro = costoRaro(escrito(decision.costo) ? leerNumero(decision.costo) : cLeido, mediana);
    if (raro) return { ...fila, estado: 'revisar', motivo: raro, costoRaro: true };
  }

  // Coincidencia elegida por el sistema pero no segura: se pregunta con un toque.
  return { ...fila, estado: 'listo' };
}

function comparacion(producto, presentacion, costo) {
  const factorCompra = Number(presentacion.factor);
  const costoBaseAnt = Number(producto.costo) > 0 ? Number(producto.costo) : null;
  const costoBaseNuevo = costoBaseDe(costo, factorCompra);
  const variacion = costoBaseNuevo && costoBaseAnt ? redondear((costoBaseNuevo / costoBaseAnt - 1) * 100, 1) : null;
  const tendencia = variacion === null ? 'sinDato' : variacion > 0.05 ? 'sube' : variacion < -0.05 ? 'baja' : 'igual';
  const presentaciones = activas(producto)
    .sort((a, b) => Number(b.factor) - Number(a.factor))
    .map(pr => {
      const factor = Number(pr.factor);
      return {
        id: Number(pr.id),
        nombre: pr.nombre,
        factor,
        grupo: grupoPresentacion(producto, pr),
        actual: Number(pr.precioVenta) || 0,
        pctActual: pctActualDe(producto, pr),
        modoPrecio: pr.modoPrecio || 'manual',
        redondeoPropio: PASOS_REDONDEO.includes(Number(pr.redondeoPrecio)) && Number(pr.redondeoPrecio) > 0 ? Number(pr.redondeoPrecio) : null,
        costoNuevo: costoBaseNuevo ? redondear(costoBaseNuevo * factor, 4) : null
      };
    });
  return {
    costoBaseAnt,
    costoBaseNuevo,
    costoCompraAnt: costoBaseAnt ? redondear(costoBaseAnt * factorCompra, 2) : null,
    variacion,
    tendencia,
    presentaciones
  };
}

function textoIngreso(cantidad, nombre, factor, unidadBase) {
  const unidad = unidadDe({ unidadBase });
  const total = redondear(cantidad * factor, 3);
  const cant = Number(cantidad).toLocaleString('es-AR', { maximumFractionDigits: 3 });
  const tot = total.toLocaleString('es-AR', { maximumFractionDigits: 3 });
  if (factor === 1) return { principal: `${cant} ${unidad === 'unidad' ? (cantidad === 1 ? 'unidad' : 'unidades') : unidadCorta[unidad]}`, detalle: '' , total, unidad };
  return { principal: `${cant} × ${nombre}`, detalle: `${tot} ${unidadCorta[unidad]}`, total, unidad };
}

/** Prepara todos los renglones en orden (respeta presentaciones repetidas). */
export function prepararFilas(remito, decisiones = {}, modo = 'ingreso', compra = null) {
  const usadas = new Set();
  const mediana = medianaDeCostos(remito?.detalles || []);
  return (remito?.detalles || []).map(d =>
    prepararFila(d, { productos: remito.productos || [], modo, decision: decisiones[d.id] || {}, usadas, compra, mediana })
  );
}

// ---------- Precios ----------

const escrito = v => v !== undefined && v !== null && String(v).trim() !== '';

/** % de "Cambiar el % a todos" para un grupo (cerrado, suelto o unidad), o null si no se escribió. */
const pctDeGrupo = (pctGrupo, grupo) => (escrito(pctGrupo?.[grupo]) ? leerNumero(pctGrupo[grupo]) : null);

/**
 * Precio nuevo de cada presentación.
 * reglas: { actualizar, umbral, bajar, paso, direccion, pctGrupo: { cerrado, suelto, unidad } }
 * ajustes: { 'filaId:presentacionId': { pct } | { precio } } escritos a mano por el dueño.
 * Prioridad: lo escrito en la presentación > "% a todos" de su grupo > su % de siempre (si corresponde actualizar).
 * Un % elegido por el dueño queda guardado en la presentación (la próxima factura arranca de ese %).
 */
export function preciosDeFila(fila, reglas, ajustes = {}) {
  if (fila.estado === 'nuevo') return preciosNuevo(fila, reglas, ajustes);
  if (fila.estado !== 'listo' || !fila.presentaciones) return { actualiza: false, presentaciones: [], cambian: 0, errores: [] };
  const { actualizar = true, umbral = UMBRAL_POR_DEFECTO, bajar = false, paso = 100, direccion = 'arriba', pctGrupo = {} } = reglas || {};
  const v = fila.variacion;
  const actualiza = fila.costoBaseNuevo > 0 && (
    (fila.tendencia === 'sube' && actualizar && v >= (Number(umbral) || 0)) ||
    (fila.tendencia === 'baja' && bajar)
  );
  const errores = [];
  const presentaciones = fila.presentaciones.map(pr => {
    const clave = `${fila.id}:${pr.id}`;
    const aj = ajustes[clave] || {};
    const redondeo = pr.redondeoPropio ?? paso;
    const pctTodos = pctDeGrupo(pctGrupo, pr.grupo);
    let precio = pr.actual, pct = null, modo = 'mantener', tocado = false, elegido = false, error = '';

    if (escrito(aj.precio)) {
      tocado = true;
      precio = leerNumero(aj.precio);
      pct = pctDe(precio, pr.costoNuevo);
      modo = 'manual';
      if (!(precio > 0)) error = 'Precio inválido';
    } else if (escrito(aj.pct) || pctTodos !== null || escrito(pctGrupo?.[pr.grupo])) {
      tocado = escrito(aj.pct);
      elegido = true;
      pct = escrito(aj.pct) ? leerNumero(aj.pct) : pctTodos;
      if (pct === null || pct < 0) error = 'Porcentaje inválido';
      else {
        precio = precioConPct(pr.costoNuevo, pct, redondeo, direccion);
        modo = 'recargo';
        if (!precio) error = 'No se puede calcular';
      }
    } else if (actualiza && pr.pctActual !== null && pr.costoNuevo > 0) {
      pct = pr.pctActual;
      const calculado = precioConPct(pr.costoNuevo, pct, redondeo, direccion);
      if (calculado) { precio = calculado; modo = 'recargo'; }
    }

    if (modo === 'mantener') pct = pctDe(pr.actual, pr.costoNuevo);
    const cambia = !error && modo !== 'mantener' && precio > 0 && Math.abs(precio - pr.actual) >= 0.01;
    if (!cambia && !error) modo = 'mantener';
    if (error) errores.push(`${fila.producto?.nombre} · ${pr.nombre}: ${error}`);
    // Se guarda el % si lo eligió el dueño, o si la presentación ya trabaja con % (así no queda uno viejo).
    const guardar = cambia && modo === 'recargo' && (elegido || pr.modoPrecio === 'porcentaje');
    return { ...pr, clave, precio: cambia ? precio : pr.actual, pct, modo, cambia, tocado, guardar, redondeo, error };
  });
  return { actualiza, presentaciones, cambian: presentaciones.filter(p => p.cambia).length, errores };
}

/**
 * Producto nuevo: precios armados con los márgenes habituales del negocio, salvo que el dueño
 * haya puesto un "% a todos" o haya escrito el % o el precio de una presentación.
 * Devuelve también los datos del producto con esos precios (lo que se manda al servidor).
 */
function preciosNuevo(fila, reglas, ajustes = {}) {
  const datos = fila.alta?.datos;
  if (!datos) return { actualiza: false, presentaciones: [], cambian: 0, errores: [] };
  const { paso = 100, direccion = 'arriba', pctGrupo = {} } = reglas || {};
  const compra = datos.presentaciones[datos.presentacionCompraIndex] || datos.presentaciones[0];
  const costoBase = costoBaseDe(fila.costo, Number(compra?.factor));
  const producto = { unidadBase: datos.unidadBase };
  const errores = [];
  const presentaciones = datos.presentaciones.map((p, k) => {
    const factor = Number(p.factor);
    const clave = `${fila.id}:n${k}`;
    const aj = ajustes[clave] || {};
    const grupo = grupoPresentacion(producto, p);
    const costoNuevo = costoBase ? redondear(costoBase * factor, 4) : null;
    const redondeo = PASOS_REDONDEO.includes(Number(p.redondeoPrecio)) && Number(p.redondeoPrecio) > 0 ? Number(p.redondeoPrecio) : paso;
    const pctTodos = pctDeGrupo(pctGrupo, grupo);
    let precio = Number(p.precioVenta), pct = leerNumero(p.porcentajeRecargo), modo = 'sugerido', error = '';
    if (escrito(aj.precio)) {
      precio = leerNumero(aj.precio);
      pct = pctDe(precio, costoNuevo);
      modo = 'manual';
      if (!(precio > 0)) error = 'Precio inválido';
    } else if (escrito(aj.pct) || escrito(pctGrupo?.[grupo])) {
      pct = escrito(aj.pct) ? leerNumero(aj.pct) : pctTodos;
      modo = 'recargo';
      if (pct === null || pct < 0) error = 'Porcentaje inválido';
      else {
        precio = precioConPct(costoNuevo, pct, redondeo, direccion);
        if (!precio) error = 'No se puede calcular';
      }
    }
    if (pct === null && precio > 0) pct = pctDe(precio, costoNuevo);
    if (error) errores.push(`${datos.nombre} · ${p.nombre}: ${error}`);
    return { id: `n${k}`, clave, nombre: p.nombre, factor, grupo, actual: null, precio, pct, modo, cambia: !error, tocado: escrito(aj.pct) || escrito(aj.precio), redondeo, error };
  });
  const conPrecios = datos.presentaciones.map((p, k) => {
    const x = presentaciones[k];
    if (x.error) return p;
    return {
      ...p,
      precioVenta: Number(x.precio).toFixed(2),
      porcentajeRecargo: x.modo === 'manual' ? null : (x.pct ?? p.porcentajeRecargo ?? null),
      redondeoPrecio: x.redondeo
    };
  });
  const base = conPrecios.find(p => Number(p.factor) === 1);
  return {
    actualiza: true,
    nuevo: true,
    presentaciones,
    cambian: 0,
    errores,
    datos: { ...datos, presentaciones: conPrecios, ...(base ? { precioVenta: base.precioVenta } : {}) }
  };
}

// ---------- Resumen ----------

export function resumen(filas, precios) {
  const r = {
    total: 0, reconocidos: 0, sube: 0, baja: 0, igual: 0, sinDato: 0,
    pendientes: 0, nuevos: 0, excluidos: 0, noTenes: 0,
    actualizan: 0, preciosCambian: 0, chicas: 0, ingreso: [], variaciones: []
  };
  filas.forEach((f, i) => {
    if (f.estado === 'excluido') { r.excluidos++; return; }
    r.total++;
    if (f.estado === 'noTenes') { r.noTenes++; return; }
    if (f.estado === 'dudoso' || f.estado === 'revisar') { r.pendientes++; return; }
    if (f.estado === 'nuevo') { r.nuevos++; if (f.ingreso) r.ingreso.push(f.ingreso.principal); return; }
    r.reconocidos++;
    r[f.tendencia]++;
    if (f.tendencia === 'sube' || f.tendencia === 'baja') r.variaciones.push(f.variacion);
    const p = precios[i];
    if (p?.cambian) { r.actualizan++; r.preciosCambian += p.cambian; }
    else if (f.tendencia === 'sube') r.chicas++;
    if (f.ingreso) r.ingreso.push(f.ingreso.principal);
  });
  const subas = r.variaciones.filter(x => x > 0);
  r.promedioSuba = subas.length ? redondear(subas.reduce((s, x) => s + x, 0) / subas.length, 1) : null;
  const bajas = r.variaciones.filter(x => x < 0);
  r.promedioBaja = bajas.length ? redondear(bajas.reduce((s, x) => s + x, 0) / bajas.length, 1) : null;
  return r;
}

// ---------- Lo que se manda al servidor ----------

function decisionPrecio(pr, direccion) {
  if (!pr.cambia) return { modo: 'mantener' };
  if (pr.modo === 'manual') return { modo: 'manual', valor: Number(pr.precio).toFixed(2), aprobado: true };
  return { modo: 'recargo', valor: redondear(pr.pct, 2), redondeo: pr.redondeo, direccion, aprobado: true, ...(pr.guardar ? { guardar: true } : {}) };
}

/** Cambios de un producto nuevo armado con la alta automática (mismo contrato que la carga detallada). */
function revisionNuevo(datos) {
  const { presentacionCompraIndex, ...producto } = datos;
  const presentaciones = producto.presentaciones || [];
  const indice = Number.isInteger(presentacionCompraIndex) && presentacionCompraIndex >= 0 && presentacionCompraIndex < presentaciones.length
    ? presentacionCompraIndex
    : Math.max(0, presentaciones.findIndex(p => p.requiereCerrado));
  return {
    productoId: null,
    presentacionId: null,
    snapshot: null,
    nuevo: { ...producto, presentaciones, presentacionCompraIndex: indice },
    precio: { modo: 'mantener' },
    preciosPresentaciones: []
  };
}

// ---------- Código de barras (16/11/2026) ----------
// Los productos nuevos se crean con su código y a uno tuyo sin código (mismo nombre exacto) se le agrega:
// desde la próxima compra se reconocen por código, que es lo único que no se equivoca. Solo códigos con
// dígito verificador correcto, que no tenga otro producto y que no se repitan en el comprobante.

/** Código de barras válido y limpio ("07793704000911" → "7793704000911"), o null. */
export function codigoBarrasDe(valor) {
  const t = String(valor ?? '').replace(/\s/g, '');
  const c = /^0\d{13}$/.test(t) ? t.slice(1) : t;
  return gtinValido(c) ? c : null;
}

function codigosDelCatalogo(productos = []) {
  const usados = new Set();
  for (const p of productos) {
    const propio = String(p.codigo || '').trim();
    if (propio) usados.add(propio);
    for (const pr of p.presentaciones || []) for (const c of pr.codigos || []) if (c?.codigo) usados.add(String(c.codigo).trim());
  }
  return usados;
}

const sinCodigos = p => !String(p?.codigo || '').trim() && !(p?.presentaciones || []).some(pr => (pr.codigos || []).length);

function codigoParaGuardar(d, f, usados) {
  const codigo = codigoBarrasDe(d.revision?.codigoBarras ?? d.datosExtraidos?.codigoBarras);
  if (!codigo || usados.has(codigo)) return null;
  if (f.estado === 'nuevo') {
    const prs = (f.alta?.datos?.presentaciones) || [];
    const indice = prs.findIndex(p => Number(p.factor) === 1);
    usados.add(codigo);
    return { codigoBarras: codigo, aprobarCodigoBarras: true, presentacionCodigoIndex: indice >= 0 ? indice : (f.alta?.datos?.presentacionCompraIndex ?? 0) };
  }
  if (f.estado === 'listo' && sinCodigos(f.producto)) {
    const texto = [d.descripcionOriginal || d.datosExtraidos?.descripcion, d.datosExtraidos?.marca].filter(Boolean).join(' ');
    if (!mismasPalabras(texto, [f.producto.nombre, f.producto.marca].filter(Boolean).join(' '))) return null;
    const base = (f.producto.presentaciones || []).find(pr => pr.esBase && pr.activo !== false)
      || (f.producto.presentaciones || []).find(pr => Number(pr.factor) === 1 && pr.activo !== false);
    if (!base) return null;
    usados.add(codigo);
    return { codigoBarras: codigo, aprobarCodigoBarras: true, presentacionCodigoId: Number(base.id) };
  }
  return null;
}

/**
 * Cuerpo del PUT /remitos-ia/:id para una factura o remito.
 * Todas las filas van: las que no se cargan quedan excluidas.
 */
export function cuerpoIngreso(remito, filas, precios, datos, direccion = 'arriba') {
  const usados = codigosDelCatalogo(remito.productos || []);
  return {
    proveedorId: datos.proveedorId ? Number(datos.proveedorId) : null,
    tipoComprobante: datos.tipoComprobante || null,
    numeroComprobante: datos.numeroComprobante || null,
    fechaComprobante: remito.fechaComprobante || null,
    versionRevision: remito.versionRevision,
    detalles: remito.detalles.map((d, i) => {
      const f = filas[i];
      const v = d.revision || {};
      const comun = { cantidad: String(f.cantidad ?? ''), costoCompra: String(f.costo ?? ''), aprobarCodigoBarras: false, actualizarNombre: false };
      if (f.estado === 'nuevo') {
        return { id: d.id, excluido: false, revision: { ...v, ...comun, ...revisionNuevo(precios[i]?.datos || f.alta.datos), ...(codigoParaGuardar(d, f, usados) || {}), confirmado: true, costoRevisado: true } };
      }
      if (f.estado === 'listo') {
        return {
          id: d.id,
          excluido: false,
          revision: {
            ...v,
            ...comun,
            productoId: Number(f.producto.id),
            presentacionId: Number(f.presentacion.id),
            snapshot: f.presentacion.snapshot,
            nuevo: null,
            precio: { modo: 'mantener' },
            preciosPresentaciones: (precios[i]?.presentaciones || []).map(pr => ({ presentacionId: pr.id, precio: decisionPrecio(pr, direccion) })),
            ...(codigoParaGuardar(d, f, usados) || {}),
            confirmado: true,
            costoRevisado: true
          }
        };
      }
      return { id: d.id, excluido: true, revision: { ...v, confirmado: false } };
    })
  };
}

/** Cuerpo del POST /remitos-ia/:id/actualizar-precios para una lista de precios. */
export function itemsLista(remito, filas, precios, direccion = 'arriba') {
  const vistos = new Set();
  const items = [];
  filas.forEach((f, i) => {
    if (f.estado !== 'listo' || !(f.costo > 0) || vistos.has(f.producto.id)) return;
    vistos.add(f.producto.id);
    items.push({
      detalleId: remito.detalles[i].id,
      productoId: Number(f.producto.id),
      presentacionId: Number(f.presentacion.id),
      costoCompra: String(f.costo),
      precios: (precios[i]?.presentaciones || []).filter(pr => pr.cambia).map(pr => ({ presentacionId: pr.id, precio: decisionPrecio(pr, direccion) }))
    });
  });
  return items;
}

/** Tipo que tendría el producto nuevo según su nombre (bolsa, liquido, pack, metro o unidad). */
export function tipoNuevoSugerido(d, productos = []) {
  try {
    return altaAutomatica({
      nombre: d.descripcionOriginal || d.datosExtraidos?.descripcion,
      datosExtraidos: d.datosExtraidos || {},
      costoEnvase: numeroGuardado(d.revision?.costoCompra ?? d.datosExtraidos?.costoUnitario),
      productos
    }).tipo || null;
  } catch {
    return null;
  }
}

/** Productos del catálogo que coinciden con lo que escribe el dueño en "Buscar". */
export function buscarProductos(productos = [], texto = '', maximo = 8) {
  const palabras = normalizar(texto).split(' ').filter(Boolean);
  if (!palabras.length) return [];
  return productos
    .filter(p => {
      const n = normalizar(`${p.nombre} ${p.marca || ''}`);
      return palabras.every(w => n.includes(w));
    })
    .slice(0, maximo);
}

/** Texto corto para el botón de producto nuevo según el tipo detectado. */
export function textoTipoNuevo(tipo) {
  return {
    bolsa: 'Bolsa y suelto por kilo',
    liquido: 'Envase y suelto por litro',
    pack: 'Pack y por unidad',
    metro: 'Rollo y por metro',
    unidad: 'Por unidad'
  }[tipo] || 'Como dice el nombre';
}
