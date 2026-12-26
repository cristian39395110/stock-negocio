// Promociones por cantidad y combos de varios productos (SQLite en memoria; no conecta a MySQL).
const assert=require('node:assert/strict');
const memoria=require('./helpers/cajaMemoria')();
const {models:M}=memoria;
const caja=require('../src/services/cajaService'),ventas=require('../src/services/ventaComercialService');
const {crearCombo,adjuntarItems}=require('../src/services/promocionComboService');
let grupos=0;
const test=async(nombre,fn)=>{await fn();grupos++;console.log('OK',nombre);};

async function main(){
  const vigencia={activa:true,fechaVencimiento:new Date(Date.now()+86400000),fechaLimiteTolerancia:new Date(Date.now()+86400000*3)};
  const t=await M.Forrajeria.create({nombre:'Combos',estadoSuscripcion:'ACTIVA',...vigencia});
  const otro=await M.Forrajeria.create({nombre:'Otro negocio',estadoSuscripcion:'ACTIVA',...vigencia});
  const owner=await M.Usuario.create({forrajeriaId:t.id,nombre:'Dueño',usuario:'d',rol:'dueño',activo:true,passwordHash:'x'});
  const seller=await M.Usuario.create({forrajeriaId:t.id,nombre:'Vendedora',usuario:'v',rol:'vendedor',activo:true,passwordHash:'x'});
  await caja.abrir(t.id,owner,{saldoInicial:0});
  const crearProducto=async(nombre,unidad,precio,decimal,stock='100.000')=>{
    const p=await M.Producto.create({forrajeriaId:t.id,nombre,stock,costo:'100.0000',precioVenta:precio,activo:true,permiteDecimal:decimal,controlEnvases:false,unidadBase:unidad,unidadVenta:unidad});
    const pr=await M.PresentacionProducto.create({forrajeriaId:t.id,productoId:p.id,nombre:decimal?'1 kilo':'unidad',factor:'1.000',precioVenta:precio,esBase:true,activo:true,permiteDecimal:decimal});
    return {p,pr};
  };
  const agrocan=await crearProducto('Agrocan Adulto','kg','1200.00',true);
  const otroAlimento=await crearProducto('Nutricare Adulto','kg','1000.00',true);
  const arroz=await crearProducto('Arroz 1kg','unidad','800.00',false);
  const linea=(x,cantidad,extra={})=>({productoId:x.p.id,presentacionId:x.pr.id,cantidad,...extra});
  const cotizar=(detalles,usuario=seller,medioPago='efectivo')=>ventas.simular(t.id,usuario,{detalles,medioPago});
  const item=(x,cantidad)=>({productoId:x.p.id,presentacionId:x.pr.id,cantidad});

  await test('un solo producto: "5 kilos por $5.000" (ya existente) y fracciones',async()=>{
    const promo=await M.Promocion.create({forrajeriaId:t.id,nombre:'5 kg Agrocan $5.000',tipo:'cantidad_x_precio',productoId:agrocan.p.id,presentacionId:agrocan.pr.id,cantidadMinima:'5.000',precioFijo:'5000.00',porcentajeDescuento:0,activa:true});
    assert.equal((await cotizar([linea(agrocan,'5')])).total,'5000.00');
    assert.equal((await cotizar([linea(agrocan,'5.4')])).total,'5480.00','5 kg promo + 0,4 kg a $1.200');
    assert.equal((await cotizar([linea(agrocan,'4')])).total,'4800.00','sin llegar a 5 kg, precio normal');
    await promo.update({activa:false});
  });

  let combo;
  await test('crear combo: validaciones',async()=>{
    await assert.rejects(crearCombo(t.id,{nombre:'Uno solo',precioFijo:'100',items:[item(agrocan,5)]}),/entre 2 y 10/);
    await assert.rejects(crearCombo(t.id,{nombre:'Repetido',precioFijo:'100',items:[item(agrocan,5),item(agrocan,1)]}),/repetido/);
    await assert.rejects(crearCombo(t.id,{nombre:'Medio arroz',precioFijo:'100',items:[item(agrocan,5),item(arroz,'0.5')]}),/enteras/);
    await assert.rejects(crearCombo(t.id,{nombre:'Gratis',precioFijo:'0',items:[item(agrocan,5),item(arroz,1)]}),/mayor que cero/);
    await assert.rejects(crearCombo(otro.id,{nombre:'Ajeno',precioFijo:'100',items:[item(agrocan,5),item(arroz,1)]}),/no pertenece/);
    combo=await crearCombo(t.id,{nombre:'Combo perro',precioFijo:'11000',items:[item(agrocan,5),item(otroAlimento,5),item(arroz,1)]});
    const listado=await adjuntarItems(t.id,await M.Promocion.findAll({where:{forrajeriaId:t.id}}));
    const c=listado.find(p=>p.id===combo.id);
    assert.equal(c.items.length,3);assert.deepEqual(c.items.map(i=>i.producto).sort(),['Agrocan Adulto','Arroz 1kg','Nutricare Adulto']);
  });

  await test('combo exacto, doble, incompleto y con sobrante; se aplica solo al cotizar',async()=>{
    let r=await cotizar([linea(agrocan,'5'),linea(otroAlimento,'5'),linea(arroz,'1')]);
    assert.equal(r.subtotal,'11800.00');assert.equal(r.total,'11000.00');
    assert.deepEqual(r.combos,[{id:combo.id,nombre:'Combo perro',veces:1,ahorro:'800.00'}]);
    assert.ok(r.detalles.every(d=>d.promocion==='Combo perro'));
    r=await cotizar([linea(agrocan,'10'),linea(otroAlimento,'10'),linea(arroz,'2')]);
    assert.equal(r.total,'22000.00');assert.equal(r.combos[0].veces,2);
    r=await cotizar([linea(agrocan,'5'),linea(otroAlimento,'5')]);
    assert.equal(r.total,'11000.00','sin arroz no hay combo: 6000 + 5000');assert.deepEqual(r.combos,[]);
    r=await cotizar([linea(agrocan,'6.5'),linea(otroAlimento,'5'),linea(arroz,'3')]);
    assert.equal(r.total,(11000+1.5*1200+2*800).toFixed(2),'sobrante a precio normal');
    r=await cotizar([linea(agrocan,'4.999'),linea(otroAlimento,'5'),linea(arroz,'1')]);
    assert.deepEqual(r.combos,[],'4,999 kg no completa el combo');
  });

  await test('no se acumula con la promo por línea: gana la que más ahorra',async()=>{
    const promo=await M.Promocion.create({forrajeriaId:t.id,nombre:'5 kg Agrocan $5.000',tipo:'cantidad_x_precio',productoId:agrocan.p.id,presentacionId:agrocan.pr.id,cantidadMinima:'5.000',precioFijo:'5000.00',porcentajeDescuento:0,activa:true});
    let r=await cotizar([linea(agrocan,'5'),linea(otroAlimento,'5'),linea(arroz,'1')]);
    assert.equal(r.total,'10800.00','la promo de Agrocan ahorra $1.000 > combo $800');assert.deepEqual(r.combos,[]);
    await combo.update({precioFijo:'10000.00'});
    r=await cotizar([linea(agrocan,'5'),linea(otroAlimento,'5'),linea(arroz,'1')]);
    assert.equal(r.total,'10000.00','el combo ahorra $1.800 > $1.000');assert.equal(r.combos.length,1);
    await combo.update({precioFijo:'11000.00'});await promo.update({activa:false});
  });

  await test('medio de pago del combo y precio manual del dueño',async()=>{
    const soloEfectivo=await crearCombo(t.id,{nombre:'Combo efectivo',precioFijo:'5000',medioPago:'efectivo',items:[item(otroAlimento,4),item(arroz,2)]});
    assert.equal((await cotizar([linea(otroAlimento,'4'),linea(arroz,'2')],seller,'efectivo')).total,'5000.00');
    assert.equal((await cotizar([linea(otroAlimento,'4'),linea(arroz,'2')],seller,'transferencia')).total,'5600.00');
    await soloEfectivo.update({activa:false});
    const r=await cotizar([linea(agrocan,'5',{precioManual:'5500'}),linea(otroAlimento,'5'),linea(arroz,'1')],owner);
    assert.equal(r.total,(5500+5000+800).toFixed(2),'la línea con precio manual no entra en combos');
  });

  await test('venta real: guarda el combo en el detalle, descuenta stock exacto y la caja suma lo cobrado',async()=>{
    const antes=(await caja.actual(t.id,owner)).caja.saldoFinalEsperado;
    const v=await ventas.crear(t.id,seller,{detalles:[linea(agrocan,'5'),linea(otroAlimento,'5'),linea(arroz,'1')],medioPago:'efectivo',totalEsperado:'11000'});
    assert.equal(v.total,'11000.00');assert.equal(v.descuento,'800.00');
    const detalles=await M.DetalleVenta.findAll({where:{ventaId:v.id}});
    assert.ok(detalles.every(d=>d.descripcionPromocion==='Combo perro'&&d.promocionId===combo.id));
    assert.equal(detalles.reduce((s,d)=>s+Math.round(Number(d.totalVenta)*100),0),1100000,'las líneas suman lo cobrado');
    assert.equal((await M.Producto.findByPk(agrocan.p.id)).stock,'95.000');
    assert.equal((await caja.actual(t.id,owner)).caja.saldoFinalEsperado,(Number(antes)+11000).toFixed(2));
  });

  await test('sin combos activos no se consulta la tabla de ítems (compatibilidad antes de migrar)',async()=>{
    await combo.update({activa:false});
    const original=M.PromocionItem.findAll;let consultas=0;M.PromocionItem.findAll=async(...a)=>{consultas++;return original.apply(M.PromocionItem,a);};
    try{assert.equal((await cotizar([linea(arroz,'2')])).total,'1600.00');assert.equal(consultas,0);}
    finally{M.PromocionItem.findAll=original;await combo.update({activa:true});}
  });

  console.log(`${grupos} grupos de pruebas completados. MySQL no se modificó.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>memoria.sqlite?.close?.());
