const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Pago de un cliente a su cuenta de fiado. Entra a la caja abierta del día (movimientos_caja).
const PagoCuenta = sequelize.define(
  "PagoCuenta",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
    clienteId: { type: DataTypes.INTEGER, allowNull: false },
    cajaId: { type: DataTypes.INTEGER, allowNull: false },
    usuarioId: { type: DataTypes.INTEGER, allowNull: false },
    medioPago: { type: DataTypes.ENUM("efectivo", "transferencia", "mixto"), allowNull: false },
    monto: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    montoEfectivo: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    montoTransferencia: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    deudaAnterior: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    deudaPosterior: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    // JSON [{itemId, saldoOriginal}] con lo descontado de cada ítem: permite anular el pago exactamente.
    aplicacion: { type: DataTypes.TEXT, allowNull: false },
    observaciones: { type: DataTypes.STRING(255), allowNull: true },
    estado: { type: DataTypes.ENUM("confirmado", "anulado"), allowNull: false, defaultValue: "confirmado" },
    anuladoPorUsuarioId: { type: DataTypes.INTEGER, allowNull: true },
    fechaAnulacion: { type: DataTypes.DATE, allowNull: true }
  },
  {
    tableName: "pagos_cuenta",
    timestamps: true,
    indexes: [{ fields: ["forrajeriaId", "clienteId"] }, { fields: ["forrajeriaId", "cajaId"] }]
  }
);

module.exports = PagoCuenta;
