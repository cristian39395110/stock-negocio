const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');
require('dotenv').config({path:path.resolve(__dirname,'../.env')});
const mysql=require('mysql2/promise');
(async()=>{
  const backup=process.argv[2];if(!backup||!fs.existsSync(backup))throw new Error('Pasá la ruta del respaldo SQL.');
  const database=`presentaciones_migracion_test_${Date.now()}`;
  const config={host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASS||''};
  const conn=await mysql.createConnection(config);await conn.query('CREATE DATABASE ??',[database]);await conn.end();
  const load=spawnSync(process.env.MYSQL_PATH||'C:/xampp/mysql/bin/mysql.exe',['--host',config.host,'--port',String(config.port),'--user',config.user,database],{input:fs.readFileSync(backup),env:{...process.env,MYSQL_PWD:config.password},windowsHide:true,maxBuffer:50*1024*1024});
  if(load.status!==0)throw new Error(load.stderr?.toString()||'Falló la restauración de prueba.');
  const target=await mysql.createConnection({...config,database});
  const counts=async()=>{const out={};for(const t of ['productos','ventas','detalles_venta','cajas','stock_movimientos']){const [[row]]=await target.query('SELECT COUNT(*) n FROM ??',[t]);out[t]=row.n;}return out;};
  const before=await counts();
  const preservedColumns={};
  for(const table of Object.keys(before)){const [columns]=await target.query('SHOW COLUMNS FROM ??',[table]);preservedColumns[table]=columns.map(c=>c.Field);}
  async function fingerprint(){const out={};for(const [table,columns] of Object.entries(preservedColumns)){const [rows]=await target.query('SELECT ?? FROM ?? ORDER BY id',[columns,table]);out[table]=require('crypto').createHash('sha256').update(JSON.stringify(rows)).digest('hex');}return out;}
  const original=await fingerprint();
  for(let i=0;i<2;i++){
    const result=spawnSync(process.execPath,[path.resolve(__dirname,'migrarPresentaciones.js')],{cwd:path.resolve(__dirname,'..'),env:{...process.env,DB_NAME:database},windowsHide:true,encoding:'utf8'});
    if(result.status!==0)throw new Error(result.stderr||result.stdout);console.log(result.stdout.trim());
  }
  const after=await counts();require('assert/strict').deepEqual(after,before);
  require('assert/strict').deepEqual(await fingerprint(),original);
  const [[p]]=await target.query('SELECT COUNT(*) n FROM productos');const [[pr]]=await target.query('SELECT COUNT(*) n FROM presentaciones_producto WHERE esBase=1');require('assert/strict').equal(p.n,pr.n);
  await target.end();console.log(JSON.stringify({database,filasAntes:before,filasDespues:after,migracionIdempotente:true}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
