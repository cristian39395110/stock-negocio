
const { normalizar, claveAsociacion } = require('./remitoCalculosService');

const equivalencias = {
  adul: 'adulto',
  adult: 'adulto',
  cach: 'cachorro',
  kilos: 'kg',
  kilo: 'kg',
  kilogramos: 'kg',
  kgs: 'kg',
  gr: 'g',
  gramos: 'g',
  lts: 'litro',
  litros: 'litro',
  perros: 'perro',
  gatos: 'gato',
  gatitos: 'gatito',
  cachorros: 'cachorro',
  peq: 'pequeno',
  gde: 'grande',
  gdes: 'grande',
  mord: 'mordida'
};

function tokensDe(valor) {
  // "15kg" se separa en "15 kg" para que el peso no cuente como identidad.
  return normalizar(String(valor || ''))
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean)
    .map(t => equivalencias[t] || t);
}

const genericos = new Set([
  'kg', 'g', 'litro', 'l', 'ml',
  'bolsa', 'bolsas', 'pack', 'caja',
  'unidad', 'unidades', 'completa',
  'completo', 'alimento', 'balanceado'
]);

function palabrasIdentidad(valor) {
  return new Set(
    tokensDe(valor).filter(t =>
      t.length >= 3 &&
      !genericos.has(t) &&
      !/^\d+(?:[.,]\d+)?$/.test(t)
    )
  );
}

// Similitud de bigramas para errores de tipeo ("nutricar" / "nutricare").
function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pares = s => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) || 0) + 1);
    return m;
  };
  const pa = pares(a), pb = pares(b);
  let comunes = 0;
  for (const [par, n] of pa) comunes += Math.min(n, pb.get(par) || 0);
  return (2 * comunes) / (a.length + b.length - 2);
}

function parecidas(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  return a.length >= 5 && b.length >= 5 && dice(a, b) >= 0.75;
}

/**
 * Palabras del remito con equivalente en el catálogo, incluidas las escritas
 * juntas o separadas: "agro can" coincide con "agrocan" y viceversa.
 */
// Para palabras unidas no alcanza un prefijo: "adulto"+"mix" no es "adulto".
const casiIguales = (a, b) =>
  a === b ||
  (a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 2 && dice(a, b) >= 0.85);

function palabrasCoincidentes(remito, catalogo) {
  const a = [...remito], b = [...catalogo];
  const juntasB = b.slice(0, -1).map((t, i) => t + b[i + 1]);
  const marcadas = new Set();

  for (const t of a) {
    if (b.some(o => parecidas(t, o)) || juntasB.some(o => casiIguales(t, o))) marcadas.add(t);
  }
  for (let i = 0; i < a.length - 1; i++) {
    const junta = a[i] + a[i + 1];
    if (b.some(o => casiIguales(junta, o))) {
      marcadas.add(a[i]);
      marcadas.add(a[i + 1]);
    }
  }
  return a.filter(t => marcadas.has(t));
}

function especieDe(valor) {
  const t = new Set(tokensDe(valor));

  if (t.has('gato') || t.has('gatito')) return 'gato';
  if (t.has('perro') || t.has('canino')) return 'perro';
  if (t.has('conejo')) return 'conejo';
  if (t.has('caballo') || t.has('equino')) return 'caballo';
  if (t.has('cerdo') || t.has('porcino')) return 'cerdo';
  if (t.has('gallina') || t.has('pollo')) return 'ave';

  return null;
}

function contenidoDe(valor) {
  const texto = normalizar(String(valor || ''))
    .replace(/(\d),(\d)/g, '$1.$2');

  const coincidencia = texto.match(
    /(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|g|gr|gramos|litro|litros|lts|l|ml)\b/
  );

  if (!coincidencia) return null;

  const cantidad = Number(coincidencia[1]);
  const unidad = coincidencia[2];

  if (!Number.isFinite(cantidad) || cantidad <= 0) return null;

  if (['kg', 'kgs', 'kilo', 'kilos'].includes(unidad)) {
    return { valor: cantidad, unidad: 'kg' };
  }

  if (['g', 'gr', 'gramos'].includes(unidad)) {
    return { valor: cantidad / 1000, unidad: 'kg' };
  }

  if (['litro', 'litros', 'lts', 'l'].includes(unidad)) {
    return { valor: cantidad, unidad: 'litro' };
  }

  if (unidad === 'ml') {
    return { valor: cantidad / 1000, unidad: 'litro' };
  }

  return null;
}

function contenidoPresentacion(p, pr) {
  const porNombre = contenidoDe(pr.nombre);
  if (porNombre) return porNombre;

  const factor = Number(pr.factor);
  const unidad = normalizar(
    String(p.unidadBase || p.unidadVenta || '')
  );

  if (!Number.isFinite(factor) || factor <= 0) return null;

  if (unidad === 'kg') {
    return { valor: factor, unidad: 'kg' };
  }

  if (unidad === 'litro' || unidad === 'l') {
    return { valor: factor, unidad: 'litro' };
  }

  return null;
}

function mismoContenido(a, b) {
  return (
    a &&
    b &&
    a.unidad === b.unidad &&
    Math.abs(a.valor - b.valor) < 0.001
  );
}

function candidatos(e, productos, asociaciones = []) {
  const asociados = asociaciones.filter(
    a => a.claveAsociacion === claveAsociacion(e)
  );

  // Productos con el mismo código de este proveedor (cargado a mano o aprendido de otro remito).
  // Identifica el producto, no la presentación: la presentación la decide el resto de la comparación.
  const codigoProveedor = normalizar(e.codigoProveedor);
  const porCodigoProveedor = new Set(
    codigoProveedor
      ? asociaciones
        .filter(a => normalizar(a.codigoProveedor) === codigoProveedor)
        .map(a => a.productoId)
      : []
  );

  const descripcion = [
    e.descripcion,
    e.marca,
    e.variante
  ].filter(Boolean).join(' ');

  const identidadRemito = palabrasIdentidad(descripcion);
  const especieRemito = especieDe(descripcion);

  const contenidoRemito =
    contenidoDe(e.contenido) ||
    contenidoDe(descripcion);

  const variantes = [
    'adulto', 'cachorro', 'gatito',
    'senior', 'pequeno', 'grande',
    'mordida'
  ];

  const textoRemitoSet = new Set(tokensDe(descripcion));

  const resultados = productos.flatMap(p =>
    (p.presentaciones || [])
      .filter(pr => pr.activo !== false)
      .map(pr => {
        const razones = [];
        const diferencias = [];
        let puntos = 0;

        const nombreCatalogo = [
          p.nombre,
          p.marca
        ].filter(Boolean).join(' ');

        const identidadCatalogo =
          palabrasIdentidad(nombreCatalogo);

        const especieCatalogo = especieDe(nombreCatalogo);

        // Nunca recomendar especies incompatibles.
        if (
          especieRemito &&
          especieCatalogo &&
          especieRemito !== especieCatalogo
        ) {
          return null;
        }

        const contenidoCatalogo =
          contenidoPresentacion(p, pr);

        // Si conocemos ambos contenidos, deben coincidir.
        if (
          contenidoRemito &&
          contenidoCatalogo &&
          !mismoContenido(contenidoRemito, contenidoCatalogo)
        ) {
          return null;
        }

        const coincidencias = palabrasCoincidentes(
          identidadRemito,
          identidadCatalogo
        );

        const similitud = identidadRemito.size
          ? coincidencias.length / identidadRemito.size
          : 0;

        const codigoCoincide =
          !!e.codigoBarras &&
          (
            (pr.codigos || []).some(
              c => c.codigo === e.codigoBarras
            ) ||
            (pr.esBase && p.codigo === e.codigoBarras)
          );

        const asociacionConfirmada = asociados.some(
          a =>
            a.productoId === p.id &&
            a.presentacionId === pr.id
        );
        const codigoProveedorCoincide = porCodigoProveedor.has(p.id);

        if (
          !codigoCoincide &&
          !asociacionConfirmada &&
          !codigoProveedorCoincide &&
          (
            identidadRemito.size === 0 ||
            coincidencias.length === 0 ||
            similitud < 0.5
          )
        ) {
          return null;
        }

        puntos += Math.round(similitud * 100);

        if (coincidencias.length) {
          razones.push(
            `Coinciden en nombre: ${coincidencias.join(', ')}`
          );
        }

        if (
          e.marca &&
          p.marca &&
          normalizar(e.marca).replace(/ /g, '') === normalizar(p.marca).replace(/ /g, '')
        ) {
          puntos += 30;
          razones.push('Marca coincidente');
        }

        if (codigoCoincide) {
          puntos += 1000;
          razones.push('Código de barras coincidente');
        }

        if (asociacionConfirmada) {
          puntos += 900;
          razones.push('Asociación previamente confirmada');
        }

        if (codigoProveedorCoincide) {
          puntos += 600;
          razones.push('Código del proveedor coincidente');
        }

        if (especieRemito && especieCatalogo) {
          razones.push(`Especie confirmada: ${especieRemito}`);
        } else if (especieRemito && !especieCatalogo) {
          diferencias.push(
            'La especie no figura claramente en el catálogo'
          );
        }

        if (contenidoRemito && contenidoCatalogo) {
          razones.push(
            `Contenido coincidente: ${contenidoRemito.valor} ${contenidoRemito.unidad}`
          );
        } else if (contenidoRemito && !contenidoCatalogo) {
          diferencias.push(
            'No se pudo comprobar el contenido de la presentación'
          );
        }

        const catalogoTokens = new Set(
          tokensDe(nombreCatalogo)
        );

        for (const variante of variantes) {
          if (
            textoRemitoSet.has(variante) &&
            ![...catalogoTokens].some(t => parecidas(t, variante))
          ) {
            diferencias.push(
              `Variante ${variante} diferente o no confirmada`
            );
            puntos -= 40;
          }
        }

        if (
          !codigoCoincide &&
          !asociacionConfirmada &&
          !codigoProveedorCoincide &&
          puntos < 40
        ) {
          return null;
        }

        return {
          productoId: p.id,
          presentacionId: pr.id,
          nombre: p.nombre,
          marca: p.marca,
          presentacion: pr.nombre,
          factor: pr.factor,
          unidad: p.unidadBase || p.unidadVenta,
          puntos,
          razones,
          diferencias
        };
      })
  );

  return resultados
    .filter(Boolean)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, 5);
}

module.exports = { candidatos };
