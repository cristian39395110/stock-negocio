const jwt = require('jsonwebtoken');
const service = require('../services/cuentaClienteService');
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!';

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
/**
 * Extensiones de plazo hechas sin internet. Igual que las ventas offline: solo se aceptan las hechas
 * dentro del permiso offline del usuario (que vence, como máximo, a las 48 h del vencimiento del sistema).
 */
exports.sincronizarPlazos = async (req, res) => {
  const { tokenOffline, plazos = [] } = req.body || {};
  if (!tokenOffline) return res.status(401).json({ ok: false, mensaje: 'Token de autorización offline requerido.' });
  let permiso;
  try { permiso = jwt.verify(tokenOffline, JWT_SECRET, { ignoreExpiration: true, algorithms: ['HS256'] }); }
  catch { return res.status(401).json({ ok: false, mensaje: 'La autorización offline expiró o es inválida.' }); }
  if (permiso.tipo !== 'OFFLINE_SALES_AUTHORIZATION' || permiso.usuarioId !== req.usuario.id || permiso.forrajeriaId !== req.forrajeriaId) {
    return res.status(403).json({ ok: false, mensaje: 'La autorización no corresponde a este negocio.' });
  }
  if (!Array.isArray(plazos) || plazos.length > 200) return res.status(400).json({ ok: false, mensaje: 'Lote de plazos inválido.' });
  const resultados = [];
  for (const p of plazos) {
    try {
      const fecha = new Date(p?.fechaOffline).getTime();
      if (!Number.isFinite(fecha) || fecha < new Date(permiso.emitidoEl).getTime() || fecha >= new Date(permiso.validoHasta).getTime()) throw new Error('Extensión fuera de la autorización offline.');
      const r = await service.sincronizarPlazo(req.forrajeriaId, req.usuario, p);
      resultados.push({ offlineUuid: p.offlineUuid, ...r });
    } catch (e) {
      resultados.push({ offlineUuid: p?.offlineUuid, status: 'error', mensaje: e.message });
    }
  }
  res.json({ ok: true, resultados });
};
exports.registrarPago = wrap(async (req, res) => {
  const r = await service.registrarPago(req.forrajeriaId, req.usuario, req.params.id, req.body);
  res.status(201).json({ ok: true, mensaje: `Pago registrado. ${r.cliente} ahora debe $${r.deudaPosterior}.`, ...r });
});
exports.anularPago = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Pago anulado: la deuda volvió a quedar como estaba.', pago: await service.anularPago(req.forrajeriaId, req.usuario, req.params.id, req.body) }));
