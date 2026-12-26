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
          if (process.env.MERCADOPAGO_ACCESS_TOKEN && f.mercadoPagoPreapprovalId) {
            const mp = require('../services/mercadoPagoService');
            const { procesarPago } = require('../services/conciliacionService');
            const pagos = await mp.buscarPagos(f.id);
            for (const pago of pagos.results || []) await procesarPago(await mp.consultarPago(pago.id));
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
