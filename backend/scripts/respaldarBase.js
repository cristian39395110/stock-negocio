const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');
require('dotenv').config({path:path.resolve(__dirname,'../.env')});
const directory=path.resolve(__dirname,'../backups');fs.mkdirSync(directory,{recursive:true});
const database=process.env.DB_NAME||'forrajeria_saas';
const file=path.join(directory,`${database}-${Date.now()}.sql`);
const exe=process.env.MYSQLDUMP_PATH || 'C:/xampp/mysql/bin/mysqldump.exe';
const result=spawnSync(exe,['--host',process.env.DB_HOST||'127.0.0.1','--port',process.env.DB_PORT||'3307','--user',process.env.DB_USER||'root','--single-transaction','--routines','--triggers',`--result-file=${file}`,database],{env:{...process.env,MYSQL_PWD:process.env.DB_PASS||''},windowsHide:true,encoding:'utf8'});
if(result.status!==0||!fs.existsSync(file)||fs.statSync(file).size===0){console.error(result.error?.message||result.stderr||'Respaldo fallido.');process.exit(1);}
console.log(file);
