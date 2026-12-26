const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Lo que un cliente se llevó fiado (una línea de venta) o un saldo inicial en pesos.
// La deuda sigue al precio: valor de hoy = saldoOriginal × (precio de hoy / precioOriginal), nunca menos que saldoOriginal.
// saldoOriginal es lo que falta pagar expresado a precio del día de la venta (4 decimales para pagos parciales exactos).
const ItemCuenta = sequelize.define(
  "ItemCuenta",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
    clienteId: { type: DataTypes.INTEGER, allowNull: false },
    tipo: { type: DataTypes.ENUM("venta", "saldo_inicial"), allowNull: false, defaultValue: "venta" },
    ventaId: { type: DataTypes.INTEGER, allowNull: true },
    detalleVentaId: { type: DataTypes.INTEGER, allowNull: true },
    productoId: { type: DataTypes.INTEGER, allowNull: true },
    presentacionId: { type: DataTypes.INTEGER, allowNull: true },
    descripcion: { type: DataTypes.STRING(255), allowNull: false },
    cantidad: { type: DataTypes.DECIMAL(14, 3), allowNull: true },
    // Precio de lista de la presentación el día de la venta (null = importe fijo).
    precioOriginal: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    // Lo cobrado el día de la venta (con promociones y descuentos).
    importeOriginal: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    saldoOriginal: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    anulado: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
  },
  {
    tableName: "items_cuenta",
    timestamps: true,
    indexes: [{ fields: ["forrajeriaId", "clienteId"] }, { fields: ["forrajeriaId", "ventaId"] }]
  }
);

module.exports = ItemCuenta;
