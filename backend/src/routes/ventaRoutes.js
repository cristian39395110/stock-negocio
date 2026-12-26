const express = require("express");
const router = express.Router();
const ventaController = require("../controllers/ventaController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const suscripcionMiddleware = require("../middlewares/suscripcionMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);

// Ventas comerciales
router.get("/", ventaController.listarVentas);
router.post('/cotizar',require('../controllers/ventaComercialController').simular);
router.post("/", ventaController.crearVenta);
router.post("/sincronizar-offline", ventaController.sincronizarVentasOffline);

// Dueño: cualquier venta del negocio. Vendedor: solo las propias (lo controla el servicio).
router.post("/:id/anular", permitirRoles("dueño", "superadmin", "vendedor"), ventaController.anularVenta);

module.exports = router;
