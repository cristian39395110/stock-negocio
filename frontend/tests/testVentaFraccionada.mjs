import assert from 'node:assert/strict';
import { porPeso, porImporte, precioLinea, formatoCantidad, unidadesEntrada } from '../src/services/ventaFraccionada.js';

const kilo = { unidadBase: 'kg', factor: '1.000', precioVenta: '1500.00', stock: '20.000' };

// Por peso: 250, 400, 500 y 750 gramos; 1,5 kg.
for (const [g, total] of [['250', '375.00'], ['400', '600.00'], ['500', '750.00'], ['750', '1125.00']]) {
  const r = porPeso({ ...kilo, valor: g, unidadEntrada: 'g' });
  assert.equal(r.error, null);
  assert.equal(r.total, total, `${g} g`);
  assert.equal(r.base, (Number(g) / 1000).toFixed(3), `${g} g descuenta ${Number(g) / 1000} kg`);
  assert.equal(r.cantidad, r.base);
}
const kilo5 = porPeso({ ...kilo, valor: '1,5', unidadEntrada: 'kg' });
assert.deepEqual([kilo5.cantidad, kilo5.base, kilo5.total], ['1.500', '1.500', '2250.00']);

// Por importe: $600, $900 y $1.200.
for (const [importe, base] of [['600', '0.400'], ['900', '0.600'], ['1200', '0.800']]) {
  const r = porImporte({ ...kilo, importe });
  assert.equal(r.error, null);
  assert.equal(r.base, base, `$${importe}`);
  assert.equal(r.total, `${importe}.00`);
  assert.equal(r.ajustado, false);
}

// Redondeo al gramo con recálculo del importe: $1.000 a $1.500/kg = 667 g = $1.000,50.
const redondeo = porImporte({ ...kilo, importe: '1000' });
assert.deepEqual([redondeo.base, redondeo.total, redondeo.ajustado, redondeo.diferencia], ['0.667', '1000.50', true, '0.50']);
assert.equal(precioLinea('1500', redondeo.cantidad), redondeo.total, 'lo cobrado coincide con el stock descontado');

// Líquidos: 2 litros descuenta 2 L; 750 ml.
const litro = { unidadBase: 'litro', factor: '1', precioVenta: '1200', stock: '200' };
assert.deepEqual([porPeso({ ...litro, valor: '2', unidadEntrada: 'l' }).base, porPeso({ ...litro, valor: '2', unidadEntrada: 'l' }).total], ['2.000', '2400.00']);
assert.equal(porPeso({ ...litro, valor: '750', unidadEntrada: 'ml' }).base, '0.750');
assert.deepEqual(unidadesEntrada('litro').map(u => u.id), ['ml', 'l']);

// Validaciones: cero, negativos, texto, stock insuficiente y precio cero.
assert.ok(porPeso({ ...kilo, valor: '0', unidadEntrada: 'g' }).error);
assert.ok(porPeso({ ...kilo, valor: '-5', unidadEntrada: 'g' }).error);
assert.ok(porPeso({ ...kilo, valor: 'abc', unidadEntrada: 'g' }).error);
assert.ok(porImporte({ ...kilo, importe: '0' }).error);
assert.ok(porImporte({ ...kilo, importe: '-900' }).error);
assert.equal(porPeso({ ...kilo, valor: '25', unidadEntrada: 'kg' }).error, 'Stock insuficiente.');
assert.ok(porImporte({ ...kilo, precioVenta: '0', importe: '900' }).error);
assert.ok(porPeso({ ...kilo, valor: '0.0001', unidadEntrada: 'g' }).error, 'menos de un gramo');

// Precisión: precio con centavos y redondeo half-up igual al backend.
assert.equal(precioLinea('1234.56', '0.333'), '411.11');
assert.equal(precioLinea('999.99', '0.005'), '5.00');

// Presentación fraccionada con factor distinto de 1 (ej. medio kilo suelto a $800).
const medio = porPeso({ unidadBase: 'kg', factor: '0.5', precioVenta: '800', stock: '10', valor: '250', unidadEntrada: 'g' });
assert.deepEqual([medio.cantidad, medio.base, medio.total], ['0.500', '0.250', '400.00']);

// Formatos para el carrito.
assert.equal(formatoCantidad('0.400', 'kg'), '400 g');
assert.equal(formatoCantidad('1.500', 'kg'), '1,5 kg');
assert.equal(formatoCantidad('0.750', 'litro'), '750 ml');
assert.equal(formatoCantidad('2', 'litro'), '2 L');

console.log('OK: 250/400/500/750 g, 1,5 kg, $600/$900/$1.200, redondeo al gramo, litros, validaciones y precisión.');
