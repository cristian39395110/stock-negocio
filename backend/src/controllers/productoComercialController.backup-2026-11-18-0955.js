const precios=require('../services/precioPresentacionService');
const service=require('../services/productoComercialService');
const db=require('../config/database');
const descripcion=require('../services/productoDescripcionService');
const {Producto,PresentacionProducto,CodigoProducto,HistorialPrecio,Forrajeria}=require('../models');
const D=require('../services/cantidadesService');
const {validarAsociacion}=require('../services/proveedorService');
const {opcionesConsulta}=require('../services/consultaProductosService');
const safe=(p,rol)=>{p=p.toJSON?p.toJSON():p;p.nombreVisual=descripcion.nombreVisual(p);if(rol==='vendedor')precios.ocultarConfiguracion(p);return p;};
const handler=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(400).json({ok:false,mensaje:e.name==='SequelizeUniqueConstraintError'?'Código de barras ya utilizado en este negocio.':e.message});}};
exports.listar=handler(async(req,res)=>{
  const opciones=await opcionesConsulta(req.forrajeriaId,req.query);
  const resultado=await service.listar(req.forrajeriaId,req.usuario.rol,opciones);
  res.json(opciones.pagina?{ok:true,...resultado}:{ok:true,total:resultado.length,productos:resultado});
});
exports.obtener=handler(async(req,res)=>{if(!/^[1-9]\d*$/.test(req.params.id))throw new Error('Producto inválido.');const [p]=await service.listar(req.forrajeriaId,req.usuario.rol,{where:{id:req.params.id}});if(!p)return res.status(404).json({ok:false,mensaje:'Producto no encontrado.'});res.json({ok:true,producto:p});});
exports.eliminar=handler(async(req,res)=>{
  await db.transaction(async transaction=>{
    await Forrajeria.findByPk(req.forrajeriaId,{transaction,lock:transaction.LOCK.UPDATE});
    const p=await Producto.findOne({where:{id:req.params.id,forrajeriaId:req.forrajeriaId,activo:true},transaction,lock:transaction.LOCK.UPDATE});
    if(!p)throw new Error('Producto no encontrado.');
    // Se oculta (el historial de ventas y stock se conserva) y se liberan sus códigos de barras
    // para poder cargarlos de nuevo en otro producto.
    await CodigoProducto.destroy({where:{forrajeriaId:req.forrajeriaId,productoId:p.id},transaction});
    await p.update({activo:false,codigo:null},{transaction,hooks:false});
  });res.json({ok:true,mensaje:'Producto eliminado. Su código de barras quedó libre para usarlo de nuevo.'});
});
exports.crear=handler(async(req,res)=>{const p=await service.crear(req.forrajeriaId,req.usuario.id,req.body);res.status(201).json({ok:true,mensaje:'Producto y presentaciones creados.',producto:safe(p,req.usuario.rol)});});
exports.ajustar=handler(async(req,res)=>{const p=await service.ajustar(req.forrajeriaId,req.usuario.id,req.params.id,req.body);res.json({ok:true,mensaje:'Inventario actualizado.',producto:safe(p,req.usuario.rol)});});
exports.actualizar=handler(async(req,res)=>{
  const p=await db.transaction(async transaction=>{
    await Forrajeria.findByPk(req.forrajeriaId,{transaction,lock:transaction.LOCK.UPDATE});
    const p=await Producto.findOne({where:{id:req.params.id,forrajeriaId:req.forrajeriaId},transaction,lock:transaction.LOCK.UPDATE});if(!p)throw new Error('Producto no encontrado.');
    const b=req.body,oldCost=p.costo,oldPrice=p.precioVenta;
    if(b.controlEnvases!==undefined&&!!b.controlEnvases!==p.controlEnvases)throw new Error('No se puede cambiar la modalidad de un inventario existente.');
    Object.assign(p,descripcion.validar(b,p.toJSON()));
    if(b.unidadBase&&b.unidadBase!==(p.unidadBase||p.unidadVenta))throw new Error('No se puede reinterpretar la unidad de un inventario existente. Creá un producto nuevo o mantené la unidad actual.');
    const proveedorId=b.proveedorId!==undefined?await validarAsociacion(req.forrajeriaId,b.proveedorId,transaction):p.proveedorId;
    for(const key of ['nombre','marca','categoria','descripcion'])if(b[key]!==undefined)p[key]=String(b[key]).trim();
    if(!p.nombre)throw new Error('Nombre obligatorio.');
    p.proveedorId=proveedorId;
    if(b.costo!==undefined)p.costo=D.fixed(D.cost(b.costo),4);
    if(b.precioVenta!==undefined){p.precioVenta=D.fixed(D.money(b.precioVenta),2);p.modoCalculoPrecio='manual';}
    if(b.stockMinimo!==undefined)p.stockMinimo=D.fixed(D.quantity(b.stockMinimo));
    const base=await service.asegurarBase(p,transaction);
    if(b.codigo!==undefined){await CodigoProducto.destroy({where:{forrajeriaId:req.forrajeriaId,presentacionId:base.id},transaction});p.codigo=String(b.codigo||'').trim()||null;await service.registrarCodigo(p,base,p.codigo,transaction);}
    if(b.presentaciones){
      if(!Array.isArray(b.presentaciones)||b.presentaciones.length>30)throw new Error('Presentaciones inválidas.');
      for(const row of b.presentaciones){
        if(row.activo!==undefined&&typeof row.activo!=='boolean')throw new Error('Estado de presentación inválido.');
        if(!row.id){
          const factor=D.quantity(row.factor);if(!factor||(!p.permiteDecimal&&factor%1000n)||!String(row.nombre||'').trim())throw new Error('Presentación nueva inválida.');
          if(row.requiereCerrado&&(!p.controlEnvases||row.permiteDecimal))throw new Error('Esta presentación no admite control de envase cerrado.');
          const pr=await PresentacionProducto.create({forrajeriaId:req.forrajeriaId,productoId:p.id,nombre:row.nombre,factor:D.fixed(factor),precioVenta:D.fixed(D.money(row.precioVenta),2),...precios.configurar(row),permiteDecimal:!!row.permiteDecimal,requiereCerrado:!!row.requiereCerrado,esBase:false,activo:row.activo!==false},{transaction});
          await service.registrarCodigo(p,pr,row.codigo,transaction);continue;
        }
        const pr=await PresentacionProducto.findOne({where:{id:row.id,productoId:p.id,forrajeriaId:req.forrajeriaId},transaction});if(!pr)throw new Error('Presentación ajena.');
        const anteriorPresentacion=pr.precioVenta;
        Object.assign(pr,precios.configurar(row,pr));
        if(row.factor!==undefined&&D.quantity(row.factor)!==D.quantity(pr.factor))throw new Error('El factor de una presentación existente no se cambia para preservar el inventario.');
        if(row.precioVenta!==undefined)pr.precioVenta=D.fixed(D.money(row.precioVenta),2);
        if(row.nombre)pr.nombre=row.nombre;
        if(row.activo!==undefined)pr.activo=row.activo;
        await pr.save({transaction});
        if(Number(anteriorPresentacion)!==Number(pr.precioVenta))await HistorialPrecio.create({forrajeriaId:req.forrajeriaId,productoId:p.id,usuarioId:req.usuario.id,presentacionId:pr.id,tipoCambio:'precio_venta',costoAnterior:p.costo,costoNuevo:p.costo,precioVentaAnterior:p.precioVenta,precioVentaNuevo:p.precioVenta,precioPresentacionAnterior:anteriorPresentacion,precioPresentacionNuevo:pr.precioVenta,motivo:'Edición de presentación'},{transaction});
        if(pr.esBase)p.precioVenta=pr.precioVenta;
        if(row.codigo!==undefined){await CodigoProducto.destroy({where:{forrajeriaId:req.forrajeriaId,presentacionId:pr.id},transaction});await service.registrarCodigo(p,pr,row.codigo,transaction);if(pr.esBase)p.codigo=row.codigo||null;}
      }
      if(!await PresentacionProducto.count({where:{productoId:p.id,forrajeriaId:req.forrajeriaId,activo:true},transaction}))throw new Error('Activá al menos una presentación de venta.');
    }
    await p.save({transaction,hooks:false});
    if(oldCost!==p.costo||oldPrice!==p.precioVenta)await HistorialPrecio.create({forrajeriaId:req.forrajeriaId,productoId:p.id,usuarioId:req.usuario.id,tipoCambio:'ambos',costoAnterior:oldCost,costoNuevo:p.costo,precioVentaAnterior:oldPrice,precioVentaNuevo:p.precioVenta,motivo:'Edición del catálogo'},{transaction});
    return p;
  });res.json({ok:true,mensaje:'Producto actualizado.',producto:safe(p,req.usuario.rol)});
});
