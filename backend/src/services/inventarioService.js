const {EnvaseInventario,StockMovimiento}=require('../models');
const D=require('./cantidadesService');
async function envases(producto,transaction){return EnvaseInventario.findAll({where:{forrajeriaId:producto.forrajeriaId,productoId:producto.id},order:[['id','ASC']],transaction,lock:transaction?.LOCK.UPDATE});}
async function resumen(producto,transaction){
  if(!producto.controlEnvases)return null;
  const rows=await envases(producto,transaction);let abiertos=0n,cerrados=0,total=0n;
  const detalle=[],capacidades=new Map();
  for(const e of rows){const q=D.quantity(e.restante);total+=q;if(q){const capacidad=D.fixed(D.quantity(e.capacidad));if(!capacidades.has(capacidad))capacidades.set(capacidad,{capacidad,cerrados:0,abiertos:0});capacidades.get(capacidad)[e.estado==='cerrado'?'cerrados':'abiertos']++;}if (e.estado === 'cerrado' && q > 0n) {
  cerrados++;
}

if (e.estado === 'abierto' && q > 0n) {
  abiertos += q;

  detalle.push({
    id: e.id,
    restante: e.restante,
    capacidad: e.capacidad
  });
}}
  if(total!==D.quantity(producto.stock))throw new Error('El inventario de envases no coincide con el total. Revisá el ajuste físico.');
  return {cerrados,abiertos:detalle,capacidades:[...capacidades.values()],contenidoAbierto:D.fixed(abiertos),total:D.fixed(total)};
}
async function crearEnvases(producto,capacidad,cerrados,abiertos,transaction){
  if(!Number.isInteger(Number(cerrados))||Number(cerrados)<0||Number(cerrados)>10000)throw new Error('Cantidad de envases inválida (máximo 10000 por ingreso).');
  const factor=D.quantity(capacidad);if(factor<=0n)throw new Error('Contenido del envase inválido.');
  const rows=Array.from({length:Number(cerrados)},()=>({forrajeriaId:producto.forrajeriaId,productoId:producto.id,capacidad:D.fixed(factor),restante:D.fixed(factor),estado:'cerrado'}));
  for(const value of abiertos||[]){const q=D.quantity(value);if(q<=0n||q>factor)throw new Error('Contenido abierto fuera de rango.');rows.push({forrajeriaId:producto.forrajeriaId,productoId:producto.id,capacidad:D.fixed(factor),restante:D.fixed(q),estado:'abierto'});}
  if(rows.length)await EnvaseInventario.bulkCreate(rows,{transaction});
}
async function descontar(producto,presentacion,cantidad,transaction){
  const q=D.quantity(cantidad),factor=D.quantity(presentacion.factor),base=D.multiply(cantidad,presentacion.factor);
  if(q<=0n||base<=0n||(!presentacion.permiteDecimal&&q%1000n)||(!producto.permiteDecimal&&base%1000n))throw new Error('Esta presentación exige cantidades enteras.');
  if(base>D.quantity(producto.stock))throw new Error(`Stock insuficiente para ${producto.nombre}.`);
  const changes=[];
  if(producto.controlEnvases){
    const rows=await envases(producto,transaction);let remaining=base;
    if(presentacion.requiereCerrado){
      if(q%1000n)throw new Error('Los envases completos se venden por cantidades enteras.');
      const closed=rows.filter(e=>e.estado==='cerrado'&&D.quantity(e.capacidad)===factor);
      const count=Number(q/1000n);if(closed.length<count)throw new Error('No hay suficientes envases cerrados de esta presentación.');
      for(const e of closed.slice(0,count)){changes.push({id:e.id,anterior:e.restante,estadoAnterior:e.estado,nuevo:'0.000'});await e.update({restante:0,estado:'vacio'},{transaction});}remaining=0n;
    }else{
      // Consumir primero los abiertos, luego abrir los cerrados necesarios.
      const available=[...rows.filter(e=>e.estado==='abierto'),...rows.filter(e=>e.estado==='cerrado')];
      for(const e of available){if(!remaining)break;const before=D.quantity(e.restante),take=before<remaining?before:remaining,next=before-take;changes.push({id:e.id,anterior:e.restante,estadoAnterior:e.estado,nuevo:D.fixed(next)});await e.update({restante:D.fixed(next),estado:next?'abierto':'vacio'},{transaction});remaining-=take;}
    }
    if(remaining)throw new Error('No hay contenido físico suficiente.');
  }
  const anterior=producto.stock;producto.stock=D.fixed(D.quantity(anterior)-base);await producto.save({transaction,hooks:false});
  return {cantidadBase:D.fixed(base),stockAnterior:anterior,stockNuevo:producto.stock,envasesDetalle:changes};
}
async function devolver(producto,detalle,estado,transaction){
  const base=D.quantity(detalle.cantidadBase ?? detalle.cantidad),factor=D.quantity(detalle.factorConversion??1);
  if(producto.controlEnvases){
    if(!['cerrado','abierto'].includes(estado))throw new Error('Indicá si la devolución está cerrada o abierta.');
    if(estado==='cerrado'){
      const count=base/factor;if(base%factor)throw new Error('El contenido devuelto no forma envases completos.');
      await crearEnvases(producto,D.fixed(factor),Number(count),[],transaction);
    }else{
      // Una devolución abierta nunca se vuelve a clasificar automáticamente como cerrada.
      await crearEnvases(producto,D.fixed(base),0,[D.fixed(base)],transaction);
    }
  }
  const anterior=producto.stock;producto.stock=D.fixed(D.quantity(producto.stock)+base);await producto.save({transaction,hooks:false});
  return {stockAnterior:anterior,stockNuevo:producto.stock,cantidad:D.fixed(base)};
}
async function movimiento(producto,usuarioId,data,transaction){return StockMovimiento.create({forrajeriaId:producto.forrajeriaId,productoId:producto.id,usuarioId,...data},{transaction});}
module.exports={resumen,crearEnvases,descontar,devolver,movimiento,envases};
