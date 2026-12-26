const assert = require('node:assert/strict');
const {normalizarCarga} = require('../src/services/cargaFraccionadaService');
for (const tipoComercial of ['liquido', 'bolsa']) {
  const p = normalizarCarga({tipoComercial, modoCarga:'directo', cantidadDisponible:'200.125', costoCompra:'1000.1234', contenidoEnvase:22, cantidadComprada:10});
  assert.equal(p.contenidoEnvase, 1);
  assert.equal(p.cantidadComprada, '200.125');
  assert.equal(p.costoCompra, '1000.1234');
  assert.equal(p.controlEnvases, false);
  assert.equal(p.unidadBase, tipoComercial === 'liquido' ? 'litro' : 'kg');
  assert.throws(() => normalizarCarga({...p, envasesAbiertos:[5]}));
  assert.throws(() => normalizarCarga({...p, controlEnvases:true}));
  assert.throws(() => normalizarCarga({...p, cantidadDisponible:'1.0001'}));
  assert.throws(() => normalizarCarga({...p, costoCompra:-1}));
}
const anterior = {tipoComercial:'bolsa', contenidoEnvase:22, cantidadComprada:10};
assert.equal(normalizarCarga(anterior), anterior);
assert.equal(normalizarCarga({...anterior, modoCarga:'envases'}).controlEnvases, true);
assert.throws(() => normalizarCarga({modoCarga:'directo', tipoComercial:'pack'}));
console.log('OK: carga directa exacta, rechazo de modalidades mezcladas y compatibilidad de altas anteriores.');
