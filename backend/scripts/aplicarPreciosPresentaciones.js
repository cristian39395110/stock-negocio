const fs=require('fs');
const crypto=require('crypto');
const assert=require('node:assert/strict');
const db=require('../src/config/database');
async function main(){
  const respaldo=process.argv[2];
  if(!respaldo||!fs.existsSync(respaldo)||!fs.statSync(respaldo).size)throw new Error('Se requiere un respaldo previo no vacío.');
  const qi=db.getQueryInterface(), anteriores=await qi.describeTable('presentaciones_producto');
  const campos=Object.keys(anteriores);
  const snapshot=async()=>{const [rows]=await db.query(`SELECT ${campos.map(c=>qi.quoteIdentifier(c)).join(',')} FROM presentaciones_producto ORDER BY id`);return {filas:rows.length,hash:crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex')};};
  const antes=await snapshot();
  const definiciones={modoPrecio:"ENUM('manual','porcentaje') NOT NULL DEFAULT 'manual'",porcentajeRecargo:'DECIMAL(10,2) NULL',redondeoPrecio:'SMALLINT UNSIGNED NOT NULL DEFAULT 0'};
  const faltantes=Object.keys(definiciones).filter(c=>!anteriores[c]);
  if(faltantes.length)await db.query(`ALTER TABLE presentaciones_producto ${faltantes.map(c=>`ADD COLUMN ${qi.quoteIdentifier(c)} ${definiciones[c]}`).join(', ')}`);
  const actuales=await qi.describeTable('presentaciones_producto');
  for(const campo of Object.keys(definiciones))assert.ok(actuales[campo]);
  assert.deepEqual(await snapshot(),antes,'Los datos previos deben conservarse exactamente.');
  console.log(JSON.stringify({base:db.config.database,columnasAgregadas:faltantes,presentacionesVerificadas:antes.filas,datosPreviosIntactos:true,respaldo}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.close());
