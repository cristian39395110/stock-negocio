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

// Fotos de productos sin código de barras (16/11/2026): busca por nombre en la base pública de
// Open Food Facts. Solo lectura y solo de paso: el buscador por nombre no acepta pedidos directos del
// navegador. Quién elige la foto (y si hay una clara) lo decide la pantalla con reglas estrictas.
const IMAGEN_SEGURA = /^https:\/\/images\.open(food|beauty|products|petfood)facts\.org\/[\w./-]+\.(jpg|jpeg|png|webp)$/i;
exports.buscarPorNombre = async (req, res) => {
  const q = String(req.query.q || '').replace(/\s+/g, ' ').trim();
  if (q.length < 3 || q.length > 120) return res.status(400).json({ ok: false, mensaje: 'Escribí entre 3 y 120 letras.' });
  try {
    const url = 'https://search.openfoodfacts.org/search?' + new URLSearchParams({
      q, page_size: '10', fields: 'code,product_name,brands,quantity,image_front_url'
    });
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'ControlStock/1.0' } });
    if (!r.ok) return res.json({ ok: true, resultados: [] });
    const data = await r.json();
    const resultados = (Array.isArray(data.hits) ? data.hits : [])
      .filter(h => IMAGEN_SEGURA.test(h.image_front_url || ''))
      .map(h => ({
        codigo: /^\d{8,14}$/.test(String(h.code || '')) ? String(h.code) : null,
        nombre: String(h.product_name || '').slice(0, 200),
        marcas: (Array.isArray(h.brands) ? h.brands : [h.brands]).filter(Boolean).map(m => String(m).slice(0, 100)).slice(0, 5),
        cantidad: String(h.quantity || '').slice(0, 50),
        imagen: h.image_front_url
      }));
    res.json({ ok: true, resultados });
  } catch {
    res.json({ ok: true, resultados: [] }); // sin internet o la base no respondió: sin foto, nada más
  }
};

exports.DIRECTORIO = DIRECTORIO;
