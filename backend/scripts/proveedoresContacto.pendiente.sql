-- Autorizado por el usuario y aplicado a forrajeria_saas el 2026-10-24.
-- Aplicado también a forrajeria_contenido_test con autorización específica.
-- Se conserva este archivo como referencia del SQL autorizado; no volver a
-- ejecutarlo directamente. aplicarContactoProveedores.js verifica qué columnas faltan.
-- El modelo, la API, la edición y la creación rápida ya utilizan estos campos.
ALTER TABLE proveedores
  ADD COLUMN whatsapp VARCHAR(50) NULL,
  ADD COLUMN observaciones TEXT NULL;
