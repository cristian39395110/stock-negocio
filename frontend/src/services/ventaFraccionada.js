// Venta fraccionada (gramos, kilos, mililitros, litros o importe).
// Aritmética entera con BigInt, igual que el backend:
// inventario con 3 decimales (gramo / mililitro) y dinero con 2 (centavo).
// Regla de redondeo: el peso se redondea a la milésima más cercana
// (1 g o 1 ml) y el importe se recalcula al centavo con ese peso,
// así lo cobrado coincide siempre con el stock descontado.

function escalado(valor, decimales) {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(texto) || texto.length > 20) return null;
  const [entero, fraccion = ''] = texto.split('.');
  const extra = fraccion.slice(decimales);
  let n = BigInt(entero) * 10n ** BigInt(decimales) + BigInt(fraccion.slice(0, decimales).padEnd(decimales, '0'));
  // Redondeo a la mitad hacia arriba de los decimales sobrantes.
  if (extra && Number(extra[0]) >= 5) n += 1n;
  return n;
}

const fijo = (n, decimales) => {
  const s = n.toString().padStart(decimales + 1, '0');
  return decimales ? `${s.slice(0, -decimales)}.${s.slice(-decimales)}` : s;
};

const redondearDivision = (a, b) => (a + b / 2n) / b;

/** Unidad física de la presentación: 'kg', 'litro' u otra (unidad, metro…). */
export function tipoUnidad(unidadBase) {
  const u = String(unidadBase || '').trim().toLowerCase();
  if (['kg', 'kgs', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(u)) return 'kg';
  if (['l', 'lt', 'lts', 'litro', 'litros'].includes(u)) return 'litro';
  return 'otra';
}

/** Unidades que se ofrecen para ingresar el peso o volumen. */
export function unidadesEntrada(unidadBase) {
  const tipo = tipoUnidad(unidadBase);
  if (tipo === 'kg') return [{ id: 'g', nombre: 'gramos', milis: 1n }, { id: 'kg', nombre: 'kilos', milis: 1000n }];
  if (tipo === 'litro') return [{ id: 'ml', nombre: 'ml', milis: 1n }, { id: 'l', nombre: 'litros', milis: 1000n }];
  return [{ id: 'u', nombre: unidadBase || 'unidades', milis: 1000n }];
}

/** Total de una línea: precio × cantidad, redondeado al centavo (igual que el backend). */
export function precioLinea(precioVenta, cantidad) {
  const precio = escalado(precioVenta, 2), q = escalado(cantidad, 3);
  if (precio === null || q === null) return null;
  return fijo(redondearDivision(precio * q, 1000n), 2);
}

function resultado(milisBase, factor, precioVenta, stock) {
  const f = escalado(factor || 1, 3);
  if (!f || f <= 0n) return { error: 'La presentación no tiene un contenido válido.' };
  if (milisBase <= 0n) return { error: 'Ingresá una cantidad mayor que cero.' };

  // Cantidad en unidades de la presentación (3 decimales) y base real descontada.
  const cantidadMilis = redondearDivision(milisBase * 1000n, f);
  if (cantidadMilis <= 0n) return { error: 'La cantidad es demasiado chica.' };
  const baseReal = redondearDivision(cantidadMilis * f, 1000n);
  const cantidad = fijo(cantidadMilis, 3);
  const total = precioLinea(precioVenta, cantidad);
  if (total === null || escalado(total, 2) <= 0n) return { error: 'El precio resultante debe ser mayor que cero.' };

  const stockMilis = escalado(stock ?? 0, 3);
  if (stockMilis !== null && baseReal > stockMilis) {
    return { error: 'Stock insuficiente.', cantidad, base: fijo(baseReal, 3), total };
  }
  return { cantidad, base: fijo(baseReal, 3), total, error: null };
}

/**
 * Por peso: el vendedor ingresa gramos/kilos (o ml/litros).
 * Devuelve { cantidad (presentación), base (unidad de inventario), total, error }.
 */
export function porPeso({ valor, unidadEntrada = 'kg', unidadBase, factor = 1, precioVenta, stock }) {
  const unidad = unidadesEntrada(unidadBase).find(u => u.id === unidadEntrada) || unidadesEntrada(unidadBase)[0];
  const v = escalado(valor, 3);
  if (v === null || v <= 0n) return { error: 'Ingresá una cantidad mayor que cero.' };
  // v está en milésimas de la unidad de entrada; se lleva a milésimas de la unidad base.
  const milisBase = redondearDivision(v * unidad.milis, 1000n);
  return resultado(milisBase, factor, precioVenta, stock);
}

/**
 * Por importe: el cliente dice cuánto quiere gastar.
 * Peso = importe ÷ precio, redondeado al gramo; el total se recalcula con ese peso.
 */
export function porImporte({ importe, factor = 1, precioVenta, stock }) {
  const dinero = escalado(importe, 2), precio = escalado(precioVenta, 2), f = escalado(factor || 1, 3);
  if (dinero === null || dinero <= 0n) return { error: 'Ingresá un importe mayor que cero.' };
  if (precio === null || precio <= 0n) return { error: 'La presentación no tiene un precio válido.' };
  // Cantidad de presentación = importe / precio; base = cantidad × factor.
  const cantidadMilis = redondearDivision(dinero * 1000n, precio);
  const milisBase = redondearDivision(cantidadMilis * f, 1000n);
  const r = resultado(milisBase, factor, precioVenta, stock);
  // Si el peso se redondeó al gramo, el importe final puede variar unos centavos.
  if (r.total) {
    const total = escalado(r.total, 2);
    const diferencia = total > dinero ? total - dinero : dinero - total;
    r.diferencia = fijo(diferencia, 2);
    r.ajustado = diferencia !== 0n;
  }
  return r;
}

/** Suma exacta de cantidades con 3 decimales: 0,4 + 0,25 = 0,650. */
export function sumarCantidades(a, b) {
  const x = escalado(a, 3), y = escalado(b, 3);
  if (x === null || y === null) return null;
  return fijo(x + y, 3);
}

/** "400 g", "1,5 kg", "750 ml", "2 L" o "3 unidades". */
export function formatoCantidad(base, unidadBase) {
  const n = Number(base);
  if (!Number.isFinite(n)) return '—';
  const tipo = tipoUnidad(unidadBase);
  const fmt = (x, max = 3) => x.toLocaleString('es-AR', { maximumFractionDigits: max });
  if (tipo === 'kg') return n < 1 ? `${fmt(Math.round(n * 1000), 0)} g` : `${fmt(n)} kg`;
  if (tipo === 'litro') return n < 1 ? `${fmt(Math.round(n * 1000), 0)} ml` : `${fmt(n)} L`;
  return `${fmt(n)} ${unidadBase || ''}`.trim();
}

/** Etiqueta del precio por unidad base: "$1.500/kg". */
export function etiquetaUnidad(unidadBase) {
  const tipo = tipoUnidad(unidadBase);
  return tipo === 'kg' ? 'kg' : tipo === 'litro' ? 'L' : (unidadBase || 'u');
}

/** Se vende suelto por peso o volumen (no por unidad ni por metro): la cantidad se carga en la ventana de peso/importe. */
export function esSuelto(producto, presentacion) {
  return presentacion?.permiteDecimal === true && tipoUnidad(producto?.unidadBase || producto?.unidadVenta) !== 'otra';
}

/** Textos de la opción suelta: "Suelto: gramos o kilos" y "el kilo". */
export function textoSuelto(producto, presentacion) {
  const litro = tipoUnidad(producto.unidadBase || producto.unidadVenta) === 'litro';
  // Si el producto tiene más de una opción suelta, se deja el nombre para distinguirlas.
  const varias = (producto.presentaciones || []).filter(pr => esSuelto(producto, pr)).length > 1;
  return {
    nombre: varias ? `Suelto: ${presentacion.nombre}` : litro ? 'Suelto: ml o litros' : 'Suelto: gramos o kilos',
    porUnidad: litro ? 'el litro' : 'el kilo',
    precio: Number(presentacion.precioVenta) / Number(presentacion.factor || 1)
  };
}
