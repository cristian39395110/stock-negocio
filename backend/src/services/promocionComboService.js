const db=require('../config/database');
const {Promocion,PromocionItem,Producto,PresentacionProducto}=require('../models');
const D=require('./cantidadesService');

const MEDIOS=['efectivo','transferencia','debito','credito','mercado_pago'];

/**
 * Crea una promoción combo con sus productos en una sola transacción.
 * items: [{productoId, presentacionId, cantidad}] de 2 a 10, sin repetir presentación.
 */
async function crearCombo(tenant,body){
  const nombre=String(body.nombre||'').trim();
  if(!nombre||nombre.length>160)throw new Error('El nombre de la promoción es obligatorio (máximo 160 caracteres).');
  if(body.medioPago&&!MEDIOS.includes(body.medioPago))throw new Error('Medio de pago inválido.');
  let precio;
  try{precio=D.money(body.precioFijo);}catch{throw new Error('Indicá el precio del combo.');}
  if(precio<=0n)throw new Error('El precio del combo debe ser mayor que cero.');
  const items=Array.isArray(body.items)?body.items:[];
  if(items.length<2||items.length>10)throw new Error('Un combo lleva entre 2 y 10 productos.');

  return db.transaction(async transaction=>{
    const vistos=new Set(),filas=[];
    for(const item of items){
      const producto=await Producto.findOne({where:{id:Number(item.productoId),forrajeriaId:tenant,activo:true},transaction});
      if(!producto)throw new Error('Un producto del combo no pertenece a este negocio.');
      const presentacion=await PresentacionProducto.findOne({where:{id:Number(item.presentacionId),productoId:producto.id,forrajeriaId:tenant,activo:true},transaction});
      if(!presentacion)throw new Error(`Elegí una presentación válida para ${producto.nombre}.`);
      const clave=`${producto.id}:${presentacion.id}`;
      if(vistos.has(clave))throw new Error(`${producto.nombre} (${presentacion.nombre}) está repetido en el combo.`);
      vistos.add(clave);
      let cantidad;
      try{cantidad=D.quantity(item.cantidad);}catch{throw new Error(`Cantidad inválida para ${producto.nombre}.`);}
      if(cantidad<=0n)throw new Error(`La cantidad de ${producto.nombre} debe ser mayor que cero.`);
      if(!presentacion.permiteDecimal&&cantidad%1000n)throw new Error(`${producto.nombre} (${presentacion.nombre}) se vende en cantidades enteras.`);
      filas.push({productoId:producto.id,presentacionId:presentacion.id,cantidad:D.fixed(cantidad)});
    }
    const promocion=await Promocion.create({forrajeriaId:tenant,nombre,tipo:'combo',productoId:null,presentacionId:null,categoria:null,
      medioPago:body.medioPago||null,cantidadMinima:1,porcentajeDescuento:0,precioFijo:D.fixed(precio,2),activa:true},{transaction});
    for(const f of filas)await PromocionItem.create({forrajeriaId:tenant,promocionId:promocion.id,...f},{transaction});
    return promocion;
  });
}

/** Agrega a cada combo sus productos (solo consulta la tabla si hay combos). */
async function adjuntarItems(tenant,promociones){
  const combos=promociones.filter(p=>p.tipo==='combo');
  if(!combos.length)return promociones.map(p=>p.toJSON?p.toJSON():p);
  const items=await PromocionItem.findAll({where:{forrajeriaId:tenant}});
  const productos=await Producto.findAll({where:{forrajeriaId:tenant}});
  const presentaciones=await PresentacionProducto.findAll({where:{forrajeriaId:tenant}});
  return promociones.map(p=>{
    const json=p.toJSON?p.toJSON():p;
    if(json.tipo!=='combo')return json;
    json.items=items.filter(i=>i.promocionId===json.id).map(i=>({
      productoId:i.productoId,presentacionId:i.presentacionId,cantidad:i.cantidad,
      producto:productos.find(x=>x.id===i.productoId)?.nombre||'Producto eliminado',
      presentacion:presentaciones.find(x=>x.id===i.presentacionId)?.nombre||''
    }));
    return json;
  });
}

module.exports={crearCombo,adjuntarItems};
