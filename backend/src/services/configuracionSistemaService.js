// Planes de suscripción (precio por tamaño de local) y datos para cobrar la suscripción por transferencia.
// Los carga el superadmin desde "Negocios". Si la tabla todavía no existe, se usan los valores por defecto.
const ConfiguracionSistema = require('../models/ConfiguracionSistema');

const PLANES_POR_DEFECTO = [
  { id: 'chico', nombre: 'Chico', precio: 15000 },
  { id: 'grande', nombre: 'Grande', precio: 25000 }
];
const TRANSFERENCIA_VACIA = { alias: '', cbu: '', titular: '', banco: '' };
const ALIAS = /^[a-zA-Z0-9.-]{6,20}$/;

const errorCon = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status });
const texto = (v, max) => String(v ?? '').trim().slice(0, max);

async function leer(clave, defecto) {
  try {
    const fila = await ConfiguracionSistema.findByPk(clave);
    return fila ? JSON.parse(fila.valor) : defecto;
  } catch {
    return defecto;
  }
}

async function obtener() {
  const planes = await leer('planes', PLANES_POR_DEFECTO);
  const transferencia = { ...TRANSFERENCIA_VACIA, ...(await leer('cobro_transferencia', {})) };
  return { planes: Array.isArray(planes) && planes.length ? planes : PLANES_POR_DEFECTO, transferencia };
}

function validarPlanes(lista) {
  if (!Array.isArray(lista) || !lista.length || lista.length > 10) throw errorCon('Cargá entre 1 y 10 planes.');
  const vistos = new Set();
  return lista.map(p => {
    const nombre = texto(p?.nombre, 40);
    const precio = Math.round(Number(p?.precio) * 100) / 100;
    if (!nombre) throw errorCon('Cada plan necesita un nombre.');
    if (!(precio > 0) || precio > 100000000) throw errorCon(`Precio inválido para el plan ${nombre}.`);
    const id = nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan';
    if (vistos.has(id)) throw errorCon(`Hay dos planes con el nombre ${nombre}.`);
    vistos.add(id);
    return { id, nombre, precio };
  });
}

function validarTransferencia(d = {}) {
  const t = {
    alias: texto(d.alias, 20),
    cbu: String(d.cbu ?? '').replace(/\D/g, ''),
    titular: texto(d.titular, 120),
    banco: texto(d.banco, 60)
  };
  if (t.alias && !ALIAS.test(t.alias)) throw errorCon('El alias tiene entre 6 y 20 letras, números, puntos o guiones.');
  if (t.cbu && t.cbu.length !== 22) throw errorCon('El CVU o CBU tiene 22 números.');
  return t;
}

async function guardar({ planes, transferencia }) {
  const datos = {};
  if (planes !== undefined) datos.planes = validarPlanes(planes);
  if (transferencia !== undefined) datos.cobro_transferencia = validarTransferencia(transferencia);
  try {
    for (const [clave, valor] of Object.entries(datos)) {
      await ConfiguracionSistema.upsert({ clave, valor: JSON.stringify(valor) });
    }
  } catch (e) {
    if (/configuracion_sistema/.test(e.original?.sqlMessage || e.message)) {
      throw errorCon('Falta crear la tabla de configuración (migración aplicarConfiguracionSistema.js).', 503);
    }
    throw e;
  }
  return obtener();
}

module.exports = { obtener, guardar, PLANES_POR_DEFECTO };
