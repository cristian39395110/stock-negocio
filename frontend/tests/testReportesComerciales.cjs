const path=require('node:path'),fs=require('node:fs');
require('../../backend/node_modules/dotenv').config({path:path.resolve(__dirname,'../../backend/.env')});
require('../../backend/tests/soloBasePruebas');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const jwt=require('../../backend/node_modules/jsonwebtoken'),{Op}=require('../../backend/node_modules/sequelize');
const {chromium,expect}=require('@playwright/test');
const M=require('../../backend/src/models'),db=require('../../backend/src/config/database');
const productos=require('../../backend/src/services/productoComercialService'),ventas=require('../../backend/src/services/ventaComercialService');
const {centavos,fijo}=require('../../backend/src/services/reporteComercialService');
const {resolverPeriodo}=require('../../backend/src/services/periodoReportesService');
const app=require('../../backend/src/app');
const tenants=[];let browser,server;const logging=db.options.logging;
(async()=>{
 await db.authenticate();
 try {
  const tag=crypto.randomUUID(),vencimiento=new Date(Date.now()+86400000*10);
  for(const nombre of ['Reportes A','Reportes B'])tenants.push(await M.Forrajeria.create({nombre:`${nombre} ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:vencimiento,fechaLimiteTolerancia:vencimiento}));
  const [a,b]=tenants;
  const usuario=(t,rol)=>M.Usuario.create({forrajeriaId:t.id,nombre:rol,usuario:crypto.randomUUID(),rol,passwordHash:'sin-login'});
  const owner=await usuario(a,'dueño'),other=await usuario(b,'dueño'),seller=await usuario(a,'vendedor');
  // Vender requiere la caja abierta en cada comercio.
  const cajas=require('../../backend/src/services/cajaService');await cajas.abrir(a.id,owner,{saldoInicial:0});await cajas.abrir(b.id,other,{saldoInicial:0});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
  const token=u=>jwt.sign({id:u.id},process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  async function request(url,user=owner){const res=await fetch(base+'/api'+url,{headers:{Authorization:`Bearer ${token(user)}`}});return {status:res.status,...await res.json()};}
  const crear=body=>productos.crear(a.id,owner.id,body);
  const prs=p=>M.PresentacionProducto.findAll({where:{productoId:p.id},order:[['id','ASC']]});
  const unidad=await crear({nombre:'Escoba histórica',costo:100,precioVenta:150,stock:100}),[prUnidad]=await prs(unidad);
  const bolsa=await crear({nombre:'Agrocan 22',tipoComercial:'bolsa',modoCarga:'envases',contenidoEnvase:22,cantidadComprada:10,costoCompra:22000,precioVenta:1500,precioEnvase:29700}),[kg,bolsa22]=await prs(bolsa);
  const liquido=await crear({nombre:'Detergente Skyp',tipoComercial:'liquido',modoCarga:'directo',cantidadDisponible:200,costoCompra:1000,presentaciones:[{nombre:'500 ml',factor:0.5,precioVenta:750},{nombre:'1 litro',factor:1,precioVenta:1500,permiteDecimal:true},{nombre:'5 litros',factor:5,precioVenta:7000}]}),[medio,litro,cinco]=await prs(liquido);
  const bidon=await crear({nombre:'Bidón histórico',tipoComercial:'liquido',modoCarga:'envases',contenidoEnvase:20,cantidadComprada:10,costoCompra:20000,precioVenta:1500,precioEnvase:25000}),[,bidon20]=await prs(bidon);
  const promo=await M.Promocion.create({forrajeriaId:a.id,productoId:unidad.id,presentacionId:prUnidad.id,nombre:'10% histórico',tipo:'porcentaje',cantidadMinima:1,porcentajeDescuento:10});
  const linea=(p,pr,cantidad)=>({productoId:p.id,presentacionId:pr.id,cantidad});
  async function vender(detalles,createdAt,extra={}){const venta=await ventas.crear(a.id,owner,{detalles,...extra});await M.Venta.update({createdAt:new Date(createdAt)},{where:{id:venta.id},silent:true});return venta;}
  const v1=await vender([linea(unidad,prUnidad,2)],'2026-10-10T15:00:00Z',{descuento:10,medioPago:'debito'});
  const v2=await vender([linea(bolsa,bolsa22,3),linea(bolsa,kg,12)],'2026-10-10T18:00:00Z');
  await vender([linea(liquido,medio,6),linea(liquido,cinco,2)],'2026-10-11T15:00:00Z');
  await vender([linea(bidon,bidon20,1)],'2026-10-11T16:00:00Z');
  const anulada=await vender([linea(bidon,bidon20,1)],'2026-10-11T18:00:00Z');
  const lineaAnulada=await M.DetalleVenta.findOne({where:{ventaId:anulada.id}});
  await ventas.anular(a.id,owner,anulada.id,{motivo:'Devolución completa',devoluciones:{[lineaAnulada.id]:'abierto'}});
  await vender([linea(unidad,prUnidad,1)],'2026-10-11T02:59:59Z');
  await vender([linea(unidad,prUnidad,1)],'2026-10-11T03:00:00Z');
  await vender([linea(unidad,prUnidad,1)],'2026-10-10T02:59:59Z');
  await vender([linea(unidad,prUnidad,1)],'2026-10-12T03:00:00Z');
  const productoAjeno=await productos.crear(b.id,other.id,{nombre:'Ajeno privado',costo:2500,precioVenta:5000,stock:10});
  const [prAjeno]=await prs(productoAjeno),ventaAjena=await ventas.crear(b.id,other,{detalles:[linea(productoAjeno,prAjeno,1)]});
  await M.Venta.update({createdAt:new Date('2026-10-10T15:00:00Z')},{where:{id:ventaAjena.id},silent:true});
  const consulta='/reportes/comercial?periodo=personalizado&desde=2026-10-10&hasta=2026-10-11&zonaHoraria=America%2FArgentina%2FBuenos_Aires';
  const sql=[];db.options.logging=s=>sql.push(s);
  const r=await request(consulta);db.options.logging=logging;
  assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(r.resumen.totalVendido,'151130.00');assert.equal(r.resumen.totalCosto,'111400.00');assert.equal(r.resumen.gananciaBruta,'39730.00');
  assert.equal(r.resumen.cantidadVentas,6);assert.equal(r.resumen.ticketPromedio,'25188.33');assert.equal(r.resumen.margenPorcentual,'26.29');
  assert.equal(r.conciliacion.ventasAnuladas,1);assert.equal(r.conciliacion.diferenciaIngresos,'0.00');assert.equal(r.conciliacion.ventasSinCosto,0);
  assert.equal(r.ventas.total,7);assert.equal(r.diarios.length,2);
  assert.equal(r.diarios[0].fecha,'2026-10-10');assert.equal(r.diarios[0].totalVendido,'107495.00');assert.equal(r.diarios[1].totalVendido,'43635.00');
  for(const campo of ['totalVendido','totalCosto','gananciaBruta']){
   assert.equal(fijo(r.diarios.reduce((s,d)=>s+centavos(d[campo]),0n)),r.resumen[campo]);
   assert.equal(fijo(r.productos.reduce((s,p)=>s+centavos(p[campo]),0n)),r.resumen[campo]);
   assert.equal(fijo(r.ventas.registros.filter(v=>v.estado==='confirmada').reduce((s,v)=>s+centavos(v[campo]),0n)),r.resumen[campo]);
  }
  const agro=r.productos.filter(p=>p.productoId===bolsa.id);assert.equal(agro.length,2);
  assert.equal(agro.find(p=>p.nombrePresentacion==='Bolsa').cantidadPresentaciones,'3.000');assert.equal(agro.find(p=>p.nombrePresentacion==='Bolsa').cantidadBase,'66.000');
  assert.equal(agro.find(p=>p.nombrePresentacion==='kg').cantidadBase,'12.000');
  assert.equal(r.productos.find(p=>p.nombrePresentacion==='500 ml').cantidadBase,'3.000');assert.equal(r.productos.find(p=>p.nombrePresentacion==='5 litros').cantidadBase,'10.000');
  assert.ok(sql.some(s=>/LIMIT 10 OFFSET 0/.test(s)));assert.ok(!sql.some(s=>/JOIN\s+`?productos`?\s/i.test(s)));assert.ok(sql.length<15);
  console.log('OK conciliación: 151130,00 vendidos - 111400,00 de costo = 39730,00 de ganancia; seis ventas vigentes, ticket 25188,33 y margen 26,29%. Resumen, días, presentaciones y ventas cuadran.');
  console.log('OK fechas: medianoche local incluye 02:59:59 UTC en el día anterior y 03:00:00 UTC en el siguiente; anulaciones y devoluciones completas excluidas.');

  await M.Producto.update({nombre:'Nombre actual cambiado',costo:8888,precioVenta:9999},{where:{id:unidad.id},hooks:false});
  await M.PresentacionProducto.update({nombre:'Presentación actual cambiada',precioVenta:9999},{where:{id:prUnidad.id}});await promo.update({nombre:'Promoción actual cambiada'});
  const despues=await request(consulta);assert.deepEqual(despues.resumen,r.resumen);assert.deepEqual(despues.productos,r.productos);
  const anterior=await request('/reportes/ganancias?desde=2026-10-10&hasta=2026-10-11');assert.equal(anterior.resumen.totalVendido,r.resumen.totalVendido);assert.equal(anterior.resumen.gananciaTotal,r.resumen.gananciaBruta);
  const rankingAnterior=await request('/reportes/productos-top?desde=2026-10-10&hasta=2026-10-11');assert.equal(rankingAnterior.status,200);assert.ok(rankingAnterior.ranking.some(p=>p.nombrePresentacion==='Bolsa'));
  const detalle=await request(`/reportes/ventas/${v1.id}`);assert.equal(detalle.venta.detalles[0].nombreProducto,'Escoba histórica');
  assert.equal(detalle.venta.detalles[0].precioUnitario,'150.00');assert.equal(detalle.venta.detalles[0].totalCosto,'200.00');assert.equal(detalle.venta.detalles[0].subtotalHistorico,'300.00');
  assert.equal(detalle.venta.detalles[0].descuentoTotal,'40.00');assert.equal(detalle.venta.detalles[0].descripcionPromocion,'10% histórico');assert.equal(detalle.venta.totalVendido,'260.00');
  assert.equal((await request(`/reportes/ventas/${v2.id}`)).venta.detalles.length,2);
  assert.equal((await request(`/reportes/ventas/${anulada.id}`)).venta.detalles[0].estadoDevolucion,'abierto');
  const otro=await request(consulta,other);assert.equal(otro.resumen.totalVendido,'5000.00');assert.ok(otro.productos.every(p=>p.nombreProducto==='Ajeno privado'));
  assert.equal((await request(`/reportes/ventas/${v1.id}`,other)).status,404);
  for(const url of [consulta,`/reportes/ventas/${v1.id}`,'/reportes/ganancias','/reportes/productos-top','/reportes/exportar'])assert.equal((await request(url,seller)).status,403);
  console.log('OK snapshots: cambiar nombres, costos, precios y promoción del catálogo no altera reportes ni detalle histórico. Costos y ganancias bloqueados para vendedores y aislados entre dos comercios.');

  for(const instante of ['2026-03-08T04:59:59Z','2026-03-08T05:00:00Z','2026-03-09T03:59:59Z','2026-03-09T04:00:00Z'])await vender([linea(unidad,prUnidad,1)],instante);
  const dst=await request('/reportes/comercial?periodo=personalizado&desde=2026-03-08&hasta=2026-03-08&zonaHoraria=America%2FNew_York');
  assert.equal(dst.status,200,JSON.stringify(dst));assert.equal(dst.resumen.cantidadVentas,2);assert.equal(dst.diarios[0].fecha,'2026-03-08');assert.equal(+new Date(dst.periodo.finExclusivo)-+new Date(dst.periodo.inicio),23*3600000);
  for(const periodo of ['hoy','ayer','ultimos7','mes','mesAnterior']){const pres=await request(`/reportes/comercial?periodo=${periodo}`);assert.equal(pres.status,200);const esperado=resolverPeriodo(a.id,{periodo});assert.equal(pres.periodo.desde,esperado.desde);assert.equal(pres.periodo.hasta,esperado.hasta);}
  for(const q of ['periodo=no','periodo=personalizado&desde=2026-02-30&hasta=2026-03-01','periodo=personalizado&desde=2026-10-11&hasta=2026-10-10','zonaHoraria=NoExiste','pagina[]=1','pagina=0','dia=1900-01-01'])assert.equal((await request('/reportes/comercial?'+q)).status,400);
  const vacio=await request('/reportes/comercial?periodo=personalizado&desde=2001-01-01&hasta=2001-01-02');assert.equal(vacio.resumen.totalVendido,'0.00');assert.equal(vacio.resumen.ticketPromedio,'0.00');assert.equal(vacio.ventas.total,0);
  for(let i=0;i<11;i++)await vender([linea(unidad,prUnidad,1)],`2026-10-13T${String(10+i).padStart(2,'0')}:00:00Z`);
  const paginado='/reportes/comercial?periodo=personalizado&desde=2026-10-13&hasta=2026-10-13';
  const pag1=await request(paginado),pag2=await request(paginado+'&pagina=2');assert.equal(pag1.ventas.total,11);assert.equal(pag1.ventas.registros.length,10);assert.equal(pag2.ventas.registros.length,1);
  assert.ok(!pag1.ventas.registros.some(v=>v.id===pag2.ventas.registros[0].id));
  console.log('OK rangos y rendimiento: presets, día vacío, horario de verano real en SQL, validación de parámetros, historial 10/1 sin duplicados y número constante de consultas.');

  const legado=await M.Venta.create({forrajeriaId:a.id,usuarioId:owner.id,numeroVenta:'LEGADO-'+tag,subtotal:300,total:300,totalCosto:0,ganancia:300,estado:'confirmada',createdAt:new Date('2026-09-15T15:00:00Z')});
  await M.DetalleVenta.create({forrajeriaId:a.id,ventaId:legado.id,productoId:unidad.id,nombreProducto:'Legado sin costo verificable',unidadVenta:'kg',cantidad:1,precioUnitario:300,totalVenta:300,totalCosto:0,costoUnitario:0,ganancia:300});
  await M.Venta.create({forrajeriaId:a.id,usuarioId:owner.id,numeroVenta:'SIN-LINEAS-'+tag,subtotal:50,total:50,totalCosto:0,ganancia:50,estado:'confirmada',createdAt:new Date('2026-09-16T15:00:00Z')});
  const desconocido=await request('/reportes/comercial?periodo=personalizado&desde=2026-09-15&hasta=2026-09-16');
  assert.equal(desconocido.resumen.totalVendido,'350.00');assert.equal(desconocido.resumen.totalCosto,null);assert.equal(desconocido.resumen.gananciaBruta,null);assert.equal(desconocido.resumen.margenPorcentual,null);
  assert.equal(desconocido.conciliacion.ventasSinCosto,2);assert.equal(desconocido.conciliacion.ventasDescuadradas,1);assert.equal(desconocido.conciliacion.diferenciaIngresos,'50.00');
  assert.equal(desconocido.productos[0].cantidadBase,null);
  console.log('OK históricos incompletos: ingresos conservados, costos/ganancias/márgenes no inventados, unidades base faltantes explícitas y descuadres detectados sin modificar registros.');

  const perdida=await crear({nombre:'Venta bajo costo',costo:100,precioVenta:50,stock:1}),[prPerdida]=await prs(perdida);
  const gratis=await crear({nombre:'Venta sin ingreso',costo:10,precioVenta:0,stock:1}),[prGratis]=await prs(gratis);
  await vender([linea(perdida,prPerdida,1)],'2026-09-20T15:00:00Z');await vender([linea(gratis,prGratis,1)],'2026-09-20T16:00:00Z');
  const negativo=await request('/reportes/comercial?periodo=personalizado&desde=2026-09-20&hasta=2026-09-20');
  assert.equal(negativo.resumen.totalVendido,'50.00');assert.equal(negativo.resumen.totalCosto,'110.00');assert.equal(negativo.resumen.gananciaBruta,'-60.00');assert.equal(negativo.resumen.margenPorcentual,'-120.00');
  const sinCosto=await crear({nombre:'Costo cero registrado',costo:0,precioVenta:100,stock:1}),[prSinCosto]=await prs(sinCosto);await vender([linea(sinCosto,prSinCosto,1)],'2026-09-21T15:00:00Z');
  const cero=await request('/reportes/comercial?periodo=personalizado&desde=2026-09-21&hasta=2026-09-21');assert.equal(cero.resumen.totalCosto,'0.00');assert.equal(cero.resumen.costoHistoricoConfiable,true);assert.equal(cero.resumen.gananciaBruta,'100.00');

  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage(),errores=[];page.on('pageerror',e=>errores.push(e.message));
  await page.addInitScript(({token,id,forrajeriaId})=>{localStorage.setItem('saas_token',token);localStorage.setItem('saas_usuario',JSON.stringify({id,forrajeriaId,nombre:'Dueño',rol:'dueño'}));},{token:token(owner),id:owner.id,forrajeriaId:a.id});
  await page.goto(base+'/reportes');await expect(page.getByRole('heading',{name:'Reportes comerciales',exact:true})).toBeVisible();
  await expect(page.getByText('Cargando reporte…',{exact:true})).toHaveCount(0);
  async function aplicar(desde,hasta){await page.getByRole('button',{name:'Rango personalizado',exact:true}).click();await page.getByLabel('Reportes desde',{exact:true}).fill(desde);await page.getByLabel('Reportes hasta',{exact:true}).fill(hasta);
   const res=page.waitForResponse(r=>r.url().includes('/api/reportes/comercial?')&&r.url().includes(`desde=${desde}`)&&r.url().includes(`hasta=${hasta}`));await page.getByRole('button',{name:'Aplicar período',exact:true}).click();assert.equal((await res).status(),200);await expect(page.getByText('Cargando reporte…',{exact:true})).toHaveCount(0);}
  await aplicar('2026-10-10','2026-10-11');
  await expect(page.locator('.reporte-indicadores article').filter({has:page.getByRole('heading',{name:'Total vendido',exact:true})})).toContainText('151.130,00');
  await expect(page.getByRole('heading',{name:'Detalle de productos vendidos',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Consultar ventas del 2026-10-10',exact:true}).click();
  await expect(page.getByText('3 operaciones del 10/10/2026. Las anuladas conservan su historial y no suman a los indicadores.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:`Detalle de ${v1.numeroVenta}`,exact:true}).click();const panel=page.getByRole('region',{name:'Detalle de venta',exact:true});
  await expect(panel.getByText('Escoba histórica',{exact:true})).toBeVisible();await expect(panel.getByText('10% histórico',{exact:true})).toBeVisible();await expect(panel).toContainText('260,00');
  await page.getByRole('button',{name:'Cerrar detalle',exact:true}).click();await page.getByRole('button',{name:'Ver todo el período',exact:true}).click();
  await expect(page.getByText('7 operaciones. Las anuladas conservan su historial y no suman a los indicadores.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:`Detalle de ${anulada.numeroVenta}`,exact:true}).click();await expect(panel).toContainText('Esta venta está anulada');
  const dir=path.resolve(__dirname,'../test-results');fs.mkdirSync(dir,{recursive:true});await page.screenshot({path:path.join(dir,'reportes-escritorio.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.ok(await page.locator('.reportes-comerciales').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  for(const tabla of await page.locator('.reporte-tabla').all())assert.ok(await tabla.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.screenshot({path:path.join(dir,'reportes-movil.png'),fullPage:true});
  await aplicar('2026-10-13','2026-10-13');await expect(page.getByText('Página 1 de 2',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(page.getByText('Página 2 de 2',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Reportes desde',{exact:true})).toHaveValue('2026-10-13');
  await aplicar('2026-09-15','2026-09-16');await expect(page.getByRole('alert').filter({hasText:'sin costo histórico verificable'})).toBeVisible();
  assert.deepEqual(errores,[]);
  const vendedor=await browser.newContext(),vp=await vendedor.newPage();await vp.addInitScript(({token,id,forrajeriaId})=>{localStorage.setItem('saas_token',token);localStorage.setItem('saas_usuario',JSON.stringify({id,forrajeriaId,nombre:'Vendedor',rol:'vendedor'}));},{token:token(seller),id:seller.id,forrajeriaId:a.id});
  await vp.goto(base+'/reportes');await expect(vp.getByRole('heading',{name:'Productos y stock',exact:true})).toBeVisible();await expect(vp.getByRole('link',{name:'Reportes',exact:true})).toHaveCount(0);await vendedor.close();
  console.log('OK navegador real: indicadores, gráfico, consulta por día, detalle histórico y anulaciones, rangos, paginación, advertencias de calidad, escritorio/móvil y bloqueo del vendedor. Sin errores JavaScript.');
 } finally {
  db.options.logging=logging;await browser?.close();if(server)await new Promise(r=>server.close(r));
  if(tenants.length)await db.transaction(async transaction=>{
   const where={forrajeriaId:{[Op.in]:tenants.map(t=>t.id)}};
   for(const model of [M.DetalleVenta,M.StockMovimiento,M.HistorialPrecio,M.Promocion,M.CodigoProducto,M.EnvaseInventario,M.PresentacionProducto,M.Venta,M.Producto,M.Usuario])await model.destroy({where,transaction});
   for(const tenant of tenants)await tenant.destroy({transaction});
  });await db.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
