// Cuenta de Mercado Pago vinculada por cada comercio (migración aplicarMercadoPagoComercios.js).
// Las credenciales van cifradas y nunca se devuelven al navegador.
const { DataTypes } = require('sequelize');
const db = require('../config/database');

module.exports = db.define('MercadoPagoCuenta', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  forrajeriaId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  mpUserId: { type: DataTypes.STRING(40), allowNull: false },
  nombreCuenta: { type: DataTypes.STRING(150), allowNull: true },
  accessTokenCifrado: { type: DataTypes.TEXT, allowNull: false },
  refreshTokenCifrado: { type: DataTypes.TEXT, allowNull: true },
  tokenVence: { type: DataTypes.DATE, allowNull: true },
  direccion: { type: DataTypes.TEXT, allowNull: true },
  storeId: { type: DataTypes.STRING(40), allowNull: true },
  posExternalId: { type: DataTypes.STRING(40), allowNull: true }
}, { tableName: 'mercadopago_cuentas' });
