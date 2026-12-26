const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Suscripcion = sequelize.define(
  "Suscripcion",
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
    planNombre: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: "Plan Forrajería Pro"
    },
    montoMensual: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 15000.00
    },
    estado: {
      type: DataTypes.ENUM("PRUEBA", "ACTIVA", "TOLERANCIA", "SUSPENDIDA", "CANCELADA"),
      allowNull: false,
      defaultValue: "PRUEBA"
    },
    fechaInicio: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW
    },
    fechaVencimiento: {
      type: DataTypes.DATE,
      allowNull: false
    },
    fechaLimiteTolerancia: {
      type: DataTypes.DATE,
      allowNull: false
    },
    ultimoPagoAprobado: {
      type: DataTypes.DATE,
      allowNull: true
    },
    mercadoPagoPreapprovalId: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    mercadoPagoPayerId: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    initPoint: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    observaciones: {
      type: DataTypes.TEXT,
      allowNull: true
    }
  },
  {
    tableName: "suscripciones",
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["forrajeriaId"]
      },
      {
        fields: ["estado"]
      },
      {
        fields: ["fechaVencimiento"]
      }
    ]
  }
);

module.exports = Suscripcion;
