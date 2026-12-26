const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const limitarIntentosLogin = require("../middlewares/limitarIntentosLogin");

// Bloquea temporalmente a quien prueba contraseñas una y otra vez.
router.post("/login", limitarIntentosLogin, authController.login);
router.get("/me", autenticar, authController.me);
router.get("/licencia-offline", autenticar, tenantMiddleware, authController.obtenerLicenciaOffline);

module.exports = router;
