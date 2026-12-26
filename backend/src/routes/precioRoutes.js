const express = require("express");
const router = express.Router();
const precioController = require("../controllers/precioController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const suscripcionMiddleware = require("../middlewares/suscripcionMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);
router.use(permitirRoles("dueño", "superadmin")); // Solo Dueño o Superadmin

router.post("/actualizacion-masiva/simular", precioController.simularActualizacionMasiva);
router.post("/actualizacion-masiva/aplicar", precioController.aplicarActualizacionMasiva);
router.get("/historial", precioController.consultarHistorialPrecios);

module.exports = router;
