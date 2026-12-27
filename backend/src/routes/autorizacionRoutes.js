const router = require('express').Router();
const servicio = require('../services/autorizacionService');
const permitirRoles = require('../middlewares/permitirRoles');
router.use(require('../middlewares/autenticar'), require('../middlewares/tenantMiddleware'), require('../middlewares/suscripcionMiddleware'));
// Nunca 401: la pantalla lo tomaría como sesión vencida y sacaría al vendedor.
const responder = fn => async (req, res) => {
  try { res.json({ ok: true, ...(await fn(req)) }); }
  catch (e) {
    if (!e.status && String(e.name).startsWith('Sequelize')) { console.error('Error en autorizaciones:', e); return res.status(500).json({ ok: false, mensaje: 'No se pudo comprobar la clave. Probá de nuevo.' }); }
    res.status(e.status || 400).json({ ok: false, mensaje: e.message, ...(e.codigo ? { codigo: e.codigo } : {}) });
  }
};
router.post('/', permitirRoles('vendedor'), responder(req => servicio.pedir(req.forrajeriaId, req.usuario, req.body)));
router.get('/', permitirRoles('dueño', 'superadmin'), responder(async req => ({ autorizaciones: await servicio.historial(req.forrajeriaId) })));
module.exports = router;
