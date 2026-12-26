const express = require("express");
const router = express.Router();
const cajaController = require("../controllers/cajaController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const suscripcionMiddleware = require("../middlewares/suscripcionMiddleware");

router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);

router.get("/actual", cajaController.obtenerCajaActual);
router.post("/abrir", cajaController.abrirCaja);
router.post("/:id/movimiento", cajaController.registrarMovimientoManual);
router.post("/:id/cerrar", cajaController.cerrarCaja);
router.get("/historial", cajaController.historialCajas);

router.get("/:id", cajaController.detalleCaja);

module.exports = router;
