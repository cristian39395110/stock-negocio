const fs = require('fs');
const crypto = require('crypto');
const assert = require('node:assert/strict');
const db = require('../src/config/database');

async function main() {
  const respaldo = process.argv[2];
  if (!respaldo || !fs.existsSync(respaldo) || !fs.statSync(respaldo).size) throw new Error('Se requiere un respaldo SQL previo.');
  const qi = db.getQueryInterface();
  const anteriores = await qi.describeTable('proveedores');
  const campos = Object.keys(anteriores);
  const snapshot = async () => {
    const [rows] = await db.query(`SELECT ${campos.map(c => qi.quoteIdentifier(c)).join(',')} FROM proveedores ORDER BY id`);
    return { filas: rows.length, hash: crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex') };
  };
  const antes = await snapshot();
  const nuevas = [['whatsapp', 'VARCHAR(50)'], ['observaciones', 'TEXT']];
  for (const [campo, tipo] of nuevas) {
    if (anteriores[campo] && (anteriores[campo].type.toUpperCase() !== tipo || !anteriores[campo].allowNull)) {
      throw new Error(`La columna ${campo} existente no coincide con la definición autorizada.`);
    }
  }
  const faltantes = nuevas.filter(([campo]) => !anteriores[campo]);
  if (faltantes.length) {
    await db.query(`ALTER TABLE proveedores ${faltantes.map(([campo, tipo]) => `ADD COLUMN ${qi.quoteIdentifier(campo)} ${tipo} NULL`).join(', ')}`);
  }
  const actuales = await qi.describeTable('proveedores');
  for (const [campo, tipo] of nuevas) {
    assert.equal(actuales[campo].type.toUpperCase(), tipo);
    assert.equal(actuales[campo].allowNull, true);
  }
  assert.deepEqual(await snapshot(), antes, 'Los datos anteriores cambiaron durante la ejecución.');
  console.log(JSON.stringify({base:db.config.database, columnasAgregadas:faltantes.map(([campo]) => campo), proveedoresVerificados:antes.filas, datosPreviosIntactos:true, respaldo}));
}

main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.close());
