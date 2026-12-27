const express = require("express");
const router = express.Router();
const usuarioController = require("../controllers/usuarioController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);

// Cada usuario puede cambiar su propio modo fácil.
router.put("/mi-modo-facil", usuarioController.cambiarMiModoFacil);
// Dueño y superadmin pueden administrar usuarios de su forrajería
router.get("/", permitirRoles("dueño", "superadmin"), usuarioController.listarUsuarios);
router.post("/vendedores", permitirRoles("dueño", "superadmin"), usuarioController.crearVendedor);
router.put("/:id/estado", permitirRoles("dueño", "superadmin"), usuarioController.cambiarEstadoUsuario);
router.put("/:id/modo-facil", permitirRoles("dueño", "superadmin"), usuarioController.cambiarModoFacil);

module.exports = router;
