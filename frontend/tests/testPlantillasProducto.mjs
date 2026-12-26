import assert from 'node:assert/strict';
import {
  detectarTipo, presentacionesBase, calcularPresentaciones, margenesAprendidos, precioSugerido,
  validarAlta, cuerpoProducto, datosRemito, stockInicial, buscarDuplicados, MARGENES_POR_DEFECTO
} from '../src/services/plantillasProducto.js';

const redondeos = { envase: 100, suelto: 10 };
const armar = (form, margenes = MARGENES_POR_DEFECTO[form.tipo]) =>
  calcularPresentaciones({ presentaciones: form.presentaciones, costoEnvase: form.costoEnvase, contenido: form.tipo === 'unidad' ? 1 : form.contenido, margenes, redondeos });

// Detección por nombre, sin IA.
assert.deepEqual(detectarTipo('Detergente concentrado tambor 200 L'), { tipo: 'liquido', contenido: 200, envase: 'tambor' });
assert.deepEqual(detectarTipo('Azúcar 1kg pack x 12'), { tipo: 'pack', contenido: 12, envase: 'pack' });
assert.deepEqual(detectarTipo('Agro Can Adulto 15 kg'), { tipo: 'bolsa', contenido: 15, envase: 'bolsa' });
assert.deepEqual(detectarTipo('Escoba plástica'), { tipo: 'unidad', contenido: 1, envase: 'unidad' });
assert.equal(detectarTipo('Lavandina 5 lts').tipo, 'liquido');
// Envases chicos (menos de 5 kg / 5 L) se venden enteros: por unidad.
for (const chico of ['SALERO D.ANCLAS FINO 250 gr', 'FIDEOS TALLARIN 500 gr', 'ACEITE NATURA 1,5 L', 'Lavandina 1 L', 'Alimento gato 1,5 kg']) {
  assert.equal(detectarTipo(chico).tipo, 'unidad', chico);
}
assert.deepEqual(detectarTipo('Arroz', { envase: 'caja', unidadesPorEnvase: 10 }), { tipo: 'pack', contenido: 10, envase: 'caja' }, 'usa lo que leyó la IA');

// Líquido: tambor 200 L, ventas de 1 a 20 L; precios exactos y stock compartido.
const liquido = { tipo: 'liquido', nombre: 'Detergente concentrado', contenido: 200, costoEnvase: 100000, envases: 3, abierto: 35, presentaciones: presentacionesBase('liquido', 200, 'tambor') };
assert.deepEqual(liquido.presentaciones.map(p => p.nombre), ['1 litro', '1/2 litro', '2 litros', '3 litros', '4 litros', '5 litros', '10 litros', '20 litros', 'Tambor 200 L']);
assert.deepEqual(liquido.presentaciones.filter(p => p.activa).map(p => p.factor), [1, 0.5, 2, 3, 4, 5, 200], 'por defecto 1/2 L, 1 a 5 L y el tambor');
const pl = armar(liquido);
// Costo por litro $500; 60% suelto → $800/L; 5 L → $4.000; tambor 40% → $140.000.
assert.equal(pl.find(p => p.factor === 1).precioFinal, '800.00');
assert.equal(pl.find(p => p.factor === 5).precioFinal, '4000.00');
assert.equal(pl.find(p => p.factor === 20).precioFinal, '16000.00');
assert.equal(pl.find(p => p.clave === 'envase').precioFinal, '140000.00');
assert.equal(stockInicial(liquido), 635, '3 tambores × 200 L + 35 L abiertos');
assert.deepEqual(validarAlta(liquido, pl), []);
const cl = cuerpoProducto(liquido, pl);
assert.equal(cl.unidadBase, 'litro'); assert.equal(cl.controlEnvases, true); assert.equal(cl.permiteDecimal, true);
assert.equal(cl.contenidoEnvase, 200); assert.equal(cl.cantidadComprada, '3'); assert.deepEqual(cl.envasesAbiertos, ['35']);
assert.equal(cl.costoCompra, '100000'); assert.equal(cl.precioVenta, '800.00');
assert.equal(cl.presentaciones.filter(p => p.factor === 1).length, 1, 'una sola presentación base');
const tambor = cl.presentaciones.find(p => p.factor === 200);
assert.deepEqual([tambor.requiereCerrado, tambor.permiteDecimal, tambor.activo], [true, false, true]);
assert.equal(cl.presentaciones.find(p => p.factor === 10).activo, false, '10 L no marcado por defecto');

// Pack de azúcar x12: unidad y pack completo, sin control de envases.
const pack = { tipo: 'pack', nombre: 'Azúcar 1kg', contenido: 12, costoEnvase: 12000, envases: 4, abierto: 5, presentaciones: presentacionesBase('pack', 12, 'pack') };
const pp = armar(pack);
assert.equal(pp.find(p => p.esBase).precioFinal, '1400.00', '$1.000 + 40% redondeado a $10');
assert.equal(pp.find(p => p.clave === 'envase').precioFinal, '15000.00', '$12.000 + 25% redondeado a $100');
assert.equal(stockInicial(pack), 53);
const cp = cuerpoProducto(pack, pp);
assert.deepEqual([cp.controlEnvases, cp.permiteDecimal, cp.unidadBase], [false, false, 'unidad']);
assert.equal(cp.presentaciones.find(p => p.factor === 12).requiereCerrado, false);
assert.ok(validarAlta({ ...pack, abierto: 2.5 }, pp).some(e => /enteras/.test(e)));
assert.ok(validarAlta({ ...pack, abierto: 12 }, pp).some(e => /menor que un envase/.test(e)));
assert.ok(validarAlta({ ...pack, contenido: 1 }, pp).some(e => /2 o más/.test(e)));

// Bolsa de alimento: se compra cerrada, se vende completa o por kilo.
const bolsa = { tipo: 'bolsa', nombre: 'Agro Can Adulto', contenido: 15, costoEnvase: 24000, envases: 2, presentaciones: presentacionesBase('bolsa', 15, 'bolsa') };
const pb = armar(bolsa);
assert.equal(pb.find(p => p.esBase).precioFinal, '2240.00');
assert.equal(pb.find(p => p.clave === 'envase').precioFinal, '30000.00');
const cb = cuerpoProducto(bolsa, pb);
assert.equal(cb.presentaciones.find(p => p.factor === 15).requiereCerrado, true);
assert.equal(stockInicial(bolsa), 30);

// Unidad.
const escoba = { tipo: 'unidad', nombre: 'Escoba', costoEnvase: 2000, envases: 10, presentaciones: presentacionesBase('unidad') };
const pe = armar(escoba);
assert.equal(pe.length, 1); assert.equal(pe[0].precioFinal, '2800.00');
const ce = cuerpoProducto(escoba, pe);
assert.deepEqual([ce.contenidoEnvase, ce.cantidadComprada, ce.controlEnvases], [1, '10', false]);
assert.equal(stockInicial(escoba), 10);

// Precio manual reemplaza al sugerido; precio 0 se rechaza.
const manual = armar({ ...bolsa, presentaciones: bolsa.presentaciones.map(p => p.esBase ? { ...p, precioManual: '2500' } : p) });
assert.equal(manual.find(p => p.esBase).precioFinal, '2500');
assert.equal(cuerpoProducto(bolsa, manual).presentaciones.find(p => p.factor === 1).porcentajeRecargo, null);
const cero = armar({ ...bolsa, presentaciones: bolsa.presentaciones.map(p => p.esBase ? { ...p, precioManual: '0' } : p) });
assert.ok(validarAlta(bolsa, cero).some(e => /precio válido/.test(e)));

// Validaciones generales.
const sinNada = validarAlta({ tipo: 'liquido', nombre: '', contenido: '', costoEnvase: '', envases: '1.5' }, []);
for (const t of [/nombre/, /cuánto trae/, /costo/, /entero/, /forma de venta/]) assert.ok(sinNada.some(e => t.test(e)), t);
assert.ok(validarAlta({ ...liquido, presentaciones: undefined }, pl.map(p => ({ ...p, activa: false }))).some(e => /forma de venta/.test(e)));

// Remito: el envase de compra debe quedar activo; índice de compra correcto.
const sinEnvase = pb.map(p => p.clave === 'envase' ? { ...p, activa: false } : p);
assert.ok(validarAlta(bolsa, sinEnvase, { modo: 'remito' }).some(e => /envase completo/.test(e)));
const dr = datosRemito(bolsa, pb);
assert.deepEqual([dr.tipoComercial, dr.contenidoEnvase, dr.presentacionCompraIndex], ['bolsa', 15, 1]);
assert.equal(datosRemito(escoba, pe).presentacionCompraIndex, 0);
assert.equal(datosRemito(liquido, pl).presentacionCompraIndex, 8, 'el tambor, después de 1 L, 1/2 L y las medidas de 2 a 20 L');

// Duplicados: código bloquea; nombre exige confirmación.
const catalogo = [{ id: 1, nombre: 'Escoba', codigo: '779', presentaciones: [{ codigos: [{ codigo: '780' }] }] }];
const dup = buscarDuplicados(catalogo, 'escoba', '780');
assert.equal(dup.porNombre.length, 1); assert.equal(dup.porCodigo.length, 1);
assert.ok(validarAlta(escoba, pe, { duplicados: dup }).some(e => /código de barras ya pertenece/.test(e)));
assert.ok(validarAlta(escoba, pe, { duplicados: { porNombre: dup.porNombre, porCodigo: [] } }).some(e => /Ya existe/.test(e)));
assert.deepEqual(validarAlta({ ...escoba, confirmarDuplicado: true }, pe, { duplicados: { porNombre: dup.porNombre, porCodigo: [] } }), []);

// Márgenes aprendidos del negocio (mediana); sin datos, los de por defecto.
const productos = [
  { tipoComercial: 'liquido', costo: '500', presentaciones: [{ factor: '1', precioVenta: '900' }, { factor: '5', precioVenta: '3500' }, { factor: '200', precioVenta: '130000' }] },
  { tipoComercial: 'liquido', costo: '1000', presentaciones: [{ factor: '1', precioVenta: '1700' }, { factor: '20', precioVenta: '27000' }] },
  { tipoComercial: 'liquido', costo: '0', presentaciones: [{ factor: '1', precioVenta: '999' }] },
  { tipoComercial: 'pack', costo: '100', presentaciones: [{ factor: '1', precioVenta: '150' }] }
];
const ml = margenesAprendidos(productos, 'liquido');
assert.equal(ml.aprendido, true); assert.equal(ml.suelto, 75); assert.equal(ml.envase, 35);
assert.deepEqual(margenesAprendidos(productos, 'bolsa'), { envase: 25, suelto: 40, aprendido: false });
assert.equal(margenesAprendidos(productos, 'pack').suelto, 40, 'un solo dato no alcanza');

// Precio sugerido con entradas inválidas.
assert.equal(precioSugerido({ costoEnvase: '', contenido: 200, factor: 1, margen: 40 }), null);
assert.equal(precioSugerido({ costoEnvase: 1000, contenido: 0, factor: 1, margen: 40 }), null);

console.log('OK: líquido 200 L (1-20 L), pack x12, bolsa, unidad, precios exactos, márgenes aprendidos, duplicados, validaciones y contrato del servidor.');
