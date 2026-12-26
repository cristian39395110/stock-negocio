// Control de cuentas del remito con IA, con el ticket real de productos de limpieza "por mayor"
// (02/11/2026): la línea "cantidad x precio" va arriba de cada descripción y la IA la había corrido un renglón.
const assert = require('node:assert/strict');
const V = require('../src/services/verificacionRemitoService');

const ticket = [
  ['SKIP ULTRA POR MAYOR', 200, 550, 110000],
  ['OXIGEL REPARTO', 400, 510, 204000],
  ['ARIEL ULTRA POR MAYOR', 200, 550, 110000],
  ['SUAVIZANTE ROSA POR MAYOR', 50, 520, 26000],
  ['SUAVIZANTE CELESTE POR MAYOR', 50, 520, 26000],
  ['SUAVIZANTE TRIPLE POR MAYOR', 50, 600, 30000],
  ['DETERGENTE VERDE POR MAYOR', 50, 720, 36000],
  ['CERA ROJA POR MAYOR', 30, 2400, 72000],
  ['CERA NEGRA POR MAYOR', 30, 2200, 66000],
  ['CREMA DE ENJUAGUE PANTENE POR M', 30, 1200, 36000]
];
const renglon = ([descripcion, cantidad, costoUnitario, subtotal]) => ({ descripcion, cantidad, costoUnitario, subtotal, advertencias: null });
const doc = productos => ({ total: 716000, advertencias: [], productos });

// 1. Lectura correcta: todo cierra, no se toca nada ni se avisa nada.
const bien = doc(ticket.map(renglon));
assert.deepEqual(V.problemas(bien), []);
assert.equal(V.realinear(bien), bien);
assert.deepEqual(V.marcar(bien).productos.map(p => p.advertencias), ticket.map(() => null));
assert.equal(V.puntaje(bien).totalCierra, true);

// 2. Lectura corrida un renglón (cada producto con la cantidad y el precio del siguiente), como la de hoy:
//    la cuenta lo detecta y lo reacomoda.
const corrida = doc(ticket.map((t, i) => {
  const sig = ticket[i + 1] || [null, 30, 940];
  return renglon([t[0], sig[1], sig[2], t[3]]);
}));
assert.ok(V.problemas(corrida).length >= 8);
const arreglada = V.realinear(corrida);
// El primero se queda sin datos (en el ticket la IA los había perdido): se avisa y se pide otra mirada.
assert.deepEqual(arreglada.productos.map(p => [p.cantidad, p.costoUnitario]), [[null, null], ...ticket.slice(1).map(t => [t[1], t[2]])]);
assert.match(arreglada.productos[0].advertencias, /completalos/);
assert.deepEqual(V.problemas(arreglada), ['Renglón 1 (SKIP ULTRA POR MAYOR): falta la cantidad o el precio unitario; el importe es $110.000.']);
assert.match(arreglada.advertencias[0], /reacomodaron/);
// Si la segunda mirada de la IA lo completa bien, gana esa lectura.
assert.equal(V.mejor(arreglada, bien), bien);

// 3. Renglón mal leído suelto (110 en vez de 200): no se inventa nada, se avisa en el renglón.
const unoMal = doc(ticket.map(renglon));
unoMal.productos[0] = { ...unoMal.productos[0], cantidad: 110, costoUnitario: 510 };
assert.equal(V.realinear(unoMal), unoMal);
assert.equal(V.problemas(unoMal).length, 1);
const marcado = V.marcar(unoMal);
assert.match(marcado.productos[0].advertencias, /110 × \$510 = \$56\.100.*\$110\.000/);
assert.equal(marcado.productos[1].advertencias, null);

// 4. Entre dos lecturas gana la que cierra, salvo que haya perdido renglones.
assert.equal(V.mejor(unoMal, bien), bien);
assert.equal(V.mejor(bien, unoMal), bien);
assert.equal(V.mejor(unoMal, doc(bien.productos.slice(1))), unoMal);
assert.equal(V.mejor(unoMal, null), unoMal);

// 5. Precio sin IVA e importe con IVA también cierra; datos faltantes no se marcan.
assert.equal(V.cierra(10, 100, 1210), true);
assert.equal(V.cierra(10, 100, 1000), true);
assert.equal(V.cierra(10, 100, 1500), false);
assert.equal(V.cierra(null, 100, 1000), null);

// 6. Total que no coincide con la suma de renglones.
const sinUno = { ...bien, productos: bien.productos.slice(1) };
assert.match(V.marcar(sinUno).advertencias.at(-1), /no coincide con el total/);

// 7. Corrido desde la mitad (segunda parte del mismo ticket): hasta la crema de enjuague bien y desde
// el shampoo cada producto con la cantidad y el precio del siguiente. Solo se reacomoda ese tramo.
const resto = [
  ['SHAMPOO TIPO PANTENE POR MAYOR', 30, 940, 28200],
  ['DETERGENTE MAGISTRAL POR MAYOR', 200, 830, 166000],
  ['CLORO X MAYOR', 300, 760, 228000],
  ['DESODORANTE PISO LAVANDA X 1 L', 1, 12300, 12300],
  ['DESODORANTE PISO VIVERE X LITR', 1, 14600, 14600]
];
const completo = [...ticket, ...resto];
const mitad = {
  ...doc(completo.map((t, i) => {
    if (i < ticket.length) return renglon(t);
    const sig = completo[i + 1] || [null, 1, 14000];
    return renglon([t[0], sig[1], sig[2], t[3]]);
  })),
  total: completo.reduce((s, t) => s + t[3], 0)
};
const mitadArreglada = V.realinear(mitad);
assert.deepEqual(
  mitadArreglada.productos.map(p => [p.cantidad, p.costoUnitario]),
  [...ticket.map(t => [t[1], t[2]]), [null, null], ...resto.slice(1).map(t => [t[1], t[2]])]
);
assert.match(mitadArreglada.productos[ticket.length].advertencias, /completalos/);
assert.equal(mitadArreglada.productos[0], mitad.productos[0]);
assert.deepEqual(V.problemas(mitadArreglada), ['Renglón 11 (SHAMPOO TIPO PANTENE POR MAYOR): falta la cantidad o el precio unitario; el importe es $28.200.']);

// 8. Un solo renglón que casualmente cierra con el vecino no alcanza para mover nada.
const suelto = doc(ticket.map(renglon));
suelto.productos[2] = { ...suelto.productos[2], cantidad: 400, costoUnitario: 510, subtotal: 204000 };
suelto.productos[3] = { ...suelto.productos[3], cantidad: 1, costoUnitario: 1 };
assert.equal(V.realinear(suelto), suelto);

// 9. Lo que devolvió la IA de verdad (remito 36): además de correr cantidad y precio, movió los
// importes para que cada renglón "cierre". Con la transcripción literal de las líneas (cantidad
// ARRIBA de cada producto) el código empareja por la cuenta y deja el ticket como es.
const ar = n => n.toLocaleString('es-AR', { minimumFractionDigits: 2 });
const lineas = ['A CONSUMIDOR FINAL', ...completo.flatMap(t => [`${t[1]} x ${ar(t[2])} (21.00)`, `${t[0]} ${ar(t[3])}`]), `TOTAL ${ar(completo.reduce((s, t) => s + t[3], 0))}`];
const trucha = completo.map((t, i) => {
  if (i < ticket.length) return renglon(t);
  const sig = completo[i + 1] || [null, 1, 14000];
  return renglon([t[0], sig[1], sig[2], sig[1] * sig[2]]); // importe acomodado a la cuenta equivocada
});
const leida = { ...mitad, productos: trucha, lineas };
// Renglón por renglón "cierra" (por eso no se detectaba): solo lo delata la suma contra el total.
assert.deepEqual(V.problemas(leida), ['La suma de los importes da $1.150.900 y el total leído es $1.165.100.']);
const emparejada = V.emparejarLineas(leida);
assert.deepEqual(emparejada.productos.map(p => [p.cantidad, p.costoUnitario, p.subtotal]), completo.map(t => [t[1], t[2], t[3]]));
assert.match(emparejada.advertencias.at(-1), /Se corrigieron 5 renglones/);
assert.equal(V.puntaje(emparejada).totalCierra, true);
// Formato con la cantidad ABAJO de la descripción también se empareja.
const lineasAbajo = completo.flatMap(t => [`${t[0]} ${ar(t[3])}`, `${t[1]} x ${ar(t[2])}`]);
assert.deepEqual(V.emparejarLineas({ ...leida, lineas: lineasAbajo }).productos.map(p => p.cantidad), completo.map(t => t[1]));
// Como lo transcribió la IA en el remito 37: descripción e importe en líneas separadas.
const lineasPartidas = completo.flatMap(t => [`${t[1]} x ${ar(t[2])} (21.00)`, t[0], ar(t[3])]);
assert.deepEqual(V.emparejarLineas({ ...leida, lineas: lineasPartidas }).productos.map(p => [p.cantidad, p.subtotal]), completo.map(t => [t[1], t[3]]));
// La lectura salteó renglones (remito 37: faltaban lustra muebles y bidones) pero la copia está
// completa y la suma da el total: se arman los renglones con la copia, conservando lo interpretado.
const salteada = { ...leida, productos: trucha.filter((_, i) => i !== 3 && i !== 12).map((p, i) => (i === 0 ? { ...p, envase: 'bidón' } : p)) };
const armada = V.emparejarLineas(salteada);
assert.deepEqual(armada.productos.map(p => [p.descripcion, p.cantidad, p.subtotal]), completo.map(t => [t[0], t[1], t[3]]));
assert.equal(armada.productos[0].envase, 'bidón');
assert.equal(armada.productos[3].pagina, 1); // renglón que faltaba: entra con lo del ticket
assert.equal(armada.productos[3].envase, null);
assert.match(armada.advertencias.at(-1), /Se armaron los 15 renglones .*salteado 2/);
// Con la copia incompleta (la suma no da el total) no se arma nada.
const totalMal = { ...salteada, total: 999 };
assert.equal(V.emparejarLineas(totalMal), totalMal);
// Como lo copió gpt-4.1 de la foto real: cada producto en una línea, con la marca de birome al final.
const lineasJuntas = completo.map(t => `${t[1]} x  ${ar(t[2])}   (21.00)        ${t[0]}  ${ar(t[3])} /`);
assert.deepEqual(V.emparejarLineas({ ...salteada, lineas: lineasJuntas }).productos.map(p => [p.descripcion, p.cantidad, p.costoUnitario, p.subtotal]), completo.map(t => [t[0], t[1], t[2], t[3]]));
// Si la transcripción no coincide con los productos leídos, no se toca nada.
const incompleta = { ...leida, lineas: lineas.slice(0, 9) };
assert.equal(V.emparejarLineas(incompleta), incompleta);
const sinLineas = { ...leida, lineas: undefined };
assert.equal(V.emparejarLineas(sinLineas), sinLineas);

// 10. Una relectura que cambia importes sin que cierre el total no le gana a la primera.
const primera = { ...mitad };
const acomodada = { ...mitad, productos: trucha };
assert.equal(V.mejor(primera, acomodada), primera);
// Pero si con los importes nuevos la suma da el total, gana.
assert.equal(V.mejor(leida, emparejada), emparejada);

console.log('OK verificación de cuentas del remito (10 casos)');
