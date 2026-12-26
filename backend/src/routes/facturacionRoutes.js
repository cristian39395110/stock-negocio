const express = require('express');
const router = express.Router();
const controller = require('../controllers/facturacionController');
const autenticar = require('../middlewares/autenticar');
const tenantMiddleware = require('../middlewares/tenantMiddleware');
const suscripcionMiddleware = require('../middlewares/suscripcionMiddleware');
const permitirRoles = require('../middlewares/permitirRoles');

// Factura electrónica (ARCA).
// Configurar ARCA y anular facturas: solo el dueño. Facturar una venta y ver comprobantes: también el vendedor.
router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);
router.use((req, res, next) => {
  if (!Number.isSafeInteger(req.forrajeriaId) || req.forrajeriaId <= 0) return res.status(400).json({ ok: false, mensaje: 'Seleccioná un comercio válido.' });
  next();
});

const todos = permitirRoles('dueño', 'vendedor', 'superadmin');
const dueno = permitirRoles('dueño', 'superadmin');

router.get('/configuracion', todos, controller.obtener);
router.put('/configuracion', dueno, controller.guardarDatos);
router.post('/configuracion/pedido', dueno, controller.generarPedido);
router.post('/configuracion/certificado', dueno, express.json({ limit: '64kb' }), controller.cargarCertificado);
router.post('/configuracion/probar', dueno, controller.probar);
router.post('/configuracion/activar', dueno, controller.activar);
router.post('/configuracion/desactivar', dueno, controller.desactivar);

router.get('/comprobantes', todos, controller.listar);
router.get('/comprobantes/:id', todos, controller.detalle);
router.post('/comprobantes/:id/anular', dueno, controller.anular);
router.get('/ventas', todos, controller.deVentas);
router.post('/ventas/:ventaId/facturar', todos, controller.facturarVenta);

module.exports = router;
