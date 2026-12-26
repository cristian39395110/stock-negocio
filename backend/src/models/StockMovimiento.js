const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const StockMovimiento = sequelize.define(
  "StockMovimiento",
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
    productoId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    usuarioId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    tipo: {
      type: DataTypes.ENUM("ingreso", "egreso", "ajuste", "venta", "importacion", "anulacion_venta"),
      allowNull: false
    },
    cantidad: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false
    },
    stockAnterior: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false
    },
    stockNuevo: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false
    },
    motivo: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    presentacionId:{type:DataTypes.INTEGER,allowNull:true},
    envasesDetalle:{type:DataTypes.JSON,allowNull:true},
    costoIngreso:{type:DataTypes.DECIMAL(14,4),allowNull:true},
    costoPromedioAnterior:{type:DataTypes.DECIMAL(14,4),allowNull:true},
    costoPromedioNuevo:{type:DataTypes.DECIMAL(14,4),allowNull:true},
    referenciaId: {
      type: DataTypes.INTEGER,
      allowNull: true
    }
  },
  {
    tableName: "stock_movimientos",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "productoId"]
      }
    ]
  }
);

module.exports = StockMovimiento;
