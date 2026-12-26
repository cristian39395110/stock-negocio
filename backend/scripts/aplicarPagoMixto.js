// Agrega el desglose del pago mixto (efectivo + transferencia) a la tabla ventas.
// Uso: node scripts/aplicarPagoMixto.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega dos columnas opcionales; verifica que los datos existentes no cambien.
const crypto=require('node:crypto');
const db=require('../src/config/database');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q=async s=>(await db.query(s))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const columnas=(await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ventas'")).map(c=>c.COLUMN_NAME);
  const faltan=['montoEfectivo','montoTransferencia'].filter(c=>!columnas.includes(c));
  if(!faltan.length){console.log(`Las columnas del pago mixto ya existen en ${base}. No se hace nada.`);return;}
  if(faltan.length!==2)throw new Error(`Estado parcial inesperado: falta solo ${faltan.join(', ')}. Revisalo manualmente.`);
  const huella=async()=>{const r={};for(const t of ['ventas','detalles_venta','cajas','movimientos_caja']){const filas=await q(`SELECT * FROM \`${t}\` ORDER BY id`);r[t]={cantidad:filas.length,sha256:sha(JSON.stringify(filas.map(f=>{const {montoEfectivo,montoTransferencia,...resto}=f;return resto;})))};}return r;};
  const antes=await huella();
  await q("ALTER TABLE ventas ADD COLUMN montoEfectivo DECIMAL(12,2) NULL DEFAULT NULL AFTER medioPago, ADD COLUMN montoTransferencia DECIMAL(12,2) NULL DEFAULT NULL AFTER montoEfectivo");
  const despues=await huella();
  if(JSON.stringify(antes)!==JSON.stringify(despues))throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(`Listo: ventas.montoEfectivo y ventas.montoTransferencia creadas en ${base}. Datos existentes intactos (${Object.entries(despues).map(([t,v])=>`${t}: ${v.cantidad}`).join(', ')}).`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
