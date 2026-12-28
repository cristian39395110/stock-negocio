const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const Forrajeria = sequelize.define(
  "Forrajeria",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    nombre: {
      type: DataTypes.STRING(150),
      allowNull: false
    },
    // Rubro del negocio (ver config/rubros.js): solo cambia sugerencias y ejemplos.
    rubro: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: "forrajeria"
    },
    // Acceso a "Carne" para un negocio de otro rubro. Lo da el superadmin (migración aplicarVendeCarne.js).
    vendeCarne: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    cuit: {
      type: DataTypes.STRING(30),
      allowNull: true
    },
    direccion: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    telefono: {
      type: DataTypes.STRING(50),
      allowNull: true
    },
    emailContacto: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    estadoSuscripcion: {
      type: DataTypes.ENUM("PRUEBA", "ACTIVA", "TOLERANCIA", "SUSPENDIDA", "CANCELADA"),
      allowNull: false,
      defaultValue: "PRUEBA"
    },
    precioMensual: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 15000.00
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
    // Datos para que los clientes paguen por transferencia (migración aplicarDatosCobro.js).
    cobroAlias: { type: DataTypes.STRING(20), allowNull: true },
    cobroCbu: { type: DataTypes.STRING(22), allowNull: true },
    cobroTitular: { type: DataTypes.STRING(120), allowNull: true },
    cobroBanco: { type: DataTypes.STRING(60), allowNull: true },
    ultimoPagoAprobado: {
      type: DataTypes.DATE,
      allowNull: true
    },
    mercadoPagoPreapprovalId: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    mercadoPagoPlanId: {
      type: DataTypes.STRING(120),
      allowNull: true
    },
    diasPrueba: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 7
    },
    activa: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    // Promotor que dio de alta el negocio, ubicación tomada con su celular y cuántas pruebas
    // lleva ese mismo comercio (mismo email o teléfono). Migración aplicarPromotores.js.
    promotorId: { type: DataTypes.INTEGER, allowNull: true },
    latitud: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
    longitud: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
    numeroPrueba: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 }
  },
  {
    tableName: "forrajerias",
    timestamps: true
  }
);

module.exports = Forrajeria;
