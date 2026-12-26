const assert = require('node:assert/strict');
const {validar,nombreVisual} = require('../src/services/productoDescripcionService');
for (const [nombre,contenidoFisico,unidadMedida,tipoEnvase] of [
 ['Coca-Cola',500,'ml','Botella'], ['Coca-Cola','2,25','L','Botella'],
 ['Arroz Gallo',1,'kg','Paquete'], ['Nutricar Adulto',22,'kg','Bolsa'],
 ['Cable',100,'m','Rollo'], ['Personalizado','0.125','palmos','Sobre especial']
]) {
 const input={nombre,contenidoFisico,unidadMedida,tipoEnvase};
 const data=validar(input);
 assert.equal(Number(data.contenidoFisico),Number(String(contenidoFisico).replace(',','.')));
 const p={nombre,...data};
 assert.ok(nombreVisual(p).includes(tipoEnvase));
 assert.equal(p.nombre,nombre);
 assert.equal(nombreVisual(p),nombreVisual({...p}));
}
assert.deepEqual(validar({}),{});
assert.equal(nombreVisual({nombre:'Antiguo'}),'Antiguo');
assert.deepEqual(validar({tipoEnvase:'Lata'}, {contenidoFisico:'500.000',unidadMedida:'ml'}),{tipoEnvase:'Lata'});
assert.deepEqual(validar({contenidoFisico:'',unidadMedida:''},{contenidoFisico:500,unidadMedida:'ml'}),{contenidoFisico:null,unidadMedida:null});
for (const value of [-1,0,'abc','1.0001',{},'999999999999999']) assert.throws(()=>validar({contenidoFisico:value,unidadMedida:'kg'}));
assert.throws(()=>validar({contenidoFisico:1}));
assert.throws(()=>validar({unidadMedida:'kg'}));
assert.throws(()=>validar({tipoEnvase:'x'.repeat(61)}));
assert.throws(()=>validar({tipoEnvase:'a\nb'}));
assert.throws(()=>validar({unidadMedida:[],contenidoFisico:1}));
console.log('OK: contenido decimal, medidas/envases personalizados, edicion parcial, registros antiguos y entradas invalidas.');
