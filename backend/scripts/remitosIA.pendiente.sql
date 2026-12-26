-- PENDIENTE DE AUTORIZACION. NO EJECUTADO. DDL MySQL no es transaccional.

-- Realizar respaldo y verificar nuevamente metadatos antes de aplicar.

ALTER TABLE `proveedores` ADD UNIQUE INDEX `uq_remito_proveedores` (`forrajeriaId`,`id`);

ALTER TABLE `productos` ADD UNIQUE INDEX `uq_remito_productos` (`forrajeriaId`,`id`);

ALTER TABLE `presentaciones_producto` ADD UNIQUE INDEX `uq_remito_presentaciones_producto` (`forrajeriaId`,`productoId`,`id`);

ALTER TABLE `stock_movimientos` ADD UNIQUE INDEX `uq_remito_stock_movimientos` (`forrajeriaId`,`productoId`,`id`);

CREATE TABLE remitos_ia (
id INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY, forrajeriaId INT(11) NOT NULL, usuarioId INT(11) NOT NULL, proveedorId INT(11) NULL,
estado VARCHAR(24) NOT NULL DEFAULT 'analizado', claveIdempotencia CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, hashImagenes CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
tipoComprobante VARCHAR(30) NULL, numeroComprobante VARCHAR(120) NULL, fechaComprobante DATE NULL, totalComprobante DECIMAL(14,2) NULL,
claveComprobanteConfirmado CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL, datosDocumento JSON NULL, versionRevision INT UNSIGNED NOT NULL DEFAULT 1,
confirmadoPorUsuarioId INT(11) NULL, confirmadoEn DATETIME NULL, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL,
UNIQUE KEY uq_remito_tenant_id (forrajeriaId,id), UNIQUE KEY uq_remito_reintento (forrajeriaId,claveIdempotencia), UNIQUE KEY uq_remito_comprobante (forrajeriaId,claveComprobanteConfirmado),
KEY ix_remito_fotos (forrajeriaId,hashImagenes), KEY ix_remito_estado (forrajeriaId,estado,createdAt), KEY ix_remito_numero (forrajeriaId,proveedorId,numeroComprobante),
FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`proveedorId`) REFERENCES `proveedores` (`forrajeriaId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`usuarioId`) REFERENCES `usuarios` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`confirmadoPorUsuarioId`) REFERENCES `usuarios` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE remitos_ia_detalle (
id INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY, forrajeriaId INT(11) NOT NULL, remitoId INT(11) NOT NULL, filaNumero INT UNSIGNED NOT NULL,
productoId INT(11) NULL, presentacionId INT(11) NULL, stockMovimientoId INT(11) NULL,
descripcionOriginal TEXT NOT NULL, datosExtraidos JSON NOT NULL, revision JSON NULL, cantidad DECIMAL(14,3) NULL, costoCompra DECIMAL(14,4) NULL,
estadoRevision VARCHAR(32) NOT NULL DEFAULT 'pendiente_revision', excluido BOOLEAN NOT NULL DEFAULT FALSE, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL,
UNIQUE KEY uq_remito_fila (remitoId,filaNumero), UNIQUE KEY uq_remito_movimiento (stockMovimientoId), KEY ix_remito_detalle (forrajeriaId,remitoId), KEY ix_remito_producto (forrajeriaId,productoId,presentacionId),
FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`remitoId`) REFERENCES `remitos_ia` (`forrajeriaId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`productoId`) REFERENCES `productos` (`forrajeriaId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`productoId`,`presentacionId`) REFERENCES `presentaciones_producto` (`forrajeriaId`,`productoId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`productoId`,`stockMovimientoId`) REFERENCES `stock_movimientos` (`forrajeriaId`,`productoId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE asociaciones_producto_proveedor (
id INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY, forrajeriaId INT(11) NOT NULL, proveedorId INT(11) NOT NULL, productoId INT(11) NOT NULL, presentacionId INT(11) NOT NULL, confirmadoPorUsuarioId INT(11) NOT NULL,
descripcionOriginal TEXT NOT NULL, codigoProveedor VARCHAR(100) NULL, evidencia JSON NOT NULL, claveAsociacion CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL,
UNIQUE KEY uq_asociacion_proveedor (forrajeriaId,proveedorId,claveAsociacion), KEY ix_asociacion_codigo (forrajeriaId,proveedorId,codigoProveedor), KEY ix_asociacion_producto (forrajeriaId,productoId,presentacionId),
FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`proveedorId`) REFERENCES `proveedores` (`forrajeriaId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`productoId`) REFERENCES `productos` (`forrajeriaId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`forrajeriaId`,`productoId`,`presentacionId`) REFERENCES `presentaciones_producto` (`forrajeriaId`,`productoId`,`id`) ON DELETE RESTRICT ON UPDATE RESTRICT, FOREIGN KEY (`confirmadoPorUsuarioId`) REFERENCES `usuarios` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
