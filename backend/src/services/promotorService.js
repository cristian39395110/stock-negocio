// Promotores: personas que venden el sistema a los comercios.
// - Dan de alta negocios con 2 días de prueba (después, 48 h para pagar y se corta solo).
// - No pueden dar de baja, extender ni cambiar precios: eso lo hace solo el superadmin.
// - Cobran la primera cuota de cada negocio (ComisionPromotor, se genera en suscripcionService).
// - Ranking del mes y de siempre: cuenta negocios que pagaron la primera cuota.
const bcrypt = require("bcryptjs");
const { Op } = require("sequelize");
const sequelize = require("../config/database");
const { Forrajeria, Usuario, Suscripcion, Auditoria, ComisionPromotor, ConfiguracionSistema } = require("../models");
const { crearSuscripcionInicial, calcularLimiteTolerancia } = require("./suscripcionService");
const configuracionSistema = require("./configuracionSistemaService");
const datosEjemplo = require("./datosEjemploService");
const { RUBRO_POR_DEFECTO, esRubro } = require("../config/rubros");

const DIAS_PRUEBA_PROMOTOR = 2;
const CLAVE_META = "meta_promotores";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const errorCon = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status });
const texto = (v, max) => String(v ?? "").trim().slice(0, max);
// Últimos 10 dígitos: así "+54 9 341 555-1234" y "341 5551234" son el mismo teléfono.
const telefonoComparable = t => String(t || "").replace(/\D/g, "").slice(-10);

// Primer instante del mes actual en hora de Argentina (UTC-3, sin horario de verano).
function inicioMes(ahora = new Date()) {
  const ar = new Date(ahora.getTime() - 3 * 3600000);
  return new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), 1, 3, 0, 0));
}

// ---------- Meta del mes (una para todos) ----------
async function leerMeta() {
  try {
    const fila = await ConfiguracionSistema.findByPk(CLAVE_META);
    const n = fila ? Number(JSON.parse(fila.valor)?.cantidad) : 0;
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

async function guardarMeta(cantidad) {
  const n = Number(cantidad);
  if (!Number.isInteger(n) || n < 0 || n > 1000) throw errorCon("La meta es un número entero entre 0 y 1000 (0 = sin meta).");
  try {
    await ConfiguracionSistema.upsert({ clave: CLAVE_META, valor: JSON.stringify({ cantidad: n }) });
  } catch (e) {
    if (/configuracion_sistema/.test(e.original?.sqlMessage || e.message)) throw errorCon("Falta crear la tabla de configuración (migración aplicarConfiguracionSistema.js).", 503);
    throw e;
  }
  return n;
}

// ---------- Ranking ----------
// Cuenta negocios con la primera cuota pagada (una comisión = un negocio vendido).
async function ranking() {
  const [promotores, comisiones] = await Promise.all([
    Usuario.findAll({ where: { rol: "promotor" }, attributes: ["id", "nombre", "activo"], raw: true }),
    ComisionPromotor.findAll({ attributes: ["promotorId", "createdAt"], raw: true })
  ]);
  const desde = inicioMes();
  const cuenta = {};
  for (const c of comisiones) {
    const k = cuenta[c.promotorId] || (cuenta[c.promotorId] = { mes: 0, total: 0 });
    k.total++;
    if (new Date(c.createdAt) >= desde) k.mes++;
  }
  const armar = campo => promotores
    .map(p => ({ promotorId: p.id, nombre: p.nombre, cantidad: cuenta[p.id]?.[campo] || 0, activo: !!p.activo }))
    // Los promotores pausados solo aparecen si vendieron algo.
    .filter(p => p.activo || p.cantidad > 0)
    .sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, "es"))
    // Empatados comparten puesto (1, 2, 2, 4…).
    .map((p, _, lista) => ({ ...p, puesto: 1 + lista.filter(x => x.cantidad > p.cantidad).length }));
  return { mes: armar("mes"), historial: armar("total"), desde };
}

// ---------- Negocios con prueba repetida (mismo email o teléfono) ----------
async function negociosPrevios(email, telefono) {
  const tel = telefonoComparable(telefono);
  const candidatos = await Forrajeria.findAll({
    where: { [Op.or]: [{ emailContacto: email }, { telefono: { [Op.ne]: null } }] },
    attributes: ["id", "nombre", "emailContacto", "telefono", "numeroPrueba", "estadoSuscripcion", "fechaInicio"],
    raw: true
  });
  return candidatos.filter(f =>
    String(f.emailContacto || "").toLowerCase() === email ||
    (tel.length >= 8 && telefonoComparable(f.telefono) === tel)
  );
}

// ---------- Alta de negocio por un promotor ----------
async function crearNegocio(promotor, body, ip = null) {
  const nombre = texto(body.nombre, 150);
  const email = texto(body.email, 120).toLowerCase();
  const telefono = texto(body.telefono, 50);
  const password = String(body.password ?? "");
  const direccion = texto(body.direccion, 255) || null;
  const rubro = body.rubro || RUBRO_POR_DEFECTO;
  const latitud = Number(body.latitud);
  const longitud = Number(body.longitud);
  const cargarEjemplos = [true, "true", "on", "1"].includes(body.cargarEjemplos);

  if (!nombre) throw errorCon("Falta el nombre del negocio.");
  if (!EMAIL.test(email)) throw errorCon("El email no es válido.");
  if (telefonoComparable(telefono).length < 8) throw errorCon("Falta el teléfono o WhatsApp (con código de área).");
  if (password.length < 8) throw errorCon("La contraseña tiene que tener al menos 8 caracteres.");
  if (!esRubro(rubro)) throw errorCon("Rubro inválido.");
  if (body.latitud === undefined || body.latitud === null || body.latitud === "" ||
      !Number.isFinite(latitud) || !Number.isFinite(longitud) ||
      Math.abs(latitud) > 90 || Math.abs(longitud) > 180 || (latitud === 0 && longitud === 0)) {
    throw errorCon("Falta la ubicación: tocá «Usar mi ubicación actual» estando en el local.");
  }

  // El precio sale siempre de los planes que fija el superadmin: el promotor solo elige cuál.
  const { planes } = await configuracionSistema.obtener();
  const plan = planes.find(p => p.id === body.plan || p.nombre === body.plan);
  if (!plan) throw errorCon("Elegí uno de los planes de la lista.");

  // El email es el usuario con el que entra el dueño: no puede repetirse.
  const ocupado = await Usuario.findOne({ where: { usuario: email }, include: [{ model: Forrajeria, as: "forrajeria", attributes: ["nombre"] }] });
  if (ocupado) {
    throw errorCon(`Ese email ya se usa para entrar${ocupado.forrajeria ? ` a «${ocupado.forrajeria.nombre}»` : ""}. Si es el mismo comercio que vuelve a probar, usá otro email: al administrador le llega el aviso igual por el teléfono.`, 409);
  }

  const previos = await negociosPrevios(email, telefono);
  const numeroPrueba = previos.length ? Math.max(...previos.map(f => Number(f.numeroPrueba) || 1)) + 1 : 1;

  return sequelize.transaction(async t => {
    const vence = new Date(Date.now() + DIAS_PRUEBA_PROMOTOR * 86400000);
    const forrajeria = await Forrajeria.create({
      nombre,
      rubro,
      direccion,
      telefono,
      emailContacto: email,
      precioMensual: plan.precio,
      diasPrueba: DIAS_PRUEBA_PROMOTOR,
      estadoSuscripcion: "PRUEBA",
      fechaInicio: new Date(),
      fechaVencimiento: vence,
      fechaLimiteTolerancia: calcularLimiteTolerancia(vence),
      activa: true,
      promotorId: promotor.id,
      latitud: latitud.toFixed(7),
      longitud: longitud.toFixed(7),
      numeroPrueba
    }, { transaction: t });

    await crearSuscripcionInicial(forrajeria, DIAS_PRUEBA_PROMOTOR, plan.precio, t, plan.nombre);

    const dueno = await Usuario.create({
      forrajeriaId: forrajeria.id,
      nombre: `Dueño de ${nombre}`.slice(0, 120),
      usuario: email,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      rol: "dueño",
      activo: true
    }, { transaction: t });

    const ejemplos = cargarEjemplos ? await datosEjemplo.cargar(forrajeria.id, rubro, dueno.id, t) : 0;

    await Auditoria.create({
      forrajeriaId: forrajeria.id,
      usuarioId: promotor.id,
      accion: "CREAR_FORRAJERIA_PROMOTOR",
      modulo: "Promotores",
      ip,
      detalles: `Alta por el promotor ${promotor.nombre}. Negocio '${nombre}', usuario '${email}', plan ${plan.nombre} ($${plan.precio}/mes), prueba de ${DIAS_PRUEBA_PROMOTOR} días. Ubicación: ${latitud.toFixed(6)}, ${longitud.toFixed(6)}.${ejemplos ? ` Productos de ejemplo: ${ejemplos}.` : ""}`
    }, { transaction: t });

    if (numeroPrueba > 1) {
      await Auditoria.create({
        forrajeriaId: forrajeria.id,
        usuarioId: promotor.id,
        accion: "PRUEBA_REPETIDA",
        modulo: "Promotores",
        detalles: `«${nombre}» ya usó ${numeroPrueba} pruebas. Negocios anteriores con el mismo email o teléfono: ${previos.map(f => `«${f.nombre}» (#${f.id}, ${f.estadoSuscripcion})`).join(", ")}. Lo dio de alta ${promotor.nombre}.`
      }, { transaction: t });
    }

    return {
      negocio: { id: forrajeria.id, nombre, plan: plan.nombre, precioMensual: plan.precio, pruebaHasta: vence, numeroPrueba },
      acceso: { usuario: email }
    };
  });
}

// ---------- Pantalla del promotor ----------
async function panelPromotor(promotorId) {
  const [negocios, comisiones, rank, meta, { planes }] = await Promise.all([
    Forrajeria.findAll({
      where: { promotorId },
      attributes: ["id", "nombre", "rubro", "telefono", "emailContacto", "estadoSuscripcion", "precioMensual", "fechaInicio", "fechaVencimiento", "fechaLimiteTolerancia", "ultimoPagoAprobado", "numeroPrueba"],
      include: [{ model: Suscripcion, as: "suscripcion", attributes: ["planNombre"] }],
      order: [["createdAt", "DESC"]]
    }),
    ComisionPromotor.findAll({ where: { promotorId }, order: [["createdAt", "DESC"]], raw: true }),
    ranking(),
    leerMeta(),
    configuracionSistema.obtener()
  ]);
  const porNegocio = new Map(comisiones.map(c => [c.forrajeriaId, c]));
  return {
    diasPrueba: DIAS_PRUEBA_PROMOTOR,
    planes,
    meta,
    ranking: rank,
    negocios: negocios.map(f => ({ ...f.toJSON(), comision: porNegocio.get(f.id) || null })),
    comisiones: comisiones.map(c => ({ ...c, negocio: negocios.find(f => f.id === c.forrajeriaId)?.nombre || `#${c.forrajeriaId}` }))
  };
}

// ---------- Superadmin: promotores, comisiones y avisos ----------
async function resumenAdmin() {
  const [promotores, negocios, comisiones, rank, meta, repetidos] = await Promise.all([
    Usuario.findAll({ where: { rol: "promotor" }, attributes: ["id", "nombre", "usuario", "email", "activo", "ultimoAcceso", "createdAt"], order: [["nombre", "ASC"]], raw: true }),
    Forrajeria.findAll({ where: { promotorId: { [Op.ne]: null } }, attributes: ["id", "promotorId", "estadoSuscripcion"], raw: true }),
    ComisionPromotor.findAll({
      include: [{ model: Forrajeria, as: "forrajeria", attributes: ["nombre"] }, { model: Usuario, as: "promotor", attributes: ["nombre"] }],
      order: [["createdAt", "DESC"]]
    }),
    ranking(),
    leerMeta(),
    Forrajeria.findAll({
      where: { numeroPrueba: { [Op.gt]: 1 }, createdAt: { [Op.gte]: new Date(Date.now() - 60 * 86400000) } },
      attributes: ["id", "nombre", "numeroPrueba", "telefono", "emailContacto", "promotorId", "createdAt"],
      include: [{ model: Usuario, as: "promotor", attributes: ["nombre"] }],
      order: [["createdAt", "DESC"]]
    })
  ]);
  const desde = inicioMes();
  const lista = promotores.map(p => {
    const suyos = negocios.filter(f => f.promotorId === p.id);
    const susComisiones = comisiones.filter(c => c.promotorId === p.id);
    return {
      ...p,
      negocios: suyos.length,
      enPrueba: suyos.filter(f => f.estadoSuscripcion === "PRUEBA").length,
      alDia: suyos.filter(f => f.estadoSuscripcion === "ACTIVA").length,
      vendidosMes: susComisiones.filter(c => new Date(c.createdAt) >= desde).length,
      vendidosTotal: susComisiones.length,
      aCobrar: susComisiones.filter(c => c.estado === "A_COBRAR").reduce((s, c) => s + Number(c.monto), 0)
    };
  });
  return { promotores: lista, comisiones, ranking: rank, meta, pruebasRepetidas: repetidos, diasPrueba: DIAS_PRUEBA_PROMOTOR };
}

async function crearPromotor(body, adminId) {
  const nombre = texto(body.nombre, 120);
  const usuario = texto(body.usuario, 80).toLowerCase();
  const email = texto(body.email, 120) || null;
  const password = String(body.password ?? "");
  if (!nombre || !usuario) throw errorCon("Nombre y usuario son obligatorios.");
  if (/\s/.test(usuario)) throw errorCon("El usuario no puede tener espacios.");
  if (password.length < 8) throw errorCon("La contraseña tiene que tener al menos 8 caracteres.");
  if (email && !EMAIL.test(email)) throw errorCon("El email no es válido.");
  if (await Usuario.findOne({ where: { usuario } })) throw errorCon("Ese usuario ya existe. Elegí otro.", 409);
  const p = await Usuario.create({ forrajeriaId: null, nombre, usuario, email, passwordHash: await bcrypt.hash(password, 10), rol: "promotor", activo: true });
  await Auditoria.create({ usuarioId: adminId, accion: "CREAR_PROMOTOR", modulo: "Promotores", detalles: `Promotor '${nombre}' (usuario '${usuario}') creado.` });
  return { id: p.id, nombre, usuario };
}

async function buscarPromotor(id) {
  const p = await Usuario.findOne({ where: { id, rol: "promotor" } });
  if (!p) throw errorCon("Promotor no encontrado.", 404);
  return p;
}

async function cambiarEstadoPromotor(id, activo, adminId) {
  const p = await buscarPromotor(id);
  p.activo = !!activo;
  await p.save();
  await Auditoria.create({ usuarioId: adminId, accion: activo ? "ACTIVAR_PROMOTOR" : "PAUSAR_PROMOTOR", modulo: "Promotores", detalles: `Promotor '${p.nombre}' ${activo ? "activado" : "pausado"}. Sus negocios siguen igual.` });
  return p;
}

async function cambiarClaveUsuario(usuario, password, adminId, accion, forrajeriaId = null) {
  if (String(password ?? "").length < 8) throw errorCon("La contraseña tiene que tener al menos 8 caracteres.");
  usuario.passwordHash = await bcrypt.hash(String(password), 10);
  await usuario.save();
  await Auditoria.create({ forrajeriaId, usuarioId: adminId, accion, modulo: "Superadmin", detalles: `Contraseña de '${usuario.usuario}' cambiada por el administrador.` });
}

async function marcarComisionPagada(id, adminId, nota) {
  const c = await ComisionPromotor.findByPk(id, { include: [{ model: Forrajeria, as: "forrajeria", attributes: ["nombre"] }, { model: Usuario, as: "promotor", attributes: ["nombre"] }] });
  if (!c) throw errorCon("Comisión no encontrada.", 404);
  if (c.estado === "PAGADA") return c;
  await c.update({ estado: "PAGADA", fechaPagada: new Date(), pagadaPorUsuarioId: adminId, nota: texto(nota, 200) || null });
  await Auditoria.create({ forrajeriaId: c.forrajeriaId, usuarioId: adminId, accion: "PAGAR_COMISION_PROMOTOR", modulo: "Promotores", detalles: `Comisión de $${c.monto} pagada a ${c.promotor?.nombre || `#${c.promotorId}`} por «${c.forrajeria?.nombre || c.forrajeriaId}».${nota ? ` Nota: ${texto(nota, 200)}` : ""}` });
  return c;
}

module.exports = {
  DIAS_PRUEBA_PROMOTOR,
  inicioMes,
  leerMeta,
  guardarMeta,
  ranking,
  crearNegocio,
  panelPromotor,
  resumenAdmin,
  crearPromotor,
  buscarPromotor,
  cambiarEstadoPromotor,
  cambiarClaveUsuario,
  marcarComisionPagada
};
