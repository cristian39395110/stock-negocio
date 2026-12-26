const fs = require('fs');
const path = require('path');
module.exports = (req, res, next) => {
  if (!req.body?.rutaTemporal) return next();
  try {
    const directorio = fs.realpathSync(path.resolve(__dirname, '../../uploads'));
    const archivo = fs.realpathSync(req.body.rutaTemporal);
    if (path.dirname(archivo) !== directorio || !path.basename(archivo).startsWith(`tenant-${req.forrajeriaId}-`)) return res.status(403).json({ ok: false, mensaje: 'El archivo no pertenece a esta forrajería.' });
    req.body.rutaTemporal = archivo;
    next();
  } catch { return res.status(400).json({ ok: false, mensaje: 'El archivo temporal no está disponible. Subilo nuevamente.' }); }
};
