const precios=require('./precioPresentacionService');
const db=require('../config/database');
const {Producto,PresentacionProducto,CodigoProducto,HistorialPrecio,Forrajeria}=require('../models');
const D=require('./cantidadesService'),inv=require('./inventarioService');
const descripcion=require('./productoDescripcionService');
const {normalizarCarga}=require('./cargaFraccionadaService');
const {validarAsociacion}=require('./proveedorService');
const tipos=['unidad','pack','bolsa','liquido','metro','otras'];
// Tipos que se venden fraccionados (kilo, litro, metro) y controlan envases cerrados y abiertos.
const FRACCIONADOS=['bolsa','liquido','metro'];
/**
 * Un producto eliminado (activo=false) no conserva sus códigos de barras:
 * si un código que se quiere usar sigue a nombre de uno eliminado, se lo libera.
 * El producto eliminado y su historial (ventas, stock, remitos) no se tocan.
 */
async function liberarCodigosDeEliminados(forrajeriaId, codigos, transaction) {
  const lista = [...new Set((codigos || []).map(c => String(c || '').trim()).filter(Boolean))];
  if (!lista.length) return;

  await Producto.update(
    { codigo: null },
    { where: { forrajeriaId, activo: false, codigo: lista }, transaction, hooks: false }
  );

  const asignados = await CodigoProducto.findAll({ where: { forrajeriaId, codigo: lista }, transaction });
  if (!asignados.length) return;
  const eliminados = await Producto.findAll({
    attributes: ['id'],
    where: { forrajeriaId, activo: false, id: [...new Set(asignados.map(c => c.productoId))] },
    transaction
  });
  if (!eliminados.length) return;
  await CodigoProducto.destroy({
    where: { forrajeriaId, codigo: lista, productoId: eliminados.map(p => p.id) },
    transaction
  });
}

async function registrarCodigo(producto, presentacion, codigo, transaction) {
  if (!String(codigo || '').trim()) return;

  codigo = String(codigo).trim();
  await liberarCodigosDeEliminados(producto.forrajeriaId, [codigo], transaction);

  const legacy = await Producto.findOne({
    where: {
      forrajeriaId: producto.forrajeriaId,
      codigo
    },
    transaction
  });

  if (legacy && legacy.id !== producto.id) {
    throw new Error('El código ya pertenece a otro producto.');
  }

  const existente = await CodigoProducto.findOne({
    where: {
      forrajeriaId: producto.forrajeriaId,
      codigo
    },
    transaction
  });

  if (existente) {
    if (
      existente.productoId === producto.id &&
      existente.presentacionId === presentacion.id
    ) {
      return;
    }

    throw new Error(
      'El código ya está asociado a otra presentación o producto.'
    );
  }

  await CodigoProducto.create({
    forrajeriaId: producto.forrajeriaId,
    productoId: producto.id,
    presentacionId: presentacion.id,
    codigo
  }, { transaction });
}
async function presentaciones(producto,config,transaction){
  const rows=config.presentaciones||[{nombre:producto.unidadBase||producto.unidadVenta,factor:1,precioVenta:producto.precioVenta,permiteDecimal:producto.permiteDecimal,esBase:true,codigo:config.codigo},...(config.modoCarga!=='directo'&&config.tipoComercial&&config.tipoComercial!=='unidad'&&config.contenidoEnvase?[{nombre:config.nombreEnvase||({pack:'Caja / pack',bolsa:'Bolsa',liquido:'Bidón',metro:'Rollo',otras:'Paquete'}[config.tipoComercial]),factor:config.contenidoEnvase,precioVenta:config.precioEnvase??D.fixed(D.totalPrecio(producto.precioVenta,config.contenidoEnvase),2),requiereCerrado:producto.controlEnvases,codigo:config.codigoEnvase}]:[])];
  if(!Array.isArray(rows)||!rows.length||rows.length>30)throw new Error('Configurá entre 1 y 30 presentaciones.');
  if(!rows.some(row=>row.activo!==false))throw new Error('Activá al menos una presentación de venta.');
  if(rows.filter(p=>D.quantity(p.factor)===1000n).length<1)throw new Error('Falta una presentación de la unidad base (factor 1).');
  let baseAssigned=false;
  for(const row of rows){
    if(row.activo!==undefined&&typeof row.activo!=='boolean')throw new Error('Estado de presentación inválido.');
    const factor=D.quantity(row.factor);if(!factor||(!producto.permiteDecimal&&factor%1000n))throw new Error('Factor de conversión inválido.');
    if(!String(row.nombre||'').trim())throw new Error('Nombre de presentación obligatorio.');
    const esBase=!baseAssigned&&factor===1000n;baseAssigned ||= esBase;
    if(row.requiereCerrado&&(!producto.controlEnvases||row.permiteDecimal))throw new Error('Un envase cerrado requiere control físico y cantidades enteras.');
    const p=await PresentacionProducto.create({forrajeriaId:producto.forrajeriaId,productoId:producto.id,nombre:row.nombre,factor:D.fixed(factor),precioVenta:D.fixed(D.money(row.precioVenta),2),...precios.configurar(row),permiteDecimal:!!row.permiteDecimal,requiereCerrado:!!row.requiereCerrado,esBase,activo:row.activo!==false},{transaction});
    if(esBase){producto.precioVenta=p.precioVenta;producto.codigo=String(row.codigo||producto.codigo||'').trim()||null;await producto.save({transaction,hooks:false});}
    await registrarCodigo(producto,p,row.codigo||(esBase?producto.codigo:null),transaction);
  }
}
async function crear(tenant,user,body,transactionExterna){body=normalizarCarga(body);const ejecutar=async transaction=>{
  await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
  if(!String(body.nombre||'').trim())throw new Error('Nombre obligatorio.');
  const tipo=body.tipoComercial||'unidad';if(!tipos.includes(tipo))throw new Error('Tipo comercial inválido.');
  body={...body, proveedorId:await validarAsociacion(tenant,body.proveedorId,transaction)};
  const factor=D.quantity(body.contenidoEnvase||1);if(!factor)throw new Error('Contenido inválido.');
  const control=body.controlEnvases ?? FRACCIONADOS.includes(tipo);
  const unidad=String(body.unidadBase||body.unidadVenta||({bolsa:'kg',liquido:'litro',metro:'metro'}[tipo])||'unidad').trim();
  const decimal=body.permiteDecimal ?? FRACCIONADOS.includes(tipo);
  const abiertos=body.envasesAbiertos || (D.quantity(body.stockAbierto||0)?[body.stockAbierto]:[]);
  const comprados=body.cantidadComprada ?? (tipo==='unidad'?body.stock||0:0);
  const cantidad=D.quantity(comprados);let stock=D.round(cantidad*factor,1000n)+abiertos.reduce((a,v)=>a+D.quantity(v),0n);
  if(!decimal&&stock%1000n)throw new Error('El inventario de unidades indivisibles debe ser entero.');
  const costo=body.costoCompra!==undefined?D.round(D.cost(body.costoCompra)*1000n,factor):D.cost(body.costo||0);
  // Los códigos que siguen a nombre de productos eliminados se liberan antes de crear.
  await liberarCodigosDeEliminados(tenant,[body.codigo,body.codigoEnvase,...(Array.isArray(body.presentaciones)?body.presentaciones.map(r=>r?.codigo):[])],transaction);
  const producto=await Producto.create({...descripcion.validar(body),forrajeriaId:tenant,nombre:String(body.nombre).trim(),descripcion:String(body.descripcion||'').trim(),codigo:body.codigo?.trim()||null,marca:body.marca||'',categoria:body.categoria||'General',proveedorId:body.proveedorId||null,unidadVenta:unidad,unidadBase:unidad,tipoComercial:tipo,controlEnvases:!!control,permiteDecimal:!!decimal,costo:D.fixed(costo,4),precioVenta:D.fixed(D.money(body.precioVenta||0),2),stock:D.fixed(stock),stockMinimo:D.fixed(D.quantity(body.stockMinimo||0)),modoCalculoPrecio:body.modoCalculoPrecio||'manual',porcentajeGanancia:body.porcentajeGanancia??30},{transaction});
  await presentaciones(producto,{...body,tipoComercial:tipo},transaction);
  if(control)await inv.crearEnvases(producto,D.fixed(factor),Number(cantidad)/1000,abiertos,transaction);
  if(stock)await inv.movimiento(producto,user,{tipo:'ingreso',cantidad:producto.stock,stockAnterior:0,stockNuevo:producto.stock,motivo:'Inventario inicial',costoIngreso:producto.costo,costoPromedioAnterior:0,costoPromedioNuevo:producto.costo},transaction);
  await HistorialPrecio.create({forrajeriaId:tenant,productoId:producto.id,usuarioId:user,tipoCambio:'ambos',costoAnterior:0,costoNuevo:producto.costo,precioVentaAnterior:0,precioVentaNuevo:producto.precioVenta,motivo:'Alta de producto con presentaciones'},{transaction});
  return producto;
};return transactionExterna?ejecutar(transactionExterna):db.transaction(ejecutar);}
async function asegurarBase(producto,transaction){
  const [p]=await PresentacionProducto.findOrCreate({where:{forrajeriaId:producto.forrajeriaId,productoId:producto.id,esBase:true},defaults:{nombre:producto.unidadBase||producto.unidadVenta,factor:1,precioVenta:producto.precioVenta,permiteDecimal:producto.permiteDecimal},transaction});return p;
}
async function listar(tenant,rol,opciones={}){
  return db.transaction(async transaction=>{
  await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
  const where={...opciones.where,forrajeriaId:tenant,activo:true};
  let total, paginas, pagina;
  if(opciones.pagina) {
    total=await Producto.count({where,transaction});
    paginas=Math.max(1,Math.ceil(total/10)); pagina=Math.min(opciones.pagina,paginas);
  }
  const rows=await Producto.findAll({where,include:[{model:PresentacionProducto,as:'presentaciones',separate:true,order:[['id','ASC']],include:[{model:CodigoProducto,as:'codigos'}]}],order:[['nombre','ASC'],['id','ASC']],...(pagina?{limit:10,offset:(pagina-1)*10}:{}),transaction});
  const result=[];
  for(const row of rows){const p=row.toJSON();p.nombreVisual=descripcion.nombreVisual(p);p.unidadBase ||= p.unidadVenta;p.inventario=await inv.resumen(row,transaction);for(const pr of p.presentaciones)if(pr.esBase)pr.precioVenta=p.precioVenta;if(['dueño','superadmin'].includes(rol))p.presentacionesInactivas=p.presentaciones.filter(pr=>!pr.activo);p.presentaciones=p.presentaciones.filter(pr=>pr.activo);if(rol==='vendedor')precios.ocultarConfiguracion(p);result.push(p);}
  if(!pagina) return result;
  const filtros={};
  for(const campo of ['categoria','marca']) {
    const valores=await Producto.findAll({attributes:[campo],where:{forrajeriaId:tenant,activo:true},group:[campo],order:[[campo,'ASC']],raw:true,transaction});
    filtros[campo==='categoria'?'categorias':'marcas']=valores.map(p=>p[campo]).filter(Boolean);
  }
  return {productos:result,total,paginas,pagina,porPagina:10,filtros};
  });
}
async function ajustar(tenant,user,id,body,transactionExterna,opcionesInternas={}){const ejecutar=async transaction=>{
  await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
  const p=await Producto.findOne({where:{id,forrajeriaId:tenant},transaction,lock:transaction.LOCK.UPDATE});if(!p)throw new Error('Producto no encontrado.');
  const before=D.quantity(p.stock),tipo=body.tipo||'ajuste';if(!['ajuste','ingreso','egreso'].includes(tipo))throw new Error('Tipo inválido.');
  let qty=D.quantity(body.cantidad??0),next,costBefore=p.costo;
  if(tipo!=='ajuste'&&qty<=0n)throw new Error('El movimiento debe tener una cantidad mayor que cero.');
  let presentacion=null;
  if(body.presentacionId){presentacion=await PresentacionProducto.findOne({where:{id:body.presentacionId,forrajeriaId:tenant,productoId:p.id,activo:true},transaction});if(!presentacion)throw new Error('Presentación ajena.');if(!presentacion.permiteDecimal&&D.quantity(body.cantidad)%1000n)throw new Error('La presentación exige cantidades enteras.');qty=D.multiply(body.cantidad,presentacion.factor);}
  if(!p.permiteDecimal&&qty%1000n)throw new Error('Las unidades deben ser enteras.');
  if(tipo==='ingreso')next=before+qty;else if(tipo==='egreso'){if(qty>before)throw new Error('Stock insuficiente.');next=before-qty;}else next=qty;
  if(p.controlEnvases){
    if(tipo==='ajuste'){
      if(!String(body.motivo||'').trim()||!body.capacidadEnvase||body.envasesCerrados===undefined||!Array.isArray(body.envasesAbiertos))throw new Error('Indicá motivo, envases cerrados y contenido de los abiertos.');
      const physical=D.multiply(body.envasesCerrados,body.capacidadEnvase)+body.envasesAbiertos.reduce((a,q)=>a+D.quantity(q),0n);
      next=physical;qty=physical;
      await require('../models').EnvaseInventario.update({restante:0,estado:'vacio'},{where:{forrajeriaId:tenant,productoId:p.id},transaction});
      await inv.crearEnvases(p,body.capacidadEnvase,Number(body.envasesCerrados),body.envasesAbiertos,transaction);
    }else if(tipo==='ingreso'){
      if(!presentacion?.requiereCerrado)throw new Error('Ingresá envases cerrados seleccionando su presentación; para contenido abierto usá ajuste físico.');
      await inv.crearEnvases(p,presentacion.factor,Number(body.cantidad),[],transaction);
    }else{
      if(!presentacion)presentacion=await asegurarBase(p,transaction);
      const out=await inv.descontar(p,presentacion,body.cantidad,transaction);next=D.quantity(out.stockNuevo);
    }
  }
  if(tipo==='ingreso'&&body.costoCompra!==undefined){
    const baseCost=presentacion?D.round(D.cost(body.costoCompra)*1000n,D.quantity(presentacion.factor)):D.cost(body.costoCompra);
    const nuevo=next?D.round(D.cost(p.costo)*before+baseCost*qty,next):baseCost;p.costo=D.fixed(nuevo,4);
  }
  p.stock=D.fixed(next);await p.save({transaction,hooks:false});
  const movimiento=await inv.movimiento(p,user,{tipo,cantidad:D.fixed(qty),stockAnterior:D.fixed(before),stockNuevo:p.stock,motivo:body.motivo||'Movimiento de inventario',presentacionId:presentacion?.id||null,costoIngreso:body.costoCompra??null,costoPromedioAnterior:costBefore,costoPromedioNuevo:p.costo},transaction);
  if(String(costBefore)!==String(p.costo))await HistorialPrecio.create({forrajeriaId:tenant,productoId:p.id,usuarioId:user,tipoCambio:'costo',costoAnterior:costBefore,costoNuevo:p.costo,precioVentaAnterior:p.precioVenta,precioVentaNuevo:p.precioVenta,motivo:'Costo promedio ponderado por recepción'},{transaction});
  if(opcionesInternas.devolverMovimiento){return {producto:p,movimiento};}
  return p;
};return transactionExterna?ejecutar(transactionExterna):db.transaction(ejecutar);}
module.exports={crear,listar,ajustar,presentaciones,asegurarBase,registrarCodigo,liberarCodigosDeEliminados};
