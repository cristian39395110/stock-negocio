const fs = require('fs');
const crypto = require('crypto');
const assert = require('assert/strict');
const db = require('../src/config/database');

async function main() {
  const backup = process.argv[2];
  if (!backup || !fs.existsSync(backup) || !fs.statSync(backup).size) throw new Error('Se requiere un respaldo SQL previo.');
  const qi = db.getQueryInterface();
  const columns = await qi.describeTable('productos');
  const fields = Object.keys(columns);
  const snapshot = async () => {
    const [rows] = await db.query(`SELECT ${fields.map(f => qi.quoteIdentifier(f)).join(',')} FROM productos ORDER BY id`);
    return {filas: rows.length, hash: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
  };
  const before = await snapshot();
  const additions = [
    ['contenidoFisico', 'DECIMAL(14,3) NULL'],
    ['unidadMedida', 'VARCHAR(60) NULL'],
    ['tipoEnvase', 'VARCHAR(60) NULL']
  ].filter(([name]) => !columns[name]);
  if (additions.length) await db.query(`ALTER TABLE productos ${additions.map(([name, type]) => `ADD COLUMN ${qi.quoteIdentifier(name)} ${type}`).join(', ')}`);
  assert.deepEqual(await snapshot(), before);
  console.log(JSON.stringify({base: db.config.database, columnasAgregadas: additions.map(([name]) => name), productosVerificados: before.filas, datosPreviosIntactos: true, respaldo: backup}));
}
main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.close());
