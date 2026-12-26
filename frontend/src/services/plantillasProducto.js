// Alta rápida de productos: plantillas por tipo comercial, precios y validaciones.
// Lógica pura (sin red ni IA): detecta el tipo por el nombre, arma las presentaciones,
// calcula precios con decimales exactos y produce exactamente el cuerpo que ya acepta
// el servidor (POST /productos), que vuelve a validarlo todo.

import { calcularPrecio } from './precioPorcentaje.js';
import { interpretarRenglon, normalizar } from './remitoInterpretacion.js';

export const TIPOS_RAPIDOS = [
  { id: 'liquido', titulo: 'Líquido suelto', detalle: 'Bidón o tambor; vendés por litro', unidad: 'litro', corta: 'L' },
  { id: 'pack', titulo: 'Pack o caja', detalle: 'Vendés la unidad y el pack', unidad: 'unidad', corta: 'u' },
  { id: 'bolsa', titulo: 'Bolsa', detalle: 'Completa o por kilo', unidad: 'kg', corta: 'kg' },
  { id: 'unidad', titulo: 'Por unidad', detalle: 'Escobas, juguetes…', unidad: 'unidad', corta: 'u' },
  { id: 'metro', titulo: 'Por metro', detalle: 'Rollo de cable, manguera…', unidad: 'metro', corta: 'm' }
];

// Tipos que se venden fraccionados (kilo, litro, metro): el envase completo se controla cerrado o abierto.
export const FRACCIONADOS = ['liquido', 'bolsa', 'metro'];
const esFraccionado = tipo => FRACCIONADOS.includes(tipo);

// Envases que el usuario puede elegir para los tipos por peso y por metro.
export const ENVASES = {
  bolsa: [['bolsa', 'Bolsa'], ['caja', 'Caja'], ['bulto', 'Bulto / granel']],
  metro: [['rollo', 'Rollo'], ['bobina', 'Bobina']]
};

// Medidas de líquido ofrecidas; las marcadas por defecto son las habituales.
export const MEDIDAS_LIQUIDO = [1, 2, 3, 4, 5, 10, 20];

// Márgenes (recargo sobre costo) cuando el negocio todavía no tiene productos parecidos.
export const MARGENES_POR_DEFECTO = {
  liquido: { envase: 40, suelto: 60 },
  pack: { envase: 25, suelto: 40 },
  bolsa: { envase: 25, suelto: 40 },
  unidad: { envase: 40, suelto: 40 },
  metro: { envase: 25, suelto: 50 }
};

const ENVASE_NOMBRE = { liquido: 'Bidón', pack: 'Pack', bolsa: 'Bolsa', unidad: 'Unidad', metro: 'Rollo' };

const entero = v => Number.isInteger(Number(v)) && Number(v) >= 0;
const positivo = v => Number.isFinite(Number(String(v ?? '').replace(',', '.'))) && Number(String(v).replace(',', '.')) > 0;
const num = v => Number(String(v ?? '').replace(',', '.'));
const fmt = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });

/**
 * Tipo y contenido leídos del nombre ("Detergente 200 L", "Azúcar x12", "Alimento 15 kg").
 * datos: lo que extrajo la IA del remito (envase, unidadesPorEnvase, contenido), si existe.
 */
// Envases chicos (menos de 5 kg o 5 litros: salero 250 g, fideos 500 g, aceite 1,5 L, lavandina 1 L)
// se venden enteros, por unidad. Bolsas de alimento (15-25 kg) y bidones de 5 L o más, sueltos por kilo/litro.
const LIMITE_SUELTO = 5;
export function detectarTipo(nombre, datos = {}) {
  const leido = leerTipo(nombre, datos);
  if ((leido.tipo === 'bolsa' || leido.tipo === 'liquido') && num(leido.contenido) > 0 && num(leido.contenido) < LIMITE_SUELTO) {
    return { tipo: 'unidad', contenido: 1, envase: 'unidad' };
  }
  return leido;
}

/** Lo que dice el nombre, sin decidir cómo se vende (lo usa la elección manual de unidad). */
function leerTipo(nombre, datos = {}) {
  // "Cable 2,5 mm rollo 100 m", "Manguera 1/2 x 50 mts": se vende por metro. "mm" no cuenta como metros.
  const metros = String(nombre || '').toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(?:m|mts|metros?)(?![\p{L}\d])/u);
  if (metros && num(metros[1]) > 1) return { tipo: 'metro', contenido: num(metros[1]), envase: /bobina/i.test(nombre) ? 'bobina' : 'rollo' };
  const lectura = interpretarRenglon({ descripcionOriginal: nombre, datosExtraidos: datos });
  if (lectura.tipo === 'pack' && lectura.unidadesPorEnvase) {
    return { tipo: 'pack', contenido: lectura.unidadesPorEnvase, envase: lectura.envase };
  }
  if (lectura.contenido?.unidad === 'litro') return { tipo: 'liquido', contenido: lectura.contenido.valor, envase: lectura.envase };
  if (lectura.contenido?.unidad === 'kg') return { tipo: 'bolsa', contenido: lectura.contenido.valor, envase: lectura.envase };
  return { tipo: 'unidad', contenido: 1, envase: 'unidad' };
}

/** Nombre del envase completo: "Tambor 200 L", "Pack x12", "Bolsa 15 kg". */
export function nombreEnvase(tipo, contenido, envaseLeido) {
  if (tipo === 'pack') return `${envaseLeido === 'caja' ? 'Caja' : 'Pack'} x${fmt(contenido)}`;
  if (tipo === 'liquido') {
    const base = { tambor: 'Tambor', bidon: 'Bidón', balde: 'Balde', botella: 'Botella' }[envaseLeido] || (num(contenido) >= 100 ? 'Tambor' : ENVASE_NOMBRE.liquido);
    return `${base} ${fmt(contenido)} L`;
  }
  if (tipo === 'bolsa') return `${{ caja: 'Caja', bulto: 'Bulto' }[envaseLeido] || 'Bolsa'} ${fmt(contenido)} kg`;
  if (tipo === 'metro') return `${envaseLeido === 'bobina' ? 'Bobina' : 'Rollo'} ${fmt(contenido)} m`;
  return '1 unidad';
}

/**
 * Margen habitual del negocio (mediana del recargo sobre costo) para un tipo comercial.
 * Separa envase completo (factor > 1) y suelto (factor 1). Sin datos suficientes, usa el defecto.
 */
export function margenesAprendidos(productos = [], tipo) {
  const valores = { envase: [], suelto: [] };
  for (const p of productos) {
    if (p.tipoComercial !== tipo) continue;
    const costo = num(p.costo);
    if (!(costo > 0)) continue;
    for (const pr of p.presentaciones || []) {
      const factor = num(pr.factor), precio = num(pr.precioVenta);
      if (!(factor > 0) || !(precio > 0)) continue;
      const recargo = (precio / (costo * factor) - 1) * 100;
      if (recargo < 0 || recargo > 500) continue; // descarta datos anómalos
      // En "por unidad" la única presentación (factor 1) usa el margen de envase.
      valores[factor > 1 || tipo === 'unidad' ? 'envase' : 'suelto'].push(recargo);
    }
  }
  const mediana = lista => {
    if (lista.length < 2) return null;
    const o = [...lista].sort((a, b) => a - b), m = Math.floor(o.length / 2);
    return Math.round((o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2));
  };
  const defecto = MARGENES_POR_DEFECTO[tipo] || MARGENES_POR_DEFECTO.unidad;
  const envase = mediana(valores.envase), suelto = mediana(valores.suelto);
  return {
    envase: envase ?? defecto.envase,
    suelto: suelto ?? defecto.suelto,
    aprendido: envase !== null || suelto !== null
  };
}

/** Precio exacto: costo del envase ÷ contenido × factor × (1 + margen), redondeado. */
export function precioSugerido({ costoEnvase, contenido, factor, margen, redondeo = 0, direccion = 'arriba' }) {
  if (!positivo(costoEnvase) || !positivo(contenido) || !positivo(factor)) return null;
  if (!(Number(margen) >= 0)) return null;
  try {
    return calcularPrecio({
      costo: String(costoEnvase).replace(',', '.'),
      divisor: String(contenido).replace(',', '.'),
      factor: String(factor).replace(',', '.'),
      porcentaje: String(margen).replace(',', '.'),
      redondeo,
      direccion
    });
  } catch {
    return null;
  }
}

/**
 * Presentaciones propuestas para un tipo. Cada una puede activarse/desactivarse
 * y tener precio manual; la presentación base (factor 1) siempre existe.
 */
export function presentacionesBase(tipo, contenido, envaseLeido) {
  const c = num(contenido);
  const envase = { clave: 'envase', nombre: nombreEnvase(tipo, contenido, envaseLeido), factor: c, tipoMargen: 'envase', requiereCerrado: esFraccionado(tipo), permiteDecimal: false, activa: true, fija: esFraccionado(tipo) };

  if (tipo === 'liquido') {
    return [
      { clave: 'base', nombre: '1 litro', factor: 1, tipoMargen: 'suelto', permiteDecimal: true, esBase: true, activa: true },
      // Medio litro marcado de entrada (después del litro, que es la presentación base); se destilda si no se vende.
      { clave: 'l0.5', nombre: '1/2 litro', factor: 0.5, tipoMargen: 'suelto', permiteDecimal: false, activa: true },
      ...MEDIDAS_LIQUIDO.filter(f => f > 1).map(f => ({ clave: `l${f}`, nombre: `${f} litros`, factor: f, tipoMargen: 'suelto', permiteDecimal: false, activa: f <= 5 && f < c })),
      envase
    ];
  }
  if (tipo === 'bolsa') {
    return [
      { clave: 'base', nombre: '1 kilo', factor: 1, tipoMargen: 'suelto', permiteDecimal: true, esBase: true, activa: true },
      envase
    ];
  }
  if (tipo === 'metro') {
    return [
      { clave: 'base', nombre: '1 metro', factor: 1, tipoMargen: 'suelto', permiteDecimal: true, esBase: true, activa: true },
      envase
    ];
  }
  if (tipo === 'pack') {
    return [
      { clave: 'base', nombre: '1 unidad', factor: 1, tipoMargen: 'suelto', permiteDecimal: false, esBase: true, activa: true },
      envase
    ];
  }
  return [{ clave: 'base', nombre: '1 unidad', factor: 1, tipoMargen: 'envase', permiteDecimal: false, esBase: true, activa: true, fija: true }];
}

/**
 * Presentaciones con su precio final (manual o sugerido).
 * Cada presentación puede tener su propio margen (p.margenPropio) y su propio redondeo
 * (p.redondeoPropio = { valor, direccion }); si no, usa los generales.
 * redondeos.direccion: 'arriba' (por defecto) o 'abajo'.
 */
export function calcularPresentaciones({ presentaciones, costoEnvase, contenido, margenes, redondeos }) {
  return presentaciones.map(p => {
    const margenPropio = p.margenPropio !== undefined && p.margenPropio !== '';
    const margen = margenPropio ? p.margenPropio : p.tipoMargen === 'envase' ? margenes.envase : margenes.suelto;
    const redondeo = p.redondeoPropio ? p.redondeoPropio.valor : p.tipoMargen === 'envase' ? redondeos.envase : redondeos.suelto;
    const direccion = (p.redondeoPropio ? p.redondeoPropio.direccion : redondeos.direccion) || 'arriba';
    const sugerido = precioSugerido({ costoEnvase, contenido, factor: p.factor, margen, redondeo, direccion });
    const final = p.precioManual !== undefined && p.precioManual !== '' ? p.precioManual : sugerido;
    return { ...p, margen, redondeo, direccion, sugerido, precioFinal: final, ajustePropio: margenPropio || !!p.redondeoPropio };
  });
}

/** Productos con el mismo nombre o código (para evitar duplicados). */
export function buscarDuplicados(productos = [], nombre, codigo) {
  const n = normalizar(nombre);
  const c = String(codigo || '').trim();
  return {
    porNombre: n ? productos.filter(p => normalizar(p.nombre) === n) : [],
    porCodigo: c ? productos.filter(p =>
      String(p.codigo || '') === c ||
      (p.presentaciones || []).some(pr => (pr.codigos || []).some(x => String(x.codigo) === c))
    ) : []
  };
}

/**
 * Validación completa antes de guardar. Devuelve la lista de errores (vacía = ok).
 * modo 'catalogo' pide stock inicial; modo 'remito' toma cantidad y costo del remito.
 */
export function validarAlta(form, presentacionesCalculadas, { modo = 'catalogo', duplicados = { porNombre: [], porCodigo: [] } } = {}) {
  const errores = [];
  const nombre = String(form.nombre || '').trim();
  if (!nombre) errores.push('Escribí el nombre del producto.');
  if (nombre.length > 200) errores.push('El nombre admite hasta 200 caracteres.');
  if (!TIPOS_RAPIDOS.some(t => t.id === form.tipo)) errores.push('Elegí el tipo de producto.');

  if (form.tipo !== 'unidad') {
    if (!positivo(form.contenido)) errores.push('Indicá cuánto trae cada envase.');
    else if (form.tipo === 'pack' && !(Number.isInteger(num(form.contenido)) && num(form.contenido) >= 2)) errores.push('Un pack debe traer 2 o más unidades enteras.');
    else if (num(form.contenido) > 10000) errores.push('El contenido del envase es demasiado grande.');
  }

  if (!positivo(form.costoEnvase)) errores.push('Ingresá el costo de compra.');

  if (modo === 'catalogo') {
    if (!entero(form.envases || 0)) errores.push('La cantidad de envases debe ser un número entero.');
    if (num(form.envases || 0) > 10000) errores.push('Se pueden cargar hasta 10.000 envases por vez.');
    const abierto = num(form.abierto || 0);
    if (!(abierto >= 0)) errores.push('El contenido abierto no puede ser negativo.');
    if (form.tipo !== 'unidad' && abierto > 0) {
      if (abierto >= num(form.contenido)) errores.push('El contenido abierto debe ser menor que un envase completo.');
      if (form.tipo === 'pack' && !Number.isInteger(abierto)) errores.push('Las unidades sueltas deben ser enteras.');
    }
    if (form.stockMinimo !== '' && form.stockMinimo !== undefined && !(num(form.stockMinimo) >= 0)) errores.push('El stock mínimo no puede ser negativo.');
  }

  const activas = presentacionesCalculadas.filter(p => p.activa);
  if (!activas.length) errores.push('Elegí al menos una forma de venta.');
  // En el remito el stock ingresa por la presentación de compra: debe quedar activa.
  if (modo === 'remito' && form.tipo !== 'unidad') {
    const compra = presentacionesCalculadas.find(p => p.clave === 'envase');
    if (!compra?.activa) errores.push('Activá la presentación del envase completo: es la que compraste en el remito.');
  }
  for (const p of presentacionesCalculadas) {
    // El servidor exige precio positivo en todas las presentaciones del alta.
    if (!positivo(p.precioFinal)) errores.push(`Falta un precio válido para "${p.nombre}".`);
  }

  if (duplicados.porCodigo.length) errores.push(`El código de barras ya pertenece a "${duplicados.porCodigo[0].nombre}".`);
  if (duplicados.porNombre.length && !form.confirmarDuplicado) {
    errores.push(`Ya existe un producto llamado "${duplicados.porNombre[0].nombre}". Revisá si es el mismo o confirmá que es otro.`);
  }
  return errores;
}

const UNIDAD_BASE = { liquido: 'litro', bolsa: 'kg', pack: 'unidad', unidad: 'unidad', metro: 'metro' };

/** Stock total que se registra: envases × contenido + abierto. */
export function stockInicial(form) {
  if (form.tipo === 'unidad') return num(form.envases || 0);
  return Math.round((num(form.envases || 0) * num(form.contenido) + num(form.abierto || 0)) * 1000) / 1000;
}

/** Cuerpo exacto para POST /productos (mismo contrato que el formulario completo). */
export function cuerpoProducto(form, presentacionesCalculadas) {
  const tipo = form.tipo;
  const fraccionado = esFraccionado(tipo);
  const contenido = tipo === 'unidad' ? 1 : num(form.contenido);
  const abierto = num(form.abierto || 0);
  const base = presentacionesCalculadas.find(p => p.esBase);

  return {
    nombre: String(form.nombre).trim(),
    codigo: String(form.codigo || '').trim() || undefined,
    marca: String(form.marca || '').trim(),
    categoria: String(form.categoria || '').trim() || 'General',
    ...(form.proveedorId ? { proveedorId: Number(form.proveedorId) } : {}),
    tipoComercial: tipo,
    unidadBase: UNIDAD_BASE[tipo],
    contenidoEnvase: contenido,
    controlEnvases: fraccionado,
    permiteDecimal: fraccionado,
    cantidadComprada: String(num(form.envases || 0)),
    envasesAbiertos: abierto > 0 && tipo !== 'unidad' ? [String(abierto)] : [],
    costoCompra: String(form.costoEnvase).replace(',', '.'),
    stockMinimo: String(num(form.stockMinimo || 0)),
    precioVenta: base?.precioFinal,
    modoCalculoPrecio: 'manual',
    presentaciones: presentacionesCalculadas.map(p => ({
      nombre: p.nombre,
      factor: p.factor,
      precioVenta: String(p.precioFinal),
      permiteDecimal: !!p.permiteDecimal,
      requiereCerrado: !!p.requiereCerrado,
      activo: !!p.activa,
      modoPrecio: 'manual',
      porcentajeRecargo: p.precioManual !== undefined && p.precioManual !== '' ? null : p.margen,
      redondeoPrecio: p.redondeo,
      codigo: p.esBase ? String(form.codigo || '').trim() : ''
    }))
  };
}

/**
 * Alta automática de un renglón del remito, sin formulario: las mismas decisiones que propone la
 * carga rápida al abrirse (tipo por el nombre, presentaciones habituales, márgenes del negocio,
 * redondeos) para líquidos, packs, bolsas, ferretería por metro o por unidad.
 * Devuelve { datos } listo para el remito, o { errores } si necesita que la persona lo complete.
 * dudas: lo que conviene mirar aunque se haya podido crear.
 */
export function altaAutomatica({ nombre, datosExtraidos = {}, costoEnvase, productos = [] }) {
  const detectado = detectarTipo(nombre, datosExtraidos);
  return armarAlta({ nombre, datosExtraidos, costoEnvase, productos }, detectado.tipo, detectado.contenido, detectado.envase);
}

function armarAlta({ nombre, datosExtraidos = {}, costoEnvase, productos = [] }, tipo, contenidoLeido, envaseLeido) {
  const contenido = tipo === 'unidad' ? 1 : contenidoLeido;
  const margenes = margenesAprendidos(productos, tipo);
  const calculadas = calcularPresentaciones({
    presentaciones: presentacionesBase(tipo, contenido || 1, envaseLeido),
    costoEnvase,
    contenido,
    margenes,
    redondeos: { envase: 100, suelto: 100 }
  });
  const form = {
    nombre: String(nombre || '').trim(), codigo: '', marca: '', categoria: '', proveedorId: '',
    tipo, contenido, costoEnvase, envases: '', abierto: '', stockMinimo: '', confirmarDuplicado: false
  };
  const errores = validarAlta(form, calculadas, { modo: 'remito', duplicados: buscarDuplicados(productos, form.nombre, '') });
  if (errores.length) return { errores };

  const dudas = [];
  // La IA avisó que el precio puede ser por litro o por kilo ("por mayor" suelto): confirmar el envase.
  if (/litro|kilo|\bkg\b/i.test(String(datosExtraidos.advertencias || '')) || (tipo === 'unidad' && ['litro', 'kg'].includes(datosExtraidos.precioPor))) {
    dudas.push('la IA no está segura si el precio es por envase, por litro o por kilo');
  }
  return { datos: datosRemito(form, calculadas), tipo, dudas };
}

// Compra y venta suelta por litro o kilo ("Suavizante por mayor": 200 × $550 son 200 L), sin envase
// cerrado: la presentación de compra es el litro/kilo y en líquidos también se vende el medio litro.
function altaGranel({ nombre, costoEnvase, productos = [] }, tipo) {
  const calculadas = calcularPresentaciones({
    presentaciones: presentacionesBase(tipo, 1).filter(p => p.clave !== 'envase' && p.factor <= 1),
    costoEnvase,
    contenido: 1,
    margenes: margenesAprendidos(productos, tipo),
    redondeos: { envase: 100, suelto: 100 }
  });
  const form = {
    nombre: String(nombre || '').trim(), codigo: '', marca: '', categoria: '', proveedorId: '',
    tipo, contenido: 1, costoEnvase, envases: '', abierto: '', stockMinimo: '', confirmarDuplicado: false
  };
  // Modo catálogo: no exige envase completo (acá no hay); stock y costo llegan con el remito.
  const errores = validarAlta(form, calculadas, { duplicados: buscarDuplicados(productos, form.nombre, '') });
  if (errores.length) return { errores };
  return {
    datos: { ...datosRemito(form, calculadas), controlEnvases: false, presentacionCompraIndex: calculadas.findIndex(p => p.esBase) },
    tipo,
    dudas: []
  };
}

/**
 * Alta con la unidad elegida por la persona ('liquido', 'bolsa' o 'unidad').
 * - Litros / kilos: si el nombre trae un envase mayor ("Bidón 5 L") se respeta; si no ("por mayor",
 *   "X 1 L") se compra y vende suelto a granel.
 * - Unidad: se vende por unidad aunque el nombre diga litros o kilos ("Jugo 1 L", "Arroz 1 kg").
 * respetarNombre (carga de todo el remito): una medida que el nombre deja clara manda, para no romper
 * remitos mezclados: packs, rollos, envases mayores y, en un remito de líquidos, lo que diga "por kg".
 */
export function altaConUnidad({ nombre, datosExtraidos = {}, costoEnvase, productos = [], tipo, respetarNombre = false }) {
  const args = { nombre, datosExtraidos, costoEnvase, productos };
  // Elección manual: se respeta el envase que dice el nombre aunque sea chico ("por kilo" en fideos 500 g = bolsa 0,5 kg).
  const detectado = leerTipo(nombre, datosExtraidos);
  const conEnvase = detectado.tipo !== 'unidad' && num(detectado.contenido) > 1;
  let elegido = tipo;
  if (respetarNombre) {
    if (detectado.tipo === 'pack' || detectado.tipo === 'metro' || conEnvase) return altaAutomatica(args);
    if (tipo !== 'unidad' && FRACCIONADOS.includes(detectado.tipo)) elegido = detectado.tipo;
    // "Bicarbonato por kg", "Cloro x litro": la unidad dicha sin cantidad también manda.
    else if (tipo !== 'unidad' && /\b(?:x|por)\s*(?:kg|kgs|kilos?)\b/i.test(nombre)) elegido = 'bolsa';
    else if (tipo !== 'unidad' && /\b(?:x|por)\s*(?:l|lt|lts|litros?)\b/i.test(nombre)) elegido = 'liquido';
  }
  if (elegido === 'unidad') return armarAlta(args, 'unidad', 1, 'unidad');
  if (detectado.tipo === elegido && conEnvase) return armarAlta(args, elegido, detectado.contenido, detectado.envase);
  return altaGranel(args, elegido);
}

/**
 * Datos para crear el producto al confirmar un remito (sin stock: ingresa con el remito).
 * Mismo contrato que usaba RemitoNuevoRapido, con la presentación de compra indicada.
 */
export function datosRemito(form, presentacionesCalculadas) {
  // En el remito el código de barras se aprueba en su propia columna (con control de duplicados):
  // no se repite acá para no registrarlo dos veces.
  const cuerpo = cuerpoProducto({ ...form, codigo: '', envases: 0, abierto: 0 }, presentacionesCalculadas);
  const indiceCompra = form.tipo === 'unidad'
    ? 0
    : presentacionesCalculadas.findIndex(p => p.clave === 'envase');
  return {
    nombre: cuerpo.nombre,
    tipoComercial: cuerpo.tipoComercial,
    unidadBase: cuerpo.unidadBase,
    contenidoEnvase: cuerpo.contenidoEnvase,
    controlEnvases: cuerpo.controlEnvases,
    permiteDecimal: cuerpo.permiteDecimal,
    presentaciones: cuerpo.presentaciones,
    precioVenta: cuerpo.precioVenta,
    modoCalculoPrecio: 'manual',
    presentacionCompraIndex: Math.max(0, indiceCompra)
  };
}
