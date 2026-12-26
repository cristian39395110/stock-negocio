const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");

router.post("/login", authController.login);
router.get("/me", autenticar, authController.me);
router.get("/licencia-offline", autenticar, tenantMiddleware, authController.obtenerLicenciaOffline);

module.exports = router;
