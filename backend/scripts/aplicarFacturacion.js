// Factura electrónica (ARCA).
// Uso: node scripts/aplicarFacturacion.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo agrega 2 tablas nuevas: configuraciones_fiscales y comprobantes_fiscales.
// No modifica ninguna tabla existente. Verifica que los datos existentes no cambien.
// Se puede correr más de una vez: si ya está aplicada, no hace nada.
const crypto = require('node:crypto');
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('../src/config/database');
const { ConfiguracionFiscal, ComprobanteFiscal } = require('../src/models');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async (s, r) => (await db.query(s, { replacements: r }))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const existe = async t => (await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [t]))[0].n > 0;
  if (!(await existe('ventas'))) throw new Error(`No existe la tabla ventas en ${base}: no parece la base del sistema.`);

  const huella = async () => {
    const r = {};
    for (const t of ['ventas', 'detalles_venta', 'productos', 'forrajerias']) {
      const filas = await q(`SELECT * FROM \`${t}\` ORDER BY id`);
      r[t] = { cantidad: filas.length, sha256: sha(JSON.stringify(filas)) };
    }
    return r;
  };
  const antes = await huella();
  const hechos = [];
  for (const modelo of [ConfiguracionFiscal, ComprobanteFiscal]) {
    if (!(await existe(modelo.getTableName()))) { await modelo.sync(); hechos.push(`tabla ${modelo.getTableName()}`); }
  }
  const despues = await huella();
  if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(hechos.length
    ? `Listo en ${base}: ${hechos.join(', ')}. Datos existentes intactos (${Object.entries(despues).map(([t, v]) => `${t}: ${v.cantidad}`).join(', ')}).`
    : `La factura electrónica ya estaba aplicada en ${base}. No se hace nada.`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
