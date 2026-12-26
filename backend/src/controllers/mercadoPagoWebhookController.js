const mp = require('../services/mercadoPagoService');
const { procesarPago, procesarSuscripcion } = require('../services/conciliacionService');
const recibirWebhook = async (req,res) => {
  const id = req.query['data.id'];
  const tipo = req.body.type;
  try {
    if (tipo === 'payment') await procesarPago(await mp.consultarPago(id));
    else if (tipo === 'subscription_authorized_payment') {
      const cobro = await mp.consultarCobro(id);
      // El cobro mensual trae la adhesión: con ella se sabe de qué comercio es el pago.
      const { Forrajeria } = require('../models');
      let cliente = cobro.preapproval_id ? await Forrajeria.findOne({ where: { mercadoPagoPreapprovalId: String(cobro.preapproval_id) } }) : null;
      // Primer cobro antes de haber visto la adhesión: se la vincula ahora (por su plan).
      if (!cliente && cobro.preapproval_id) {
        await procesarSuscripcion(cobro.preapproval_id);
        cliente = await Forrajeria.findOne({ where: { mercadoPagoPreapprovalId: String(cobro.preapproval_id) } });
      }
      if (cobro.payment?.id) await procesarPago(await mp.consultarPago(cobro.payment.id), cliente ? { forrajeriaId: cliente.id } : {});
    }
    else if (tipo === 'subscription_preapproval') await procesarSuscripcion(id);
    return res.status(200).json({ok:true});
  } catch (error) {
    console.error('Error procesando notificación de Mercado Pago:',error.message);
    return res.status(503).json({ok:false,mensaje:'No se pudo procesar la notificación. Reintentar.'});
  }
};
module.exports = { recibirWebhook };
