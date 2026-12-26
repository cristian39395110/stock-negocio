const service=require('../services/reporteComercialService');
const {resolverPeriodo}=require('../services/periodoReportesService');
const handler=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(400).json({ok:false,mensaje:e.message});}};

exports.comercial=handler(async(req,res)=>res.json({ok:true,...await service.comercial(req.forrajeriaId,req.query)}));
exports.detalleVenta=handler(async(req,res)=>{
  const venta=await service.detalleVenta(req.forrajeriaId,req.params.id);
  if(!venta)return res.status(404).json({ok:false,mensaje:'Venta no encontrada.'});
  res.json({ok:true,venta});
});

// Compatibilidad con las rutas anteriores; comparten el c?lculo hist?rico SQL.
// Sin filtro expl?cito conservan la consulta del historial hasta el d?a actual.
function consultaAnterior(req){
  if(req.query.periodo)return req.query;
  const hoy=resolverPeriodo(req.forrajeriaId,{zonaHoraria:req.query.zonaHoraria});
  return {...req.query,periodo:'personalizado',desde:req.query.desde || '1900-01-01',hasta:req.query.hasta || hoy.hasta};
}
exports.obtenerResumenGanancias=handler(async(req,res)=>{
  const reporte=await service.comercial(req.forrajeriaId,consultaAnterior(req));
  res.json({ok:true,periodo:reporte.periodo,conciliacion:reporte.conciliacion,resumen:{...reporte.resumen,totalVentasCount:reporte.resumen.cantidadVentas,gananciaTotal:reporte.resumen.gananciaBruta}});
});
exports.productosMasVendidos=handler(async(req,res)=>{
  const reporte=await service.comercial(req.forrajeriaId,consultaAnterior(req));
  res.json({ok:true,periodo:reporte.periodo,ranking:reporte.productos.slice(0,10).map(p=>({...p,totalCantidad:p.cantidadPresentaciones,totalFacturado:p.totalVendido}))});
});
