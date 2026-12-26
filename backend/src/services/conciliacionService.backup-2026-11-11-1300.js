const { Forrajeria, Suscripcion, PagoSuscripcion } = require('../models');
const mp = require('./mercadoPagoService');
const { registrarPagoAprobado } = require('./suscripcionService');
async function procesarPago(info) {
  const reference = String(info.external_reference || info.metadata?.forrajeria_id || '');
  const cliente = info.preapproval_id
    ? await Forrajeria.findOne({where:{mercadoPagoPreapprovalId:String(info.preapproval_id)}})
    : /^\d+$/.test(reference) ? await Forrajeria.findByPk(reference) : null;
  if (!cliente || (reference && reference !== String(cliente.id))) throw new Error('El pago no corresponde a un cliente registrado.');
  if (info.currency_id !== 'ARS' || !Number.isFinite(Number(info.transaction_amount)) || Number(info.transaction_amount) < Number(cliente.precioMensual)) throw new Error('Moneda o importe de suscripción incorrecto.');
  if (info.status === 'approved') return registrarPagoAprobado({
    forrajeriaId:cliente.id, mercadoPagoPaymentId:String(info.id), monto:info.transaction_amount,
    moneda:info.currency_id, fechaAprobacion:new Date(info.date_approved), payloadRaw:info
  });
  if (['pending','rejected','cancelled','refunded'].includes(info.status)) {
    const [pago] = await PagoSuscripcion.findOrCreate({where:{mercadoPagoPaymentId:String(info.id)},defaults:{forrajeriaId:cliente.id,monto:info.transaction_amount,moneda:info.currency_id,estado:info.status}});
    if (pago.estado !== 'approved') await pago.update({estado:info.status,detalleEstado:info.status_detail});
  }
}
async function procesarSuscripcion(id) {
  const info = await mp.consultarSuscripcion(id);
  const cliente = await Forrajeria.findOne({where:{mercadoPagoPreapprovalId:String(info.id)}});
  if (!cliente || String(info.external_reference) !== String(cliente.id)) throw new Error('Suscripción sin referencia válida.');
  if (info.status === 'cancelled' || info.status === 'paused') {
    const estado = info.status === 'cancelled' ? 'CANCELADA' : 'SUSPENDIDA';
    await cliente.update({estadoSuscripcion:estado});
    await Suscripcion.update({estado},{where:{forrajeriaId:cliente.id}});
  }
  return info;
}
module.exports = { procesarPago, procesarSuscripcion };
