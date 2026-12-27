const service=require('../services/ventaComercialService');
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(e.status||400).json({ok:false,mensaje:e.message,...(e.codigo?{codigo:e.codigo}:{})});}};
exports.crear=wrap(async(req,res)=>{const v=await service.crear(req.forrajeriaId,req.usuario,req.body);const safe=req.usuario.rol==='vendedor'?{id:v.id,numeroVenta:v.numeroVenta,total:v.total,estado:v.estado}:v;res.status(201).json({ok:true,mensaje:'Venta registrada.',venta:safe});});
exports.simular=wrap(async(req,res)=>res.json({ok:true,cotizacion:await service.simular(req.forrajeriaId,req.usuario,req.body)}));
exports.anular=wrap(async(req,res)=>res.json({ok:true,mensaje:'Venta anulada y stock devuelto.',venta:await service.anular(req.forrajeriaId,req.usuario,req.params.id,req.body)}));
