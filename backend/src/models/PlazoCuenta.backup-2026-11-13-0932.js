const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Historial de la fecha de pago de un cliente de fiado: la inicial y cada extensión (quién, cuándo y por qué).
const PlazoCuenta = sequelize.define(
  "PlazoCuenta",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
    clienteId: { type: DataTypes.INTEGER, allowNull: false },
    usuarioId: { type: DataTypes.INTEGER, allowNull: false },
    fechaAnterior: { type: DataTypes.DATEONLY, allowNull: true },
    fechaNueva: { type: DataTypes.DATEONLY, allowNull: true },
    motivo: { type: DataTypes.STRING(255), allowNull: true }
  },
  {
    tableName: "plazos_cuenta",
    timestamps: true,
    indexes: [{ fields: ["forrajeriaId", "clienteId"] }, { fields: ["forrajeriaId", "createdAt"] }]
  }
);

module.exports = PlazoCuenta;
