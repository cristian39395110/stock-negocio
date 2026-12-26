const assert=require('node:assert/strict');
const memoria=require('./helpers/cajaMemoria')();
const {models:M,app,token,sqlite,run}=memoria;
const servicio=require('../src/services/cajaService');
async function main(){
  const negocio=await M.Forrajeria.create({nombre:'Caja medios A',estadoSuscripcion:'ACTIVA'});
  const otro=await M.Forrajeria.create({nombre:'Caja medios B',estadoSuscripcion:'ACTIVA'});
  const usuario=(t,nombre,rol)=>M.Usuario.create({forrajeriaId:t.id,nombre,usuario:nombre,rol,activo:true});
  const seller=await usuario(negocio,'Vendedora','vendedor'),owner=await usuario(negocio,'Dueño','dueño'),ajeno=await usuario(otro,'Ajeno','vendedor');
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base=`http://127.0.0.1:${server.address().port}/api/cajas`;
  const request=async(path,user=seller,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json()};};
  try{
    // Instalación anterior a la migración: sólo efectivo, sin romper las consultas.
    sqlite.exec('ALTER TABLE movimientos_caja DROP COLUMN medioPago');
    let c=await servicio.abrir(negocio.id,seller,{saldoInicial:50000});
    const efectivo={tipo:'egreso',medioPago:'efectivo',monto:1000,motivo:'Anterior a migración'};
    assert.equal((await request(`/${c.id}/movimiento`,seller,efectivo)).ok,true);
    assert.equal((await request(`/${c.id}/movimiento`,seller,{...efectivo,medioPago:'transferencia'})).status,400);
    const previo=await request(`/${c.id}`);
    assert.equal(previo.movimientos.registros[0].medioPago,'efectivo');
    assert.equal(previo.caja.admiteMovimientosDigitales,false);
    await servicio.cerrar(negocio.id,seller,c.id,{saldoFinalReal:49000,esperadoConfirmado:49000});
    const cierreAntes=run('SELECT * FROM cajas WHERE id=:id',{id:c.id})[0];
    // SQL equivalente sólo en SQLite en memoria; no se ejecuta ninguna migración MySQL.
    sqlite.exec("ALTER TABLE movimientos_caja ADD COLUMN medioPago TEXT NOT NULL DEFAULT 'efectivo'");
    const historico=await request(`/${c.id}`);
    assert.equal(historico.movimientos.registros[0].medioPago,'efectivo');
    assert.equal(Number(historico.movimientos.registros[0].efectoEfectivo),-1000);
    assert.deepEqual(run('SELECT * FROM cajas WHERE id=:id',{id:c.id})[0],cierreAntes);

    c=await servicio.abrir(negocio.id,seller,{saldoInicial:50000});
    for(const [tipo,medioPago,monto,esperado] of [
      ['egreso','transferencia',30000,'50000.00'],
      ['egreso','efectivo',10000,'40000.00'],
      ['ingreso','billetera_virtual',5000,'40000.00']
    ]){
      const r=await request(`/${c.id}/movimiento`,seller,{tipo,medioPago,monto,motivo:`Prueba ${medioPago}`});
      assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.caja.saldoFinalEsperado,esperado);
    }
    const detalle=await request(`/${c.id}`),{caja,movimientos}=detalle;
    assert.equal(movimientos.total,3);
    for(const m of movimientos.registros){assert.equal(m.responsable,'Vendedora');assert.equal(Number(m.efectoEfectivo),m.medioPago==='efectivo'?-10000:0);}
    assert.deepEqual(new Set(movimientos.registros.map(m=>m.medioPago)),new Set(['efectivo','transferencia','billetera_virtual']));
    assert.deepEqual(caja.movimientosManualesDigitales,[{medioPago:'transferencia',ingresos:'0.00',egresos:'30000.00'},{medioPago:'billetera_virtual',ingresos:'5000.00',egresos:'0.00'}]);
    assert.equal(Number(caja.totalIngresos),0);assert.equal(caja.totalEgresos,'10000.00');
    assert.equal(caja.resumen.totalVendido,'0.00');assert.equal(caja.resumen.ventasTransferencia,'0.00');assert.equal(caja.resumen.ventasOtros,'0.00');
    // Snapshot de venta digital: no se mezcla con el ingreso/egreso manual del mismo medio.
    await M.Venta.create({forrajeriaId:negocio.id,cajaId:c.id,usuarioId:seller.id,numeroVenta:'VENTA-DIGITAL-PRUEBA',medioPago:'transferencia',total:'10000.00',estado:'confirmada'});
    const conVenta=await M.Caja.findByPk(c.id);conVenta.totalVentasDigital='10000.00';await conVenta.save();
    const separado=(await request(`/${c.id}`)).caja;
    assert.equal(separado.resumen.totalVendido,'10000.00');assert.equal(separado.resumen.ventasTransferencia,'10000.00');
    assert.deepEqual(separado.movimientosManualesDigitales,caja.movimientosManualesDigitales);
    for(const medioPago of [undefined,null,'','tarjeta','mercado_pago','EFECTIVO',{},['efectivo']]){
      assert.equal((await request(`/${c.id}/movimiento`,seller,{tipo:'ingreso',medioPago,monto:1,motivo:'Inválido'})).status,400);
    }
    assert.equal((await request(`/${c.id}/movimiento`,ajeno,{tipo:'egreso',medioPago:'transferencia',monto:1,motivo:'Ajeno'})).status,400);
    assert.equal((await request(`/${c.id}`,ajeno)).status,404);
    assert.equal((await request(`/${c.id}`,owner)).movimientos.total,4);
    // Los demás sentidos también se admiten: transferencia entrante y billetera saliente.
    for(const [tipo,medioPago] of [['ingreso','transferencia'],['egreso','billetera_virtual'],['ingreso','efectivo']]){
      assert.equal((await request(`/${c.id}/movimiento`,owner,{tipo,medioPago,monto:1,motivo:'Ambos sentidos'})).ok,true);
    }
    const actualizado=await request(`/${c.id}`);assert.equal(actualizado.caja.saldoFinalEsperado,'40001.00');
    await servicio.cerrar(negocio.id,owner,c.id,{saldoFinalReal:40001,esperadoConfirmado:40001});
    assert.equal((await request('/historial')).cajas.find(x=>x.id===c.id).saldoFinalEsperado,'40001.00');
    assert.equal((await request(`/${c.id}`)).movimientos.total,7);
    assert.equal((await request(`/${c.id}/movimiento`,owner,{...efectivo,medioPago:'billetera_virtual'})).status,400);
    assert.deepEqual(run('SELECT * FROM cajas WHERE id=:id',{id:cierreAntes.id})[0],cierreAntes);
    console.log('OK Caja: 50.000 → egreso transferencia 30.000 = 50.000 → egreso efectivo 10.000 = 40.000 → ingreso billetera 5.000 = 40.000. Tres medios correctos y efecto digital cero.');
    console.log('OK validación backend, ambos sentidos de cada medio, separación de ventas/manuales, permisos, aislamiento y compatibilidad sin migración. Movimientos anteriores como efectivo y cierres históricos intactos. Sin conexiones MySQL.');
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));sqlite.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
