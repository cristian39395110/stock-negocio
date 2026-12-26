// Factura electrónica (ARCA, ex AFIP): datos fiscales y certificado de cada comercio.
// Migración: scripts/aplicarFacturacion.js. La clave privada y el ticket de acceso van cifrados
// y nunca se devuelven al navegador.
const { DataTypes } = require('sequelize');
const db = require('../config/database');

module.exports = db.define('ConfiguracionFiscal', {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  forrajeriaId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  cuit: { type: DataTypes.STRING(11), allowNull: false },
  razonSocial: { type: DataTypes.STRING(150), allowNull: false },
  // 'monotributo' → Factura C. 'responsable_inscripto' → Factura A y B.
  condicionIva: { type: DataTypes.STRING(30), allowNull: false },
  domicilio: { type: DataTypes.STRING(200), allowNull: true },
  ingresosBrutos: { type: DataTypes.STRING(40), allowNull: true },
  inicioActividades: { type: DataTypes.DATEONLY, allowNull: true },
  puntoVenta: { type: DataTypes.INTEGER, allowNull: true },
  // Alícuota de IVA que se usa en Factura A y B (los precios del sistema son finales, con IVA incluido).
  alicuotaIva: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 21 },
  // 'homologacion' (pruebas de ARCA, sin validez) o 'produccion'.
  ambiente: { type: DataTypes.STRING(15), allowNull: false, defaultValue: 'homologacion' },
  // 'datos' → 'esperando_certificado' → 'certificado_cargado' → 'activa'
  estado: { type: DataTypes.STRING(25), allowNull: false, defaultValue: 'datos' },
  clavePrivadaCifrada: { type: DataTypes.TEXT, allowNull: true },
  pedidoCertificado: { type: DataTypes.TEXT, allowNull: true },
  certificado: { type: DataTypes.TEXT, allowNull: true },
  certificadoVence: { type: DataTypes.DATE, allowNull: true },
  // Ticket de acceso de ARCA (dura unas 12 horas): se guarda para no pedir uno por factura.
  ticketCifrado: { type: DataTypes.TEXT, allowNull: true },
  ticketVence: { type: DataTypes.DATE, allowNull: true },
  ultimaPrueba: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'configuraciones_fiscales' });
