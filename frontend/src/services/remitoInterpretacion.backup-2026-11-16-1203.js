// Interpretación local de renglones de remitos: coincidencias con el catálogo,
// unidades de compra y códigos de barras.
// Solo sugiere y advierte. Nunca confirma asociaciones ni modifica inventario:
// el dueño confirma y el backend valida y ejecuta.

const EQUIVALENCIAS = {
  adul: 'adulto', adult: 'adulto', adultos: 'adulto',
  cach: 'cachorro', cachorros: 'cachorro',
  perros: 'perro', gatos: 'gato', gatitos: 'gatito',
  peq: 'pequeno', gde: 'grande', gdes: 'grande', mord: 'mordida',
  kilo: 'kg', kilos: 'kg', kgs: 'kg', kilogramos: 'kg',
  gr: 'g', grs: 'g', gramos: 'g',
  lt: 'litro', lts: 'litro', litros: 'litro', l: 'litro', cc: 'ml',
  un: 'unidad', u: 'unidad', ud: 'unidad', uds: 'unidad', unidades: 'unidad',
  bolsas: 'bolsa', cajas: 'caja', packs: 'pack', paquetes: 'paquete',
  bidones: 'bidon', tambores: 'tambor'
};

// Palabras que describen envase o medida, no la identidad del producto.
const GENERICOS = new Set([
  'kg', 'g', 'litro', 'ml', 'unidad', 'x', 'de', 'con', 'para', 'sin', 'por',
  'la', 'el', 'los', 'las', 'y', 'en', 'bolsa', 'pack', 'caja', 'bulto',
  'fardo', 'display', 'tambor', 'bidon', 'balde', 'botella', 'paquete',
  'completa', 'completo', 'alimento', 'balanceado'
]);

const ESPECIES = [
  ['gato', ['gato', 'gatito', 'felino']],
  ['perro', ['perro', 'canino', 'cachorro']],
  ['conejo', ['conejo']],
  ['caballo', ['caballo', 'equino']],
  ['cerdo', ['cerdo', 'porcino']],
  ['ave', ['gallina', 'pollo', 'ave', 'aves']]
];

const VARIANTES = ['adulto', 'cachorro', 'gatito', 'senior', 'pequeno', 'grande', 'light'];

export const normalizar = valor =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Abreviaturas de los remitos: "D.ANCLAS" = Dos Anclas, "T.RECART" = T… Recart, "S. LUIS" = San Luis.
// La inicial queda como "d." y coincide con una palabra que empieza con esa letra, si la siguiente también coincide.
// Letras sueltas que no son iniciales: "x 6", "y", "o", unidades ("250 g", "1 l", "5 k", "2 m").
const NO_INICIALES = new Set(['x', 'y', 'o', 'e', 'a', 'g', 'l', 'u', 'k', 'm']);
const separarAbreviatura = t => {
  const m = t.match(/^([a-z]{1,2})\.([a-z].*)$/);
  return m ? [`${m[1]}.`, ...separarAbreviatura(m[2])] : [t];
};
const tokens = valor =>
  normalizar(valor)
    .split(' ')
    .filter(Boolean)
    .flatMap(separarAbreviatura)
    .map(t => EQUIVALENCIAS[t] || t)
    .map(t => (/^[a-z]$/.test(t) && !NO_INICIALES.has(t) ? `${t}.` : t));

const esNumero = t => /^\d+(?:\.\d+)?$/.test(t);

// Cada nombre del catálogo se compara contra todos los renglones: se cachea su tokenización.
const cacheIdentidad = new Map();

function identidad(valor) {
  const clave = String(valor ?? '');
  if (cacheIdentidad.has(clave)) return cacheIdentidad.get(clave);
  const resultado = tokens(clave).filter(t => t.length >= 2 && !esNumero(t) && !GENERICOS.has(t));
  if (cacheIdentidad.size > 20000) cacheIdentidad.clear();
  cacheIdentidad.set(clave, resultado);
  return resultado;
}

function especieDe(lista) {
  const set = new Set(lista);
  for (const [especie, palabras] of ESPECIES) {
    // "cachorro" solo indica perro si no aparece otra especie.
    if (palabras.some(p => set.has(p)) && !(especie === 'perro' && set.has('gato'))) return especie;
  }
  return null;
}

// Tipo de producto de almacén, bebidas, limpieza y perfumería (comercios generales, 16/11/2026):
// "TE TARAGUI" no es "YERBA TARAGUI" aunque compartan la marca. Solo cuenta si los dos nombres lo dicen.
const TIPOS_PRODUCTO = [
  ['yerba', ['yerba']], ['te', ['te', 'saquitos']], ['cafe', ['cafe']], ['mate cocido', ['cocido']],
  ['azucar', ['azucar', 'edulcorante']], ['harina', ['harina']], ['arroz', ['arroz']], ['fideos', ['fideo', 'fideos', 'tallarines', 'spaghetti', 'tirabuzon', 'mostachol']],
  ['aceite', ['aceite']], ['vinagre', ['vinagre']], ['leche', ['leche']], ['galletitas', ['galletitas', 'galletas', 'galletita']],
  ['mermelada', ['mermelada']], ['arvejas', ['arvejas']], ['lentejas', ['lentejas']], ['porotos', ['porotos']],
  ['pure de tomate', ['pure']], ['mayonesa', ['mayonesa']], ['ketchup', ['ketchup']], ['mostaza', ['mostaza']],
  ['gaseosa', ['gaseosa']], ['cerveza', ['cerveza']], ['vino', ['vino']], ['jugo', ['jugo']],
  ['lavandina', ['lavandina', 'cloro']], ['detergente', ['detergente', 'lavavajillas']], ['suavizante', ['suavizante']],
  ['jabon', ['jabon']], ['shampoo', ['shampoo', 'champu']], ['acondicionador', ['acondicionador', 'enjuague']],
  ['desodorante', ['desodorante', 'antitranspirante']], ['panales', ['panal', 'panales']], ['toallitas', ['toallitas', 'toallas']],
  ['papel higienico', ['higienico']], ['servilletas', ['servilletas']], ['rollo cocina', ['rollo']]
];

function tipoProductoDe(lista) {
  const set = new Set(lista);
  for (const [tipo, palabras] of TIPOS_PRODUCTO) if (palabras.some(p => set.has(p))) return tipo;
  return null;
}

// Similitud de bigramas (Dice) para errores de tipeo: "nutricar" / "nutricare".
function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pares = s => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const par = s.slice(i, i + 2);
      m.set(par, (m.get(par) || 0) + 1);
    }
    return m;
  };
  const pa = pares(a), pb = pares(b);
  let comunes = 0;
  for (const [par, n] of pa) comunes += Math.min(n, pb.get(par) || 0);
  return (2 * comunes) / (a.length + b.length - 2);
}

function tokenParecido(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return a.length >= 5 && b.length >= 5 && dice(a, b) >= 0.75;
}

// Marca cada palabra de "a" que tiene equivalente en "b",
// incluyendo palabras escritas juntas o separadas ("agro can" / "agrocan").
// Para palabras unidas no alcanza un prefijo: "adulto"+"mix" no es "adulto".
const casiIguales = (a, b) =>
  a === b ||
  (a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 2 && dice(a, b) >= 0.85);

function marcarCoincidencias(a, b) {
  const marcadas = new Array(a.length).fill(false);
  const juntasB = b.slice(0, -1).map((t, i) => t + b[i + 1]);

  a.forEach((t, i) => {
    if (b.some(o => tokenParecido(t, o)) || juntasB.some(o => casiIguales(t, o))) marcadas[i] = true;
  });

  for (let i = 0; i < a.length - 1; i++) {
    const junta = a[i] + a[i + 1];
    if (b.some(o => casiIguales(junta, o))) marcadas[i] = marcadas[i + 1] = true;
  }

  // Iniciales: "d." + "anclas" coincide con "dos" + "anclas" (y al revés), siempre con la palabra siguiente igual.
  const esInicial = t => /^[a-z]{1,2}\.$/.test(t);
  a.forEach((t, i) => {
    if (marcadas[i] || i + 1 >= a.length) return;
    for (let j = 0; j < b.length - 1; j++) {
      const o = b[j];
      const inicialCoincide = esInicial(t)
        ? !esInicial(o) && o.startsWith(t.slice(0, -1))
        : esInicial(o) && t.startsWith(o.slice(0, -1));
      if (inicialCoincide && tokenParecido(a[i + 1], b[j + 1])) { marcadas[i] = true; break; }
    }
  });
  return marcadas;
}

/**
 * Puntuación 0-100 entre la descripción del remito y un nombre del catálogo.
 * Devuelve null cuando hay especies o variantes incompatibles.
 */
export function similitudNombres(textoRemito, textoCatalogo) {
  const a = identidad(textoRemito);
  const b = identidad(textoCatalogo);
  if (!a.length || !b.length) return { puntos: 0, coincidencias: [], diferencias: [] };

  const especieA = especieDe(a), especieB = especieDe(b);
  if (especieA && especieB && especieA !== especieB) return null;
  const tipoA = tipoProductoDe(a), tipoB = tipoProductoDe(b);
  if (tipoA && tipoB && tipoA !== tipoB) return null;

  const varA = VARIANTES.filter(v => a.includes(v));
  const varB = VARIANTES.filter(v => b.includes(v));
  const diferencias = [];
  if (varA.length && varB.length && !varA.some(v => varB.includes(v))) return null;
  for (const v of varA) if (!varB.includes(v)) diferencias.push(`Variante "${v}" no figura en el catálogo`);

  const ma = marcarCoincidencias(a, b), mb = marcarCoincidencias(b, a);
  const na = ma.filter(Boolean).length, nb = mb.filter(Boolean).length;

  // La especie escrita solo en el remito no penaliza: muchos catálogos la omiten.
  const neutrasA = a.filter((t, i) => !ma[i] && especieB === null && especieDe([t])).length;
  const totalA = a.length - neutrasA;
  if (!totalA) return { puntos: 0, coincidencias: [], diferencias };

  const puntos = Math.round(((na + nb) / (totalA + b.length)) * 100) - diferencias.length * 10;
  return {
    puntos: Math.max(0, Math.min(100, puntos)),
    coincidencias: a.filter((_, i) => ma[i]),
    diferencias
  };
}

// ---------- Unidades ----------

const UNIDADES_MEDIDA = '(?:kg|kgs|kilos?|kilogramos?|g|gr|grs|gramos?|l|lt|lts|litros?|ml|cc)';

/** Contenido físico por envase: { valor, unidad: 'kg' | 'litro' } */
export function contenidoDe(texto) {
  const t = normalizar(texto);
  const m = t.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIDADES_MEDIDA}\\b`));
  if (!m) return null;
  let valor = Number(m[1]);
  const u = m[0].replace(m[1], '').trim();
  if (!(valor > 0)) return null;
  if (/^(g|gr|grs|gramos?)$/.test(u)) return { valor: valor / 1000, unidad: 'kg' };
  if (/^(ml|cc)$/.test(u)) return { valor: valor / 1000, unidad: 'litro' };
  if (/^(kg|kgs|kilos?|kilogramos?)$/.test(u)) return { valor, unidad: 'kg' };
  return { valor, unidad: 'litro' };
}

/** Unidades por pack o caja: "x12", "pack de 12", "caja 24 paquetes", "12 u". */
export function unidadesPorEnvaseDe(texto) {
  const t = normalizar(texto);
  const sinMedida = `(?!\\s*(?:\\.\\d|${UNIDADES_MEDIDA}\\b))`;
  const patrones = [
    new RegExp(`\\b(?:pack|caja|bulto|fardo|display|bolson|blister)\\s+(?:de\\s+|x\\s+)?(\\d+)\\b${sinMedida}`),
    new RegExp(`\\bx\\s+(\\d+)\\b${sinMedida}`),
    /\b(\d+)\s+(?:u|un|uds?|unidades?|paquetes?|sobres?|latas?|botellas?|rollos?)\b/
  ];
  for (const p of patrones) {
    const m = t.match(p);
    if (m && Number(m[1]) > 1) return Number(m[1]);
  }
  return null;
}

const ENVASES = [
  ['tambor', /\btambor(es)?\b/], ['bidon', /\bbidon(es)?\b/], ['balde', /\bbaldes?\b/],
  ['bolsa', /\bbolsas?\b/], ['caja', /\bcajas?\b/], ['pack', /\bpacks?\b/],
  ['bulto', /\bbultos?\b/], ['fardo', /\bfardos?\b/], ['display', /\bdisplays?\b/],
  ['botella', /\bbotellas?\b/], ['paquete', /\bpaquetes?\b/]
];

export function envaseDe(texto) {
  const t = normalizar(texto);
  for (const [nombre, patron] of ENVASES) if (patron.test(t)) return nombre;
  return null;
}

const plural = (n, palabra) => {
  if (Number(n) === 1) return palabra;
  return /[aeiou]$/.test(palabra) ? `${palabra}s` : `${palabra}es`;
};

/**
 * Lectura del renglón sin asociar: qué envase, cuánto contiene y de qué tipo
 * comercial parece ser. Los valores null significan "sin evidencia suficiente".
 */
export function interpretarRenglon(detalle = {}) {
  const datos = detalle.datosExtraidos || {};
  const texto = [detalle.descripcionOriginal, datos.descripcion, datos.contenido, datos.unidad]
    .filter(Boolean).join(' ');

  // Primero lo que leyó la IA (remitos nuevos); si falta, se deduce del texto.
  const unidadesIA = Number.isInteger(datos.unidadesPorEnvase) && datos.unidadesPorEnvase > 1
    ? datos.unidadesPorEnvase
    : null;
  // sinPack: el dueño dijo que lo compró por unidad (carga rápida, 16/11/2026): el "x10" o el UxB es solo un dato.
  const unidades = datos.sinPack ? null : (unidadesIA || unidadesPorEnvaseDe(texto));
  const contenido = contenidoDe([datos.contenido, detalle.descripcionOriginal || datos.descripcion].filter(Boolean).join(' '));
  let envase = envaseDe(datos.envase) || envaseDe(texto);

  let tipo = null;
  if (unidades) tipo = 'pack';
  else if (contenido?.unidad === 'litro') tipo = 'liquido';
  else if (contenido?.unidad === 'kg') tipo = 'bolsa';
  else if (!envase) tipo = 'unidad';

  if (!envase) {
    envase = tipo === 'pack' ? 'pack' : tipo === 'liquido' ? 'envase' : tipo === 'bolsa' ? 'bolsa' : 'unidad';
  }

  const precioPor = ['envase', 'unidad', 'kg', 'litro'].includes(datos.precioPor) ? datos.precioPor : null;

  return { texto, envase, contenido, unidadesPorEnvase: unidades, tipo, precioPor, sinPack: !!datos.sinPack };
}

const numeroValido = v => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const redondear3 = n => Math.round(n * 1000) / 1000;

const unidadProducto = p => normalizar(p?.unidadBase || p?.unidadVenta || 'unidad').replace(/^(l|lt|lts|litros?)$/, 'litro').replace(/^(kilos?|kgs?)$/, 'kg');

/** Presentación del producto que corresponde al envase leído en el remito. */
export function sugerirPresentacion(producto, lectura) {
  const activas = (producto?.presentaciones || []).filter(pr => pr.activo !== false);
  if (!activas.length) return { presentacion: null, motivo: 'El producto no tiene presentaciones activas.' };

  const unidad = unidadProducto(producto);
  let buscado = null;

  if (lectura?.unidadesPorEnvase && unidad === 'unidad') buscado = lectura.unidadesPorEnvase;
  else if (lectura?.contenido && lectura.contenido.unidad === unidad) buscado = lectura.contenido.valor;
  else if (lectura?.tipo === 'unidad' && unidad === 'unidad') buscado = 1;
  else if (lectura?.sinPack && unidad === 'unidad') buscado = 1; // comprado suelto: "1 unidad"

  if (buscado === null) {
    return activas.length === 1
      ? { presentacion: activas[0], motivo: 'Única presentación activa.' }
      : { presentacion: null, motivo: 'El remito no indica un contenido comparable. Elegí la presentación.' };
  }

  const iguales = activas.filter(pr => Math.abs(Number(pr.factor) - buscado) < 0.001);
  if (iguales.length === 1) return { presentacion: iguales[0], motivo: `Coincide el contenido: ${buscado} ${unidad}.` };
  if (iguales.length > 1) return { presentacion: null, motivo: `Hay ${iguales.length} presentaciones de ${buscado} ${unidad}. Elegí cuál.` };

  const existentes = activas.map(pr => `${pr.nombre} (${Number(pr.factor)} ${unidad})`).join(', ');
  return {
    presentacion: null,
    incompatible: true,
    motivo: `El remito indica ${buscado} ${unidad} y el inventario no tiene esa presentación. Existen: ${existentes}.`
  };
}

/**
 * Cuánto stock ingresa y qué hay que revisar.
 * errores: impiden validar la fila (el backend también los rechazaría).
 * advertencias: requieren atención del dueño, pero no bloquean.
 */
export function interpretarCompra({ detalle = {}, producto = null, presentacion = null, cantidad, costo }) {
  const lectura = interpretarRenglon(detalle);
  const datos = detalle.datosExtraidos || {};
  const q = numeroValido(cantidad ?? detalle.revision?.cantidad);
  const c = numeroValido(costo ?? detalle.revision?.costoCompra);
  const errores = [];
  const advertencias = [];

  let factor = null;
  let unidadBase = null;
  let envase = lectura.envase;

  if (producto && presentacion) {
    factor = numeroValido(presentacion.factor);
    unidadBase = producto.unidadBase || producto.unidadVenta || 'unidad';
    envase = presentacion.nombre;
    const unidad = unidadProducto(producto);

    if (lectura.contenido && lectura.contenido.unidad === unidad && factor > 0 &&
        Math.abs(lectura.contenido.valor - factor) > 0.001) {
      // Si es un pack, el contenido leído puede ser el de cada unidad interna.
      if (!(lectura.unidadesPorEnvase && unidad === 'unidad')) {
        advertencias.push(`El remito indica ${lectura.contenido.valor} ${unidad} por envase y la presentación elegida es de ${factor} ${unidad}.`);
      }
    }
    if (lectura.unidadesPorEnvase && unidad === 'unidad' && factor > 0 && factor !== lectura.unidadesPorEnvase) {
      advertencias.push(`El remito indica packs de ${lectura.unidadesPorEnvase} unidades y la presentación elegida contiene ${factor}.`);
    }
    if (factor === 1 && ((lectura.contenido?.valor > 1 && lectura.contenido.unidad === unidad) || lectura.unidadesPorEnvase > 1)) {
      advertencias.push('El remito parece indicar envases completos, pero elegiste la unidad suelta. Revisá la presentación de compra.');
    }
    if (producto.controlEnvases && !presentacion.requiereCerrado) {
      errores.push('Este producto controla envases cerrados: el ingreso debe hacerse con la presentación de envase cerrado (bolsa, bidón, etc.).');
    }
    if (q !== null && !presentacion.permiteDecimal && !Number.isInteger(q)) {
      errores.push(`"${presentacion.nombre}" se compra en cantidades enteras.`);
    }
    if (q !== null && factor > 0 && !producto.permiteDecimal && !Number.isInteger(redondear3(q * factor))) {
      errores.push('El stock resultante debe ser entero para este producto.');
    }
  } else if (lectura.unidadesPorEnvase) {
    factor = lectura.unidadesPorEnvase;
    unidadBase = 'unidad';
  } else if (lectura.contenido) {
    factor = lectura.contenido.valor;
    unidadBase = lectura.contenido.unidad;
  } else if (lectura.tipo === 'unidad') {
    factor = 1;
    unidadBase = 'unidad';
  }

  if (q !== null && q <= 0) errores.push('La cantidad debe ser mayor que cero.');

  // La IA indicó que el precio no es por envase.
  if (lectura.precioPor && lectura.precioPor !== 'envase' && factor > 1) {
    advertencias.push(`El remito indica que el costo es por ${lectura.precioPor}, no por ${envase || 'envase'}. Ingresá el costo de la presentación de compra (costo × ${factor}).`);
  }

  // ¿El costo corresponde al envase o a otra unidad?
  const subtotal = numeroValido(datos.subtotal);
  if (q > 0 && c > 0 && subtotal > 0) {
    const esperado = q * c;
    const tolerancia = Math.max(1, subtotal * 0.02);
    if (Math.abs(esperado - subtotal) > tolerancia) {
      const porUnidadInterna = factor > 1 && Math.abs(esperado * factor - subtotal) <= tolerancia;
      advertencias.push(porUnidadInterna
        ? `El subtotal del remito (${subtotal}) indica que el costo leído es por ${unidadBase || 'unidad'} y no por envase. Confirmá el costo por presentación de compra.`
        : `Cantidad × costo (${redondear3(esperado)}) no coincide con el subtotal del remito (${subtotal}). Confirmá si el precio es por bolsa, caja, pack o unidad.`);
    }
  }

  if (!producto && !lectura.contenido && !lectura.unidadesPorEnvase && lectura.envase !== 'unidad') {
    advertencias.push('El remito no indica el contenido por envase. Confirmalo antes de ingresar.');
  }

  const stockIngresado = q !== null && factor > 0 ? redondear3(q * factor) : null;
  const confirmado = !!(producto && presentacion);

  let resumen = null;
  if (q !== null && factor > 0) {
    const nombreEnvase = confirmado ? envase : plural(q, lectura.envase || 'unidad');
    resumen = factor === 1 && (unidadBase || '').toLowerCase().startsWith('unidad')
      ? `${q} ${confirmado ? envase : plural(q, 'unidad')} = ${stockIngresado} ${plural(stockIngresado, 'unidad')}`
      : `${q} × ${nombreEnvase} de ${factor} ${unidadBase} = ${stockIngresado} ${unidadBase}`;
  }

  return {
    lectura,
    factor,
    unidadBase,
    stockIngresado,
    resumen,
    estimado: !confirmado,
    errores,
    advertencias
  };
}

// ---------- Coincidencias ----------

/**
 * Combina los candidatos del backend con una búsqueda tolerante local.
 * Un resultado por producto, con la presentación sugerida y las diferencias.
 */
export function buscarCoincidencias(detalle = {}, productos = [], candidatosBackend = []) {
  const datos = detalle.datosExtraidos || {};
  const texto = [detalle.descripcionOriginal || datos.descripcion, datos.marca, datos.variante].filter(Boolean).join(' ');
  const lectura = interpretarRenglon(detalle);
  const porProducto = new Map();

  for (const c of candidatosBackend || []) {
    const producto = productos.find(p => Number(p.id) === Number(c.productoId));
    if (!producto) continue;
    const previo = porProducto.get(producto.id);
    if (previo && previo.puntosBackend >= c.puntos) continue;
    const fuerte = (c.razones || []).some(r => /c[oó]digo de barras|previamente confirmada/i.test(r));
    porProducto.set(producto.id, {
      producto,
      presentacionId: c.presentacionId,
      puntos: Math.min(100, Math.max(0, Number(c.puntos) || 0)),
      puntosBackend: Number(c.puntos) || 0,
      fuerte,
      razones: [...(c.razones || [])],
      diferencias: [...(c.diferencias || [])],
      origen: 'catálogo'
    });
  }

  for (const producto of productos) {
    const nombre = [producto.nombre, producto.marca].filter(Boolean).join(' ');
    const sim = similitudNombres(texto, nombre);
    if (!sim || sim.puntos < 45) continue;
    const previo = porProducto.get(producto.id);
    if (previo) {
      previo.puntos = Math.max(previo.puntos, sim.puntos);
      for (const d of sim.diferencias) if (!previo.diferencias.includes(d)) previo.diferencias.push(d);
      continue;
    }
    porProducto.set(producto.id, {
      producto,
      presentacionId: null,
      puntos: sim.puntos,
      puntosBackend: 0,
      fuerte: false,
      razones: sim.coincidencias.length ? [`Nombre parecido: ${sim.coincidencias.join(', ')}`] : [],
      diferencias: [...sim.diferencias],
      origen: 'búsqueda aproximada'
    });
  }

  // Sin contenido en el remito ("DETERGENTE POR MAYOR"), todas las presentaciones empatan y ganaba la
  // primera de la lista (500 ml en vez de 1 litro). Se elige la que mejor cuadra con el precio: el costo
  // del remito contra lo que te cuesta cada presentación (costo × factor), si queda a menos del doble.
  const costoRemito = numeroValido(detalle.revision?.costoCompra ?? datos.costoUnitario);
  const porPrecio = producto => {
    const costo = Number(producto.costo);
    if (!(costoRemito > 0) || !(costo > 0)) return null;
    let mejor = null;
    for (const pr of producto.presentaciones || []) {
      const f = Number(pr.factor);
      if (pr.activo === false || !(f > 0)) continue;
      const distancia = Math.abs(Math.log(costoRemito / (costo * f)));
      if (!mejor || distancia < mejor.distancia) mejor = { pr, distancia };
    }
    return mejor && mejor.distancia < Math.log(2) ? mejor.pr : null;
  };

  const resultados = [...porProducto.values()].map(r => {
    const sugerencia = sugerirPresentacion(r.producto, lectura);
    const delServidor = r.presentacionId
      ? r.producto.presentaciones?.find(pr => Number(pr.id) === Number(r.presentacionId) && pr.activo !== false)
      : null;
    const razones = [...r.razones];
    let presentacion = sugerencia.presentacion;
    if (r.fuerte && delServidor) presentacion = delServidor; // código de barras o asociación ya confirmada
    else if (!presentacion && !sugerencia.incompatible) {
      const estimada = porPrecio(r.producto);
      if (estimada) razones.push(`Presentación ${estimada.nombre} elegida por el precio (el remito no indica contenido): revisala`);
      presentacion = estimada || delServidor || null;
    }
    const diferencias = [...r.diferencias];
    if (sugerencia.incompatible && !r.fuerte) diferencias.push(sugerencia.motivo);
    else if (!presentacion) diferencias.push(sugerencia.motivo);
    return { ...r, razones, presentacion, incompatible: !presentacion && !!sugerencia.incompatible, motivoPresentacion: sugerencia.motivo, diferencias };
  });

  // Con puntajes empatados ("YERBA PLAYADITO" 500 g, 1 kg y 2 kg sacan 100 en el servidor) primero va
  // el del mismo tamaño y después el de las mismas palabras; nunca gana uno por orden alfabético (16/11/2026).
  const mismoTamano = r => (otroTamano(r.producto, detalle) ? 0 : 1);
  const igualNombre = r => (mismasPalabras(texto, [r.producto.nombre, r.producto.marca].filter(Boolean).join(' ')) ? 1 : 0);
  return resultados
    .sort((a, b) => (b.fuerte - a.fuerte) || (mismoTamano(b) - mismoTamano(a)) || (b.puntos - a.puntos) ||
      (igualNombre(b) - igualNombre(a)) || String(a.producto.nombre).localeCompare(String(b.producto.nombre)))
    .slice(0, 6);
}

/**
 * Devuelve la coincidencia solo si es inequívoca y su presentación es compatible.
 * Ante cualquier duda devuelve null: el dueño elige manualmente.
 */
export function coincidenciaInequivoca(resultados = [], detalle = null) {
  // Un producto cuyo contenido contradice el remito no compite, pero se sigue mostrando con su advertencia.
  // Otro tamaño en el nombre (remito 500 g, producto 1 kg) tampoco compite: no puede empatar con el de 500 g.
  const [mejor, segundo] = resultados.filter(r => !r.incompatible && (r.fuerte || !otroTamano(r.producto, detalle)));
  if (!mejor || !mejor.presentacion) return null;
  if (mejor.fuerte) {
    if (segundo?.fuerte) return null;
    return mejor;
  }
  // Otro tamaño en el nombre (remito 500 g, producto 250 g): es otro producto, nunca se asocia solo.
  if (otroTamano(mejor.producto, detalle)) return null;
  // Exactamente las mismas palabras que el renglón (y el segundo no): es ese, aunque el servidor los empate.
  const textoDetalle = [detalle?.descripcionOriginal || detalle?.datosExtraidos?.descripcion, detalle?.datosExtraidos?.marca, detalle?.datosExtraidos?.variante].filter(Boolean).join(' ');
  const mismoNombre = r => !!(r && textoDetalle && mismasPalabras(textoDetalle, [r.producto.nombre, r.producto.marca].filter(Boolean).join(' ')));
  // Sin código ni asociación confirmada, el nombre se tiene que parecer de verdad: otra marca
  // ("YERBA MAROLIO" / "YERBA PLAYADITO") nunca se asocia sola aunque el servidor le dé puntaje alto.
  if (textoDetalle && (similitudNombres(textoDetalle, [mejor.producto.nombre, mejor.producto.marca].filter(Boolean).join(' '))?.puntos ?? 0) < 60) return null;
  if (mejor.puntos >= 80 && mismoNombre(mejor) && !mismoNombre(segundo)) return mejor;
  // 90% o más: se asocia sola aunque haya una diferencia menor (queda "Preseleccionado: verificá").
  if (mejor.puntos >= 90 && (!segundo || mejor.puntos - segundo.puntos >= 5)) return mejor;
  if (mejor.puntos < 80 || mejor.diferencias.length) return null;
  if (segundo && mejor.puntos - segundo.puntos < 20) return null;
  return mejor;
}

/**
 * ¿Los dos nombres tienen las mismas palabras? (sin importar orden, mayúsculas, acentos ni "gr"/"g").
 * "ARVEJAS MAROLIO 340 gr" = "Marolio Arvejas 340 g"; "SALERO D.ANCLAS" ≠ "Salero Dos Anclas".
 */
export function mismasPalabras(a, b) {
  const conjunto = v => [...new Set(tokens(v).filter(t => !['de', 'x', 'por', 'y', 'con', 'la', 'el'].includes(t)))].sort().join(' ');
  return conjunto(a) === conjunto(b);
}

// El nombre del producto dice otro tamaño que el remito ("Agro Can 20 kg" contra "AGRO CAN 15 KG").
export function otroTamano(producto, detalle) {
  if (!producto || !detalle) return false;
  const leido = contenidoDe([detalle.descripcionOriginal, detalle.datosExtraidos?.contenido].filter(Boolean).join(' '));
  const delProducto = contenidoDe(producto.nombre || '');
  return !!(leido && delProducto && leido.unidad === delProducto.unidad && Math.abs(leido.valor - delProducto.valor) > 0.001);
}

// ---------- Códigos de barras ----------

/** Verifica el dígito de control de EAN-8, UPC-A, EAN-13 y GTIN-14. */
export function gtinValido(codigo) {
  const c = String(codigo || '').trim();
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(c)) return false;
  const digitos = c.split('').map(Number);
  const control = digitos.pop();
  const suma = digitos.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10 === control;
}

/** Índice código → { producto, presentacion } para no recorrer el catálogo en cada fila. */
export function crearIndiceCodigos(productos = []) {
  const indice = new Map();
  for (const p of productos) {
    for (const pr of p.presentaciones || []) {
      for (const x of pr.codigos || []) {
        if (x?.codigo && !indice.has(String(x.codigo))) indice.set(String(x.codigo), { producto: p, presentacion: pr });
      }
    }
  }
  for (const p of productos) {
    if (p.codigo && !indice.has(String(p.codigo))) {
      indice.set(String(p.codigo), { producto: p, presentacion: (p.presentaciones || []).find(pr => pr.esBase) || null, historico: true });
    }
  }
  return indice;
}

const duenoDelCodigo = (codigo, productos, indice) =>
  (indice || crearIndiceCodigos(productos)).get(codigo) || null;

/**
 * Estado del código de un renglón:
 * vacio | formato_invalido | conflicto | ya_registrado | nuevo
 * Solo "nuevo" y "ya_registrado" pueden aprobarse.
 */
export function analizarCodigoBarras({ codigo, productos = [], indice = null, producto = null, presentacion = null, detalle = {}, otrosRenglones = [] }) {
  const c = String(codigo || '').trim();
  const advertencias = [];
  if (!c) return { estado: 'vacio', mensaje: 'Sin código', advertencias, aprobable: false };

  if (!/^[0-9A-Za-z._-]{4,100}$/.test(c)) {
    return { estado: 'formato_invalido', mensaje: 'Formato inválido: usá solo letras, números, punto, guion o guion bajo (4 a 100 caracteres).', advertencias, aprobable: false };
  }

  const repetido = otrosRenglones.find(r => r.codigo === c);
  if (repetido) {
    return { estado: 'conflicto', mensaje: `El mismo código figura en la fila ${repetido.fila}.`, advertencias, aprobable: false };
  }

  const codigoProveedor = String(detalle.datosExtraidos?.codigoProveedor || '').trim();
  if (codigoProveedor && codigoProveedor === c) {
    advertencias.push('Coincide con el código interno del proveedor. Verificá que sea el código de barras comercial del envase.');
  }
  if (!gtinValido(c)) {
    advertencias.push('No es un EAN/UPC válido: puede ser un código interno del proveedor.');
  }

  const dueno = duenoDelCodigo(c, productos, indice);
  if (dueno) {
    const mismoProducto = producto && Number(dueno.producto.id) === Number(producto.id);
    const mismaPresentacion = mismoProducto && presentacion && dueno.presentacion &&
      Number(dueno.presentacion.id) === Number(presentacion.id);
    if (!mismaPresentacion) {
      const destino = dueno.presentacion ? `${dueno.producto.nombre} — ${dueno.presentacion.nombre}` : dueno.producto.nombre;
      return { estado: 'conflicto', mensaje: `Ya pertenece a ${destino}. No se sobrescribe.`, advertencias, aprobable: false, dueno };
    }
    return { estado: 'ya_registrado', mensaje: 'Ya está registrado en esta presentación.', advertencias, aprobable: true, dueno };
  }

  const existentes = (presentacion?.codigos || []).map(x => x.codigo).filter(Boolean);
  if (existentes.length) {
    advertencias.push(`La presentación ya tiene ${existentes.join(', ')}. Este código se agregará sin reemplazarlo.`);
  }
  return { estado: 'nuevo', mensaje: gtinValido(c) ? 'Código nuevo (EAN/UPC válido)' : 'Código nuevo', advertencias, aprobable: true };
}

// ---------- Precios ----------

/** Recargo sobre costo: (venta - costo) / costo. */
export const recargoSobreCosto = (precio, costo) =>
  Number.isFinite(precio) && Number.isFinite(costo) && costo > 0 ? ((precio - costo) / costo) * 100 : null;

/** Margen sobre venta: (venta - costo) / venta. */
export const margenSobreVenta = (precio, costo) =>
  Number.isFinite(precio) && Number.isFinite(costo) && precio > 0 ? ((precio - costo) / precio) * 100 : null;

/** Presentaciones sugeridas para un producto nuevo. Nunca se crean sin aprobación. */
export function presentacionesSugeridas(tipo, contenido) {
  const cap = Number(contenido);
  if (tipo === 'liquido') return [1, 2, 3, 5].filter(f => !(cap > 0) || f < cap);
  return [];
}
