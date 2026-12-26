/**
 * Servicio para cálculos de precios y redondeos comerciales.
 * Distingue explícitamente entre:
 * - Recargo sobre costo: costo * (1 + recargo / 100)
 * - Margen bruto deseado: costo / (1 - margen / 100)
 * - Aumento/disminución de precio de venta: precioActual * (1 ± porcentaje / 100)
 */

const aplicarRedondeo = (valor, multiplo = 0, direccion = "cercano") => {
  const numero = Number(valor || 0);
  const factor = Number(multiplo || 0);

  if (factor <= 0) {
    // Sin redondeo comercial: redondear a 2 decimales estándar
    return Math.round((numero + Number.EPSILON) * 100) / 100;
  }

  let cociente;
  if (direccion === "arriba") {
    cociente = Math.ceil(numero / factor);
  } else if (direccion === "abajo") {
    cociente = Math.floor(numero / factor);
  } else {
    // Al más cercano
    cociente = Math.round(numero / factor);
  }

  return cociente * factor;
};

const calcularPrecioDesdeCosto = (costo, modo = "recargo", porcentaje = 0, multiplo = 0, direccion = "cercano") => {
  const c = Number(costo || 0);
  const p = Number(porcentaje || 0);
  let precioSinRedondear = 0;

  if (modo === "recargo") {
    // Ejemplo: Costo 10.000, Recargo 40% -> 14.000
    precioSinRedondear = c * (1 + p / 100);
  } else if (modo === "margen") {
    // Ejemplo: Costo 10.000, Margen bruto 40% -> 10.000 / 0.6 = 16.666,67
    if (p >= 100) {
      throw new Error("El margen bruto no puede ser igual o superior al 100%");
    }
    precioSinRedondear = c / (1 - p / 100);
  } else {
    precioSinRedondear = c;
  }

  return aplicarRedondeo(precioSinRedondear, multiplo, direccion);
};

const calcularModificacionPrecioExistente = (precioActual, tipo = "aumentar_porcentaje", porcentaje = 0, multiplo = 0, direccion = "cercano") => {
  const pActual = Number(precioActual || 0);
  const p = Number(porcentaje || 0);
  let nuevoPrecio = pActual;

  if (tipo === "aumentar_porcentaje") {
    // Ejemplo: 10.000 + 20% -> 12.000
    nuevoPrecio = pActual * (1 + p / 100);
  } else if (tipo === "disminuir_porcentaje") {
    nuevoPrecio = pActual * (1 - p / 100);
  }

  return aplicarRedondeo(nuevoPrecio, multiplo, direccion);
};

module.exports = {
  aplicarRedondeo,
  calcularPrecioDesdeCosto,
  calcularModificacionPrecioExistente
};
