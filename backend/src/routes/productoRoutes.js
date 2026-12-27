const express = require("express");
const router = express.Router();
const comercial=require('../controllers/productoComercialController');
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const suscripcionMiddleware = require("../middlewares/suscripcionMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);

// Foto sugerida por nombre para productos sin código (solo lectura; antes de "/:id").
router.get("/foto-por-nombre", permitirRoles("dueño", "superadmin"), require('../controllers/imagenProductoController').buscarPorNombre);

// Vendedores y dueños pueden listar y consultar
router.get("/", comercial.listar);
router.get("/:id", comercial.obtener);

// Solo dueño (o superadmin) puede crear, modificar precios/costos y stock
router.post("/", permitirRoles("dueño", "superadmin"), comercial.crear);
// Llegó mercadería (escanear y contar): toda la lista junta.
// El vendedor también cuenta lo que llegó, pero el servicio le exige la clave del dueño.
router.post("/ingreso-mercaderia", permitirRoles("dueño", "superadmin", "vendedor"), comercial.ingresarMercaderia);
router.put("/:id", permitirRoles("dueño", "superadmin"), comercial.actualizar);
router.post("/:id/stock", permitirRoles("dueño", "superadmin"), comercial.ajustar);
router.delete("/:id", permitirRoles("dueño", "superadmin"), comercial.eliminar);

// Foto del producto
const imagenes = require('../controllers/imagenProductoController');
router.post("/:id/imagen", permitirRoles("dueño", "superadmin"), imagenes.subir);
router.delete("/:id/imagen", permitirRoles("dueño", "superadmin"), imagenes.quitar);

module.exports = router;
