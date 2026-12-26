const D=require('./cantidadesService');

// Sólo valida y conserva la configuración confirmada. Nunca recalcula el precio guardado.
function configurar(row, anterior={}) {
  const modoPrecio=row.modoPrecio ?? anterior.modoPrecio ?? 'manual';
  if(!['manual','porcentaje'].includes(modoPrecio))throw new Error('Modo de precio inválido.');
  const redondeoPrecio=Number(row.redondeoPrecio ?? anterior.redondeoPrecio ?? 0);
  if(![0,10,50,100,500,1000].includes(redondeoPrecio))throw new Error('Redondeo inválido.');
  const valor=row.porcentajeRecargo !== undefined ? row.porcentajeRecargo : anterior.porcentajeRecargo;
  let porcentajeRecargo=null;
  if(valor!==null && valor!==undefined && valor!==''){
    const n=D.money(valor);
    if(n>9999999999n)throw new Error('Porcentaje fuera de rango.');
    porcentajeRecargo=D.fixed(n,2);
  }
  if(modoPrecio==='porcentaje' && porcentajeRecargo===null)throw new Error('Ingresá el porcentaje de recargo.');
  return {modoPrecio,porcentajeRecargo,redondeoPrecio};
}
function ocultarConfiguracion(producto){
  delete producto.costo;delete producto.porcentajeGanancia;
  for(const lista of [producto.presentaciones,producto.presentacionesInactivas])for(const p of lista||[]){
    delete p.modoPrecio;delete p.porcentajeRecargo;delete p.redondeoPrecio;
  }
  return producto;
}
module.exports={configurar,ocultarConfiguracion};
