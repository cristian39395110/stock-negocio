// Tabla configuracion_sistema: precios de los planes de suscripción y datos para cobrarla por transferencia.
// Uso: node scripts/aplicarConfiguracionSistema.js --aplicar   (antes: node scripts/respaldarBase.js)
// En el VPS (desde app/backend): node scripts/aplicarConfiguracionSistema.js --aplicar --produccion-autorizada
// Solo crea una tabla nueva y vacía; no toca ninguna tabla existente.
const db = require('../src/config/database');

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async s => (await db.query(s))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const existe = await q("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='configuracion_sistema'");
  if (existe.length) { console.log(`La tabla configuracion_sistema ya existe en ${base}. No se hace nada.`); return; }
  const antes = (await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()'))[0].n;
  await q(`CREATE TABLE configuracion_sistema (
    clave VARCHAR(60) NOT NULL,
    valor TEXT NOT NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    PRIMARY KEY (clave)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  const despues = (await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()'))[0].n;
  if (despues !== antes + 1) throw new Error(`Se esperaba una tabla más (${antes} → ${despues}). Revisá manualmente.`);
  console.log(`Listo: tabla configuracion_sistema creada en ${base} (${despues} tablas). Los planes arrancan con los precios por defecto hasta que los cambies en el panel.`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
