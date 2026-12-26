const crypto = require('crypto');
module.exports = (req, res, next) => {
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ok:false,mensaje:'Webhook no configurado.'});
  const parts = Object.fromEntries(String(req.headers['x-signature'] || '').split(',').map(p => p.trim().split('=')));
  const id = req.query['data.id'], requestId = req.headers['x-request-id'];
  if (!id || !requestId || !parts.ts || !/^[a-f0-9]{64}$/i.test(parts.v1 || '')) return res.status(401).json({ok:false,mensaje:'Firma inválida.'});
  if (req.body.data?.id != null && String(req.body.data.id).toLowerCase() !== String(id).toLowerCase()) return res.status(401).json({ok:false,mensaje:'Recurso inconsistente.'});
  const manifest = `id:${String(id).toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  const expected = crypto.createHmac('sha256',secret).update(manifest).digest();
  if (!crypto.timingSafeEqual(expected,Buffer.from(parts.v1,'hex'))) return res.status(401).json({ok:false,mensaje:'Firma inválida.'});
  next();
};
