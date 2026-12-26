// Comisión del promotor: la primera cuota que paga cada negocio que dio de alta (una por negocio).
// Se genera sola al aprobarse ese primer pago; el superadmin la marca como pagada cuando se la paga.
// Tabla creada por scripts/aplicarPromotores.js.
const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const ComisionPromotor = sequelize.define(
  "ComisionPromotor",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    promotorId: { type: DataTypes.INTEGER, allowNull: false },
    forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
    pagoSuscripcionId: { type: DataTypes.INTEGER, allowNull: true },
    monto: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    estado: { type: DataTypes.ENUM("A_COBRAR", "PAGADA"), allowNull: false, defaultValue: "A_COBRAR" },
    fechaPagada: { type: DataTypes.DATE, allowNull: true },
    pagadaPorUsuarioId: { type: DataTypes.INTEGER, allowNull: true },
    nota: { type: DataTypes.STRING(200), allowNull: true }
  },
  {
    tableName: "comisiones_promotor",
    timestamps: true,
    indexes: [
      { unique: true, fields: ["forrajeriaId"] },
      { fields: ["promotorId"] },
      { fields: ["estado"] }
    ]
  }
);

module.exports = ComisionPromotor;
