// Configuración general del sistema que maneja el superadmin (migración aplicarConfiguracionSistema.js).
// Pares clave → valor (texto JSON): precios de los planes y datos para cobrar la suscripción por transferencia.
const { DataTypes } = require('sequelize');
const db = require('../config/database');

module.exports = db.define('ConfiguracionSistema', {
  clave: { type: DataTypes.STRING(60), primaryKey: true },
  valor: { type: DataTypes.TEXT, allowNull: false }
}, { tableName: 'configuracion_sistema' });
