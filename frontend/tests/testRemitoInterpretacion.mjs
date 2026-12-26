import assert from 'node:assert/strict';
import {
  similitudNombres, contenidoDe, unidadesPorEnvaseDe, interpretarRenglon, interpretarCompra,
  sugerirPresentacion, buscarCoincidencias, coincidenciaInequivoca, analizarCodigoBarras,
  gtinValido, recargoSobreCosto, margenSobreVenta, presentacionesSugeridas
} from '../src/services/remitoInterpretacion.js';

const pr = (id, nombre, factor, extra = {}) => ({ id, nombre, factor: String(factor), activo: true, codigos: [], ...extra });
const agrocan = {
  id: 1, nombre: 'Agrocan Adulto 15kg', marca: 'Agrocan', unidadBase: 'kg', stock: '30.000', costo: '1000',
  controlEnvases: true, permiteDecimal: true,
  presentaciones: [pr(10, '1 kilo', 1, { esBase: true, permiteDecimal: true }), pr(11, 'Bolsa 15 kg', 15, { requiereCerrado: true })]
};
const agrocan22 = {
  id: 2, nombre: 'Agrocan Adulto 22kg', marca: 'Agrocan', unidadBase: 'kg', controlEnvases: true, permiteDecimal: true,
  presentaciones: [pr(20, '1 kilo', 1, { esBase: true, permiteDecimal: true }), pr(21, 'Bolsa 22 kg', 22, { requiereCerrado: true, codigos: [{ codigo: '7790001000019' }] })]
};
const agrocanCachorro = { id: 3, nombre: 'Agrocan Cachorro', unidadBase: 'kg', presentaciones: [pr(30, 'Bolsa 15 kg', 15)] };
const sabrositos = { id: 4, nombre: 'Sabrositos Gato Adulto', unidadBase: 'kg', presentaciones: [pr(40, 'Bolsa 15 kg', 15)] };
const detergente = {
  id: 5, nombre: 'Detergente concentrado', unidadBase: 'litro', controlEnvases: true, permiteDecimal: true,
  presentaciones: [pr(50, '1 litro', 1, { esBase: true, permiteDecimal: true }), pr(51, '2 litros', 2), pr(52, '5 litros', 5), pr(53, 'Tambor 200 L', 200, { requiereCerrado: true })]
};
const arroz = {
  id: 6, nombre: 'Arroz largo fino 1kg', unidadBase: 'unidad', permiteDecimal: false,
  presentaciones: [pr(60, '1 unidad', 1, { esBase: true }), pr(61, 'Pack x12', 12)]
};
const galletas = {
  id: 7, nombre: 'Galletitas de agua', unidadBase: 'unidad', permiteDecimal: false,
  presentaciones: [pr(70, '1 paquete', 1, { esBase: true }), pr(71, 'Caja 24', 24)]
};
const escoba = { id: 8, nombre: 'Escoba plástica', unidadBase: 'unidad', permiteDecimal: false, codigo: '7790002000025', presentaciones: [pr(80, '1 unidad', 1, { esBase: true })] };
const catalogo = [agrocan, agrocan22, agrocanCachorro, sabrositos, detergente, arroz, galletas, escoba];
const renglon = (descripcion, extra = {}) => ({ descripcionOriginal: descripcion, datosExtraidos: { descripcion, ...extra }, revision: {} });

// Coincidencias exactas y aproximadas.
assert.ok(similitudNombres('Agrocan Adulto 15kg', 'Agrocan Adulto 15kg').puntos >= 95, 'coincidencia exacta');
const aprox = similitudNombres('Agro Can Perro Adulto 15 KG', 'Agrocan Adulto 15kg Agrocan');
assert.ok(aprox && aprox.puntos >= 80, `Agro Can ≈ Agrocan (${aprox?.puntos})`);
assert.equal(similitudNombres('Agro Can Perro Adulto', 'Sabrositos Gato Adulto'), null, 'especie incompatible');
assert.equal(similitudNombres('Agrocan Adulto', 'Agrocan Cachorro'), null, 'variante incompatible');
assert.ok(similitudNombres('Nutricar adulto', 'Nutricare Adulto').puntos >= 80, 'error de tipeo');

const lista = buscarCoincidencias(renglon('Agro Can Perro Adulto 15 KG'), catalogo, []);
assert.equal(lista[0].producto.id, 1, 'sugiere Agrocan Adulto 15kg primero');
assert.equal(lista[0].presentacion.id, 11, 'presentación sugerida Bolsa 15 kg');
const de22 = lista.find(r => r.producto.id === 2);
assert.ok(de22 && !de22.presentacion && de22.diferencias.some(d => /15 kg/.test(d)), 'advierte 15 kg frente a 22 kg');
assert.ok(!lista.some(r => r.producto.id === 3 || r.producto.id === 4), 'no sugiere cachorro ni gato');
assert.equal(coincidenciaInequivoca(lista)?.producto.id, 1, 'coincidencia inequívoca preseleccionable');

// Ambigua: dos productos igual de parecidos, no se preselecciona.
const ambiguo = buscarCoincidencias(renglon('Agrocan Adulto'), catalogo, []);
assert.equal(coincidenciaInequivoca(ambiguo), null, 'ambigua no se preselecciona');

// Sin coincidencia.
assert.equal(buscarCoincidencias(renglon('Lavandina Ayudín 1 L'), catalogo, []).length, 0, 'sin coincidencias');

// Código o asociación del backend tiene prioridad.
const porCodigo = buscarCoincidencias(renglon('ALIM AGR AD 22'), catalogo, [{ productoId: 2, presentacionId: 21, puntos: 1000, razones: ['Código de barras coincidente'], diferencias: [] }]);
assert.equal(coincidenciaInequivoca(porCodigo)?.presentacion.id, 21, 'código de barras coincidente');

// 15 kg frente a 22 kg con la presentación elegida.
const c15 = interpretarCompra({ detalle: renglon('Agrocan Adulto 15 KG'), producto: agrocan22, presentacion: agrocan22.presentaciones[1], cantidad: '5', costo: '30000' });
assert.ok(c15.advertencias.some(a => /15 kg.*22 kg/.test(a)), 'advierte bolsa 15 vs 22');

// Caso A: 5 bolsas de 22 kg = 110 kg.
const a = interpretarCompra({ detalle: renglon('Agrocan Adulto bolsa 22 kg'), producto: agrocan22, presentacion: agrocan22.presentaciones[1], cantidad: '5', costo: '30000' });
assert.equal(a.stockIngresado, 110); assert.deepEqual(a.errores, []); assert.deepEqual(a.advertencias, []);
assert.match(a.resumen, /5 × Bolsa 22 kg de 22 kg = 110 kg/);
// Con control de envases, ingresar por kilo suelto se bloquea (el backend lo rechaza).
const porKilo = interpretarCompra({ detalle: renglon('Agrocan Adulto bolsa 22 kg'), producto: agrocan22, presentacion: agrocan22.presentaciones[0], cantidad: '5', costo: '30000' });
assert.ok(porKilo.errores.length && porKilo.advertencias.some(x => /unidad suelta/.test(x)), 'kilo suelto como compra');
// Sin asociar: estimación desde el texto.
const estimado = interpretarCompra({ detalle: renglon('Alimento perro 5 bolsas 22kg'), cantidad: '5' });
assert.equal(estimado.stockIngresado, 110); assert.equal(estimado.estimado, true);

// "Dice 20 kg, trae 22" (18/11/2026): la bolsa se corrigió en Editar producto sin cambiarle el nombre.
// El remito sigue diciendo 20 kg: se reconoce por el nombre y entran 22 kg por bolsa, sin advertencia.
const agrocanTrae22 = {
  id: 8, nombre: 'Agro Can Perro Adulto 20 KG', unidadBase: 'kg', controlEnvases: true, permiteDecimal: true,
  presentaciones: [pr(80, '1 kilo', 1, { esBase: true, permiteDecimal: true }), pr(81, 'Bolsa 20 kg', 22, { requiereCerrado: true })]
};
const lectura20 = interpretarRenglon(renglon('AGRO CAN PERRO ADULTO X 20 KG'));
const sug20 = sugerirPresentacion(agrocanTrae22, lectura20);
assert.equal(sug20.presentacion?.id, 81); assert.ok(!sug20.incompatible); assert.match(sug20.motivo, /trae 22 kg \(el remito dice 20 kg\)/);
const trae22 = interpretarCompra({ detalle: renglon('AGRO CAN PERRO ADULTO X 20 KG'), producto: agrocanTrae22, presentacion: agrocanTrae22.presentaciones[1], cantidad: '10', costo: '14000' });
{ const [r] = buscarCoincidencias(renglon('AGRO CAN PERRO ADULTO X 20 KG'), [agrocanTrae22, agrocan], []);
  assert.equal(r.producto.id, 8); assert.equal(r.presentacion?.id, 81); assert.ok(!r.incompatible, 'la bolsa que trae 22 no es incompatible');
  assert.ok(coincidenciaInequivoca(buscarCoincidencias(renglon('AGRO CAN PERRO ADULTO X 20 KG'), [agrocanTrae22, agrocan], []), renglon('AGRO CAN PERRO ADULTO X 20 KG')), 'se asocia sola'); }
assert.equal(trae22.stockIngresado, 220); assert.deepEqual(trae22.errores, []); assert.deepEqual(trae22.advertencias, []);
assert.equal(trae22.diceOtro, 20); assert.match(trae22.resumen, /10 × Bolsa 20 kg \(dice 20, trae 22 kg\) = 220 kg/);
// Si el remito dice otro tamaño (15 kg), sigue avisando.
const otro15 = interpretarCompra({ detalle: renglon('AGRO CAN PERRO ADULTO X 15 KG'), producto: agrocanTrae22, presentacion: agrocanTrae22.presentaciones[1], cantidad: '1', costo: '10000' });
assert.ok(otro15.advertencias.some(x => /indica 15 kg/.test(x))); assert.equal(otro15.diceOtro, null);
// Pack: se llama "Pack x6" pero trae 8.
const gaseosa = { id: 9, nombre: 'Gaseosa Cola 500 ml', unidadBase: 'unidad', permiteDecimal: false,
  presentaciones: [pr(90, 'Unidad', 1, { esBase: true }), pr(91, 'Pack x6', 8)] };
const lecturaPack = interpretarRenglon(renglon('Gaseosa cola 500 ml pack x 6'));
assert.equal(sugerirPresentacion(gaseosa, lecturaPack).presentacion?.id, 91);
const pack8 = interpretarCompra({ detalle: renglon('Gaseosa cola 500 ml pack x 6'), producto: gaseosa, presentacion: gaseosa.presentaciones[1], cantidad: '3', costo: '6000' });
assert.equal(pack8.stockIngresado, 24); assert.deepEqual(pack8.advertencias, []);

// Caso B: tambor de 200 litros.
const lecturaB = interpretarRenglon(renglon('Detergente concentrado tambor 200 lts'));
assert.equal(lecturaB.tipo, 'liquido'); assert.equal(lecturaB.envase, 'tambor'); assert.deepEqual(lecturaB.contenido, { valor: 200, unidad: 'litro' });
assert.equal(sugerirPresentacion(detergente, lecturaB).presentacion.id, 53);
const b = interpretarCompra({ detalle: renglon('Detergente concentrado tambor 200 lts'), producto: detergente, presentacion: detergente.presentaciones[3], cantidad: '1', costo: '150000' });
assert.equal(b.stockIngresado, 200); assert.deepEqual(b.errores, []);
assert.deepEqual(presentacionesSugeridas('liquido', 200), [1, 2, 3, 5]);

// Caso C: 4 packs de arroz de 12 = 48 unidades (el "1kg" es de cada unidad).
const lecturaC = interpretarRenglon(renglon('Arroz largo fino 1kg pack x 12'));
assert.equal(lecturaC.tipo, 'pack'); assert.equal(lecturaC.unidadesPorEnvase, 12);
assert.equal(sugerirPresentacion(arroz, lecturaC).presentacion.id, 61);
const c = interpretarCompra({ detalle: renglon('Arroz largo fino 1kg pack x 12'), producto: arroz, presentacion: arroz.presentaciones[1], cantidad: '4', costo: '12000' });
assert.equal(c.stockIngresado, 48); assert.deepEqual(c.errores, []); assert.deepEqual(c.advertencias, []);
assert.equal(unidadesPorEnvaseDe('Bolsa x 22 kg'), null, '"x 22 kg" es contenido, no unidades');

// Caso D: 3 cajas de 24 paquetes = 72.
assert.equal(unidadesPorEnvaseDe('Galletitas de agua caja 24 paquetes'), 24);
const d = interpretarCompra({ detalle: renglon('Galletitas de agua caja 24 paquetes'), producto: galletas, presentacion: galletas.presentaciones[1], cantidad: '3', costo: '9000' });
assert.equal(d.stockIngresado, 72); assert.deepEqual(d.errores, []);

// Caso E: 10 escobas = 10 unidades, sin conversiones inventadas.
const lecturaE = interpretarRenglon(renglon('Escoba plástica'));
assert.equal(lecturaE.tipo, 'unidad'); assert.equal(lecturaE.contenido, null); assert.equal(lecturaE.unidadesPorEnvase, null);
const e = interpretarCompra({ detalle: renglon('Escoba plástica'), producto: escoba, presentacion: escoba.presentaciones[0], cantidad: '10', costo: '2500' });
assert.equal(e.stockIngresado, 10); assert.deepEqual(e.advertencias, []);
const fraccion = interpretarCompra({ detalle: renglon('Escoba plástica'), producto: escoba, presentacion: escoba.presentaciones[0], cantidad: '1.5', costo: '2500' });
assert.ok(fraccion.errores.length, 'unidades enteras');

// Precio por unidad en lugar de por pack: se pide confirmación.
const ambiguoPrecio = interpretarCompra({ detalle: renglon('Arroz 1kg pack x 12', { subtotal: 48000 }), producto: arroz, presentacion: arroz.presentaciones[1], cantidad: '4', costo: '1000' });
assert.ok(ambiguoPrecio.advertencias.some(x => /costo leído es por/.test(x)), 'detecta costo por unidad interna');

// Datos de envase leídos por la IA tienen prioridad sobre el texto.
const leidoIA = interpretarRenglon(renglon('Arroz largo fino 1kg', { envase: 'caja', unidadesPorEnvase: 10, precioPor: 'unidad' }));
assert.equal(leidoIA.tipo, 'pack'); assert.equal(leidoIA.unidadesPorEnvase, 10); assert.equal(leidoIA.envase, 'caja');
const porUnidadIA = interpretarCompra({ detalle: renglon('Arroz largo fino 1kg pack x 12', { precioPor: 'unidad' }), producto: arroz, presentacion: arroz.presentaciones[1], cantidad: '4', costo: '1000' });
assert.ok(porUnidadIA.advertencias.some(x => /costo es por unidad/.test(x)), 'avisa precio por unidad');
const viejo = interpretarRenglon(renglon('Arroz largo fino 1kg pack x 12'));
assert.equal(viejo.unidadesPorEnvase, 12); assert.equal(viejo.precioPor, null);

// Contenidos y gramos.
assert.deepEqual(contenidoDe('Gatitos 500 gr'), { valor: 0.5, unidad: 'kg' });
assert.deepEqual(contenidoDe('Lavandina 1,5 L'), { valor: 1.5, unidad: 'litro' });

// Códigos de barras.
assert.equal(gtinValido('7790001000019'), true); assert.equal(gtinValido('7790001000010'), false);
const nuevo = analizarCodigoBarras({ codigo: '7790001000026', productos: catalogo, producto: agrocan, presentacion: agrocan.presentaciones[1] });
assert.equal(nuevo.estado, 'nuevo'); assert.equal(nuevo.aprobable, true);
const existente = analizarCodigoBarras({ codigo: '7790001000019', productos: catalogo, producto: agrocan22, presentacion: agrocan22.presentaciones[1] });
assert.equal(existente.estado, 'ya_registrado');
const ajeno = analizarCodigoBarras({ codigo: '7790001000019', productos: catalogo, producto: agrocan, presentacion: agrocan.presentaciones[1] });
assert.equal(ajeno.estado, 'conflicto'); assert.equal(ajeno.aprobable, false);
const otraPresentacion = analizarCodigoBarras({ codigo: '7790001000019', productos: catalogo, producto: agrocan22, presentacion: agrocan22.presentaciones[0] });
assert.equal(otraPresentacion.estado, 'conflicto', 'código de la bolsa no se reutiliza para el kilo');
const historico = analizarCodigoBarras({ codigo: '7790002000025', productos: catalogo, producto: agrocan, presentacion: agrocan.presentaciones[1] });
assert.equal(historico.estado, 'conflicto', 'código histórico de producto protegido');
const proveedor = analizarCodigoBarras({ codigo: 'AB-1234', productos: catalogo, detalle: { datosExtraidos: { codigoProveedor: 'AB-1234' } } });
assert.ok(proveedor.advertencias.some(x => /proveedor/.test(x)));
const repetido = analizarCodigoBarras({ codigo: '7790001000026', productos: catalogo, otrosRenglones: [{ codigo: '7790001000026', fila: 3 }] });
assert.equal(repetido.estado, 'conflicto');
assert.equal(analizarCodigoBarras({ codigo: 'a b', productos: catalogo }).estado, 'formato_invalido');
const adicional = analizarCodigoBarras({ codigo: '7790001000033', productos: catalogo, producto: agrocan22, presentacion: agrocan22.presentaciones[1] });
assert.ok(adicional.advertencias.some(x => /sin reemplazarlo/.test(x)), 'no reemplaza códigos existentes');

// Recargo sobre costo y margen sobre venta no se confunden.
assert.equal(recargoSobreCosto(30000, 20000), 50);
assert.equal(Math.round(margenSobreVenta(30000, 20000) * 100) / 100, 33.33);

// Remito sin contenido ("DETERGENTE MAGISTRAL POR MAYOR", 200 × $830): las 4 presentaciones empataban y
// ganaba la primera (500 ml), así el costo del litro salía al doble. Se elige por el precio: 1 litro.
const magistral = {
  id: 5, nombre: 'Detergente Magistral', unidadBase: 'litro', costo: '600',
  presentaciones: [pr(10, '500 ml', 0.5), pr(11, '1 litro', 1, { esBase: true }), pr(12, '2 litros', 2), pr(13, '5 litros', 5)]
};
const empatados = [10, 11, 12, 13].map(id => ({ productoId: 5, presentacionId: id, puntos: 100, razones: ['Coinciden en nombre'], diferencias: [] }));
const porMayor = costo => ({ descripcionOriginal: 'DETERGENTE MAGISTRAL POR MAYOR', datosExtraidos: { costoUnitario: costo }, revision: { costoCompra: String(costo) } });
assert.equal(buscarCoincidencias(porMayor(830), [magistral], empatados)[0].presentacion.nombre, '1 litro');
assert.equal(buscarCoincidencias(porMayor(2900), [magistral], empatados)[0].presentacion.nombre, '5 litros');
assert.match(buscarCoincidencias(porMayor(830), [magistral], empatados)[0].razones.at(-1), /elegida por el precio/);
// Con código de barras o asociación ya confirmada manda la presentación del servidor.
const asociado = [{ ...empatados[0], razones: ['Asociación previamente confirmada'] }];
assert.equal(buscarCoincidencias(porMayor(830), [magistral], asociado)[0].presentacion.nombre, '500 ml');

console.log('OK: coincidencias, unidades (casos A-E), 15 vs 22 kg, códigos de barras, recargo/margen y presentación por precio.');
