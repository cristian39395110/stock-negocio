const { Forrajeria, Suscripcion, PagoSuscripcion } = require("../models");
const { evaluarEstadoVencimiento, registrarPagoAprobado } = require("../services/suscripcionService");
const mercadoPagoService = require("../services/mercadoPagoService");

const obtenerMiSuscripcion = async (req, res) => {
  try {
    const forrajeriaId = req.forrajeriaId;
    if (!forrajeriaId) {
      return res.status(400).json({ ok: false, mensaje: "Usuario no pertenece a una forrajería." });
    }

    // Evaluar estado actualizado con el reloj del servidor
    let estadoEval = await evaluarEstadoVencimiento(forrajeriaId);

    const base = await Forrajeria.findByPk(forrajeriaId, { include: [{ model: Suscripcion, as: "suscripcion" }] });
    if (!base) {
      return res.status(404).json({ ok: false, mensaje: "Forrajería no encontrada." });
    }

    // Pago automático con Mercado Pago: el dueño abre su enlace, entra con su cuenta y lo activa.
    // Al volver se revisa enseguida si ya lo activó (y si entró el primer cobro).
    let avisoPago = null;
    const hayMercadoPago = !!process.env.MERCADOPAGO_ACCESS_TOKEN || mercadoPagoService.mock;
    if (hayMercadoPago && base.estadoSuscripcion !== "CANCELADA") {
      try {
        if (base.mercadoPagoPreapprovalId || base.mercadoPagoPlanId) {
          await require("../services/conciliacionService").sincronizarPagoAutomatico(base);
          estadoEval = await evaluarEstadoVencimiento(forrajeriaId);
        }
        if (!base.mercadoPagoPreapprovalId && !base.suscripcion?.initPoint) {
          const plan = await mercadoPagoService.crearPlanPago(base, base.precioMensual);
          await base.update({ mercadoPagoPlanId: plan.id });
          if (base.suscripcion) await base.suscripcion.update({ initPoint: plan.init_point });
        }
      } catch (e) {
        console.error("Pago automático no disponible:", e.message);
        avisoPago = "El pago con Mercado Pago no está disponible en este momento. Podés pagar por transferencia.";
      }
    }

    const forrajeria = await Forrajeria.findByPk(forrajeriaId, {
      include: [
        { model: Suscripcion, as: "suscripcion" },
        { model: PagoSuscripcion, as: "pagos", limit: 12, order: [["createdAt", "DESC"]] }
      ]
    });
    const pagoAutomaticoActivo = !!forrajeria.mercadoPagoPreapprovalId;
    const initPoint = forrajeria.suscripcion?.initPoint || null;
    const { transferencia } = await require("../services/configuracionSistemaService").obtener();

    return res.json({
      ok: true,
      suscripcion: {
        forrajeriaId: forrajeria.id,
        nombreForrajeria: forrajeria.nombre,
        estado: forrajeria.estadoSuscripcion,
        precioMensual: forrajeria.precioMensual,
        fechaInicio: forrajeria.fechaInicio,
        fechaVencimiento: forrajeria.fechaVencimiento,
        fechaLimiteTolerancia: forrajeria.fechaLimiteTolerancia,
        minutosRestantesTolerancia: estadoEval?.minutosRestantesTolerancia || 0,
        ultimoPagoAprobado: forrajeria.ultimoPagoAprobado,
        enlacePagoMercadoPago: forrajeria.estadoSuscripcion === "CANCELADA" || pagoAutomaticoActivo ? null : initPoint,
        pagoAutomaticoActivo: pagoAutomaticoActivo && forrajeria.estadoSuscripcion !== "CANCELADA",
        avisoPago,
        planNombre: forrajeria.suscripcion?.planNombre || null,
        transferencia,
        historialPagos: forrajeria.pagos || []
      }
    });
  } catch (error) {
    console.error("Error en obtenerMiSuscripcion:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al consultar estado de suscripción." });
  }
};

const simularPagoExitosoTest = async (req, res) => {
  try {
    const forrajeriaId = req.forrajeriaId;
    const { monto } = req.body;

    const forrajeria = await Forrajeria.findByPk(forrajeriaId);
    if (!forrajeria) {
      return res.status(404).json({ ok: false, mensaje: "Forrajería no encontrada." });
    }

    const paymentId = `sim_mp_${Date.now()}`;
    const resultado = await registrarPagoAprobado({
      forrajeriaId,
      mercadoPagoPaymentId: paymentId,
      monto: monto || forrajeria.precioMensual,
      moneda: "ARS",
      fechaAprobacion: new Date(),
      payloadRaw: { simulado: true, usuarioId: req.usuario.id }
    });

    return res.json({
      ok: true,
      mensaje: "Pago simulado y suscripción renovada exitosamente.",
      resultado
    });
  } catch (error) {
    console.error("Error al simular pago:", error);
    return res.status(500).json({ ok: false, mensaje: error.message || "Error al simular pago." });
  }
};

module.exports = {
  obtenerMiSuscripcion,
  simularPagoExitosoTest,
  cambiarEstado: async (req,res) => {
    try {
      const status=req.body.estado;
      if(!['paused','cancelled'].includes(status)) return res.status(400).json({ok:false,mensaje:'Estado inválido.'});
      const forrajeria=await Forrajeria.findByPk(req.forrajeriaId);
      if(!forrajeria?.mercadoPagoPreapprovalId) return res.status(409).json({ok:false,mensaje:'No hay una suscripción vinculada a Mercado Pago.'});
      await mercadoPagoService.cambiarEstadoSuscripcion(forrajeria.mercadoPagoPreapprovalId,status);
      const estado=status==='paused'?'SUSPENDIDA':'CANCELADA';
      await forrajeria.update({estadoSuscripcion:estado});
      await Suscripcion.update({estado},{where:{forrajeriaId:forrajeria.id}});
      await require('../models').Auditoria.create({forrajeriaId:forrajeria.id,usuarioId:req.usuario.id,accion:`SUSCRIPCION_${estado}`,modulo:'Suscripciones',detalles:'Cambio solicitado por el titular y confirmado por Mercado Pago.'});
      return res.json({ok:true,mensaje:'Suscripción actualizada.'});
    } catch(error) { return res.status(503).json({ok:false,mensaje:error.message}); }
  }
};
