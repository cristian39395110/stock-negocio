// Agrega la foto del producto (productos.imagen, ruta relativa a /api/imagenes-productos).
// Uso: node scripts/aplicarImagenProducto.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega una columna vacía (NULL); verifica que los datos existentes no cambien.
// Los archivos de fotos se guardan en backend/imagenes-productos/ (incluirla en los respaldos del servidor).
const crypto=require('node:crypto');
const db=require('../src/config/database');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q=async s=>(await db.query(s))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const columnas=(await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='productos'")).map(c=>c.COLUMN_NAME);
  if(columnas.includes('imagen')){console.log(`La columna productos.imagen ya existe en ${base}. No se hace nada.`);return;}
  const huella=async()=>{const filas=await q('SELECT * FROM `productos` ORDER BY id');return {cantidad:filas.length,sha256:sha(JSON.stringify(filas.map(f=>{const {imagen,...resto}=f;return resto;})))};};
  const antes=await huella();
  await q('ALTER TABLE productos ADD COLUMN imagen VARCHAR(255) NULL DEFAULT NULL');
  const despues=await huella();
  if(JSON.stringify(antes)!==JSON.stringify(despues))throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(`Listo: productos.imagen creada en ${base}. ${despues.cantidad} productos existentes quedaron sin foto (NULL).`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
