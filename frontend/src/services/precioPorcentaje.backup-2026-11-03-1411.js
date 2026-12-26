// Decimales exactos: no se usan flotantes para calcular importes.
function decimal(valor) {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(texto) || texto.length > 30) throw new Error('Ingresá un número positivo válido.');
  const [entero, fraccion = ''] = texto.split('.');
  return [BigInt(entero + fraccion), 10n ** BigInt(fraccion.length)];
}

export function calcularPrecio({ costo, divisor = 1, factor = 1, porcentaje, redondeo = 0 }) {
  const [c, cs] = decimal(costo), [d, ds] = decimal(divisor);
  const [f, fs] = decimal(factor), [p, ps] = decimal(porcentaje);
  if (!d || !f) throw new Error('El contenido debe ser mayor que cero.');
  if (![0, 10, 50, 100, 500, 1000].includes(Number(redondeo))) throw new Error('Redondeo inválido.');
  const paso = BigInt(redondeo || 0) * 100n || 1n;
  const numerador = c * ds * f * (100n * ps + p) * 100n;
  const denominador = cs * d * fs * 100n * ps * paso;
  const centavos = ((numerador + denominador / 2n) / denominador) * paso;
  if (centavos > 99999999999999n) throw new Error('El precio calculado excede el máximo permitido.');
  const texto = centavos.toString().padStart(3, '0');
  return texto.slice(0, -2) + '.' + texto.slice(-2);
}
