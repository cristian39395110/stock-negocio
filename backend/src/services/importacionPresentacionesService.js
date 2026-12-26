const D=require('./cantidadesService');
function preparar(fila,mapa,config,parsear){
  const get=(key,fallback)=>{const value=mapa[key]?fila[mapa[key]]:undefined;return value===undefined||value===null||String(value).trim()===''?fallback:value;};
  const tipo=get('tipoComercial',config.tipoComercial);
  const factorRaw=get('contenidoEnvase',config.contenidoEnvase);
  const nombre=get('presentacion',config.nombreEnvase);
  if(!tipo&&!factorRaw&&!mapa.costoEnvase&&!mapa.precioEnvase&&!mapa.cantidadComprada&&!nombre)return null;
  if(!factorRaw)throw new Error('Completá el contenido de la caja, bolsa o bidón antes de importar.');
  const factor=D.quantity(parsear(factorRaw));if(!factor)throw new Error('Factor de conversión inválido.');
  const kind=({caja:'pack',bidon:'liquido',bidón:'liquido',kilo:'bolsa',litro:'liquido',rollo:'metro'}[String(tipo||'pack').toLowerCase()])||String(tipo||'pack').toLowerCase();
  if(!['unidad','pack','bolsa','liquido','metro','otras'].includes(kind))throw new Error('Elegí un tipo comercial válido en las opciones de importación.');
  const unidad=String(get('unidad',config.unidadBase||(kind==='bolsa'?'kg':kind==='liquido'?'litro':kind==='metro'?'metro':'unidad')));
  if(!['bolsa','liquido','metro'].includes(kind)&&factor%1000n)throw new Error('Las presentaciones de unidades indivisibles deben contener unidades enteras.');
  const cantidadRaw=get('cantidadComprada',null),cantidad=cantidadRaw!==null?D.quantity(parsear(cantidadRaw)):null;
  const precioEnvaseRaw=get('precioEnvase',null),codigoEnvase=get('codigoEnvase','');
  return {tipoComercial:kind,contenidoEnvase:D.fixed(factor),unidadBase:unidad,nombreEnvase:String(nombre||({bolsa:'Bolsa',liquido:'Bidón',metro:'Rollo'}[kind])||'Caja / pack'),controlEnvases:['bolsa','liquido','metro'].includes(kind),permiteDecimal:['bolsa','liquido','metro'].includes(kind),cantidadComprada:cantidad===null?null:D.fixed(cantidad),stockInicial:cantidad===null?null:D.fixed(D.multiply(D.fixed(cantidad),D.fixed(factor))),precioEnvase:precioEnvaseRaw===null?null:D.fixed(D.money(parsear(precioEnvaseRaw)),2),codigoEnvase:String(codigoEnvase||''),costosPorEnvase:!!mapa.costoEnvase||!!config.costosPorEnvase};
}
async function crear(producto,config,transaction){
  const pService=require('./productoComercialService');
  if(!config){await pService.asegurarBase(producto,transaction);if(producto.codigo){const base=await pService.asegurarBase(producto,transaction);await pService.registrarCodigo(producto,base,producto.codigo,transaction);}return;}
  const c={...config,codigo:producto.codigo};
  if(c.precioEnvase===null)c.precioEnvase=D.fixed(D.totalPrecio(producto.precioVenta,c.contenidoEnvase),2);
  producto.tipoComercial=c.tipoComercial;producto.unidadBase=c.unidadBase;producto.unidadVenta=c.unidadBase;producto.controlEnvases=c.controlEnvases;producto.permiteDecimal=c.permiteDecimal;await producto.save({transaction,hooks:false});
  await pService.presentaciones(producto,c,transaction);
  if(c.controlEnvases){if(c.cantidadComprada===null&&D.quantity(producto.stock)>0n)throw new Error('Para registrar envases cerrados indicá la cantidad comprada.');await require('./inventarioService').crearEnvases(producto,c.contenidoEnvase,Number(c.cantidadComprada||0),[],transaction);}
}
module.exports={preparar,crear};
