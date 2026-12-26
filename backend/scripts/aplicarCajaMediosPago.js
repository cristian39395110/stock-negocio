const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const db=require('../src/config/database');

async function main(){
  const respaldo=process.argv[2];
  if(!respaldo||!fs.existsSync(respaldo)||!fs.statSync(respaldo).size)throw new Error('Se requiere un respaldo previo.');
  if(db.getDialect()!=='mysql')throw new Error('La migración autorizada corresponde a MySQL.');
  const qi=db.getQueryInterface(),columnas=await qi.describeTable('movimientos_caja');
  const campos=Object.keys(columnas).filter(c=>c!=='medioPago');
  async function snapshot(table,fields='*'){
    const [rows]=await db.query(`SELECT ${fields} FROM ${qi.quoteIdentifier(table)} ORDER BY id`);
    return {filas:rows.length,hash:crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
  }
  const seleccion=campos.map(c=>qi.quoteIdentifier(c)).join(',');
  const antes={movimientos:await snapshot('movimientos_caja',seleccion),cajas:await snapshot('cajas')};
  if(!columnas.medioPago){
    const sql=fs.readFileSync(path.join(__dirname,'cajaMediosPago.pendiente.sql'),'utf8');
    await db.query(sql);
  }
  const actuales=await qi.describeTable('movimientos_caja');
  assert.equal(actuales.medioPago.allowNull,false);
  assert.equal(actuales.medioPago.defaultValue,'efectivo');
  assert.equal(actuales.medioPago.type.toLowerCase(),"enum('efectivo','transferencia','billetera_virtual')");
  assert.deepEqual(await snapshot('movimientos_caja',seleccion),antes.movimientos,'Cambiaron datos anteriores de movimientos.');
  assert.deepEqual(await snapshot('cajas'),antes.cajas,'Cambiaron datos de cajas o cierres.');
  if(!columnas.medioPago){
    const [[{incorrectos}]]=await db.query("SELECT COUNT(*) AS incorrectos FROM movimientos_caja WHERE medioPago IS NULL OR medioPago<>'efectivo'");
    assert.equal(Number(incorrectos),0);
  }
  const cajaService=require('../src/services/cajaService');
  const [[turno]]=await db.query('SELECT id,forrajeriaId FROM cajas ORDER BY id DESC LIMIT 1');
  if(turno){
    const detalle=await cajaService.detalle(turno.forrajeriaId,{id:0,rol:'superadmin'},turno.id,1);
    assert.equal(detalle.caja.admiteMovimientosDigitales,true);
  }
  console.log(JSON.stringify({base:db.config.database,columnaAgregada:!columnas.medioPago,definicionVerificada:true,movimientosAnteriores:antes.movimientos.filas,cajasVerificadas:antes.cajas.filas,datosAnterioresIntactos:true,lecturaCajaVerificada:Boolean(turno),respaldo}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.close());
