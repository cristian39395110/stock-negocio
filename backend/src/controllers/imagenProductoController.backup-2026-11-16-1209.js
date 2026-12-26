// Fotos de productos: subir (reemplaza la anterior) y quitar.
// Los archivos van a backend/imagenes-productos/ con nombre aleatorio (no adivinable) y se sirven
// en /api/imagenes-productos/. Nunca se mezclan con backend/uploads (archivos privados de proveedores).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { Producto } = require('../models');

const DIRECTORIO = path.resolve(__dirname, '../../imagenes-productos');
const PREFIJO = '/api/imagenes-productos/';
const MAXIMO = 1.5 * 1024 * 1024;

const recibir = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAXIMO, files: 1 } }).single('imagen');

// Se valida el contenido real del archivo, no el nombre ni el tipo que declara el navegador.
function extension(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function archivoDe(ruta) {
  if (!ruta || !String(ruta).startsWith(PREFIJO)) return null;
  const nombre = path.basename(ruta);
  return /^[\w-]+\.(jpg|png|webp)$/.test(nombre) ? path.join(DIRECTORIO, nombre) : null;
}

const borrarArchivo = async ruta => {
  const archivo = archivoDe(ruta);
  if (archivo) await fs.promises.unlink(archivo).catch(() => {});
};

async function productoPropio(req) {
  if (!/^[1-9]\d*$/.test(req.params.id)) throw new Error('Producto inválido.');
  const p = await Producto.findOne({ where: { id: req.params.id, forrajeriaId: req.forrajeriaId, activo: true } });
  if (!p) throw new Error('Producto no encontrado.');
  return p;
}

exports.subir = (req, res) => recibir(req, res, async error => {
  let nuevo = null;
  try {
    if (error) throw new Error(error.code === 'LIMIT_FILE_SIZE' ? 'La foto es demasiado grande (máximo 1,5 MB).' : 'No se pudo recibir la foto.');
    const ext = extension(req.file?.buffer);
    if (!ext) throw new Error('El archivo no es una foto JPG, PNG o WebP.');
    const p = await productoPropio(req);
    await fs.promises.mkdir(DIRECTORIO, { recursive: true });
    const nombre = `${req.forrajeriaId}-${p.id}-${crypto.randomBytes(12).toString('hex')}.${ext}`;
    nuevo = path.join(DIRECTORIO, nombre);
    await fs.promises.writeFile(nuevo, req.file.buffer, { flag: 'wx' });
    const anterior = p.imagen;
    await p.update({ imagen: PREFIJO + nombre }, { hooks: false });
    nuevo = null;
    await borrarArchivo(anterior);
    res.json({ ok: true, mensaje: 'Foto guardada.', imagen: p.imagen });
  } catch (e) {
    if (nuevo) await fs.promises.unlink(nuevo).catch(() => {});
    res.status(400).json({ ok: false, mensaje: e.message });
  }
});

exports.quitar = async (req, res) => {
  try {
    const p = await productoPropio(req);
    const anterior = p.imagen;
    await p.update({ imagen: null }, { hooks: false });
    await borrarArchivo(anterior);
    res.json({ ok: true, mensaje: 'Foto quitada.' });
  } catch (e) {
    res.status(400).json({ ok: false, mensaje: e.message });
  }
};

exports.DIRECTORIO = DIRECTORIO;
