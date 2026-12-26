-- Autorizado por el usuario y aplicado en forrajeria_saas el 2026-10-25.
-- Se conserva el nombre del archivo para mantener la referencia al SQL revisado.
-- Los movimientos anteriores mantienen el comportamiento histórico de efectivo.
-- No modifica importes, acumulados ni cierres de cajas.
ALTER TABLE `movimientos_caja`
  ADD COLUMN `medioPago`
    ENUM('efectivo', 'transferencia', 'billetera_virtual')
    NOT NULL DEFAULT 'efectivo' AFTER `tipo`;
