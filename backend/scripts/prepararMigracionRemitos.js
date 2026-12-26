// Genera archivos locales. Nunca ejecuta DDL ni importa modelos.
const fs=require('node:fs');
const path=require('node:path');
const inspeccionar=require('./inspeccionarEsquemaRemitos');
const db=require('../src/config/database');
function generar(meta){
  const tablas=['forrajerias','usuarios','proveedores','productos','presentaciones_producto','stock_movimientos'];
  for(const tabla of tablas){if(meta.motores.find(t=>t.TABLE_NAME===tabla)?.ENGINE!=='InnoDB')throw new Error(`Motor incompatible: ${tabla}`);}
  const tipo=(tabla,col)=>{const t=meta.columnas.find(c=>c.TABLE_NAME===tabla&&c.COLUMN_NAME===col)?.COLUMN_TYPE;if(!/^int(?:\(\d+\))?(?: unsigned)?$/i.test(t||''))throw new Error(`Verificar tipo ${tabla}.${col}`);return t.toUpperCase();};
  const int=tipo('forrajerias','id');
  for(const tabla of tablas){if(tipo(tabla,'id')!==int)throw new Error(`Identificador incompatible: ${tabla}`);if(tabla!=='forrajerias'&&tipo(tabla,'forrajeriaId')!==int)throw new Error(`Tenant incompatible: ${tabla}`);}
  for(const tabla of ['presentaciones_producto','stock_movimientos'])if(tipo(tabla,'productoId')!==int)throw new Error(`Producto incompatible: ${tabla}`);
  const q=s=>'`'+s+'`';const sql=['-- PENDIENTE DE AUTORIZACION. NO EJECUTADO. DDL MySQL no es transaccional.', '-- Realizar respaldo y verificar nuevamente metadatos antes de aplicar.'];
  const indices=[['proveedores',['forrajeriaId','id']],['productos',['forrajeriaId','id']],['presentaciones_producto',['forrajeriaId','productoId','id']],['stock_movimientos',['forrajeriaId','productoId','id']]];
  for(const [tabla,cols] of indices){const groups=new Map();for(const i of meta.indices.filter(i=>i.TABLE_NAME===tabla&&!i.NON_UNIQUE)){if(!groups.has(i.INDEX_NAME))groups.set(i.INDEX_NAME,[]);groups.get(i.INDEX_NAME).push(i);}
    const existe=[...groups.values()].some(g=>g.sort((a,b)=>a.SEQ_IN_INDEX-b.SEQ_IN_INDEX).map(i=>i.COLUMN_NAME).join(',')===cols.join(','));
    if(!existe)sql.push(`ALTER TABLE ${q(tabla)} ADD UNIQUE INDEX ${q('uq_remito_'+tabla)} (${cols.map(q).join(',')});`);
  }
  const fk=(cols,tabla,refs)=>`FOREIGN KEY (${cols.map(q).join(',')}) REFERENCES ${q(tabla)} (${refs.map(q).join(',')}) ON DELETE RESTRICT ON UPDATE RESTRICT`;
  const tenant=fk(['forrajeriaId'],'forrajerias',['id']);
  const proveedor=fk(['forrajeriaId','proveedorId'],'proveedores',['forrajeriaId','id']);
  const producto=fk(['forrajeriaId','productoId'],'productos',['forrajeriaId','id']);
  const presentacion=fk(['forrajeriaId','productoId','presentacionId'],'presentaciones_producto',['forrajeriaId','productoId','id']);
  const timestamps='createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL';
  sql.push(`CREATE TABLE remitos_ia (
id ${int} NOT NULL AUTO_INCREMENT PRIMARY KEY, forrajeriaId ${int} NOT NULL, usuarioId ${int} NOT NULL, proveedorId ${int} NULL,
estado VARCHAR(24) NOT NULL DEFAULT 'analizado', claveIdempotencia CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, hashImagenes CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
tipoComprobante VARCHAR(30) NULL, numeroComprobante VARCHAR(120) NULL, fechaComprobante DATE NULL, totalComprobante DECIMAL(14,2) NULL,
claveComprobanteConfirmado CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL, datosDocumento JSON NULL, versionRevision INT UNSIGNED NOT NULL DEFAULT 1,
confirmadoPorUsuarioId ${int} NULL, confirmadoEn DATETIME NULL, ${timestamps},
UNIQUE KEY uq_remito_tenant_id (forrajeriaId,id), UNIQUE KEY uq_remito_reintento (forrajeriaId,claveIdempotencia), UNIQUE KEY uq_remito_comprobante (forrajeriaId,claveComprobanteConfirmado),
KEY ix_remito_fotos (forrajeriaId,hashImagenes), KEY ix_remito_estado (forrajeriaId,estado,createdAt), KEY ix_remito_numero (forrajeriaId,proveedorId,numeroComprobante),
${tenant}, ${proveedor}, ${fk(['usuarioId'],'usuarios',['id'])}, ${fk(['confirmadoPorUsuarioId'],'usuarios',['id'])}
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  sql.push(`CREATE TABLE remitos_ia_detalle (
id ${int} NOT NULL AUTO_INCREMENT PRIMARY KEY, forrajeriaId ${int} NOT NULL, remitoId ${int} NOT NULL, filaNumero INT UNSIGNED NOT NULL,
productoId ${int} NULL, presentacionId ${int} NULL, stockMovimientoId ${int} NULL,
descripcionOriginal TEXT NOT NULL, datosExtraidos JSON NOT NULL, revision JSON NULL, cantidad DECIMAL(14,3) NULL, costoCompra DECIMAL(14,4) NULL,
estadoRevision VARCHAR(32) NOT NULL DEFAULT 'pendiente_revision', excluido BOOLEAN NOT NULL DEFAULT FALSE, ${timestamps},
UNIQUE KEY uq_remito_fila (remitoId,filaNumero), UNIQUE KEY uq_remito_movimiento (stockMovimientoId), KEY ix_remito_detalle (forrajeriaId,remitoId), KEY ix_remito_producto (forrajeriaId,productoId,presentacionId),
${tenant}, ${fk(['forrajeriaId','remitoId'],'remitos_ia',['forrajeriaId','id'])}, ${producto}, ${presentacion}, ${fk(['forrajeriaId','productoId','stockMovimientoId'],'stock_movimientos',['forrajeriaId','productoId','id'])}
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  sql.push(`CREATE TABLE asociaciones_producto_proveedor (
id ${int} NOT NULL AUTO_INCREMENT PRIMARY KEY, forrajeriaId ${int} NOT NULL, proveedorId ${int} NOT NULL, productoId ${int} NOT NULL, presentacionId ${int} NOT NULL, confirmadoPorUsuarioId ${int} NOT NULL,
descripcionOriginal TEXT NOT NULL, codigoProveedor VARCHAR(100) NULL, evidencia JSON NOT NULL, claveAsociacion CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ${timestamps},
UNIQUE KEY uq_asociacion_proveedor (forrajeriaId,proveedorId,claveAsociacion), KEY ix_asociacion_codigo (forrajeriaId,proveedorId,codigoProveedor), KEY ix_asociacion_producto (forrajeriaId,productoId,presentacionId),
${tenant}, ${proveedor}, ${producto}, ${presentacion}, ${fk(['confirmadoPorUsuarioId'],'usuarios',['id'])}
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  return sql.join('\n\n')+'\n';
}
if(require.main===module)(async()=>{try{const meta=await inspeccionar();const sql=generar(meta);const dir=path.resolve(__dirname,'../../docs');fs.writeFileSync(path.join(dir,'ESQUEMA_REMITOS_VERIFICADO.json'),JSON.stringify(meta,null,2));fs.writeFileSync(path.join(__dirname,'remitosIA.pendiente.sql'),sql);console.log('Metadatos verificados. SQL generado localmente; NO ejecutado.');}catch(e){console.error('No se generó migración:',e.message);process.exitCode=1;}finally{await db.close();}})();
module.exports={generar};
