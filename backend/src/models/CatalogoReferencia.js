// Catálogo de referencia: productos conocidos (código de barras, nombre, marca, contenido, categoría y foto) que
// sirven para completar solos los datos la primera vez que un negocio carga un producto. Es uno solo para todos los
// negocios y lo carga el superadministrador. No tiene precios ni costos: cada negocio pone los suyos.
// Tabla creada por scripts/aplicarCatalogoReferencia.js.
const { DataTypes } = require('sequelize');
const db = require('../config/database');

module.exports = db.define('CatalogoReferencia', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  // El código sin ceros adelante: "0779…" y "779…" son el mismo producto.
  clave: { type: DataTypes.STRING(20), allowNull: false },
  codigo: { type: DataTypes.STRING(20), allowNull: false },
  nombre: { type: DataTypes.STRING(200), allowNull: false },
  marca: { type: DataTypes.STRING(100), allowNull: false, defaultValue: '' },
  contenido: { type: DataTypes.STRING(40), allowNull: false, defaultValue: '' },
  categoria: { type: DataTypes.STRING(100), allowNull: false, defaultValue: '' },
  // Ruta servida por /api/imagenes-productos/referencia/…, y de dónde se bajó (para no bajarla de nuevo).
  imagen: { type: DataTypes.STRING(255), allowNull: true },
  fotoOrigen: { type: DataTypes.STRING(500), allowNull: true }
}, { tableName: 'catalogo_referencia', indexes: [{ unique: true, fields: ['clave'], name: 'catalogo_referencia_clave' }] });
