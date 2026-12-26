// Carga diferida: estos modelos NO se importan desde models/index ni desde server.
// Su sync está prohibido incluso si alguien los registra antes del arranque.
const {DataTypes:T}=require('sequelize');
const db=require('../config/database');
let cache;
function modelos(){
  if(cache)return cache;
  const id={type:T.INTEGER,primaryKey:true,autoIncrement:true};
  const entero=(nullable=false)=>({type:T.INTEGER,allowNull:nullable});
  const texto=(n,nullable=true)=>({type:T.STRING(n),allowNull:nullable});
  function define(name,tableName,attributes,indexes){
    const m=db.define(name,attributes,{tableName,indexes});
    m.sync=async()=>{throw new Error('Remitos IA requiere migración explícita autorizada.');};
    for(const [k,a] of Object.entries(m.rawAttributes))if(a.type.key==='JSON')m.rawAttributes[k].get=function(){const v=this.getDataValue(k);return typeof v==='string'?JSON.parse(v):v;};
    m.refreshAttributes();return m;
  }
  const Remito=define('RemitoIA','remitos_ia',{
    id,forrajeriaId:entero(),usuarioId:entero(),proveedorId:entero(true),estado:{...texto(24,false),defaultValue:'analizado'},
    claveIdempotencia:texto(36,false),hashImagenes:texto(64,false),tipoComprobante:texto(30),numeroComprobante:texto(120),fechaComprobante:{type:T.DATEONLY,allowNull:true},totalComprobante:{type:T.DECIMAL(14,2),allowNull:true},
    claveComprobanteConfirmado:texto(64),datosDocumento:{type:T.JSON},versionRevision:{type:T.INTEGER.UNSIGNED,allowNull:false,defaultValue:1},confirmadoPorUsuarioId:entero(true),confirmadoEn:{type:T.DATE}
  },[{unique:true,fields:['forrajeriaId','claveIdempotencia']},{unique:true,fields:['forrajeriaId','claveComprobanteConfirmado']}]);
  const Detalle=define('RemitoIADetalle','remitos_ia_detalle',{
    id,forrajeriaId:entero(),remitoId:entero(),filaNumero:{type:T.INTEGER.UNSIGNED,allowNull:false},productoId:entero(true),presentacionId:entero(true),stockMovimientoId:entero(true),
    descripcionOriginal:{type:T.TEXT,allowNull:false},datosExtraidos:{type:T.JSON,allowNull:false},revision:{type:T.JSON},cantidad:{type:T.DECIMAL(14,3)},costoCompra:{type:T.DECIMAL(14,4)},estadoRevision:{...texto(32,false),defaultValue:'pendiente_revision'},excluido:{type:T.BOOLEAN,allowNull:false,defaultValue:false}
  },[{unique:true,fields:['remitoId','filaNumero']},{unique:true,fields:['stockMovimientoId']}]);
  const Asociacion=define('AsociacionProductoProveedor','asociaciones_producto_proveedor',{
    id,forrajeriaId:entero(),proveedorId:entero(),productoId:entero(),presentacionId:entero(),confirmadoPorUsuarioId:entero(),descripcionOriginal:{type:T.TEXT,allowNull:false},codigoProveedor:texto(100),evidencia:{type:T.JSON,allowNull:false},claveAsociacion:texto(64,false)
  },[{unique:true,fields:['forrajeriaId','proveedorId','claveAsociacion']}]);
  Remito.hasMany(Detalle,{foreignKey:'remitoId',as:'detalles',constraints:false});Detalle.belongsTo(Remito,{foreignKey:'remitoId',as:'remito',constraints:false});
  const base=require('./index');
  Remito.belongsTo(base.Forrajeria,{foreignKey:'forrajeriaId',as:'negocio',constraints:false});
  Remito.belongsTo(base.Proveedor,{foreignKey:'proveedorId',as:'proveedor',constraints:false});
  Remito.belongsTo(base.Usuario,{foreignKey:'usuarioId',as:'creador',constraints:false});
  Remito.belongsTo(base.Usuario,{foreignKey:'confirmadoPorUsuarioId',as:'confirmante',constraints:false});
  for(const m of [Detalle,Asociacion]){
    m.belongsTo(base.Producto,{foreignKey:'productoId',as:'producto',constraints:false});
    m.belongsTo(base.PresentacionProducto,{foreignKey:'presentacionId',as:'presentacion',constraints:false});
    m.belongsTo(base.Forrajeria,{foreignKey:'forrajeriaId',as:'negocio',constraints:false});
  }
  Detalle.belongsTo(base.StockMovimiento,{foreignKey:'stockMovimientoId',as:'movimiento',constraints:false});
  Asociacion.belongsTo(base.Proveedor,{foreignKey:'proveedorId',as:'proveedor',constraints:false});
  Asociacion.belongsTo(base.Usuario,{foreignKey:'confirmadoPorUsuarioId',as:'confirmante',constraints:false});
  cache={Remito,Detalle,Asociacion};return cache;
}
module.exports=modelos;
