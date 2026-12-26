// Rutas del promotor (vende el sistema). Solo ve y da de alta sus propios negocios.
const express = require("express");
const router = express.Router();
const autenticar = require("../middlewares/autenticar");
const permitirRoles = require("../middlewares/permitirRoles");
const promotor = require("../controllers/promotorController");

router.use(autenticar);
router.use(permitirRoles("promotor"));

router.get("/panel", promotor.panel);
router.post("/negocios", promotor.crearNegocio);

module.exports = router;
