const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Promocion = sequelize.define(
  "Promocion",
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
      allowNull: true
    },
    categoria: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    nombre: {
      type: DataTypes.STRING(160),
      allowNull: false
    },
    presentacionId:{type:DataTypes.INTEGER,allowNull:true},
    medioPago:{type:DataTypes.STRING(30),allowNull:true},
    tipo: {
      type: DataTypes.ENUM("porcentaje", "cantidad_x_precio", "combo"),
      allowNull: false,
      defaultValue: "porcentaje"
    },
    cantidadMinima: {
      type: DataTypes.DECIMAL(14, 3),
      allowNull: false,
      defaultValue: 1
    },
    porcentajeDescuento: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0
    },
    precioFijo: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    },
    activa: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    }
  },
  {
    tableName: "promociones",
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

module.exports = Promocion;
