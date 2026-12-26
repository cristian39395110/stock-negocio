const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Productos que forman una promoción combo (ej.: 5 kg de Agrocan + 5 kg de X + 1 arroz).
// La cantidad está en unidades de la presentación indicada.
const PromocionItem = sequelize.define(
  "PromocionItem",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
    promocionId: { type: DataTypes.INTEGER, allowNull: false },
    productoId: { type: DataTypes.INTEGER, allowNull: false },
    presentacionId: { type: DataTypes.INTEGER, allowNull: false },
    cantidad: { type: DataTypes.DECIMAL(14, 3), allowNull: false }
  },
  {
    tableName: "promocion_items",
    timestamps: true,
    indexes: [{ fields: ["forrajeriaId", "promocionId"] }]
  }
);

module.exports = PromocionItem;
