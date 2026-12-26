const {DataTypes}=require('sequelize');
const db=require('../config/database');
module.exports=db.define('PresentacionProducto',{
  id:{type:DataTypes.INTEGER,primaryKey:true,autoIncrement:true},forrajeriaId:{type:DataTypes.INTEGER,allowNull:false},productoId:{type:DataTypes.INTEGER,allowNull:false},
  nombre:{type:DataTypes.STRING(100),allowNull:false},factor:{type:DataTypes.DECIMAL(14,3),allowNull:false},precioVenta:{type:DataTypes.DECIMAL(14,2),allowNull:false},
  modoPrecio:{type:DataTypes.ENUM('manual','porcentaje'),allowNull:false,defaultValue:'manual'},
  porcentajeRecargo:{type:DataTypes.DECIMAL(10,2),allowNull:true},
  redondeoPrecio:{type:DataTypes.SMALLINT.UNSIGNED,allowNull:false,defaultValue:0},
  permiteDecimal:{type:DataTypes.BOOLEAN,allowNull:false,defaultValue:false},requiereCerrado:{type:DataTypes.BOOLEAN,allowNull:false,defaultValue:false},
  esBase:{type:DataTypes.BOOLEAN,allowNull:false,defaultValue:false},activo:{type:DataTypes.BOOLEAN,allowNull:false,defaultValue:true}
},{tableName:'presentaciones_producto',indexes:[{fields:['forrajeriaId','productoId']}]});
