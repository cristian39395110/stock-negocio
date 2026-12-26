const express = require("express");
const router = express.Router();
const usuarioController = require("../controllers/usuarioController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);

// Dueño y superadmin pueden administrar usuarios de su forrajería
router.get("/", permitirRoles("dueño", "superadmin"), usuarioController.listarUsuarios);
router.post("/vendedores", permitirRoles("dueño", "superadmin"), usuarioController.crearVendedor);
router.put("/:id/estado", permitirRoles("dueño", "superadmin"), usuarioController.cambiarEstadoUsuario);

module.exports = router;
