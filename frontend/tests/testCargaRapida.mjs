// Pruebas de la carga rápida: bolsa con kilo suelto, fiambre por peso, tacho por litro y pack por unidad.
// node tests/testCargaRapida.mjs
import assert from 'node:assert/strict';
import {
  leerNumero, prepararFilas, preciosDeFila, resumen, cuerpoIngreso, itemsLista,
  proveedorDetectado, tipoComprobanteValido, grupoPresentacion, precioConPct, renglonesCompraDudosa
} from '../src/services/cargaRapida.js';

let pasadas = 0;
const prueba = (nombre, fn) => { fn(); pasadas++; console.log(`ok - ${nombre}`); };

const pr = (id, nombre, factor, precioVenta, extra = {}) => ({
  id, nombre, factor: String(factor), precioVenta: String(precioVenta), activo: true, codigos: [],
  porcentajeRecargo: null, redondeoPrecio: 0, requiereCerrado: false, permiteDecimal: false, esBase: false,
  snapshot: `snap-${id}`, ...extra
});

const perro = {
  id: 1, nombre: 'Alimento perro adulto 15 kg', unidadBase: 'kg', stock: '52.000', costo: String(28400 / 15),
  controlEnvases: true, permiteDecimal: true,
  presentaciones: [pr(10, '1 kilo', 1, 2650, { esBase: true, permiteDecimal: true }), pr(11, 'Bolsa 15 kg', 15, 36900, { requiereCerrado: true })]
};
const jamon = {
  id: 2, nombre: 'Jamón cocido', unidadBase: 'kg', stock: '1.500', costo: '9000', controlEnvases: false, permiteDecimal: true,
  presentaciones: [pr(20, '1 kilo', 1, 14400, { esBase: true, permiteDecimal: true })]
};
const lavandina = {
  id: 3, nombre: 'Lavandina suelta', unidadBase: 'litro', stock: '40.000', costo: '900', controlEnvases: true, permiteDecimal: true,
  presentaciones: [
    pr(30, '1 litro', 1, 1450, { esBase: true, permiteDecimal: true }),
    pr(31, '2 litros', 2, 2900),
    pr(32, '3 litros', 3, 4200, { porcentajeRecargo: '55.00' }),
    pr(33, 'Tacho 200 L', 200, 250000, { requiereCerrado: true })
  ]
};
const arroz = {
  id: 4, nombre: 'Arroz largo fino 1 kg', unidadBase: 'unidad', stock: '30.000', costo: '1200', controlEnvases: false, permiteDecimal: false,
  presentaciones: [pr(40, '1 unidad', 1, 1680, { esBase: true }), pr(41, 'Pack x10', 10, 15000)]
};
const productos = [perro, jamon, lavandina, arroz];

const asociado = (productoId, presentacionId) => [{ productoId, presentacionId, puntos: 1000, razones: ['Asociación previamente confirmada'], diferencias: [] }];
const detalle = (id, descripcion, cantidad, costo, candidatos = [], extra = {}) => ({
  id, descripcionOriginal: descripcion, excluido: false, candidatos,
  datosExtraidos: { descripcion, cantidad, costoUnitario: costo, subtotal: cantidad * costo, ...extra },
  revision: { cantidad: String(cantidad), costoCompra: String(costo), precio: { modo: 'mantener' } }
});

const remito = {
  id: 99, versionRevision: 3, fechaComprobante: '2026-11-13', productos,
  detalles: [
    detalle(1, 'Alimento perro adulto 15 kg', 6, 31900, asociado(1, 11)),
    detalle(2, 'Jamón cocido', 2, 9900, asociado(2, 20)),
    detalle(3, 'Lavandina suelta tacho 200 L', 1, 198000, asociado(3, 33)),
    detalle(4, 'Arroz largo fino 1 kg pack x10', 5, 13200, asociado(4, 41)),
    detalle(5, 'BAL. CONEJO X 5 KG PREM', 5, 6300)
  ]
};
const reglas = { actualizar: true, umbral: 5, bajar: false, paso: 100, direccion: 'arriba' };

prueba('leerNumero entiende el formato argentino', () => {
  assert.equal(leerNumero('41.500'), 41500);
  assert.equal(leerNumero('41500'), 41500);
  assert.equal(leerNumero('$ 1.680,50'), 1680.5);
  assert.equal(leerNumero('3,5'), 3.5);
  assert.equal(leerNumero('30 %'), 30);
  assert.equal(leerNumero('abc'), null);
  assert.equal(leerNumero(''), null);
});

prueba('reconoce los 4 productos y deja el desconocido para preguntar', () => {
  const filas = prepararFilas(remito, {}, 'ingreso');
  assert.deepEqual(filas.map(f => f.estado), ['listo', 'listo', 'listo', 'listo', 'dudoso']);
  assert.equal(filas[0].presentacion.id, 11);
  assert.equal(filas[2].presentacion.id, 33);
  assert.equal(filas[3].presentacion.id, 41);
  assert.equal(filas[4].puedeNuevo, true);
});

prueba('grupos para "% a todos": cerrado, suelto y unidad', () => {
  assert.equal(grupoPresentacion(perro, perro.presentaciones[1]), 'cerrado');
  assert.equal(grupoPresentacion(perro, perro.presentaciones[0]), 'suelto');
  assert.equal(grupoPresentacion(lavandina, lavandina.presentaciones[1]), 'suelto');
  assert.equal(grupoPresentacion(lavandina, lavandina.presentaciones[3]), 'cerrado');
  assert.equal(grupoPresentacion(arroz, arroz.presentaciones[1]), 'cerrado');
  assert.equal(grupoPresentacion(arroz, arroz.presentaciones[0]), 'unidad');
});

prueba('bolsa de perro: sube bolsa y kilo manteniendo cada %', () => {
  const [f] = prepararFilas(remito, {}, 'ingreso');
  assert.equal(f.tendencia, 'sube');
  assert.equal(f.variacion, 12.3);
  assert.equal(f.ingreso.principal, '6 × Bolsa 15 kg');
  assert.equal(f.ingreso.detalle, '90 kg');
  const p = preciosDeFila(f, reglas);
  const bolsa = p.presentaciones.find(x => x.id === 11), kilo = p.presentaciones.find(x => x.id === 10);
  assert.equal(bolsa.pct, 30); assert.equal(bolsa.precio, 41500);
  assert.equal(kilo.pct, 40); assert.equal(kilo.precio, 3000);
  assert.equal(p.cambian, 2);
});

prueba('jamón por peso: precio por kilo con su %', () => {
  const f = prepararFilas(remito, {}, 'ingreso')[1];
  const p = preciosDeFila(f, reglas);
  assert.equal(p.presentaciones[0].pct, 60);
  assert.equal(p.presentaciones[0].precio, 15900);
  assert.equal(f.ingreso.principal, '2 kg');
});

prueba('tacho de 200 L: 1, 2 y 3 litros, el de 3 L con su % guardado', () => {
  const f = prepararFilas(remito, {}, 'ingreso')[2];
  assert.equal(f.ingreso.detalle, '200 L');
  const p = preciosDeFila(f, reglas);
  const por = id => p.presentaciones.find(x => x.id === id);
  assert.equal(por(30).precio, 1600);
  assert.equal(por(31).precio, 3200);
  assert.equal(por(32).pct, 55);
  assert.equal(por(32).precio, precioConPct(2970, 55, 100));
});

prueba('pack de arroz: pack y unidad', () => {
  const f = prepararFilas(remito, {}, 'ingreso')[3];
  assert.equal(f.ingreso.detalle, '50 u.');
  const p = preciosDeFila(f, reglas);
  assert.equal(p.presentaciones.find(x => x.id === 41).precio, 16500);
  assert.equal(p.presentaciones.find(x => x.id === 40).precio, 1900);
});

prueba('suba menor al umbral: no se toca el precio', () => {
  const f = prepararFilas(remito, {}, 'ingreso')[0];
  const p = preciosDeFila(f, { ...reglas, umbral: 15 });
  assert.equal(p.actualiza, false);
  assert.equal(p.cambian, 0);
  assert.ok(p.presentaciones.every(x => x.precio === x.actual && x.modo === 'mantener'));
});

prueba('% o precio escrito a mano', () => {
  const f = prepararFilas(remito, {}, 'ingreso')[0];
  const p = preciosDeFila(f, reglas, { '1:11': { pct: '35' }, '1:10': { precio: '3.100' } });
  const bolsa = p.presentaciones.find(x => x.id === 11), kilo = p.presentaciones.find(x => x.id === 10);
  assert.equal(bolsa.modo, 'recargo'); assert.equal(bolsa.precio, precioConPct(31900, 35, 100));
  assert.equal(kilo.modo, 'manual'); assert.equal(kilo.precio, 3100);
  const mal = preciosDeFila(f, reglas, { '1:11': { pct: '-3' } });
  assert.equal(mal.errores.length, 1);
});

// El caso del primer uso real: bolsa 30, suelto 49, unidad 50.
const todos = { ...reglas, pctGrupo: { cerrado: '30', suelto: '49', unidad: '50' } };
const pctDe = (p, id) => p.presentaciones.find(x => x.id === id);

prueba('"% a todos" se aplica solo, sin botón, a cada grupo', () => {
  const filas = prepararFilas(remito, {}, 'ingreso');
  const perroP = preciosDeFila(filas[0], todos), arrozP = preciosDeFila(filas[3], todos), lavP = preciosDeFila(filas[2], todos);
  assert.equal(pctDe(perroP, 11).pct, 30); assert.equal(pctDe(perroP, 11).precio, precioConPct(31900, 30, 100));
  assert.equal(pctDe(perroP, 10).pct, 49); assert.equal(pctDe(perroP, 10).precio, precioConPct(2126.6667, 49, 100));
  assert.equal(pctDe(arrozP, 41).pct, 30);
  assert.equal(pctDe(arrozP, 40).pct, 50);
  assert.equal(pctDe(lavP, 33).pct, 30, 'el tacho es cerrado');
  assert.equal(pctDe(lavP, 31).pct, 49, '2 litros es suelto');
});

prueba('"% a todos" también va a los que subieron poco, y lo escrito a mano manda', () => {
  const [f] = prepararFilas(remito, {}, 'ingreso');
  const p = preciosDeFila(f, { ...todos, umbral: 50 });
  assert.equal(pctDe(p, 11).pct, 30);
  const mano = preciosDeFila(f, todos, { '1:11': { pct: '33' } });
  assert.equal(pctDe(mano, 11).pct, 33);
  assert.equal(pctDe(mano, 10).pct, 49);
});

prueba('el % elegido queda guardado en el producto', () => {
  const filas = prepararFilas(remito, {}, 'ingreso');
  const precios = filas.map(f => preciosDeFila(f, todos));
  const cuerpo = cuerpoIngreso(remito, filas, precios, { proveedorId: 7, tipoComprobante: 'Factura A', numeroComprobante: '1' });
  const bolsa = cuerpo.detalles[0].revision.preciosPresentaciones.find(x => x.presentacionId === 11).precio;
  assert.deepEqual(bolsa, { modo: 'recargo', valor: 30, redondeo: 100, direccion: 'arriba', aprobado: true, guardar: true });
  // Sin "% a todos" y con la presentación en precio manual, el % no se guarda (no cambia su forma de precio).
  const sinTodos = cuerpoIngreso(remito, filas, filas.map(f => preciosDeFila(f, reglas)), { proveedorId: 7, tipoComprobante: 'Factura A', numeroComprobante: '1' });
  assert.equal(sinTodos.detalles[0].revision.preciosPresentaciones[0].precio.guardar, undefined);
});

prueba('producto nuevo: toma el "% a todos" (antes quedaba con el 25 de fábrica)', () => {
  const decisiones = { 5: { accion: 'nuevo', tipo: 'auto' } };
  const filas = prepararFilas(remito, decisiones, 'ingreso');
  const sinTodos = preciosDeFila(filas[4], reglas);
  const bolsaFabrica = sinTodos.presentaciones.find(x => x.factor === 5);
  assert.equal(bolsaFabrica.pct, 25, 'sin "% a todos": margen de fábrica');
  const conTodos = preciosDeFila(filas[4], todos);
  const bolsa = conTodos.presentaciones.find(x => x.factor === 5), kilo = conTodos.presentaciones.find(x => x.factor === 1);
  assert.equal(bolsa.pct, 30); assert.equal(bolsa.precio, precioConPct(6300, 30, 100));
  assert.equal(kilo.pct, 49); assert.equal(kilo.precio, precioConPct(1260, 49, 100));
  const precios = filas.map(f => preciosDeFila(f, todos));
  const cuerpo = cuerpoIngreso(remito, filas, precios, { proveedorId: 7, tipoComprobante: 'Factura A', numeroComprobante: '1' });
  const enviada = cuerpo.detalles[4].revision.nuevo.presentaciones;
  const bolsaEnviada = enviada.find(x => Number(x.factor) === 5);
  assert.equal(bolsaEnviada.porcentajeRecargo, 30);
  assert.equal(Number(bolsaEnviada.precioVenta), bolsa.precio);
  assert.equal(enviada.find(x => Number(x.factor) === 1).porcentajeRecargo, 49);
  // Y se puede escribir el precio de un nuevo a mano.
  const mano = preciosDeFila(filas[4], todos, { '5:n1': { precio: '9000' } });
  assert.equal(mano.presentaciones[1].precio, 9000);
});

prueba('% guardado viejo: se usa el que sale del precio real', () => {
  const viejo = { ...perro, presentaciones: [perro.presentaciones[0], { ...perro.presentaciones[1], porcentajeRecargo: '25.00' }] };
  // Precio $36.900 sobre costo $28.400 = 30 %: el 25 guardado quedó viejo.
  const r = { ...remito, productos: [viejo], detalles: [remito.detalles[0]] };
  const [f] = prepararFilas(r, {}, 'ingreso');
  assert.equal(f.presentaciones.find(x => x.id === 11).pctActual, 30);
  // Y si el guardado coincide con el precio, se respeta (el 55 % del bidón de 3 L).
  const lav = prepararFilas(remito, {}, 'ingreso')[2];
  assert.equal(lav.presentaciones.find(x => x.id === 32).pctActual, 55);
});

prueba('bolsa sin control de envases igual es "cerrado" (por el nombre)', () => {
  const directo = { ...perro, controlEnvases: false, presentaciones: [perro.presentaciones[0], { ...perro.presentaciones[1], requiereCerrado: false }] };
  assert.equal(grupoPresentacion(directo, directo.presentaciones[1]), 'cerrado');
  assert.equal(grupoPresentacion(directo, directo.presentaciones[0]), 'suelto');
  assert.equal(grupoPresentacion(lavandina, { nombre: '5 litros', factor: '5' }), 'suelto');
});

prueba('producto nuevo con un toque y armado del PUT', () => {
  const decisiones = { 5: { accion: 'nuevo', tipo: 'auto' } };
  const filas = prepararFilas(remito, decisiones, 'ingreso');
  assert.equal(filas[4].estado, 'nuevo');
  assert.equal(filas[4].tipoNuevo, 'bolsa');
  const precios = filas.map(f => preciosDeFila(f, reglas));
  const r = resumen(filas, precios);
  assert.equal(r.reconocidos, 4); assert.equal(r.nuevos, 1); assert.equal(r.pendientes, 0);
  assert.equal(r.actualizan, 4);
  const cuerpo = cuerpoIngreso(remito, filas, precios, { proveedorId: 7, tipoComprobante: 'Factura A', numeroComprobante: '0007-00004512' });
  assert.equal(cuerpo.detalles.length, 5);
  assert.equal(cuerpo.versionRevision, 3);
  const perroRev = cuerpo.detalles[0].revision;
  assert.equal(perroRev.confirmado, true); assert.equal(perroRev.costoRevisado, true);
  assert.equal(perroRev.productoId, 1); assert.equal(perroRev.presentacionId, 11); assert.equal(perroRev.snapshot, 'snap-11');
  assert.equal(perroRev.cantidad, '6'); assert.equal(perroRev.costoCompra, '31900');
  const bolsa = perroRev.preciosPresentaciones.find(x => x.presentacionId === 11).precio;
  assert.deepEqual(bolsa, { modo: 'recargo', valor: 30, redondeo: 100, direccion: 'arriba', aprobado: true });
  const nuevo = cuerpo.detalles[4].revision;
  assert.equal(nuevo.productoId, null); assert.ok(nuevo.nuevo?.presentaciones?.length >= 1); assert.equal(nuevo.confirmado, true);
});

prueba('renglón sin decidir queda pendiente y "No cargar" lo excluye', () => {
  const filas = prepararFilas(remito, { 5: { accion: 'excluir' } }, 'ingreso');
  const precios = filas.map(f => preciosDeFila(f, reglas));
  assert.equal(resumen(filas, precios).pendientes, 0);
  const cuerpo = cuerpoIngreso(remito, filas, precios, { proveedorId: 7, tipoComprobante: 'Remito', numeroComprobante: '1' });
  assert.equal(cuerpo.detalles[4].excluido, true);
  assert.equal(resumen(prepararFilas(remito, {}, 'ingreso'), precios).pendientes, 1);
});

prueba('lista de precios: no pide cantidades y arma los items', () => {
  const lista = { ...remito, detalles: remito.detalles.map(d => ({ ...d, datosExtraidos: { ...d.datosExtraidos, cantidad: null, subtotal: null }, revision: { ...d.revision, cantidad: '' } })) };
  const filas = prepararFilas(lista, {}, 'precios');
  assert.deepEqual(filas.map(f => f.estado), ['listo', 'listo', 'listo', 'listo', 'noTenes']);
  const precios = filas.map(f => preciosDeFila(f, { ...reglas, umbral: 11 }));
  const items = itemsLista(lista, filas, precios);
  assert.equal(items.length, 4);
  assert.equal(items[0].precios.length, 2);  // perro +12,3 %: supera el 11 %
  assert.equal(items[1].precios.length, 0);  // jamón +10 %: solo se guarda el costo
  assert.equal(items[0].costoCompra, '31900');
});

prueba('baja de costo: solo cambia el precio si se pide', () => {
  const baja = { ...remito, detalles: [detalle(1, 'Arroz largo fino 1 kg pack x10', 5, 11520, asociado(4, 41))] };
  const [f] = prepararFilas(baja, {}, 'ingreso');
  assert.equal(f.tendencia, 'baja');
  assert.equal(preciosDeFila(f, reglas).cambian, 0);
  assert.ok(preciosDeFila(f, { ...reglas, bajar: true }).cambian > 0);
});

prueba('presentación repetida en el comprobante: se pide revisar', () => {
  const doble = { ...remito, detalles: [remito.detalles[0], { ...remito.detalles[0], id: 6 }] };
  const filas = prepararFilas(doble, {}, 'ingreso');
  assert.equal(filas[0].estado, 'listo');
  assert.equal(filas[1].estado, 'revisar');
});

prueba('proveedor y tipo de comprobante leídos por la IA', () => {
  const lista = [{ id: 1, nombre: 'Mayorista Central' }, { id: 2, nombre: 'Distribuidora El Trébol' }, { id: 3, nombre: 'Agro Sur' }];
  assert.equal(proveedorDetectado('MAYORISTA CENTRAL S.A.', lista)?.id, 1);
  assert.equal(proveedorDetectado('El Trebol', lista)?.id, 2);
  assert.equal(proveedorDetectado('Otra empresa', lista), null);
  assert.equal(tipoComprobanteValido('FACTURA A'), 'Factura A');
  assert.equal(tipoComprobanteValido('Remito X'), 'Remito');
  assert.equal(tipoComprobanteValido('factura'), 'Factura');
  assert.equal(tipoComprobanteValido(''), '');
});

// ---------- Por unidad o por bulto (16/11/2026) ----------
// Catálogo de supermercado en Excel: "YERBA PLAYADITO 500 gr", UxB 10, costo 2.499,90 por unidad,
// cantidad 3. El producto ya existía solo con "1 unidad" y el sistema decía "no lo tenés".
const yerba = {
  id: 20, nombre: 'YERBA PLAYADITO 500 gr', unidadBase: 'unidad', stock: '3.000', costo: '2499.9000', controlEnvases: false, permiteDecimal: false,
  presentaciones: [pr(200, '1 unidad', 1, 3300, { esBase: true })]
};
const yerbaConPack = { ...yerba, id: 21, nombre: 'YERBA TARAGUI 500 gr', presentaciones: [pr(210, '1 unidad', 1, 3300, { esBase: true }), pr(211, 'Pack x10', 10, 31000)] };
const renglonExcel = (id, descripcion, extra = {}) => ({
  id, descripcionOriginal: descripcion, excluido: false, candidatos: [],
  datosExtraidos: { descripcion, contenido: '500 gr', unidad: 'gr', envase: 'paquete', precioPor: 'unidad', unidadesPorEnvase: 10, cantidad: 3, costoUnitario: 2499.9, subtotal: 7499.7, ...extra },
  revision: { cantidad: '3', costoCompra: String(extra.costoUnitario ?? 2499.9), precio: { modo: 'mantener' } }
});
const catalogoExcel = { id: 9, productos: [yerba, yerbaConPack], detalles: [renglonExcel(1, 'YERBA PLAYADITO 500 gr'), renglonExcel(2, 'YERBA TARAGUI 500 gr')] };

prueba('UxB sin aclarar: se pregunta una vez por todo el comprobante y el producto igual se reconoce', () => {
  assert.equal(renglonesCompraDudosa(catalogoExcel, 'ingreso').length, 2);
  assert.equal(renglonesCompraDudosa(catalogoExcel, 'precios').length, 0);
  const [a] = prepararFilas(catalogoExcel, {}, 'ingreso');
  assert.notEqual(a.estado, 'dudoso');
  assert.equal(a.producto?.id, 20);
  assert.equal(a.compraPendiente, true);
});

prueba('por unidad: 3 = 3 unidades a $2.499,90, en "1 unidad" aunque el producto tenga pack', () => {
  const [a, b] = prepararFilas(catalogoExcel, {}, 'ingreso', 'unidad');
  for (const [f, idPres] of [[a, 200], [b, 210]]) {
    assert.equal(f.estado, 'listo', f.motivo);
    assert.equal(Number(f.presentacion.id), idPres);
    assert.equal(f.cantidad, 3);
    assert.equal(f.costo, 2499.9);
    assert.equal(f.compraPendiente, undefined);
  }
});

prueba('por bulto: con pack usa el pack; sin pack entra en unidades (3 bultos de 10 = 30 a $2.499,90)', () => {
  const [a, b] = prepararFilas(catalogoExcel, {}, 'ingreso', 'bulto');
  assert.equal(a.estado, 'listo', a.motivo);
  assert.equal(Number(a.presentacion.id), 200);
  assert.equal(a.cantidad, 30);
  assert.equal(a.costo, 2499.9);
  assert.equal(a.ingreso.principal, '30 unidades');
  assert.equal(a.ingreso.detalle, '3 bultos de 10');
  assert.equal(b.estado, 'listo', b.motivo);
  assert.equal(Number(b.presentacion.id), 211);
  assert.equal(b.cantidad, 3);
  assert.equal(b.costo, 24999);
  assert.equal(b.tendencia, 'igual');
  const cuerpo = cuerpoIngreso(catalogoExcel, [a, b], [a, b].map(f => preciosDeFila(f, reglas)), { proveedorId: 1, tipoComprobante: 'Factura A', numeroComprobante: '1' });
  assert.equal(cuerpo.detalles[0].revision.cantidad, '30');
  assert.equal(cuerpo.detalles[0].revision.presentacionId, 200);
  assert.equal(cuerpo.detalles[1].revision.costoCompra, '24999');
});

prueba('caja con precio por caja (otro proveedor): por bulto sin preguntar, y sin la caja entra en unidades', () => {
  const caja = { id: 10, productos: [yerba], detalles: [renglonExcel(1, 'YERBA PLAYADITO 500 gr CAJA X 10', { precioPor: 'envase', costoUnitario: 24999, subtotal: 74997 })] };
  assert.equal(renglonesCompraDudosa(caja, 'ingreso').length, 0);
  const [f] = prepararFilas(caja, {}, 'ingreso');
  assert.equal(f.estado, 'listo', f.motivo);
  assert.equal(f.cantidad, 30);
  assert.equal(f.costo, 2499.9);
});

prueba('no lo tiene: el producto nuevo queda con "1 unidad" y "Pack x10" (vende suelto y pack)', () => {
  const sinNada = { ...catalogoExcel, productos: [] };
  const [u] = prepararFilas(sinNada, { 1: { accion: 'nuevo', tipo: 'auto' } }, 'ingreso', 'unidad');
  assert.equal(u.estado, 'nuevo', u.motivo);
  const nombres = u.alta.datos.presentaciones.map(p => `${p.nombre}×${p.factor}`);
  assert.deepEqual(nombres, ['1 unidad×1', 'Pack x10×10']);
  assert.equal(Number(u.alta.datos.presentaciones[u.alta.datos.presentacionCompraIndex].factor), 1);
  assert.equal(u.ingreso.principal, '3 unidades');
  const [b] = prepararFilas(sinNada, { 1: { accion: 'nuevo', tipo: 'auto' } }, 'ingreso', 'bulto');
  assert.equal(Number(b.alta.datos.presentaciones[b.alta.datos.presentacionCompraIndex].factor), 10);
  assert.equal(b.cantidad, 3);
  assert.equal(b.costo, 24999);
});

prueba('mismo nombre pero otro tamaño: nunca va a "crear como nuevos" de una (queda como parecido)', () => {
  const bolsa = {
    id: 30, nombre: 'Agrocan Adulto 15 kg', unidadBase: 'kg', stock: '30', costo: '1000', controlEnvases: true, permiteDecimal: true,
    presentaciones: [pr(300, '1 kilo', 1, 1500, { esBase: true, permiteDecimal: true }), pr(301, 'Bolsa 15 kg', 15, 20000, { requiereCerrado: true })]
  };
  const r = { id: 11, productos: [bolsa], detalles: [{ id: 1, descripcionOriginal: 'Agrocan Adulto 22 kg', excluido: false, candidatos: [],
    datosExtraidos: { descripcion: 'Agrocan Adulto 22 kg', contenido: '22 kg', cantidad: 2, costoUnitario: 30000, subtotal: 60000 },
    revision: { cantidad: '2', costoCompra: '30000', precio: { modo: 'mantener' } } }] };
  const [f] = prepararFilas(r, {}, 'ingreso');
  assert.equal(f.estado, 'dudoso');
  assert.ok(f.sugerencia || f.parecido, 'tiene que quedar como parecido, no como "no lo tenés"');
});

// Lo que pasó en el VPS (16/11/2026): ya tenía Playadito 500 g, 1 kg y 2 kg; el servidor les daba 100 a
// los tres y ganaba "1 kg" por orden alfabético, así que no reconocía ninguno.
const simple = (id, nombre) => ({ id, nombre, unidadBase: 'unidad', stock: '3.000', costo: '2000.0000', controlEnvases: false, permiteDecimal: false,
  presentaciones: [pr(id * 10, '1 unidad', 1, 3000, { esBase: true })] });
const playaditos = [simple(51, 'YERBA PLAYADITO 500 gr'), simple(52, 'YERBA PLAYADITO 1 kg'), simple(53, 'YERBA PLAYADITO 2 kg'), simple(54, 'YERBA TARAGUI 4 FLEX 1 kg')];
const delServidor = productos => productos.map(p => ({ productoId: p.id, presentacionId: p.presentaciones[0].id, puntos: 100, razones: [], diferencias: [] }));
const renglonVps = (id, descripcion, contenido, extra = {}) => ({ ...renglonExcel(id, descripcion, { contenido, ...extra }), candidatos: delServidor(playaditos) });
// Lo que contesta la IA cuando revisa un renglón dudoso al leer el comprobante.
const iaDijoNinguno = { recomendacionIA: { fila: 0, productoId: null, presentacionId: null, motivo: 'Es té, no yerba / otra marca' } };

prueba('mismo nombre en varios tamaños: cada renglón va con el suyo, conteste lo que conteste', () => {
  const r = { id: 12, productos: playaditos, detalles: [renglonVps(1, 'YERBA PLAYADITO 500 gr', '500 gr'), renglonVps(2, 'YERBA PLAYADITO 2 kg', '2 kg'), renglonVps(3, 'YERBA PLAYADITO 1 kg', '1 kg')] };
  for (const compra of [null, 'unidad', 'bulto']) {
    const filas = prepararFilas(r, {}, 'ingreso', compra);
    assert.deepEqual(filas.map(f => f.producto?.id), [51, 53, 52], `compra ${compra}`);
    assert.ok(filas.every(f => f.estado === 'listo'), `compra ${compra}: ${filas.map(f => f.motivo).join(' / ')}`);
  }
});

prueba('la IA dijo "ninguno" (otra marca, té y no yerba): no se sugiere ni frena, va a "crear como nuevos"', () => {
  const r = { id: 13, productos: playaditos, detalles: [renglonVps(1, 'YERBA MAROLIO 500 gr', '500 gr', iaDijoNinguno), renglonVps(2, 'TE TARAGUI 100 un', null, iaDijoNinguno)] };
  for (const compra of [null, 'unidad', 'bulto']) {
    for (const f of prepararFilas(r, {}, 'ingreso', compra)) {
      assert.equal(f.estado, 'dudoso');
      assert.equal(f.sugerencia, null, `${f.descripcion} (${compra}) no debería sugerir ${f.sugerencia?.producto?.nombre}`);
      assert.equal(f.parecido, undefined, `${f.descripcion} (${compra}) no debería parecerse a ${f.parecido?.producto?.nombre}`);
    }
  }
});

prueba('sin la revisión de la IA (falló), lo dudoso se pregunta pero nunca se asocia solo', () => {
  const r = { id: 14, productos: playaditos, detalles: [renglonVps(1, 'YERBA MAROLIO 500 gr', '500 gr'), renglonVps(2, 'TE TARAGUI 100 un', null)] };
  for (const compra of [null, 'unidad', 'bulto']) {
    for (const f of prepararFilas(r, {}, 'ingreso', compra)) assert.equal(f.estado, 'dudoso', `${f.descripcion} (${compra}) se asoció solo a ${f.producto?.nombre}`);
  }
});

prueba('la IA dijo "ninguno" pero el nombre es idéntico: igual se reconoce (lo seguro manda)', () => {
  const r = { id: 15, productos: playaditos, detalles: [renglonVps(1, 'YERBA PLAYADITO 500 gr', '500 gr', iaDijoNinguno)] };
  const [f] = prepararFilas(r, {}, 'ingreso', 'unidad');
  assert.equal(f.estado, 'listo', f.motivo);
  assert.equal(f.producto.id, 51);
});

// ---------- Código de barras guardado (16/11/2026) ----------
prueba('código de barras: el nuevo lo guarda en "1 unidad"; uno tuyo sin código y mismo nombre lo recibe; nunca repetido ni inválido', () => {
  const conCodigo = { ...simple(60, 'GALLETITAS VARIAS 300 gr'), presentaciones: [pr(600, '1 unidad', 1, 900, { esBase: true, codigos: [{ codigo: '7790040613508' }] })] };
  const catalogo = [simple(51, 'YERBA PLAYADITO 500 gr'), conCodigo];
  const fila = (id, descripcion, codigoBarras) => ({ ...renglonExcel(id, descripcion, { codigoBarras }), candidatos: [] });
  const r = { id: 16, productos: catalogo, fechaComprobante: null, versionRevision: 1, detalles: [
    fila(1, 'YERBA PLAYADITO 500 gr', '07793704000911'), // ya existe sin código, mismo nombre → se le agrega
    fila(2, 'YERBA NUEVA 500 gr', '7793704000928'),     // nuevo → se crea con código
    fila(3, 'YERBA OTRA 500 gr', '7793704000928'),      // mismo código en el comprobante → no se repite
    fila(4, 'YERBA COPIA 500 gr', '7790040613508'),     // código que ya tiene otro producto → no
    fila(5, 'YERBA MAL 500 gr', '7793704000912')        // dígito verificador incorrecto → no
  ] };
  const decisiones = { 2: { accion: 'nuevo', tipo: 'auto' }, 3: { accion: 'nuevo', tipo: 'auto' }, 4: { accion: 'nuevo', tipo: 'auto' }, 5: { accion: 'nuevo', tipo: 'auto' } };
  const filas = prepararFilas(r, decisiones, 'ingreso', 'unidad');
  assert.deepEqual(filas.map(f => f.estado), ['listo', 'nuevo', 'nuevo', 'nuevo', 'nuevo'], filas.map(f => f.motivo).join(' / '));
  const cuerpo = cuerpoIngreso(r, filas, filas.map(f => preciosDeFila(f, reglas)), { proveedorId: 1, tipoComprobante: 'Factura A', numeroComprobante: '1' });
  const [a, b, c, d, e] = cuerpo.detalles.map(x => x.revision);
  assert.equal(a.aprobarCodigoBarras, true); assert.equal(a.codigoBarras, '7793704000911'); assert.equal(a.presentacionCodigoId, 510);
  assert.equal(b.aprobarCodigoBarras, true); assert.equal(b.codigoBarras, '7793704000928');
  assert.equal(Number(b.nuevo.presentaciones[b.presentacionCodigoIndex].factor), 1, 'el código va en "1 unidad"');
  for (const x of [c, d, e]) assert.equal(x.aprobarCodigoBarras, false);
});

// ---------- Foto por nombre para productos sin código ----------
const { elegirFotoPorNombre } = await import('../src/services/fotoPorNombre.js');
const foto = (nombre, marcas, cantidad, codigo = '7790000000000') => ({ nombre, marcas, cantidad, codigo, imagen: `https://images.openfoodfacts.org/images/products/${codigo}/front_es.1.400.jpg` });
prueba('foto por nombre: solo con la misma marca y el mismo tamaño; si no, ninguna', () => {
  // Resultados como los que devuelve la base pública (desprolijos).
  const yerbas = [foto('yerba (corregido)', ['PLAYADITO x 1kg'], '1kg', '7793704000928'), foto('Playadito', ['Playadito'], '50 g', '7793704000843'), foto('Playadito', ['Playadito'], '500 g', '7793704000232')];
  assert.equal(elegirFotoPorNombre('YERBA PLAYADITO 500 gr', yerbas)?.codigo, '7793704000232');
  assert.equal(elegirFotoPorNombre('YERBA PLAYADITO 1 kg', yerbas)?.codigo, '7793704000928');
  assert.equal(elegirFotoPorNombre('YERBA PLAYADITO 2 kg', yerbas), null, 'no hay de 2 kg');
  assert.equal(elegirFotoPorNombre('YERBA PLAYADITO', yerbas), null, 'sin tamaño no se arriesga');
  const magistral = [foto('Arroz', ['Magistral'], ''), foto('detergente', ['odex'], '750 ml')];
  assert.equal(elegirFotoPorNombre('Detergente Magistral Limón 750 ml', magistral), null, 'otra marca u otro producto');
  assert.equal(elegirFotoPorNombre('YERBA PLAYADITO 500 gr', [{ ...yerbas[2], imagen: 'https://otro.sitio/foto.jpg' }]), null, 'solo fotos de la base pública');
});

// ---------- Red de seguridad: costo que cambia 40 % o más ----------
prueba('costo que baja 90 % (leído por bulto en vez de por unidad): no entra solo, se pregunta', () => {
  const fila = (costoUnitario) => ({ ...renglonExcel(1, 'YERBA PLAYADITO 500 gr', { costoUnitario, unidadesPorEnvase: null, precioPor: 'unidad', subtotal: null }), candidatos: [] });
  const r = costo => ({ id: 17, productos: [yerba], detalles: [fila(costo)] });
  const [mal] = prepararFilas(r(249.99), {}, 'ingreso');
  assert.equal(mal.estado, 'revisar');
  assert.equal(mal.cambioGrande, true);
  assert.match(mal.motivo, /bajó 90 % respecto de lo que tenías/);
  const [aceptado] = prepararFilas(r(249.99), { 1: { aceptado: true } }, 'ingreso');
  assert.equal(aceptado.estado, 'listo');
  const [normal] = prepararFilas(r(2699.9), {}, 'ingreso'); // +8 %: entra solo
  assert.equal(normal.estado, 'listo', normal.motivo);
  const [lista] = prepararFilas(r(4999.8), {}, 'precios'); // listas de precios también
  assert.equal(lista.estado, 'revisar');
  assert.match(lista.motivo, /subió 100 %/);
});

prueba('producto nuevo con costo mil veces más alto que el resto ("599.906" leído como 599 mil): no se crea solo', () => {
  const fila = (id, descripcion, costoUnitario) => ({ ...renglonExcel(id, descripcion, { costoUnitario, unidadesPorEnvase: null, subtotal: null }), candidatos: [] });
  const r = { id: 18, productos: [], detalles: [
    fila(1, 'YERBA A 500 gr', 2499.9), fila(2, 'YERBA B 1 kg', 3699.9), fila(3, 'CAFE C 170 gr', 7799.9), fila(4, 'TANG D 18 gr', 299.9),
    fila(5, 'FERNET E 750 cc', 18799.9), fila(6, 'TE F 25 un', 599906) // mal leído
  ] };
  const todos = Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => [i, { accion: 'nuevo', tipo: 'auto' }]));
  const filas = prepararFilas(r, todos, 'ingreso', 'unidad');
  assert.deepEqual(filas.map(f => f.estado), ['nuevo', 'nuevo', 'nuevo', 'nuevo', 'nuevo', 'revisar'], 'el Fernet (caro pero normal) y el Tang (barato) entran; el té mal leído no');
  assert.equal(filas[5].costoRaro, true);
  assert.match(filas[5].motivo, /muy distinto al del resto del comprobante/);
  const corregido = prepararFilas(r, { ...todos, 6: { accion: 'nuevo', tipo: 'auto', costo: '599,906' } }, 'ingreso', 'unidad');
  assert.equal(corregido[5].estado, 'nuevo', 'si se corrige el costo, entra');
  const aceptado = prepararFilas(r, { ...todos, 6: { accion: 'nuevo', tipo: 'auto', aceptado: true } }, 'ingreso', 'unidad');
  assert.equal(aceptado[5].estado, 'nuevo', 'si el dueño dice "Está bien", entra');
});

prueba('costo guardado por el sistema "599.906" es 599,906 (no 599 mil); lo que escribe el dueño "1.234,50" es 1234,5', async () => {
  const { numeroGuardado } = await import('../src/services/cargaRapida.js');
  assert.equal(numeroGuardado('599.906'), 599.906);
  assert.equal(numeroGuardado(599.906), 599.906);
  assert.equal(numeroGuardado('3'), 3);
  assert.equal(leerNumero('41.500'), 41500); // casillero: formato argentino
  const te = { ...renglonExcel(1, 'TE MAROLIO 25 un', { costoUnitario: 599.906, unidadesPorEnvase: null, subtotal: null }), candidatos: [] };
  te.revision = { cantidad: '3', costoCompra: '599.906', precio: { modo: 'mantener' } }; // así lo guarda el servidor
  const [f] = prepararFilas({ id: 19, productos: [], detalles: [te] }, { 1: { accion: 'nuevo', tipo: 'auto' } }, 'ingreso', 'unidad');
  assert.equal(f.costo, 599.906);
  assert.equal(f.estado, 'nuevo');
});

console.log(`\n${pasadas} pruebas pasaron.`);
