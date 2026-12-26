const D=require('./cantidadesService');

/**
 * Aplica promociones combo sobre las líneas ya cotizadas de una venta.
 * Ej.: "5 kg de Agrocan + 5 kg de X + 1 arroz = $11.000".
 *
 * Reglas:
 * - Se cuentan combos completos (por cantidad en la presentación indicada); lo que sobra va a precio normal.
 * - Las promociones no se acumulan: si las líneas involucradas ya tienen una promoción por línea
 *   que ahorra más, se conserva esa; si el combo ahorra más, reemplaza a esas promociones.
 * - Las líneas con precio fijado a mano no participan.
 * - Cada combo puede aplicarse varias veces; el ahorro se reparte entre sus líneas sin dejar totales negativos.
 *
 * items: líneas de calcular() con {producto, presentacion, cantidad, precio:{normal,total,descuento,promocion,manual}}
 * combos: promociones tipo "combo" activas y compatibles con el medio de pago.
 * itemsPorCombo: Map promocionId → [{productoId, presentacionId, cantidad}]
 * Devuelve [{promocion, veces, ahorro}] (ahorro en centavos BigInt).
 */
function aplicarCombos(items, combos, itemsPorCombo) {
  const lineas = new Map();
  for (const item of items) {
    if (item.precio.manual) continue;
    lineas.set(`${item.producto.id}:${item.presentacion.id}`, { item, restante: D.quantity(item.cantidad), enCombo: false });
  }

  const evaluados = [];
  for (const combo of combos) {
    const requisitos = itemsPorCombo.get(combo.id) || [];
    if (requisitos.length < 2 || combo.precioFijo === null || combo.precioFijo === undefined) continue;
    let valorUno = 0n, completo = true;
    const partes = [];
    for (const r of requisitos) {
      const linea = lineas.get(`${r.productoId}:${r.presentacionId}`);
      if (!linea) { completo = false; break; }
      const valor = D.totalPrecio(linea.item.presentacion.precioVenta, r.cantidad);
      partes.push({ linea, cantidad: D.quantity(r.cantidad), valor });
      valorUno += valor;
    }
    if (!completo) continue;
    const ahorroUno = valorUno - D.money(combo.precioFijo);
    if (ahorroUno <= 0n) continue;
    evaluados.push({ combo, partes, valorUno, ahorroUno });
  }

  // Primero los combos que más ahorran por unidad.
  evaluados.sort((a, b) => (b.ahorroUno > a.ahorroUno ? 1 : b.ahorroUno < a.ahorroUno ? -1 : 0));

  const aplicados = [];
  for (const e of evaluados) {
    let veces = null;
    for (const p of e.partes) {
      const posibles = p.linea.restante / p.cantidad;
      veces = veces === null || posibles < veces ? posibles : veces;
    }
    if (!veces) continue;
    const ahorro = veces * e.ahorroUno;

    // Sin acumular: comparar con las promociones por línea que se perderían.
    const conPromoLineal = e.partes.filter(p => !p.linea.enCombo && p.linea.item.precio.promocion);
    const descuentoLineal = conPromoLineal.reduce((s, p) => s + p.linea.item.precio.descuento, 0n);
    if (descuentoLineal >= ahorro) continue;
    for (const p of conPromoLineal) {
      const precio = p.linea.item.precio;
      precio.total = precio.normal;
      precio.descuento = 0n;
      precio.promocion = null;
    }

    // Repartir el ahorro proporcionalmente al valor de cada parte; la última absorbe el redondeo.
    let repartido = 0n;
    e.partes.forEach((p, i) => {
      const parte = i === e.partes.length - 1 ? ahorro - repartido : (ahorro * p.valor) / e.valorUno;
      repartido += parte;
      const precio = p.linea.item.precio;
      precio.total -= parte;
      precio.descuento += parte;
      if (!precio.promocion) precio.promocion = e.combo;
      precio.combos = [...(precio.combos || []), e.combo.nombre];
      p.linea.restante -= veces * p.cantidad;
      p.linea.enCombo = true;
    });
    aplicados.push({ promocion: e.combo, veces: Number(veces), ahorro });
  }
  return aplicados;
}

module.exports = { aplicarCombos };
