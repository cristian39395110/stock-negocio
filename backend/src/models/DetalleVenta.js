const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const DetalleVenta = sequelize.define(
  "DetalleVenta",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    forrajeriaId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    ventaId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    productoId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    codigoProducto: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    presentacionId:{type:DataTypes.INTEGER,allowNull:true},
    nombrePresentacion:{type:DataTypes.STRING(100),allowNull:true},
    factorConversion:{type:DataTypes.DECIMAL(14,3),allowNull:true},
    cantidadBase:{type:DataTypes.DECIMAL(14,3),allowNull:true},
    promocionId:{type:DataTypes.INTEGER,allowNull:true},
    descuentoAplicado:{type:DataTypes.DECIMAL(14,2),allowNull:false,defaultValue:0},
    estadoDevolucion:{type:DataTypes.STRING(20),allowNull:true},
    nombreProducto: {
      type: DataTypes.STRING(200),
      allowNull: false
    },
    unidadVenta: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: "unidad"
    },
    cantidad: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false
    },
    costoUnitario: {
      type: DataTypes.DECIMAL(14, 4),
      allowNull: false,
      defaultValue: 0
    },
    precioUnitario: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false
    },
    totalCosto: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      defaultValue: 0
    },
    totalVenta: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false
    },
    ganancia: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      defaultValue: 0
    },
    promocionAplicada: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    descripcionPromocion: {
      type: DataTypes.STRING(255),
      allowNull: true
    }
  },
  {
    tableName: "detalles_venta",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "ventaId"]
      },
      {
        fields: ["forrajeriaId", "productoId"]
      }
    ]
  }
);

module.exports = DetalleVenta;
