const { Op } = require("sequelize");
const jwt = require("jsonwebtoken");
const { Forrajeria, Suscripcion, PagoSuscripcion, Auditoria, ComisionPromotor } = require("../models");
const mercadoPagoService = require("./mercadoPagoService");

const HORAS_TOLERANCIA = parseInt(process.env.HORAS_TOLERANCIA_VENCIMIENTO || "48", 10);

/**
 * Calcula la fecha de vencimiento sumando meses
 */
const sumarMeses = (fechaBase, meses = 1) => {
  const d = new Date(fechaBase);
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + meses);
  const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimoDia));
  return d;
};

/**
 * Calcula la fecha límite de tolerancia sumando las horas configuradas
 */
const calcularLimiteTolerancia = (fechaVencimiento, horas = HORAS_TOLERANCIA) => {
  const d = new Date(new Date(fechaVencimiento).getTime() + horas * 3600000);
  return d;
};

/**
 * Inicializa la suscripción al crear una nueva forrajería
 */
const crearSuscripcionInicial = async (forrajeria, diasPrueba = 7, precioMensual = 15000, transaction = null, planNombre = "Personalizado") => {
  const ahora = new Date();
  const fechaVenc = new Date(ahora);
  fechaVenc.setDate(fechaVenc.getDate() + diasPrueba);

  const fechaTol = calcularLimiteTolerancia(fechaVenc);

  // Obtener enlace / plan inicial de Mercado Pago
 // const planMP = await mercadoPagoService.crearPlanSuscripcion(forrajeria, precioMensual);

  // En desarrollo local no se crea un plan real en Mercado Pago.
  // En producción se conserva la integración original.
  const esDesarrolloLocal = process.env.NODE_ENV === "development";

  // Enlace de pago mensual del comercio (no necesita su correo). Si Mercado Pago falla, el negocio
  // se crea igual: el enlace se genera después, cuando el dueño entra a "Mi suscripción".
  let planMP = { id: null, init_point: null };
  if (!esDesarrolloLocal) {
    try {
      planMP = await mercadoPagoService.crearPlanPago(forrajeria, precioMensual);
    } catch (error) {
      console.error("No se creó el enlace de pago al dar de alta el negocio:", error.message);
    }
  }

  const suscripcion = await Suscripcion.create(
    {
      forrajeriaId: forrajeria.id,
      planNombre: String(planNombre || "Personalizado").slice(0, 100),
      montoMensual: precioMensual,
      estado: "PRUEBA",
      fechaInicio: ahora,
      fechaVencimiento: fechaVenc,
      fechaLimiteTolerancia: fechaTol,
      // La adhesión (mercadoPagoPreapprovalId) se guarda recién cuando el dueño activa el pago.
      initPoint: planMP.init_point
    },
    { transaction }
  );

  // Sincronizar en cabecera de Forrajeria
  forrajeria.estadoSuscripcion = "PRUEBA";
  forrajeria.precioMensual = precioMensual;
  forrajeria.fechaInicio = ahora;
  forrajeria.fechaVencimiento = fechaVenc;
  forrajeria.fechaLimiteTolerancia = fechaTol;
  forrajeria.mercadoPagoPlanId = planMP.id;
  await forrajeria.save({ transaction });

  return suscripcion;
};

/**
 * Evalúa y actualiza el estado de la suscripción según la fecha del servidor
 */
const evaluarEstadoVencimiento = async (forrajeriaId) => {
  const forrajeria = await Forrajeria.findByPk(forrajeriaId, {
    include: [{ model: Suscripcion, as: "suscripcion" }]
  });

  if (!forrajeria) return null;

  const ahora = new Date();
  const vencimiento = new Date(forrajeria.fechaVencimiento);
  const limiteTolerancia = new Date(forrajeria.fechaLimiteTolerancia);

  let nuevoEstado = forrajeria.estadoSuscripcion;

  if (!["CANCELADA", "SUSPENDIDA"].includes(forrajeria.estadoSuscripcion)) {
    if (ahora < vencimiento) {
      // Vigente
      if (forrajeria.estadoSuscripcion === "SUSPENDIDA" || forrajeria.estadoSuscripcion === "TOLERANCIA") {
        nuevoEstado = "ACTIVA";
      }
    } else if (ahora >= vencimiento && ahora < limiteTolerancia) {
      // En período de gracia / tolerancia de 2 horas
      nuevoEstado = "TOLERANCIA";
    } else if (ahora >= limiteTolerancia) {
      // Excedió la tolerancia: Suspensión comercial
      nuevoEstado = "SUSPENDIDA";
    }
  }

  if (nuevoEstado !== forrajeria.estadoSuscripcion) {
    forrajeria.estadoSuscripcion = nuevoEstado;
    await forrajeria.save();

    if (forrajeria.suscripcion) {
      forrajeria.suscripcion.estado = nuevoEstado;
      await forrajeria.suscripcion.save();
    }

    await Auditoria.create({
      forrajeriaId,
      accion: `CAMBIO_ESTADO_SUSCRIPCION_${nuevoEstado}`,
      modulo: "Suscripciones",
      detalles: `Transición automática a ${nuevoEstado}. Vencimiento: ${vencimiento.toISOString()}, Tolerancia hasta: ${limiteTolerancia.toISOString()}`
    });
  }

  return {
    estado: nuevoEstado,
    fechaVencimiento: forrajeria.fechaVencimiento,
    fechaLimiteTolerancia: forrajeria.fechaLimiteTolerancia,
    minutosRestantesTolerancia:
      nuevoEstado === "TOLERANCIA"
        ? Math.max(0, Math.floor((limiteTolerancia.getTime() - ahora.getTime()) / 60000))
        : 0
  };
};

/**
 * Procesa un pago confirmado de Mercado Pago con verificación de recurso oficial e idempotencia
 */
const registrarPagoAprobado = async (datosPago) => {
  const sequelize = require('../config/database');
  return sequelize.transaction(async transaction => {
  const {
    forrajeriaId,
    mercadoPagoPaymentId,
    monto,
    moneda = "ARS",
    fechaAprobacion = new Date(),
    payloadRaw = null,
    esExcepcional = false,
    autorizadoPorUsuarioId = null
  } = datosPago;
  if (!mercadoPagoPaymentId || moneda !== 'ARS' || !Number.isFinite(Number(monto)) || Number(monto) <= 0) throw new Error('Pago inv?lido.');
  const bloqueada = await Forrajeria.findByPk(forrajeriaId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!bloqueada) throw new Error('Forrajer?a no encontrada.');

  // 1. Verificar idempotencia: evitar procesar dos veces el mismo pago
  const pagoExistente = await PagoSuscripcion.findOne({
    where: { mercadoPagoPaymentId: String(mercadoPagoPaymentId) }, transaction
  });

  if (pagoExistente?.estado === "approved") {
    return {
      duplicado: true,
      mensaje: "Este pago ya fue procesado con anterioridad.",
      pago: pagoExistente
    };
  }

  const forrajeria = await Forrajeria.findByPk(forrajeriaId, {
    include: [{ model: Suscripcion, as: "suscripcion" }], transaction
  });

  if (!forrajeria) {
    throw new Error(`Forrajería con ID ${forrajeriaId} no encontrada.`);
  }

  // 2. Calcular nuevo período pagado:
  // Si la suscripción aún está vigente, sumamos 1 mes a su fecha de vencimiento actual.
  // Si ya estaba vencida o suspendida, el nuevo período comienza desde hoy + 1 mes.
  const ahora = new Date();
  let baseInicio = ahora;
  if (forrajeria.fechaVencimiento && new Date(forrajeria.fechaVencimiento) > ahora) {
    baseInicio = new Date(forrajeria.fechaVencimiento);
  }

  const nuevoVencimiento = sumarMeses(baseInicio, 1);
  const nuevoLimiteTolerancia = calcularLimiteTolerancia(nuevoVencimiento);

  // 3. Registrar el pago en base de datos
  const datosRegistro = {
    forrajeriaId,
    suscripcionId: forrajeria.suscripcion ? forrajeria.suscripcion.id : null,
    mercadoPagoPaymentId: String(mercadoPagoPaymentId),
    monto,
    moneda,
    estado: "approved",
    detalleEstado: "accredited",
    fechaAprobacion,
    periodoInicio: baseInicio,
    periodoFin: nuevoVencimiento,
    esExcepcional,
    autorizadoPorUsuarioId,
    rawWebhookData: payloadRaw ? JSON.stringify(payloadRaw) : null
  };
  const nuevoPago = pagoExistente
    ? await pagoExistente.update(datosRegistro, { transaction })
    : await PagoSuscripcion.create(datosRegistro, { transaction });

  // 4. Actualizar estado a ACTIVA y restaurar operaciones comerciales
  forrajeria.estadoSuscripcion = "ACTIVA";
  forrajeria.fechaVencimiento = nuevoVencimiento;
  forrajeria.fechaLimiteTolerancia = nuevoLimiteTolerancia;
  forrajeria.ultimoPagoAprobado = fechaAprobacion;
  await forrajeria.save({ transaction });

  if (forrajeria.suscripcion) {
    forrajeria.suscripcion.estado = "ACTIVA";
    forrajeria.suscripcion.fechaVencimiento = nuevoVencimiento;
    forrajeria.suscripcion.fechaLimiteTolerancia = nuevoLimiteTolerancia;
    forrajeria.suscripcion.ultimoPagoAprobado = fechaAprobacion;
    await forrajeria.suscripcion.save({ transaction });
  }

  await Auditoria.create({
    forrajeriaId,
    usuarioId: autorizadoPorUsuarioId,
    accion: "PAGO_SUSCRIPCION_APROBADO",
    modulo: "Suscripciones",
    detalles: `Pago acreditado: $${monto} ${moneda}. ID MP: ${mercadoPagoPaymentId}. Período extendido hasta: ${nuevoVencimiento.toISOString()}`
  }, { transaction });

  // 5. Comisión del promotor: la primera cuota de un negocio que él dio de alta (una sola vez por negocio).
  if (forrajeria.promotorId) {
    const yaTiene = await ComisionPromotor.findOne({ where: { forrajeriaId }, transaction });
    if (!yaTiene) {
      await ComisionPromotor.create({ promotorId: forrajeria.promotorId, forrajeriaId, pagoSuscripcionId: nuevoPago.id, monto }, { transaction });
      await Auditoria.create({
        forrajeriaId,
        usuarioId: autorizadoPorUsuarioId,
        accion: "COMISION_PROMOTOR_GENERADA",
        modulo: "Promotores",
        detalles: `Primera cuota de ${forrajeria.nombre}: comisión de $${monto} para el promotor #${forrajeria.promotorId}.`
      }, { transaction });
    }
  }

  return {
    duplicado: false,
    pago: nuevoPago,
    forrajeria: {
      id: forrajeria.id,
      nombre: forrajeria.nombre,
      estado: forrajeria.estadoSuscripcion,
      fechaVencimiento: forrajeria.fechaVencimiento,
      fechaLimiteTolerancia: forrajeria.fechaLimiteTolerancia
    }
  };
  });
};

/**
 * Emite autorización cifrada para operar sin conexión a internet (modo offline)
 * con fecha de caducidad inmutable generada por el servidor.
 */
const generarAutorizacionOffline = (forrajeria, usuario, duracionHoras = 48) => {
  if (!forrajeria || !forrajeria.activa || ["SUSPENDIDA", "CANCELADA"].includes(forrajeria.estadoSuscripcion) || !Number.isFinite(duracionHoras) || duracionHoras <= 0) {
    throw new Error("La cuenta no está habilitada para operar sin conexión.");
  }
  // Aseguramos que la duración offline nunca supere el período de tolerancia de suspensión
  const ahora = new Date();
  const limiteMaximoSuscripcion = new Date(forrajeria.fechaLimiteTolerancia);
  const limiteDeseado = new Date(ahora.getTime() + duracionHoras * 3600000);

  // La autorización no puede exceder el fin de tolerancia si está en riesgo de corte
  const fechaFinEfectiva = limiteDeseado < limiteMaximoSuscripcion ? limiteDeseado : limiteMaximoSuscripcion;

  if (fechaFinEfectiva <= ahora) {
    throw new Error("No es posible emitir autorización offline: la cuenta se encuentra suspendida o vencida.");
  }

  const payload = {
    forrajeriaId: forrajeria.id,
    forrajeriaNombre: forrajeria.nombre,
    usuarioId: usuario.id,
    rol: usuario.rol,
    tipo: "OFFLINE_SALES_AUTHORIZATION",
    emitidoEl: ahora.toISOString(),
    validoHasta: fechaFinEfectiva.toISOString()
  };

  const tokenOffline = jwt.sign(
    payload,
    process.env.JWT_SECRET || "super_secret_jwt_key_saas_forrajerias_2026_xyz!",
    { expiresIn: `${Math.max(1, Math.floor((fechaFinEfectiva.getTime() - ahora.getTime()) / 1000))}s` }
  );

  return {
    tokenOffline,
    emitidoEl: ahora.toISOString(),
    validoHasta: fechaFinEfectiva,
    horasVigencia: ((fechaFinEfectiva.getTime() - ahora.getTime()) / 3600000).toFixed(1)
  };
};

module.exports = {
  sumarMeses,
  calcularLimiteTolerancia,
  crearSuscripcionInicial,
  evaluarEstadoVencimiento,
  registrarPagoAprobado,
  generarAutorizacionOffline
};
