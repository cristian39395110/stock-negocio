// Ventas por gramos / importe y precio manual sobre SQLite en memoria; no conecta a MySQL.
const assert=require('node:assert/strict');
const memoria=require('./helpers/cajaMemoria')();
const {models:M,app,token}=memoria;
const caja=require('../src/services/cajaService'),ventas=require('../src/services/ventaComercialService');
let grupos=0;
const test=async(nombre,fn)=>{await fn();grupos++;console.log('OK',nombre);};

async function preparar(){
  const vigencia={activa:true,fechaVencimiento:new Date(Date.now()+86400000),fechaLimiteTolerancia:new Date(Date.now()+86400000*3)};
  const t=await M.Forrajeria.create({nombre:'Fraccionado A',estadoSuscripcion:'ACTIVA',...vigencia});
  const b=await M.Forrajeria.create({nombre:'Fraccionado B',estadoSuscripcion:'ACTIVA',...vigencia});
  const user=(tenant,nombre,rol)=>M.Usuario.create({forrajeriaId:tenant,nombre,usuario:nombre,rol,activo:true,passwordHash:'prueba'});
  const owner=await user(t.id,'Dueño','dueño'),seller=await user(t.id,'Vendedora','vendedor'),otherOwner=await user(b.id,'Dueño B','dueño');
  // Alimento: 2 bolsas cerradas de 15 kg = 30 kg; venta por bolsa o por kilo suelto.
  const alimento=await M.Producto.create({forrajeriaId:t.id,nombre:'Agro Can Perro Adulto',stock:'30.000',costo:'1000.0000',precioVenta:'1500.00',activo:true,permiteDecimal:true,controlEnvases:true,unidadBase:'kg',unidadVenta:'kg',categoria:'Perros'});
  const kilo=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:alimento.id,nombre:'1 kilo',factor:'1.000',precioVenta:'1500.00',esBase:true,activo:true,permiteDecimal:true});
  const bolsa=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:alimento.id,nombre:'Bolsa 15 kg',factor:'15.000',precioVenta:'19000.00',activo:true,permiteDecimal:false,requiereCerrado:true});
  for(let i=0;i<2;i++)await M.EnvaseInventario.create({forrajeriaId:t.id,productoId:alimento.id,capacidad:'15.000',restante:'15.000',estado:'cerrado'});
  // Detergente sin control de envases, por litro.
  const detergente=await M.Producto.create({forrajeriaId:t.id,nombre:'Detergente',stock:'200.000',costo:'600.0000',precioVenta:'1200.00',activo:true,permiteDecimal:true,controlEnvases:false,unidadBase:'litro',unidadVenta:'litro'});
  const litro=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:detergente.id,nombre:'1 Litro',factor:'1.000',precioVenta:'1200.00',esBase:true,activo:true,permiteDecimal:true});
  // Unidad entera.
  const escoba=await M.Producto.create({forrajeriaId:t.id,nombre:'Escoba',stock:'10.000',costo:'2000.0000',precioVenta:'3500.00',activo:true,permiteDecimal:false,controlEnvases:false,unidadBase:'unidad',unidadVenta:'unidad'});
  const unidad=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:escoba.id,nombre:'Unidad',factor:'1.000',precioVenta:'3500.00',esBase:true,activo:true,permiteDecimal:false});
  await caja.abrir(t.id,owner,{saldoInicial:0});
  return {t,b,owner,seller,otherOwner,alimento,kilo,bolsa,detergente,litro,escoba,unidad};
}

const stock=async id=>(await M.Producto.findByPk(id)).stock;
const envases=async id=>(await M.EnvaseInventario.findAll({where:{productoId:id},order:[['id','ASC']]})).map(e=>`${e.estado}:${e.restante}`);

async function main(){
  const f=await preparar();
  const {t,owner,seller,otherOwner,alimento,kilo,bolsa,detergente,litro,escoba,unidad}=f;
  const linea=(p,pr,cantidad,extra={})=>({productoId:p.id,presentacionId:pr.id,cantidad,...extra});
  const venta=(usuario,detalles,extra={})=>ventas.crear(t.id,usuario,{detalles,medioPago:'efectivo',...extra});

  await test('250, 400, 500 y 750 g: precio exacto, descuento exacto y bolsa abierta, no completa',async()=>{
    const esperados=[['0.250','375.00','29.750'],['0.400','600.00','29.350'],['0.500','750.00','28.850'],['0.750','1125.00','28.100']];
    for(const [cantidad,total,restante] of esperados){
      const v=await venta(seller,[linea(alimento,kilo,cantidad)]);
      assert.equal(v.total,total);assert.equal(await stock(alimento.id),restante);
    }
    // Se abrió una sola bolsa (15 - 1,9 = 13,1 kg) y la otra sigue cerrada.
    assert.deepEqual(await envases(alimento.id),['abierto:13.100','cerrado:15.000']);
  });

  await test('1,5 kg y venta por importe ($600, $900, $1.200 → 0,4 / 0,6 / 0,8 kg)',async()=>{
    let v=await venta(seller,[linea(alimento,kilo,'1.500')]);assert.equal(v.total,'2250.00');assert.equal(await stock(alimento.id),'26.600');
    for(const [cantidad,total] of [['0.400','600.00'],['0.600','900.00'],['0.800','1200.00']]){v=await venta(seller,[linea(alimento,kilo,cantidad)]);assert.equal(v.total,total);}
    assert.equal(await stock(alimento.id),'24.800');
    // Redondeo al gramo: $1.000 → 0,667 kg = $1.000,50 (lo cobrado coincide con lo descontado).
    v=await venta(seller,[linea(alimento,kilo,'0.667')]);assert.equal(v.total,'1000.50');assert.equal(await stock(alimento.id),'24.133');
  });

  await test('varios fraccionados + unidades + bolsa cerrada en una venta, sin duplicar descuentos',async()=>{
    const antes=[await stock(alimento.id),await stock(detergente.id),await stock(escoba.id)];
    const movAntes=await M.StockMovimiento.count();
    const v=await venta(seller,[linea(alimento,kilo,'0.400'),linea(detergente,litro,'2.000'),linea(escoba,unidad,'2'),linea(alimento,bolsa,'1')]);
    assert.equal(v.total,(600+2400+7000+19000).toFixed(2));
    assert.equal(await stock(alimento.id),(Number(antes[0])-0.4-15).toFixed(3));
    assert.equal(await stock(detergente.id),'198.000');assert.equal(await stock(escoba.id),'8.000');
    assert.equal(await M.StockMovimiento.count()-movAntes,4,'un movimiento por línea');
    const detalles=await M.DetalleVenta.findAll({where:{ventaId:v.id}});
    // Alimento 0,4 kg, detergente 2 L, escobas 2 u y bolsa 15 kg.
    assert.deepEqual(detalles.map(d=>d.cantidadBase).sort(),['0.400','15.000','2.000','2.000']);
  });

  await test('cero, negativos, decimales en unidades y stock insuficiente rechazados sin tocar stock',async()=>{
    const antes=await stock(alimento.id);
    for(const cantidad of ['0','-1','abc'])await assert.rejects(venta(seller,[linea(alimento,kilo,cantidad)]));
    await assert.rejects(venta(seller,[linea(escoba,unidad,'0.5')]),/indivisible/);
    await assert.rejects(venta(seller,[linea(alimento,kilo,'500')]),/Stock insuficiente/);
    // Dos líneas que juntas superan el stock.
    await assert.rejects(venta(seller,[linea(detergente,litro,'150'),linea(detergente,litro,'60')]),/Stock insuficiente/);
    assert.equal(await stock(alimento.id),antes);
  });

  await test('anulación repone exactamente los gramos como contenido abierto',async()=>{
    const antes=await stock(alimento.id);
    const v=await venta(seller,[linea(alimento,kilo,'0.750'),linea(detergente,litro,'1.250')]);
    const detalles=await M.DetalleVenta.findAll({where:{ventaId:v.id}});
    const devoluciones=Object.fromEntries(detalles.filter(d=>d.productoId===alimento.id).map(d=>[d.id,'abierto']));
    await ventas.anular(t.id,owner,v.id,{motivo:'Prueba',devoluciones});
    assert.equal(await stock(alimento.id),antes);assert.equal(await stock(detergente.id),'198.000');
    const total=(await M.EnvaseInventario.findAll({where:{productoId:alimento.id}})).reduce((s,e)=>s+Math.round(Number(e.restante)*1000),0);
    assert.equal(total,Math.round(Number(antes)*1000),'los envases suman el stock');
  });

  await test('precio manual: solo dueño, mayor que cero, guarda lista y auditoría, no cambia el catálogo',async()=>{
    await assert.rejects(venta(seller,[linea(alimento,kilo,'0.400',{precioManual:'550'})]),/Solo el dueño/);
    await assert.rejects(venta(owner,[linea(alimento,kilo,'0.400',{precioManual:'0'})]),/mayor que cero/);
    await assert.rejects(venta(owner,[linea(alimento,kilo,'0.400',{precioManual:'-10'})]));
    await assert.rejects(venta(owner,[linea(alimento,kilo,'0.400',{precioManual:'550'}),linea(alimento,kilo,'0.100')]),/repetida/);
    const cotizado=await ventas.simular(t.id,owner,{detalles:[linea(alimento,kilo,'0.400',{precioManual:'550'})],medioPago:'efectivo'});
    assert.equal(cotizado.total,'550.00');assert.equal(cotizado.detalles[0].precioManual,true);assert.equal(cotizado.detalles[0].totalLista,'600.00');
    const antes=await stock(alimento.id);
    const baja=await venta(owner,[linea(alimento,kilo,'0.400',{precioManual:'550'})],{totalEsperado:'550'});
    assert.equal(baja.total,'550.00');assert.equal(baja.descuento,'50.00');assert.equal(await stock(alimento.id),(Number(antes)-0.4).toFixed(3));
    const d=(await M.DetalleVenta.findAll({where:{ventaId:baja.id}}))[0];
    assert.equal(d.totalVenta,'550.00');assert.equal(d.descuentoAplicado,'50.00');assert.match(d.descripcionPromocion,/Precio modificado manualmente \(lista 600.00\)/);
    // Precio mayor que la lista: sin descuentos negativos.
    const sube=await venta(owner,[linea(detergente,litro,'1',{precioManual:'1300'})]);
    assert.equal(sube.total,'1300.00');assert.equal(sube.descuento,'0.00');
    assert.equal(await M.Auditoria.count({where:{accion:'precio_manual_venta'}}),2);
    assert.equal((await M.PresentacionProducto.findByPk(kilo.id)).precioVenta,'1500.00');assert.equal((await M.Producto.findByPk(alimento.id)).precioVenta,'1500.00');
  });

  await test('caja suma lo cobrado con precio manual y fraccionado',async()=>{
    const antes=(await caja.actual(t.id,owner)).caja.saldoFinalEsperado;
    await venta(owner,[linea(alimento,kilo,'0.400',{precioManual:'580'}),linea(escoba,unidad,'1')]);
    assert.equal((await caja.actual(t.id,owner)).caja.saldoFinalEsperado,(Number(antes)+580+3500).toFixed(2));
  });

  await test('aislamiento: otro negocio no puede vender ni cotizar productos ajenos',async()=>{
    const antes=await stock(alimento.id);
    await assert.rejects(ventas.simular(f.b.id,otherOwner,{detalles:[linea(alimento,kilo,'0.400')],medioPago:'efectivo'}),/ajeno/);
    await assert.rejects(ventas.crear(f.b.id,otherOwner,{detalles:[linea(alimento,kilo,'0.400',{precioManual:'1'})],medioPago:'efectivo'}));
    assert.equal(await stock(alimento.id),antes);
  });

  await test('compatibilidad: ventas sin precio manual se cotizan igual que antes, con promociones',async()=>{
    await M.Promocion.create({forrajeriaId:t.id,nombre:'10% kilo suelto',tipo:'porcentaje',porcentajeDescuento:'10.00',cantidadMinima:'0.250',presentacionId:kilo.id,productoId:alimento.id,activa:true});
    const r=await ventas.simular(t.id,seller,{detalles:[linea(alimento,kilo,'0.400')],medioPago:'efectivo'});
    assert.equal(r.total,'540.00');assert.equal(r.detalles[0].promocion,'10% kilo suelto');assert.equal(r.detalles[0].precioManual,false);
    // El precio manual reemplaza la promoción de esa línea.
    const m=await ventas.simular(t.id,owner,{detalles:[linea(alimento,kilo,'0.400',{precioManual:'600'})],medioPago:'efectivo'});
    assert.equal(m.total,'600.00');assert.equal(m.detalles[0].promocion,null);
  });

  await test('vendedor ve y anula solo sus ventas; el dueño ve quién anuló; caja y auditoría',async()=>{
    const otroVendedor=await M.Usuario.create({forrajeriaId:t.id,nombre:'Otro vendedor',usuario:'otro',rol:'vendedor',activo:true,passwordHash:'x'});
    const auditadas=await M.Auditoria.count({where:{accion:'anular_venta'}});
    const propia=await venta(seller,[linea(alimento,kilo,'0.300')]);
    const ajena=await venta(otroVendedor,[linea(escoba,unidad,'1')]);
    await assert.rejects(ventas.anular(t.id,seller,ajena.id,{motivo:'No es mía'}),/tus propias ventas/);
    const antesStock=await stock(alimento.id),antesCaja=(await caja.actual(t.id,owner)).caja.saldoFinalEsperado;
    const devol=Object.fromEntries((await M.DetalleVenta.findAll({where:{ventaId:propia.id}})).map(d=>[d.id,'abierto']));
    // Aunque sea propia, hace falta la clave del dueño (2026-12-26).
    await assert.rejects(ventas.anular(t.id,seller,propia.id,{motivo:'Cliente arrepentido',devoluciones:devol}),/clave del dueño/);
    const claveDueno=require('node:crypto').randomUUID();await (await M.Usuario.findByPk(owner.id)).update({passwordHash:await require('bcryptjs').hash(claveDueno,4)});
    const permiso=async ventaId=>(await require('../src/services/autorizacionService').pedir(t.id,seller,{clave:claveDueno,accion:'anular_venta',datos:{ventaId}})).permiso;
    await ventas.anular(t.id,seller,propia.id,{motivo:'Cliente arrepentido',devoluciones:devol,permisos:[await permiso(propia.id)]});
    assert.equal(await stock(alimento.id),(Number(antesStock)+0.3).toFixed(3));
    // La caja descuenta exactamente lo cobrado (incluye la promoción del 10% creada antes).
    assert.equal(propia.total,'405.00');
    assert.equal((await caja.actual(t.id,owner)).caja.saldoFinalEsperado,(Number(antesCaja)-Number(propia.total)).toFixed(2));
    await ventas.anular(t.id,owner,ajena.id,{motivo:'Error de carga'});
    assert.equal(await M.Auditoria.count({where:{accion:'anular_venta'}})-auditadas,2);

    const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
    const url=path=>`http://127.0.0.1:${server.address().port}/api${path}`;
    const get=async(path,user)=>{const r=await fetch(url(path),{headers:{Authorization:`Bearer ${token(user)}`}});return {status:r.status,...await r.json()};};
    const post=async(path,user,body)=>{const r=await fetch(url(path),{method:'POST',headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
    try{
      const mias=await get('/ventas',seller);
      assert.ok(mias.ventas.length>0&&mias.ventas.every(v=>v.usuarioId===seller.id),'el vendedor ve solo sus ventas');
      assert.ok(mias.ventas.every(v=>v.ganancia===undefined&&v.totalCosto===undefined),'sin costos para el vendedor');
      const forzado=await get(`/ventas?usuarioId=${otroVendedor.id}`,seller);
      assert.ok(forzado.ventas.every(v=>v.usuarioId===seller.id),'no puede pedir ventas de otro');
      const todas=await get('/ventas?pagina=1&porPagina=5',owner);
      assert.equal(todas.ventas.length,5);assert.equal(todas.pagina,1);assert.ok(todas.totalRegistros>5);
      assert.equal(todas.paginas,Math.ceil(todas.totalRegistros/5));
      const anuladas=await get('/ventas?estado=anulada&pagina=1&porPagina=50',owner);
      const nombres=anuladas.ventas.map(v=>v.anuladoPor);
      assert.ok(nombres.includes('Vendedora')&&nombres.includes('Dueño'),'el dueño ve quién anuló');
      const otra=await venta(otroVendedor,[linea(escoba,unidad,'1')]);
      assert.equal((await post(`/ventas/${otra.id}/anular`,seller,{motivo:'x'})).status,400,'no anula ventas ajenas por API');
      assert.equal((await post(`/ventas/${propia.id}/anular`,seller,{motivo:'otra vez'})).status,400,'no se anula dos veces');
      const nueva=await venta(seller,[linea(escoba,unidad,'1')]);
      assert.equal((await post(`/ventas/${nueva.id}/anular`,seller,{motivo:'Por API'})).status,403,'sin la clave del dueño no se anula por API');
      assert.equal((await post(`/ventas/${nueva.id}/anular`,seller,{motivo:'Por API',permisos:[await permiso(nueva.id)]})).status,200,'vendedor anula la propia por API con la clave');
      assert.equal((await get('/ventas',otherOwner)).ventas.length,0,'otro negocio no ve ventas ajenas');
    }finally{server.close();}
  });

  console.log(`${grupos} grupos de pruebas completados. MySQL no se modificó.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>memoria.sqlite?.close?.());
