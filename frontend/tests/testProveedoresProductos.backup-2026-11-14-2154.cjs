const path = require('node:path');
require('../../backend/node_modules/dotenv').config({path:path.resolve(__dirname,'../../backend/.env')});
require('../../backend/tests/soloBasePruebas');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('../../backend/node_modules/jsonwebtoken');
const {Op} = require('../../backend/node_modules/sequelize');
const {chromium, expect} = require('@playwright/test');
const M = require('../../backend/src/models');
const db = require('../../backend/src/config/database');
const app = require('../../backend/src/app');

(async () => {
  // Base existente de pruebas. No crea tablas, ejecuta migraciones ni usa sync.
  await db.authenticate();
  const tag = crypto.randomUUID(), fecha = new Date(Date.now()+10*86400000);
  const tenants = [];
  let server, browser;
  try {
    for (const nombre of ['Proveedor A','Proveedor B']) tenants.push(await M.Forrajeria.create({nombre:`${nombre} ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:fecha,fechaLimiteTolerancia:fecha}));
    const [a,b] = tenants;
    const usuario = async (tenant,rol) => M.Usuario.create({forrajeriaId:tenant?.id || null, nombre:rol,usuario:crypto.randomUUID(),rol,passwordHash:'sin-login'});
    const owner = await usuario(a,'dueño'), otro = await usuario(b,'dueño'), seller = await usuario(a,'vendedor');
    server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
    const base=`http://127.0.0.1:${server.address().port}`;
    const token = user => jwt.sign({id:user.id},process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
    const request = async (url,body,user=owner,method=body?'POST':'GET',headers={}) => {
      const res=await fetch(base+'/api'+url,{method,headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});
      return {status:res.status,...await res.json()};
    };
    const crearProveedor = async (nombre,user=owner) => {
      const r=await request('/proveedores',{nombre},user); assert.equal(r.status,201); return r.proveedor;
    };
    const proveedorA=await crearProveedor('Distribuidora Central'), ajeno=await crearProveedor('Proveedor privado ajeno',otro);
    for (const datos of [{nombre:'   '},{nombre:'a'.repeat(151)},{nombre:'Prueba',email:'incorrecto'},{nombre:{id:1}}]) assert.equal((await request('/proveedores',datos)).status,400);
    assert.equal((await request('/proveedores',{nombre:'Sin permiso'},seller)).status,403);
    assert.equal((await request('/proveedores',{nombre:'Suplantación',forrajeriaId:b.id})).status,403);
    const listado=await request(`/proveedores?forrajeriaId=${b.id}`,null,owner,'GET',{'x-forrajeria-id':String(b.id)});
    assert.ok(listado.proveedores.some(p=>p.id===proveedorA.id)); assert.ok(!listado.proveedores.some(p=>p.id===ajeno.id));
    assert.ok((await request('/proveedores',null,seller)).proveedores.every(p=>p.forrajeriaId===a.id));
    console.log('OK API: creación y validación de proveedores; listado aislado; vendedor sin permiso de creación; suplantación de comercio rechazada.');

    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(({token,id,forrajeriaId})=>{
      localStorage.setItem('saas_token',token);
      localStorage.setItem('saas_usuario',JSON.stringify({id,forrajeriaId,nombre:'Prueba',rol:'dueño'}));
    },{token:token(owner),id:owner.id,forrajeriaId:a.id});
    await page.goto(base+'/productos');
    await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click();
    await page.getByLabel('Nombre del producto',{exact:true}).fill('Detergente A');
    await page.getByLabel('Código de barras (opcional)',{exact:true}).fill(`codigo-${tag}`);
    await page.getByLabel('Costo por unidad',{exact:true}).fill('55');
    await page.getByLabel('¿A cuánto vendés cada unidad?',{exact:true}).fill('120');
    await page.getByLabel('¿Cuántas unidades tenés?',{exact:true}).fill('5');
    await page.getByLabel('Avisar cuando quede menos de',{exact:true}).fill('10');
    await page.getByText('Marca y categoría (opcionales)',{exact:true}).click();
    await page.getByLabel('Marca',{exact:true}).fill('Marca A');
    await page.getByLabel('Categoría',{exact:true}).fill('Limpieza');
    await page.getByLabel('Buscar proveedor por nombre',{exact:true}).fill('CENTRAL');
    await expect(page.getByLabel('Proveedor del producto',{exact:true}).locator('option')).toHaveCount(2);
    await page.getByLabel('Proveedor del producto',{exact:true}).selectOption(String(proveedorA.id));
    await page.getByRole('button',{name:'+ Crear proveedor',exact:true}).click();
    await page.getByRole('button',{name:'Guardar proveedor',exact:true}).click();
    await expect(page.getByText('Ingresá el nombre del proveedor.',{exact:true})).toBeVisible();
    await page.getByLabel('Nombre comercial del proveedor',{exact:true}).fill('Distribuidora Nueva');
    await page.getByLabel('Correo del proveedor (opcional)',{exact:true}).fill('incorrecto');
    const fallo=page.waitForResponse(r=>r.url().endsWith('/api/proveedores')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Guardar proveedor',exact:true}).click();
    assert.equal((await fallo).status(),400);
    await expect(page.getByLabel('Nombre del producto',{exact:true})).toHaveValue('Detergente A');
    await page.getByLabel('Correo del proveedor (opcional)',{exact:true}).fill('contacto@example.com');
    const creado=page.waitForResponse(r=>r.url().endsWith('/api/proveedores')&&r.request().method()==='POST');
    // Enter crea el proveedor y no envía el formulario de producto.
    await page.getByLabel('Nombre comercial del proveedor',{exact:true}).press('Enter');
    const respuestaCreado=await creado; assert.equal(respuestaCreado.status(),201);
    const proveedorNuevo=(await respuestaCreado.json()).proveedor;
    await expect(page.getByLabel('Proveedor del producto',{exact:true})).toHaveValue(String(proveedorNuevo.id));
    await expect(page.getByLabel('Costo por unidad',{exact:true})).toHaveValue('55');
    await expect(page.getByLabel('¿A cuánto vendés cada unidad?',{exact:true})).toHaveValue('120');
    await expect(page.getByLabel('Código de barras (opcional)',{exact:true})).toHaveValue(`codigo-${tag}`);
    assert.equal(await M.Producto.count({where:{forrajeriaId:a.id}}),0);
    await expect(page.getByLabel('Filtrar por proveedor').locator(`option[value="${proveedorNuevo.id}"]`)).toHaveCount(1);
    const productoResponse=page.waitForResponse(r=>r.url().endsWith('/api/productos')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Guardar producto',exact:true}).click();
    const creadoProducto=await productoResponse; assert.equal(creadoProducto.status(),201);
    const producto=await M.Producto.findByPk((await creadoProducto.json()).producto.id);
    assert.equal(producto.proveedorId,proveedorNuevo.id); assert.equal(producto.stock,'5.000');
    console.log('OK navegador: búsqueda por nombre, alta desde el producto, errores recuperables, Enter sin envío accidental, borrador conservado y asociación guardada.');

    await page.getByRole('row').filter({hasText:'Detergente A'}).getByRole('button',{name:'Editar',exact:true}).click();
    await expect(page.getByLabel('Proveedor del producto',{exact:true})).toHaveValue(String(proveedorNuevo.id));
    await page.getByLabel('Buscar proveedor por nombre',{exact:true}).fill('central');
    await page.getByLabel('Proveedor del producto',{exact:true}).selectOption(String(proveedorA.id));
    const guardarEdicion = async () => {
      const res=page.waitForResponse(r=>r.url().endsWith(`/api/productos/${producto.id}`)&&r.request().method()==='PUT');
      await page.getByRole('button',{name:'Guardar producto',exact:true}).click(); assert.equal((await res).status(),200);
    };
    await guardarEdicion(); await producto.reload(); assert.equal(producto.proveedorId,proveedorA.id);
    assert.equal((await request(`/productos/${producto.id}`)).producto.proveedorId,proveedorA.id);
    await page.getByRole('row').filter({hasText:'Detergente A'}).getByRole('button',{name:'Editar',exact:true}).click();
    await page.getByLabel('Proveedor del producto',{exact:true}).selectOption('');
    await guardarEdicion(); await producto.reload(); assert.equal(producto.proveedorId,null);
    assert.equal((await request(`/productos/${producto.id}`,{proveedorId:proveedorA.id},owner,'PUT')).status,200);
    assert.equal((await request(`/productos/${producto.id}`,{nombre:'Detergente A editado'},owner,'PUT')).status,200);
    await producto.reload(); assert.equal(producto.proveedorId,proveedorA.id);
    console.log('OK edición: recupera proveedor, permite cambiarlo o quitarlo y conserva la asociación en ediciones parciales.');

    const crearProducto = async (nombre,proveedorId,extra={}) => {
      const r=await request('/productos',{nombre,proveedorId,costo:55,precioVenta:120,stock:1,stockMinimo:10,marca:'Marca A',categoria:'Limpieza',...extra});
      assert.equal(r.status,201,JSON.stringify(r)); return r.producto;
    };
    await crearProducto('Detergente B',proveedorNuevo.id);
    await crearProducto('Arena',proveedorA.id,{marca:'Marca B',categoria:'Mascotas',stock:30});
    const sinProveedor=await crearProducto('Sin proveedor',null); assert.equal(sinProveedor.proveedorId,null);
    const filtrado=await request(`/productos?proveedorId=${proveedorA.id}&categoria=Limpieza&marca=Marca%20A&busqueda=Detergente&bajoStock=true`);
    assert.equal(filtrado.status,200); assert.deepEqual(filtrado.productos.map(p=>p.id),[producto.id]);
    await page.reload();
    await page.getByLabel('Filtrar por proveedor').selectOption(String(proveedorA.id));
    await page.getByLabel('Filtrar por categoría').selectOption('Limpieza');
    await page.getByLabel('Filtrar por marca').selectOption('Marca A');
    await page.getByLabel('Solo stock bajo',{exact:true}).check();
    await page.getByLabel('Buscar producto',{exact:true}).fill('Detergente');
    const tabla=page.locator('.productos-tabla tbody');
    await expect(tabla.getByText('Detergente A editado',{exact:true})).toBeVisible();
    await expect(tabla.getByText('Detergente B',{exact:true})).toHaveCount(0);
    await page.getByLabel('Filtrar por proveedor').selectOption(String(proveedorNuevo.id));
    await expect(tabla.getByText('Detergente B',{exact:true})).toBeVisible();
    await expect(tabla.getByText('Detergente A editado',{exact:true})).toHaveCount(0);
    console.log('OK filtros: proveedor combinado con nombre, categoría, marca y stock bajo, tanto en inventario como por API.');

    const anterior=await M.Producto.count({where:{forrajeriaId:a.id}});
    assert.equal((await request('/productos',{nombre:'Asociación ajena',proveedorId:ajeno.id})).status,400);
    for (const proveedorId of [ajeno.id, '1 OR 1=1', {}, -1, 0, '1.5']) {
      assert.equal((await request(`/productos/${producto.id}`,{proveedorId},owner,'PUT')).status,400);
    }
    await producto.reload(); assert.equal(producto.proveedorId,proveedorA.id);
    assert.equal(await M.Producto.count({where:{forrajeriaId:a.id}}),anterior);
    assert.equal((await request(`/productos?proveedorId=${ajeno.id}`)).status,400);
    assert.equal((await request(`/productos?proveedorId[]=1`)).status,400);
    assert.equal((await request(`/productos/${producto.id}`,null,otro)).status,404);
    assert.equal((await request(`/productos/${producto.id}`,{proveedorId:ajeno.id},otro,'PUT')).status,400);
    assert.equal((await request('/productos',{nombre:'Vendedor',proveedorId:proveedorA.id},seller)).status,403);
    assert.equal((await request(`/productos/${producto.id}`,{proveedorId:null},seller,'PUT')).status,403);
    assert.equal((await request(`/proveedores/${ajeno.id}`,{nombre:'Intrusión'},owner,'PUT')).status,404);
    assert.equal((await M.Proveedor.findByPk(ajeno.id)).nombre,'Proveedor privado ajeno');
    await page.setViewportSize({width:390,height:844});
    await page.getByLabel('Filtrar por proveedor').selectOption('');
    await page.getByRole('row').filter({hasText:'Detergente A editado'}).getByRole('button',{name:'Editar',exact:true}).click();
    assert.ok(await page.locator('.producto-form-nuevo').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.deepEqual(errors,[]);
    console.log('OK aislamiento: no consulta/asocia/modifica datos ajenos; IDs inválidos rechazados; permisos de vendedor conservados; formulario móvil sin desborde.');
  } finally {
    await browser?.close();
    if(server) await new Promise(r=>server.close(r));
    if(tenants.length) await db.transaction(async transaction=>{
      const where={forrajeriaId:{[Op.in]:tenants.map(t=>t.id)}};
      for(const model of [M.DetalleVenta,M.StockMovimiento,M.HistorialPrecio,M.CodigoProducto,M.EnvaseInventario,M.PresentacionProducto,M.Producto,M.Proveedor,M.Usuario]) await model.destroy({where,transaction});
      for(const tenant of tenants) await tenant.destroy({transaction});
    });
    await db.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
