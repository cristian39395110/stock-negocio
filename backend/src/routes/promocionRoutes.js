const express = require("express");
const router = express.Router();
const promocionController = require("../controllers/promocionController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const suscripcionMiddleware = require("../middlewares/suscripcionMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);

router.get("/", promocionController.listarPromociones);
router.post("/", permitirRoles("dueño", "superadmin"), promocionController.crearPromocion);
router.put("/:id/estado", permitirRoles("dueño", "superadmin"), promocionController.cambiarEstadoPromocion);

module.exports = router;
