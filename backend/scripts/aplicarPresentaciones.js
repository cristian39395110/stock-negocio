const fs=require('fs'),path=require('path');
require('dotenv').config({path:path.resolve(__dirname,'../.env')});
const db=require('../src/config/database'),migrate=require('./migrarPresentaciones');
const mysql=require('mysql2/promise'),assert=require('assert/strict');
(async()=>{
  const backup=process.argv[2];if(!backup||!fs.existsSync(backup)||fs.statSync(backup).size===0)throw new Error('Se requiere un respaldo SQL válido antes de aplicar.');
  const {host,port,username,password,database}=db.config;
  const c=await mysql.createConnection({host,port,user:username,password,database});
  const [tables]=await c.query('SHOW TABLES');const schema={};
  for(const row of tables){const table=Object.values(row)[0];const [cols]=await c.query('SHOW COLUMNS FROM ??',[table]);schema[table]=cols.map(v=>v.Field);}
  async function snapshot(){const output={};for(const [table,columns] of Object.entries(schema)){const [rows]=await c.query('SELECT ?? FROM ?? ORDER BY id',[columns,table]);output[table]={filas:rows.length,huella:require('crypto').createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return output;}
  const before=await snapshot();await migrate();const after=await snapshot();assert.deepEqual(after,before);
  console.log(JSON.stringify({base:database,respaldo:backup,tablasOriginalesVerificadas:Object.keys(before).length,datosOriginalesIntactos:true}));await c.end();await db.close();
})().catch(async e=>{console.error(e.message);await db.close();process.exit(1);});
