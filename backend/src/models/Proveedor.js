const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Proveedor = sequelize.define(
  "Proveedor",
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
    nombre: {
      type: DataTypes.STRING(150),
      allowNull: false
    },
    cuit: {
      type: DataTypes.STRING(30),
      allowNull: true
    },
    telefono: {
      type: DataTypes.STRING(50),
      allowNull: true
    },
    email: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    direccion: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    whatsapp: { type: DataTypes.STRING(50), allowNull: true },
    observaciones: { type: DataTypes.TEXT, allowNull: true },
    activo: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    }
  },
  {
    tableName: "proveedores",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "nombre"]
      }
    ]
  }
);

module.exports = Proveedor;
