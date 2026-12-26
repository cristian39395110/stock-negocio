// Tabla para vincular la cuenta de Mercado Pago de cada comercio (cobro con QR y aviso de transferencias).
// Uso: node scripts/aplicarMercadoPagoComercios.js --aplicar   (antes: node scripts/respaldarBase.js)
// Solo crea una tabla nueva; no modifica tablas existentes.
// Las credenciales se guardan cifradas (AES-256-GCM) con la clave MP_CIFRADO_CLAVE del .env.
const db=require('../src/config/database');

async function main(){
  if(process.argv[2]!=='--aplicar')throw new Error('Ejecutá con --aplicar después de hacer el respaldo de la base.');
  if(process.env.NODE_ENV==='production'&&process.argv[3]!=='--produccion-autorizada')throw new Error('En producción se necesita autorización explícita (--produccion-autorizada).');
  const q=async s=>(await db.query(s))[0];
  const [{base}]=await q('SELECT DATABASE() AS base');
  const existe=(await q("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='mercadopago_cuentas'")).length;
  if(existe){console.log(`La tabla mercadopago_cuentas ya existe en ${base}. No se hace nada.`);return;}
  await q(`CREATE TABLE mercadopago_cuentas (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    forrajeriaId INT NOT NULL,
    mpUserId VARCHAR(40) NOT NULL,
    nombreCuenta VARCHAR(150) NULL,
    accessTokenCifrado TEXT NOT NULL,
    refreshTokenCifrado TEXT NULL,
    tokenVence DATETIME NULL,
    direccion TEXT NULL,
    storeId VARCHAR(40) NULL,
    posExternalId VARCHAR(40) NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    UNIQUE KEY mercadopago_cuentas_forrajeria (forrajeriaId),
    CONSTRAINT mercadopago_cuentas_forrajeria_fk FOREIGN KEY (forrajeriaId) REFERENCES forrajerias(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  console.log(`Listo: tabla mercadopago_cuentas creada en ${base}.`);
}
main().catch(e=>{console.error('DETENIDO:',e.original?.sqlMessage||e.message);process.exitCode=1;}).finally(()=>db.close());
