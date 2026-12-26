const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Venta = sequelize.define(
  "Venta",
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
    cajaId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    numeroVenta: {
      type: DataTypes.STRING(80),
      allowNull: false
    },
    usuarioId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    subtotal: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    descuento: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    total: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    totalCosto: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    ganancia: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    medioPago: {
      type: DataTypes.ENUM("efectivo", "mercado_pago", "transferencia", "debito", "credito", "mixto", "fiado"),
      allowNull: false,
      defaultValue: "efectivo"
    },
    // Solo en ventas fiadas: a qué cliente (clientes_cuenta). No entra dinero a la caja.
    clienteCuentaId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    // Solo en pagos mixtos: parte en efectivo y parte por transferencia (suman el total).
    montoEfectivo: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    },
    montoTransferencia: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    },
    estado: {
      type: DataTypes.ENUM("confirmada", "anulada"),
      allowNull: false,
      defaultValue: "confirmada"
    },
    observaciones: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    anuladaPorUsuarioId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    fechaAnulacion: {
      type: DataTypes.DATE,
      allowNull: true
    },
    offlineUuid: {
      type: DataTypes.STRING(100),
      allowNull: true
    }
  },
  {
    tableName: "ventas",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        unique: true,
        fields: ["forrajeriaId", "numeroVenta"]
      },
      {
        fields: ["forrajeriaId", "createdAt"]
      },
      {
        fields: ["forrajeriaId", "offlineUuid"]
      }
    ]
  }
);

module.exports = Venta;
