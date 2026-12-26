// Prueba nativa local, sin DDL ni DELETE. Todos los fixtures se revierten por ROLLBACK.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const db=require('../src/config/database');
const M=require('../src/models');
const R=require('../src/models/remitosIA')();
const service=require('../src/services/remitoIAService');
const comercial=require('../src/services/productoComercialService');
async function main(){
  if(process.argv[2]!=='--local-autorizado'||db.config.host!=='127.0.0.1'||Number(db.config.port)!==3306||db.config.database!=='forrajeria_saas'||process.env.DB_SYNC!=='false'||process.env.NODE_ENV==='production')throw new Error('Prueba bloqueada: destino local y DB_SYNC=false requeridos.');
  await service.disponible();
  const original=db.transaction.bind(db),tx=await original();
  const tag=crypto.randomUUID().slice(0,8);
  let auditoriaOriginal=M.Auditoria.create;
  // Las transacciones del servicio son SAVEPOINT sobre una transacción exterior
  // real. Valida persistencia/rollback nativos sin dejar datos de prueba.
  db.transaction=async(options,fn)=>original({transaction:tx},typeof options==='function'?options:fn);
  try{
    const opts={transaction:tx};
    const t=await M.Forrajeria.create({nombre:`Remitos prueba rollback ${tag}`,fechaVencimiento:new Date(Date.now()+86400000),fechaLimiteTolerancia:new Date(Date.now()+172800000)},opts);
    const u=await M.Usuario.create({forrajeriaId:t.id,nombre:'Prueba local',usuario:`remito-${tag}`,rol:'dueño',passwordHash:'solo-fixture-no-login',activo:true},opts);
    const prov=await M.Proveedor.create({forrajeriaId:t.id,nombre:`Proveedor prueba ${tag}`},opts);
    const p=await comercial.crear(t.id,u.id,{nombre:`Bolsa prueba ${tag}`,tipoComercial:'bolsa',unidadBase:'kg',controlEnvases:true,permiteDecimal:true,contenidoEnvase:20,cantidadComprada:1,costoCompra:20000,precioVenta:1400,modoCalculoPrecio:'manual',presentaciones:[{nombre:'Kilo',factor:1,precioVenta:1400,permiteDecimal:true},{nombre:'Bolsa 20 kg',factor:20,precioVenta:28000,requiereCerrado:true,modoPrecio:'porcentaje',porcentajeRecargo:40}]},tx);
    const pr=await M.PresentacionProducto.findOne({where:{productoId:p.id,nombre:'Bolsa 20 kg'},...opts});
    async function borrador(numero,precio={modo:'mantener'}){
      const prod=await M.Producto.findByPk(p.id,opts),pres=await M.PresentacionProducto.findByPk(pr.id,opts);
      const r=await R.Remito.create({forrajeriaId:t.id,usuarioId:u.id,proveedorId:prov.id,estado:'analizado',claveIdempotencia:crypto.randomUUID(),hashImagenes:crypto.createHash('sha256').update(numero).digest('hex'),tipoComprobante:'remito',numeroComprobante:numero,versionRevision:1,datosDocumento:{advertencias:[]}},opts);
      await R.Detalle.create({forrajeriaId:t.id,remitoId:r.id,filaNumero:1,descripcionOriginal:'Bolsa 20 kg',datosExtraidos:{descripcion:'Bolsa 20 kg',contenido:'20 kg',unidad:'bolsa'},revision:{productoId:p.id,presentacionId:pr.id,cantidad:'10',costoCompra:'23000',confirmado:true,costoRevisado:true,snapshot:service.snapshot(prod,pres),precio},estadoRevision:'coincidencia_confirmada',excluido:false},opts);
      return r;
    }
    const r=await borrador('LOCAL-001');
    await service.confirmar(t.id,u.id,r.id,{aprobado:true,versionRevision:1});
    let prod=await M.Producto.findByPk(p.id,opts);
    assert.equal(Number(prod.stock),220);assert.equal(Number(prod.costo),1136.3636);assert.equal(Number(prod.precioVenta),1400);
    assert.equal(Number((await M.PresentacionProducto.findByPk(pr.id,opts)).precioVenta),28000);
    assert.equal(await M.EnvaseInventario.count({where:{productoId:p.id},...opts}),11);
    assert.equal((await R.Detalle.findOne({where:{remitoId:r.id},...opts})).revision.resultado.cantidadBase,'200.000');
    console.log('OK MariaDB: JSON, conversión 10 bolsas/200 kg, envases, promedio ponderado y precios conservados.');
    const movimientos=await M.StockMovimiento.count({where:{productoId:p.id},...opts});
    assert.equal((await service.confirmar(t.id,u.id,r.id,{aprobado:true,versionRevision:1})).repetido,true);
    assert.equal(await M.StockMovimiento.count({where:{productoId:p.id},...opts}),movimientos);
    const duplicado=await borrador('LOCAL-001');
    await assert.rejects(service.confirmar(t.id,u.id,duplicado.id,{aprobado:true,versionRevision:1}),/ya fue ingresado/);
    console.log('OK MariaDB: confirmación repetida y comprobante duplicado sin doble ingreso.');
       // PRUEBA: mismo producto en bolsas y kilos dentro del mismo remito.
    const pk=await M.PresentacionProducto.findOne({
      where:{productoId:p.id,nombre:'Kilo'},...opts
    });
    assert.ok(pk,'No se encontró la presentación Kilo');

    await pk.update({requiereCerrado:true},opts);

    const actual=await M.Producto.findByPk(p.id,opts);
    const presBolsa=await M.PresentacionProducto.findByPk(pr.id,opts);

    const mixto=await R.Remito.create({
      forrajeriaId:t.id,
      usuarioId:u.id,
      proveedorId:prov.id,
      estado:'analizado',
      claveIdempotencia:crypto.randomUUID(),
      hashImagenes:crypto.createHash('sha256').update('LOCAL-MIXTO').digest('hex'),
      tipoComprobante:'remito',
      numeroComprobante:'LOCAL-MIXTO',
      versionRevision:1,
      datosDocumento:{advertencias:[]}
    },opts);

    for(const [fila,presentacion,cantidad,costo,descripcion] of [
      [1,presBolsa,'2','23000','Bolsa 20 kg'],
      [2,pk,'5','1150','Kilo suelto']
    ]){
      await R.Detalle.create({
        forrajeriaId:t.id,
        remitoId:mixto.id,
        filaNumero:fila,
        descripcionOriginal:descripcion,
        datosExtraidos:{descripcion},
        revision:{
          productoId:p.id,
          presentacionId:presentacion.id,
          cantidad,
          costoCompra:costo,
          confirmado:true,
          costoRevisado:true,
          snapshot:service.snapshot(actual,presentacion),
          precio:{modo:'mantener'}
        },
        estadoRevision:'coincidencia_confirmada',
        excluido:false
      },opts);
    }

    const stockAntes=Number((await M.Producto.findByPk(p.id,opts)).stock);
    await service.confirmar(t.id,u.id,mixto.id,{aprobado:true,versionRevision:1});
    const stockDespues=Number((await M.Producto.findByPk(p.id,opts)).stock);

    assert.equal(stockDespues-stockAntes,45);
    console.log('OK MariaDB: remito mixto 2 bolsas + 5 kg = 45 kg, sin duplicación.');
    const fallo=await borrador('LOCAL-002',{modo:'manual',valor:'40000',aprobado:true});
    const antes=JSON.stringify((await M.Producto.findByPk(p.id,opts)).toJSON());
    M.Auditoria.create=async()=>{throw new Error('Fallo controlado de auditoría');};
    await assert.rejects(service.confirmar(t.id,u.id,fallo.id,{aprobado:true,versionRevision:1}),/Fallo controlado/);
    M.Auditoria.create=auditoriaOriginal;
    assert.equal(JSON.stringify((await M.Producto.findByPk(p.id,opts)).toJSON()),antes);
    assert.equal(Number((await M.PresentacionProducto.findByPk(pr.id,opts)).precioVenta),28000);
    assert.equal(await M.StockMovimiento.count({where:{productoId:p.id},...opts}),movimientos+2);
assert.equal(await M.EnvaseInventario.count({where:{productoId:p.id},...opts}),18);
assert.equal((await R.Remito.findByPk(fallo.id,opts)).estado,'analizado');
    console.log('OK MariaDB: error al finalizar revierte stock, costos, envases y precio mediante SAVEPOINT.');
  }finally{
    M.Auditoria.create=auditoriaOriginal;db.transaction=original;
    await tx.rollback();
    const cantidad=await M.Forrajeria.count({where:{nombre:`Remitos prueba rollback ${tag}`}});
    assert.equal(cantidad,0);
    console.log('ROLLBACK exterior completado: sin fixtures persistentes; no se ejecutó DELETE ni DDL.');
  }
}
main().catch(e=>{console.error('Prueba nativa fallida:',e.name,e.message);process.exitCode=1;}).finally(()=>db.close());
