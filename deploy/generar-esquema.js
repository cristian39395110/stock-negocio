// Genera deploy/esquema-base.sql: la ESTRUCTURA de la base local (sin datos) para crear la base nueva en el VPS.
// Solo lee la base local. Uso (desde la carpeta del proyecto):  node deploy/generar-esquema.js
//
// Cambios que aplica al volcado para que sea seguro y compatible con MySQL 8 del VPS:
//  - sin DROP TABLE (nunca borra nada) y CREATE TABLE IF NOT EXISTS
//  - sin AUTO_INCREMENT=N (la base nueva arranca de cero)
//  - sin comentarios con datos de la PC
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const raiz = path.resolve(__dirname, '..');
require(path.join(raiz, 'backend/node_modules/dotenv')).config({ path: path.join(raiz, 'backend/.env') });

const salida = path.join(__dirname, 'esquema-base.sql');
const temporal = `${salida}.tmp`;
const exe = process.env.MYSQLDUMP_PATH || 'C:/xampp/mysql/bin/mysqldump.exe';
const base = process.env.DB_NAME || 'forrajeria_saas';

const r = spawnSync(exe, [
  '--host', process.env.DB_HOST || '127.0.0.1',
  '--port', process.env.DB_PORT || '3307',
  '--user', process.env.DB_USER || 'root',
  '--no-data', '--skip-add-drop-table', '--skip-comments', '--skip-dump-date',
  `--result-file=${temporal}`, base
], { env: { ...process.env, MYSQL_PWD: process.env.DB_PASS || '' }, encoding: 'utf8', windowsHide: true });

if (r.status !== 0 || !fs.existsSync(temporal)) {
  console.error('No se pudo leer la estructura de la base local:', r.error?.message || r.stderr);
  process.exit(1);
}

let sql = fs.readFileSync(temporal, 'utf8');
fs.unlinkSync(temporal);
sql = sql
  .replace(/^DROP TABLE.*$/gm, '')
  .replace(/CREATE TABLE `/g, 'CREATE TABLE IF NOT EXISTS `')
  .replace(/ AUTO_INCREMENT=\d+/g, '');

const tablas = (sql.match(/CREATE TABLE IF NOT EXISTS `/g) || []).length;
if (tablas < 20) {
  console.error(`La estructura tiene solo ${tablas} tablas; se esperaban 25. No se guardó nada.`);
  process.exit(1);
}

const encabezado = `-- Estructura de la base de Control de stock (sin datos).\n-- Generado por deploy/generar-esquema.js el ${new Date().toISOString()} desde la base local.\n-- Solo crea tablas que no existan: no borra ni modifica nada.\n\n`;
fs.writeFileSync(salida, encabezado + sql.replace(/\n{3,}/g, '\n\n'));
console.log(`Estructura guardada: ${salida} (${tablas} tablas).`);
