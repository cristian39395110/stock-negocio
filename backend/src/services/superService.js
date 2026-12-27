// Productos del supermercado, leídos por un canal privado: los dos programas están en el mismo VPS y el súper
// solo contesta si la llamada viene de esta misma máquina y trae la clave (SUPER_CLAVE = STOCK_API_KEY del súper).
// Al cargar un producto, primero se busca acá y después en el catálogo de productos.
// - Rápido: se pide la lista entera una vez cada 10 minutos (por dentro del servidor, milisegundos) y cada
//   escaneo o letra se busca en memoria. Si el súper no contesta, sigue con la última lista o con el catálogo.
// - El súper no manda precios ni costos: solo nombre, códigos, contenido, categoría, marca y foto.
// - Las fotos se copian una sola vez a imagenes-productos/super/ y se sirven desde este mismo sistema.
// .env: SUPER_URL=http://127.0.0.1:<puerto del súper>  SUPER_CLAVE=<la misma clave que STOCK_API_KEY del súper>
const fs = require('fs');
const path = require('path');
const { claveBusqueda, mejores } = require('./busquedaTexto');

const DIRECTORIO = path.resolve(__dirname, '../../imagenes-productos/super');
const PREFIJO = '/api/imagenes-productos/super/';
const DURACION = 10 * 60 * 1000, ESPERA_FALLO = 60 * 1000, MAX_FOTO = 3 * 1024 * 1024, FOTOS_A_LA_VEZ = 4;
const TIPOS = ['webp', 'jpg', 'png'];

const config = () => ({ url: String(process.env.SUPER_URL || '').trim().replace(/\/+$/, ''), clave: String(process.env.SUPER_CLAVE || '') });
const activo = () => { const c = config(); return !!c.url && c.clave.length >= 32; };
const texto = (v, largo) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, largo);
const claveDe = codigo => {
  const digitos = String(codigo ?? '').replace(/\D/g, ''), clave = digitos.replace(/^0+/, '');
  return clave.length >= 7 && clave.length <= 14 ? { codigo: digitos.slice(0, 20), clave } : null;
};

// Una fila por código de barras (una presentación puede tener varios códigos).
function convertir(productos) {
  const filas = new Map();
  for (const p of productos || []) {
    const presentaciones = Array.isArray(p?.presentaciones) ? p.presentaciones : [];
    const foto = Number.isInteger(p?.foto) && p.foto > 0 ? p.foto : null;
    for (const v of presentaciones) {
      const varias = presentaciones.length > 1 && v?.nombre && !/^unidad$/i.test(v.nombre);
      const nombre = texto(varias ? `${p.nombre} ${v.nombre}` : p.nombre, 200);
      if (!nombre) continue;
      for (const codigo of Array.isArray(v?.codigos) ? v.codigos : []) {
        const c = claveDe(codigo);
        if (c && !filas.has(c.clave)) filas.set(c.clave, { ...c, nombre, marca: texto(p.marca, 100), contenido: texto(v.contenido, 40), categoria: texto(p.categoria, 100), foto });
      }
    }
  }
  return [...filas.values()];
}

/* ---------- Fotos: copia local, una sola vez ---------- */
const guardadas = new Map();   // fileId → ruta pública
function yaGuardada(fileId) {
  if (guardadas.has(fileId)) return guardadas.get(fileId);
  for (const ext of TIPOS) if (fs.existsSync(path.join(DIRECTORIO, `${fileId}.${ext}`))) { guardadas.set(fileId, `${PREFIJO}${fileId}.${ext}`); return guardadas.get(fileId); }
  return null;
}
function extension(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}
const bajando = new Map();
function bajarFoto(fileId, fetchImpl = fetch) {
  const lista = yaGuardada(fileId);
  if (lista) return Promise.resolve(lista);
  if (!bajando.has(fileId)) {
    bajando.set(fileId, (async () => {
      const r = await fetchImpl(`${config().url}/media/${fileId}`, { signal: AbortSignal.timeout(10000), redirect: 'error' });
      if (!r.ok || Number(r.headers.get('content-length') || 0) > MAX_FOTO) return null;
      const b = Buffer.from(await r.arrayBuffer());
      const ext = b.length <= MAX_FOTO ? extension(b) : null;
      if (!ext) return null;
      await fs.promises.mkdir(DIRECTORIO, { recursive: true });
      await fs.promises.writeFile(path.join(DIRECTORIO, `${fileId}.${ext}`), b);
      guardadas.set(fileId, `${PREFIJO}${fileId}.${ext}`);
      return guardadas.get(fileId);
    })().catch(() => null).finally(() => bajando.delete(fileId)));
  }
  return bajando.get(fileId);
}
// Después de cada lectura, copia en segundo plano las fotos que falten (sin frenar a nadie).
function copiarFotosQueFaltan(filas, fetchImpl) {
  const faltan = [...new Set(filas.map(f => f.foto).filter(id => id && !yaGuardada(id)))];
  let i = 0;
  const trabajador = async () => { while (i < faltan.length) await bajarFoto(faltan[i++], fetchImpl); };
  return Promise.all(Array.from({ length: FOTOS_A_LA_VEZ }, trabajador));
}

/* ---------- Lista en memoria ---------- */
let memoria = null, cargando = null, falloHasta = 0, fotosEnCurso = Promise.resolve();
async function cargar({ fetchImpl = fetch } = {}) {
  if (!activo()) return null;
  if (memoria && Date.now() - memoria.cuando < DURACION) return memoria;
  if (Date.now() < falloHasta) return memoria;
  if (!cargando) {
    const { url, clave } = config();
    cargando = (async () => {
      const r = await fetchImpl(`${url}/api/v1/interno/catalogo-stock`, { signal: AbortSignal.timeout(5000), redirect: 'error', headers: { 'X-Clave-Stock': clave, Accept: 'application/json' } });
      if (!r.ok) throw new Error(`el súper respondió ${r.status}`);
      const datos = await r.json();
      if (!Array.isArray(datos?.productos)) throw new Error('respuesta inesperada del súper');
      const filas = convertir(datos.productos);
      memoria = { cuando: Date.now(), porClave: new Map(filas.map(f => [f.clave, f])), items: filas.map(f => ({ id: f.clave, nombre: f.nombre, clave: claveBusqueda(f) })) };
      fotosEnCurso = copiarFotosQueFaltan(filas, fetchImpl);
      return memoria;
    })().catch(e => {
      falloHasta = Date.now() + ESPERA_FALLO;
      console.warn('[súper] no se pudo leer la lista:', e.message);
      return memoria;
    }).finally(() => { cargando = null; });
  }
  return cargando;
}
function olvidar() { memoria = null; falloHasta = 0; guardadas.clear(); }

const publico = (f, imagen) => ({ codigo: f.codigo, nombre: f.nombre, marca: f.marca, contenido: f.contenido, categoria: f.categoria, imagen: imagen || null, fuente: 'Supermercado' });

// Por código: si la foto todavía no se copió, se copia en ese momento (por dentro del servidor, es rápido).
async function porClave(clave) {
  const f = (await cargar())?.porClave.get(clave);
  if (!f) return null;
  return publico(f, f.foto ? await bajarFoto(f.foto) : null);
}
// Por nombre: solo las fotos ya copiadas (las demás se están copiando en segundo plano).
async function buscar(q, limite) {
  const m = await cargar();
  if (!m) return [];
  return mejores(m.items, q, limite).map(i => { const f = m.porClave.get(i.id); return publico(f, f.foto ? yaGuardada(f.foto) : null); });
}
async function claves() { return (await cargar())?.porClave || new Map(); }
const esperarFotos = () => fotosEnCurso;

module.exports = { cargar, olvidar, porClave, buscar, claves, esperarFotos, convertir, activo, DIRECTORIO };
