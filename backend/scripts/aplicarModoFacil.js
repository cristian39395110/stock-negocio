// Modo fácil por usuario (letra grande y pasos simples).
// Uso: node scripts/aplicarModoFacil.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega una columna a usuarios, apagada para todos. No toca ningún dato. Se puede correr más de una vez.
// IMPORTANTE: correrlo ANTES de reiniciar el servidor con la versión nueva (el modelo usa la columna).
const crypto = require('node:crypto');
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('../src/config/database');
const SQL = 'ALTER TABLE usuarios ADD COLUMN modoFacil TINYINT(1) NOT NULL DEFAULT 0';
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async s => (await db.query(s))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const existe = async () => (await q("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='usuarios' AND COLUMN_NAME='modoFacil'"))[0].n > 0;
  if (await existe()) { console.log(`El modo fácil ya estaba aplicado en ${base}. No se hace nada.`); return; }
  // Huella de los usuarios (sin mostrar nada): tiene que ser igual antes y después, salvo la columna nueva.
  const huella = async () => { const filas = await q('SELECT * FROM usuarios ORDER BY id'); return { cantidad: filas.length, sha256: sha(JSON.stringify(filas.map(({ modoFacil, ...u }) => u))) }; };
  const antes = await huella();
  await q(SQL);
  const despues = await huella();
  if (!(await existe()) || JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('Los usuarios cambiaron: revisá manualmente.');
  console.log(`Listo en ${base}: usuarios.modoFacil agregada (apagada para todos). ${despues.cantidad} usuarios intactos.`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
