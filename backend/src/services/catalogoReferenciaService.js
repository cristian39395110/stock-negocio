// Catálogo de referencia: el superadministrador sube una planilla (código de barras, nombre, marca, contenido,
// categoría y, si hay, el enlace de la foto) y los negocios la consultan al cargar un producto nuevo: escanean
// o escriben "puré" y los datos se completan solos. No hay precios ni costos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const XLSX = require('xlsx');
const { Op } = require('sequelize');
const { CatalogoReferencia, CatalogoDescarte, Producto, Auditoria } = require('../models');
const { claveBusqueda, mejores, plegar } = require('./busquedaTexto');
const superService = require('./superService');

const DIRECTORIO = path.resolve(__dirname, '../../imagenes-productos/referencia');
const PREFIJO = '/api/imagenes-productos/referencia/';
const MAX_FILAS = 20000, MAX_FOTO = 3 * 1024 * 1024, FOTOS_A_LA_VEZ = 4;

const texto = (v, largo) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, largo);
// Solo números; sin ceros adelante es la clave ("0779…" = "779…"). Entre 7 y 14 cifras (EAN-8, UPC, EAN-13, ITF-14).
function claveDe(codigo) {
  const v = typeof codigo === 'number' ? String(Math.round(codigo)) : String(codigo ?? '');
  const digitos = v.replace(/\D/g, '');
  const clave = digitos.replace(/^0+/, '');
  return clave.length >= 7 && clave.length <= 14 ? { codigo: digitos.slice(0, 20), clave } : null;
}

/* ---------- Lectura de la planilla ---------- */
const encabezado = v => plegar(v).replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
const COLUMNAS = {
  codigo: t => /\b(barras?|ean|gtin)\b/.test(t) || /^cod(igo)?$/.test(t),
  nombre: t => /\b(nombre|descripcion|producto|articulo)\b/.test(t) && !/\bcodigo\b/.test(t),
  marca: t => /\bmarca\b/.test(t),
  contenido: t => /\b(contenido|presentacion|tamano|medida)\b/.test(t),
  categoria: t => /\b(categoria|rubro|seccion|familia)\b/.test(t),
  foto: t => /\b(foto|imagen|url)\b/.test(t)
};
function leerPlanilla(buffer) {
  let libro;
  try { libro = XLSX.read(buffer, { type: 'buffer', cellDates: false }); } catch { throw Object.assign(new Error('No se pudo leer la planilla. Subí un archivo .xlsx o .csv.'), { status: 400 }); }
  const hoja = libro.Sheets[libro.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '', raw: true, blankrows: false });
  for (let r = 0; r < Math.min(10, filas.length); r++) {
    const t = filas[r].map(encabezado), col = {};
    for (const [campo, prueba] of Object.entries(COLUMNAS)) { const i = t.findIndex((x, j) => prueba(x) && !Object.values(col).includes(j)); if (i >= 0) col[campo] = i; }
    if (col.codigo !== undefined && col.nombre !== undefined) {
      const datos = filas.slice(r + 1);
      if (datos.length > MAX_FILAS) throw Object.assign(new Error(`La planilla tiene más de ${MAX_FILAS} filas.`), { status: 400 });
      return datos.map((f, i) => ({ fila: r + i + 2, ...Object.fromEntries(Object.entries(col).map(([campo, j]) => [campo, f[j]])) }));
    }
  }
  throw Object.assign(new Error('No se encontraron las columnas "Código de barras" y "Nombre" en las primeras filas.'), { status: 400 });
}

/* ---------- Fotos: se bajan una vez y quedan guardadas acá ---------- */
// Solo de sitios conocidos (el supermercado y Open Food Facts), salvo que se configure otra lista.
function sitiosPermitidos() {
  const lista = (process.env.CATALOGO_FOTOS_DOMINIOS || 'supersanluis.com.ar,images.openfoodfacts.org').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return lista;
}
function urlPermitida(valor) {
  let url;
  try { url = new URL(String(valor || '').trim()); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const enPruebas = process.env.NODE_ENV === 'test' && url.protocol === 'http:' && host === '127.0.0.1';
  if (!enPruebas && (url.protocol !== 'https:' || !sitiosPermitidos().some(d => host === d || host.endsWith(`.${d}`)))) return null;
  return url.toString().slice(0, 500);
}
function extension(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}
async function bajarFoto(url, clave, anterior, fetchImpl = fetch) {
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(15000), redirect: 'error', headers: { 'User-Agent': 'CuentaClara-Catalogo/1.0' } });
  if (!r.ok) throw new Error(`respondió ${r.status}`);
  const largo = Number(r.headers.get('content-length') || 0);
  if (largo > MAX_FOTO) throw new Error('la foto es muy pesada');
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > MAX_FOTO) throw new Error('la foto es muy pesada');
  const ext = extension(b);
  if (!ext) throw new Error('no es una foto JPG, PNG o WEBP');
  // El nombre lleva parte del contenido: si la foto cambia, cambia el nombre y nadie ve la vieja guardada en caché.
  const nombre = `${clave}-${crypto.createHash('sha256').update(b).digest('hex').slice(0, 10)}.${ext}`;
  await fs.promises.mkdir(DIRECTORIO, { recursive: true });
  await fs.promises.writeFile(path.join(DIRECTORIO, nombre), b);
  const viejo = anterior && anterior.startsWith(PREFIJO) ? path.basename(anterior) : null;
  if (viejo && viejo !== nombre && /^[\w-]+\.(jpg|png|webp)$/.test(viejo)) await fs.promises.unlink(path.join(DIRECTORIO, viejo)).catch(() => {});
  return PREFIJO + nombre;
}

/* ---------- Importar ---------- */
async function importar(buffer, usuarioId, { fetchImpl = fetch } = {}) {
  const filas = leerPlanilla(buffer);
  const errores = [], porClave = new Map();
  for (const f of filas) {
    const c = claveDe(f.codigo), nombre = texto(f.nombre, 200);
    if (!c && !nombre) continue;   // fila vacía
    if (!c) { errores.push(`Fila ${f.fila}: el código de barras "${texto(f.codigo, 30)}" no es válido.`); continue; }
    if (!nombre) { errores.push(`Fila ${f.fila}: falta el nombre.`); continue; }
    porClave.set(c.clave, { ...c, nombre, marca: texto(f.marca, 100), contenido: texto(f.contenido, 40), categoria: texto(f.categoria, 100), foto: f.foto ? urlPermitida(f.foto) : null, fotoEscrita: texto(f.foto, 200) });
  }
  const lista = [...porClave.values()];
  if (!lista.length) throw Object.assign(new Error('La planilla no tiene productos con código de barras y nombre.'), { status: 400 });
  for (const p of lista) if (p.fotoEscrita && !p.foto) errores.push(`${p.nombre}: el enlace de la foto no es de un sitio permitido, se carga sin foto.`);

  const existentes = new Map();
  for (let i = 0; i < lista.length; i += 1000) {
    for (const e of await CatalogoReferencia.findAll({ where: { clave: lista.slice(i, i + 1000).map(p => p.clave) }, attributes: ['clave', 'imagen', 'fotoOrigen'], raw: true })) existentes.set(e.clave, e);
  }
  for (let i = 0; i < lista.length; i += 500) {
    await CatalogoReferencia.bulkCreate(lista.slice(i, i + 500).map(p => ({ clave: p.clave, codigo: p.codigo, nombre: p.nombre, marca: p.marca, contenido: p.contenido, categoria: p.categoria })),
      { updateOnDuplicate: ['codigo', 'nombre', 'marca', 'contenido', 'categoria', 'updatedAt'] });
  }

  // Fotos nuevas o que cambiaron de enlace; las que ya estaban no se vuelven a bajar.
  const fotos = { bajadas: 0, yaEstaban: 0, fallidas: 0 };
  const pendientes = lista.filter(p => {
    if (!p.foto) return false;
    const e = existentes.get(p.clave);
    if (e?.imagen && e.fotoOrigen === p.foto) { fotos.yaEstaban++; return false; }
    return true;
  });
  let siguiente = 0;
  async function trabajador() {
    while (siguiente < pendientes.length) {
      const p = pendientes[siguiente++];
      try {
        const imagen = await bajarFoto(p.foto, p.clave, existentes.get(p.clave)?.imagen, fetchImpl);
        await CatalogoReferencia.update({ imagen, fotoOrigen: p.foto }, { where: { clave: p.clave } });
        fotos.bajadas++;
      } catch (e) {
        fotos.fallidas++;
        if (errores.length < 200) errores.push(`${p.nombre}: no se pudo bajar la foto (${e.message}).`);
      }
    }
  }
  await Promise.all(Array.from({ length: FOTOS_A_LA_VEZ }, trabajador));
  invalidar();

  const nuevos = lista.filter(p => !existentes.has(p.clave)).length;
  const resultado = { productos: lista.length, nuevos, actualizados: lista.length - nuevos, fotos, errores: errores.slice(0, 50), erroresTotal: errores.length };
  await Auditoria.create({ forrajeriaId: null, usuarioId, accion: 'catalogo_referencia_importar', modulo: 'catalogo_referencia', detalles: JSON.stringify({ ...resultado, errores: undefined }) }).catch(() => {});
  return resultado;
}

/* ---------- Consultar ---------- */
// Todo el catálogo en memoria para buscar rápido (unos miles de filas); se rearma al importar o cada 10 minutos.
let memoria = null;
function invalidar() { memoria = null; }
async function cargar() {
  if (memoria && Date.now() - memoria.cuando < 10 * 60 * 1000) return memoria;
  const filas = await CatalogoReferencia.findAll({ attributes: ['clave', 'codigo', 'nombre', 'marca', 'contenido', 'categoria', 'imagen'], raw: true });
  memoria = { cuando: Date.now(), porClave: new Map(filas.map(f => [f.clave, f])), items: filas.map(f => ({ ...f, clave: claveBusqueda(f), id: f.clave })) };
  return memoria;
}
const publico = f => f ? { codigo: f.codigo, nombre: f.nombre, marca: f.marca, contenido: f.contenido, categoria: f.categoria, imagen: f.imagen || null, fuente: 'Catálogo de productos' } : null;

// Primero el supermercado (canal privado, superService) y después el catálogo de productos.
async function porCodigo(codigo) {
  const c = claveDe(codigo);
  if (!c) return null;
  const delSuper = await superService.porClave(c.clave).catch(() => null);
  return delSuper || publico((await cargar()).porClave.get(c.clave));
}
async function buscar(q, limite = 8) {
  const t = texto(q, 100);
  if (t.length < 2) return [];
  const cuantos = Math.min(20, Math.max(1, limite));
  const [delSuper, { items, porClave }] = await Promise.all([superService.buscar(t, cuantos).catch(() => []), cargar()]);
  const vistos = new Set(delSuper.map(p => claveDe(p.codigo)?.clave));
  const delCatalogo = mejores(items, t, cuantos).filter(i => !vistos.has(i.id)).map(i => publico(porClave.get(i.id)));
  return [...delSuper, ...delCatalogo].slice(0, cuantos);
}
async function resumen() {
  const [total, conFoto, ultimo] = await Promise.all([
    CatalogoReferencia.count(),
    CatalogoReferencia.count({ where: { imagen: { [Op.ne]: null } } }),
    CatalogoReferencia.max('updatedAt')
  ]);
  return { total, conFoto, actualizado: ultimo || null };
}

/* ---------- Sugerencias: productos que cargaron los negocios y no están en el catálogo ---------- */
// Se calculan en el momento a partir de los productos activos con código de barras. El superadministrador las
// aprueba (pasan al catálogo, con la foto copiada) o las descarta (no se vuelven a sugerir). No se muestran precios
// ni qué negocio lo cargó: solo cuántos negocios lo tienen.
const RAIZ_FOTOS = path.resolve(__dirname, '../../imagenes-productos');
const PREFIJO_FOTOS = '/api/imagenes-productos/';
const contenidoDe = p => {
  const n = Number(p.contenidoFisico);
  return n > 0 && p.unidadMedida ? texto(`${String(n).replace('.', ',')} ${p.unidadMedida}`, 40) : '';
};
// Los EAN-13 que empiezan con 2 son códigos internos (balanza, góndola): cambian de un negocio a otro.
const codigoDeComercio = c => c.clave.length === 13 && c.clave.startsWith('2');
const fotoPropia = ruta => {
  if (!ruta || !String(ruta).startsWith(PREFIJO_FOTOS) || String(ruta).startsWith(PREFIJO)) return null;
  const nombre = path.basename(String(ruta));
  return /^[\w-]+\.(jpg|png|webp)$/.test(nombre) ? path.join(RAIZ_FOTOS, nombre) : null;
};

async function productosConCodigo(clave) {
  const where = { activo: true, codigo: { [Op.ne]: null } };
  if (clave) where.codigo[Op.like] = `%${clave}`;
  return Producto.findAll({ where, attributes: ['codigo', 'nombre', 'marca', 'categoria', 'imagen', 'contenidoFisico', 'unidadMedida', 'forrajeriaId', 'updatedAt'], raw: true });
}
// Agrupa por código: el nombre que más se repite, la foto de alguno que la tenga y cuántos negocios lo cargaron.
function agrupar(productos, filtro) {
  const grupos = new Map();
  for (const p of productos) {
    const c = claveDe(p.codigo);
    if (!c || codigoDeComercio(c) || !filtro(c.clave)) continue;
    const g = grupos.get(c.clave) || { clave: c.clave, codigo: c.codigo, negocios: new Set(), nombres: new Map(), productos: [] };
    g.negocios.add(p.forrajeriaId);
    const nombre = texto(p.nombre, 200);
    if (nombre) g.nombres.set(nombre, (g.nombres.get(nombre) || 0) + 1);
    g.productos.push(p);
    grupos.set(c.clave, g);
  }
  return [...grupos.values()].filter(g => g.nombres.size).map(g => {
    const nombres = [...g.nombres.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    const conFoto = g.productos.filter(p => p.imagen).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
    const base = g.productos.find(p => texto(p.nombre, 200) === nombres[0]);
    const categoria = g.productos.map(p => texto(p.categoria, 100)).find(c => c && c !== 'General') || '';
    return {
      clave: g.clave, codigo: g.codigo, nombre: nombres[0], otrosNombres: nombres.slice(1, 4),
      marca: texto(base.marca, 100), contenido: contenidoDe(base) || g.productos.map(contenidoDe).find(Boolean) || '',
      categoria, imagen: conFoto?.imagen || null, negocios: g.negocios.size,
      ultimo: g.productos.reduce((m, p) => (new Date(p.updatedAt) > m ? new Date(p.updatedAt) : m), new Date(0))
    };
  });
}

async function sugerencias(limite = 100) {
  const [{ porClave }, delSuper, descartes, productos] = await Promise.all([
    cargar(), superService.claves().catch(() => new Map()), CatalogoDescarte.findAll({ attributes: ['clave'], raw: true }), productosConCodigo()
  ]);
  const descartados = new Set(descartes.map(d => d.clave));
  const lista = agrupar(productos, clave => !porClave.has(clave) && !delSuper.has(clave) && !descartados.has(clave))
    .sort((a, b) => b.negocios - a.negocios || (b.imagen ? 1 : 0) - (a.imagen ? 1 : 0) || b.ultimo - a.ultimo);
  return { total: lista.length, sugerencias: lista.slice(0, Math.min(300, Math.max(1, limite))).map(({ ultimo, ...s }) => s) };
}

const error400 = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status });

// Agrega al catálogo lo que el superadministrador revisó (puede haber corregido nombre, marca, contenido o categoría).
// La foto no viene del navegador: se toma del producto de algún negocio con ese código y se copia al catálogo,
// así sigue estando aunque el negocio la cambie o la borre.
async function aprobar(datos, usuarioId) {
  const c = claveDe(datos?.codigo);
  if (!c) throw error400('El código de barras no es válido.');
  const nombre = texto(datos.nombre, 200);
  if (!nombre) throw error400('Escribí el nombre del producto.');
  if (await CatalogoReferencia.findOne({ where: { clave: c.clave }, attributes: ['id'] })) throw error400('Ese código ya está en el catálogo.', 409);
  const [grupo] = agrupar(await productosConCodigo(c.clave), clave => clave === c.clave);
  if (!grupo) throw error400('Ya no hay ningún negocio con ese producto.', 404);

  let imagen = null, nuevaFoto = null;
  if (datos.conFoto !== false && grupo.imagen) {
    const origen = fotoPropia(grupo.imagen);
    const b = origen ? await fs.promises.readFile(origen).catch(() => null) : null;
    const ext = extension(b);
    if (ext && b.length <= MAX_FOTO) {
      const archivo = `${c.clave}-${crypto.createHash('sha256').update(b).digest('hex').slice(0, 10)}.${ext}`;
      await fs.promises.mkdir(DIRECTORIO, { recursive: true });
      nuevaFoto = path.join(DIRECTORIO, archivo);
      await fs.promises.writeFile(nuevaFoto, b);
      imagen = PREFIJO + archivo;
    }
  }
  try {
    await CatalogoReferencia.create({ clave: c.clave, codigo: grupo.codigo, nombre, marca: texto(datos.marca, 100), contenido: texto(datos.contenido, 40), categoria: texto(datos.categoria, 100), imagen });
  } catch (e) {
    if (nuevaFoto) await fs.promises.unlink(nuevaFoto).catch(() => {});
    if (e.name === 'SequelizeUniqueConstraintError') throw error400('Ese código ya está en el catálogo.', 409);
    throw e;
  }
  await CatalogoDescarte.destroy({ where: { clave: c.clave } });
  invalidar();
  await Auditoria.create({ forrajeriaId: null, usuarioId, accion: 'catalogo_referencia_aprobar', modulo: 'catalogo_referencia', detalles: JSON.stringify({ codigo: grupo.codigo, nombre, conFoto: !!imagen }) }).catch(() => {});
  return publico({ codigo: grupo.codigo, nombre, marca: texto(datos.marca, 100), contenido: texto(datos.contenido, 40), categoria: texto(datos.categoria, 100), imagen });
}

async function descartar(datos, usuarioId) {
  const c = claveDe(datos?.codigo);
  if (!c) throw error400('El código de barras no es válido.');
  await CatalogoDescarte.findOrCreate({ where: { clave: c.clave }, defaults: { clave: c.clave, nombre: texto(datos.nombre, 200) } });
  await Auditoria.create({ forrajeriaId: null, usuarioId, accion: 'catalogo_referencia_descartar', modulo: 'catalogo_referencia', detalles: JSON.stringify({ codigo: c.codigo }) }).catch(() => {});
}

module.exports = { importar, porCodigo, buscar, resumen, sugerencias, aprobar, descartar, invalidar, claveDe, urlPermitida, DIRECTORIO };
