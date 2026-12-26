const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const PagoSuscripcion = sequelize.define(
  "PagoSuscripcion",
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
    suscripcionId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    mercadoPagoPaymentId: {
      type: DataTypes.STRING(120),
      allowNull: false
    },
    monto: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    moneda: {
      type: DataTypes.STRING(10),
      allowNull: false,
      defaultValue: "ARS"
    },
    estado: {
      type: DataTypes.ENUM("approved", "pending", "rejected", "refunded", "cancelled"),
      allowNull: false
    },
    detalleEstado: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    fechaAprobacion: {
      type: DataTypes.DATE,
      allowNull: true
    },
    periodoInicio: {
      type: DataTypes.DATE,
      allowNull: true
    },
    periodoFin: {
      type: DataTypes.DATE,
      allowNull: true
    },
    esExcepcional: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    autorizadoPorUsuarioId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    rawWebhookData: {
      type: DataTypes.TEXT,
      allowNull: true
    }
  },
  {
    tableName: "pagos_suscripcion",
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["mercadoPagoPaymentId"] // Prevents duplicate payment processing!
      },
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["estado"]
      }
    ]
  }
);

module.exports = PagoSuscripcion;
