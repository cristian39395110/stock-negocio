require('dotenv').config();require('./soloBasePruebas');
const assert=require('assert/strict'),crypto=require('crypto'),jwt=require('jsonwebtoken');
const db=require('../src/config/database'),M=require('../src/models');
const products=require('../src/services/productoComercialService'),sales=require('../src/services/ventaComercialService'),inventory=require('../src/services/inventarioService');
const app=require('../src/app');
async function main(){
  const tag=crypto.randomUUID().slice(0,8),date=new Date(Date.now()+30*86400000);
  const tenant=await M.Forrajeria.create({nombre:`Comercio ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  const other=await M.Forrajeria.create({nombre:`Otro ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:date});
  const owner=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:`comercio-${tag}`,rol:'dueño',passwordHash:'not-for-login'}),seller=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Vendedor',usuario:`seller-comercio-${tag}`,rol:'vendedor',passwordHash:'not-for-login'});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
  const token=user=>jwt.sign({id:user.id},process.env.JWT_SECRET||'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  async function request(path,body,user=owner,method=body?'POST':'GET'){const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,...await r.json()};}
  let count=0;const check=async(name,fn)=>{await fn();console.log(`OK ${name}`);count++;};
  const create=b=>products.crear(tenant.id,owner.id,b);
  const get=p=>M.Producto.findByPk(p.id);
  const prs=p=>M.PresentacionProducto.findAll({where:{productoId:p.id,forrajeriaId:tenant.id},order:[['factor','ASC']]});
  const sell=(p,pr,q,extra={})=>sales.crear(tenant.id,owner,{detalles:[{productoId:p.id,presentacionId:pr?.id,cantidad:q}],...extra});
  try{
    // Caja inicial para las pruebas comerciales.
    const aperturaInicial = await request('/api/cajas/abrir', {
      saldoInicial: 0
    });
    assert.equal(aperturaInicial.status, 201, JSON.stringify(aperturaInicial));

    await check('Contenido descriptivo independiente del inventario y edicion',async()=>{
      for(const [nombre,contenidoFisico,unidadMedida,tipoEnvase] of [['Coca-Cola',500,'ml','Botella'],['Coca-Cola',2.25,'L','Botella'],['Arroz Gallo',1,'kg','Paquete'],['Especial',2,'palmos','Sobre especial']]){
        const p=await create({nombre,contenidoFisico,unidadMedida,tipoEnvase,stock:15,precioVenta:100,codigo:`fisico-${tag}-${contenidoFisico}`});
        await sell(p,null,1);assert.equal(Number((await get(p)).stock),14);
        const updated=await request(`/api/productos/${p.id}`,{contenidoFisico:750,unidadMedida:'ml',tipoEnvase:'Lata'},owner,'PUT');assert.equal(updated.status,200);
        const current=await get(p);assert.equal(current.nombre,nombre);assert.equal(Number(current.contenidoFisico),750);assert.equal(current.tipoEnvase,'Lata');assert.equal(Number(current.stock),14);
        const list=await request(`/api/productos?busqueda=${encodeURIComponent(p.codigo)}`,null,seller);assert.equal(list.status,200);const found=list.productos.find(row=>row.id===p.id);assert.ok(found);assert.equal(found.costo,undefined);assert.ok(found.nombreVisual.includes('750 ml'));
      }
      const p=await create({nombre:'Nutricar fisico',contenidoFisico:22,unidadMedida:'kg',tipoEnvase:'Bolsa',tipoComercial:'bolsa',contenidoEnvase:22,cantidadComprada:3,precioVenta:100,precioEnvase:2000});
      await sell(p,null,5);assert.equal(Number((await get(p)).stock),61);
      const legacy=await create({nombre:'Anterior sin contenido',stock:3,precioVenta:10});
      const edited=await request(`/api/productos/${legacy.id}`,{nombre:'Anterior editado'},owner,'PUT');assert.equal(edited.status,200);assert.equal(edited.producto.contenidoFisico,null);assert.equal(edited.producto.nombreVisual,'Anterior editado');
      const foreign=await products.crear(other.id,owner.id,{nombre:'Contenido ajeno',contenidoFisico:1,unidadMedida:'kg',tipoEnvase:'Paquete',stock:1,precioVenta:10});
      const denied=await request(`/api/productos/${foreign.id}`,{contenidoFisico:2,unidadMedida:'kg'},owner,'PUT');assert.equal(denied.status,400);assert.equal(Number((await get(foreign)).contenidoFisico),1);
    });
    await check('Unidad: crear, vender una y varias; rechazar fracciones',async()=>{const p=await create({nombre:'Escoba',costo:3000,precioVenta:4500,stock:20});await sell(p,null,1);await sell(p,null,3);assert.equal(Number((await get(p)).stock),16);await assert.rejects(()=>sell(p,null,0.5));});
    await check('Galletitas: caja de 24, costo 500, unidad 800 y caja 16000',async()=>{const p=await create({nombre:'Galletitas',tipoComercial:'pack',unidadBase:'paquete',contenidoEnvase:24,cantidadComprada:2,costoCompra:12000,precioVenta:800,precioEnvase:16000,codigo:`uni-${tag}`,codigoEnvase:`caja-${tag}`});const [unit,box]=await prs(p);assert.equal(Number(p.costo),500);assert.equal(Number(p.stock),48);await sell(p,unit,1);assert.equal(Number((await get(p)).stock),47);const v=await sell(p,box,1);assert.equal(Number(v.total),16000);assert.equal(Number((await get(p)).stock),23);});
    await check('Caramelos y gaseosas comparten inventario entre presentaciones',async()=>{const c=await create({nombre:'Caramelos',tipoComercial:'pack',contenidoEnvase:100,cantidadComprada:1,costoCompra:5000,precioVenta:100,precioEnvase:9000});await sell(c,(await prs(c))[0],3);assert.equal(Number((await get(c)).stock),97);const p=await create({nombre:'Gaseosas',tipoComercial:'pack',unidadBase:'botella',contenidoEnvase:6,cantidadComprada:5,costoCompra:6000,precioVenta:1500,precioEnvase:8000});const [u,pack]=await prs(p);await sell(p,pack,1);await sell(p,u,1);assert.equal(Number((await get(p)).stock),23);});
    await check('Bolsas: abrir, terminar, vender cerrada y abrir otra automáticamente',async()=>{const p=await create({nombre:'Nutricar',tipoComercial:'bolsa',contenidoEnvase:22,cantidadComprada:5,costoCompra:30000,precioVenta:3000,precioEnvase:39000});const [kg,bag]=await prs(p);await sell(p,kg,3);let state=await inventory.resumen(await get(p));assert.equal(state.cerrados,4);assert.equal(Number(state.contenidoAbierto),19);await sell(p,kg,19);state=await inventory.resumen(await get(p));assert.equal(state.cerrados,4);assert.equal(Number(state.contenidoAbierto),0);assert.equal(Number(state.total),88);await sell(p,bag,1);await sell(p,kg,25.5);state=await inventory.resumen(await get(p));assert.equal(state.cerrados,1);assert.equal(Number(state.contenidoAbierto),18.5);assert.equal(Number(state.total),40.5);});
    await check('No vender bolsa completa usando solamente contenido abierto',async()=>{const p=await create({nombre:'Abierto',tipoComercial:'bolsa',contenidoEnvase:22,cantidadComprada:1,costoCompra:30000,precioVenta:3000,precioEnvase:39000});const [kg,bag]=await prs(p);await sell(p,kg,1);await assert.rejects(()=>sell(p,bag,1),/cerrados|Stock/);assert.equal(Number((await get(p)).stock),21);});
    await check('Líquidos: promoción 2 litros, costo y ganancia históricos',async()=>{const p=await create({nombre:'Jabón',tipoComercial:'liquido',contenidoEnvase:10,cantidadComprada:2,costoCompra:6000,precioVenta:1200,precioEnvase:10000});const [litro]=await prs(p);await M.Promocion.create({forrajeriaId:tenant.id,productoId:p.id,presentacionId:litro.id,nombre:'2 litros por 2000',tipo:'cantidad_x_precio',cantidadMinima:2,precioFijo:2000});const v=await sell(p,litro,2);assert.equal(Number(v.total),2000);assert.equal(Number(v.totalCosto),1200);assert.equal(Number(v.ganancia),800);assert.equal(Number((await get(p)).stock),18);await p.update({costo:900},{hooks:false});const detail=await M.DetalleVenta.findOne({where:{ventaId:v.id}});assert.equal(Number(detail.totalCosto),1200);assert.equal(Number(detail.cantidadBase),2);});
    await check('Promociones por pago no se acumulan y el servidor determina el total',async()=>{const p=await create({nombre:'Promo',costo:50,precioVenta:100,stock:10});const [u]=await prs(p);await M.Promocion.bulkCreate([{forrajeriaId:tenant.id,productoId:p.id,nombre:'Efectivo 10%',tipo:'porcentaje',porcentajeDescuento:10,cantidadMinima:1,medioPago:'efectivo'},{forrajeriaId:tenant.id,productoId:p.id,nombre:'Transferencia 5%',tipo:'porcentaje',porcentajeDescuento:5,cantidadMinima:1,medioPago:'transferencia'}]);assert.equal(Number((await sell(p,u,1,{medioPago:'efectivo'})).total),90);assert.equal(Number((await sell(p,u,1,{medioPago:'transferencia'})).total),95);await assert.rejects(()=>sales.crear(tenant.id,seller,{detalles:[{productoId:p.id,cantidad:1}],descuento:50}));});
    await check('Anular fraccionado conserva el estado abierto y no duplica stock',async()=>{const p=await create({nombre:'Devolución',tipoComercial:'bolsa',contenidoEnvase:22,cantidadComprada:1,costoCompra:30000,precioVenta:3000,precioEnvase:39000});const [kg]=await prs(p),v=await sell(p,kg,2.5),d=await M.DetalleVenta.findOne({where:{ventaId:v.id}});await assert.rejects(()=>sales.anular(tenant.id,owner,v.id,{}));await sales.anular(tenant.id,owner,v.id,{devoluciones:{[d.id]:'abierto'},motivo:'Prueba'});const s=await inventory.resumen(await get(p));assert.equal(s.cerrados,0);assert.equal(Number(s.total),22);await assert.rejects(()=>sales.anular(tenant.id,owner,v.id,{devoluciones:{[d.id]:'abierto'}}));});
    await check('Una bolsa completa devuelta abierta no vuelve a figurar cerrada',async()=>{const p=await create({nombre:'Bolsa devuelta abierta',tipoComercial:'bolsa',contenidoEnvase:22,cantidadComprada:1,costoCompra:30000,precioVenta:3000,precioEnvase:39000});const [,bag]=await prs(p),v=await sell(p,bag,1),d=await M.DetalleVenta.findOne({where:{ventaId:v.id}});await sales.anular(tenant.id,owner,v.id,{devoluciones:{[d.id]:'abierto'}});const state=await inventory.resumen(await get(p));assert.equal(state.cerrados,0);assert.equal(Number(state.contenidoAbierto),22);});
    await check('Precisión decimal: 1 litro menos 0,1 y 0,2 da exactamente 0,700',async()=>{const p=await create({nombre:'Decimal',tipoComercial:'liquido',contenidoEnvase:1,cantidadComprada:1,costoCompra:600,precioVenta:1200,precioEnvase:1000});const pr=(await prs(p)).find(p=>p.esBase);await sell(p,pr,'0.1');await sell(p,pr,'0.2');assert.equal((await get(p)).stock,'0.700');});
    await check('Costo promedio ponderado en recepciones; precio de venta intacto',async()=>{const p=await create({nombre:'Promedio',costo:100,precioVenta:300,stock:10});await products.ajustar(tenant.id,owner.id,p.id,{tipo:'ingreso',cantidad:10,costoCompra:200});const current=await get(p);assert.equal(Number(current.costo),150);assert.equal(Number(current.precioVenta),300);assert.equal(Number(current.stock),20);});
    await check('Promociones accesibles por API y presentación validada',async()=>{const list=await request('/api/promociones');assert.equal(list.status,200);const p=await create({nombre:'Oferta HTTP',precioVenta:1200,stock:10}),[pr]=await prs(p);const created=await request('/api/promociones',{nombre:'Dos por 2000 HTTP',productoId:p.id,presentacionId:pr.id,tipo:'cantidad_x_precio',cantidadMinima:2,precioFijo:2000});assert.equal(created.status,201);const quote=await request('/api/ventas/cotizar',{detalles:[{productoId:p.id,presentacionId:pr.id,cantidad:2}]});assert.equal(Number(quote.cotizacion.total),2000);});
    await check('Concurrencia: dos ventas no producen stock negativo',async()=>{const p=await create({nombre:'Último',stock:1,costo:1,precioVenta:2});const result=await Promise.allSettled([sell(p,null,1),sell(p,null,1)]);assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(Number((await get(p)).stock),0);});
    await check('Aislamiento de códigos, presentaciones y costos del vendedor',async()=>{const p=await create({nombre:'Aislado',codigo:`aislado-${tag}`,precioVenta:10,stock:3});await products.crear(other.id,owner.id,{nombre:'Otro',codigo:`aislado-${tag}`,precioVenta:20,stock:2});const [pr]=await prs(p);await assert.rejects(()=>sales.crear(other.id,owner,{detalles:[{productoId:p.id,presentacionId:pr.id,cantidad:1}]}));const r=await request('/api/productos',null,seller);assert.equal(r.status,200);assert.equal(r.productos.find(x=>x.id===p.id).costo,undefined);});
await check('Caja y anulación mantienen totales',async()=>{
  const cajaService = require('../src/services/cajaService');

  // Cerrar correctamente la caja utilizada por las pruebas anteriores.
  const cajaAnterior = await M.Caja.findOne({
    where: {
      forrajeriaId: tenant.id,
      estado: 'abierta'
    }
  });

  assert.ok(cajaAnterior, 'Debe existir una caja inicial abierta');

  await cajaService.cerrar(tenant.id, owner, cajaAnterior.id, {
    saldoFinalReal: cajaAnterior.saldoFinalEsperado,
    esperadoConfirmado: cajaAnterior.saldoFinalEsperado,
    observaciones: 'Cierre de caja de pruebas'
  });

  // Abrir un turno nuevo, sin ventas acumuladas.
  const c = await cajaService.abrir(tenant.id, owner, {
    saldoInicial: 0
  });

  const p = await create({
    nombre: 'Caja',
    stock: 5,
    costo: 50,
    precioVenta: 100
  });

  const v = await sell(p, null, 2);

  await c.reload();
  assert.equal(Number(c.saldoFinalEsperado), 200);

  await sales.anular(tenant.id, owner, v.id, {});

  await c.reload();
  assert.equal(Number(c.saldoFinalEsperado), 0);
});
    await check('QR temporal: vinculación única, entrega y deduplicación por evento',async()=>{const s=await request('/api/escaner/sesiones',{});assert.equal(s.status,200);const paired=await request('/api/escaner/vincular',{token:s.token});assert.equal(paired.status,200);assert.equal((await request('/api/escaner/vincular',{token:s.token})).status,400);const event={codigo:'7791234567890',eventId:crypto.randomUUID()};for(let i=0;i<2;i++){const r=await fetch(base+'/api/escaner/lectura',{method:'POST',headers:{Authorization:`Bearer ${paired.token}`,'Content-Type':'application/json'},body:JSON.stringify(event)});assert.equal(r.status,200);}const read=await request(`/api/escaner/sesiones/${s.id}?desde=0`);assert.equal(read.eventos.length,1);assert.equal((await request(`/api/escaner/sesiones/${s.id}?desde=0`,null,seller)).status,400);await request(`/api/escaner/sesiones/${s.id}`,null,owner,'DELETE');assert.equal((await request(`/api/escaner/sesiones/${s.id}?desde=0`)).status,400);});
    await check('Importar Excel con caja, costo, precio individual y código de envase',async()=>{
      const XLSX=require('xlsx'),book=XLSX.utils.book_new(),file=require('path').resolve(__dirname,`../uploads/test_fixtures/comercio-${tag}.xlsx`);
      XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['ART','COD','POR_CAJA','CAJAS','COSTO_CAJA','VENTA_UNIDAD','VENTA_CAJA','COD_CAJA'],['Galletitas importadas',`imp-${tag}`,24,1,12000,800,16000,`imp-caja-${tag}`]]),'Lista');XLSX.writeFile(book,file);
      const parsed=require('../src/services/excelParserService').parsearExcel(file),importador=require('../src/services/importacionService');
      const config={mapeo:{ART:'nombre',COD:'codigo',POR_CAJA:'contenidoEnvase',CAJAS:'cantidadComprada',COSTO_CAJA:'costoEnvase',VENTA_UNIDAD:'precioUnidad',VENTA_CAJA:'precioEnvase',COD_CAJA:'codigoEnvase'},tipoComercial:'pack',tipoPrecioArchivo:'costo',porcentajeRegla:40};
      const preview=await importador.simularImportacion(tenant.id,parsed.filas,config);assert.equal(preview.filas[0].accion,'crear');assert.equal(Number(preview.filas[0].costoNuevo),500);assert.equal(Number(preview.filas[0].precioVentaNuevo),800);
      const result=await importador.ejecutarImportacion(tenant.id,owner.id,{}, {...config,filas:preview.filas});assert.equal(result.productosCreados,1);const p=await M.Producto.findOne({where:{forrajeriaId:tenant.id,codigo:`imp-${tag}`}});assert.equal(Number(p.stock),24);const [unit,box]=await prs(p);assert.equal(Number(box.precioVenta),16000);await sell(p,unit,1);assert.equal(Number((await get(p)).stock),23);
      const update=await importador.simularImportacion(tenant.id,[{ART:'Galletitas importadas',COD:`imp-${tag}`,POR_CAJA:24,COSTO_CAJA:14400,VENTA_UNIDAD:850,VENTA_CAJA:17000}],config);assert.equal(update.filas[0].accion,'actualizar');
      const updated=await importador.ejecutarImportacion(tenant.id,owner.id,{}, {...config,filas:update.filas});assert.equal(updated.productosActualizados,1);await box.reload();assert.equal(Number(box.precioVenta),17000);
      await importador.revertirImportacion(tenant.id,owner.id,updated.id);await box.reload();assert.equal(Number(box.precioVenta),16000);await p.reload();assert.equal(Number(p.stock),23);assert.equal(Number(p.costo),500);
      const error=await importador.simularImportacion(tenant.id,[{ART:'Falta conversión',COSTO_CAJA:1000}],{mapeo:{ART:'nombre',COSTO_CAJA:'costoEnvase'},tipoPrecioArchivo:'costo',tipoComercial:'pack'});assert.equal(error.filas[0].accion,'error');
    });
    await check('Una fila fallida de importación no deja un producto parcial',async()=>{
      const importador=require('../src/services/importacionService');
      const result=await importador.ejecutarImportacion(tenant.id,owner.id,{}, {filas:[{accion:'crear',nombre:`Fallido-${tag}`,codigo:`fail-${tag}`,stock:10,costoNuevo:100,precioVentaNuevo:150,configuracionComercial:{tipoComercial:'bolsa',unidadBase:'kg',contenidoEnvase:22,controlEnvases:true,permiteDecimal:true,cantidadComprada:null,precioEnvase:2000}}]});
      assert.equal(result.productosCreados,0);assert.equal(result.filasConError,1);assert.equal(await M.Producto.count({where:{forrajeriaId:tenant.id,codigo:`fail-${tag}`}}),0);
    });
    console.log(`${count} escenarios comerciales superados.`);
  }finally{await new Promise(r=>server.close(r));await db.close();}
}
main().catch(e=>{console.error(e);process.exit(1);});
