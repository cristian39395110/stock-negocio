const express = require("express");
const router = express.Router();
const suscripcionController = require("../controllers/suscripcionController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);

// El dueño puede consultar su estado de suscripción y enlaces de pago
router.get("/mi-suscripcion", permitirRoles("dueño", "superadmin"), suscripcionController.obtenerMiSuscripcion);
router.post('/estado', permitirRoles('dueño','superadmin'), suscripcionController.cambiarEstado);
if (process.env.NODE_ENV === "test" && process.env.MERCADOPAGO_MOCK === "true") {
  router.post("/simular-pago-test", permitirRoles("superadmin"), suscripcionController.simularPagoExitosoTest);
}

module.exports = router;
