const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const { Op, fn, col } = require("sequelize");
const { Forrajeria, Usuario, Suscripcion, PagoSuscripcion, Auditoria, Venta, Producto } = require("../models");
const { crearSuscripcionInicial, calcularLimiteTolerancia, sumarMeses } = require("../services/suscripcionService");
const sequelize = require("../config/database");
const { RUBRO_POR_DEFECTO, esRubro } = require("../config/rubros");
const datosEjemplo = require("../services/datosEjemploService");
const configuracionSistema = require("../services/configuracionSistemaService");
const mercadoPagoService = require("../services/mercadoPagoService");

// Uso del sistema por negocio: ventas de los últimos 7 días, última venta y productos activos.
// Sirve para ver de un vistazo quién está trabajando y a quién hay que llamar.
async function usoPorNegocio() {
  const hace7 = new Date(Date.now() - 7 * 86400000);
  const [ventas7, ultimas, productos] = await Promise.all([
    Venta.findAll({ attributes: ["forrajeriaId", [fn("COUNT", col("id")), "n"]], where: { estado: "confirmada", createdAt: { [Op.gte]: hace7 } }, group: ["forrajeriaId"], raw: true }),
    Venta.findAll({ attributes: ["forrajeriaId", [fn("MAX", col("createdAt")), "ultima"]], where: { estado: "confirmada" }, group: ["forrajeriaId"], raw: true }),
    Producto.findAll({ attributes: ["forrajeriaId", [fn("COUNT", col("id")), "n"]], where: { activo: true }, group: ["forrajeriaId"], raw: true })
  ]);
  const uso = new Map();
  const de = id => uso.get(id) || uso.set(id, { ventas7d: 0, ultimaVenta: null, productos: 0 }).get(id);
  ventas7.forEach(v => { de(v.forrajeriaId).ventas7d = Number(v.n); });
  ultimas.forEach(v => { de(v.forrajeriaId).ultimaVenta = v.ultima; });
  productos.forEach(p => { de(p.forrajeriaId).productos = Number(p.n); });
  return uso;
}

const listarForrajerias = async (req, res) => {
  try {
    const [forrajerias, uso] = await Promise.all([
      Forrajeria.findAll({
        include: [
          {
            model: Usuario,
            as: "usuarios",
            attributes: ["id", "nombre", "usuario", "rol", "activo", "ultimoAcceso"]
          },
          {
            model: Suscripcion,
            as: "suscripcion"
          },
          {
            model: Usuario,
            as: "promotor",
            attributes: ["id", "nombre"]
          }
        ],
        order: [["createdAt", "DESC"]]
      }),
      usoPorNegocio()
    ]);

    return res.json({
      ok: true,
      total: forrajerias.length,
      forrajerias: forrajerias.map(f => {
        const datos = f.toJSON();
        const accesos = (datos.usuarios || []).map(u => u.ultimoAcceso).filter(Boolean).map(d => new Date(d).getTime());
        return {
          ...datos,
          uso: {
            ...(uso.get(f.id) || { ventas7d: 0, ultimaVenta: null, productos: 0 }),
            ultimoIngreso: accesos.length ? new Date(Math.max(...accesos)) : null
          }
        };
      })
    });
  } catch (error) {
    console.error("Error en superadmin/listarForrajerias:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar forrajerías." });
  }
};

const crearForrajeria = async (req, res) => {
  if (!Number.isFinite(Number(req.body.precioMensual ?? 15000)) || Number(req.body.precioMensual ?? 15000) <= 0 || !Number.isInteger(Number(req.body.diasPrueba ?? 7)) || Number(req.body.diasPrueba ?? 7) < 0) return res.status(400).json({ok:false,mensaje:'Precio o período de prueba inválido.'});
  const {
    nombre,
    cuit,
    direccion,
    telefono,
    emailContacto,
    precioMensual = 15000,
    diasPrueba = 7,
    duenoNombre,
    duenoUsuario,
    duenoPassword,
    rubro = RUBRO_POR_DEFECTO
  } = req.body;
  const planNombre = String(req.body.plan || "Personalizado").trim().slice(0, 100) || "Personalizado";
  // Casilla del formulario ("on") o booleano desde la API.
  const cargarEjemplos = [true, "true", "on", "1"].includes(req.body.cargarEjemplos);

  if (!esRubro(rubro)) {
    return res.status(400).json({ ok: false, mensaje: "Rubro inválido." });
  }

  if (!nombre || !duenoUsuario || !duenoPassword) {
    return res.status(400).json({
      ok: false,
      mensaje: "Nombre de forrajería, usuario del dueño y contraseña son obligatorios."
    });
  }

  // Verificar usuario disponible
  const usuarioExistente = await Usuario.findOne({ where: { usuario: duenoUsuario } });
  if (usuarioExistente) {
    return res.status(400).json({
      ok: false,
      mensaje: "El nombre de usuario para el dueño ya se encuentra en uso."
    });
  }

  try {
    const resultado = await sequelize.transaction(async (t) => {
      // 1. Crear Forrajería
      const forrajeria = await Forrajeria.create(
        {
          nombre,
          rubro,
          cuit,
          direccion,
          telefono,
          emailContacto,
          precioMensual,
          diasPrueba,
          estadoSuscripcion: "PRUEBA",
          fechaInicio: new Date(),
          fechaVencimiento: new Date(Date.now() + diasPrueba * 86400000),
          fechaLimiteTolerancia: calcularLimiteTolerancia(new Date(Date.now() + diasPrueba * 86400000)),
          activa: true
        },
        { transaction: t }
      );

      // 2. Crear Suscripción SaaS
      await crearSuscripcionInicial(forrajeria, diasPrueba, precioMensual, t, planNombre);

      // 3. Crear Usuario Dueño
      const passwordHash = await bcrypt.hash(duenoPassword, 10);
      const dueno = await Usuario.create(
        {
          forrajeriaId: forrajeria.id,
          nombre: duenoNombre || `Dueño de ${nombre}`,
          usuario: duenoUsuario,
          email: emailContacto,
          passwordHash,
          rol: "dueño",
          activo: true
        },
        { transaction: t }
      );

      // 4. Productos de ejemplo del rubro (opcional, para la prueba gratis)
      const ejemplos = cargarEjemplos ? await datosEjemplo.cargar(forrajeria.id, rubro, dueno.id, t) : 0;

      // 5. Auditar creación
      await Auditoria.create(
        {
          forrajeriaId: forrajeria.id,
          usuarioId: req.usuario?.id,
          accion: "CREAR_FORRAJERIA",
          modulo: "Superadmin",
          detalles: `Forrajería '${nombre}' creada con éxito. Dueño inicial: '${duenoUsuario}'. Rubro: ${rubro}. Plan: ${planNombre} ($${precioMensual}/mes). Período de prueba: ${diasPrueba} días.${ejemplos ? ` Productos de ejemplo: ${ejemplos}.` : ''}`
        },
        { transaction: t }
      );

      return { forrajeria, dueno };
    });

    return res.status(201).json({
      ok: true,
      mensaje: "Forrajería y usuario dueño creados exitosamente.",
      forrajeria: resultado.forrajeria,
      dueno: {
        id: resultado.dueno.id,
        nombre: resultado.dueno.nombre,
        usuario: resultado.dueno.usuario,
        rol: resultado.dueno.rol
      }
    });
  } catch (error) {
    console.error("Error al crear forrajería:", error);
    return res.status(500).json({
      ok: false,
      mensaje: "Error interno al crear forrajería."
    });
  }
};

const cambiarEstadoManual = async (req, res) => {
  try {
    const { id } = req.params;
    const { nuevoEstado, motivo } = req.body;

    if (!["PRUEBA", "ACTIVA", "TOLERANCIA", "SUSPENDIDA", "CANCELADA"].includes(nuevoEstado)) {
      return res.status(400).json({ ok: false, mensaje: "Estado de suscripción inválido." });
    }

    const forrajeria = await Forrajeria.findByPk(id, {
      include: [{ model: Suscripcion, as: "suscripcion" }]
    });

    if (!forrajeria) {
      return res.status(404).json({ ok: false, mensaje: "Forrajería no encontrada." });
    }

    const estadoAnterior = forrajeria.estadoSuscripcion;
    forrajeria.estadoSuscripcion = nuevoEstado;
    await forrajeria.save();

    if (forrajeria.suscripcion) {
      forrajeria.suscripcion.estado = nuevoEstado;
      await forrajeria.suscripcion.save();
    }

    await Auditoria.create({
      forrajeriaId: forrajeria.id,
      usuarioId: req.usuario?.id,
      accion: `CAMBIO_MANUAL_ESTADO_${nuevoEstado}`,
      modulo: "Superadmin",
      detalles: `Superadmin cambió estado de ${estadoAnterior} a ${nuevoEstado}. Motivo: ${motivo || "Decisión administrativa"}`
    });

    return res.json({
      ok: true,
      mensaje: `Estado de la forrajería actualizado a ${nuevoEstado}.`,
      forrajeria
    });
  } catch (error) {
    console.error("Error en cambiarEstadoManual:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al actualizar estado." });
  }
};

const otorgarDiasAdicionales = async (req, res) => {
  try {
    const { id } = req.params;
    const { dias = 7, motivo = "Extensión de cortesía" } = req.body;
    if (!Number.isInteger(Number(dias)) || Number(dias) <= 0 || Number(dias) > 3650) return res.status(400).json({ok:false,mensaje:'Cantidad de días inválida.'});

    const forrajeria = await Forrajeria.findByPk(id, {
      include: [{ model: Suscripcion, as: "suscripcion" }]
    });

    if (!forrajeria) {
      return res.status(404).json({ ok: false, mensaje: "Forrajería no encontrada." });
    }
    if (forrajeria.estadoSuscripcion === "CANCELADA") {
      return res.status(409).json({ ok: false, mensaje: "El negocio está dado de baja. Primero reactivalo." });
    }

    const base = new Date(forrajeria.fechaVencimiento > new Date() ? forrajeria.fechaVencimiento : new Date());
    base.setDate(base.getDate() + parseInt(dias, 10));

    const nuevoLimite = calcularLimiteTolerancia(base);
    // Si está en prueba, los días se suman a la prueba (sigue "En prueba" hasta que pague).
    const nuevoEstado = forrajeria.estadoSuscripcion === "PRUEBA" ? "PRUEBA" : "ACTIVA";

    forrajeria.fechaVencimiento = base;
    forrajeria.fechaLimiteTolerancia = nuevoLimite;
    forrajeria.estadoSuscripcion = nuevoEstado;
    await forrajeria.save();

    if (forrajeria.suscripcion) {
      forrajeria.suscripcion.fechaVencimiento = base;
      forrajeria.suscripcion.fechaLimiteTolerancia = nuevoLimite;
      forrajeria.suscripcion.estado = nuevoEstado;
      await forrajeria.suscripcion.save();
    }

    await Auditoria.create({
      forrajeriaId: forrajeria.id,
      usuarioId: req.usuario?.id,
      accion: "OTORGAR_DIAS_ADICIONALES",
      modulo: "Superadmin",
      detalles: `Se otorgaron ${dias} días adicionales. Nuevo vencimiento: ${base.toISOString()}. Motivo: ${motivo}`
    });

    return res.json({
      ok: true,
      mensaje: `Se extendió la vigencia por ${dias} días.`,
      forrajeria
    });
  } catch (error) {
    console.error("Error al otorgar días adicionales:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al otorgar días adicionales." });
  }
};

const actualizarPrecioPlan = async (req, res) => {
  try {
    const { id } = req.params;
    const { nuevoPrecio } = req.body;
    const planNombre = req.body.plan ? String(req.body.plan).trim().slice(0, 100) : null;

    if (!Number.isFinite(Number(nuevoPrecio)) || Number(nuevoPrecio) <= 0) {
      return res.status(400).json({ ok: false, mensaje: "Precio mensual inválido." });
    }

    const forrajeria = await Forrajeria.findByPk(id, {
      include: [{ model: Suscripcion, as: "suscripcion" }]
    });

    if (!forrajeria) {
      return res.status(404).json({ ok: false, mensaje: "Forrajería no encontrada." });
    }

    const precioAnt = forrajeria.precioMensual;
    // Si ya activó el pago automático, Mercado Pago cobra el precio nuevo desde el próximo mes.
    // Si todavía no lo activó, se descarta su enlace y se genera otro con el precio nuevo.
    let descartarEnlace = false;
    if (forrajeria.mercadoPagoPreapprovalId && process.env.MERCADOPAGO_ACCESS_TOKEN) {
      try {
        await mercadoPagoService.cambiarPrecio({ preapprovalId: forrajeria.mercadoPagoPreapprovalId, planId: forrajeria.mercadoPagoPlanId }, nuevoPrecio);
      } catch (e) {
        return res.status(502).json({ ok: false, mensaje: `No se cambió el precio: Mercado Pago no aceptó el cambio del pago automático (${e.message}).` });
      }
    } else if (forrajeria.mercadoPagoPlanId || forrajeria.suscripcion?.initPoint) {
      descartarEnlace = true;
    }
    forrajeria.precioMensual = nuevoPrecio;
    if (descartarEnlace) forrajeria.mercadoPagoPlanId = null;
    await forrajeria.save();

    if (forrajeria.suscripcion) {
      forrajeria.suscripcion.montoMensual = nuevoPrecio;
      if (planNombre) forrajeria.suscripcion.planNombre = planNombre;
      if (descartarEnlace) forrajeria.suscripcion.initPoint = null;
      await forrajeria.suscripcion.save();
    }

    await Auditoria.create({
      forrajeriaId: forrajeria.id,
      usuarioId: req.usuario?.id,
      accion: "ACTUALIZAR_PRECIO_PLAN",
      modulo: "Superadmin",
      detalles: `Precio mensual actualizado de $${precioAnt} a $${nuevoPrecio}.${planNombre ? ` Plan: ${planNombre}.` : ''}`
    });

    return res.json({
      ok: true,
      mensaje: "Precio de la forrajería actualizado correctamente.",
      forrajeria
    });
  } catch (error) {
    console.error("Error al actualizar precio:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al actualizar precio del plan." });
  }
};

const metricasDashboard = async (req, res) => {
  try {
    const todas = await Forrajeria.findAll({
      include: [{ model: PagoSuscripcion, as: "pagos" }]
    });

    let activas = 0;
    let prueba = 0;
    let tolerancia = 0;
    let suspendidas = 0;
    let canceladas = 0;
    let totalCobrado = 0;

    todas.forEach((f) => {
      if (f.estadoSuscripcion === "ACTIVA") activas++;
      else if (f.estadoSuscripcion === "PRUEBA") prueba++;
      else if (f.estadoSuscripcion === "TOLERANCIA") tolerancia++;
      else if (f.estadoSuscripcion === "SUSPENDIDA") suspendidas++;
      else if (f.estadoSuscripcion === "CANCELADA") canceladas++;

      if (f.pagos && f.pagos.length > 0) {
        f.pagos.forEach((p) => {
          if (p.estado === "approved") {
            totalCobrado += Number(p.monto || 0);
          }
        });
      }
    });

    const pagosRecientes = await PagoSuscripcion.findAll({
      order: [["createdAt", "DESC"]],
      limit: 20,
      include: [{ model: Forrajeria, as: "forrajeria", attributes: ["id", "nombre"] }]
    });

    return res.json({
      ok: true,
      metricas: {
        totalForrajerias: todas.length,
        activas,
        prueba,
        tolerancia,
        suspendidas,
        canceladas,
        totalCobrado
      },
      pagosRecientes
    });
  } catch (error) {
    console.error("Error en metricasDashboard:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al obtener métricas." });
  }
};

// Cambia el rubro de un negocio ya creado. Solo afecta sugerencias y ejemplos: no toca productos ni ventas.
const cambiarRubro = async (req, res) => {
  try {
    const { rubro } = req.body;
    if (!esRubro(rubro)) {
      return res.status(400).json({ ok: false, mensaje: "Rubro inválido." });
    }

    const forrajeria = await Forrajeria.findByPk(req.params.id);
    if (!forrajeria) {
      return res.status(404).json({ ok: false, mensaje: "Forrajería no encontrada." });
    }

    const rubroAnterior = forrajeria.rubro;
    if (rubroAnterior === rubro) {
      return res.json({ ok: true, mensaje: "El negocio ya tenía ese rubro.", forrajeria });
    }
    forrajeria.rubro = rubro;
    await forrajeria.save();

    await Auditoria.create({
      forrajeriaId: forrajeria.id,
      usuarioId: req.usuario?.id,
      accion: "CAMBIAR_RUBRO",
      modulo: "Superadmin",
      detalles: `Rubro cambiado de ${rubroAnterior} a ${rubro}.`
    });

    return res.json({ ok: true, mensaje: "Rubro actualizado. El dueño lo verá al volver a ingresar.", forrajeria });
  } catch (error) {
    console.error("Error al cambiar rubro:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al cambiar el rubro." });
  }
};

// "También vende carne": da o saca la pantalla Carne a un negocio de otro rubro. No borra nada al sacarla.
const cambiarVendeCarne = async (req, res) => {
  try {
    const { vendeCarne } = req.body;
    if (typeof vendeCarne !== "boolean") return res.status(400).json({ ok: false, mensaje: "Indicá si vende carne o no." });
    const forrajeria = await Forrajeria.findByPk(req.params.id);
    if (!forrajeria) return res.status(404).json({ ok: false, mensaje: "Negocio no encontrado." });
    if (forrajeria.rubro === "carniceria") return res.status(400).json({ ok: false, mensaje: "Es una carnicería: ya tiene la parte de carne." });
    if (forrajeria.vendeCarne !== vendeCarne) {
      await forrajeria.update({ vendeCarne });
      await Auditoria.create({
        forrajeriaId: forrajeria.id,
        usuarioId: req.usuario?.id,
        accion: "CAMBIAR_VENDE_CARNE",
        modulo: "Superadmin",
        detalles: vendeCarne ? "Se le dio la parte de carne." : "Se le sacó la parte de carne. No se borró nada."
      });
    }
    return res.json({ ok: true, mensaje: vendeCarne ? "Listo: ya tiene la parte de carne. El dueño la verá al volver a ingresar." : "Listo: ya no ve la parte de carne. No se borró nada.", forrajeria });
  } catch (error) {
    console.error("Error al cambiar vende carne:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al guardar el cambio." });
  }
};

// ---------- Suscripción: baja, reactivación y fecha de fin ----------
const responderError = (res, error, mensaje) => {
  if (!error.status || error.status >= 500) console.error(mensaje, error);
  return res.status(error.status || 500).json({ ok: false, mensaje: error.status ? error.message : mensaje });
};

async function buscarNegocio(id) {
  const forrajeria = await Forrajeria.findByPk(id, { include: [{ model: Suscripcion, as: "suscripcion" }] });
  if (!forrajeria) throw Object.assign(new Error("Negocio no encontrado."), { status: 404 });
  return forrajeria;
}

// Cambia estado y fechas en el negocio y en su suscripción a la vez.
async function aplicarCambios(forrajeria, cambios, cambiosSuscripcion = {}) {
  await forrajeria.update(cambios);
  if (forrajeria.suscripcion) {
    const s = {};
    if ("estadoSuscripcion" in cambios) s.estado = cambios.estadoSuscripcion;
    if ("fechaVencimiento" in cambios) s.fechaVencimiento = cambios.fechaVencimiento;
    if ("fechaLimiteTolerancia" in cambios) s.fechaLimiteTolerancia = cambios.fechaLimiteTolerancia;
    if ("mercadoPagoPreapprovalId" in cambios) s.mercadoPagoPreapprovalId = cambios.mercadoPagoPreapprovalId;
    await forrajeria.suscripcion.update({ ...s, ...cambiosSuscripcion });
  }
}

// Dar de baja: bloquea en el momento y cancela el débito automático para que no se le siga cobrando.
const darDeBaja = async (req, res) => {
  try {
    const forrajeria = await buscarNegocio(req.params.id);
    if (forrajeria.estadoSuscripcion === "CANCELADA") return res.json({ ok: true, mensaje: "El negocio ya estaba dado de baja." });
    const motivo = String(req.body.motivo || "Baja desde el panel de administración").slice(0, 300);
    if (forrajeria.mercadoPagoPreapprovalId && process.env.MERCADOPAGO_ACCESS_TOKEN) {
      try {
        await mercadoPagoService.cambiarEstadoSuscripcion(forrajeria.mercadoPagoPreapprovalId, "cancelled");
      } catch (e) {
        return res.status(502).json({ ok: false, mensaje: `No se dio de baja: no se pudo cancelar el pago automático en Mercado Pago (${e.message}).` });
      }
    }
    const estadoAnterior = forrajeria.estadoSuscripcion;
    await aplicarCambios(forrajeria, { estadoSuscripcion: "CANCELADA", mercadoPagoPreapprovalId: null, mercadoPagoPlanId: null }, { initPoint: null });
    await Auditoria.create({ forrajeriaId: forrajeria.id, usuarioId: req.usuario?.id, accion: "BAJA_NEGOCIO", modulo: "Superadmin", detalles: `Baja (antes: ${estadoAnterior}). Pago automático cancelado. Motivo: ${motivo}` });
    return res.json({ ok: true, mensaje: `${forrajeria.nombre} quedó dado de baja y sin pago automático.` });
  } catch (error) {
    return responderError(res, error, "Error al dar de baja.");
  }
};

// Reactivar: vuelve a habilitar un negocio suspendido o dado de baja, si todavía tiene días pagos o de prueba.
const reactivar = async (req, res) => {
  try {
    const forrajeria = await buscarNegocio(req.params.id);
    if (!["SUSPENDIDA", "CANCELADA"].includes(forrajeria.estadoSuscripcion)) return res.json({ ok: true, mensaje: "El negocio ya está habilitado." });
    const vence = new Date(forrajeria.fechaVencimiento);
    if (!(vence > new Date())) {
      return res.status(409).json({ ok: false, mensaje: `Su período terminó el ${vence.toLocaleDateString("es-AR")}. Para reactivarlo, registrá un pago, otorgá días o cambiá la fecha de fin.` });
    }
    const nuevoEstado = forrajeria.ultimoPagoAprobado ? "ACTIVA" : "PRUEBA";
    const estadoAnterior = forrajeria.estadoSuscripcion;
    await aplicarCambios(forrajeria, { estadoSuscripcion: nuevoEstado });
    await Auditoria.create({ forrajeriaId: forrajeria.id, usuarioId: req.usuario?.id, accion: "REACTIVAR_NEGOCIO", modulo: "Superadmin", detalles: `Reactivado de ${estadoAnterior} a ${nuevoEstado}. Vence: ${vence.toISOString()}.` });
    return res.json({ ok: true, mensaje: `${forrajeria.nombre} reactivado hasta el ${vence.toLocaleDateString("es-AR")}.` });
  } catch (error) {
    return responderError(res, error, "Error al reactivar.");
  }
};

// Fecha de fin: hasta qué día (inclusive, hora de Argentina) puede usar el sistema sin pagar de nuevo.
const cambiarVencimiento = async (req, res) => {
  try {
    const fecha = String(req.body.fecha || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return res.status(400).json({ ok: false, mensaje: "Fecha inválida." });
    const vence = new Date(`${fecha}T23:59:59-03:00`);
    const maximo = new Date(Date.now() + 5 * 366 * 86400000);
    if (Number.isNaN(vence.getTime()) || vence > maximo) return res.status(400).json({ ok: false, mensaje: "Fecha inválida (máximo 5 años)." });
    const forrajeria = await buscarNegocio(req.params.id);
    const estadoAnterior = forrajeria.estadoSuscripcion;
    const cambios = { fechaVencimiento: vence, fechaLimiteTolerancia: calcularLimiteTolerancia(vence) };
    // Con fecha futura se rehabilita (salvo si está dado de baja); con fecha pasada, el control
    // automático lo pasa a "2 días para pagar" o lo bloquea.
    if (vence > new Date() && ["TOLERANCIA", "SUSPENDIDA", "ACTIVA"].includes(estadoAnterior)) cambios.estadoSuscripcion = "ACTIVA";
    await aplicarCambios(forrajeria, cambios);
    if (vence <= new Date()) await require("../services/suscripcionService").evaluarEstadoVencimiento(forrajeria.id);
    await Auditoria.create({ forrajeriaId: forrajeria.id, usuarioId: req.usuario?.id, accion: "CAMBIAR_VENCIMIENTO", modulo: "Superadmin", detalles: `Fecha de fin cambiada a ${fecha} (antes: ${estadoAnterior}).` });
    return res.json({ ok: true, mensaje: `Fecha de fin de ${forrajeria.nombre}: ${vence.toLocaleDateString("es-AR")}.` });
  } catch (error) {
    return responderError(res, error, "Error al cambiar la fecha de fin.");
  }
};

// Planes (precio por tamaño de local) y tus datos para que los comercios te transfieran.
const obtenerConfiguracion = async (req, res) => {
  try {
    return res.json({ ok: true, ...(await configuracionSistema.obtener()) });
  } catch (error) {
    return responderError(res, error, "Error al leer la configuración.");
  }
};

const guardarConfiguracion = async (req, res) => {
  try {
    const datos = await configuracionSistema.guardar({ planes: req.body.planes, transferencia: req.body.transferencia });
    await Auditoria.create({ usuarioId: req.usuario?.id, accion: "CONFIGURAR_PLANES_COBRO", modulo: "Superadmin", detalles: `Planes: ${datos.planes.map(p => `${p.nombre} $${p.precio}`).join(", ")}.` });
    return res.json({ ok: true, mensaje: "Configuración guardada. Los precios nuevos se usan al crear negocios; los existentes no cambian.", ...datos });
  } catch (error) {
    return responderError(res, error, "Error al guardar la configuración.");
  }
};

// Entrar a un negocio SOLO PARA MIRAR: se emite un acceso de 2 horas que ve lo mismo que el dueño.
// El servidor rechaza cualquier cambio con ese acceso (middlewares/autenticar.js) y cada entrada queda anotada.
const entrarAMirar = async (req, res) => {
  try {
    const forrajeria = await Forrajeria.findByPk(req.params.id);
    if (!forrajeria) return res.status(404).json({ ok: false, mensaje: "Negocio no encontrado." });
    const dueno = await Usuario.findOne({ where: { forrajeriaId: forrajeria.id, rol: "dueño", activo: true }, order: [["id", "ASC"]] });
    if (!dueno) return res.status(409).json({ ok: false, mensaje: "Ese negocio no tiene un dueño activo para mirar con su usuario." });
    const token = jwt.sign(
      { id: dueno.id, usuario: dueno.usuario, rol: dueno.rol, forrajeriaId: forrajeria.id, modo: "mirar", adminId: req.usuario.id },
      process.env.JWT_SECRET || "super_secret_jwt_key_saas_forrajerias_2026_xyz!",
      { expiresIn: "2h" }
    );
    await Auditoria.create({ forrajeriaId: forrajeria.id, usuarioId: req.usuario.id, accion: "ENTRAR_A_MIRAR", modulo: "Superadmin", ip: req.ip, detalles: `El administrador entró a mirar «${forrajeria.nombre}» (solo lectura, 2 horas).` });
    return res.json({
      ok: true,
      token,
      usuario: {
        id: dueno.id,
        nombre: dueno.nombre,
        usuario: dueno.usuario,
        rol: dueno.rol,
        forrajeriaId: forrajeria.id,
        forrajeria: {
          id: forrajeria.id,
          nombre: forrajeria.nombre,
          rubro: forrajeria.rubro,
          vendeCarne: !!forrajeria.vendeCarne,
          estadoSuscripcion: forrajeria.estadoSuscripcion,
          fechaVencimiento: forrajeria.fechaVencimiento,
          fechaLimiteTolerancia: forrajeria.fechaLimiteTolerancia
        }
      }
    });
  } catch (error) {
    return responderError(res, error, "Error al entrar a mirar el negocio.");
  }
};

// ── Copia diaria a Google Drive: el panel muestra cómo salió la última ──────────────────────────
// deploy/respaldo-drive.sh deja en logs/respaldo-drive.estado "OK fecha carpeta" o "ERROR fecha motivo".
// Solo se lee ese archivo; no se toca nada.
const ARCHIVO_ESTADO_RESPALDO = process.env.RESPALDO_ESTADO || path.resolve(__dirname, "../../../../logs/respaldo-drive.estado");

const estadoRespaldo = async (req, res) => {
  try {
    let texto, info;
    try {
      [texto, info] = await Promise.all([fs.promises.readFile(ARCHIVO_ESTADO_RESPALDO, "utf8"), fs.promises.stat(ARCHIVO_ESTADO_RESPALDO)]);
    } catch (e) {
      if (e.code === "ENOENT") return res.json({ ok: true, respaldo: { configurado: false } });
      throw e;
    }
    texto = texto.trim();
    const m = texto.match(/^(OK|ERROR) \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} ?([\s\S]*)$/);
    return res.json({
      ok: true,
      respaldo: {
        configurado: true,
        estado: m ? m[1] : "DESCONOCIDO",
        fecha: info.mtime.toISOString(),
        detalle: (m ? m[2] : texto).slice(0, 300)
      }
    });
  } catch (error) {
    return responderError(res, error, "No se pudo leer el estado de la copia.");
  }
};

// ── Eliminar un negocio por completo (pensado para negocios de prueba) ─────────────────────────
// Borra el negocio y TODO lo que tenga su forrajeriaId, en una sola transacción: si algo falla, no se borra nada.
// Antes cancela el pago automático de Mercado Pago (si no, al dueño le seguirían cobrando).
// No deja borrar si emitió facturas electrónicas reales (ARCA producción): esas se conservan por ley.
const DIR_FOTOS = path.resolve(__dirname, "../../imagenes-productos");
const archivoFoto = ruta => {
  if (!ruta || !String(ruta).startsWith("/api/imagenes-productos/")) return null;
  const nombre = path.basename(String(ruta));
  return /^[\w-]+\.(jpg|png|webp)$/.test(nombre) ? path.join(DIR_FOTOS, nombre) : null;
};

async function contarDelNegocio(forrajeriaId) {
  const { ClienteCuenta, ComprobanteFiscal } = require("../models");
  const donde = { where: { forrajeriaId } };
  const [productos, ventas, usuarios, pagos, clientes, facturasReales] = await Promise.all([
    Producto.count(donde),
    Venta.count(donde),
    Usuario.count(donde),
    PagoSuscripcion.count(donde),
    ClienteCuenta.count(donde),
    ComprobanteFiscal.count({ where: { forrajeriaId, ambiente: "produccion", estado: { [Op.in]: ["autorizado", "pendiente"] } } })
  ]);
  return { productos, ventas, usuarios, pagos, clientes, facturasReales };
}

const resumenEliminar = async (req, res) => {
  try {
    const forrajeria = await buscarNegocio(req.params.id);
    const cuenta = await contarDelNegocio(forrajeria.id);
    return res.json({ ok: true, negocio: { id: forrajeria.id, nombre: forrajeria.nombre }, cuenta, pagoAutomatico: !!forrajeria.mercadoPagoPreapprovalId });
  } catch (error) {
    return responderError(res, error, "Error al preparar la eliminación.");
  }
};

const eliminarNegocio = async (req, res) => {
  try {
    const forrajeria = await buscarNegocio(req.params.id);
    if (String(req.body?.confirmacion || "").trim() !== String(forrajeria.nombre).trim()) {
      return res.status(400).json({ ok: false, mensaje: "Para eliminar tenés que escribir el nombre exacto del negocio." });
    }
    const cuenta = await contarDelNegocio(forrajeria.id);
    if (cuenta.facturasReales > 0) {
      return res.status(409).json({ ok: false, mensaje: `No se puede eliminar: emitió ${cuenta.facturasReales} factura(s) electrónica(s) reales a ARCA y se tienen que conservar. Podés darlo de baja.` });
    }
    if (forrajeria.mercadoPagoPreapprovalId && process.env.MERCADOPAGO_ACCESS_TOKEN) {
      try {
        await mercadoPagoService.cambiarEstadoSuscripcion(forrajeria.mercadoPagoPreapprovalId, "cancelled");
      } catch (e) {
        return res.status(502).json({ ok: false, mensaje: `No se eliminó nada: no se pudo cancelar el pago automático en Mercado Pago (${e.message}).` });
      }
    }

    const fotos = (await Producto.findAll({ where: { forrajeriaId: forrajeria.id }, attributes: ["imagen"], raw: true })).map(p => p.imagen).filter(Boolean);
    const borradas = {};
    await sequelize.transaction(async transaction => {
      // Todas las tablas que tienen la columna forrajeriaId (incluye las que se agreguen en el futuro).
      const [filas] = await sequelize.query(
        "SELECT c.TABLE_NAME AS tabla FROM information_schema.COLUMNS c JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME " +
        "WHERE c.TABLE_SCHEMA = DATABASE() AND c.COLUMN_NAME = 'forrajeriaId' AND t.TABLE_TYPE = 'BASE TABLE'",
        { transaction }
      );
      let pendientes = filas.map(f => f.tabla || f.TABLE_NAME);
      // Se borra en varias vueltas: si una tabla todavía está referenciada por otra, se reintenta después.
      // En MySQL un error de clave foránea deshace solo esa sentencia, no la transacción.
      for (let vuelta = 0; pendientes.length; vuelta++) {
        const siguen = [];
        for (const tabla of pendientes) {
          try {
            const [r] = await sequelize.query(`DELETE FROM \`${tabla.replace(/`/g, "")}\` WHERE forrajeriaId = ?`, { replacements: [forrajeria.id], transaction });
            borradas[tabla] = (borradas[tabla] || 0) + Number(r?.affectedRows || 0);
          } catch (e) {
            if (e.name === "SequelizeForeignKeyConstraintError" || /ER_ROW_IS_REFERENCED/.test(e.original?.code || "")) siguen.push(tabla);
            else throw e;
          }
        }
        if (siguen.length && (siguen.length === pendientes.length || vuelta > 15)) {
          throw Object.assign(new Error(`No se eliminó nada: quedan datos relacionados en ${siguen.join(", ")}.`), { status: 409 });
        }
        pendientes = siguen;
      }
      await sequelize.query("DELETE FROM `forrajerias` WHERE id = ?", { replacements: [forrajeria.id], transaction });
      await Auditoria.create({
        forrajeriaId: null,
        usuarioId: req.usuario?.id,
        accion: "ELIMINAR_NEGOCIO",
        modulo: "Superadmin",
        ip: req.ip,
        detalles: `Eliminado definitivamente «${forrajeria.nombre}» (id ${forrajeria.id}): ${cuenta.productos} productos, ${cuenta.ventas} ventas, ${cuenta.usuarios} usuarios, ${cuenta.pagos} pagos.`
      }, { transaction });
    });

    // Las fotos se borran recién cuando la base ya quedó bien.
    await Promise.all(fotos.map(f => { const a = archivoFoto(f); return a ? fs.promises.unlink(a).catch(() => {}) : null; }));
    return res.json({ ok: true, mensaje: `«${forrajeria.nombre}» se eliminó por completo.`, borradas });
  } catch (error) {
    return responderError(res, error, "Error al eliminar el negocio.");
  }
};

module.exports = {
  estadoRespaldo,
  resumenEliminar,
  eliminarNegocio,
  entrarAMirar,
  darDeBaja,
  reactivar,
  cambiarVencimiento,
  obtenerConfiguracion,
  guardarConfiguracion,
  listarForrajerias,
  crearForrajeria,
  cambiarEstadoManual,
  otorgarDiasAdicionales,
  actualizarPrecioPlan,
  cambiarRubro,
  cambiarVendeCarne,
  metricasDashboard
};
