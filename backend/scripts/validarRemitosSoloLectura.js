// Auditoría de solo lectura. No importa app/server/modelos ni ejecuta DDL/DML.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {QueryTypes}=require('sequelize');
const db=require('../src/config/database');
const sql=fs.readFileSync(path.join(__dirname,'remitosIA.pendiente.sql'),'utf8');
async function select(query,replacements={}){
  if(!/^SELECT\s/i.test(query.trim()))throw new Error('Solo se permiten SELECT');
  return db.query(query,{replacements,type:QueryTypes.SELECT});
}
async function main(){
  const informe={fechaUTC:new Date().toISOString(),archivo:'backend/scripts/remitosIA.pendiente.sql',sha256:crypto.createHash('sha256').update(sql).digest('hex')};
  informe.servidor=(await select('SELECT DATABASE() AS base, VERSION() AS version, @@version_comment AS distribucion, @@foreign_key_checks AS foreignKeyChecks, @@sql_mode AS sqlMode'))[0];
  const existentes=['forrajerias','usuarios','proveedores','productos','presentaciones_producto','stock_movimientos'];
  const nuevas=['remitos_ia','remitos_ia_detalle','asociaciones_producto_proveedor'];
  const tablas=await select('SELECT TABLE_NAME,ENGINE,TABLE_TYPE,TABLE_ROWS,DATA_LENGTH,INDEX_LENGTH,CREATE_OPTIONS FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (:tablas)',{tablas:[...existentes,...nuevas]});
  informe.tablas=tablas;
  const columnas=await select('SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,DATA_TYPE,IS_NULLABLE,EXTRA FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (:tablas)',{tablas:existentes});
  const indices=await select('SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME,SUB_PART,INDEX_TYPE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE()',{ });
  const tiposNuevos=new Map();
  const fks=[];
  for(const m of sql.matchAll(/CREATE TABLE\s+(\w+)\s*\(([\s\S]*?)\) ENGINE=/g)){
    const [,tabla,body]=m;
    for(const c of body.matchAll(/(?:^|,|\n)\s*(\w+)\s+(INT(?:\(\d+\))?(?: UNSIGNED)?|CHAR\(\d+\)|VARCHAR\(\d+\)|DECIMAL\(\d+,\d+\)|DATETIME|DATE|JSON|TEXT|BOOLEAN)(?=\s|,|$)/gi))tiposNuevos.set(`${tabla}.${c[1]}`,c[2].toLowerCase());
    for(const fk of body.matchAll(/FOREIGN KEY\s*\(([^)]+)\)\s*REFERENCES\s*`?(\w+)`?\s*\(([^)]+)\)/gi)){
      const cols=s=>s.split(',').map(x=>x.replace(/`/g,'').trim());
      fks.push({tabla,columnas:cols(fk[1]),referencia:fk[2],columnasReferencia:cols(fk[3])});
    }
  }
  const tipo=(t,c)=>tiposNuevos.get(`${t}.${c}`)||columnas.find(x=>x.TABLE_NAME===t&&x.COLUMN_NAME===c)?.COLUMN_TYPE;
  const normalizar=t=>t?.toLowerCase().replace(/\(\d+\)/g,'').replace(/\s+/g,' ').trim();
  informe.clavesForaneas=fks.map(f=>({...f,pares:f.columnas.map((c,i)=>({origen:c,tipoOrigen:tipo(f.tabla,c),destino:f.columnasReferencia[i],tipoDestino:tipo(f.referencia,f.columnasReferencia[i]),compatible:!!tipo(f.tabla,c)&&normalizar(tipo(f.tabla,c))===normalizar(tipo(f.referencia,f.columnasReferencia[i]))}))}));
  const propuestas=[...sql.matchAll(/ALTER TABLE `([^`]+)` ADD UNIQUE INDEX `([^`]+)` \(([^)]+)\)/g)].map(m=>({tabla:m[1],nombre:m[2],columnas:m[3].split(',').map(c=>c.replace(/`/g,'').trim())}));
  informe.indicesPropuestos=[];
  for(const p of propuestas){
    const cols=p.columnas.map(c=>'`'+c+'`').join(',');
    const [duplicados]=await select(`SELECT COUNT(*) AS grupos FROM (SELECT ${cols} FROM \`${p.tabla}\` GROUP BY ${cols} HAVING COUNT(*)>1) d`);
    const [nulos]=await select(`SELECT COUNT(*) AS filas FROM \`${p.tabla}\` WHERE ${p.columnas.map(c=>'`'+c+'` IS NULL').join(' OR ')}`);
    const groups=new Map();for(const i of indices.filter(i=>i.TABLE_NAME===p.tabla&&Number(i.NON_UNIQUE)===0)){if(!groups.has(i.INDEX_NAME))groups.set(i.INDEX_NAME,[]);groups.get(i.INDEX_NAME).push(i);}
    const equivalentes=[...groups.entries()].filter(([,g])=>g.sort((a,b)=>a.SEQ_IN_INDEX-b.SEQ_IN_INDEX).map(i=>i.COLUMN_NAME).join(',')===p.columnas.join(',')&&g.every(i=>i.SUB_PART===null)).map(([n])=>n);
    informe.indicesPropuestos.push({...p,duplicados:Number(duplicados.grupos),filasConNulos:Number(nulos.filas),nombreYaExiste:indices.some(i=>i.TABLE_NAME===p.tabla&&i.INDEX_NAME===p.nombre),equivalentes});
  }
  const nombres=[...sql.matchAll(/(?:UNIQUE KEY|KEY|ADD UNIQUE INDEX)\s+`?(\w+)`?\s*\(/g)].map(m=>m[1]);
  informe.nombresIndicesExistentes=indices.filter(i=>nombres.includes(i.INDEX_NAME));
  informe.indicesPadresExistentes=indices.filter(i=>existentes.includes(i.TABLE_NAME)&&i.INDEX_NAME==='PRIMARY');
  informe.indicesReferencia=informe.clavesForaneas.map(f=>{
    const grupos=new Map();for(const i of indices.filter(i=>i.TABLE_NAME===f.referencia)){if(!grupos.has(i.INDEX_NAME))grupos.set(i.INDEX_NAME,[]);grupos.get(i.INDEX_NAME).push(i);}
    const actuales=[...grupos.entries()].filter(([,g])=>{const orden=g.sort((a,b)=>a.SEQ_IN_INDEX-b.SEQ_IN_INDEX);return orden.slice(0,f.columnasReferencia.length).map(i=>i.COLUMN_NAME).join(',')===f.columnasReferencia.join(',')&&orden.every(i=>i.INDEX_TYPE==='BTREE'&&i.SUB_PART===null);}).map(([nombre])=>nombre);
    const previsto=propuestas.find(p=>p.tabla===f.referencia&&p.columnas.join(',')===f.columnasReferencia.join(','));
    const nuevo=f.referencia==='remitos_ia'&&f.columnasReferencia.join(',')==='forrajeriaId,id';
    return {tabla:f.tabla,referencia:f.referencia,columnas:f.columnasReferencia,indicesActuales:actuales,indicePrevisto:previsto?.nombre||(nuevo?'uq_remito_tenant_id':null),cubierto:!!actuales.length||!!previsto||nuevo};
  });
  const contadores={};const nombresFK=fks.map(f=>`${f.tabla}_ibfk_${contadores[f.tabla]=(contadores[f.tabla]||0)+1}`);
  informe.nombresFKEnConflicto=await select('SELECT TABLE_NAME,CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND CONSTRAINT_NAME IN (:nombres)',{nombres:nombresFK});
  informe.tablasNuevasExistentes=tablas.filter(t=>nuevas.includes(t.TABLE_NAME));
  informe.columnasReferenciadas=columnas.filter(c=>fks.some(f=>f.referencia===c.TABLE_NAME&&f.columnasReferencia.includes(c.COLUMN_NAME)));
  informe.particiones=await select('SELECT TABLE_NAME,PARTITION_NAME FROM information_schema.PARTITIONS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (:tablas) AND PARTITION_NAME IS NOT NULL',{tablas:existentes});
  informe.datosExistentes=[];
  const controles=[
    ['usuarios_sin_negocio','SELECT COUNT(*) AS cantidad FROM usuarios h LEFT JOIN forrajerias p ON p.id=h.forrajeriaId WHERE h.forrajeriaId IS NOT NULL AND p.id IS NULL'],
    ...['proveedores','productos','presentaciones_producto','stock_movimientos'].map(t=>[t+'_sin_negocio',`SELECT COUNT(*) AS cantidad FROM ${t} h LEFT JOIN forrajerias p ON p.id=h.forrajeriaId WHERE p.id IS NULL`]),
    ['productos_proveedor_ajeno_o_inexistente','SELECT COUNT(*) AS cantidad FROM productos h LEFT JOIN proveedores p ON p.id=h.proveedorId AND p.forrajeriaId=h.forrajeriaId WHERE h.proveedorId IS NOT NULL AND p.id IS NULL'],
    ...['presentaciones_producto','stock_movimientos'].map(t=>[t+'_producto_ajeno_o_inexistente',`SELECT COUNT(*) AS cantidad FROM ${t} h LEFT JOIN productos p ON p.id=h.productoId AND p.forrajeriaId=h.forrajeriaId WHERE p.id IS NULL`]),
    ['stock_presentacion_ajena_o_inexistente','SELECT COUNT(*) AS cantidad FROM stock_movimientos h LEFT JOIN presentaciones_producto p ON p.id=h.presentacionId AND p.productoId=h.productoId AND p.forrajeriaId=h.forrajeriaId WHERE h.presentacionId IS NOT NULL AND p.id IS NULL']
  ];
  for(const [nombre,q] of controles)informe.datosExistentes.push({control:nombre,cantidad:Number((await select(q))[0].cantidad)});
  informe.clavesExistentes=await select('SELECT CONSTRAINT_NAME,TABLE_NAME,COLUMN_NAME,REFERENCED_TABLE_NAME,REFERENCED_COLUMN_NAME,ORDINAL_POSITION FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL AND TABLE_NAME IN (:tablas)',{tablas:existentes});
  informe.dbSyncConfigurado=process.env.DB_SYNC==='true';
  informe.lecturaCompleta=true;
  const destino=path.resolve(__dirname,'../../docs/VALIDACION_REMITOS_MYSQL.json');
  fs.writeFileSync(destino,JSON.stringify(informe,null,2)+'\n');
  console.log(JSON.stringify(informe,null,2));
}
main().catch(e=>{console.error('Validación no completada:',e.name,e.original?.code||'');process.exitCode=1;}).finally(()=>db.close());
