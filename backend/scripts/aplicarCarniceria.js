// Carnicería: medias reses y cortes.
// Uso: node scripts/aplicarCarniceria.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo crea tres tablas nuevas y vacías. No toca ninguna tabla existente. Se puede correr más de una vez.
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('../src/config/database');
const SQL = [
`CREATE TABLE IF NOT EXISTS carniceria_config (
  id INT AUTO_INCREMENT PRIMARY KEY, forrajeriaId INT NOT NULL, modo VARCHAR(10) NOT NULL, productoId INT NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL, UNIQUE KEY carniceria_config_negocio (forrajeriaId))`,
`CREATE TABLE IF NOT EXISTS carniceria_reses (
  id INT AUTO_INCREMENT PRIMARY KEY, forrajeriaId INT NOT NULL, numero INT NOT NULL, modo VARCHAR(10) NOT NULL,
  nombre VARCHAR(60) NOT NULL DEFAULT 'Media res', kilos DECIMAL(14,3) NOT NULL, costoPagado DECIMAL(14,2) NOT NULL,
  merma DECIMAL(14,3) NOT NULL, estado VARCHAR(10) NOT NULL, ajusteCosto DECIMAL(14,2) NOT NULL DEFAULT 0,
  terminadaEn DATETIME NULL, usuarioId INT NOT NULL, clave VARCHAR(36) NOT NULL,
  createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL, UNIQUE KEY carniceria_reses_clave (forrajeriaId, clave))`,
`CREATE TABLE IF NOT EXISTS carniceria_cortes (
  id INT AUTO_INCREMENT PRIMARY KEY, forrajeriaId INT NOT NULL, mediaResId INT NOT NULL, productoId INT NOT NULL,
  kilos DECIMAL(14,3) NOT NULL, costoKilo DECIMAL(14,4) NOT NULL, costoReal DECIMAL(14,4) NULL,
  usuarioId INT NOT NULL, clave VARCHAR(36) NOT NULL, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL,
  UNIQUE KEY carniceria_cortes_clave (forrajeriaId, clave), KEY carniceria_cortes_res (mediaResId))`
];
async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async s => (await db.query(s))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const cuantas = async () => Number((await q("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('carniceria_config','carniceria_reses','carniceria_cortes')"))[0].n);
  if (await cuantas() === 3) { console.log(`Carnicería ya estaba aplicada en ${base}. No se hace nada.`); return; }
  for (const s of SQL) await q(s);
  if (await cuantas() !== 3) throw new Error('No se crearon las tres tablas: revisá manualmente.');
  console.log(`Listo en ${base}: tablas carniceria_config, carniceria_reses y carniceria_cortes.`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
