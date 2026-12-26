// Solo lectura: no importa app, modelos ni ejecuta sync.
const db = require('../src/config/database');
async function inspeccionar() {
  const tablas = ['forrajerias','usuarios','proveedores','productos','presentaciones_producto','stock_movimientos'];
  const [columnas] = await db.query('SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (:tablas)', {replacements:{tablas}});
  const [indices] = await db.query('SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (:tablas)', {replacements:{tablas}});
  const [motores] = await db.query('SELECT TABLE_NAME,ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (:tablas)', {replacements:{tablas}});
  return {columnas,indices,motores};
}
if (require.main === module) inspeccionar().then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error('No se pudo inspeccionar el esquema:',e.name);process.exitCode=1;}).finally(()=>db.close());
module.exports=inspeccionar;
