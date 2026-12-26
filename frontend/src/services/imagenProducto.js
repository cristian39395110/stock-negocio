import { apiFetch } from './api';

// Las fotos se achican en el navegador antes de subirlas (≈ 30-60 KB cada una).
const LADO_MAXIMO = 480;
const CALIDAD = 0.82;

function cargar(src, cruzada) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cruzada) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo abrir la foto.'));
    img.src = src;
  });
}

/** Archivo (cámara / galería) o URL pública → JPEG achicado listo para subir. */
export async function achicarImagen(fuente) {
  const esArchivo = fuente instanceof Blob;
  if (esArchivo && !String(fuente.type || '').startsWith('image/')) throw new Error('El archivo elegido no es una foto.');
  const src = esArchivo ? URL.createObjectURL(fuente) : fuente;
  try {
    const img = await cargar(src, !esArchivo);
    const escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
    const ancho = Math.max(1, Math.round(img.naturalWidth * escala));
    const alto = Math.max(1, Math.round(img.naturalHeight * escala));
    const canvas = document.createElement('canvas');
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // fondo blanco para PNG con transparencia
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(img, 0, 0, ancho, alto);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', CALIDAD));
    if (!blob) throw new Error('No se pudo preparar la foto.');
    return blob;
  } finally {
    if (esArchivo) URL.revokeObjectURL(src);
  }
}

/**
 * Aplica la foto elegida en el formulario a un producto ya guardado.
 * foto: { blob } para subir, { quitar: true } para borrar la actual, o null (sin cambios).
 */
export async function aplicarFoto(productoId, foto) {
  if (!foto || !productoId) return;
  if (foto.quitar) {
    await apiFetch(`/productos/${productoId}/imagen`, { method: 'DELETE' });
    return;
  }
  const datos = new FormData();
  datos.append('imagen', foto.blob, 'foto.jpg');
  await apiFetch(`/productos/${productoId}/imagen`, { method: 'POST', body: datos });
}
