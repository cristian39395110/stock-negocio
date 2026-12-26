// Factura electrónica (ARCA). La lógica está en services/facturacionService.js.
const service = require('../services/facturacionService');

// Errores del servicio → su código y mensaje; errores inesperados → 500 genérico (sin detalles internos).
const wrap = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e?.status) {
      return res.status(e.status).json({ ok: false, mensaje: e.message, ...(e.pasos ? { pasos: e.pasos } : {}), ...(e.puntosDeVenta ? { puntosDeVenta: e.puntosDeVenta } : {}) });
    }
    console.error('Error en facturación:', e);
    res.status(500).json({ ok: false, mensaje: 'Error interno en la factura electrónica.' });
  }
};
const usuarioId = req => req.usuario?.id || null;

exports.obtener = wrap(async (req, res) => res.json({ ok: true, config: await service.obtener(req.forrajeriaId) }));
exports.guardarDatos = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Datos guardados.', config: await service.guardarDatos(req.forrajeriaId, usuarioId(req), req.body) }));
exports.generarPedido = wrap(async (req, res) => res.json({ ok: true, ...(await service.generarPedido(req.forrajeriaId, usuarioId(req))) }));
exports.cargarCertificado = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Certificado cargado. Ahora probá la conexión.', config: await service.cargarCertificado(req.forrajeriaId, usuarioId(req), req.body) }));
exports.probar = wrap(async (req, res) => res.json({ ...(await service.probar(req.forrajeriaId, usuarioId(req))), mensaje: 'La conexión con ARCA funciona.' }));
exports.activar = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Factura electrónica activada.', config: await service.activar(req.forrajeriaId, usuarioId(req)) }));
exports.desactivar = wrap(async (req, res) => res.json({ ok: true, mensaje: 'Factura electrónica desactivada.', config: await service.desactivar(req.forrajeriaId, usuarioId(req)) }));

exports.facturarVenta = wrap(async (req, res) => {
  const r = await service.facturarVenta(req.forrajeriaId, usuarioId(req), req.params.ventaId, req.body?.receptor);
  res.status(r.repetido ? 200 : 201).json({ ok: true, mensaje: r.repetido ? 'Esa venta ya tenía factura.' : `${r.comprobante.nombre} ${r.comprobante.numero} autorizada por ARCA.`, ...r });
});
exports.anular = wrap(async (req, res) => {
  const r = await service.anular(req.forrajeriaId, usuarioId(req), req.params.id);
  res.status(r.repetido ? 200 : 201).json({ ok: true, mensaje: r.repetido ? 'Esa factura ya estaba anulada.' : `Factura anulada con ${r.comprobante.nombre} ${r.comprobante.numero}.`, ...r });
});
exports.listar = wrap(async (req, res) => res.json({ ok: true, comprobantes: await service.listar(req.forrajeriaId, req.query) }));
exports.detalle = wrap(async (req, res) => res.json({ ok: true, comprobante: await service.detalle(req.forrajeriaId, req.params.id) }));
exports.deVentas = wrap(async (req, res) => res.json({ ok: true, facturas: await service.deVentas(req.forrajeriaId, String(req.query.ids || '').split(',')) }));
