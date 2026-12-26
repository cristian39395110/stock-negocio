// Datos para cobrar por transferencia (alias, CVU/CBU, titular y banco) en la tabla forrajerias.
// Uso: node scripts/aplicarDatosCobro.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega columnas vacías (NULL); verifica que los datos existentes no cambien.
const crypto=require('node:crypto');
const db=require('../src/config/database');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const NUEVAS={cobroAlias:'VARCHAR(20)',cobroCbu:'VARCHAR(22)',cobroTitular:'VARCHAR(120)',cobroBanco:'VARCHAR(60)'};

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q=async s=>(await db.query(s))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const columnas=(await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='forrajerias'")).map(c=>c.COLUMN_NAME);
  const faltan=Object.keys(NUEVAS).filter(c=>!columnas.includes(c));
  if(!faltan.length){console.log(`Las columnas de cobro ya existen en ${base}. No se hace nada.`);return;}
  const huella=async()=>{const filas=await q('SELECT * FROM `forrajerias` ORDER BY id');return {cantidad:filas.length,sha256:sha(JSON.stringify(filas.map(f=>{const r={...f};for(const c of Object.keys(NUEVAS))delete r[c];return r;})))};};
  const antes=await huella();
  await q(`ALTER TABLE forrajerias ${faltan.map(c=>`ADD COLUMN ${c} ${NUEVAS[c]} NULL DEFAULT NULL`).join(', ')}`);
  const despues=await huella();
  if(JSON.stringify(antes)!==JSON.stringify(despues))throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(`Listo: ${faltan.join(', ')} creadas en ${base}. ${despues.cantidad} negocios existentes quedaron sin datos de cobro (NULL).`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
