// Pago mixto (efectivo + transferencia) con caja y anulación, y borrado de remitos pendientes.
// Solo en base de pruebas aislada: prepararBasePruebas + aplicarPagoMixto, y las tablas de remitos IA
// copiadas de la base local (CREATE TABLE <prueba>.remitos_ia LIKE forrajeria_saas.remitos_ia; ídem detalle).
require('dotenv').config();require('./soloBasePruebas');
const assert=require('assert/strict'),crypto=require('crypto');
const db=require('../src/config/database'),M=require('../src/models');
const ventas=require('../src/services/ventaComercialService');
const cajaService=require('../src/services/cajaService');
const remitos=require('../src/services/remitoIAService');
const modelosRemito=require('../src/models/remitosIA');
async function main(){
  const tag=crypto.randomUUID().slice(0,8),date=new Date(Date.now()+30*86400000);
  const tenant=await M.Forrajeria.create({nombre:`Mixto ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  const other=await M.Forrajeria.create({nombre:`Otro ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:date});
  const owner=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:`mixto-${tag}`,rol:'dueño',passwordHash:'x'});
  const p=await M.Producto.create({forrajeriaId:tenant.id,nombre:`Arroz ${tag}`,categoria:'Almacén',unidadVenta:'unidad',unidadBase:'unidad',modoCalculoPrecio:'manual',costo:'500',precioVenta:'1000.00',stock:'50'});
  const pr=await M.PresentacionProducto.create({forrajeriaId:tenant.id,productoId:p.id,nombre:'Unidad',factor:'1.000',precioVenta:'1000.00',esBase:true,activo:true});
  const linea=cantidad=>[{productoId:p.id,presentacionId:pr.id,cantidad}];
  let count=0;const check=async(name,fn)=>{await fn();console.log(`OK ${name}`);count++;};
  const caja=await cajaService.abrir(tenant.id,owner,{saldoInicial:'10000'});
  const estado=async()=>(await cajaService.actual(tenant.id,owner,1));
  try{
    await check('mixto válido: efectivo al cajón, transferencia a digital',async()=>{
      const v=await ventas.crear(tenant.id,owner,{detalles:linea(3),medioPago:'mixto',pagos:{efectivo:'1000',transferencia:'2000'},totalEsperado:'3000.00'});
      assert.equal(v.medioPago,'mixto');assert.equal(String(v.montoEfectivo),'1000.00');assert.equal(String(v.montoTransferencia),'2000.00');
      const c=await M.Caja.findByPk(caja.id);
      assert.equal(String(c.totalVentasEfectivo),'1000.00');assert.equal(String(c.totalVentasDigital),'2000.00');assert.equal(String(c.saldoFinalEsperado),'11000.00');
      const e=await estado();
      assert.equal(e.caja.resumen.ventasEfectivo,'1000.00');assert.equal(e.caja.resumen.ventasTransferencia,'2000.00');assert.equal(e.caja.resumen.ventasOtros,'0.00');
      assert.deepEqual(e.caja.advertencias,[]);
      const ev=e.movimientos.registros.find(r=>r.id===`venta-${v.id}`);
      assert.equal(Number(ev.efectoEfectivo),1000);assert.equal(String(ev.montoTransferencia),'2000.00');
    });

    await check('mixto rechazado si no suma el total, si una parte es cero o sin desglose; no toca stock ni caja',async()=>{
      const stock=String((await M.Producto.findByPk(p.id)).stock);
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'mixto',pagos:{efectivo:'300',transferencia:'600'}}),/sumar exactamente/);
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'mixto',pagos:{efectivo:'0',transferencia:'1000'}}),/mayores a cero/);
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'mixto'}),/cuánto paga en efectivo/);
      assert.equal(String((await M.Producto.findByPk(p.id)).stock),stock);
      assert.equal(String((await M.Caja.findByPk(caja.id)).saldoFinalEsperado),'11000.00');
    });

    await check('ventas de un solo medio siguen igual',async()=>{
      await ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'efectivo'});
      await ventas.crear(tenant.id,owner,{detalles:linea(2),medioPago:'transferencia'});
      const c=await M.Caja.findByPk(caja.id);
      assert.equal(String(c.totalVentasEfectivo),'2000.00');assert.equal(String(c.totalVentasDigital),'4000.00');assert.equal(String(c.saldoFinalEsperado),'12000.00');
      assert.equal((await estado()).caja.resumen.ventasTransferencia,'4000.00');
    });

    await check('reintento offline con el mismo identificador no duplica; con otro desglose se rechaza',async()=>{
      const uuid=crypto.randomUUID(),body={detalles:linea(2),medioPago:'mixto',pagos:{efectivo:'500',transferencia:'1500'},offlineUuid:uuid};
      const a=await ventas.crear(tenant.id,owner,body),b=await ventas.crear(tenant.id,owner,body);
      assert.equal(a.id,b.id);
      await assert.rejects(ventas.crear(tenant.id,owner,{...body,pagos:{efectivo:'1000',transferencia:'1000'}}),/otra operación/);
      const c=await M.Caja.findByPk(caja.id);
      assert.equal(String(c.totalVentasEfectivo),'2500.00');assert.equal(String(c.totalVentasDigital),'5500.00');
    });

    await check('anular un mixto devuelve cada parte a su lugar',async()=>{
      const v=await ventas.crear(tenant.id,owner,{detalles:linea(4),medioPago:'mixto',pagos:{efectivo:'2500',transferencia:'1500'}});
      await ventas.anular(tenant.id,owner,v.id,{motivo:'Prueba'});
      const c=await M.Caja.findByPk(caja.id);
      assert.equal(String(c.totalVentasEfectivo),'2500.00');assert.equal(String(c.totalVentasDigital),'5500.00');assert.equal(String(c.saldoFinalEsperado),'12500.00');
      const e=await estado();
      const anul=e.movimientos.registros.find(r=>r.id===`anulacion-${v.id}`);
      assert.equal(Number(anul.efectoEfectivo),-2500);
      assert.deepEqual(e.caja.advertencias,[]);
    });

    await check('mixto histórico sin desglose sigue avisando y cuenta como digital',async()=>{
      await M.Venta.create({forrajeriaId:tenant.id,usuarioId:owner.id,cajaId:caja.id,numeroVenta:`VTA-H-${tag}`,subtotal:'700.00',descuento:'0.00',total:'700.00',totalCosto:'0.00',ganancia:'700.00',medioPago:'mixto',estado:'confirmada'});
      await M.Caja.update({totalVentasDigital:'6200.00'},{where:{id:caja.id}});
      const e=await estado();
      assert.ok(e.caja.advertencias.some(a=>/mixtos históricos/.test(a)));
      // Transferencia: 2.000 (venta simple) + 2.000 y 1.500 (partes de mixtos); el histórico no suma.
      assert.equal(e.caja.resumen.ventasTransferencia,'5500.00');
    });

    await check('cierre de caja con ventas mixtas cuadra con el efectivo',async()=>{
      const c=await M.Caja.findByPk(caja.id);
      const cerrada=await cajaService.cerrar(tenant.id,owner,caja.id,{saldoFinalReal:'12500',esperadoConfirmado:String(c.saldoFinalEsperado)});
      assert.equal(String(cerrada.diferencia),'0.00');
    });

    const {Remito,Detalle}=modelosRemito();
    const nuevoRemito=async(t,estadoRemito='analizado')=>{
      const r=await Remito.create({forrajeriaId:t.id,usuarioId:owner.id,estado:estadoRemito,claveIdempotencia:crypto.randomUUID(),hashImagenes:crypto.randomBytes(32).toString('hex'),numeroComprobante:`0001-${tag}`,datosDocumento:{}});
      await Detalle.create({forrajeriaId:t.id,remitoId:r.id,filaNumero:1,descripcionOriginal:'Arroz',datosExtraidos:{descripcion:'Arroz'}});
      return r;
    };
    await check('remito sin confirmar se borra con sus renglones y queda auditado',async()=>{
      const r=await nuevoRemito(tenant);
      const res=await remitos.eliminar(tenant.id,owner.id,r.id);
      assert.equal(res.eliminado,true);
      assert.equal(await Remito.count({where:{id:r.id}}),0);assert.equal(await Detalle.count({where:{remitoId:r.id}}),0);
      assert.equal(await M.Auditoria.count({where:{forrajeriaId:tenant.id,accion:'eliminar_remito_ia'}}),1);
    });
    await check('remito confirmado o de otro comercio no se borra',async()=>{
      const r=await nuevoRemito(tenant,'confirmado');
      await assert.rejects(remitos.eliminar(tenant.id,owner.id,r.id),/confirmado/);
      assert.equal(await Remito.count({where:{id:r.id}}),1);
      const ajeno=await Remito.create({forrajeriaId:other.id,usuarioId:owner.id,estado:'analizado',claveIdempotencia:crypto.randomUUID(),hashImagenes:crypto.randomBytes(32).toString('hex'),datosDocumento:{}});
      await assert.rejects(remitos.eliminar(tenant.id,owner.id,ajeno.id),/no encontrado/);
      assert.equal(await Remito.count({where:{id:ajeno.id}}),1);
    });

    console.log(`${count} grupos de pruebas completados.`);
  }finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
