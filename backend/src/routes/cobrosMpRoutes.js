// Cobros del comercio: datos para transferencias (alias) y Mercado Pago vinculado (QR y aviso de pagos).
const express = require('express');
const router = express.Router();
const autenticar = require('../middlewares/autenticar');
const tenantMiddleware = require('../middlewares/tenantMiddleware');
const suscripcionMiddleware = require('../middlewares/suscripcionMiddleware');
const permitirRoles = require('../middlewares/permitirRoles');
const mp = require('../services/mercadoPagoComercioService');
const { Forrajeria } = require('../models');

const responder = fn => async (req, res) => {
  try { await fn(req, res); } catch (e) { res.status(e.status || 400).json({ ok: false, mensaje: e.message }); }
};
const escapar = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Página simple para el celular que escaneó el QR de vinculación.
const pagina = (titulo, texto, ok) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapar(titulo)}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:${ok ? '#f0fdf4' : '#fef2f2'};color:#0f172a}
main{max-width:420px;margin:24px;padding:28px;border-radius:16px;background:#fff;box-shadow:0 10px 30px rgba(15,23,42,.12);text-align:center}
h1{margin:0 0 10px;font-size:24px;color:${ok ? '#166534' : '#b91c1c'}}p{margin:0;font-size:17px;line-height:1.5}</style></head>
<body><main><h1>${escapar(titulo)}</h1><p>${escapar(texto)}</p></main></body></html>`;

// ---------- Público: lo abre el celular al escanear el QR ----------
router.get('/oauth/inicio', (req, res) => {
  try {
    if (!mp.habilitado()) throw new Error('La conexión con Mercado Pago todavía no está habilitada en el sistema.');
    res.redirect(302, mp.urlAutorizacion(req.query.s));
  } catch (e) {
    res.status(400).type('html').send(pagina('No se pudo vincular', e.message, false));
  }
});

router.get('/oauth/callback', async (req, res) => {
  try {
    if (req.query.error) throw new Error('No se autorizó la conexión. Podés intentarlo de nuevo desde la computadora.');
    const nombre = await mp.completarVinculo(req.query.state, req.query.code);
    res.type('html').send(pagina('¡Listo! Mercado Pago vinculado', `Cuenta: ${nombre}. Ya podés volver a la computadora.`, true));
  } catch (e) {
    res.status(400).type('html').send(pagina('No se pudo vincular', e.message, false));
  }
});

// ---------- Con sesión ----------
router.use(autenticar, tenantMiddleware);
const dueno = permitirRoles('dueño', 'superadmin');

// Datos para transferencias (alias / CVU): todos los ven en la caja; solo el dueño los cambia.
const ALIAS = /^[a-zA-Z0-9.-]{6,20}$/;
const datosCobro = f => ({ alias: f.cobroAlias || '', cbu: f.cobroCbu || '', titular: f.cobroTitular || '', banco: f.cobroBanco || '' });

router.get('/transferencia', responder(async (req, res) => {
  const f = await Forrajeria.findByPk(req.forrajeriaId, { attributes: ['cobroAlias', 'cobroCbu', 'cobroTitular', 'cobroBanco'] });
  if (!f) throw new Error('Negocio no encontrado.');
  res.json({ ok: true, datos: datosCobro(f) });
}));

router.put('/transferencia', dueno, responder(async (req, res) => {
  const alias = String(req.body.alias || '').trim();
  const cbu = String(req.body.cbu || '').replace(/\D/g, '');
  const titular = String(req.body.titular || '').trim().slice(0, 120);
  const banco = String(req.body.banco || '').trim().slice(0, 60);
  if (alias && !ALIAS.test(alias)) throw new Error('El alias tiene entre 6 y 20 letras, números, puntos o guiones.');
  if (cbu && cbu.length !== 22) throw new Error('El CVU o CBU tiene 22 números.');
  const f = await Forrajeria.findByPk(req.forrajeriaId);
  if (!f) throw new Error('Negocio no encontrado.');
  await f.update({ cobroAlias: alias || null, cobroCbu: cbu || null, cobroTitular: titular || null, cobroBanco: banco || null });
  res.json({ ok: true, mensaje: 'Datos para transferencias guardados.', datos: datosCobro(f) });
}));

// Mercado Pago: estado (todos), vincular / dirección / desvincular (dueño).
router.get('/estado', responder(async (req, res) => res.json({ ok: true, ...(await mp.estado(req.forrajeriaId)) })));
router.post('/vinculos', dueno, responder(async (req, res) => res.json({ ok: true, ...mp.crearVinculo(req.forrajeriaId) })));
router.get('/vinculos/:id', dueno, responder(async (req, res) => res.json({ ok: true, ...mp.estadoVinculo(req.forrajeriaId, req.params.id) })));
// Ciudades que acepta Mercado Pago para una provincia (para la lista desplegable de la dirección).
router.get('/ciudades', dueno, responder(async (req, res) => {
  const provincia = String(req.query.provincia || '').trim().slice(0, 60);
  if (!provincia) throw new Error('Indicá la provincia.');
  const ciudades = await mp.ciudadesDe(provincia);
  res.json({ ok: true, disponible: !!ciudades, ciudades: (ciudades || []).map(c => c.ciudad) });
}));
router.put('/direccion', dueno, responder(async (req, res) => res.json({ ok: true, mensaje: 'Local registrado en Mercado Pago.', ...(await mp.guardarDireccion(req.forrajeriaId, req.body)) })));
router.delete('/cuenta', dueno, responder(async (req, res) => { await mp.desvincular(req.forrajeriaId); res.json({ ok: true, mensaje: 'Mercado Pago desvinculado.' }); }));

// Cobros en la caja (dueño y vendedores).
router.post('/cobros', suscripcionMiddleware, responder(async (req, res) => res.json({ ok: true, cobro: await mp.crearCobroQR(req.forrajeriaId, req.body.monto) })));
router.get('/cobros/:id', responder(async (req, res) => res.json({ ok: true, cobro: await mp.estadoCobro(req.forrajeriaId, req.params.id) })));
router.post('/cobros/:id/cancelar', responder(async (req, res) => res.json({ ok: true, cobro: await mp.cancelarCobro(req.forrajeriaId, req.params.id) })));
router.get('/transferencias', responder(async (req, res) => {
  const excluir = String(req.query.excluir || '').split(',').filter(Boolean).slice(0, 200);
  res.json({ ok: true, ...(await mp.buscarTransferencia(req.forrajeriaId, req.query.monto, req.query.desde, excluir)) });
}));

module.exports = router;
