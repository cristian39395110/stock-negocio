// Rubro del negocio, productos de ejemplo, venta por metro, códigos de proveedor y búsqueda por palabras.
// Uso: DB_NAME=forrajeria_test_<n> node tests/testRubrosMetroCodigos.js
// (la base de pruebas necesita la tabla asociaciones_producto_proveedor, ver LO_QUE_FALTA_MULTINEGOCIO.md).
require('dotenv').config();require('./soloBasePruebas');
const assert=require('assert/strict'),crypto=require('crypto'),jwt=require('jsonwebtoken');
const db=require('../src/config/database'),M=require('../src/models');
const sales=require('../src/services/ventaComercialService');
const {palabrasBusqueda}=require('../src/services/consultaProductosService');
const app=require('../src/app');

async function main(){
  const tag=crypto.randomUUID().slice(0,8);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
  const token=user=>jwt.sign({id:user.id},process.env.JWT_SECRET||'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  async function request(path,body,user,method=body?'POST':'GET'){const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,...await r.json()};}
  let count=0;const check=async(name,fn)=>{await fn();console.log(`OK ${name}`);count++;};
  const admin=await M.Usuario.create({nombre:'Admin',usuario:`admin-${tag}`,rol:'superadmin',activo:true,passwordHash:'not-for-login'});
  const alta=(extra)=>request('/api/superadmin/forrajerias',{nombre:`Ferretería ${tag}`,duenoUsuario:`ferre-${tag}`,duenoPassword:'clave-segura-123',precioMensual:15000,diasPrueba:7,...extra},admin);
  let negocio,owner,cable,tornillo;
  try{
    await check('rubro inválido rechazado sin crear nada',async()=>{
      const r=await alta({rubro:'panaderia-espacial',duenoUsuario:`x-${tag}`});
      assert.equal(r.status,400);assert.match(r.mensaje,/Rubro inválido/);
      assert.equal(await M.Usuario.count({where:{usuario:`x-${tag}`}}),0);
    });

    await check('alta de ferretería con productos de ejemplo del rubro',async()=>{
      const r=await alta({rubro:'ferreteria',cargarEjemplos:'on'});
      assert.equal(r.status,201,JSON.stringify(r));
      negocio=await M.Forrajeria.findByPk(r.forrajeria.id);
      assert.equal(negocio.rubro,'ferreteria');
      owner=await M.Usuario.findByPk(r.dueno.id);
      const productos=await M.Producto.findAll({where:{forrajeriaId:negocio.id}});
      assert.equal(productos.length,9);
      assert.ok(productos.every(p=>['Tornillería','Electricidad','Plomería','Herramientas','Pinturería','Jardín','Fijaciones'].includes(p.categoria)));
      cable=productos.find(p=>p.nombre==='Cable unipolar 2,5 mm');
      tornillo=productos.find(p=>p.nombre==='Tornillo autoperforante 8 x 1');
      assert.equal(cable.tipoComercial,'metro');assert.equal(cable.unidadBase,'metro');assert.equal(cable.stock,'200.000');
      assert.equal(cable.controlEnvases,true);assert.equal(cable.permiteDecimal,true);assert.equal(cable.costo,'450.0000');
      const envases=await M.EnvaseInventario.findAll({where:{productoId:cable.id}});
      assert.deepEqual(envases.map(e=>`${e.estado}:${e.restante}`).sort(),['cerrado:100.000','cerrado:100.000']);
      const auditoria=await M.Auditoria.findOne({where:{forrajeriaId:negocio.id,accion:'CREAR_FORRAJERIA'}});
      assert.match(auditoria.detalles,/Rubro: ferreteria.*Productos de ejemplo: 9/);
    });

    await check('cada rubro crea sus productos de ejemplo sin errores',async()=>{
      const {RUBROS}=require('../src/config/rubros');
      for(const [id,rubro] of Object.entries(RUBROS)){
        const r=await alta({rubro:id,cargarEjemplos:true,nombre:`${rubro.nombre} ${tag}`,duenoUsuario:`${id}-${tag}`});
        assert.equal(r.status,201,`${id}: ${JSON.stringify(r)}`);
        assert.equal(await M.Producto.count({where:{forrajeriaId:r.forrajeria.id}}),rubro.ejemplos.length,id);
      }
    });

    await check('alta sin rubro ni ejemplos: forrajería vacía (como antes)',async()=>{
      const r=await alta({nombre:`Forrajería ${tag}`,duenoUsuario:`forra-${tag}`});
      assert.equal(r.status,201);
      const f=await M.Forrajeria.findByPk(r.forrajeria.id);
      assert.equal(f.rubro,'forrajeria');
      assert.equal(await M.Producto.count({where:{forrajeriaId:f.id}}),0);
    });

    await check('el login y /auth/me informan el rubro',async()=>{
      const r=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usuario:`ferre-${tag}`,password:'clave-segura-123'})}).then(x=>x.json());
      assert.equal(r.usuario.forrajeria.rubro,'ferreteria');
      const me=await request('/api/auth/me',null,owner);
      assert.equal(me.usuario.forrajeria.rubro,'ferreteria');
    });

    await check('venta por metro: 1,5 m abre un rollo y 100 m cerrado se vende entero',async()=>{
      const abrir=await request('/api/cajas/abrir',{saldoInicial:0},owner);assert.equal(abrir.status,201,JSON.stringify(abrir));
      const prs=await M.PresentacionProducto.findAll({where:{productoId:cable.id},order:[['factor','ASC']]});
      const [metro,rollo]=prs;
      assert.equal(metro.nombre,'1 metro');assert.equal(rollo.nombre,'Rollo 100 m');assert.equal(rollo.requiereCerrado,true);
      await sales.crear(negocio.id,owner,{detalles:[{productoId:cable.id,presentacionId:metro.id,cantidad:'1.5'}],medioPago:'efectivo'});
      await sales.crear(negocio.id,owner,{detalles:[{productoId:cable.id,presentacionId:rollo.id,cantidad:'1'}],medioPago:'efectivo'});
      const p=await M.Producto.findByPk(cable.id);
      assert.equal(p.stock,'98.500');
      const envases=await M.EnvaseInventario.findAll({where:{productoId:cable.id}});
      assert.deepEqual(envases.filter(e=>Number(e.restante)>0).map(e=>`${e.estado}:${e.restante}`),['abierto:98.500']);
      // Ya no queda un rollo cerrado: no se puede vender otro entero.
      await assert.rejects(sales.crear(negocio.id,owner,{detalles:[{productoId:cable.id,presentacionId:rollo.id,cantidad:'1'}],medioPago:'efectivo'}));
    });

    let provA,provB,codigoB;
    await check('varios códigos de proveedor para el mismo producto',async()=>{
      provA=(await request('/api/proveedores',{nombre:'Distribuidora Norte'},owner)).proveedor;
      provB=(await request('/api/proveedores',{nombre:'Mayorista Sur'},owner)).proveedor;
      let r=await request('/api/proveedores/codigos',{productoId:tornillo.id,proveedorId:provA.id,codigo:'N-8X1-100'},owner);
      assert.equal(r.status,201,JSON.stringify(r));
      r=await request('/api/proveedores/codigos',{productoId:tornillo.id,proveedorId:provB.id,codigo:'TAP0801'},owner);
      assert.equal(r.status,201);
      assert.deepEqual(r.codigos.map(c=>`${c.proveedor}:${c.codigo}:${c.origen}`),['Distribuidora Norte:N-8X1-100:manual','Mayorista Sur:TAP0801:manual']);
      codigoB=r.codigos[1];
    });

    await check('códigos de proveedor: duplicados, validaciones, permisos y aislamiento',async()=>{
      let r=await request('/api/proveedores/codigos',{productoId:tornillo.id,proveedorId:provB.id,codigo:'tap0801'},owner);
      assert.equal(r.status,400);assert.match(r.mensaje,/ya está cargado/);
      r=await request('/api/proveedores/codigos',{productoId:cable.id,proveedorId:provB.id,codigo:'TAP0801'},owner);
      assert.equal(r.status,400);assert.match(r.mensaje,/otro producto/);
      // El mismo código en OTRO proveedor sí puede ser otro producto.
      r=await request('/api/proveedores/codigos',{productoId:cable.id,proveedorId:provA.id,codigo:'TAP0801'},owner);
      assert.equal(r.status,201);
      r=await request('/api/proveedores/codigos',{productoId:tornillo.id,proveedorId:provA.id,codigo:'  '},owner);
      assert.equal(r.status,400);
      r=await request('/api/proveedores/codigos',{productoId:'abc',proveedorId:provA.id,codigo:'X'},owner);
      assert.equal(r.status,400);
      const vendedor=await M.Usuario.create({forrajeriaId:negocio.id,nombre:'Vendedor',usuario:`vend-${tag}`,rol:'vendedor',passwordHash:'x',activo:true});
      r=await request(`/api/proveedores/codigos?productoId=${tornillo.id}`,null,vendedor);
      assert.equal(r.status,403);
      const otro=await M.Usuario.findOne({where:{usuario:`forra-${tag}`}});
      r=await request(`/api/proveedores/codigos?productoId=${tornillo.id}`,null,otro);
      assert.equal(r.status,400);assert.match(r.mensaje,/no disponible/);
      r=await request(`/api/proveedores/codigos/${codigoB.id}`,null,otro,'DELETE');
      assert.equal(r.status,400);
      r=await request('/api/proveedores/codigos',{productoId:tornillo.id,proveedorId:provA.id,codigo:'Y'},otro);
      assert.equal(r.status,400);
    });

    const buscar=async texto=>(await request(`/api/productos?pagina=1&busqueda=${encodeURIComponent(texto)}`,null,owner)).productos.map(p=>p.nombre);
    await check('búsqueda por palabras, medidas y códigos de proveedor',async()=>{
      assert.deepEqual(palabrasBusqueda('Tornillo 8 x 1'),['tornillo','8x1']);
      assert.deepEqual(await buscar('tornillo 8x1'),['Tornillo autoperforante 8 x 1']);
      assert.deepEqual(await buscar('8x1 autoperforante'),['Tornillo autoperforante 8 x 1']);
      assert.deepEqual(await buscar('cable 2.5'),['Cable unipolar 2,5 mm']);
      assert.deepEqual(await buscar('TAP0801'),['Cable unipolar 2,5 mm','Tornillo autoperforante 8 x 1']);
      assert.deepEqual(await buscar('n-8x1'),['Tornillo autoperforante 8 x 1']);
      assert.deepEqual(await buscar('electricidad led'),['Lámpara LED 9 W']);
      assert.deepEqual(await buscar('tornillo cable'),[]);
      assert.deepEqual(await buscar('100%_'),[]);
    });

    await check('remito: reconoce el producto por el código de proveedor cargado a mano',async()=>{
      const {candidatos}=require('../src/services/coincidenciasRemitoService');
      const {Asociacion}=require('../src/models/remitosIA')();
      const catalogo=(await M.Producto.findAll({where:{forrajeriaId:negocio.id},include:[{model:M.PresentacionProducto,as:'presentaciones',include:[{model:M.CodigoProducto,as:'codigos'}]}]})).map(p=>p.toJSON());
      const asociaciones=(await Asociacion.findAll({where:{forrajeriaId:negocio.id,proveedorId:provB.id}})).map(a=>a.toJSON());
      // Descripción abreviada que por nombre no coincide con nada del catálogo.
      const renglon={descripcion:'TAP 0801 CJ',codigoProveedor:'TAP0801',cantidad:2};
      const lista=candidatos(renglon,catalogo,asociaciones);
      assert.ok(lista.length>0,'debe proponer candidatos');
      assert.equal(lista[0].productoId,tornillo.id);
      assert.ok(lista[0].razones.includes('Código del proveedor coincidente'));
      // Sin el código (o con el de otro proveedor) no lo propone por código.
      assert.ok(!candidatos({...renglon,codigoProveedor:''},catalogo,asociaciones).some(c=>c.razones.includes('Código del proveedor coincidente')));
      const deOtro=(await Asociacion.findAll({where:{forrajeriaId:negocio.id,proveedorId:provA.id}})).map(a=>a.toJSON());
      assert.ok(!candidatos(renglon,catalogo,deOtro).some(c=>c.productoId===tornillo.id&&c.razones.includes('Código del proveedor coincidente')));
    });

    await check('cambiar el rubro de un negocio ya creado (solo superadmin)',async()=>{
      let r=await request(`/api/superadmin/forrajerias/${negocio.id}/rubro`,{rubro:'nada'},admin,'PUT');
      assert.equal(r.status,400);
      r=await request(`/api/superadmin/forrajerias/${negocio.id}/rubro`,{rubro:'almacen'},owner,'PUT');
      assert.equal(r.status,403);
      r=await request('/api/superadmin/forrajerias/99999999/rubro',{rubro:'almacen'},admin,'PUT');
      assert.equal(r.status,404);
      const productosAntes=await M.Producto.count({where:{forrajeriaId:negocio.id}});
      r=await request(`/api/superadmin/forrajerias/${negocio.id}/rubro`,{rubro:'almacen'},admin,'PUT');
      assert.equal(r.status,200,JSON.stringify(r));
      assert.equal((await M.Forrajeria.findByPk(negocio.id)).rubro,'almacen');
      assert.equal(await M.Producto.count({where:{forrajeriaId:negocio.id}}),productosAntes,'no toca productos');
      const auditoria=await M.Auditoria.findOne({where:{forrajeriaId:negocio.id,accion:'CAMBIAR_RUBRO'}});
      assert.match(auditoria.detalles,/ferreteria a almacen/);
      assert.equal((await request('/api/auth/me',null,owner)).usuario.forrajeria.rubro,'almacen');
      r=await request(`/api/superadmin/forrajerias/${negocio.id}/rubro`,{rubro:'ferreteria'},admin,'PUT');
      assert.equal(r.status,200);
    });

    await check('quitar un código de proveedor',async()=>{
      const r=await request(`/api/proveedores/codigos/${codigoB.id}`,null,owner,'DELETE');
      assert.equal(r.status,200);
      assert.deepEqual(await buscar('TAP0801'),['Cable unipolar 2,5 mm']);
    });
    console.log(`${count} grupos de pruebas completados.`);
  } finally { server.close(); await db.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
