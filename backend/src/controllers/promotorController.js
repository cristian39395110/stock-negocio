// Pantalla del promotor y administración de promotores (superadmin). La lógica está en promotorService.
const servicio = require("../services/promotorService");
const { Usuario, Forrajeria } = require("../models");

const responder = (res, error, mensaje) => {
  if (!error.status || error.status >= 500) console.error(mensaje, error);
  return res.status(error.status || 500).json({ ok: false, mensaje: error.status ? error.message : mensaje });
};

// ---------- Promotor ----------
const panel = async (req, res) => {
  try {
    return res.json({ ok: true, ...(await servicio.panelPromotor(req.usuario.id)) });
  } catch (e) {
    return responder(res, e, "Error al cargar tu panel.");
  }
};

const crearNegocio = async (req, res) => {
  try {
    const r = await servicio.crearNegocio(req.usuario, req.body || {}, req.ip);
    return res.status(201).json({ ok: true, mensaje: `«${r.negocio.nombre}» quedó creado con ${servicio.DIAS_PRUEBA_PROMOTOR} días de prueba.`, ...r });
  } catch (e) {
    return responder(res, e, "Error al dar de alta el negocio.");
  }
};

// ---------- Superadmin ----------
const resumenAdmin = async (req, res) => {
  try {
    return res.json({ ok: true, ...(await servicio.resumenAdmin()) });
  } catch (e) {
    return responder(res, e, "Error al cargar los promotores.");
  }
};

const crearPromotor = async (req, res) => {
  try {
    const p = await servicio.crearPromotor(req.body || {}, req.usuario.id);
    return res.status(201).json({ ok: true, mensaje: `Promotor ${p.nombre} creado. Entra con el usuario «${p.usuario}».`, promotor: p });
  } catch (e) {
    return responder(res, e, "Error al crear el promotor.");
  }
};

const cambiarEstado = async (req, res) => {
  try {
    const p = await servicio.cambiarEstadoPromotor(req.params.id, req.body?.activo, req.usuario.id);
    return res.json({ ok: true, mensaje: p.activo ? `${p.nombre} puede volver a entrar.` : `${p.nombre} quedó pausado: ya no puede entrar. Sus negocios siguen igual.` });
  } catch (e) {
    return responder(res, e, "Error al cambiar el estado del promotor.");
  }
};

const cambiarClavePromotor = async (req, res) => {
  try {
    const p = await servicio.buscarPromotor(req.params.id);
    await servicio.cambiarClaveUsuario(p, req.body?.password, req.usuario.id, "CAMBIAR_CLAVE_PROMOTOR");
    return res.json({ ok: true, mensaje: `Contraseña de ${p.nombre} cambiada.` });
  } catch (e) {
    return responder(res, e, "Error al cambiar la contraseña.");
  }
};

// Cambia la contraseña del dueño (el primero creado, que es el que dio de alta el promotor o el panel).
const cambiarClaveDueno = async (req, res) => {
  try {
    const negocio = await Forrajeria.findByPk(req.params.id, { attributes: ["id", "nombre"] });
    if (!negocio) return res.status(404).json({ ok: false, mensaje: "Negocio no encontrado." });
    const dueno = await Usuario.findOne({ where: { forrajeriaId: negocio.id, rol: "dueño" }, order: [["id", "ASC"]] });
    if (!dueno) return res.status(404).json({ ok: false, mensaje: "Ese negocio no tiene usuario dueño." });
    await servicio.cambiarClaveUsuario(dueno, req.body?.password, req.usuario.id, "CAMBIAR_CLAVE_DUENO", negocio.id);
    return res.json({ ok: true, mensaje: `Contraseña del dueño de ${negocio.nombre} cambiada. Entra con el usuario «${dueno.usuario}».` });
  } catch (e) {
    return responder(res, e, "Error al cambiar la contraseña del dueño.");
  }
};

const pagarComision = async (req, res) => {
  try {
    const c = await servicio.marcarComisionPagada(req.params.id, req.usuario.id, req.body?.nota);
    return res.json({ ok: true, mensaje: `Comisión marcada como pagada${c.promotor?.nombre ? ` a ${c.promotor.nombre}` : ""}.` });
  } catch (e) {
    return responder(res, e, "Error al marcar la comisión.");
  }
};

const guardarMeta = async (req, res) => {
  try {
    const n = await servicio.guardarMeta(req.body?.cantidad);
    return res.json({ ok: true, mensaje: n ? `Meta del mes: ${n} ${n === 1 ? "negocio" : "negocios"}.` : "Sin meta del mes.", meta: n });
  } catch (e) {
    return responder(res, e, "Error al guardar la meta.");
  }
};

module.exports = { panel, crearNegocio, resumenAdmin, crearPromotor, cambiarEstado, cambiarClavePromotor, cambiarClaveDueno, pagarComision, guardarMeta };
