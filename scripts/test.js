const {spawnSync} = require('node:child_process');
const path = require('node:path');
const cwd=path.resolve(__dirname,'../backend');
if (!/test/i.test(process.env.DB_NAME||'')) {console.error('Definí DB_NAME con una base exclusiva cuyo nombre incluya test. No se ejecutan pruebas sobre datos del negocio.');process.exit(1);}
const testEnv={...process.env,DB_NAME:`${process.env.DB_NAME.slice(0,40)}_${Date.now()}`,NODE_ENV:'test',MERCADOPAGO_MOCK:'true'};
const setup=spawnSync(process.execPath,['scripts/prepararBasePruebas.js'],{cwd,stdio:'inherit',windowsHide:true,env:testEnv});
if(setup.status!==0)process.exit(setup.status||1);
for(const test of ['testImportadorYPrecios.js','testSuscripciones.js','testMultiempresaAislamiento.js','testApiSeguridad.js','testComercio.js','testSuscripcionPanel.js','testCatalogoReferencia.js','testModoFacilPermisos.js','testCarniceria.js']) {
  const result=spawnSync(process.execPath,[`tests/${test}`],{cwd,stdio:'inherit',windowsHide:true,env:{...testEnv,MERCADOPAGO_MOCK:test==='testApiSeguridad.js'?'false':'true'}});
  if(result.status!==0)process.exit(result.status||1);
}
