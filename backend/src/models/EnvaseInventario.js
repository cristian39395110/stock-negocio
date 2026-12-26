const {DataTypes}=require('sequelize');const db=require('../config/database');
module.exports=db.define('EnvaseInventario',{
  id:{type:DataTypes.INTEGER,primaryKey:true,autoIncrement:true},forrajeriaId:{type:DataTypes.INTEGER,allowNull:false},productoId:{type:DataTypes.INTEGER,allowNull:false},
  capacidad:{type:DataTypes.DECIMAL(14,3),allowNull:false},restante:{type:DataTypes.DECIMAL(14,3),allowNull:false},estado:{type:DataTypes.ENUM('cerrado','abierto','vacio'),allowNull:false}
},{tableName:'envases_inventario',indexes:[{fields:['forrajeriaId','productoId','estado']}]});
