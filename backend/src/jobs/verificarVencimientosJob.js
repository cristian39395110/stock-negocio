const cron = require("node-cron");
const { Forrajeria } = require("../models");
const { evaluarEstadoVencimiento } = require("../services/suscripcionService");

/**
 * Tarea periódica de conciliación y control de vencimientos.
 * Se ejecuta automáticamente cada 15 minutos en segundo plano.
 */
const iniciarJobVencimientos = () => {
  // Ejecución cada 15 minutos
  cron.schedule("*/15 * * * *", async () => {
    try {
      console.log(`[Job Vencimientos] Evaluando vencimientos de forrajerías: ${new Date().toISOString()}`);
      const forrajerias = await Forrajeria.findAll({
        where: { activa: true }
      });

      for (const f of forrajerias) {
        try {
          await evaluarEstadoVencimiento(f.id);
          // Pago automático: detecta si el comercio lo activó desde su enlace y registra los cobros nuevos.
          if (process.env.MERCADOPAGO_ACCESS_TOKEN && (f.mercadoPagoPreapprovalId || f.mercadoPagoPlanId) && f.estadoSuscripcion !== 'CANCELADA') {
            const { sincronizarPagoAutomatico } = require('../services/conciliacionService');
            await sincronizarPagoAutomatico(f);
          }
        } catch (errForrajeria) {
          console.error(`Error evaluando vencimiento de forrajeria #${f.id}:`, errForrajeria.message);
        }
      }
    } catch (error) {
      console.error("Error general en job de vencimientos:", error);
    }
  });

  console.log("Cron job de verificación de vencimientos y tolerancias programado (cada 15 min).");
};

module.exports = iniciarJobVencimientos;
