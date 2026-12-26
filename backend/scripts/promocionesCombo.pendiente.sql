-- PENDIENTE DE AUTORIZACION. Agrega la tabla de productos de las promociones combo.
-- Solo crea una tabla nueva: no modifica tablas ni datos existentes.
CREATE TABLE promocion_items (
  id INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
  forrajeriaId INT(11) NOT NULL,
  promocionId INT(11) NOT NULL,
  productoId INT(11) NOT NULL,
  presentacionId INT(11) NOT NULL,
  cantidad DECIMAL(14,3) NOT NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  KEY ix_promocion_items (forrajeriaId,promocionId),
  FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (`promocionId`) REFERENCES `promociones` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (`presentacionId`) REFERENCES `presentaciones_producto` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
