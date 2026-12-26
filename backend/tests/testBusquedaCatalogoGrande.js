// Búsqueda en un catálogo de ferretería con 5.000 artículos (más 5.000 de otro comercio, para el aislamiento).
// Uso: DB_NAME=forrajeria_test_<n> node tests/testBusquedaCatalogoGrande.js
require('dotenv').config();require('./soloBasePruebas');
const assert=require('assert/strict'),crypto=require('crypto'),jwt=require('jsonwebtoken');
const db=require('../src/config/database'),M=require('../src/models');
const app=require('../src/app');

const ARTICULOS=['Tornillo autoperforante','Tornillo fix','Tarugo nylon','Clavo punta París','Arandela plana','Tuerca hexagonal','Bulón cabeza hexagonal','Cable unipolar','Caño PVC','Codo PVC','Llave de paso','Mecha acero rápido','Disco de corte','Manguera cristal','Cinta teflón'];
const MEDIDAS=['6 x 1/2','8 x 1','8 x 1 1/2','10 x 2','12 x 3','1,5 mm','2,5 mm','4 mm','1/2"','3/4"','6 mm','8 mm','10 mm','115 mm','20 m'];
const MARCAS=['Fischer','Tacsa','Ferrum','Bremen','Stanley','Kalop','Tigre','Awaduct'];

async function main(){
  const tag=crypto.randomUUID().slice(0,8),vence=new Date(Date.now()+30*86400000);
  const crearNegocio=nombre=>M.Forrajeria.create({nombre,rubro:'ferreteria',estadoSuscripcion:'ACTIVA',fechaVencimiento:vence,fechaLimiteTolerancia:vence});
  const negocio=await crearNegocio(`Ferretería grande ${tag}`),otro=await crearNegocio(`Otra ferretería ${tag}`);
  const owner=await M.Usuario.create({forrajeriaId:negocio.id,nombre:'Dueño',usuario:`grande-${tag}`,rol:'dueño',passwordHash:'x',activo:true});
  const catalogo=forrajeriaId=>Array.from({length:5000},(_,i)=>({
    forrajeriaId,nombre:`${ARTICULOS[i%ARTICULOS.length]} ${MEDIDAS[Math.floor(i/ARTICULOS.length)%MEDIDAS.length]} art ${i}`,
    marca:MARCAS[i%MARCAS.length],categoria:'Ferretería',codigo:`F${forrajeriaId}-${String(i).padStart(5,'0')}`,
    unidadVenta:'unidad',unidadBase:'unidad',tipoComercial:'unidad',costo:100,precioVenta:150,stock:10
  }));
  console.log('Cargando 10.000 artículos…');
  for(const id of [negocio.id,otro.id]){const filas=catalogo(id);for(let i=0;i<filas.length;i+=1000)await M.Producto.bulkCreate(filas.slice(i,i+1000));}
  // Un código de proveedor para un artículo puntual.
  const [{id:proveedorId}]=[await M.Proveedor.create({forrajeriaId:negocio.id,nombre:'Distribuidora Norte'})];
  const objetivo=await M.Producto.findOne({where:{forrajeriaId:negocio.id,codigo:`F${negocio.id}-04321`}});
  const base=await M.PresentacionProducto.create({forrajeriaId:negocio.id,productoId:objetivo.id,nombre:'unidad',factor:1,precioVenta:150,esBase:true});
  const {Asociacion}=require('../src/models/remitosIA')();
  await Asociacion.create({forrajeriaId:negocio.id,proveedorId,productoId:objetivo.id,presentacionId:base.id,confirmadoPorUsuarioId:owner.id,descripcionOriginal:'manual',codigoProveedor:'DN-777-XL',evidencia:{origen:'manual'},claveAsociacion:crypto.randomUUID().replace(/-/g,'')});

  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const url=`http://127.0.0.1:${server.address().port}/api/productos?pagina=1&busqueda=`;
  const auth={Authorization:`Bearer ${jwt.sign({id:owner.id},process.env.JWT_SECRET||'super_secret_jwt_key_saas_forrajerias_2026_xyz!')}`};
  const tiempos=[];
  const buscar=async texto=>{const t0=performance.now();const r=await fetch(url+encodeURIComponent(texto),{headers:auth}).then(x=>x.json());const ms=performance.now()-t0;tiempos.push([texto,ms]);assert.equal(r.ok,true,JSON.stringify(r));return r;};
  try{
    let r=await buscar('tornillo 8x1');
    // Solo tornillos de medida 8 x 1 (incluye "8 x 1 1/2", que también empieza con 8 x 1); nunca tarugos ni clavos.
    assert.ok(r.total>0);
    const todos=[];for(let p=1;p<=r.paginas;p++)todos.push(...(await fetch(url.replace('pagina=1',`pagina=${p}`)+encodeURIComponent('tornillo 8x1'),{headers:auth}).then(x=>x.json())).productos);
    assert.ok(todos.every(p=>/^Tornillo/.test(p.nombre)&&/8 x 1/.test(p.nombre)),'solo tornillos 8 x 1');
    assert.equal(todos.length,r.total);
    r=await buscar('fischer tarugo 6 mm');assert.ok(r.total>0);
    r=await buscar(`F${negocio.id}-04321`);assert.equal(r.total,1);
    r=await buscar(`F${otro.id}-04321`);assert.equal(r.total,0,'no ve artículos de otro comercio');
    r=await buscar('DN-777');assert.equal(r.total,1);assert.equal(r.productos[0].id,objetivo.id);
    r=await buscar('cable 2.5');assert.ok(r.total>0);assert.ok(r.productos.every(p=>/Cable unipolar 2,5 mm/.test(p.nombre)));
    r=await buscar('xyz inexistente');assert.equal(r.total,0);
    r=await buscar('');assert.equal(r.total,5000);
    for(const [t,ms] of tiempos)console.log(`  "${t}": ${ms.toFixed(0)} ms`);
    const peor=Math.max(...tiempos.map(([,ms])=>ms));
    assert.ok(peor<2000,`La búsqueda más lenta tardó ${peor.toFixed(0)} ms (límite 2000 ms).`);
    console.log(`OK: búsqueda en 5.000 artículos (la más lenta: ${peor.toFixed(0)} ms), aislamiento entre comercios y código de proveedor.`);
  } finally { server.close(); await db.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
