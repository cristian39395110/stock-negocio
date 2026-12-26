const sequelize=require('../src/config/database');
require('../tests/soloBasePruebas');
const mysql=require('mysql2/promise');
(async()=>{
  const {host,port,username,password,database}=sequelize.config;
  const conn=await mysql.createConnection({host,port,user:username,password});
  await conn.query('CREATE DATABASE IF NOT EXISTS ??',[database]);
  await conn.end();
  require('../src/models');await sequelize.sync();await sequelize.close();
  console.log(`Base aislada de pruebas: ${database}`);
})().catch(e=>{console.error(e.message);process.exit(1);});
