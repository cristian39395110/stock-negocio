const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Caja = sequelize.define(
  "Caja",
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
    usuarioIdApertura: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    usuarioIdCierre: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    saldoInicial: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    saldoFinalEsperado: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    saldoFinalReal: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    },
    diferencia: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    },
    totalVentasEfectivo: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    totalVentasDigital: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    totalIngresos: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    totalEgresos: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    estado: {
      type: DataTypes.ENUM("abierta", "cerrada"),
      allowNull: false,
      defaultValue: "abierta"
    },
    fechaApertura: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW
    },
    fechaCierre: {
      type: DataTypes.DATE,
      allowNull: true
    },
    observaciones: {
      type: DataTypes.TEXT,
      allowNull: true
    }
  },
  {
    tableName: "cajas",
    timestamps: true,
    indexes: [
      {
        fields: ["forrajeriaId"]
      },
      {
        fields: ["forrajeriaId", "estado"]
      }
    ]
  }
);

module.exports = Caja;
