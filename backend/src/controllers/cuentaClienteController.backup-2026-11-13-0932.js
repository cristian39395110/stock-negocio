const service = require('../services/cuentaClienteService');

// Errores de validación del servicio → 400 con su mensaje; errores inesperados → 500 genérico.
const wrap = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e?.name?.startsWith?.('Sequelize') && !e.message?.startsWith('Validation')) {
      console.error('Error en fiados:', e);
      return res.status(500).json({ ok: false, mensaje: 'Error interno al procesar el fiado.' });
    }
    res.status(400).json({ ok: false, mensaje: e.message });
  }
};

exports.listar = wrap(async (req, res) => res.json({ ok: true, ...(await service.listar(req.forrajeriaId, req.query)) }));
exports.ficha = wrap(async (req, res) => res.json({ ok: true, ...(await service.ficha(req.forrajeriaId, req.params.id)) }));
exports.crear = wrap(async (req, res) => res.status(201).json({ ok: true, mensaje: 'Cliente cargado.', cliente: await service.crear(req.forrajeriaId, req.usuario, req.body) }));
exports.actualizar = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Datos guardados.', cliente: await service.actualizar(req.forrajeriaId, req.usuario, req.params.id, req.body) }));
exports.extenderPlazo = wrap(async (req, res) => {
  const cliente = await service.extenderPlazo(req.forrajeriaId, req.usuario, req.params.id, req.body);
  res.json({ ok: true, mensaje: `Plazo extendido: ${cliente.nombre} paga hasta el ${String(cliente.fechaLimitePago).split('-').reverse().join('/')}. Le queda avisado al dueño.`, cliente });
});
exports.registrarPago = wrap(async (req, res) => {
  const r = await service.registrarPago(req.forrajeriaId, req.usuario, req.params.id, req.body);
  res.status(201).json({ ok: true, mensaje: `Pago registrado. ${r.cliente} ahora debe $${r.deudaPosterior}.`, ...r });
});
exports.anularPago = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Pago anulado: la deuda volvió a quedar como estaba.', pago: await service.anularPago(req.forrajeriaId, req.usuario, req.params.id, req.body) }));
