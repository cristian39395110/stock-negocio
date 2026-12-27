// Catálogo de referencia. Los dueños lo consultan al cargar productos (por código o por nombre);
// solo el superadministrador lo carga y ve el resumen.
const express = require('express');
const multer = require('multer');
const router = express.Router();
const autenticar = require('../middlewares/autenticar');
const permitirRoles = require('../middlewares/permitirRoles');
const servicio = require('../services/catalogoReferenciaService');
const superService = require('../services/superService');

// Al arrancar, trae la lista del súper (y copia sus fotos) para que el primer escaneo ya sea instantáneo.
if (superService.activo()) setTimeout(() => superService.cargar().catch(() => {}), 3000).unref();

const recibir = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } }).single('archivo');
const envolver = fn => async (req, res, next) => { try { await fn(req, res); } catch (e) { if (e.status) return res.status(e.status).json({ ok: false, mensaje: e.message }); next(e); } };

router.use(autenticar);

router.get('/codigo/:codigo', permitirRoles('dueño', 'superadmin'), envolver(async (req, res) => {
  const producto = await servicio.porCodigo(req.params.codigo);
  res.json({ ok: true, producto });
}));
router.get('/', permitirRoles('dueño', 'superadmin'), envolver(async (req, res) => {
  res.json({ ok: true, productos: await servicio.buscar(req.query.q, Number(req.query.limite) || 8) });
}));

router.get('/resumen', permitirRoles('superadmin'), envolver(async (req, res) => res.json({ ok: true, ...(await servicio.resumen()) })));
router.get('/sugerencias', permitirRoles('superadmin'), envolver(async (req, res) => res.json({ ok: true, ...(await servicio.sugerencias(Number(req.query.limite) || 100)) })));
router.post('/sugerencias/aprobar', permitirRoles('superadmin'), envolver(async (req, res) => {
  const producto = await servicio.aprobar(req.body, req.usuario.id);
  res.json({ ok: true, mensaje: `«${producto.nombre}» quedó en el catálogo.`, producto });
}));
router.post('/sugerencias/descartar', permitirRoles('superadmin'), envolver(async (req, res) => {
  await servicio.descartar(req.body, req.usuario.id);
  res.json({ ok: true, mensaje: 'Descartado: no se vuelve a sugerir.' });
}));
router.post('/importacion', permitirRoles('superadmin'), (req, res, next) => recibir(req, res, async error => {
  if (error) return res.status(400).json({ ok: false, mensaje: error.code === 'LIMIT_FILE_SIZE' ? 'La planilla pesa más de 20 MB.' : 'No se pudo recibir la planilla.' });
  if (!req.file) return res.status(400).json({ ok: false, mensaje: 'Elegí la planilla del catálogo.' });
  try {
    const r = await servicio.importar(req.file.buffer, req.usuario.id);
    res.json({ ok: true, mensaje: `Catálogo actualizado: ${r.productos} productos (${r.nuevos} nuevos), ${r.fotos.bajadas} fotos nuevas.`, ...r });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ ok: false, mensaje: e.message });
    next(e);
  }
}));

module.exports = router;
