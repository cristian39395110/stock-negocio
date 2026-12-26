const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Auditoria = sequelize.define(
  "Auditoria",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    forrajeriaId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    usuarioId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    accion: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    modulo: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    detalles: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    ip: {
      type: DataTypes.STRING(50),
      allowNull: true
    }
  },
  {
    tableName: "auditorias",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["modulo"]
      },
      {
        fields: ["createdAt"]
      }
    ]
  }
);

module.exports = Auditoria;
