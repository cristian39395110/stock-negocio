const bcrypt = require("bcryptjs");
const { Forrajeria, Usuario, Suscripcion, PagoSuscripcion, Auditoria } = require("../models");
const { crearSuscripcionInicial, calcularLimiteTolerancia, sumarMeses } = require("../services/suscripcionService");
const sequelize = require("../config/database");
const { RUBRO_POR_DEFECTO, esRubro } = require("../config/rubros");
const datosEjemplo = require("../services/datosEjemploService");

const listarForrajerias = async (req, res) => {
  try {
    const forrajerias = await Forrajeria.findAll({
      include: [
        {
          model: Usuario,
          as: "usuarios",
          attributes: ["id", "nombre", "usuario", "rol", "activo", "ultimoAcceso"]
        },
        {
          model: Suscripcion,
          as: "suscripcion"
        }
      ],
      order: [["createdAt", "DESC"]]
    });

    return res.json({
      ok: true,
      total: forrajerias.length,
      forrajerias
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
      await crearSuscripcionInicial(forrajeria, diasPrueba, precioMensual, t);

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
          detalles: `Forrajería '${nombre}' creada con éxito. Dueño inicial: '${duenoUsuario}'. Rubro: ${rubro}. Período de prueba: ${diasPrueba} días.${ejemplos ? ` Productos de ejemplo: ${ejemplos}.` : ''}`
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

    const base = new Date(forrajeria.fechaVencimiento > new Date() ? forrajeria.fechaVencimiento : new Date());
    base.setDate(base.getDate() + parseInt(dias, 10));

    const nuevoLimite = calcularLimiteTolerancia(base);

    forrajeria.fechaVencimiento = base;
    forrajeria.fechaLimiteTolerancia = nuevoLimite;
    forrajeria.estadoSuscripcion = "ACTIVA";
    await forrajeria.save();

    if (forrajeria.suscripcion) {
      forrajeria.suscripcion.fechaVencimiento = base;
      forrajeria.suscripcion.fechaLimiteTolerancia = nuevoLimite;
      forrajeria.suscripcion.estado = "ACTIVA";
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
    if (forrajeria.mercadoPagoPreapprovalId) await require('../services/mercadoPagoService').request(`/preapproval/${encodeURIComponent(forrajeria.mercadoPagoPreapprovalId)}`,'PUT',{auto_recurring:{transaction_amount:Number(nuevoPrecio)}});
    forrajeria.precioMensual = nuevoPrecio;
    await forrajeria.save();

    if (forrajeria.suscripcion) {
      forrajeria.suscripcion.montoMensual = nuevoPrecio;
      await forrajeria.suscripcion.save();
    }

    await Auditoria.create({
      forrajeriaId: forrajeria.id,
      usuarioId: req.usuario?.id,
      accion: "ACTUALIZAR_PRECIO_PLAN",
      modulo: "Superadmin",
      detalles: `Precio mensual actualizado de $${precioAnt} a $${nuevoPrecio}.`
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

module.exports = {
  listarForrajerias,
  crearForrajeria,
  cambiarEstadoManual,
  otorgarDiasAdicionales,
  actualizarPrecioPlan,
  cambiarRubro,
  metricasDashboard
};
