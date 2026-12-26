const db=require('../config/database');
const {QueryTypes,Transaction}=require('sequelize');
const {resolverPeriodo,expresionDia,utcSQL,fechaValida}=require('./periodoReportesService');

const centavos=valor=>{
  const s=String(valor || 0),neg=s.startsWith('-'),[entero,decimal='']=(neg?s.slice(1):s).split('.');
  return (neg?-1n:1n)*(BigInt(entero)*100n+BigInt(decimal.padEnd(2,'0').slice(0,2)));
};
function fijo(n){const neg=n<0n;if(neg)n=-n;const s=n.toString().padStart(3,'0');return (neg?'-':'')+s.slice(0,-2)+'.'+s.slice(-2);}
function dividir(n,d){if(d<0n){n=-n;d=-d;}return n<0n?-((-n+d/2n)/d):(n+d/2n)/d;}
function metricas(fila) {
  const venta=centavos(fila.totalVendido),confiable=Number(fila.sinCosto || 0)===0;
  const costo=confiable?centavos(fila.totalCosto):null,ganancia=costo===null?null:venta-costo;
  return {...fila,totalVendido:fijo(venta),totalCosto:costo===null?null:fijo(costo),gananciaBruta:ganancia===null?null:fijo(ganancia),
    margenPorcentual:ganancia!==null && venta!==0n?fijo(dividir(ganancia*10000n,venta)):null,costoHistoricoConfiable:confiable};
}
function validarTenant(tenant){if(!Number.isSafeInteger(tenant)||tenant<=0)throw new Error('Seleccioná un comercio válido.');}

// Sólo snapshots de ventas y detalles; nunca se une al catálogo actual.
function baseVentas(condicion) {
  return `SELECT v.*, COALESCE(a.lineas,0) AS lineas,
    CASE WHEN a.lineas>0 AND a.sinCosto=0 AND v.totalCosto IS NOT NULL AND v.totalCosto>=0 AND v.totalCosto=a.costo AND v.total=a.importe THEN 1 ELSE 0 END AS costoConfiable,
    CASE WHEN a.lineas IS NULL OR v.total<>a.importe THEN 1 ELSE 0 END AS descuadrada
    FROM ventas v LEFT JOIN (
      SELECT d.ventaId,COUNT(*) AS lineas,SUM(d.totalCosto) AS costo,SUM(d.totalVenta) AS importe,
      SUM(CASE WHEN d.totalCosto IS NULL OR d.totalCosto<0 OR (d.totalCosto=0 AND d.nombrePresentacion IS NULL AND d.cantidadBase IS NULL) THEN 1 ELSE 0 END) AS sinCosto
      FROM detalles_venta d JOIN ventas vf ON vf.id=d.ventaId AND vf.forrajeriaId=d.forrajeriaId
      WHERE d.forrajeriaId=:tenant AND ${condicion.replaceAll('v.','vf.')} GROUP BY d.ventaId
    ) a ON a.ventaId=v.id WHERE v.forrajeriaId=:tenant AND ${condicion}`;
}
const agregados=`COUNT(*) AS cantidadVentas,COALESCE(SUM(v.total),0) AS totalVendido,COALESCE(SUM(v.totalCosto),0) AS totalCosto,SUM(1-v.costoConfiable) AS sinCosto`;
async function comercial(tenant,query={}) {
  validarTenant(tenant);
  const periodo=resolverPeriodo(tenant,query),replacements={tenant,inicio:utcSQL(periodo.inicio),fin:utcSQL(periodo.fin)};
  const paginaSolicitada=query.pagina===undefined?1:Number(query.pagina);
  if(query.pagina!==undefined && (typeof query.pagina!=='string'||!/^[1-9]\d*$/.test(query.pagina)||!Number.isSafeInteger(paginaSolicitada)||paginaSolicitada>1000000))throw new Error('Página inválida.');
  const dia=query.dia || '';
  if(dia && (!fechaValida(dia)||dia<periodo.desde||dia>periodo.hasta))throw new Error('El día seleccionado no pertenece al período.');
  const condicion='v.createdAt >= :inicio AND v.createdAt < :fin',base=baseVentas(condicion),fecha=expresionDia(periodo,replacements);
  return db.transaction({isolationLevel:Transaction.ISOLATION_LEVELS.REPEATABLE_READ},async transaction=>{
    const sql=(s,extras={})=>db.query(s,{replacements:{...replacements,...extras},type:QueryTypes.SELECT,transaction});
    const [totales]=await sql(`SELECT ${agregados},COALESCE(SUM(v.descuadrada),0) AS ventasDescuadradas FROM (${base}) v WHERE v.estado='confirmada'`);
    const resumen=metricas(totales);resumen.cantidadVentas=Number(resumen.cantidadVentas);resumen.sinCosto=Number(resumen.sinCosto || 0);
    resumen.ticketPromedio=resumen.cantidadVentas?fijo(dividir(centavos(resumen.totalVendido),BigInt(resumen.cantidadVentas))):'0.00';
    const diarios=await sql(`SELECT ${fecha} AS fecha,${agregados} FROM (${base}) v WHERE v.estado='confirmada' GROUP BY fecha ORDER BY fecha`);
    const productos=await sql(`SELECT d.productoId,d.nombreProducto,d.presentacionId,d.nombrePresentacion,d.factorConversion,d.unidadVenta AS unidadBase,d.precioUnitario,
      SUM(d.cantidad) AS cantidadPresentaciones,CASE WHEN COUNT(d.cantidadBase)=COUNT(*) THEN SUM(d.cantidadBase) ELSE NULL END AS cantidadBase,
      SUM(d.totalVenta) AS totalVendido,SUM(d.totalCosto) AS totalCosto,SUM(1-v.costoConfiable) AS sinCosto
      FROM detalles_venta d JOIN (${base}) v ON v.id=d.ventaId AND v.forrajeriaId=d.forrajeriaId
      WHERE d.forrajeriaId=:tenant AND v.estado='confirmada'
      GROUP BY d.productoId,d.nombreProducto,d.presentacionId,d.nombrePresentacion,d.factorConversion,d.unidadVenta,d.precioUnitario
      ORDER BY totalVendido DESC,d.productoId,d.presentacionId`);
    const [conteo]=await sql(`SELECT COUNT(*) AS total,COALESCE(SUM(v.estado='anulada'),0) AS anuladas FROM (${base}) v`);
    const filtroDia=dia?` AND ${fecha}=:dia`:'';
    const [cantidad]=await sql(`SELECT COUNT(*) AS total FROM (${base}) v WHERE 1=1${filtroDia}`,{dia});
    const total=Number(cantidad.total),paginas=Math.max(1,Math.ceil(total/10)),pagina=Math.min(paginaSolicitada,paginas);
    const ventas=await sql(`SELECT v.id,v.numeroVenta,v.createdAt,v.usuarioId,COALESCE(u.nombre,CONCAT('Vendedor #',v.usuarioId)) AS vendedor,v.medioPago,v.total AS totalVendido,v.totalCosto,1-v.costoConfiable AS sinCosto,v.estado
      FROM (${base}) v LEFT JOIN usuarios u ON u.id=v.usuarioId AND u.forrajeriaId=v.forrajeriaId
      WHERE 1=1${filtroDia} ORDER BY v.createdAt DESC,v.id DESC LIMIT 10 OFFSET :offset`,{dia,offset:(pagina-1)*10});
    const detalleProductos=productos.map(metricas);
    const totalProductos=detalleProductos.reduce((s,p)=>s+centavos(p.totalVendido),0n);
    return {periodo:{nombre:periodo.nombre,zonaHoraria:periodo.zonaHoraria,desde:periodo.desde,hasta:periodo.hasta,inicio:periodo.inicio,finExclusivo:periodo.fin},resumen,
      diarios:diarios.map(d=>({...metricas(d),cantidadVentas:Number(d.cantidadVentas)})),productos:detalleProductos,
      ventas:{registros:ventas.map(metricas),total,pagina,paginas,porPagina:10,dia},
      conciliacion:{totalProductos:fijo(totalProductos),diferenciaIngresos:fijo(centavos(resumen.totalVendido)-totalProductos),ventasDescuadradas:Number(totales.ventasDescuadradas || 0),ventasSinCosto:resumen.sinCosto,ventasAnuladas:Number(conteo.anuladas),historialTotal:Number(conteo.total)}};
  });
}
async function detalleVenta(tenant,id) {
  validarTenant(tenant);if(typeof id!=='string'||!/^[1-9]\d*$/.test(id)||!Number.isSafeInteger(Number(id)))throw new Error('Venta inválida.');
  return db.transaction({isolationLevel:Transaction.ISOLATION_LEVELS.REPEATABLE_READ},async transaction=>{
    const replacements={tenant,id},opciones={replacements,type:QueryTypes.SELECT,transaction};
    const [venta]=await db.query(`SELECT v.*,1-v.costoConfiable AS sinCosto,v.total AS totalVendido,COALESCE(u.nombre,CONCAT('Vendedor #',v.usuarioId)) AS vendedor FROM (${baseVentas('v.id=:id')}) v LEFT JOIN usuarios u ON u.id=v.usuarioId AND u.forrajeriaId=v.forrajeriaId`,opciones);
    if(!venta)return null;
    const detalles=await db.query('SELECT * FROM detalles_venta WHERE forrajeriaId=:tenant AND ventaId=:id ORDER BY id',opciones);
    return {...metricas(venta),detalles:detalles.map(d=>{
      const [entero,decimal='']=String(d.cantidad).split('.');
      const miles=BigInt(entero)*1000n+BigInt(decimal.padEnd(3,'0').slice(0,3));
      const bruto=dividir(centavos(d.precioUnitario)*miles,1000n);
      return {...d,...metricas({totalVendido:d.totalVenta,totalCosto:d.totalCosto,sinCosto:venta.sinCosto}),subtotalHistorico:fijo(bruto),descuentoTotal:fijo(bruto-centavos(d.totalVenta))};
    })};
  });
}
module.exports={comercial,detalleVenta,centavos,fijo};
