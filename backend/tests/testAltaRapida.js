// Contrato real entre el alta rápida del frontend y el servidor (SQLite en memoria; no conecta a MySQL).
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const memoria=require('./helpers/cajaMemoria')();
const {models:M}=memoria;
const productos=require('../src/services/productoComercialService');
const ventas=require('../src/services/ventaComercialService');
const caja=require('../src/services/cajaService');
const {nuevoValidado}=require('../src/services/remitoIAService');
// Mismas operaciones auxiliares que usa testRemitosIA con el adaptador en memoria.
M.EnvaseInventario.bulkCreate=async(rows,opts)=>{for(const row of rows)await M.EnvaseInventario.create(row,opts);};
M.PresentacionProducto.findOrCreate=async({where,defaults,transaction})=>{const found=await M.PresentacionProducto.findOne({where,transaction});return found?[found,false]:[await M.PresentacionProducto.create({...defaults,...where},{transaction}),true];};
let grupos=0;
const test=async(nombre,fn)=>{await fn();grupos++;console.log('OK',nombre);};

async function main(){
  const P=await import(pathToFileURL(path.resolve(__dirname,'../../frontend/src/services/plantillasProducto.js')).href);
  const vigencia={activa:true,fechaVencimiento:new Date(Date.now()+86400000),fechaLimiteTolerancia:new Date(Date.now()+86400000*3)};
  const t=await M.Forrajeria.create({nombre:'Alta rápida',estadoSuscripcion:'ACTIVA',...vigencia});
  const owner=await M.Usuario.create({forrajeriaId:t.id,nombre:'Dueño',usuario:'d',rol:'dueño',activo:true,passwordHash:'x'});
  await caja.abrir(t.id,owner,{saldoInicial:0});
  const redondeos={envase:100,suelto:10};
  const armar=form=>{
    const presentaciones=form.presentaciones||P.presentacionesBase(form.tipo,form.contenido,form.envase);
    const calc=P.calcularPresentaciones({presentaciones,costoEnvase:form.costoEnvase,contenido:form.tipo==='unidad'?1:form.contenido,margenes:P.MARGENES_POR_DEFECTO[form.tipo],redondeos});
    assert.deepEqual(P.validarAlta(form,calc),[]);
    return {calc,cuerpo:P.cuerpoProducto(form,calc)};
  };
  const presentaciones=async id=>(await M.PresentacionProducto.findAll({where:{productoId:id},order:[['id','ASC']]})).map(p=>p.toJSON());
  const envases=async id=>(await M.EnvaseInventario.findAll({where:{productoId:id}})).map(e=>`${e.estado}:${Number(e.restante).toFixed(3)}`).sort();

  await test('líquido: 3 tambores de 200 L + 35 L abiertos = 635 L; venta de 5 L y de 0,5 L',async()=>{
    const form={tipo:'liquido',nombre:'Detergente concentrado',contenido:200,envase:'tambor',costoEnvase:100000,envases:3,abierto:35};
    const {cuerpo}=armar(form);
    const p=await productos.crear(t.id,owner.id,cuerpo);
    assert.equal(p.stock,'635.000');assert.equal(p.costo,'500.0000');assert.equal(p.unidadBase,'litro');assert.equal(p.controlEnvases,true);
    assert.deepEqual(await envases(p.id),['abierto:35.000','cerrado:200.000','cerrado:200.000','cerrado:200.000']);
    const prs=await presentaciones(p.id);
    assert.equal(prs.length,9);assert.equal(prs.filter(x=>x.esBase).length,1);
    assert.equal(prs.find(x=>Number(x.factor)===0.5).activo,true); // 1/2 litro marcado de entrada
    assert.equal(prs.find(x=>x.esBase).precioVenta,'800.00');
    const tambor=prs.find(x=>Number(x.factor)===200);assert.equal(tambor.requiereCerrado,true);assert.equal(tambor.precioVenta,'140000.00');
    assert.equal(prs.find(x=>Number(x.factor)===10).activo,false);
    const cinco=prs.find(x=>Number(x.factor)===5),litro=prs.find(x=>x.esBase);
    const v=await ventas.crear(t.id,owner,{detalles:[{productoId:p.id,presentacionId:cinco.id,cantidad:'1'},{productoId:p.id,presentacionId:litro.id,cantidad:'0.5'}],medioPago:'efectivo'});
    assert.equal(v.total,'4400.00');
    assert.equal((await M.Producto.findByPk(p.id)).stock,'629.500','5 L + 0,5 L del mismo stock');
    assert.deepEqual(await envases(p.id),['abierto:29.500','cerrado:200.000','cerrado:200.000','cerrado:200.000'],'se usa primero el abierto');
  });

  await test('pack de azúcar x12: 4 packs + 5 sueltas = 53 unidades; venta por unidad y por pack',async()=>{
    const form={tipo:'pack',nombre:'Azúcar 1kg',contenido:12,envase:'pack',costoEnvase:12000,envases:4,abierto:5};
    const {cuerpo}=armar(form);
    const p=await productos.crear(t.id,owner.id,cuerpo);
    assert.equal(p.stock,'53.000');assert.equal(p.controlEnvases,false);assert.equal(p.costo,'1000.0000');
    const prs=await presentaciones(p.id),unidad=prs.find(x=>x.esBase),packPr=prs.find(x=>Number(x.factor)===12);
    assert.equal(unidad.precioVenta,'1400.00');assert.equal(packPr.precioVenta,'15000.00');
    await ventas.crear(t.id,owner,{detalles:[{productoId:p.id,presentacionId:unidad.id,cantidad:'2'},{productoId:p.id,presentacionId:packPr.id,cantidad:'1'}],medioPago:'efectivo'});
    assert.equal((await M.Producto.findByPk(p.id)).stock,'39.000');
    await assert.rejects(ventas.crear(t.id,owner,{detalles:[{productoId:p.id,presentacionId:unidad.id,cantidad:'0.5'}],medioPago:'efectivo'}),/indivisible/);
  });

  await test('bolsa de alimento: 2 bolsas cerradas de 15 kg; venta de bolsa completa y de 400 g',async()=>{
    const form={tipo:'bolsa',nombre:'Agro Can Adulto',contenido:15,envase:'bolsa',costoEnvase:24000,envases:2};
    const {cuerpo}=armar(form);
    const p=await productos.crear(t.id,owner.id,cuerpo);
    assert.equal(p.stock,'30.000');assert.equal(p.unidadBase,'kg');
    const prs=await presentaciones(p.id),kilo=prs.find(x=>x.esBase),bolsa=prs.find(x=>Number(x.factor)===15);
    assert.equal(bolsa.requiereCerrado,true);
    await ventas.crear(t.id,owner,{detalles:[{productoId:p.id,presentacionId:bolsa.id,cantidad:'1'},{productoId:p.id,presentacionId:kilo.id,cantidad:'0.4'}],medioPago:'efectivo'});
    assert.equal((await M.Producto.findByPk(p.id)).stock,'14.600');
    assert.deepEqual(await envases(p.id),['abierto:14.600','vacio:0.000']);
  });

  await test('unidad: 10 escobas; sin envases',async()=>{
    const form={tipo:'unidad',nombre:'Escoba',costoEnvase:2000,envases:10};
    const {cuerpo}=armar(form);
    const p=await productos.crear(t.id,owner.id,cuerpo);
    assert.equal(p.stock,'10.000');assert.equal(p.costo,'2000.0000');
    assert.equal((await presentaciones(p.id)).length,1);
  });

  await test('alta sin stock inicial y código de barras en la presentación base',async()=>{
    const form={tipo:'bolsa',nombre:'Gatitos',contenido:10,envase:'bolsa',costoEnvase:20000,envases:0,codigo:'7790001000099'};
    const {cuerpo}=armar(form);
    const p=await productos.crear(t.id,owner.id,cuerpo);
    assert.equal(p.stock,'0.000');
    const base=(await presentaciones(p.id)).find(x=>x.esBase);
    assert.equal((await M.CodigoProducto.findOne({where:{codigo:'7790001000099'}})).presentacionId,base.id);
  });

  await test('formato del remito aceptado por la validación del producto nuevo',async()=>{
    for(const form of [
      {tipo:'liquido',nombre:'Lavandina',contenido:5,envase:'bidon',costoEnvase:5000},
      {tipo:'pack',nombre:'Fideos',contenido:20,envase:'caja',costoEnvase:16000},
      {tipo:'bolsa',nombre:'Maíz',contenido:25,envase:'bolsa',costoEnvase:15000},
      {tipo:'unidad',nombre:'Balde',costoEnvase:3000}
    ]){
      const presentacionesForm=P.presentacionesBase(form.tipo,form.contenido,form.envase);
      const calc=P.calcularPresentaciones({presentaciones:presentacionesForm,costoEnvase:form.costoEnvase,contenido:form.tipo==='unidad'?1:form.contenido,margenes:P.MARGENES_POR_DEFECTO[form.tipo],redondeos});
      assert.deepEqual(P.validarAlta(form,calc,{modo:'remito'}),[]);
      const datos=P.datosRemito(form,calc);
      const validado=nuevoValidado(datos,null);
      assert.equal(validado.presentaciones.length,calc.length);
      const compra=calc[datos.presentacionCompraIndex];
      if(form.tipo==='liquido'||form.tipo==='bolsa')assert.equal(compra.requiereCerrado,true,'la compra entra por el envase cerrado');
      if(form.tipo!=='unidad')assert.equal(compra.activa,true);
    }
  });

  await test('"Crear nuevos" del remito: líquidos, packs, bolsas, ferretería por metro y por unidad, sin formulario',async()=>{
    const casos=[
      ['Lavandina bidón 5 L',5000,'liquido'],
      ['Gaseosa cola pack x12',9600,'pack'],
      ['Alimento perro adulto 15 kg',24000,'bolsa'],
      ['Cable unipolar 2,5 mm rollo 100 m',45000,'metro'],
      ['Tornillo autoperforante 8x1',40,'unidad'],
      ['Martillo carpintero',8500,'unidad']
    ];
    for(const [nombre,costo,tipo] of casos){
      const alta=P.altaAutomatica({nombre,costoEnvase:String(costo),productos:[]});
      assert.ok(alta.datos,`${nombre}: ${alta.errores}`);
      assert.equal(alta.tipo,tipo,nombre);
      const validado=nuevoValidado(alta.datos,null); // mismo control que al confirmar el remito
      assert.ok(validado.presentaciones.length>=1);
      const compra=alta.datos.presentaciones[alta.datos.presentacionCompraIndex];
      if(tipo!=='unidad')assert.ok(Number(compra.factor)>1,`${nombre}: compra por el envase completo`);
      for(const pr of alta.datos.presentaciones)assert.ok(Number(pr.precioVenta)>Number(costo)/Number(compra.factor)*Number(pr.factor),`${nombre}: precio sobre el costo en ${pr.nombre}`);
    }
    // Sin costo no se inventa: queda para el formulario.
    assert.ok(P.altaAutomatica({nombre:'Pala ancha',costoEnvase:'',productos:[]}).errores.length);
    // Si ya existe un producto con ese nombre, no se duplica.
    assert.ok(P.altaAutomatica({nombre:'Martillo carpintero',costoEnvase:'8500',productos:[{nombre:'Martillo carpintero',presentaciones:[]}]}).errores.some(e=>/Ya existe/.test(e)));
    // La IA dudó si el precio es por litro ("por mayor" suelto): se crea, pero se marca para mirar.
    assert.ok(P.altaAutomatica({nombre:'Skip ultra por mayor',costoEnvase:'550',datosExtraidos:{precioPor:'litro',advertencias:'Se interpretó por litro.'},productos:[]}).dudas.length);
    // Usa el margen habitual del negocio para ese tipo.
    const vendidos=[{tipoComercial:'unidad',costo:'100',presentaciones:[{factor:'1',precioVenta:'200'}]},{tipoComercial:'unidad',costo:'50',presentaciones:[{factor:'1',precioVenta:'100'}]}];
    assert.equal(Number(P.altaAutomatica({nombre:'Pinza universal',costoEnvase:'1000',productos:vendidos}).datos.presentaciones[0].precioVenta),2000);
  });

  console.log(`${grupos} grupos de pruebas completados. MySQL no se modificó.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>memoria.sqlite?.close?.());
