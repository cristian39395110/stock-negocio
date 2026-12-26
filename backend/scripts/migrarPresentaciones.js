require('dotenv').config();
const db=require('../src/config/database');const models=require('../src/models');
async function migrate(){
  const qi=db.getQueryInterface();
  // Solo columnas y tablas nuevas; nunca sync alter, DROP ni reinterpretación del stock.
  for(const name of ['Producto','DetalleVenta','StockMovimiento','Promocion','PlantillaImportacion','ImportacionDetalle','HistorialPrecio']){
    const model=models[name],columns=await qi.describeTable(model.getTableName());
    for(const [field,attribute] of Object.entries(model.rawAttributes))if(!columns[field])await qi.addColumn(model.getTableName(),field,attribute);
  }
  for(const name of ['PresentacionProducto','CodigoProducto','EnvaseInventario'])await models[name].sync();
  await db.transaction(async transaction=>{
    const products=await models.Producto.findAll({transaction,lock:transaction.LOCK.UPDATE});
    for(const p of products){
      const [base]=await models.PresentacionProducto.findOrCreate({where:{forrajeriaId:p.forrajeriaId,productoId:p.id,esBase:true},defaults:{nombre:p.unidadVenta,factor:1,precioVenta:p.precioVenta,permiteDecimal:p.permiteDecimal},transaction});
      if(p.codigo)await models.CodigoProducto.findOrCreate({where:{forrajeriaId:p.forrajeriaId,codigo:p.codigo},defaults:{productoId:p.id,presentacionId:base.id},transaction});
      if(!p.unidadBase)await p.update({unidadBase:p.unidadVenta},{transaction,hooks:false,silent:true});
    }
  });
  console.log('Migración de presentaciones aplicada sin borrar datos.');
}
if(require.main===module)migrate().then(()=>db.close()).catch(async e=>{console.error(e.message);await db.close();process.exitCode=1;});
module.exports=migrate;
