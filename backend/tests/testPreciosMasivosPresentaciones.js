// Actualización masiva de precios por proveedor, por presentación. Solo en base de pruebas aislada.
require('dotenv').config();require('./soloBasePruebas');
const assert=require('assert/strict'),crypto=require('crypto'),jwt=require('jsonwebtoken');
const db=require('../src/config/database'),M=require('../src/models');
const app=require('../src/app');
async function main(){
  const tag=crypto.randomUUID().slice(0,8),date=new Date(Date.now()+30*86400000);
  const tenant=await M.Forrajeria.create({nombre:`Precios ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  const other=await M.Forrajeria.create({nombre:`Otro ${tag}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:date});
  const owner=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:`precios-${tag}`,rol:'dueño',passwordHash:'not-for-login'});
  const seller=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Vendedor',usuario:`precios-v-${tag}`,rol:'vendedor',passwordHash:'not-for-login'});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}`;
  const token=user=>jwt.sign({id:user.id},process.env.JWT_SECRET||'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  const request=async(path,body,user=owner)=>{const r=await fetch(base+path,{method:'POST',headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
  const simular=b=>request('/api/precios/actualizacion-masiva/simular',b);
  const aplicar=async b=>{const s=await simular(b);assert.equal(s.status,200);return request('/api/precios/actualizacion-masiva/aplicar',{...b,tokenVistaPrevia:s.tokenVistaPrevia});};
  let count=0;const check=async(name,fn)=>{await fn();console.log(`OK ${name}`);count++;};

  const provA=await M.Proveedor.create({forrajeriaId:tenant.id,nombre:`Proveedor A ${tag}`});
  const provB=await M.Proveedor.create({forrajeriaId:tenant.id,nombre:`Proveedor B ${tag}`});
  const producto=async(datos,presentaciones)=>{
    const p=await M.Producto.create({forrajeriaId:tenant.id,categoria:'General',modoCalculoPrecio:'manual',unidadVenta:datos.unidadBase,...datos});
    for(const pr of presentaciones)await M.PresentacionProducto.create({forrajeriaId:tenant.id,productoId:p.id,activo:true,...pr});
    return p;
  };
  // Bolsa de 15 kg: costo $10.000 la bolsa → $666,6667 el kilo.
  const alimento=await producto({nombre:`Alimento ${tag}`,unidadBase:'kg',costo:'666.6667',precioVenta:'1000.00',proveedorId:provA.id},[
    {nombre:'1 kilo',factor:'1.000',precioVenta:'1000.00',esBase:true},{nombre:'Bolsa 15 kg',factor:'15.000',precioVenta:'13000.00',modoPrecio:'porcentaje',porcentajeRecargo:'30.00'}]);
  // Pack de 12 de arroz a $11.000 → $916,6667 la unidad.
  const arroz=await producto({nombre:`Arroz ${tag}`,unidadBase:'unidad',costo:'916.6667',precioVenta:'1200.00',proveedorId:provA.id},[
    {nombre:'Unidad',factor:'1.000',precioVenta:'1200.00',esBase:true},{nombre:'Pack x12',factor:'12.000',precioVenta:'13000.00'}]);
  const sinCosto=await producto({nombre:`Sin costo ${tag}`,unidadBase:'unidad',costo:'0',precioVenta:'500.00',proveedorId:provA.id},[{nombre:'Unidad',factor:'1.000',precioVenta:'500.00',esBase:true}]);
  const deOtroProveedor=await producto({nombre:`Lavandina ${tag}`,unidadBase:'litro',costo:'500.0000',precioVenta:'900.00',proveedorId:provB.id},[{nombre:'1 litro',factor:'1.000',precioVenta:'900.00',esBase:true}]);
  const ajeno=await M.Producto.create({forrajeriaId:other.id,nombre:`Ajeno ${tag}`,categoria:'General',modoCalculoPrecio:'manual',unidadVenta:'unidad',costo:'100',precioVenta:'200.00',proveedorId:provA.id});
  const pres=async p=>Object.fromEntries((await M.PresentacionProducto.findAll({where:{productoId:p.id}})).map(x=>[x.nombre,x]));

  try{
    await check('simular por proveedor lista solo sus productos con cada presentación',async()=>{
      const s=await simular({alcance:'proveedor',proveedorId:provA.id,operacion:'aumentar_porcentaje',valor:0});
      assert.equal(s.status,200);
      assert.deepEqual(s.vistaPrevia.map(p=>p.id).sort(),[alimento.id,arroz.id,sinCosto.id].sort());
      const a=s.vistaPrevia.find(p=>p.id===alimento.id);
      assert.deepEqual(a.presentaciones.map(x=>[x.nombre,x.costo,x.precioActual]),[['1 kilo',666.67,1000],['Bolsa 15 kg',10000,13000]]);
    });

    await check('% sobre el costo del proveedor: bolsa sobre su costo, kilo = costo de la bolsa ÷ kilos',async()=>{
      const s=await simular({alcance:'seleccion',productoIds:[alimento.id,arroz.id],proveedorId:provA.id,operacion:'recargo_costo',valor:40,redondeoTipo:'10',redondeoDireccion:'arriba'});
      const a=s.vistaPrevia.find(p=>p.id===alimento.id),r=s.vistaPrevia.find(p=>p.id===arroz.id);
      assert.deepEqual(a.presentaciones.map(x=>x.nuevoPrecio),[940,14000]);
      assert.deepEqual(r.presentaciones.map(x=>x.nuevoPrecio),[1290,15400]);
      assert.equal(s.vistaPrevia.length,2);
    });

    await check('aplicar actualiza producto, presentaciones e historial; no toca lo no seleccionado',async()=>{
      const r=await aplicar({alcance:'seleccion',productoIds:[alimento.id,arroz.id],proveedorId:provA.id,operacion:'recargo_costo',valor:40,redondeoTipo:'10',redondeoDireccion:'arriba',motivo:'Lista proveedor A'});
      assert.equal(r.status,200);assert.equal(r.resultado.modificados,2);assert.equal(r.resultado.presentacionesModificadas,4);
      const pa=await pres(alimento),pr=await pres(arroz);
      assert.equal(String((await M.Producto.findByPk(alimento.id)).precioVenta),'940.00');
      assert.equal(String(pa['1 kilo'].precioVenta),'940.00');assert.equal(String(pa['Bolsa 15 kg'].precioVenta),'14000.00');
      assert.equal(pa['Bolsa 15 kg'].modoPrecio,'manual');
      assert.equal(String(pr['Pack x12'].precioVenta),'15400.00');
      assert.equal(String((await M.Producto.findByPk(sinCosto.id)).precioVenta),'500.00');
      assert.equal(String((await M.Producto.findByPk(deOtroProveedor.id)).precioVenta),'900.00');
      const h=await M.HistorialPrecio.findAll({where:{forrajeriaId:tenant.id,productoId:alimento.id}});
      assert.equal(h.length,2);
      const bolsa=h.find(x=>x.presentacionId===pa['Bolsa 15 kg'].id);
      assert.equal(String(bolsa.precioPresentacionAnterior),'13000.00');assert.equal(String(bolsa.precioPresentacionNuevo),'14000.00');assert.equal(bolsa.motivo,'Lista proveedor A');
    });

    await check('% sobre el precio actual sube cada presentación sobre su propio precio',async()=>{
      const r=await aplicar({alcance:'seleccion',productoIds:[arroz.id],operacion:'aumentar_porcentaje',valor:10,redondeoTipo:'sin_redondeo'});
      assert.equal(r.status,200);
      const pr=await pres(arroz);
      assert.equal(String(pr['Unidad'].precioVenta),'1419.00');assert.equal(String(pr['Pack x12'].precioVenta),'16940.00');
      assert.equal(String((await M.Producto.findByPk(arroz.id)).precioVenta),'1419.00');
    });

    await check('sin costo cargado no se pone en $0 y se avisa',async()=>{
      const s=await simular({alcance:'proveedor',proveedorId:provA.id,operacion:'recargo_costo',valor:50});
      const x=s.vistaPrevia.find(p=>p.id===sinCosto.id);
      assert.equal(x.sinCosto,true);assert.equal(x.nuevoPrecio,500);
      const r=await aplicar({alcance:'seleccion',productoIds:[sinCosto.id],operacion:'recargo_costo',valor:50});
      assert.equal(r.status,200);assert.equal(r.resultado.modificados,0);
      assert.equal(String((await M.Producto.findByPk(sinCosto.id)).precioVenta),'500.00');
    });

    await check('vista previa vence si cambia el precio de una presentación',async()=>{
      const b={alcance:'seleccion',productoIds:[arroz.id],operacion:'aumentar_porcentaje',valor:5};
      const s=await simular(b);
      await M.PresentacionProducto.update({precioVenta:'17000.00'},{where:{productoId:arroz.id,nombre:'Pack x12'}});
      const r=await request('/api/precios/actualizacion-masiva/aplicar',{...b,tokenVistaPrevia:s.tokenVistaPrevia});
      assert.equal(r.status,409);
      assert.equal(String((await pres(arroz))['Pack x12'].precioVenta),'17000.00');
    });

    await check('% distinto por tipo: bolsa cerrada 30 %, suelto 50 %, unidad vacía = sin cambios',async()=>{
      const b={alcance:'seleccion',productoIds:[alimento.id,arroz.id],operacion:'aumentar_porcentaje',valor:0,redondeoTipo:'sin_redondeo',porcentajes:{cerrado:30,suelto:50,unidad:''}};
      const s=await simular(b);
      const a=s.vistaPrevia.find(p=>p.id===alimento.id),z=s.vistaPrevia.find(p=>p.id===arroz.id);
      assert.deepEqual(a.presentaciones.map(x=>[x.grupo,x.nuevoPrecio]),[['suelto',1410],['cerrado',18200]]);
      assert.deepEqual(z.presentaciones.map(x=>[x.grupo,x.nuevoPrecio]),[['unidad',1419],['cerrado',22100]]);
      const r=await aplicar(b);
      assert.equal(r.status,200);assert.equal(r.resultado.presentacionesModificadas,3);
      const pa=await pres(alimento),pr=await pres(arroz);
      assert.equal(String(pa['1 kilo'].precioVenta),'1410.00');assert.equal(String(pa['Bolsa 15 kg'].precioVenta),'18200.00');
      assert.equal(String(pr['Unidad'].precioVenta),'1419.00');assert.equal(String(pr['Pack x12'].precioVenta),'22100.00');
      assert.equal(String((await M.Producto.findByPk(alimento.id)).precioVenta),'1410.00');
      // Líquido: 2 y 5 litros son "suelto" (no cerrados) salvo que se vendan cerrados.
      const liquido=await producto({nombre:`Cloro ${tag}`,unidadBase:'litro',tipoComercial:'liquido',costo:'500',precioVenta:'900.00',proveedorId:provB.id},[
        {nombre:'1 litro',factor:'1.000',precioVenta:'900.00',esBase:true},{nombre:'5 litros',factor:'5.000',precioVenta:'4000.00'},{nombre:'Bidón 20 L',factor:'20.000',precioVenta:'14000.00',requiereCerrado:true}]);
      const l=(await simular({alcance:'seleccion',productoIds:[liquido.id],operacion:'aumentar_porcentaje',valor:0,porcentajes:{cerrado:10,suelto:20}})).vistaPrevia[0];
      assert.deepEqual(l.presentaciones.map(x=>[x.nombre,x.grupo,x.nuevoPrecio]),[['1 litro','suelto',1080],['5 litros','suelto',4800],['Bidón 20 L','cerrado',15400]]);
      for(const malo of [{cerrado:''},{otro:5},{cerrado:-1}]){
        const x=await simular({alcance:'seleccion',productoIds:[liquido.id],operacion:'aumentar_porcentaje',valor:0,porcentajes:malo});
        assert.notEqual(x.status,200);
      }
    });

    await check('aislamiento: no ve ni toca productos de otro comercio; el vendedor no puede',async()=>{
      const r=await aplicar({alcance:'seleccion',productoIds:[ajeno.id],operacion:'aumentar_porcentaje',valor:50});
      assert.equal(r.resultado.totalAfectados,0);
      assert.equal(String((await M.Producto.findByPk(ajeno.id)).precioVenta),'200.00');
      const v=await request('/api/precios/actualizacion-masiva/simular',{alcance:'proveedor',proveedorId:provA.id,operacion:'aumentar_porcentaje',valor:5},seller);
      assert.equal(v.status,403);
    });

    console.log(`${count} grupos de pruebas completados.`);
  }finally{server.close();await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
