-- Autorizado y aplicado el 2026-10-24 mediante aplicarContenidoFisico.js.
-- Referencia del cambio; no volver a ejecutar si ya existen las columnas.
-- Verificar primero SHOW COLUMNS FROM productos para evitar columnas duplicadas.
ALTER TABLE `productos`
  ADD COLUMN `contenidoFisico` DECIMAL(14,3) NULL,
  ADD COLUMN `unidadMedida` VARCHAR(60) NULL,
  ADD COLUMN `tipoEnvase` VARCHAR(60) NULL;
