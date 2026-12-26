// Códigos que el superadministrador descartó como sugerencia para el catálogo de productos
// (por ejemplo, un código interno o un producto mal cargado): no se le vuelven a sugerir.
// Tabla creada por scripts/aplicarCatalogoSugerencias.js.
const { DataTypes } = require('sequelize');
const db = require('../config/database');

module.exports = db.define('CatalogoDescarte', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  // Misma clave que el catálogo: el código sin ceros adelante.
  clave: { type: DataTypes.STRING(20), allowNull: false },
  nombre: { type: DataTypes.STRING(200), allowNull: false, defaultValue: '' }
}, { tableName: 'catalogo_referencia_descartes', indexes: [{ unique: true, fields: ['clave'], name: 'catalogo_descartes_clave' }] });
