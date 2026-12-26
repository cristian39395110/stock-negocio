import assert from 'node:assert/strict';
import { calcularPrecio } from '../src/services/precioPorcentaje.js';

for (const [factor, porcentaje, esperado] of [[0.5, 50, '750.00'], [1, 50, '1500.00'], [2, 45, '2900.00'], [5, 40, '7000.00'], [22, 35, '29700.00']]) {
  assert.equal(calcularPrecio({ costo: 1000, factor, porcentaje }), esperado);
}
assert.equal(calcularPrecio({ costo: '20000', divisor: 20, factor: 0.5, porcentaje: 50 }), '750.00');
assert.equal(calcularPrecio({ costo: '0.1', porcentaje: 5 }), '0.11');
assert.equal(calcularPrecio({ costo: '123.4567', porcentaje: '33.33', factor: '0.125' }), '20.58');
// Por defecto se redondea hacia arriba (pedido del negocio); también 'cercano' y 'abajo'.
for (const [redondeo, esperado] of [[0, '1537.00'], [10, '1540.00'], [50, '1550.00'], [100, '1600.00']]) {
  assert.equal(calcularPrecio({ costo: 1537, porcentaje: 0, redondeo }), esperado);
}
assert.equal(calcularPrecio({ costo: 1537, porcentaje: 0, redondeo: 100, direccion: 'cercano' }), '1500.00');
assert.equal(calcularPrecio({ costo: 1537, porcentaje: 0, redondeo: 100, direccion: 'abajo' }), '1500.00');
assert.equal(calcularPrecio({ costo: 1500, porcentaje: 0, redondeo: 100 }), '1500.00', 'un precio exacto no sube');
assert.throws(() => calcularPrecio({ costo: -1, porcentaje: 50 }));
assert.throws(() => calcularPrecio({ costo: 1, divisor: 0, porcentaje: 50 }));
assert.throws(() => calcularPrecio({ costo: 1, porcentaje: '', redondeo: 0 }));
assert.throws(() => calcularPrecio({ costo: 1, porcentaje: 50, redondeo: 25 }));
assert.throws(() => calcularPrecio({ costo: '99999999999999', porcentaje: 50 }));
console.log('OK: ejemplos, conversión de envases, precisión decimal, redondeos y validaciones.');
