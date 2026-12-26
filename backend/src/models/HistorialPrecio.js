const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const HistorialPrecio = sequelize.define(
  "HistorialPrecio",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    presentacionId:{type:DataTypes.INTEGER,allowNull:true},
    precioPresentacionAnterior:{type:DataTypes.DECIMAL(14,2),allowNull:true},
    precioPresentacionNuevo:{type:DataTypes.DECIMAL(14,2),allowNull:true},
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
    importacionId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    tipoCambio: {
      type: DataTypes.ENUM("costo", "precio_venta", "ambos"),
      allowNull: false
    },
    costoAnterior: {
      type: DataTypes.DECIMAL(14, 4),
      allowNull: true
    },
    costoNuevo: {
      type: DataTypes.DECIMAL(14, 4),
      allowNull: true
    },
    precioVentaAnterior: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true
    },
    precioVentaNuevo: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true
    },
    motivo: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    fecha: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: "historial_precios",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "productoId"]
      },
      {
        fields: ["forrajeriaId", "importacionId"]
      }
    ]
  }
);

module.exports = HistorialPrecio;
