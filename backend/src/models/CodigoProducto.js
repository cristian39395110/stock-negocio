const {DataTypes}=require('sequelize');const db=require('../config/database');
module.exports=db.define('CodigoProducto',{
  id:{type:DataTypes.INTEGER,primaryKey:true,autoIncrement:true},forrajeriaId:{type:DataTypes.INTEGER,allowNull:false},productoId:{type:DataTypes.INTEGER,allowNull:false},presentacionId:{type:DataTypes.INTEGER,allowNull:false},codigo:{type:DataTypes.STRING(100),allowNull:false}
},{tableName:'codigos_producto',indexes:[{unique:true,fields:['forrajeriaId','codigo']}]});
