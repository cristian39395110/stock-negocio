// Agrega el rubro del negocio (forrajería, ferretería, almacén…) a la tabla forrajerias.
// Uso: node scripts/aplicarRubro.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega una columna con valor por defecto 'forrajeria'; verifica que los datos existentes no cambien.
const crypto=require('node:crypto');
const db=require('../src/config/database');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q=async s=>(await db.query(s))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const columnas=(await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='forrajerias'")).map(c=>c.COLUMN_NAME);
  if(columnas.includes('rubro')){console.log(`La columna forrajerias.rubro ya existe en ${base}. No se hace nada.`);return;}
  const huella=async()=>{const filas=await q('SELECT * FROM `forrajerias` ORDER BY id');return {cantidad:filas.length,sha256:sha(JSON.stringify(filas.map(f=>{const {rubro,...resto}=f;return resto;})))};};
  const antes=await huella();
  await q("ALTER TABLE forrajerias ADD COLUMN rubro VARCHAR(30) NOT NULL DEFAULT 'forrajeria' AFTER nombre");
  const despues=await huella();
  if(JSON.stringify(antes)!==JSON.stringify(despues))throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(`Listo: forrajerias.rubro creada en ${base}. ${despues.cantidad} negocios existentes quedaron como 'forrajeria'.`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
