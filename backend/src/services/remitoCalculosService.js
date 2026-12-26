
const crypto = require('node:crypto');
const D = require('./cantidadesService');

const normalizar = v =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const hash = v =>
  crypto.createHash('sha256')
    .update(JSON.stringify(v))
    .digest('hex');

function identidad(tenant, proveedor, tipo, numero) {
  if (!proveedor || !normalizar(tipo) || !normalizar(numero)) {
    throw new Error(
      'Revisá proveedor, tipo y número completo del comprobante antes de confirmar.'
    );
  }

  if (![
    'remito',
    'factura',
    'factura a',
    'factura b',
    'factura c',
    'otro'
  ].includes(normalizar(tipo))) {
    throw new Error('Seleccioná un tipo de comprobante válido.');
  }

  return hash([
    tenant,
    proveedor,
    normalizar(tipo),
    normalizar(numero).replace(/ /g, '')
  ]);
}

const claveAsociacion = e =>
  hash([
    'codigoProveedor',
    'descripcion',
    'marca',
    'variante',
    'contenido',
    'unidad'
  ].map(k => normalizar(e[k])));

/**
 * Recargo sobre costo, no margen sobre venta.
 *
 * Ejemplo:
 * costo 20000, venta 30000 => recargo 50%.
 */
function calcularRecargo(costo, venta) {
  const c = Number(costo);
  const v = Number(venta);

  if (!Number.isFinite(c) || c <= 0) return null;
  if (!Number.isFinite(v) || v < 0) return null;

  return (v - c) / c * 100;
}

/**
 * Información comercial para mostrar al dueño.
 *
 * Si no hay costo anterior válido, no inventamos
 * el porcentaje histórico.
 */
function analizarPrecio(producto, presentacion, costoBaseCompra) {
  const factor = Number(presentacion.factor);
  const nuevoCosto = Number(costoBaseCompra) * factor;
  const precioActual = Number(presentacion.precioVenta);

  const costoAnteriorBase = Number(producto.costo);
  const tieneCostoAnterior =
    Number.isFinite(costoAnteriorBase) &&
    costoAnteriorBase > 0;

  const costoAnterior = tieneCostoAnterior
    ? costoAnteriorBase * factor
    : null;

  const recargoAnterior = tieneCostoAnterior
    ? calcularRecargo(costoAnterior, precioActual)
    : null;

  const recargoConNuevoCosto =
    calcularRecargo(nuevoCosto, precioActual);

  const recargoConfigurado =
    presentacion.porcentajeRecargo === null ||
    presentacion.porcentajeRecargo === undefined ||
    presentacion.porcentajeRecargo === ''
      ? null
      : Number(presentacion.porcentajeRecargo);

  return {
    costoAnterior,
    costoNuevo: nuevoCosto,
    precioActual,
    recargoAnterior,
    recargoConNuevoCosto,
    recargoConfigurado,
    tieneCostoAnterior,
    aumentoCosto:
      tieneCostoAnterior ? nuevoCosto - costoAnterior : null,
    variacionCosto:
      tieneCostoAnterior && costoAnterior > 0
        ? (nuevoCosto - costoAnterior) / costoAnterior * 100
        : null
  };
}

/**
 * Conserva el contrato utilizado por remitoIAService.
 *
 * Modos:
 * mantener: no modificar precio
 * anterior: conservar porcentaje configurado
 * recargo: aplicar porcentaje elegido
 * manual: aplicar importe elegido
 *
 * El porcentaje histórico calculado se podrá pasar
 * mediante modo recargo desde la revisión del remito.
 */
function precio(
  costoBase,
  presentacion,
  decision = { modo: 'mantener' }
) {
  let actual;

  try {
    actual = D.money(presentacion.precioVenta);
  } catch (e) {
    throw new Error(
      `Precio actual inválido en "${presentacion.nombre}": ` +
      `${JSON.stringify(presentacion.precioVenta)}. ${e.message}`
    );
  }
  // Costo base: 4 decimales.
  // Factor de presentación: 3 decimales.
  // Resultado normalizado a 4 decimales.
  const costo = D.round(
    D.cost(costoBase) * D.quantity(presentacion.factor),
    1000n
  );

  let nuevo = actual;
  let config = {};

  if (decision.modo !== 'mantener') {
    if (decision.aprobado !== true) {
      throw new Error(
        'Falta aprobar expresamente el cambio de precio.'
      );
    }

    if (decision.modo === 'manual') {
      try {
        nuevo = D.money(decision.valor);
      } catch (e) {
        throw new Error(
          `Precio manual inválido en "${presentacion.nombre}": ` +
          `${JSON.stringify(decision.valor)}. ${e.message}`
        );
      }
    } else if (['anterior', 'recargo'].includes(decision.modo)) {
      const porcentajeElegido =
        decision.modo === 'anterior'
          ? presentacion.porcentajeRecargo
          : decision.valor;

      if (
        porcentajeElegido === null ||
        porcentajeElegido === undefined ||
        porcentajeElegido === ''
      ) {
        throw new Error(
          'Esta presentación no tiene recargo configurado.'
        );
      }

      const porcentaje = D.money(porcentajeElegido);

      const redondeo = Number(
        decision.redondeo ??
        presentacion.redondeoPrecio ??
        0
      );

      if (![0, 10, 50, 100, 500, 1000].includes(redondeo)) {
        throw new Error('Redondeo de presentación inválido.');
      }

      const paso = BigInt(redondeo) * 100n || 1n;

      // costo: 4 decimales
      // porcentaje: 2 decimales
      // resultado: dinero con 2 decimales
      // Ejemplo: $20.000 + 50% = $30.000

      // Dirección del redondeo: 'arriba' (por defecto), 'cercano' o 'abajo'.
      const direccion = ['arriba', 'cercano', 'abajo'].includes(decision.direccion) ? decision.direccion : 'arriba';
      const numerador = costo * (10000n + porcentaje), divisor = 1000000n * paso;
      nuevo =
        (paso === 1n || direccion === 'cercano'
          ? D.round(numerador, divisor)
          : direccion === 'abajo'
            ? numerador / divisor
            : numerador / divisor + (numerador % divisor > 0n ? 1n : 0n)) * paso;

      if (decision.guardar === true) {
        config = {
          modoPrecio: 'porcentaje',
          porcentajeRecargo: D.fixed(porcentaje, 2),
          redondeoPrecio: redondeo
        };
      }
    } else {
      throw new Error('Decisión de precio inválida.');
    }
  }

  D.money(D.fixed(nuevo, 2));

  return {
    precioVenta: D.fixed(nuevo, 2),
    ...config
  };
}

/**
 * Compara el inventario anterior con la compra nueva.
 * Mantiene el costo promedio ponderado existente.
 */
function comparar(producto, presentacion, cantidad, costoCompra) {
  const factor = D.quantity(presentacion.factor);
  const q = D.quantity(cantidad);
  const base = D.multiply(cantidad, presentacion.factor);

  if (
    !q ||
    !factor ||
    (!presentacion.permiteDecimal && q % 1000n) ||
    (!producto.permiteDecimal && base % 1000n)
  ) {
    throw new Error(
      'Cantidad incompatible con la presentación.'
    );
  }

  const stock = D.quantity(producto.stock);
  const next = stock + base;

  D.quantity(D.fixed(next));

  const costo = D.round(
    D.cost(costoCompra) * 1000n,
    factor
  );

  const promedio = D.round(
    D.cost(producto.costo) * stock + costo * base,
    next
  );

  const anterior =
    Number(producto.costo) * Number(presentacion.factor);

  const nuevo = Number(costoCompra);
  const venta = Number(presentacion.precioVenta);

  const recargoAnterior =
    anterior > 0 ? calcularRecargo(anterior, venta) : null;

  const recargoCompra =
    nuevo > 0 ? calcularRecargo(nuevo, venta) : null;

  return {
    cantidadBase: D.fixed(base),
    stockActual: producto.stock,
    stockPropuesto: D.fixed(next),
    costoAnterior: anterior,
    costoNuevo: nuevo,
    costoBaseCompra: D.fixed(costo, 4),
    costoPromedioNuevo: D.fixed(promedio, 4),
    diferencia: nuevo - anterior,
    variacion: anterior
      ? (nuevo - anterior) / anterior * 100
      : null,
    recargoAnterior,
    recargoCompra,
    margenCompra: venta
      ? (venta - nuevo) / venta * 100
      : null
  };
}

module.exports = {
  normalizar,
  hash,
  identidad,
  claveAsociacion,
  precio,
  comparar,
  calcularRecargo,
  analizarPrecio
};
