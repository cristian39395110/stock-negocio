const router = require('express').Router();
const permitirRoles = require('../middlewares/permitirRoles');
const { Forrajeria } = require('../models');
const s = require('../services/carniceriaService');
router.use(require('../middlewares/autenticar'), require('../middlewares/tenantMiddleware'), require('../middlewares/suscripcionMiddleware'));
// Solo carnicerías, o negocios de otro rubro a los que el superadmin les dio la parte de carne.
router.use(async (req, res, next) => {
  try {
    const f = await Forrajeria.findByPk(req.forrajeriaId || 0, { attributes: ['rubro', 'vendeCarne'] });
    if (f && (f.rubro === 'carniceria' || f.vendeCarne)) return next();
    res.status(403).json({ ok: false, codigo: 'SIN_CARNE', mensaje: 'Este negocio no tiene la parte de carne.' });
  } catch (e) { next(e); }
});
const h = (fn, mensaje) => async (req, res) => {
  try { const r = await fn(req); res.json({ ok: true, ...(mensaje ? { mensaje } : {}), resultado: r ?? null }); }
  catch (e) { res.status(400).json({ ok: false, mensaje: e.message }); }
};
const dueno = permitirRoles('dueño', 'superadmin'), todos = permitirRoles('dueño', 'superadmin', 'vendedor');
router.get('/', todos, h(req => s.estado(req.forrajeriaId)));
router.get('/resumen', dueno, h(req => s.resumen(req.forrajeriaId, req.query)));
router.put('/modo', dueno, h(req => s.configurar(req.forrajeriaId, req.usuario, req.body), 'Listo.'));
router.put('/cortes', dueno, h(req => s.guardarCortes(req.forrajeriaId, req.usuario, req.body).then(() => null), 'Cortes y precios guardados.'));
router.post('/reses', dueno, h(req => s.recibir(req.forrajeriaId, req.usuario, req.body), 'Media res guardada.'));
// El vendedor puede sacar cortes de una media res que ya cargó el dueño: nunca más kilos de los que pesó. No ve costos.
router.post('/cortes', todos, h(req => s.sacarCorte(req.forrajeriaId, req.usuario, req.body), 'El corte ya se puede vender.'));
router.post('/reses/:id/terminar', dueno, h(req => s.terminar(req.forrajeriaId, req.usuario, req.params.id), 'Media res terminada.'));
router.put('/kilos', dueno, h(req => s.corregir(req.forrajeriaId, req.usuario, req.body), 'Kilos corregidos.'));
module.exports = router;
