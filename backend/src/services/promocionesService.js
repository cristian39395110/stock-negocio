const D=require('./cantidadesService');
function cotizar(presentacion,cantidad,producto,medio,promociones){
  const normal=D.totalPrecio(presentacion.precioVenta,cantidad),q=D.quantity(cantidad);let total=normal,promo=null;
  for(const p of promociones){
    if(p.productoId&&p.productoId!==producto.id)continue;
    if(p.categoria&&p.categoria!==producto.categoria)continue;
    if(p.presentacionId&&p.presentacionId!==presentacion.id)continue;
    if(p.medioPago&&p.medioPago!==medio)continue;
    // Una promoción sin presentación solo se aplica a la unidad base.
    if(!p.presentacionId&&!presentacion.esBase)continue;
    const minimo=D.quantity(p.cantidadMinima);if(!minimo||q<minimo)continue;
    let price=normal;
    if(p.tipo==='porcentaje')price=normal-D.round(normal*D.scaled(p.porcentajeDescuento,2),10000n);
    if(p.tipo==='cantidad_x_precio'&&p.precioFijo!==null)price=(q/minimo)*D.money(p.precioFijo)+D.totalPrecio(presentacion.precioVenta,D.fixed(q%minimo));
    // Se elige la mejor promoción de la línea; no se acumulan promociones.
    if(price>=0n&&price<total){total=price;promo=p;}
  }
  return {normal,total,descuento:normal-total,promocion:promo};
}
module.exports={cotizar};
