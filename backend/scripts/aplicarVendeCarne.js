// "También vende carne": acceso a la pantalla Carne para negocios de otro rubro. Lo da el superadmin.
// Uso: node scripts/aplicarVendeCarne.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega una columna a forrajerias, apagada para todos. No toca ningún dato. Se puede correr más de una vez.
// IMPORTANTE: correrlo ANTES de reiniciar el servidor con la versión nueva (el modelo usa la columna).
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('../src/config/database');
const SQL = 'ALTER TABLE forrajerias ADD COLUMN vendeCarne TINYINT(1) NOT NULL DEFAULT 0';

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async s => (await db.query(s))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const existe = async () => Number((await q("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='forrajerias' AND COLUMN_NAME='vendeCarne'"))[0].n) > 0;
  if (await existe()) { console.log(`"También vende carne" ya estaba aplicado en ${base}. No se hace nada.`); return; }
  await q(SQL);
  if (!(await existe())) throw new Error('No se agregó la columna: revisá manualmente.');
  console.log(`Listo en ${base}: forrajerias.vendeCarne agregada (apagada para todos).`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
