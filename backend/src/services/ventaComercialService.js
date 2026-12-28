const {CATEGORIA_CARNE_JUNTA}=require('../config/rubros');
const db=require('../config/database');
const {Forrajeria,Producto,PresentacionProducto,Venta,DetalleVenta,Caja,Promocion,PromocionItem,Auditoria}=require('../models');
const {aplicarCombos}=require('./combosService');
const tienePrecioManual=row=>row.precioManual!==undefined&&row.precioManual!==null&&row.precioManual!=='';
// Precio de una línea fijado a mano en la venta (no cambia el catálogo).
// Dueño/superadmin, o el vendedor con la clave del dueño (autorizacionService); reemplaza la promoción de esa línea.
function precioManual(row,usuario,price,autorizado){
  if(!tienePrecioManual(row))return price;
  if(!['dueño','superadmin'].includes(usuario.rol)&&!autorizado)throw new Error('Solo el dueño puede modificar el precio de una venta. Pedile que escriba su clave.');
  const manual=D.money(row.precioManual);
  if(manual<=0n)throw new Error('El precio de la línea debe ser mayor que cero.');
  // Si el precio sube, se toma como precio de lista de la línea: el descuento nunca es negativo.
  const normal=manual>price.normal?manual:price.normal;
  return {normal,total:manual,descuento:normal-manual,promocion:null,manual:true,lista:price.normal,autorizado};
}
const D=require('./cantidadesService'),inv=require('./inventarioService'),productoService=require('./productoComercialService');
const {cotizar}=require('./promocionesService');
const {centavos}=require('./cajaService');
const fiados=require('./cuentaClienteService');
const autorizaciones=require('./autorizacionService');
function medioPago(value){value=({tarjeta:'debito',digital:'mercado_pago'}[value])||value||'efectivo';if(!['efectivo','transferencia','mercado_pago','debito','credito','mixto','fiado'].includes(value))throw new Error('Medio de pago inválido.');return value;}
// Pago mixto: efectivo + transferencia, ambos mayores a cero y sumando exactamente el total.
function pagosMixtos(pagos,total){
  let efectivo,transferencia;
  try{efectivo=D.money(pagos?.efectivo);transferencia=D.money(pagos?.transferencia);}
  catch{throw new Error('En el pago mixto indicá cuánto paga en efectivo y cuánto por transferencia.');}
  if(efectivo<=0n||transferencia<=0n)throw new Error('En el pago mixto, el efectivo y la transferencia deben ser mayores a cero. Si paga todo con un medio, elegí ese medio.');
  if(total!==undefined&&efectivo+transferencia!==total)throw new Error(`El efectivo y la transferencia deben sumar exactamente el total de la venta ($${D.fixed(total,2)}).`);
  return {efectivo,transferencia};
}
// Parte de la venta que entra (o sale) del cajón en efectivo. Mixto histórico sin desglose: se considera digital.
function partes(venta){
  const total=D.money(venta.total);
  // Fiado: no entra dinero. Se cobra después desde Fiados (y ese pago sí entra a la caja de ese día).
  if(venta.medioPago==='fiado')return {efectivo:0n,digital:0n};
  if(venta.medioPago==='efectivo')return {efectivo:total,digital:0n};
  if(venta.medioPago==='mixto'&&venta.montoEfectivo!==null&&venta.montoEfectivo!==undefined){const efectivo=D.money(venta.montoEfectivo);return {efectivo,digital:total-efectivo};}
  return {efectivo:0n,digital:total};
}
async function calcular(tenant,usuario,body,transaction,descontar=false){
  if(!Array.isArray(body.detalles)||!body.detalles.length||body.detalles.length>300)throw new Error('Agregá entre 1 y 300 líneas a la venta.');
  const medio=medioPago(body.medioPago),todasPromos=await Promocion.findAll({where:{forrajeriaId:tenant,activa:true},transaction});
  // Las promociones por línea siguen igual; los combos se aplican después sobre varias líneas.
  const promos=todasPromos.filter(p=>p.tipo!=='combo');
  const combos=todasPromos.filter(p=>p.tipo==='combo'&&(!p.medioPago||p.medioPago===medio));
  const grouped=new Map();
  for(const row of body.detalles){const key=`${row.productoId}:${row.presentacionId||'base'}`,q=D.quantity(row.cantidad);if(q<=0n)throw new Error('Cantidad inválida.');if(grouped.has(key)&&(tienePrecioManual(row)||tienePrecioManual(grouped.get(key))))throw new Error('Una presentación con precio modificado aparece repetida. Unificá la línea.');if(!grouped.has(key))grouped.set(key,{...row,cantidad:'0.000'});const r=grouped.get(key);r.cantidad=D.fixed(D.quantity(r.cantidad)+q);}
  const items=[],reservado=new Map();let subtotal=0n,total=0n,costo=0n;
  for(const row of grouped.values()){
    const p=await Producto.findOne({where:{id:row.productoId,forrajeriaId:tenant,activo:true},transaction,lock:transaction?.LOCK.UPDATE});if(!p)throw new Error('Producto ajeno o inexistente.');
    let pr=row.presentacionId?await PresentacionProducto.findOne({where:{id:row.presentacionId,productoId:p.id,forrajeriaId:tenant,activo:true},transaction}):await productoService.asegurarBase(p,transaction);
    if(!pr||pr.activo===false)throw new Error('Presentación ajena o inactiva.');
    if(pr.esBase)pr.precioVenta=p.precioVenta;
    const q=D.quantity(row.cantidad),base=D.multiply(row.cantidad,pr.factor);
    if(!base||(!pr.permiteDecimal&&q%1000n)||(!p.permiteDecimal&&base%1000n))throw new Error(`Cantidad indivisible para ${p.nombre}.`);
    const requerido=base+(!descontar?(reservado.get(p.id)||0n):0n);
    if(requerido>D.quantity(p.stock))throw new Error(`Stock insuficiente para ${p.nombre}.`);
    if(!descontar)reservado.set(p.id,requerido);
    if(p.controlEnvases&&pr.requiereCerrado){const es=await inv.envases(p,transaction);if(es.filter(e=>e.estado==='cerrado'&&D.quantity(e.capacidad)===D.quantity(pr.factor)).length<Number(q/1000n))throw new Error('No hay suficientes envases cerrados.');}
    const permiso=tienePrecioManual(row)&&usuario.rol==='vendedor'?autorizaciones.buscar(tenant,usuario,body.permisos,'precio_venta',{productoId:p.id,presentacionId:pr.id,cantidad:row.cantidad,precio:row.precioManual}):null;
    const price=precioManual(row,usuario,cotizar(pr,row.cantidad,p,medio,promos),permiso),cost=D.totalCosto(p.costo,D.fixed(base));
    const movimiento=descontar?await inv.descontar(p,pr,row.cantidad,transaction):null;
    const costoPresentacion=D.round(D.cost(p.costo)*D.quantity(pr.factor),1000n);
    items.push({producto:p,presentacion:pr,cantidad:row.cantidad,cantidadBase:D.fixed(base),costoUnitario:D.fixed(costoPresentacion,4),totalCosto:cost,precio:price,movimiento});subtotal+=price.normal;total+=price.total;costo+=cost;
  }
  // Combos ("5 kg de A + 5 kg de B + 1 C = $X"): solo se consulta la tabla si hay combos activos.
  let combosAplicados=[];
  if(combos.length){
    const itemsPorCombo=new Map();
    for(const it of await PromocionItem.findAll({where:{forrajeriaId:tenant},transaction})){
      if(!combos.some(c=>c.id===it.promocionId))continue;
      if(!itemsPorCombo.has(it.promocionId))itemsPorCombo.set(it.promocionId,[]);
      itemsPorCombo.get(it.promocionId).push(it);
    }
    combosAplicados=aplicarCombos(items,combos,itemsPorCombo);
    if(combosAplicados.length){total=items.reduce((s,i)=>s+i.precio.total,0n);subtotal=items.reduce((s,i)=>s+i.precio.normal,0n);}
  }
  const extra=D.money(body.descuento||0);
  const permisoDescuento=extra&&usuario.rol==='vendedor'?autorizaciones.buscar(tenant,usuario,body.permisos,'descuento',{importe:D.fixed(extra,2)}):null;
  if(extra&&usuario.rol==='vendedor'&&!permisoDescuento)throw new Error('El vendedor solo puede aplicar promociones autorizadas. Para un descuento, pedile al dueño que escriba su clave.');if(extra>total)throw new Error('Descuento superior al total.');
  let allocated=0n;
  for(let i=0;i<items.length;i++){const item=items[i],share=i===items.length-1?extra-allocated:total?extra*item.precio.total/total:0n;allocated+=share;item.neto=item.precio.total-share;item.descuento=item.precio.descuento+share;}
  return {items,subtotal,total:total-extra,costo,descuento:subtotal-total+extra,medio,combos:combosAplicados,extra,permisoDescuento};
}
async function crear(tenant,usuario,body){return db.transaction(async transaction=>{
  await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
  if(body.offlineUuid!==undefined && (typeof body.offlineUuid!=='string' || !body.offlineUuid.trim() || body.offlineUuid.length>100))throw new Error('Identificador de venta inválido.');
  if(body.offlineUuid){
    const v=await Venta.findOne({where:{forrajeriaId:tenant,offlineUuid:body.offlineUuid},transaction});
    if(v){
      if(v.usuarioId!==usuario.id || v.medioPago!==medioPago(body.medioPago) || (body.totalEsperado!==undefined && D.money(body.totalEsperado)!==D.money(v.total)))throw new Error('El identificador de venta ya corresponde a otra operación.');
      if(v.medioPago==='mixto'&&v.montoEfectivo!==null&&pagosMixtos(body.pagos).efectivo!==D.money(v.montoEfectivo))throw new Error('El identificador de venta ya corresponde a otra operación.');
      if(v.medioPago==='fiado'&&Number(v.clienteCuentaId)!==Number(body.clienteCuentaId))throw new Error('El identificador de venta ya corresponde a otra operación.');
      if(!Array.isArray(body.detalles)||!body.detalles.length||body.detalles.length>300)throw new Error('Detalle de venta inválido.');
      const actual=new Map();
      for(const d of body.detalles){
        let id=d.presentacionId;
        if(!id){const base=await PresentacionProducto.findOne({where:{productoId:d.productoId,forrajeriaId:tenant,esBase:true},transaction});id=base?.id;}
        const key=`${d.productoId}:${id}`,q=D.quantity(d.cantidad);
        if(!q)throw new Error('Cantidad inválida.');
        actual.set(key,(actual.get(key)||0n)+q);
      }
      const anteriores=await DetalleVenta.findAll({where:{ventaId:v.id,forrajeriaId:tenant},transaction});
      if(actual.size!==anteriores.length || anteriores.some(d=>actual.get(`${d.productoId}:${d.presentacionId}`)!==D.quantity(d.cantidad)))throw new Error('El identificador de venta ya corresponde a otra operación.');
      return v;
    }
  }
  const caja=await Caja.findOne({where:{forrajeriaId:tenant,estado:'abierta'},transaction,lock:transaction.LOCK.UPDATE});
  if(!caja)throw new Error('Primero tenés que abrir la caja para registrar ventas');
  if(body.fechaOffline && (!body.cajaId || Number(body.cajaId)!==caja.id))throw new Error('La venta offline no corresponde al turno abierto. Se conserva pendiente: no se puede asignar a otra caja.');
  if(medioPago(body.medioPago)==='mixto')pagosMixtos(body.pagos);
  // Fiado: a un cliente cargado. Con conexión se aplican las reglas de corte (tope y fecha de pago);
  // sin conexión la mercadería ya se entregó: se registra siempre y queda anotada la excepción.
  let fiado=null,notaFiado='';
  const offline=!!body.fechaOffline;
  if(medioPago(body.medioPago)==='fiado')fiado=await fiados.prepararFiado(tenant,body.clienteCuentaId,transaction,offline);
  const r=await calcular(tenant,usuario,body,transaction,true);
  if(body.totalEsperado!==undefined&&D.money(body.totalEsperado)!==r.total)throw new Error('Los precios cambiaron. Revisá nuevamente el total antes de confirmar.');
  if(fiado)notaFiado=fiados.aplicarReglas(fiado.cliente,fiado.deuda,r.total,{offline,fechaVenta:body.fechaOffline,autorizar:body.autorizarExceso===true,usuario});
  const mixto=r.medio==='mixto'?pagosMixtos(body.pagos,r.total):null;
  const observaciones=[body.observaciones,notaFiado].filter(Boolean).join(' ')||null;
  const venta=await Venta.create({forrajeriaId:tenant,usuarioId:usuario.id,cajaId:caja?.id||null,numeroVenta:`VTA-${tenant}-${require('crypto').randomUUID()}`,subtotal:D.fixed(r.subtotal,2),descuento:D.fixed(r.descuento,2),total:D.fixed(r.total,2),totalCosto:D.fixed(r.costo,2),ganancia:D.fixed(r.total-r.costo,2),medioPago:r.medio,...(mixto?{montoEfectivo:D.fixed(mixto.efectivo,2),montoTransferencia:D.fixed(mixto.transferencia,2)}:{}),...(fiado?{clienteCuentaId:fiado.cliente.id}:{}),estado:'confirmada',observaciones,offlineUuid:body.offlineUuid||null},{transaction});
  if(notaFiado)await fiados.anotarExcepcion(tenant,usuario,fiado.cliente,venta.id,notaFiado,transaction);
  for(const item of r.items){
    const detalle=await DetalleVenta.create({forrajeriaId:tenant,ventaId:venta.id,productoId:item.producto.id,presentacionId:item.presentacion.id,nombrePresentacion:item.presentacion.nombre,factorConversion:item.presentacion.factor,cantidadBase:item.cantidadBase,codigoProducto:item.producto.codigo,nombreProducto:item.producto.categoria===CATEGORIA_CARNE_JUNTA?item.presentacion.nombre:item.producto.nombre,unidadVenta:item.producto.unidadBase||item.producto.unidadVenta,cantidad:item.cantidad,costoUnitario:item.costoUnitario,precioUnitario:item.presentacion.precioVenta,totalCosto:D.fixed(item.totalCosto,2),totalVenta:D.fixed(item.neto,2),ganancia:D.fixed(item.neto-item.totalCosto,2),descuentoAplicado:D.fixed(item.descuento,2),promocionAplicada:!!item.precio.promocion,promocionId:item.precio.promocion?.id||null,descripcionPromocion:item.precio.promocion?.nombre||(item.precio.manual?`Precio modificado manualmente (lista ${D.fixed(item.precio.lista,2)})${item.precio.autorizado?` · autorizó ${item.precio.autorizado.nombre}`:''}`:null)},{transaction});
    if(fiado)await fiados.registrarItemVenta(tenant,fiado.cliente.id,venta,detalle,item,transaction);
    if(item.precio.manual)await Auditoria.create({forrajeriaId:tenant,usuarioId:usuario.id,accion:'precio_manual_venta',modulo:'ventas',detalles:JSON.stringify({ventaId:venta.id,productoId:item.producto.id,presentacionId:item.presentacion.id,cantidad:item.cantidad,precioLista:D.fixed(item.precio.lista,2),precioCobrado:D.fixed(item.precio.total,2),...autorizaciones.registro(usuario,item.precio.autorizado)})},{transaction});
    await inv.movimiento(item.producto,usuario.id,{tipo:'venta',cantidad:item.cantidadBase,stockAnterior:item.movimiento.stockAnterior,stockNuevo:item.movimiento.stockNuevo,presentacionId:item.presentacion.id,envasesDetalle:item.movimiento.envasesDetalle,motivo:`Venta ${venta.numeroVenta}`,referenciaId:venta.id},transaction);
  }
  if(caja){
    // Solo la parte en efectivo entra al cajón; el resto (transferencia, tarjeta…) va a digital.
    const p=partes(venta);
    if(p.efectivo){caja.totalVentasEfectivo=D.fixed(D.money(caja.totalVentasEfectivo)+p.efectivo,2);caja.saldoFinalEsperado=D.fixed(centavos(caja.saldoFinalEsperado)+p.efectivo,2);}
    if(p.digital)caja.totalVentasDigital=D.fixed(D.money(caja.totalVentasDigital)+p.digital,2);
    await caja.save({transaction});
  }
  if(r.permisoDescuento)await Auditoria.create({forrajeriaId:tenant,usuarioId:usuario.id,accion:'descuento_autorizado',modulo:'ventas',detalles:JSON.stringify({ventaId:venta.id,importe:D.fixed(r.extra,2),total:venta.total,...autorizaciones.registro(usuario,r.permisoDescuento)})},{transaction});
  autorizaciones.gastar([r.permisoDescuento,...r.items.map(i=>i.precio.autorizado)]);
  return venta;
});}
async function simular(tenant,usuario,body){return db.transaction(async transaction=>{await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});const r=await calcular(tenant,usuario,body,transaction);return {subtotal:D.fixed(r.subtotal,2),total:D.fixed(r.total,2),descuento:D.fixed(r.descuento,2),detalles:r.items.map(i=>({productoId:i.producto.id,presentacionId:i.presentacion.id,cantidad:i.cantidad,cantidadBase:i.cantidadBase,precioUnitario:i.presentacion.precioVenta,total:D.fixed(i.neto,2),promocion:i.precio.promocion?.nombre||null,precioManual:!!i.precio.manual,totalLista:D.fixed(i.precio.manual?i.precio.lista:i.precio.normal,2),combos:i.precio.combos||[]})),combos:r.combos.map(c=>({id:c.promocion.id,nombre:c.promocion.nombre,veces:c.veces,ahorro:D.fixed(c.ahorro,2)}))};});}
async function anular(tenant,usuario,id,body){return db.transaction(async transaction=>{
  await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
  const v=await Venta.findOne({where:{id,forrajeriaId:tenant},include:[{model:DetalleVenta,as:'detalles'}],transaction,lock:transaction.LOCK.UPDATE});if(!v||v.estado==='anulada')throw new Error('Venta inexistente o ya anulada.');
  // El vendedor solo anula sus propias ventas; el dueño, cualquiera del negocio.
  if(!['dueño','superadmin'].includes(usuario.rol)&&Number(v.usuarioId)!==Number(usuario.id))throw new Error('Solo podés anular tus propias ventas.');
  // Aunque la venta sea suya, el vendedor necesita la clave del dueño.
  const permiso=usuario.rol==='vendedor'?autorizaciones.buscar(tenant,usuario,body.permisos,'anular_venta',{ventaId:v.id}):null;
  if(usuario.rol==='vendedor'&&!permiso)throw Object.assign(new Error('Para anular una venta hace falta la clave del dueño.'),{status:403,codigo:'FALTA_AUTORIZACION'});
  if(v.cajaId){const caja=await Caja.findOne({where:{id:v.cajaId,forrajeriaId:tenant},transaction,lock:transaction.LOCK.UPDATE});if(!caja || caja.estado!=='abierta')throw new Error('La venta pertenece a una caja cerrada. No se puede modificar una rendición ya cerrada.');}
  // Venta fiada: se saca de la cuenta del cliente (si todavía no pagó nada de ella).
  if(v.medioPago==='fiado')await fiados.anularVenta(tenant,v.id,transaction);
  for(const d of v.detalles){const p=await Producto.findOne({where:{id:d.productoId,forrajeriaId:tenant},transaction,lock:transaction.LOCK.UPDATE});if(!p)throw new Error('Producto inexistente para devolver.');const estado=body.devoluciones?.[d.id];
    const pr=d.presentacionId?await PresentacionProducto.findOne({where:{id:d.presentacionId,forrajeriaId:tenant,productoId:p.id},transaction}):null;
    if(p.controlEnvases&&estado==='cerrado'&&!pr?.requiereCerrado)throw new Error('Una venta fraccionada se devuelve como contenido abierto.');
    const mov=await inv.devolver(p,d,estado,transaction);await d.update({estadoDevolucion:estado||null},{transaction});
    await inv.movimiento(p,usuario.id,{...mov,tipo:'anulacion_venta',presentacionId:d.presentacionId,motivo:body.motivo||'Anulación',referenciaId:v.id},transaction);
  }
  if(v.cajaId){const c=await Caja.findOne({where:{id:v.cajaId,forrajeriaId:tenant,estado:'abierta'},transaction,lock:transaction.LOCK.UPDATE});if(c){const p=partes(v);if(p.efectivo){c.totalVentasEfectivo=D.fixed(D.money(c.totalVentasEfectivo)-p.efectivo,2);c.saldoFinalEsperado=D.fixed(centavos(c.saldoFinalEsperado)-p.efectivo,2);}if(p.digital)c.totalVentasDigital=D.fixed(D.money(c.totalVentasDigital)-p.digital,2);await c.save({transaction});}}
  await v.update({estado:'anulada',anuladaPorUsuarioId:usuario.id,fechaAnulacion:new Date(),observaciones:`${v.observaciones||''} [Anulada: ${body.motivo||'Sin motivo'}${permiso?` · autorizó ${permiso.nombre}`:''}]`},{transaction});
  // Registro para el dueño: quién anuló, qué venta y por qué.
  await Auditoria.create({forrajeriaId:tenant,usuarioId:usuario.id,accion:'anular_venta',modulo:'ventas',detalles:JSON.stringify({ventaId:v.id,numeroVenta:v.numeroVenta,vendedorId:v.usuarioId,total:v.total,motivo:String(body.motivo||'Sin motivo').trim(),...autorizaciones.registro(usuario,permiso)})},{transaction});
  autorizaciones.gastar([permiso]);
  return v;
});}
module.exports={crear,simular,anular};
