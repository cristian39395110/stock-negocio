const { Op } = require('sequelize');
const { Forrajeria, Suscripcion, PagoSuscripcion } = require('../models');
const mp = require('./mercadoPagoService');
const { registrarPagoAprobado } = require('./suscripcionService');

// Registra un pago de Mercado Pago. Con `forrajeriaId` (cuando el pago se obtuvo desde la adhesión
// de ese comercio) no hace falta que el pago traiga referencia.
async function procesarPago(info, { forrajeriaId } = {}) {
  const reference = String(info.external_reference || info.metadata?.forrajeria_id || '');
  const cliente = forrajeriaId
    ? await Forrajeria.findByPk(forrajeriaId)
    : info.preapproval_id
      ? await Forrajeria.findOne({where:{mercadoPagoPreapprovalId:String(info.preapproval_id)}})
      : /^\d+$/.test(reference) ? await Forrajeria.findByPk(reference) : null;
  if (!cliente || (!forrajeriaId && reference && reference !== String(cliente.id))) throw new Error('El pago no corresponde a un cliente registrado.');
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

// Guarda la adhesión del comercio (cuando activó el pago desde su enlace).
async function vincularAdhesion(cliente, adhesionId) {
  await cliente.update({ mercadoPagoPreapprovalId: String(adhesionId) });
  await Suscripcion.update({ mercadoPagoPreapprovalId: String(adhesionId) }, { where: { forrajeriaId: cliente.id } });
}

async function procesarSuscripcion(id) {
  const info = await mp.consultarSuscripcion(id);
  const cliente = await Forrajeria.findOne({ where: { [Op.or]: [
    { mercadoPagoPreapprovalId: String(info.id) },
    ...(info.preapproval_plan_id ? [{ mercadoPagoPlanId: String(info.preapproval_plan_id) }] : [])
  ] } });
  const valida = cliente && (String(cliente.mercadoPagoPreapprovalId) === String(info.id)
    || (info.preapproval_plan_id && String(cliente.mercadoPagoPlanId) === String(info.preapproval_plan_id))
    || String(info.external_reference) === String(cliente.id));
  if (!valida) throw new Error('Suscripción sin referencia válida.');
  if (info.status === 'authorized' && String(cliente.mercadoPagoPreapprovalId) !== String(info.id)) await vincularAdhesion(cliente, info.id);
  if (info.status === 'cancelled' || info.status === 'paused') {
    const estado = info.status === 'cancelled' ? 'CANCELADA' : 'SUSPENDIDA';
    await cliente.update({estadoSuscripcion:estado});
    await Suscripcion.update({estado},{where:{forrajeriaId:cliente.id}});
  }
  return info;
}

// Revisa en Mercado Pago si el comercio ya activó el pago y registra sus cobros nuevos.
// La usan el control automático (cada 15 minutos) y la pantalla "Mi suscripción".
async function sincronizarPagoAutomatico(cliente, { traerCobros = true } = {}) {
  if (!process.env.MERCADOPAGO_ACCESS_TOKEN && !mp.mock) return { activo: !!cliente.mercadoPagoPreapprovalId };
  if (!cliente.mercadoPagoPreapprovalId && cliente.mercadoPagoPlanId) {
    const { results = [] } = await mp.buscarAdhesiones(cliente.mercadoPagoPlanId);
    const adhesion = results.find(a => a.status === 'authorized');
    if (adhesion) await vincularAdhesion(cliente, adhesion.id);
  }
  if (cliente.mercadoPagoPreapprovalId && traerCobros) {
    const { results = [] } = await mp.buscarCobros(cliente.mercadoPagoPreapprovalId);
    for (const cobro of results) {
      if (!cobro.payment?.id) continue;
      const ya = await PagoSuscripcion.findOne({ where: { mercadoPagoPaymentId: String(cobro.payment.id), estado: 'approved' } });
      if (ya) continue;
      try { await procesarPago(await mp.consultarPago(cobro.payment.id), { forrajeriaId: cliente.id }); }
      catch (e) { console.error(`Cobro ${cobro.payment.id} del comercio #${cliente.id}:`, e.message); }
    }
  }
  return { activo: !!cliente.mercadoPagoPreapprovalId };
}

module.exports = { procesarPago, procesarSuscripcion, sincronizarPagoAutomatico, vincularAdhesion };
