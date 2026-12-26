const express = require("express");
const router = express.Router();
const mercadoPagoWebhookController = require("../controllers/mercadoPagoWebhookController");

// Endpoint público para notificaciones oficiales de Mercado Pago
router.post("/webhook", require('../middlewares/mercadoPagoFirmaMiddleware'), mercadoPagoWebhookController.recibirWebhook);

module.exports = router;
