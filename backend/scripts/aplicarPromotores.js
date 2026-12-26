// Promotores (personas que venden el sistema a los comercios), sus comisiones y la ubicación del local.
// Uso: node scripts/aplicarPromotores.js --aplicar   (antes: node scripts/respaldarBase.js)
// En el VPS (desde app/backend): node scripts/aplicarPromotores.js --aplicar --produccion-autorizada
// IMPORTANTE: correrlo ANTES de reiniciar el servidor con la versión nueva (el modelo usa las columnas nuevas).
// Solo agrega: el rol 'promotor', 4 columnas en forrajerias (con valor por defecto) y una tabla nueva vacía.
// No borra ni cambia datos existentes: lo verifica con una huella antes y después.
const crypto = require('node:crypto');
const db = require('../src/config/database');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const NUEVAS = ['promotorId', 'latitud', 'longitud', 'numeroPrueba'];

async function main() {
  if (process.argv[2] !== '--aplicar') throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if (process.env.NODE_ENV === 'production' && process.argv[3] !== '--produccion-autorizada') throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q = async s => (await db.query(s))[0];
  const [{ base }] = await q('SELECT DATABASE() AS base');
  const hechos = [];

  // Huella de los datos que ya existen (sin las columnas nuevas), para comprobar que no cambian.
  const huella = async () => {
    const negocios = await q('SELECT * FROM `forrajerias` ORDER BY id');
    const usuarios = await q('SELECT id, forrajeriaId, usuario, rol, activo FROM `usuarios` ORDER BY id');
    const limpio = negocios.map(f => { const c = { ...f }; NUEVAS.forEach(k => delete c[k]); return c; });
    return { negocios: negocios.length, usuarios: usuarios.length, sha256: sha(JSON.stringify([limpio, usuarios])) };
  };
  const antes = await huella();

  // 1. Rol 'promotor' en usuarios.rol
  const [{ COLUMN_TYPE: tipoRol, IS_NULLABLE: nulo, COLUMN_DEFAULT: defecto }] = await q("SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='usuarios' AND COLUMN_NAME='rol'");
  if (!tipoRol.includes("'promotor'")) {
    // Se conservan los valores actuales tal cual y se agrega 'promotor' al final.
    if (!/^enum\(.*\)$/i.test(tipoRol)) throw new Error(`usuarios.rol no es ENUM (${tipoRol}). Revisá manualmente.`);
    const nuevoTipo = tipoRol.replace(/\)$/, ",'promotor')");
    const porDefecto = defecto ? ` DEFAULT ${db.escape(String(defecto).replace(/^'|'$/g, ''))}` : '';
    await q(`ALTER TABLE usuarios MODIFY COLUMN rol ${nuevoTipo} ${nulo === 'NO' ? 'NOT NULL' : 'NULL'}${porDefecto}`);
    hechos.push("rol 'promotor' agregado");
  }

  // 2. Columnas nuevas en forrajerias
  const columnas = (await q("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='forrajerias'")).map(c => c.COLUMN_NAME);
  const agregar = {
    promotorId: 'INT NULL',
    latitud: 'DECIMAL(10,7) NULL',
    longitud: 'DECIMAL(10,7) NULL',
    numeroPrueba: 'INT NOT NULL DEFAULT 1'
  };
  for (const [nombre, tipo] of Object.entries(agregar)) {
    if (columnas.includes(nombre)) continue;
    await q(`ALTER TABLE forrajerias ADD COLUMN \`${nombre}\` ${tipo}`);
    hechos.push(`forrajerias.${nombre}`);
  }
  const indices = (await q("SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='forrajerias'")).map(i => i.INDEX_NAME);
  if (!indices.includes('forrajerias_promotor_id')) {
    await q('ALTER TABLE forrajerias ADD INDEX forrajerias_promotor_id (promotorId)');
    hechos.push('índice forrajerias.promotorId');
  }

  // 3. Tabla de comisiones (una por negocio: la primera cuota)
  const existe = await q("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='comisiones_promotor'");
  if (!existe.length) {
    await q(`CREATE TABLE comisiones_promotor (
      id INT NOT NULL AUTO_INCREMENT,
      promotorId INT NOT NULL,
      forrajeriaId INT NOT NULL,
      pagoSuscripcionId INT NULL,
      monto DECIMAL(12,2) NOT NULL,
      estado ENUM('A_COBRAR','PAGADA') NOT NULL DEFAULT 'A_COBRAR',
      fechaPagada DATETIME NULL,
      pagadaPorUsuarioId INT NULL,
      nota VARCHAR(200) NULL,
      createdAt DATETIME NOT NULL,
      updatedAt DATETIME NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY comisiones_promotor_forrajeria_id (forrajeriaId),
      KEY comisiones_promotor_promotor_id (promotorId),
      KEY comisiones_promotor_estado (estado)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    hechos.push('tabla comisiones_promotor');
  }

  const despues = await huella();
  if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('Los datos existentes cambiaron: revisá manualmente (no se revierte automáticamente).');
  console.log(hechos.length
    ? `Listo en ${base}: ${hechos.join(', ')}. ${despues.negocios} negocios y ${despues.usuarios} usuarios sin cambios.`
    : `Ya estaba todo aplicado en ${base}. No se hizo nada.`);
}
main().catch(e => { console.error('DETENIDO:', e.original?.sqlMessage || e.message); process.exitCode = 1; }).finally(() => db.close());
