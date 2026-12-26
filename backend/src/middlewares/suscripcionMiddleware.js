const { Forrajeria } = require("../models");

/**
 * Middleware para controlar la vigencia de la suscripción SaaS por forrajeriaId.
 * Se calculan los estados con el reloj del servidor:
 * - ACTIVA / PRUEBA: Permite todas las operaciones.
 * - TOLERANCIA: Permite operar pero adjunta cabecera de aviso.
 * - SUSPENDIDA / CANCELADA: Bloquea operaciones comerciales de escritura.
 *   Permite lecturas históricas y cierre administrativo de caja abierta.
 */
const suscripcionMiddleware = async (req, res, next) => {
  try {
    // Superadmin no tiene limitaciones comerciales de cliente
    if (req.usuario && req.usuario.rol === "superadmin") {
      return next();
    }

    const forrajeriaId = req.forrajeriaId || req.usuario?.forrajeriaId;
    if (!forrajeriaId) {
      return res.status(403).json({
        ok: false,
        mensaje: "No se identificó la forrajería correspondiente."
      });
    }

    const forrajeria = await Forrajeria.findByPk(forrajeriaId);
    if (!forrajeria) {
      return res.status(404).json({
        ok: false,
        mensaje: "Forrajería no encontrada."
      });
    }

    const ahora = new Date();
    let estadoActual = forrajeria.estadoSuscripcion;

    // Evaluación dinámica del vencimiento y tolerancia en el servidor
    if (!["CANCELADA", "SUSPENDIDA"].includes(estadoActual) && forrajeria.fechaVencimiento && ahora >= new Date(forrajeria.fechaVencimiento)) {
      if (forrajeria.fechaLimiteTolerancia && ahora < new Date(forrajeria.fechaLimiteTolerancia)) {
        estadoActual = "TOLERANCIA";
      } else {
        estadoActual = "SUSPENDIDA";
      }

      // Si cambió el estado, persistirlo
      if (estadoActual !== forrajeria.estadoSuscripcion) {
        forrajeria.estadoSuscripcion = estadoActual;
        await forrajeria.save();
      }
    }

    // Adjuntar información de suscripción a la petición
    req.suscripcionInfo = {
      estado: estadoActual,
      fechaVencimiento: forrajeria.fechaVencimiento,
      fechaLimiteTolerancia: forrajeria.fechaLimiteTolerancia,
      precioMensual: forrajeria.precioMensual
    };

    // Agregar cabecera si está en período de tolerancia
    if (estadoActual === "TOLERANCIA") {
      res.setHeader("X-SaaS-Aviso-Tolerancia", "true");
      res.setHeader("X-SaaS-Tolerancia-Fin", forrajeria.fechaLimiteTolerancia.toISOString());
    }

    // Si la forrajería está suspendida o cancelada:
    if (estadoActual === "SUSPENDIDA" || estadoActual === "CANCELADA") {
      // 1. Permitir lecturas históricas (GET)
      if (req.method === "GET") {
        return next();
      }

      // 2. Permitir cierre administrativo de caja abierta si la ruta es /cajas/:id/cerrar o similar
      const url = req.originalUrl || req.url;
      if (req.method === "POST" && /^\/api\/cajas\/\d+\/cerrar\/?$/.test(url.split('?')[0])) {
        return next();
      }
      if (req.method === 'POST' && url.split('?')[0] === '/api/ventas/sincronizar-offline') return next();
      // Extensiones de plazo de fiados hechas sin internet: mismo criterio (el controller exige que estén dentro del permiso offline).
      if (req.method === 'POST' && url.split('?')[0] === '/api/fiados/sincronizar-plazos') return next();

      // 3. Bloquear cualquier otra operación comercial de escritura
      return res.status(403).json({
        ok: false,
        codigo: "SUSCRIPCION_SUSPENDIDA",
        mensaje: "Suscripción suspendida por falta de pago. Las operaciones comerciales están bloqueadas hasta regularizar la cuenta.",
        suscripcion: {
          estado: estadoActual,
          fechaVencimiento: forrajeria.fechaVencimiento,
          fechaLimiteTolerancia: forrajeria.fechaLimiteTolerancia,
          precioMensual: forrajeria.precioMensual
        }
      });
    }

    next();
  } catch (error) {
    console.error("Error en suscripcionMiddleware:", error);
    return res.status(500).json({
      ok: false,
      mensaje: "Error interno al verificar la suscripción."
    });
  }
};

module.exports = suscripcionMiddleware;
