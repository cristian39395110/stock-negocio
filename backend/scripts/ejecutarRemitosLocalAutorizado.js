// Ejecutor exclusivo de la migración aprobada para la instalación local actual.
// No importa server/app/modelos; no ejecuta sync, seeds, borrados ni reparaciones.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const db=require('../src/config/database');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const destino=path.resolve(__dirname,'../../docs/EJECUCION_REMITOS_LOCAL.json');
const informe={fechaUTC:new Date().toISOString(),aplicadas:[],estado:'verificando',sinRespaldo:'El usuario indicó que no requiere respaldo en su base local de pruebas.'};
const guardar=()=>fs.writeFileSync(destino,JSON.stringify(informe,null,2)+'\n');
async function main(){
  if(process.argv[2]!=='--ejecutar-local-autorizado')throw new Error('Requiere ejecución local expresamente autorizada.');
  if(db.config.host!=='127.0.0.1'||Number(db.config.port)!==3306||db.config.database!=='forrajeria_saas'||process.env.NODE_ENV==='production'||process.env.DB_SYNC!=='false')throw new Error('Destino o DB_SYNC incompatible con la autorización local.');
  const sql=fs.readFileSync(path.join(__dirname,'remitosIA.pendiente.sql'),'utf8');
  informe.sha256=sha(sql);
  if(informe.sha256!=='0d1b8f335db333cde738e67609333f97b697316f29c4d68aa8d20e5c0c93e92f')throw new Error('El SQL cambió respecto del archivo auditado.');
  const sentencias=sql.replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
  if(sentencias.length!==7||sentencias.slice(0,4).some(s=>!s.startsWith('ALTER TABLE '))||sentencias.slice(4).some(s=>!s.startsWith('CREATE TABLE ')))throw new Error('Contenido inesperado.');
  const conn=await db.connectionManager.getConnection();
  try{
    const q=async(s,args=[])=>{const [rows]=await conn.promise().query(s,args);return rows;};
    const [servidor]=await q('SELECT DATABASE() AS base,@@hostname AS hostname,@@port AS puerto,@@datadir AS directorio,VERSION() AS version,@@foreign_key_checks AS foreignKeyChecks');
    informe.servidor={...servidor,remoto:conn.stream.remoteAddress,puertoRemoto:conn.stream.remotePort,dbSync:process.env.DB_SYNC};
    if(conn.stream.remoteAddress!=='127.0.0.1'||conn.stream.remotePort!==3306||servidor.base!=='forrajeria_saas'||servidor.hostname!=='LAPTOP-7E5QJS7A'||servidor.directorio.replace(/\\/g,'/').toLowerCase()!=='c:/xampp/mysql/data/'||Number(servidor.foreignKeyChecks)!==1)throw new Error('La conexión no coincide con el servidor local verificado.');
    const existentes=await q("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('remitos_ia','remitos_ia_detalle','asociaciones_producto_proveedor')");
    if(existentes.length)throw new Error('Ya existen objetos de la migración; se detiene sin reintentar.');
    informe.filasAntes={};
    for(const t of ['productos','ventas','usuarios','presentaciones_producto','stock_movimientos']){const rows=await q(`SELECT * FROM \`${t}\` ORDER BY id`);informe.filasAntes[t]={cantidad:rows.length,sha256:sha(JSON.stringify(rows))};}
    informe.estado='ejecutando';guardar();
    for(const [i,s] of sentencias.entries()){
      informe.sentenciaEnCurso=i+1;guardar();
      await q(s);
      informe.aplicadas.push({numero:i+1,descripcion:s.split('\n')[0]});guardar();
      console.log(`Aplicada ${i+1}/7: ${s.split('\n')[0]}`);
    }
    informe.filasDespues={};
    for(const t of Object.keys(informe.filasAntes)){const rows=await q(`SELECT * FROM \`${t}\` ORDER BY id`);informe.filasDespues[t]={cantidad:rows.length,sha256:sha(JSON.stringify(rows))};}
    informe.datosPreservados=JSON.stringify(informe.filasAntes)===JSON.stringify(informe.filasDespues);
    informe.tablas=await q("SELECT TABLE_NAME,ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('remitos_ia','remitos_ia_detalle','asociaciones_producto_proveedor')");
    informe.indices=await q("SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND (TABLE_NAME IN ('remitos_ia','remitos_ia_detalle','asociaciones_producto_proveedor') OR INDEX_NAME IN ('uq_remito_proveedores','uq_remito_productos','uq_remito_presentaciones_producto','uq_remito_stock_movimientos')) ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX");
    informe.fks=await q("SELECT k.TABLE_NAME,k.CONSTRAINT_NAME,k.COLUMN_NAME,k.REFERENCED_TABLE_NAME,k.REFERENCED_COLUMN_NAME,k.ORDINAL_POSITION,r.UPDATE_RULE,r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME WHERE k.CONSTRAINT_SCHEMA=DATABASE() AND k.TABLE_NAME IN ('remitos_ia','remitos_ia_detalle','asociaciones_producto_proveedor') AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME,k.CONSTRAINT_NAME,k.ORDINAL_POSITION");
    const numFK=new Set(informe.fks.map(f=>f.TABLE_NAME+':'+f.CONSTRAINT_NAME)).size;
    const nombres=['uq_remito_proveedores','uq_remito_productos','uq_remito_presentaciones_producto','uq_remito_stock_movimientos'];
    if(!informe.datosPreservados||informe.tablas.length!==3||informe.tablas.some(t=>t.ENGINE!=='InnoDB')||numFK!==14||informe.fks.length!==25||informe.fks.some(f=>f.UPDATE_RULE!=='RESTRICT'||f.DELETE_RULE!=='RESTRICT')||nombres.some(n=>!informe.indices.some(i=>i.INDEX_NAME===n&&Number(i.NON_UNIQUE)===0)))throw new Error('La comprobación posterior necesita revisión. No se harán reparaciones automáticas.');
    informe.estado='completada_y_verificada';delete informe.sentenciaEnCurso;guardar();
    console.log('Verificación OK: 3 tablas InnoDB, 4 índices UNIQUE, 14 FK/25 columnas, datos existentes preservados.');
  }finally{await db.connectionManager.releaseConnection(conn);}
}
main().catch(e=>{informe.estado='detenida';informe.error={nombre:e.name,codigo:e.original?.code||e.code||null,mensaje:e.original?.sqlMessage||e.message};guardar();console.error('DETENIDO; no se reintenta ni revierte destructivamente:',informe.error);console.error('Sentencias aplicadas:',informe.aplicadas.map(s=>s.numero));process.exitCode=1;}).finally(()=>db.close());
