// Clave del dueño: para cambiar un precio en la venta, hacer un descuento, anular o sumar al stock lo que llegó,
// el vendedor pide permiso.
// El dueño escribe su contraseña en la pantalla del vendedor y el servidor devuelve un permiso firmado que vale
// 15 minutos, para esa sola acción (ese producto a ese precio, ese descuento, esa venta o esa lista de mercadería) y una sola vez.
// La contraseña nunca se guarda ni se registra. Quién lo pidió y quién lo autorizó queda en la auditoría.
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const D = require('./cantidadesService');

const TIPO = 'AUTORIZACION_DUENO';
const MINUTOS = 15;
const MAX_INTENTOS = 5;
const secreto = () => process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!';
const error = (mensaje, status = 400, codigo) => Object.assign(new Error(mensaje), { status, codigo });
const id = v => { const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) throw error('Datos de la autorización inválidos.'); return n; };

// Lo que se autoriza, siempre con el mismo formato (así se compara exacto al usarlo).
const ACCIONES = {
  precio_venta: d => ({ productoId: id(d.productoId), presentacionId: id(d.presentacionId), cantidad: D.fixed(D.quantity(d.cantidad)), precio: D.fixed(D.money(d.precio), 2) }),
  descuento: d => ({ importe: D.fixed(D.money(d.importe), 2) }),
  anular_venta: d => ({ ventaId: id(d.ventaId) }),
  // Vale para esa carga y esa lista exacta: si después cambia una cantidad, hay que autorizar de nuevo.
  llego_mercaderia: d => {
    if (typeof d.clave !== 'string' || !/^[0-9a-f-]{36}$/i.test(d.clave) || !Array.isArray(d.renglones) || !d.renglones.length || d.renglones.length > 300) throw error('Datos de la autorización inválidos.');
    const lista = d.renglones.map(r => `${id(r?.productoId)}:${id(r?.presentacionId)}:${D.fixed(D.quantity(r.cantidad))}`).sort();
    return { clave: d.clave, productos: lista.length, huella: crypto.createHash('sha256').update(lista.join('|')).digest('hex') };
  }
};

// Memoria del proceso (pm2 corre una sola instancia): intentos fallidos por vendedor y permisos ya usados.
const intentos = new Map(), usados = new Map();
setInterval(() => {
  const ahora = Date.now();
  for (const m of [intentos, usados]) for (const [k, v] of m) if (ahora >= (v.expira ?? v)) m.delete(k);
}, 5 * 60000).unref();

function contarIntento(usuarioId) {
  const ahora = Date.now();
  let r = intentos.get(usuarioId);
  if (!r || ahora >= r.expira) { r = { veces: 0, expira: ahora + MINUTOS * 60000 }; intentos.set(usuarioId, r); }
  if (r.veces >= MAX_INTENTOS) throw error(`La clave se escribió mal muchas veces. Esperá ${Math.max(1, Math.ceil((r.expira - ahora) / 60000))} minutos y probá de nuevo.`, 429, 'DEMASIADOS_INTENTOS');
  // Se cuenta al entrar: una ráfaga de pedidos simultáneos tampoco pasa el límite.
  r.veces++;
  r.expira = ahora + MINUTOS * 60000;
}

/** El dueño escribe su clave en la pantalla del vendedor. Devuelve { permiso, autorizadoPor }. */
async function pedir(tenant, usuario, { clave, accion, datos } = {}) {
  if (usuario.rol !== 'vendedor') throw error('Solo el vendedor necesita la clave del dueño.');
  if (!Object.hasOwn(ACCIONES, accion)) throw error('Acción inválida.');
  const normalizados = ACCIONES[accion](datos || {});
  if (typeof clave !== 'string' || !clave || clave.length > 200) throw error('Escribí la clave del dueño.');
  contarIntento(usuario.id);
  const { Usuario, Auditoria } = require('../models');
  let dueno = null;
  for (const u of await Usuario.findAll({ where: { forrajeriaId: tenant, rol: 'dueño', activo: true }, order: [['id', 'ASC']] })) {
    if (await bcrypt.compare(clave, u.passwordHash)) { dueno = u; break; }
  }
  if (!dueno) {
    await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'autorizacion_rechazada', modulo: 'permisos', detalles: JSON.stringify({ accion, ...normalizados }) });
    throw error('Esa no es la clave del dueño. Probá de nuevo.', 403, 'CLAVE_INCORRECTA');
  }
  intentos.delete(usuario.id);
  const permiso = jwt.sign({ tipo: TIPO, tenant, pidio: usuario.id, autorizo: dueno.id, autorizoNombre: dueno.nombre, accion, datos: normalizados, jti: crypto.randomUUID() }, secreto(), { expiresIn: `${MINUTOS}m` });
  return { permiso, autorizadoPor: dueno.nombre };
}

/** Busca entre los permisos recibidos uno vigente, de este vendedor y negocio, para esta acción exacta. O null. */
function buscar(tenant, usuario, permisos, accion, datos) {
  let esperado;
  try { esperado = JSON.stringify(ACCIONES[accion](datos)); } catch { return null; }
  for (const p of (Array.isArray(permisos) ? permisos : [permisos]).slice(0, 50)) {
    if (typeof p !== 'string') continue;
    try {
      const d = jwt.verify(p, secreto(), { algorithms: ['HS256'] });
      if (d.tipo === TIPO && d.tenant === tenant && d.pidio === usuario.id && d.accion === accion && !usados.has(d.jti) && JSON.stringify(d.datos) === esperado) {
        return { jti: d.jti, expira: d.exp * 1000, id: d.autorizo, nombre: d.autorizoNombre };
      }
    } catch { /* vencido o ajeno: no vale */ }
  }
  return null;
}

/** Cada permiso sirve una sola vez. Se llama cuando la venta o la anulación ya quedó guardada. */
function gastar(autorizaciones) {
  for (const a of autorizaciones) if (a) usados.set(a.jti, a.expira);
}

/** Lo que se agrega a la auditoría: quién lo pidió y quién lo autorizó. */
const registro = (usuario, a) => a ? { pidioId: usuario.id, pidio: usuario.nombre, autorizoId: a.id, autorizo: a.nombre } : {};

/** Últimos permisos usados, para que el dueño los vea en Equipo. */
async function historial(tenant) {
  const { Auditoria } = require('../models');
  const { Op } = require('sequelize');
  const filas = await Auditoria.findAll({
    where: { forrajeriaId: tenant, [Op.or]: [
      { accion: 'autorizacion_rechazada' },
      { accion: ['precio_manual_venta', 'descuento_autorizado', 'anular_venta', 'llego_mercaderia'], detalles: { [Op.like]: '%"autorizo":%' } }
    ] },
    order: [['id', 'DESC']], limit: 50
  });
  const { Usuario } = require('../models');
  const nombres = new Map((await Usuario.findAll({ where: { forrajeriaId: tenant }, attributes: ['id', 'nombre'] })).map(u => [u.id, u.nombre]));
  return filas.map(f => {
    let d = {}; try { d = JSON.parse(f.detalles); } catch { /* registro viejo */ }
    return { id: f.id, fecha: f.createdAt, accion: f.accion === 'autorizacion_rechazada' ? d.accion : f.accion, rechazada: f.accion === 'autorizacion_rechazada', pidio: d.pidio || nombres.get(f.usuarioId) || '—', autorizo: d.autorizo || null, ventaId: d.ventaId || null, precioLista: d.precioLista || null, precioCobrado: d.precioCobrado || d.precio || null, importe: d.importe || null, total: d.total || null, motivo: d.motivo || null, productos: d.productos || null };
  });
}

module.exports = { pedir, buscar, gastar, registro, historial, _intentos: intentos };
