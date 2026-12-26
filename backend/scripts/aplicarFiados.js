// Fiados (cuenta corriente de clientes).
// Uso: node scripts/aplicarFiados.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega: 4 tablas nuevas (clientes_cuenta, items_cuenta, pagos_cuenta, plazos_cuenta), el medio de pago "fiado",
// la columna opcional ventas.clienteCuentaId y clientes_cuenta.fechaLimitePago (si la tabla ya existía de antes).
// Verifica que los datos existentes no cambien. Se puede correr más de una vez.
const crypto=require('node:crypto');
require('dotenv').config({path:require('path').resolve(__dirname,'../.env')});
const db=require('../src/config/database');
const {ClienteCuenta,ItemCuenta,PagoCuenta,PlazoCuenta}=require('../src/models');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const MEDIOS="'efectivo','mercado_pago','transferencia','debito','credito','mixto','fiado'";

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q=async(s,r)=>(await db.query(s,{replacements:r}))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const columnas=await q("SELECT COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='ventas'");
  if(!columnas.length)throw new Error(`No existe la tabla ventas en ${base}.`);
  const medio=columnas.find(c=>c.COLUMN_NAME==='medioPago');
  const tieneFiado=/'fiado'/.test(medio.COLUMN_TYPE),tieneCliente=columnas.some(c=>c.COLUMN_NAME==='clienteCuentaId');
  const huella=async()=>{const r={};for(const t of ['ventas','detalles_venta','cajas','movimientos_caja','productos']){const filas=await q(`SELECT * FROM \`${t}\` ORDER BY id`);r[t]={cantidad:filas.length,sha256:sha(JSON.stringify(filas.map(f=>{const {clienteCuentaId,...resto}=f;return resto;})))};}return r;};
  const antes=await huella();
  const hechos=[];
  for(const modelo of [ClienteCuenta,ItemCuenta,PagoCuenta,PlazoCuenta]){
    const existe=(await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',[modelo.getTableName()]))[0].n>0;
    if(!existe){await modelo.sync();hechos.push(`tabla ${modelo.getTableName()}`);}
  }
  // Bases que ya tenían la primera versión de fiados (sin fecha de pago).
  const tieneFecha=(await q("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='clientes_cuenta' AND COLUMN_NAME='fechaLimitePago'"))[0].n>0;
  if(!tieneFecha){
    const clientesAntes=sha(JSON.stringify(await q('SELECT * FROM clientes_cuenta ORDER BY id')));
    await q('ALTER TABLE clientes_cuenta ADD COLUMN fechaLimitePago DATE NULL DEFAULT NULL');
    const clientesDespues=sha(JSON.stringify((await q('SELECT * FROM clientes_cuenta ORDER BY id')).map(({fechaLimitePago,...resto})=>resto)));
    if(clientesAntes!==clientesDespues)throw new Error('Los clientes de fiado cambiaron al agregar la fecha de pago: revisá manualmente.');
    hechos.push('clientes_cuenta.fechaLimitePago');
  }
  // Bases con plazos_cuenta sin los datos de extensiones hechas sin internet.
  const colsPlazo=(await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='plazos_cuenta'")).map(c=>c.COLUMN_NAME);
  if(!colsPlazo.includes('offlineUuid')){
    await q('ALTER TABLE plazos_cuenta ADD COLUMN offlineUuid VARCHAR(100) NULL DEFAULT NULL, ADD COLUMN fechaOffline DATETIME NULL DEFAULT NULL, ADD INDEX plazos_cuenta_forrajeria_offline (forrajeriaId, offlineUuid)');
    hechos.push('plazos_cuenta.offlineUuid');
  }
  if(!tieneFiado){
    if(medio.IS_NULLABLE!=='NO')throw new Error('ventas.medioPago no tiene la definición esperada (NOT NULL). Revisalo manualmente.');
    await q(`ALTER TABLE ventas MODIFY COLUMN medioPago ENUM(${MEDIOS}) NOT NULL DEFAULT 'efectivo'`);
    hechos.push('medio de pago "fiado"');
  }
  if(!tieneCliente){
    await q('ALTER TABLE ventas ADD COLUMN clienteCuentaId INT NULL DEFAULT NULL, ADD INDEX ventas_forrajeria_cliente_cuenta (forrajeriaId, clienteCuentaId)');
    hechos.push('ventas.clienteCuentaId');
  }
  const despues=await huella();
  if(JSON.stringify(antes)!==JSON.stringify(despues))throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(hechos.length
    ?`Listo en ${base}: ${hechos.join(', ')}. Datos existentes intactos (${Object.entries(despues).map(([t,v])=>`${t}: ${v.cantidad}`).join(', ')}).`
    :`Los fiados ya estaban aplicados en ${base}. No se hace nada.`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
