
const multer = require('multer');

const TIPOS = {
  'image/jpeg': 'imagen',
  'image/png': 'imagen',
  'image/webp': 'imagen',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'excel',
  'application/vnd.ms-excel': 'excel'
};

const MAX_ARCHIVOS = 6;
const MAX_ARCHIVO = 8 * 1024 * 1024;
const MAX_TOTAL = 24 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: MAX_ARCHIVOS,
    fileSize: MAX_ARCHIVO,
    fields: 3,
    fieldSize: 1000
  },
  fileFilter(req, file, cb) {
    if (!TIPOS[file.mimetype]) {
      return cb(new Error('Formato no permitido.'));
    }

    cb(null, true);
  }
}).array('imagenes', MAX_ARCHIVOS);

function firma(f) {
  const b = f.buffer;

  if (!Buffer.isBuffer(b)) return false;

  if (f.mimetype === 'image/jpeg') {
    return b.length > 3 &&
      b[0] === 255 &&
      b[1] === 216 &&
      b[2] === 255;
  }

  if (f.mimetype === 'image/png') {
    return b.length >= 8 &&
      b.subarray(0, 8).equals(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
      );
  }

  if (f.mimetype === 'image/webp') {
    return b.length >= 12 &&
      b.toString('ascii', 0, 4) === 'RIFF' &&
      b.toString('ascii', 8, 12) === 'WEBP';
  }

  if (f.mimetype === 'application/pdf') {
    return b.length >= 5 &&
      b.toString('ascii', 0, 5) === '%PDF-';
  }

  if (
    f.mimetype ===
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    // XLSX es un archivo ZIP.
    return b.length >= 4 &&
      b[0] === 0x50 &&
      b[1] === 0x4b &&
      b[2] === 0x03 &&
      b[3] === 0x04;
  }

  if (f.mimetype === 'application/vnd.ms-excel') {
    // Formato XLS binario clásico.
    return b.length >= 8 &&
      b.subarray(0, 8).equals(
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
      );
  }

  return false;
}

function middleware(req, res, next) {
  upload(req, res, err => {
    if (err) {
      return res.status(400).json({
        ok: false,
        mensaje:
          'Adjuntá hasta 6 archivos JPG, PNG, WebP, PDF o Excel, ' +
          'de hasta 8 MB cada uno.'
      });
    }

    const archivos = req.files || [];

    if (
      !archivos.length ||
      archivos.reduce((total, f) => total + f.size, 0) > MAX_TOTAL ||
      archivos.some(f => !firma(f))
    ) {
      return res.status(400).json({
        ok: false,
        mensaje:
          'Archivos inválidos. Máximo 6 archivos, ' +
          '8 MB por archivo y 24 MB en total.'
      });
    }

    const documentos = archivos.filter(
      f => TIPOS[f.mimetype] !== 'imagen'
    );

    if (documentos.length > 1 ||
        (documentos.length && archivos.length > 1)) {
      return res.status(400).json({
        ok: false,
        mensaje:
          'Cargá hasta 6 fotografías o un solo PDF/Excel por comprobante.'
      });
    }

    next();
  });
}

module.exports = middleware;
module.exports.firma = firma;
