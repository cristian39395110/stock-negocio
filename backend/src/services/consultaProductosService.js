const {Op,fn,col,where,literal}=require('sequelize');
const db=require('../config/database');
const {validarAsociacion}=require('./proveedorService');

async function opcionesConsulta(tenant,query) {
  if(query.pagina!==undefined && typeof query.pagina!=='string')throw new Error('Página inválida.');
  const pagina=query.pagina===undefined?null:Number(query.pagina);
  if(pagina!==null && (!/^[1-9]\d*$/.test(String(query.pagina)) || !Number.isSafeInteger(pagina) || pagina>1000000)) throw new Error('Página inválida.');
  const filtros={};
  for(const campo of ['categoria','marca','busqueda']) {
    if(query[campo]!==undefined && (typeof query[campo]!=='string' || query[campo].length>200)) throw new Error('Filtro inválido.');
  }
  for(const campo of ['categoria','marca']) if(query[campo]) filtros[campo]=query[campo];
  const proveedorId=await validarAsociacion(tenant,query.proveedorId);
  if(proveedorId!==null) filtros.proveedorId=proveedorId;
  if(query.bajoStock!==undefined && !['true','false'].includes(query.bajoStock)) throw new Error('Filtro de stock inválido.');
  const condiciones=[];
  if(query.bajoStock==='true') condiciones.push(where(col('Producto.stock'),Op.lte,col('Producto.stockMinimo')));
  if(query.busqueda?.trim()) {
    const conCodigosProveedor=await hayCodigosProveedor();
    // Cada palabra debe aparecer en algún dato del producto, en cualquier orden: "tornillo 8x1" encuentra
    // "Tornillo autoperforante 8 x 1". Los espacios y la coma decimal no importan ("8 x 1" = "8x1", "2,5" = "2.5").
    for(const palabra of palabrasBusqueda(query.busqueda)) {
      const texto=like(palabra),compacto=like(compactar(palabra));
      condiciones.push({[Op.or]:[
        where(fn('concat_ws',' ',...CAMPOS.map(c=>col(`Producto.${c}`))),{[Op.like]:texto}),
        literal(`REPLACE(REPLACE(CONCAT_WS('',${CAMPOS.map(c=>`Producto.${c}`).join(',')}),' ',''),',','.') LIKE ${db.escape(compacto)}`),
        literal(`EXISTS (SELECT 1 FROM codigos_producto cp JOIN presentaciones_producto pr ON pr.id=cp.presentacionId AND pr.activo=1 WHERE cp.productoId=Producto.id AND cp.forrajeriaId=${db.escape(tenant)} AND cp.codigo LIKE ${db.escape(texto)})`),
        ...(conCodigosProveedor?[literal(`EXISTS (SELECT 1 FROM asociaciones_producto_proveedor ap WHERE ap.productoId=Producto.id AND ap.forrajeriaId=${db.escape(tenant)} AND ap.codigoProveedor LIKE ${db.escape(texto)})`)]:[])
      ]});
    }
  }
  if(condiciones.length) filtros[Op.and]=condiciones;
  return {where:filtros,pagina};
}

const CAMPOS=['nombre','codigo','marca','categoria','contenidoFisico','unidadMedida','tipoEnvase'];
const like=t=>'%'+t.replace(/[\\%_]/g,'\\$&')+'%';
const compactar=t=>t.replace(/\s+/g,'').replace(/,/g,'.');

/** Palabras de la búsqueda; las medidas "8 x 1" quedan juntas ("8x1"). Hasta 8 palabras. */
function palabrasBusqueda(texto) {
  return String(texto).trim().toLowerCase()
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g,'$1x')
    .split(/\s+/).filter(Boolean).slice(0,8);
}

// La tabla de códigos de proveedor llega con los remitos con IA; sin ella la búsqueda funciona igual.
let tablaAsociaciones=null;
function hayCodigosProveedor() {
  tablaAsociaciones ||= db.query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='asociaciones_producto_proveedor'",{type:db.QueryTypes.SELECT})
    .then(filas=>filas.length>0).catch(()=>{tablaAsociaciones=null;return false;});
  return tablaAsociaciones;
}
module.exports={opcionesConsulta,palabrasBusqueda};
