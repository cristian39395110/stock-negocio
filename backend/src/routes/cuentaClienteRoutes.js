const express = require('express');
const router = express.Router();
const controller = require('../controllers/cuentaClienteController');
const autenticar = require('../middlewares/autenticar');
const tenantMiddleware = require('../middlewares/tenantMiddleware');
const suscripcionMiddleware = require('../middlewares/suscripcionMiddleware');
const permitirRoles = require('../middlewares/permitirRoles');

// Fiados: el dueño y el empleado pueden cargar clientes, fiar, ver las cuentas y cobrar.
router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);
router.use(permitirRoles('dueño', 'vendedor', 'superadmin'));
router.use((req, res, next) => {
  if (!Number.isSafeInteger(req.forrajeriaId) || req.forrajeriaId <= 0) return res.status(400).json({ ok: false, mensaje: 'Seleccioná un comercio válido.' });
  next();
});

router.get('/', controller.listar);
router.post('/', controller.crear);
router.post('/pagos/:id/anular', controller.anularPago);
router.post('/sincronizar-plazos', controller.sincronizarPlazos);
router.get('/:id', controller.ficha);
router.put('/:id', controller.actualizar);
router.post('/:id/pagos', controller.registrarPago);
router.post('/:id/plazo', controller.extenderPlazo);

module.exports = router;
