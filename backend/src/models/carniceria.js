// Carnicería: cómo trabaja el negocio, las medias reses que entraron y los cortes que se sacaron de cada una.
// Tablas creadas por scripts/aplicarCarniceria.js. El stock, los precios y las ventas siguen en las tablas de siempre.
const { DataTypes: T } = require('sequelize');
const db = require('../config/database');
// Un objeto nuevo por columna: Sequelize le escribe adentro el nombre del campo.
const id = () => ({ type: T.INTEGER, primaryKey: true, autoIncrement: true }), entero = () => ({ type: T.INTEGER, allowNull: false });

const CarniceriaConfig = db.define('CarniceriaConfig', {
  id: id(), forrajeriaId: entero(),
  modo: { type: T.STRING(10), allowNull: false }, // junto | partes | directo
  productoId: { type: T.INTEGER, allowNull: true } // "junto": el producto que tiene toda la carne
}, { tableName: 'carniceria_config', indexes: [{ unique: true, fields: ['forrajeriaId'], name: 'carniceria_config_negocio' }] });

const MediaRes = db.define('MediaRes', {
  id: id(), forrajeriaId: entero(), numero: entero(),
  modo: { type: T.STRING(10), allowNull: false },
  nombre: { type: T.STRING(60), allowNull: false, defaultValue: 'Media res' },
  kilos: { type: T.DECIMAL(14, 3), allowNull: false },
  costoPagado: { type: T.DECIMAL(14, 2), allowNull: false },
  merma: { type: T.DECIMAL(14, 3), allowNull: false },
  estado: { type: T.STRING(10), allowNull: false }, // colgada | terminada
  // Al terminar: cuánto más (o menos) costó lo que ya se había vendido con el costo aproximado.
  ajusteCosto: { type: T.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
  terminadaEn: { type: T.DATE, allowNull: true },
  usuarioId: entero(),
  clave: { type: T.STRING(36), allowNull: false }
}, { tableName: 'carniceria_reses', indexes: [{ unique: true, fields: ['forrajeriaId', 'clave'], name: 'carniceria_reses_clave' }] });

const MediaResCorte = db.define('MediaResCorte', {
  id: id(), forrajeriaId: entero(), mediaResId: entero(), productoId: entero(),
  kilos: { type: T.DECIMAL(14, 3), allowNull: false },
  costoKilo: { type: T.DECIMAL(14, 4), allowNull: false },
  costoReal: { type: T.DECIMAL(14, 4), allowNull: true },
  usuarioId: entero(),
  clave: { type: T.STRING(36), allowNull: false }
}, { tableName: 'carniceria_cortes', indexes: [{ unique: true, fields: ['forrajeriaId', 'clave'], name: 'carniceria_cortes_clave' }, { fields: ['mediaResId'], name: 'carniceria_cortes_res' }] });

module.exports = { CarniceriaConfig, MediaRes, MediaResCorte };
