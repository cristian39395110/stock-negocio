const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Cliente con cuenta corriente (fiado). La deuda se calcula con sus ítems pendientes (ItemCuenta).
const ClienteCuenta = sequelize.define(
  "ClienteCuenta",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
    nombre: { type: DataTypes.STRING(120), allowNull: false },
    telefono: { type: DataTypes.STRING(40), allowNull: true },
    documento: { type: DataTypes.STRING(30), allowNull: true },
    observaciones: { type: DataTypes.TEXT, allowNull: true },
    // Tope de deuda. Null = sin tope.
    limite: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    // Fecha en que el cliente se comprometió a pagar. Pasada esa fecha no se le fía hasta extender el plazo.
    fechaLimitePago: { type: DataTypes.DATEONLY, allowNull: true },
    activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
  },
  {
    tableName: "clientes_cuenta",
    timestamps: true,
    indexes: [{ fields: ["forrajeriaId", "nombre"] }, { fields: ["forrajeriaId", "activo"] }]
  }
);

module.exports = ClienteCuenta;
