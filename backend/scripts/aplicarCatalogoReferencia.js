// Catálogo de referencia (productos conocidos para completar solos los productos nuevos, sin precios).
// Uso: node scripts/aplicarCatalogoReferencia.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega la tabla nueva catalogo_referencia. No toca ninguna tabla existente. Se puede correr más de una vez.
//
// SQL equivalente (lo hace Sequelize con el modelo CatalogoReferencia):
//   CREATE TABLE IF NOT EXISTS catalogo_referencia (
//     id INT AUTO_INCREMENT PRIMARY KEY, clave VARCHAR(20) NOT NULL, codigo VARCHAR(20) NOT NULL,
//     nombre VARCHAR(200) NOT NULL, marca VARCHAR(100) NOT NULL DEFAULT '', contenido VARCHAR(40) NOT NULL DEFAULT '',
//     categoria VARCHAR(100) NOT NULL DEFAULT '', imagen VARCHAR(255) NULL, fotoOrigen VARCHAR(500) NULL,
//     createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL, UNIQUE KEY catalogo_referencia_clave (clave));
const crypto = require('node:crypto');
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('../src/config/database');
const { CatalogoReferencia } = require('../src/models');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async (s, r) => (await db.query(s, { replacements: r }))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const huella = async () => { const r = {}; for (const t of ['productos', 'ventas']) { const filas = await q(`SELECT * FROM \`${t}\` ORDER BY id`); r[t] = { cantidad: filas.length, sha256: sha(JSON.stringify(filas)) }; } return r; };
  const antes = await huella();
  const existe = (await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [CatalogoReferencia.getTableName()]))[0].n > 0;
  if (existe) { console.log(`El catálogo de referencia ya estaba aplicado en ${base}. No se hace nada.`); return; }
  await CatalogoReferencia.sync();
  const despues = await huella();
  if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('Los datos existentes cambiaron: revisá manualmente.');
  console.log(`Listo en ${base}: tabla catalogo_referencia. Datos existentes intactos (productos: ${despues.productos.cantidad}, ventas: ${despues.ventas.cantidad}).`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
