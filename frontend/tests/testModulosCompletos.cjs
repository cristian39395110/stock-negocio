const path=require('node:path');
require('../../backend/node_modules/dotenv').config({path:path.resolve(__dirname,'../../backend/.env')});
require('../../backend/tests/soloBasePruebas');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const jwt=require('../../backend/node_modules/jsonwebtoken'),{Op}=require('../../backend/node_modules/sequelize');
const {chromium,expect}=require('@playwright/test');
const M=require('../../backend/src/models'),db=require('../../backend/src/config/database');
const app=require('../../backend/src/app');
const tenants=[];let browser,server;const logging=db.options.logging;
(async()=>{
 await db.authenticate();
 try {
  const fecha=new Date(Date.now()+86400000*10),tag=crypto.randomUUID();
  for(const nombre of ['Integral A','Integral B'])tenants.push(await M.Forrajeria.create({nombre:`${nombre} ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:fecha,fechaLimiteTolerancia:fecha}));
  const [a,b]=tenants;
  const usuario=(t,rol)=>M.Usuario.create({forrajeriaId:t.id,nombre:rol,usuario:crypto.randomUUID(),rol,passwordHash:'sin-login'});
  const owner=await usuario(a,'dueño'),other=await usuario(b,'dueño'),seller=await usuario(a,'vendedor');
  // Vender requiere la caja abierta en cada comercio.
  const cajas=require('../../backend/src/services/cajaService');await cajas.abrir(a.id,owner,{saldoInicial:0});await cajas.abrir(b.id,other,{saldoInicial:0});
  const token=u=>jwt.sign({id:u.id},process.env.JWT_SECRET||'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
  async function request(url,body,user=owner,method=body?'POST':'GET'){
   const r=await fetch(base+'/api'+url,{method,headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
   return {status:r.status,...await r.json()};
  }
  async function crear(body){const r=await request('/productos',body);assert.equal(r.status,201,JSON.stringify(r));return r.producto;}
  const presentaciones=p=>M.PresentacionProducto.findAll({where:{productoId:p.id},order:[['id','ASC']]});
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const context=await browser.newContext({permissions:['camera']}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({token,id,forrajeriaId})=>{localStorage.setItem('saas_token',token);localStorage.setItem('saas_usuario',JSON.stringify({id,forrajeriaId,nombre:'Prueba',rol:'dueño'}));},{token:token(owner),id:owner.id,forrajeriaId:a.id});
  await page.goto(base+'/proveedores');
  // Alta y edición de proveedores en ventana; cada proveedor se muestra en una tarjeta.
  await page.getByRole('button',{name:'Nuevo proveedor'}).first().click();
  await page.getByLabel('Nombre comercial del proveedor',{exact:true}).fill('Proveedor integral');
  await page.getByLabel('WhatsApp del proveedor (opcional)',{exact:true}).fill('+54 9 11 1234 5678');
  await page.getByLabel('Observaciones del proveedor (opcional)',{exact:true}).fill('Entrega los lunes\nCuenta del comercio');
  let res=page.waitForResponse(r=>r.url().endsWith('/api/proveedores')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Guardar proveedor',exact:true}).click();
  const creado=await res;assert.equal(creado.status(),201);const proveedor=(await creado.json()).proveedor;
  assert.equal(proveedor.whatsapp,'+54 9 11 1234 5678');assert.equal(proveedor.observaciones,'Entrega los lunes\nCuenta del comercio');
  await expect(page.getByRole('article',{name:'Proveedor Proveedor integral'}).getByRole('link',{name:/WhatsApp/})).toHaveAttribute('href','https://wa.me/5491112345678');
  await page.getByRole('button',{name:'Editar Proveedor integral',exact:true}).click();
  await expect(page.getByLabel('Observaciones del proveedor (opcional)',{exact:true})).toHaveValue(proveedor.observaciones);
  await page.getByLabel('WhatsApp del proveedor (opcional)',{exact:true}).fill('5491187654321');
  await page.getByLabel('Observaciones del proveedor (opcional)',{exact:true}).fill('Actualizado');
  res=page.waitForResponse(r=>r.url().endsWith(`/api/proveedores/${proveedor.id}`)&&r.request().method()==='PUT');
  await page.getByRole('button',{name:'Guardar proveedor',exact:true}).click();assert.equal((await res).status(),200);
  const guardado=await M.Proveedor.findByPk(proveedor.id);assert.equal(guardado.observaciones,'Actualizado');assert.equal(guardado.whatsapp,'5491187654321');
  const ajeno=await request('/proveedores',{nombre:'Ajeno',whatsapp:'5491123456789',observaciones:'Privado'},other);assert.equal(ajeno.status,201);
  assert.equal((await request(`/proveedores/${ajeno.proveedor.id}`,{observaciones:'Intrusión'},owner,'PUT')).status,404);
  assert.equal((await request(`/proveedores/${proveedor.id}`,{whatsapp:'5491111111111'},seller,'PUT')).status,403);
  assert.equal((await request('/proveedores',{nombre:'Inválido',whatsapp:'javascript:123456789'})).status,400);
  assert.ok(!(await request('/proveedores')).proveedores.some(p=>p.id===ajeno.proveedor.id));
  console.log('OK proveedores: crear/editar/consultar WhatsApp y observaciones en interfaz y MySQL; enlace wa.me seguro; aislamiento y permisos.');

  await page.goto(base+'/productos');await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click();
  await page.getByLabel('Nombre del producto',{exact:true}).fill('Rápido integral');
  await page.getByLabel('Costo por unidad',{exact:true}).fill('111');
  await page.getByLabel('Cómo establecer los precios').selectOption('porcentaje');
  await expect(page.getByLabel('¿A cuánto vendés cada unidad?',{exact:true})).toHaveValue('166.50');
  await page.getByLabel('Redondear al múltiplo más cercano').selectOption('50');
  await expect(page.getByLabel('¿A cuánto vendés cada unidad?',{exact:true})).toHaveValue('150.00');
  await page.getByLabel('¿A cuánto vendés cada unidad?',{exact:true}).fill('175.34');
  await page.getByRole('button',{name:'+ Crear proveedor',exact:true}).click();
  await page.getByLabel('Nombre comercial del proveedor',{exact:true}).fill('Rápido contacto');
  await page.getByLabel('WhatsApp del proveedor (opcional)',{exact:true}).fill('5491199999999');
  await page.getByLabel('Observaciones del proveedor (opcional)',{exact:true}).fill('Desde producto');
  res=page.waitForResponse(r=>r.url().endsWith('/api/proveedores')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Guardar proveedor',exact:true}).click();const rapido=(await (await res).json()).proveedor;
  await expect(page.getByLabel('Nombre del producto',{exact:true})).toHaveValue('Rápido integral');
  res=page.waitForResponse(r=>r.url().endsWith('/api/productos')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Guardar producto',exact:true}).click();assert.equal((await res).status(),201);
  assert.equal((await M.Proveedor.findByPk(rapido.id)).observaciones,'Desde producto');
  const productoRapido=await M.Producto.findOne({where:{forrajeriaId:a.id,nombre:'Rápido integral'}});
  assert.equal(productoRapido.precioVenta,'175.34');assert.equal(productoRapido.costo,'111.0000');

  for(let i=0;i<25;i++)await crear({nombre:`Página ${String(i).padStart(2,'0')}`,proveedorId:proveedor.id,costo:100,precioVenta:150,stock:i%2?30:5,stockMinimo:10,categoria:i%2?'Otra':'Limpieza',marca:'Marca integral',codigo:`pag-${i}-${tag}`});
  const sql=[];db.options.logging=s=>sql.push(s);
  const p1=await request('/productos?pagina=1&busqueda=Página'),p2=await request('/productos?pagina=2&busqueda=Página'),p3=await request('/productos?pagina=3&busqueda=Página');
  db.options.logging=logging;
  assert.equal(p1.total,25);assert.equal(p1.paginas,3);assert.equal(p1.productos.length,10);assert.equal(p2.productos.length,10);assert.equal(p3.productos.length,5);
  assert.equal(new Set([...p1.productos,...p2.productos,...p3.productos].map(p=>p.id)).size,25);
  const selects=sql.filter(s=>/SELECT .*FROM `productos` AS `Producto`/.test(s)&&!s.includes('count(')&&!s.includes('GROUP BY'));
  assert.equal(selects.length,3);assert.ok(selects.every(s=>/LIMIT \d+, 10/.test(s)));assert.ok(selects.some(s=>s.includes('LIMIT 10, 10')));
  assert.equal((await request('/productos?pagina=0')).status,400);assert.equal((await request('/productos?pagina=1%20OR%201=1')).status,400);
  assert.equal((await request('/productos?pagina[]=1')).status,400);
  const f=await request(`/productos?pagina=1&busqueda=Página&proveedorId=${proveedor.id}&categoria=Limpieza&marca=Marca%20integral&bajoStock=true`);
  assert.equal(f.total,13);assert.equal(f.productos.length,10);assert.equal(f.paginas,2);
  assert.equal((await request('/productos?pagina=1&busqueda=%25')).total,0);
  await page.reload();await page.getByLabel('Buscar producto',{exact:true}).fill('Página');
  await expect(page.getByText('Página 1 de 3',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(page.getByText('Página 2 de 3',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Buscar producto',{exact:true})).toHaveValue('Página');
  await page.getByLabel('Filtrar por proveedor',{exact:true}).selectOption(String(proveedor.id));
  await page.getByLabel('Filtrar por categoría',{exact:true}).selectOption('Limpieza');
  await page.getByLabel('Filtrar por marca',{exact:true}).selectOption('Marca integral');await page.getByLabel('Solo stock bajo',{exact:true}).check();
  await expect(page.getByText('Página 1 de 2',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(page.getByText('Página 2 de 2',{exact:true})).toBeVisible();
  await expect(page.locator('.ps-tabla tbody tr')).toHaveCount(3);
  const porCodigo=await request(`/productos?pagina=1&busqueda=pag-24-${tag}`);assert.equal(porCodigo.total,1);
  console.log('OK paginación: 25 productos en páginas 10/10/5; SQL capturado con LIMIT/OFFSET; filtros previos al límite; búsqueda por código; navegación y filtros persistentes en navegador.');

  const unidad=await crear({nombre:'Venta unidad',codigo:`venta-${tag}`,costo:100,precioVenta:150,stock:20}),[prUnidad]=await presentaciones(unidad);
  const liquido=await crear({nombre:'Venta líquido',tipoComercial:'liquido',modoCarga:'directo',cantidadDisponible:200,costoCompra:1000,presentaciones:[{nombre:'500 ml',factor:0.5,precioVenta:750,codigo:`medio-${tag}`},{nombre:'1 litro',factor:1,precioVenta:1500,permiteDecimal:true},{nombre:'2 litros',factor:2,precioVenta:2900}]}),prsLiquido=await presentaciones(liquido);
  const kilos=await crear({nombre:'Venta kilos',tipoComercial:'bolsa',modoCarga:'directo',cantidadDisponible:50,costoCompra:1000,precioVenta:1500}),[prKilo]=await presentaciones(kilos);
  const bolsas=await crear({nombre:'Venta bolsas',tipoComercial:'bolsa',modoCarga:'envases',contenidoEnvase:22,cantidadComprada:10,costoCompra:22000,precioVenta:1500,precioEnvase:29700});
  const bidones=await crear({nombre:'Venta bidones',tipoComercial:'liquido',modoCarga:'envases',contenidoEnvase:20,cantidadComprada:10,costoCompra:20000,precioVenta:1500,precioEnvase:25000});
  await M.Promocion.create({forrajeriaId:a.id,productoId:unidad.id,presentacionId:prUnidad.id,nombre:'10 por ciento',tipo:'porcentaje',cantidadMinima:1,porcentajeDescuento:10});
  await page.goto(base+'/ventas');await expect(page.getByRole('button',{name:'Agregar Venta unidad - unidad',exact:true})).toBeVisible();const scan=page.getByPlaceholder('Escaneá y presioná Enter');
  await scan.fill(`venta-${tag}`);await scan.press('Enter');
  await page.getByRole('heading',{name:'Venta en Caja',exact:true}).click();await page.keyboard.type(`venta-${tag}`,{delay:5});await page.keyboard.press('Enter');
  await expect(page.getByLabel('Cantidad de Venta unidad unidad',{exact:true})).toHaveValue('2');
  await page.getByLabel('Buscar por nombre',{exact:true}).fill('Venta líquido');
  await page.getByRole('group',{name:'Presentaciones de Venta líquido',exact:true}).getByRole('button',{name:/500 ml/}).click();
  await page.getByRole('button',{name:'Agregar Venta líquido - 500 ml',exact:true}).click();
  await page.getByLabel('Buscar por nombre',{exact:true}).fill('Venta kilos');await page.getByRole('button',{name:'Agregar Venta kilos - kg',exact:true}).click();
  await page.getByLabel('Cantidad de Venta kilos kg',{exact:true}).fill('0.25');
  await page.getByRole('button',{name:'Débito',exact:true}).click();await page.getByLabel('Descuento adicional autorizado',{exact:true}).fill('10');
  await expect(page.locator('.sale-total')).toContainText('1.385,00');
  const confirmar=page.getByRole('button',{name:'Confirmar venta',exact:true});await expect(confirmar).toBeEnabled();
  res=page.waitForResponse(r=>r.url().endsWith('/api/ventas')&&r.request().method()==='POST');
  await confirmar.evaluate(el=>{el.click();el.click();});
  const ventaRes=await res,venta=(await ventaRes.json()).venta,bodyVenta=ventaRes.request().postDataJSON();assert.equal(ventaRes.status(),201);assert.equal(Number(venta.total),1385);
  assert.equal((await M.Producto.findByPk(unidad.id)).stock,'18.000');assert.equal((await M.Producto.findByPk(liquido.id)).stock,'199.500');assert.equal((await M.Producto.findByPk(kilos.id)).stock,'49.750');
  assert.equal(await M.Venta.count({where:{forrajeriaId:a.id}}),1);assert.equal(await M.StockMovimiento.count({where:{forrajeriaId:a.id,tipo:'venta'}}),3);
  assert.equal((await request('/ventas',bodyVenta)).venta.id,venta.id);
  assert.equal((await request('/ventas',{...bodyVenta,detalles:[{productoId:unidad.id,presentacionId:prUnidad.id,cantidad:4}]})).status,400);
  const uuid=crypto.randomUUID(),repetida={detalles:[{productoId:unidad.id,presentacionId:prUnidad.id,cantidad:1}],offlineUuid:uuid};
  const concurrentes=await Promise.all([request('/ventas',repetida),request('/ventas',repetida)]);assert.equal(concurrentes[0].venta.id,concurrentes[1].venta.id);
  assert.equal((await M.Producto.findByPk(unidad.id)).stock,'17.000');
  for(const p of [bolsas,bidones]){const prs=await presentaciones(p);assert.equal((await request('/ventas',{detalles:[{productoId:p.id,presentacionId:prs[1].id,cantidad:1}]})).status,201);}
  const insuficiente=await request('/ventas',{detalles:[{productoId:liquido.id,presentacionId:prsLiquido[2].id,cantidad:1000}]});assert.equal(insuficiente.status,400);
  assert.equal((await M.Producto.findByPk(liquido.id)).stock,'199.500');
  const combinado={detalles:[{productoId:liquido.id,presentacionId:prsLiquido[0].id,cantidad:399},{productoId:liquido.id,presentacionId:prsLiquido[2].id,cantidad:1}]};
  assert.equal((await request('/ventas/cotizar',combinado)).status,400);assert.equal((await request('/ventas',combinado)).status,400);
  assert.equal((await M.Producto.findByPk(liquido.id)).stock,'199.500');
  assert.equal(await M.StockMovimiento.count({where:{productoId:liquido.id,tipo:'venta'}}),1);
  const ultimo=await crear({nombre:'Último disponible',costo:10,precioVenta:20,stock:1}),[prUltimo]=await presentaciones(ultimo);
  const ultimas=await Promise.all([request('/ventas',{detalles:[{productoId:ultimo.id,presentacionId:prUltimo.id,cantidad:1}]}),request('/ventas',{detalles:[{productoId:ultimo.id,presentacionId:prUltimo.id,cantidad:1}]})]);
  assert.deepEqual(ultimas.map(r=>r.status).sort(),[201,400]);assert.equal((await M.Producto.findByPk(ultimo.id)).stock,'0.000');
  assert.equal(await M.StockMovimiento.count({where:{productoId:ultimo.id,tipo:'venta'}}),1);
  await page.getByRole('button',{name:/Escanear con celular/}).click();await page.getByRole('button',{name:/Usar cámara de este dispositivo/}).click();await expect(page.locator('video')).toBeVisible();await page.getByRole('button',{name:'Cerrar cámara',exact:true}).click();
  await page.setViewportSize({width:390,height:844});await page.getByLabel('Buscar por nombre',{exact:true}).fill('Venta');
  assert.ok(await page.locator('.venta-selector-nuevo').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  const listadoVendedor=await request('/productos?pagina=1',null,seller);for(const p of listadoVendedor.productos){assert.equal(p.costo,undefined);assert.equal(p.porcentajeGanancia,undefined);}
  const historial=await request('/ventas',null,seller);for(const v of historial.ventas){assert.equal(v.totalCosto,undefined);assert.equal(v.ganancia,undefined);for(const d of v.detalles){assert.equal(d.costoUnitario,undefined);assert.equal(d.totalCosto,undefined);}}
  assert.equal((await request('/ventas',{detalles:[{productoId:unidad.id,presentacionId:prUnidad.id,cantidad:1}]},other)).status,400);
  assert.equal((await request(`/productos/${unidad.id}`,null,seller,'DELETE')).status,403);
  assert.equal((await request(`/productos/${unidad.id}/stock`,{tipo:'ingreso',cantidad:1},seller)).status,403);
  assert.equal((await request('/precios/historial',null,seller)).status,403);
  assert.equal((await request('/reportes/exportar',null,seller)).status,403);
  const contextoVendedor=await browser.newContext(),paginaVendedor=await contextoVendedor.newPage();
  await paginaVendedor.addInitScript(({token,id,forrajeriaId})=>{localStorage.setItem('saas_token',token);localStorage.setItem('saas_usuario',JSON.stringify({id,forrajeriaId,nombre:'Vendedor',rol:'vendedor'}));},{token:token(seller),id:seller.id,forrajeriaId:a.id});
  await paginaVendedor.goto(base+'/productos');await expect(paginaVendedor.getByRole('heading',{name:'Productos y stock',exact:true})).toBeVisible();
  await expect(paginaVendedor.getByRole('columnheader',{name:'Costo',exact:true})).toHaveCount(0);
  await expect(paginaVendedor.getByRole('button',{name:'+ Nuevo producto',exact:true})).toHaveCount(0);
  await paginaVendedor.goto(base+'/ventas');await expect(paginaVendedor.getByRole('heading',{name:'Venta en Caja',exact:true})).toBeVisible();
  await expect(paginaVendedor.getByLabel('Descuento adicional autorizado',{exact:true})).toHaveCount(0);await contextoVendedor.close();
  console.log('OK ventas: selección compacta, USB, cámara, unidades/kilos/litros/bolsas/bidones, promociones, descuento y débito; doble clic y reintentos no duplican ventas ni movimientos; concurrencia y aislamiento.');

  await page.goto(base+'/productos');await page.getByLabel('Buscar producto',{exact:true}).fill('Venta unidad');
  await expect(page.locator('.ps-tabla tbody').getByText('Venta unidad',{exact:true})).toBeVisible();
  page.once('dialog',d=>d.accept());res=page.waitForResponse(r=>r.url().endsWith(`/api/productos/${unidad.id}`)&&r.request().method()==='DELETE');
  await page.getByRole('button',{name:/^Más acciones para Venta unidad/}).click();
  await page.getByRole('button',{name:'Eliminar producto',exact:true}).click();assert.equal((await res).status(),200);
  await expect(page.locator('.ps-tabla tbody').getByText('Venta unidad',{exact:true})).toHaveCount(0);
  assert.equal((await M.Producto.findByPk(unidad.id)).activo,false);assert.ok(await M.DetalleVenta.count({where:{productoId:unidad.id}})>0);
  assert.equal((await request(`/productos/${unidad.id}`)).status,404);assert.deepEqual(errors,[]);
  console.log('OK eliminación lógica desde interfaz: producto oculto, ventas e importes históricos conservados; sin errores JavaScript.');
 } finally {
  db.options.logging=logging;await browser?.close();if(server)await new Promise(r=>server.close(r));
  if(tenants.length)await db.transaction(async transaction=>{
   const where={forrajeriaId:{[Op.in]:tenants.map(t=>t.id)}};
   for(const model of [M.DetalleVenta,M.StockMovimiento,M.HistorialPrecio,M.Promocion,M.CodigoProducto,M.EnvaseInventario,M.PresentacionProducto,M.Venta,M.Producto,M.Proveedor,M.Usuario])await model.destroy({where,transaction});
   for(const t of tenants)await t.destroy({transaction});
  });await db.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
