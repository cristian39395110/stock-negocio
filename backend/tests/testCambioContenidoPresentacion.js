// Cambiar cuánto trae una presentación desde "Editar producto" (SQLite en memoria; no conecta a MySQL).
// Caso real: el remito dice "Bolsa 20 kg" pero la bolsa trae 22 kg. El nombre no se toca.
const assert=require('node:assert/strict');
const memoria=require('./helpers/cajaMemoria')();
const {models:M}=memoria;
const controlador=require('../src/controllers/productoComercialController');
const ventas=require('../src/services/ventaComercialService');
const caja=require('../src/services/cajaService');
let grupos=0;
const test=async(nombre,fn)=>{await fn();grupos++;console.log('OK',nombre);};

// El adaptador de pruebas no trae findOrCreate (lo usa asegurarBase al editar).
M.EnvaseInventario.bulkCreate=async rows=>{for(const r of rows)await M.EnvaseInventario.create(r);};
M.PresentacionProducto.findOrCreate=async({where,defaults})=>{const r=await M.PresentacionProducto.findOne({where});return r?[r,false]:[await M.PresentacionProducto.create({...where,...defaults}),true];};

async function editar(tenant,usuario,id,body){
  let estado=200,respuesta;
  const res={status(c){estado=c;return res;},json(j){respuesta=j;}};
  await controlador.actualizar({forrajeriaId:tenant,usuario,params:{id},body},res);
  return {estado,...respuesta};
}

async function preparar(){
  const vigencia={activa:true,fechaVencimiento:new Date(Date.now()+86400000),fechaLimiteTolerancia:new Date(Date.now()+86400000*3)};
  const t=await M.Forrajeria.create({nombre:'Forrajería',estadoSuscripcion:'ACTIVA',...vigencia});
  const owner=await M.Usuario.create({forrajeriaId:t.id,nombre:'Dueño',usuario:'dueno',rol:'dueño',activo:true,passwordHash:'x'});
  const alimento=async(nombre,{bolsas=10,kg=20,abierta=5}={})=>{
    // Por defecto: 10 bolsas cerradas de 20 kg + una abierta con 5 kg = 205 kg. Costo $700/kg (bolsa a $14.000).
    const p=await M.Producto.create({forrajeriaId:t.id,nombre,stock:(bolsas*kg+abierta).toFixed(3),costo:'700.0000',precioVenta:'1000.00',activo:true,permiteDecimal:true,controlEnvases:true,unidadBase:'kg',unidadVenta:'kg'});
    const kilo=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:p.id,nombre:'1 kilo',factor:'1.000',precioVenta:'1000.00',esBase:true,activo:true,permiteDecimal:true});
    const bolsa=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:p.id,nombre:`Bolsa ${kg} kg`,factor:kg.toFixed(3),precioVenta:'18000.00',activo:true,permiteDecimal:false,requiereCerrado:true});
    for(let i=0;i<bolsas;i++)await M.EnvaseInventario.create({forrajeriaId:t.id,productoId:p.id,capacidad:kg.toFixed(3),restante:kg.toFixed(3),estado:'cerrado'});
    if(abierta)await M.EnvaseInventario.create({forrajeriaId:t.id,productoId:p.id,capacidad:kg.toFixed(3),restante:abierta.toFixed(3),estado:'abierto'});
    return {p,kilo,bolsa};
  };
  const a=await alimento('Agro Can Perro Adulto 20 KG');
  const b=await alimento('Otro Alimento 20 KG');
  // 1.500 kg en 75 bolsas "de 20" (en realidad de 22) + una abierta real de 7 kg.
  const c=await alimento('Kilos Bien 20 KG',{bolsas:75,abierta:7});
  const d=await alimento('Contadas 20 KG',{bolsas:75,abierta:0});
  // Bolsa más chica: 10 de 22 kg (220 kg) que en realidad son de 20.
  const e=await alimento('Achica 22 KG',{bolsas:10,kg:22,abierta:0});
  const gaseosa=await M.Producto.create({forrajeriaId:t.id,nombre:'Gaseosa 500 ml',stock:'60.000',costo:'500.0000',precioVenta:'900.00',activo:true,permiteDecimal:false,controlEnvases:false,unidadBase:'unidad',unidadVenta:'unidad'});
  const unidad=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:gaseosa.id,nombre:'Unidad',factor:'1.000',precioVenta:'900.00',esBase:true,activo:true,permiteDecimal:false});
  const pack=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:gaseosa.id,nombre:'Pack x6',factor:'6.000',precioVenta:'5000.00',activo:true,permiteDecimal:false});
  await caja.abrir(t.id,owner,{saldoInicial:0});
  return {t,owner,a,b,c,d,e,gaseosa,unidad,pack};
}

const recargar=(modelo,id)=>modelo.findByPk(id);
const envases=async id=>(await M.EnvaseInventario.findAll({where:{productoId:id},order:[['id','ASC']]})).map(e=>`${e.estado}:${e.capacidad}:${e.restante}`);

async function main(){
  const {t,owner,a,b,c,d,e,gaseosa,unidad,pack}=await preparar();
  const usuario={id:owner.id,rol:'dueño'};

  await test('sin decir qué pasa con las 10 bolsas cerradas, no guarda nada',async()=>{
    const r=await editar(t.id,usuario,a.p.id,{presentaciones:[{id:a.bolsa.id,factor:'22'}]});
    assert.equal(r.estado,400);assert.match(r.mensaje,/Tenés 10 cerrados de 20 en stock/);
    assert.equal((await recargar(M.PresentacionProducto,a.bolsa.id)).factor,'20.000');
    assert.equal((await recargar(M.Producto,a.p.id)).stock,'205.000');
  });

  await test('"Sí, también traen 22": corrige las 10 cerradas, stock 205 → 225, mismo valor repartido, nombre intacto',async()=>{
    const r=await editar(t.id,usuario,a.p.id,{presentaciones:[{id:a.bolsa.id,factor:'22',corregirEnvases:true}]});
    assert.equal(r.estado,200,r.mensaje);
    const bolsa=await recargar(M.PresentacionProducto,a.bolsa.id),p=await recargar(M.Producto,a.p.id);
    assert.equal(bolsa.factor,'22.000');assert.equal(bolsa.nombre,'Bolsa 20 kg');assert.equal(p.nombre,'Agro Can Perro Adulto 20 KG');
    assert.equal(p.stock,'225.000');
    // Valor de la mercadería: 205 kg × $700 = $143.500, ahora repartido en 225 kg = $637,7778/kg.
    assert.equal(p.costo,'637.7778');
    const lista=await envases(a.p.id);
    assert.equal(lista.filter(e=>e==='cerrado:22.000:22.000').length,10);
    assert.ok(lista.includes('abierto:20.000:5.000'),'la abierta no se toca');
    const [mov]=await M.StockMovimiento.findAll({where:{productoId:a.p.id}});
    assert.equal(mov.tipo,'ajuste');assert.equal(mov.cantidad,'20.000');assert.equal(mov.stockAnterior,'205.000');assert.equal(mov.stockNuevo,'225.000');
    assert.match(mov.motivo,/"Bolsa 20 kg" trae 22 kg \(antes 20\)\. 10 cerrados corregidos/);
    // Vender una bolsa descuenta 22 kg.
    const v=await ventas.crear(t.id,owner,{detalles:[{productoId:a.p.id,presentacionId:a.bolsa.id,cantidad:'1'}],medioPago:'efectivo'});
    assert.equal(v.total,'18000.00');assert.equal((await recargar(M.Producto,a.p.id)).stock,'203.000');
  });

  await test('si viene el costo desde la pantalla, se respeta ese costo',async()=>{
    const r=await editar(t.id,usuario,b.p.id,{costo:'650',presentaciones:[{id:b.bolsa.id,factor:'22',corregirEnvases:true}]});
    assert.equal(r.estado,200,r.mensaje);
    const p=await recargar(M.Producto,b.p.id);assert.equal(p.stock,'225.000');assert.equal(p.costo,'650.0000');
  });

  await test('"No, solo las próximas": las cerradas quedan de 20, el stock no cambia, la presentación pasa a 25',async()=>{
    const r=await editar(t.id,usuario,b.p.id,{presentaciones:[{id:b.bolsa.id,factor:'25',corregirEnvases:false}]});
    assert.equal(r.estado,200,r.mensaje);
    assert.equal((await recargar(M.PresentacionProducto,b.bolsa.id)).factor,'25.000');
    const p=await recargar(M.Producto,b.p.id);assert.equal(p.stock,'225.000');assert.equal(p.costo,'650.0000');
    assert.equal((await envases(b.p.id)).filter(e=>e==='cerrado:22.000:22.000').length,10);
    assert.equal((await M.StockMovimiento.findAll({where:{productoId:b.p.id}})).length,1,'solo el ajuste del caso anterior');
  });

  await test('"Los kilos están bien": 1.500 kg en 75 bolsas de 20 → 68 cerradas de 22, la abierta real intacta, sin abierta inventada',async()=>{
    let r=await editar(t.id,usuario,c.p.id,{presentaciones:[{id:c.bolsa.id,factor:'22',corregirEnvases:'kilos'}]});
    assert.equal(r.estado,400);assert.match(r.mensaje,/cuántos cerrados/);
    r=await editar(t.id,usuario,c.p.id,{presentaciones:[{id:c.bolsa.id,factor:'22',corregirEnvases:'kilos',cerradosReales:68}]});
    assert.equal(r.estado,200,r.mensaje);
    const p=await recargar(M.Producto,c.p.id),lista=await envases(c.p.id);
    // 68 × 22 = 1.496 + 7 de la abierta real = 1.503 (antes 1.507): −4 kg de ajuste.
    assert.equal(p.stock,'1503.000');assert.equal(p.costo,'700.0000','el costo por kilo no cambia');
    assert.equal(lista.filter(x=>x==='cerrado:22.000:22.000').length,68);
    assert.equal(lista.filter(x=>x.startsWith('cerrado:20')).length,0);
    assert.deepEqual(lista.filter(x=>x.startsWith('abierto')),['abierto:20.000:7.000'],'solo la abierta real');
    assert.equal(lista.filter(x=>x.startsWith('vacio')).length,7);
    const [mov]=await M.StockMovimiento.findAll({where:{productoId:c.p.id}});
    assert.equal(mov.tipo,'ajuste');assert.equal(mov.cantidad,'4.000');assert.equal(mov.stockNuevo,'1503.000');
    assert.match(mov.motivo,/Reagrupado: 75 cerrados de 20 kg → 68 de 22 kg \(−4 kg\)/);
    assert.equal((await recargar(M.PresentacionProducto,c.bolsa.id)).nombre,'Bolsa 20 kg');
    // Vender por kilo descuenta primero de la abierta real (7 kg), no abre una cerrada.
    await ventas.crear(t.id,owner,{detalles:[{productoId:c.p.id,presentacionId:c.kilo.id,cantidad:'2'}],medioPago:'efectivo'});
    const despues=await envases(c.p.id);
    assert.deepEqual(despues.filter(x=>x.startsWith('abierto')),['abierto:20.000:5.000']);
    assert.equal(despues.filter(x=>x==='cerrado:22.000:22.000').length,68);
  });

  await test('"Los kilos están bien" con el número cambiado a mano (70 contadas en el local)',async()=>{
    const r=await editar(t.id,usuario,d.p.id,{presentaciones:[{id:d.bolsa.id,factor:'22',corregirEnvases:'kilos',cerradosReales:70}]});
    assert.equal(r.estado,200,r.mensaje);
    const p=await recargar(M.Producto,d.p.id);assert.equal(p.stock,'1540.000');
    assert.equal((await envases(d.p.id)).filter(x=>x==='cerrado:22.000:22.000').length,70);
    const [mov]=await M.StockMovimiento.findAll({where:{productoId:d.p.id}});assert.match(mov.motivo,/\(\+40 kg\)/);
  });

  await test('bolsa más chica (22 → 20) con los kilos bien: 220 kg son 11 bolsas, se crea la que falta',async()=>{
    const r=await editar(t.id,usuario,e.p.id,{presentaciones:[{id:e.bolsa.id,factor:'20',corregirEnvases:'kilos',cerradosReales:11}]});
    assert.equal(r.estado,200,r.mensaje);
    assert.equal((await recargar(M.Producto,e.p.id)).stock,'220.000');
    const lista=await envases(e.p.id);
    assert.equal(lista.filter(x=>x==='cerrado:20.000:20.000').length,11);assert.equal(lista.length,11);
  });

  await test('pack x6 → x12 sin preguntas; la base no se puede cambiar; cantidades inválidas se rechazan',async()=>{
    let r=await editar(t.id,usuario,gaseosa.id,{presentaciones:[{id:pack.id,factor:'12'}]});
    assert.equal(r.estado,200,r.mensaje);assert.equal((await recargar(M.PresentacionProducto,pack.id)).factor,'12.000');
    assert.equal((await recargar(M.PresentacionProducto,pack.id)).nombre,'Pack x6');
    assert.equal((await recargar(M.Producto,gaseosa.id)).stock,'60.000');
    r=await editar(t.id,usuario,gaseosa.id,{presentaciones:[{id:unidad.id,factor:'2'}]});
    assert.equal(r.estado,400);assert.match(r.mensaje,/base/);
    r=await editar(t.id,usuario,gaseosa.id,{presentaciones:[{id:pack.id,factor:'1.5'}]});
    assert.equal(r.estado,400);
    r=await editar(t.id,usuario,gaseosa.id,{presentaciones:[{id:pack.id,factor:'0'}]});
    assert.equal(r.estado,400);
    assert.equal((await recargar(M.PresentacionProducto,pack.id)).factor,'12.000');
  });

  await test('editar sin cambiar la cantidad sigue igual que antes',async()=>{
    const r=await editar(t.id,usuario,gaseosa.id,{presentaciones:[{id:pack.id,factor:'12',precioVenta:'9500'}]});
    assert.equal(r.estado,200,r.mensaje);assert.equal((await recargar(M.PresentacionProducto,pack.id)).precioVenta,'9500.00');
  });

  console.log(`\n${grupos} grupos OK: cambiar el contenido de bolsas y packs desde Editar producto.`);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
