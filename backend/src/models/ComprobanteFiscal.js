// Facturas y notas de crédito electrónicas emitidas por cada comercio (ARCA, ex AFIP).
// Migración: scripts/aplicarFacturacion.js. No modifica la tabla de ventas: la relación va acá.
const { DataTypes } = require('sequelize');
const db = require('../config/database');

module.exports = db.define('ComprobanteFiscal', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  forrajeriaId: { type: DataTypes.INTEGER, allowNull: false },
  ventaId: { type: DataTypes.INTEGER, allowNull: true },
  usuarioId: { type: DataTypes.INTEGER, allowNull: true },
  // Código de ARCA: 1 Factura A, 6 Factura B, 11 Factura C, 3/8/13 notas de crédito A/B/C.
  tipo: { type: DataTypes.INTEGER, allowNull: false },
  letra: { type: DataTypes.STRING(1), allowNull: false },
  esNotaCredito: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  // Para una nota de crédito: la factura que anula.
  comprobanteAsociadoId: { type: DataTypes.INTEGER, allowNull: true },
  puntoVenta: { type: DataTypes.INTEGER, allowNull: false },
  numero: { type: DataTypes.INTEGER, allowNull: false },
  fecha: { type: DataTypes.DATEONLY, allowNull: false },
  ambiente: { type: DataTypes.STRING(15), allowNull: false },
  // Receptor
  docTipo: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 99 },
  docNro: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '0' },
  receptorNombre: { type: DataTypes.STRING(150), allowNull: true },
  receptorDomicilio: { type: DataTypes.STRING(200), allowNull: true },
  receptorCondicionIva: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
  // Importes
  importeNeto: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  importeIva: { type: DataTypes.DECIMAL(14, 2), allowNull: false, defaultValue: 0 },
  importeTotal: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
  alicuotaIva: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
  // Renglones tal como salieron en la factura (copia: la venta puede cambiar después).
  items: { type: DataTypes.JSON, allowNull: false },
  // 'pendiente' (se pidió y no se sabe si ARCA la autorizó), 'autorizado' o 'rechazado'.
  estado: { type: DataTypes.STRING(15), allowNull: false, defaultValue: 'pendiente' },
  cae: { type: DataTypes.STRING(20), allowNull: true },
  caeVencimiento: { type: DataTypes.DATEONLY, allowNull: true },
  observaciones: { type: DataTypes.TEXT, allowNull: true },
  // Datos del emisor en el momento de emitir (para reimprimir igual aunque cambie la configuración).
  emisor: { type: DataTypes.JSON, allowNull: true }
}, {
  tableName: 'comprobantes_fiscales',
  indexes: [
    { fields: ['forrajeriaId', 'ventaId'] },
    { unique: true, fields: ['forrajeriaId', 'ambiente', 'tipo', 'puntoVenta', 'numero'], name: 'comprobantes_fiscales_numero_unico' }
  ]
});
