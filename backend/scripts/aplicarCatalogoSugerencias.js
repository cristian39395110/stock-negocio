// Sugerencias para el catálogo de productos: guarda los códigos que el superadministrador descartó.
// Uso: node scripts/aplicarCatalogoSugerencias.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega la tabla nueva catalogo_referencia_descartes. No toca ninguna tabla existente. Se puede correr más de una vez.
//
// SQL equivalente (lo hace Sequelize con el modelo CatalogoDescarte):
//   CREATE TABLE IF NOT EXISTS catalogo_referencia_descartes (
//     id INT AUTO_INCREMENT PRIMARY KEY, clave VARCHAR(20) NOT NULL, nombre VARCHAR(200) NOT NULL DEFAULT '',
//     createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL, UNIQUE KEY catalogo_descartes_clave (clave));
const crypto = require('node:crypto');
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('../src/config/database');
const { CatalogoDescarte } = require('../src/models');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async (s, r) => (await db.query(s, { replacements: r }))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const huella = async () => { const r = {}; for (const t of ['productos', 'ventas']) { const filas = await q(`SELECT * FROM \`${t}\` ORDER BY id`); r[t] = { cantidad: filas.length, sha256: sha(JSON.stringify(filas)) }; } return r; };
  const antes = await huella();
  const existe = (await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [CatalogoDescarte.getTableName()]))[0].n > 0;
  if (existe) { console.log(`Las sugerencias del catálogo ya estaban aplicadas en ${base}. No se hace nada.`); return; }
  await CatalogoDescarte.sync();
  const despues = await huella();
  if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('Los datos existentes cambiaron: revisá manualmente.');
  console.log(`Listo en ${base}: tabla catalogo_referencia_descartes. Datos existentes intactos (productos: ${despues.productos.cantidad}, ventas: ${despues.ventas.cantidad}).`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
