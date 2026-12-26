// Fiados: venta fiada, deuda que sigue al precio, tope, pagos parciales/mixtos FIFO, anulaciones y caja.
// Solo en base de pruebas aislada (DB_NAME con "test") con scripts/aplicarFiados.js aplicado.
require('dotenv').config();require('./soloBasePruebas');
const assert=require('assert/strict'),crypto=require('crypto');
const db=require('../src/config/database'),M=require('../src/models');
const ventas=require('../src/services/ventaComercialService');
const cajaService=require('../src/services/cajaService');
const fiados=require('../src/services/cuentaClienteService');
async function main(){
  const tag=crypto.randomUUID().slice(0,8),date=new Date(Date.now()+30*86400000);
  const tenant=await M.Forrajeria.create({nombre:`Fiados ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  const otro=await M.Forrajeria.create({nombre:`Otro ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:date});
  const owner=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:`fiado-d-${tag}`,rol:'dueño',passwordHash:'x'});
  const vendedor=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Empleado',usuario:`fiado-v-${tag}`,rol:'vendedor',passwordHash:'x'});
  const p=await M.Producto.create({forrajeriaId:tenant.id,nombre:`Alimento ${tag}`,categoria:'Alimento',unidadVenta:'unidad',unidadBase:'unidad',modoCalculoPrecio:'manual',costo:'500',precioVenta:'1000.00',stock:'50'});
  const pr=await M.PresentacionProducto.create({forrajeriaId:tenant.id,productoId:p.id,nombre:'Unidad',factor:'1.000',precioVenta:'1000.00',esBase:true,activo:true});
  const linea=cantidad=>[{productoId:p.id,presentacionId:pr.id,cantidad}];
  const stock=async()=>String((await M.Producto.findByPk(p.id)).stock);
  const deuda=async id=>(await fiados.ficha(tenant.id,id)).cliente.deuda;
  const precio=async v=>{await M.Producto.update({precioVenta:v},{where:{id:p.id},hooks:false});};
  let count=0;const check=async(name,fn)=>{await fn();console.log(`OK ${name}`);count++;};
  const caja=await cajaService.abrir(tenant.id,owner,{saldoInicial:'10000'});
  const cajaDb=()=>M.Caja.findByPk(caja.id);
  let juan,ana,ventaJuan;
  try{
    await check('alta de clientes (el empleado también), saldo inicial y documento repetido',async()=>{
      juan=await fiados.crear(tenant.id,vendedor,{nombre:'Juan Pérez',telefono:'11 5555-1234',documento:'30111222',limite:'10000',saldoInicial:'500'});
      assert.equal(juan.deuda,'500.00');assert.equal(juan.limite,'10000.00');
      ana=await fiados.crear(tenant.id,owner,{nombre:'Ana'});
      assert.equal(ana.deuda,'0.00');assert.equal(ana.limite,null);
      await assert.rejects(fiados.crear(tenant.id,owner,{nombre:'Otro Juan',documento:'30111222'}),/mismo documento|ese documento/);
      await assert.rejects(fiados.crear(tenant.id,owner,{nombre:'x'}),/nombre/);
    });

    await check('venta fiada: baja el stock, no entra plata a la caja y suma a la deuda',async()=>{
      ventaJuan=await ventas.crear(tenant.id,vendedor,{detalles:linea(3),medioPago:'fiado',clienteCuentaId:juan.id,totalEsperado:'3000.00'});
      assert.equal(ventaJuan.medioPago,'fiado');assert.equal(ventaJuan.clienteCuentaId,juan.id);
      assert.equal(await stock(),'47.000');
      const c=await cajaDb();
      assert.equal(String(c.totalVentasEfectivo),'0.00');assert.equal(String(c.totalVentasDigital),'0.00');assert.equal(String(c.saldoFinalEsperado),'10000.00');
      assert.equal(await deuda(juan.id),'3500.00');
      const e=await cajaService.actual(tenant.id,owner,1);
      assert.equal(e.caja.resumen.ventasFiado,'3000.00');assert.deepEqual(e.caja.advertencias,[]);
    });

    await check('fiado sin cliente o con cliente de otro negocio (también offline): rechazado sin tocar stock',async()=>{
      const ajeno=await fiados.crear(otro.id,owner,{nombre:'Ajeno'});
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'fiado'}),/a qué cliente/);
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:ajeno.id}),/no existe/);
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:ajeno.id,offlineUuid:crypto.randomUUID(),fechaOffline:new Date().toISOString(),cajaId:caja.id}),/no existe/);
      await assert.rejects(fiados.ficha(otro.id,juan.id),/inexistente/);
      assert.equal(await stock(),'47.000');
    });

    await check('la deuda sube si sube el precio y no baja si baja',async()=>{
      await precio('1500.00');
      assert.equal(await deuda(juan.id),'5000.00'); // 500 fijo + 3 × 1500
      await precio('800.00');
      assert.equal(await deuda(juan.id),'3500.00'); // nunca menos que el día de la venta
      await precio('1000.00');
    });

    await check('tope: si la compra lo pasa, no se fía y no toca stock',async()=>{
      await assert.rejects(ventas.crear(tenant.id,owner,{detalles:linea(7),medioPago:'fiado',clienteCuentaId:juan.id}),/tope/);
      assert.equal(await stock(),'47.000');
      await fiados.actualizar(tenant.id,vendedor,juan.id,{limite:'20000'});
      await ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:juan.id});
      assert.equal(await deuda(juan.id),'4500.00');
    });

    await check('pago parcial mixto: primero lo más viejo, entra a la caja (efectivo al cajón)',async()=>{
      await precio('2000.00'); // ahora las 4 unidades valen 8000 + 500 fijo
      assert.equal(await deuda(juan.id),'8500.00');
      await assert.rejects(fiados.registrarPago(tenant.id,owner,juan.id,{medioPago:'efectivo',monto:'9000'}),/supera/);
      await assert.rejects(fiados.registrarPago(tenant.id,owner,juan.id,{medioPago:'mixto',monto:'2500',pagos:{efectivo:'1000',transferencia:'1000'}}),/sumar exactamente/);
      const r=await fiados.registrarPago(tenant.id,vendedor,juan.id,{medioPago:'mixto',monto:'2500',pagos:{efectivo:'1500',transferencia:'1000'}});
      assert.equal(r.deudaAnterior,'8500.00');assert.equal(r.deudaPosterior,'6000.00');
      const f=await fiados.ficha(tenant.id,juan.id);
      assert.equal(f.cliente.deuda,'6000.00');
      assert.ok(!f.pendientes.some(i=>i.tipo==='saldo_inicial'),'el saldo inicial (lo más viejo) se cancela primero');
      assert.equal(f.pendientes[0].cantidadPendiente,'2.000'); // de las 3 primeras queda 2 (500 + 2000 pagados)
      const c=await cajaDb();
      assert.equal(String(c.totalIngresos),'1500.00');assert.equal(String(c.saldoFinalEsperado),'11500.00');
      assert.equal(String(c.totalVentasEfectivo),'0.00');
      // Ahora vuelve a subir: lo pendiente sigue al precio.
      await precio('3000.00');
      assert.equal(await deuda(juan.id),'9000.00');
      await precio('2000.00');
    });

    await check('anular venta fiada con pagos aplicados: rechazado; anular el pago lo deja todo como estaba',async()=>{
      await assert.rejects(ventas.anular(tenant.id,owner,ventaJuan.id,{motivo:'error'}),/pagos aplicados/);
      const f=await fiados.ficha(tenant.id,juan.id);
      const pago=f.pagos[0];
      await fiados.anularPago(tenant.id,vendedor,pago.id,{motivo:'se cargó mal'});
      assert.equal(await deuda(juan.id),'8500.00');
      const c=await cajaDb();
      assert.equal(String(c.saldoFinalEsperado),'10000.00');assert.equal(String(c.totalEgresos),'1500.00');
      await assert.rejects(fiados.anularPago(tenant.id,owner,pago.id,{}),/ya anulado/);
      // Sin pagos, la venta fiada sí se anula: vuelve el stock y baja la deuda.
      await ventas.anular(tenant.id,owner,ventaJuan.id,{motivo:'error'});
      assert.equal(await stock(),'49.000');
      assert.equal(await deuda(juan.id),'2500.00'); // 500 fijo + 1 unidad a 2000
      const e=await cajaService.actual(tenant.id,owner,1);
      assert.equal(e.caja.resumen.ventasFiado,'1000.00');assert.deepEqual(e.caja.advertencias,[]);
    });

    await check('pago total en efectivo deja la deuda en cero; con deuda no se puede dar de baja',async()=>{
      await assert.rejects(fiados.actualizar(tenant.id,owner,juan.id,{activo:false}),/todavía debe/);
      const r=await fiados.registrarPago(tenant.id,owner,juan.id,{medioPago:'efectivo',monto:'2500'});
      assert.equal(r.deudaPosterior,'0.00');
      assert.equal(await deuda(juan.id),'0.00');
      await assert.rejects(fiados.registrarPago(tenant.id,owner,juan.id,{medioPago:'efectivo',monto:'1'}),/no tiene deuda/);
      const l=await fiados.listar(tenant.id);
      assert.equal(l.totalFiado,'0.00');assert.ok(l.clientes.find(c=>c.id===juan.id).ultimoPago);
      await fiados.actualizar(tenant.id,owner,juan.id,{activo:false});
      assert.ok(!(await fiados.listar(tenant.id)).clientes.some(c=>c.id===juan.id));
    });

    await check('pagos parciales chicos no dejan centavos colgados',async()=>{
      await precio('1000.00');
      await ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:ana.id});
      await precio('1234.57');
      assert.equal(await deuda(ana.id),'1234.57');
      for(const m of ['333.33','333.33','333.33'])await fiados.registrarPago(tenant.id,owner,ana.id,{medioPago:'efectivo',monto:m});
      assert.equal(await deuda(ana.id),'234.58');
      await fiados.registrarPago(tenant.id,owner,ana.id,{medioPago:'transferencia',monto:'234.58'});
      assert.equal(await deuda(ana.id),'0.00');
    });

    const ayer=fiados.fechaAR(new Date(Date.now()-86400000)),enUnMes=fiados.fechaAR(new Date(Date.now()+30*86400000));
    let luis;
    await check('tope pasado: el vendedor puede autorizar igual y queda anotado y avisado',async()=>{
      luis=await fiados.crear(tenant.id,vendedor,{nombre:'Luis Gómez',limite:'1500',fechaLimitePago:enUnMes});
      await precio('1000.00');
      await assert.rejects(ventas.crear(tenant.id,vendedor,{detalles:linea(2),medioPago:'fiado',clienteCuentaId:luis.id}),/autorizarlo igual/);
      const v=await ventas.crear(tenant.id,vendedor,{detalles:linea(2),medioPago:'fiado',clienteCuentaId:luis.id,autorizarExceso:true});
      assert.match(v.observaciones,/\[Fiado: pasó el tope de \$1500\.00 \(queda debiendo \$2000\.00\); autorizó Empleado\]/);
      const f=await fiados.ficha(tenant.id,luis.id);
      assert.equal(f.cliente.deuda,'2000.00');assert.equal(f.cliente.superaLimite,true);
      assert.match(f.compras[0].nota,/autorizó Empleado/);
      const l=await fiados.listar(tenant.id);
      assert.ok(l.avisos.some(a=>a.tipo==='excepcion'&&a.clienteId===luis.id&&a.usuario==='Empleado'));
    });

    await check('fecha de pago: vencida corta el fiado; extender lo habilita y avisa al dueño',async()=>{
      await assert.rejects(fiados.crear(tenant.id,owner,{nombre:'Con fecha vieja',fechaLimitePago:ayer}),/fecha pasada/);
      await fiados.actualizar(tenant.id,owner,luis.id,{limite:''});
      await M.ClienteCuenta.update({fechaLimitePago:ayer},{where:{id:luis.id}});
      const l=await fiados.listar(tenant.id);
      assert.equal(l.clientes.find(c=>c.id===luis.id).vencido,true);
      const stockAntes=await stock();
      await assert.rejects(ventas.crear(tenant.id,vendedor,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:luis.id,autorizarExceso:true}),/venció.*Extendé el plazo/);
      assert.equal(await stock(),stockAntes);
      // Editar otros datos con la fecha vencida sin tocarla no da error.
      await fiados.actualizar(tenant.id,owner,luis.id,{telefono:'1144443333',fechaLimitePago:ayer});
      await assert.rejects(fiados.extenderPlazo(tenant.id,vendedor,luis.id,{fecha:ayer}),/fecha pasada/);
      const c=await fiados.extenderPlazo(tenant.id,vendedor,luis.id,{fecha:enUnMes,motivo:'cobra el 5'});
      assert.equal(c.fechaLimitePago,enUnMes);assert.equal(c.vencido,false);
      await ventas.crear(tenant.id,vendedor,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:luis.id});
      const f=await fiados.ficha(tenant.id,luis.id);
      assert.equal(f.plazos.length,2);assert.equal(f.plazos[0].fechaNueva,enUnMes);assert.equal(f.plazos[0].motivo,'cobra el 5');assert.equal(f.plazos[0].usuario,'Empleado');
      const aviso=(await fiados.listar(tenant.id)).avisos.find(a=>a.tipo==='plazo'&&a.clienteId===luis.id);
      assert.ok(aviso);assert.match(aviso.texto,/extendió el plazo de Luis Gómez del .* al .* \(cobra el 5\)/);
    });

    await check('fiado sin internet: se registra siempre al sincronizar (aunque pase el tope o esté vencido) y queda anotado',async()=>{
      await fiados.actualizar(tenant.id,owner,luis.id,{limite:'1000'});
      await M.ClienteCuenta.update({fechaLimitePago:ayer},{where:{id:luis.id}});
      const antes=Number(await stock()),deudaAntes=Number(await deuda(luis.id));
      const v=await ventas.crear(tenant.id,vendedor,{detalles:linea(2),medioPago:'fiado',clienteCuentaId:luis.id,offlineUuid:crypto.randomUUID(),fechaOffline:new Date().toISOString(),cajaId:caja.id});
      assert.equal(Number(await stock()),antes-2);
      assert.equal(Number(await deuda(luis.id)),deudaAntes+2000);
      assert.match(v.observaciones,/\[Fiado: sin conexión, plazo vencido el .*; pasó el tope de \$1000\.00 .*; sin autorización\]/);
      // Dado de baja mientras estaba sin conexión: también se registra.
      const ana2=await fiados.crear(tenant.id,owner,{nombre:'Ana Dos'});
      await fiados.actualizar(tenant.id,owner,ana2.id,{activo:false});
      const v2=await ventas.crear(tenant.id,vendedor,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:ana2.id,offlineUuid:crypto.randomUUID(),fechaOffline:new Date().toISOString(),cajaId:caja.id,autorizarExceso:true});
      assert.match(v2.observaciones,/cliente dado de baja; autorizó Empleado/);
      // Con internet, a un cliente dado de baja no se le fía.
      await assert.rejects(ventas.crear(tenant.id,vendedor,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:ana2.id}),/dado de baja/);
    });

    await check('comercio que no pagó el sistema: sin internet anota como máximo hasta 48 h después del vencimiento',async()=>{
      const {generarAutorizacionOffline}=require('../src/services/suscripcionService');
      const {sincronizarVentasOffline}=require('../src/controllers/ventaController');
      // Venció hace 47 h: le queda 1 h de tolerancia. El permiso offline no puede pasar de ahí aunque pida 48 h.
      const venc=new Date(Date.now()-47*3600000),fin=new Date(venc.getTime()+48*3600000);
      await M.Forrajeria.update({fechaVencimiento:venc,fechaLimiteTolerancia:fin,estadoSuscripcion:'TOLERANCIA'},{where:{id:tenant.id}});
      const t=await M.Forrajeria.findByPk(tenant.id);
      const permiso=generarAutorizacionOffline(t,vendedor,48);
      assert.ok(new Date(permiso.validoHasta).getTime()<=fin.getTime());
      const sincronizar=async venta=>{let out;await sincronizarVentasOffline({forrajeriaId:tenant.id,usuario:{id:vendedor.id,nombre:'Empleado',rol:'vendedor',forrajeriaId:tenant.id},body:{tokenOffline:permiso.tokenOffline,ventas:[venta]}},{status(){return this;},json(b){out=b;return this;}});return out.resultados[0];};
      const base={detalles:linea(1),medioPago:'fiado',clienteCuentaId:luis.id,autorizarExceso:true,cajaId:caja.id};
      const dentro=await sincronizar({...base,offlineUuid:crypto.randomUUID(),fechaOffline:new Date().toISOString()});
      assert.equal(dentro.status,'sincronizado',dentro.mensaje);
      const stockAntes=await stock();
      // Anotado 2 h después (con internet cortado): pasado el límite, el servidor lo rechaza.
      const fuera=await sincronizar({...base,offlineUuid:crypto.randomUUID(),fechaOffline:new Date(Date.now()+2*3600000).toISOString()});
      assert.equal(fuera.status,'error');assert.match(fuera.mensaje,/fuera de la autorización/);
      assert.equal(await stock(),stockAntes);
      // Pasadas las 48 h ya no se emite permiso para trabajar sin internet.
      await M.Forrajeria.update({fechaVencimiento:new Date(Date.now()-49*3600000),fechaLimiteTolerancia:new Date(Date.now()-3600000),estadoSuscripcion:'SUSPENDIDA'},{where:{id:tenant.id}});
      assert.throws(()=>generarAutorizacionOffline(M.Forrajeria.build({...t.get({plain:true}),estadoSuscripcion:'SUSPENDIDA',fechaLimiteTolerancia:new Date(Date.now()-3600000)}),vendedor,48),/no está habilitada|suspendida/);
      await M.Forrajeria.update({fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000),estadoSuscripcion:'ACTIVA'},{where:{id:tenant.id}});
    });

    await check('extender el plazo sin internet: se sube sola, no se duplica, no acorta y respeta el permiso',async()=>{
      const {generarAutorizacionOffline}=require('../src/services/suscripcionService');
      const {sincronizarPlazos}=require('../src/controllers/cuentaClienteController');
      const suscripcion=require('../src/middlewares/suscripcionMiddleware');
      const permiso=generarAutorizacionOffline(await M.Forrajeria.findByPk(tenant.id),vendedor,48);
      const subir=async plazos=>{let out,code=200;await sincronizarPlazos({forrajeriaId:tenant.id,usuario:{id:vendedor.id,nombre:'Empleado',rol:'vendedor'},body:{tokenOffline:permiso.tokenOffline,plazos}},{status(c){code=c;return this;},json(b){out=b;return this;}});assert.equal(code,200,JSON.stringify(out));return out.resultados;};
      await M.ClienteCuenta.update({fechaLimitePago:ayer},{where:{id:luis.id}});
      const enDosMeses=fiados.fechaAR(new Date(Date.now()+60*86400000));
      const ext={offlineUuid:crypto.randomUUID(),clienteId:luis.id,fecha:enDosMeses,motivo:'cobra a fin de mes',fechaOffline:new Date().toISOString()};
      assert.equal((await subir([ext]))[0].status,'sincronizado');
      assert.equal((await subir([ext]))[0].status,'ya_existia');
      const f=await fiados.ficha(tenant.id,luis.id);
      assert.equal(f.cliente.fechaLimitePago,enDosMeses);assert.equal(f.cliente.vencido,false);
      assert.equal(f.plazos.filter(p=>p.motivo==='cobra a fin de mes').length,1);
      assert.ok((await fiados.listar(tenant.id)).avisos.some(a=>a.tipo==='plazo'&&/sin conexión, extendió el plazo de Luis Gómez/.test(a.texto)));
      // Una extensión offline más corta que la vigente no acorta el plazo.
      assert.equal((await subir([{...ext,offlineUuid:crypto.randomUUID(),fecha:enUnMes}]))[0].status,'sin_cambios');
      assert.equal((await fiados.ficha(tenant.id,luis.id)).cliente.fechaLimitePago,enDosMeses);
      // Hecha fuera del permiso (después del corte): rechazada.
      const fuera=(await subir([{...ext,offlineUuid:crypto.randomUUID(),fecha:fiados.fechaAR(new Date(Date.now()+90*86400000)),fechaOffline:new Date(Date.now()+60*3600000).toISOString()}]))[0];
      assert.equal(fuera.status,'error');assert.match(fuera.mensaje,/fuera de la autorización/);
      // Comercio suspendido: puede subir lo anotado a tiempo, pero no extender con internet.
      await M.Forrajeria.update({fechaVencimiento:new Date(Date.now()-49*3600000),fechaLimiteTolerancia:new Date(Date.now()-3600000),estadoSuscripcion:'SUSPENDIDA'},{where:{id:tenant.id}});
      const pasa=async url=>{let siguio=false,code=200;await suscripcion({usuario:{rol:'vendedor'},forrajeriaId:tenant.id,method:'POST',originalUrl:url},{status(c){code=c;return this;},json(){return this;},setHeader(){}},()=>{siguio=true;});return siguio?'pasa':code;};
      assert.equal(await pasa('/api/fiados/sincronizar-plazos'),'pasa');
      assert.equal(await pasa(`/api/fiados/${luis.id}/plazo`),403);
      await M.Forrajeria.update({fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000),estadoSuscripcion:'ACTIVA'},{where:{id:tenant.id}});
    });

    await check('sin caja abierta no se cobra',async()=>{
      await precio('1000.00');
      await ventas.crear(tenant.id,owner,{detalles:linea(1),medioPago:'fiado',clienteCuentaId:ana.id});
      const actual=await cajaService.actual(tenant.id,owner,1);
      await cajaService.cerrar(tenant.id,owner,caja.id,{saldoFinalReal:actual.caja.saldoFinalEsperado,esperadoConfirmado:actual.caja.saldoFinalEsperado});
      await assert.rejects(fiados.registrarPago(tenant.id,owner,ana.id,{medioPago:'efectivo',monto:'100'}),/abrir la caja/);
      assert.equal(await deuda(ana.id),'1000.00');
    });
  }finally{
    console.log(`${count} pruebas OK`);
    await db.close();
  }
}
main().catch(e=>{console.error('FALLÓ:',e);process.exitCode=1;});
