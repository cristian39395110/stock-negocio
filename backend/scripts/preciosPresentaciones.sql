-- Autorizado y aplicado el 24/10/2026 en forrajeria_saas y forrajeria_contenido_test.
-- No ejecutar automáticamente ni repetir en otra base sin autorización.
-- Aplicar en cada base autorizada, con respaldo previo.
-- precioVenta ya existe y se conserva, al igual que todos los registros e históricos.
ALTER TABLE presentaciones_producto
  ADD COLUMN modoPrecio ENUM('manual','porcentaje') NOT NULL DEFAULT 'manual',
  ADD COLUMN porcentajeRecargo DECIMAL(10,2) NULL,
  ADD COLUMN redondeoPrecio SMALLINT UNSIGNED NOT NULL DEFAULT 0;
