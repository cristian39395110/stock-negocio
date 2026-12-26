// Crea la tabla promocion_items (combos). Uso: node scripts/aplicarPromocionesCombo.js --aplicar
// Hacer antes un respaldo: node scripts/respaldarBase.js
// No toca tablas existentes; verifica que sus datos no cambien y se detiene ante cualquier duda.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const db=require('../src/config/database');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const sql=fs.readFileSync(path.join(__dirname,'promocionesCombo.pendiente.sql'),'utf8');
  const sentencia=sql.replace(/^--.*$/gm,'').trim().replace(/;$/,'');
  if(!/^CREATE TABLE promocion_items \(/.test(sentencia)||/\b(DROP|ALTER|DELETE|UPDATE|INSERT)\b/i.test(sentencia.replace(/ON (DELETE|UPDATE) (RESTRICT|CASCADE)/g,'')))throw new Error('Contenido inesperado en el SQL.');
  const q=async s=>(await db.query(s))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const existe=await q("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='promocion_items'");
  if(existe.length){console.log(`La tabla promocion_items ya existe en ${base}. No se hace nada.`);return;}
  const tablas=['promociones','productos','presentaciones_producto','ventas','detalles_venta'];
  const huella=async()=>{const r={};for(const t of tablas){const filas=await q(`SELECT * FROM \`${t}\` ORDER BY id`);r[t]={cantidad:filas.length,sha256:sha(JSON.stringify(filas))};}return r;};
  const antes=await huella();
  await q(sentencia);
  const despues=await huella();
  if(JSON.stringify(antes)!==JSON.stringify(despues))throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  const fks=await q("SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='promocion_items'");
  if(fks.length!==4)throw new Error('La tabla se creó pero las claves foráneas no son las esperadas. Revisala.');
  console.log(`Listo: promocion_items creada en ${base} con 4 claves foráneas. Datos existentes intactos (${tablas.map(t=>`${t}: ${despues[t].cantidad}`).join(', ')}).`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
