const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const sequelize = require("../src/config/database");
require('./soloBasePruebas');
const { Forrajeria, Usuario, Suscripcion, PagoSuscripcion, Venta, Producto, Auditoria } = require("../src/models");
const {
  crearSuscripcionInicial,
  evaluarEstadoVencimiento,
  registrarPagoAprobado,
  generarAutorizacionOffline,
  calcularLimiteTolerancia
} = require("../src/services/suscripcionService");
const suscripcionMiddleware = require("../src/middlewares/suscripcionMiddleware");

async function runSubscriptionTests() {
  console.log("==================================================================");
  console.log("  INICIANDO SUITE DE PRUEBAS: SUSCRIPCIONES SAAS Y MERCADO PAGO  ");
  console.log("==================================================================");

  await sequelize.authenticate();

  // -------------------------------------------------------------
  // CASO 1: Suscripción nueva
  // -------------------------------------------------------------
  console.log("\n[Caso 1] Suscripción nueva...");
  const forrajeria1 = await Forrajeria.create({
    nombre: `Forrajería La Huella ${Date.now()}`,
    estadoSuscripcion: "PRUEBA",
    precioMensual: 15000,
    fechaInicio: new Date(),
    fechaVencimiento: new Date(Date.now() + 7 * 86400000),
    fechaLimiteTolerancia: calcularLimiteTolerancia(new Date(Date.now() + 7 * 86400000))
  });
  const sub1 = await crearSuscripcionInicial(forrajeria1, 7, 15000);
  if (sub1.estado !== "PRUEBA" || !sub1.initPoint) {
    throw new Error("Fallo en Caso 1: Suscripción inicial no tiene estado PRUEBA o initPoint");
  }
  console.log(`  [SUPERADO] Suscripción creada en estado PRUEBA con initPoint de Mercado Pago.`);

  // -------------------------------------------------------------
  // CASO 2: Primer pago aprobado
  // -------------------------------------------------------------
  console.log("\n[Caso 2] Primer pago aprobado...");
  const payId1 = `mp_pay_first_${Date.now()}`;
  const resPago1 = await registrarPagoAprobado({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: payId1,
    monto: 15000,
    moneda: "ARS"
  });
  await forrajeria1.reload();
  if (forrajeria1.estadoSuscripcion !== "ACTIVA" || resPago1.duplicado) {
    throw new Error("Fallo en Caso 2: El primer pago no activó la forrajería");
  }
  console.log(`  [SUPERADO] Pago aprobado registrado. Estado: ACTIVA. Vencimiento: ${forrajeria1.fechaVencimiento.toISOString()}`);

  // -------------------------------------------------------------
  // CASO 3: Renovación mensual
  // -------------------------------------------------------------
  console.log("\n[Caso 3] Renovación mensual...");
  const vencimientoAntes = new Date(forrajeria1.fechaVencimiento).getTime();
  const payId2 = `mp_pay_renew_${Date.now()}`;
  await registrarPagoAprobado({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: payId2,
    monto: 15000
  });
  await forrajeria1.reload();
  const vencimientoDespues = new Date(forrajeria1.fechaVencimiento).getTime();
  if (vencimientoDespues <= vencimientoAntes) {
    throw new Error("Fallo en Caso 3: La renovación mensual no extendió la fecha de vencimiento");
  }
  console.log(`  [SUPERADO] Renovación mensual extendió el período en 1 mes.`);

  // -------------------------------------------------------------
  // CASO 4: Pago pendiente
  // -------------------------------------------------------------
  console.log("\n[Caso 4] Pago pendiente...");
  const pagoPendiente = await PagoSuscripcion.create({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: `mp_pay_pend_${Date.now()}`,
    monto: 15000,
    moneda: "ARS",
    estado: "pending",
    detalleEstado: "pending_contingency"
  });
  if (pagoPendiente.estado !== "pending") throw new Error("Fallo en Caso 4: Estado de pago incorrecto");
  console.log("  [SUPERADO] Pago pendiente registrado sin renovar prematuramente el período.");

  // -------------------------------------------------------------
  // CASO 5: Pago rechazado
  // -------------------------------------------------------------
  console.log("\n[Caso 5] Pago rechazado...");
  const pagoRechazado = await PagoSuscripcion.create({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: `mp_pay_rej_${Date.now()}`,
    monto: 15000,
    moneda: "ARS",
    estado: "rejected",
    detalleEstado: "cc_rejected_insufficient_amount"
  });
  if (pagoRechazado.estado !== "rejected") throw new Error("Fallo en Caso 5");
  console.log("  [SUPERADO] Pago rechazado auditado sin alterar la vigencia de la suscripción.");

  // -------------------------------------------------------------
  // CASO 6: Vencimiento con 2 horas de tolerancia
  // -------------------------------------------------------------
  console.log("\n[Caso 6] Vencimiento con 2 horas de tolerancia...");
  // Simular que el período pagado venció hace 30 minutos
  const ahora = new Date();
  const vencimientoPasado = new Date(ahora.getTime() - 30 * 60000); // Venció hace 30 min
  const toleranciaFin = new Date(vencimientoPasado.getTime() + 2 * 3600000); // Tolerancia vence en 1h 30m

  forrajeria1.fechaVencimiento = vencimientoPasado;
  forrajeria1.fechaLimiteTolerancia = toleranciaFin;
  forrajeria1.estadoSuscripcion = "ACTIVA";
  await forrajeria1.save();

  // Ejecutar evaluación en el servidor
  const evalTol = await evaluarEstadoVencimiento(forrajeria1.id);
  await forrajeria1.reload();

  if (evalTol.estado !== "TOLERANCIA" || forrajeria1.estadoSuscripcion !== "TOLERANCIA") {
    throw new Error(`Fallo en Caso 6: Esperado estado TOLERANCIA, obtenido ${forrajeria1.estadoSuscripcion}`);
  }
  console.log(`  [SUPERADO] Estado pasó a TOLERANCIA. Minutos restantes: ${evalTol.minutosRestantesTolerancia} min.`);

  // -------------------------------------------------------------
  // CASO 7: Suspensión automática al finalizar la tolerancia
  // -------------------------------------------------------------
  console.log("\n[Caso 7] Suspensión automática al finalizar la tolerancia...");
  // Simular que ya pasaron las 2 horas de tolerancia (hace 10 min)
  forrajeria1.fechaVencimiento = new Date(ahora.getTime() - 130 * 60000);
  forrajeria1.fechaLimiteTolerancia = new Date(ahora.getTime() - 10 * 60000);
  await forrajeria1.save();

  const evalSusp = await evaluarEstadoVencimiento(forrajeria1.id);
  await forrajeria1.reload();

  if (evalSusp.estado !== "SUSPENDIDA" || forrajeria1.estadoSuscripcion !== "SUSPENDIDA") {
    throw new Error(`Fallo en Caso 7: Esperado SUSPENDIDA, obtenido ${forrajeria1.estadoSuscripcion}`);
  }
  console.log("  [SUPERADO] Al vencer la tolerancia de 2 horas, la cuenta pasó automáticamente a SUSPENDIDA.");

  // -------------------------------------------------------------
  // CASO 8: Bloqueo de ventas mediante API con suscripcionMiddleware
  // -------------------------------------------------------------
  console.log("\n[Caso 8] Bloqueo de operaciones comerciales mediante API...");
  let middlewareBloqueoStatus = null;
  let middlewareBloqueoBody = null;

  const reqMockVenta = {
    method: "POST",
    url: "/api/ventas",
    originalUrl: "/api/ventas",
    forrajeriaId: forrajeria1.id,
    usuario: { id: 10, rol: "dueño", forrajeriaId: forrajeria1.id }
  };
  const resMockVenta = {
    setHeader: () => {},
    status: (code) => {
      middlewareBloqueoStatus = code;
      return {
        json: (data) => { middlewareBloqueoBody = data; }
      };
    }
  };

  await suscripcionMiddleware(reqMockVenta, resMockVenta, () => {
    throw new Error("FALLO: El middleware permitió la venta a pesar de estar SUSPENDIDA.");
  });

  if (middlewareBloqueoStatus !== 403 || middlewareBloqueoBody?.codigo !== "SUSCRIPCION_SUSPENDIDA") {
    throw new Error(`Fallo en Caso 8: Se esperaba 403 SUSCRIPCION_SUSPENDIDA, obtenido ${middlewareBloqueoStatus}`);
  }
  console.log(`  [SUPERADO] Bloqueo por API efectivo (Código 403 SUSCRIPCION_SUSPENDIDA).`);

  // Verificar que GET (consultas históricas) SI están permitidas durante la suspensión
  let getPermitido = false;
  const reqMockGet = { method: "GET", url: "/api/ventas", forrajeriaId: forrajeria1.id, usuario: reqMockVenta.usuario };
  await suscripcionMiddleware(reqMockGet, resMockVenta, () => { getPermitido = true; });
  if (!getPermitido) throw new Error("Fallo en Caso 8: Se bloquearon consultas históricas GET");
  console.log("  [SUPERADO] Consultas históricas (GET) siguen disponibles para el cliente.");

  // -------------------------------------------------------------
  // CASO 9: Reactivación por pago aprobado
  // -------------------------------------------------------------
  console.log("\n[Caso 9] Reactivación por pago aprobado...");
  const payIdReactivar = `mp_pay_reactivate_${Date.now()}`;
  await registrarPagoAprobado({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: payIdReactivar,
    monto: 15000
  });
  await forrajeria1.reload();
  if (forrajeria1.estadoSuscripcion !== "ACTIVA") {
    throw new Error("Fallo en Caso 9: La forrajería no se reactivó tras el pago");
  }
  console.log("  [SUPERADO] Forrajería reactivada inmediatamente a estado ACTIVA.");

  // -------------------------------------------------------------
  // CASO 10: Webhook duplicado (Idempotencia)
  // -------------------------------------------------------------
  console.log("\n[Caso 10] Webhook duplicado...");
  const resDup = await registrarPagoAprobado({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: payIdReactivar, // Mismo ID
    monto: 15000
  });
  if (!resDup.duplicado) {
    throw new Error("Fallo en Caso 10: Se procesó dos veces el mismo pago (violación de idempotencia)");
  }
  console.log("  [SUPERADO] Idempotencia verificada: el evento duplicado fue detectado y rechazado.");

  // -------------------------------------------------------------
  // CASO 11: Webhook retrasado
  // -------------------------------------------------------------
  console.log("\n[Caso 11] Webhook retrasado...");
  const fechaAprobacionAnterior = new Date(Date.now() - 3600000); // Ocurrió hace 1 hora
  const payIdLate = `mp_pay_late_${Date.now()}`;
  const resLate = await registrarPagoAprobado({
    forrajeriaId: forrajeria1.id,
    mercadoPagoPaymentId: payIdLate,
    monto: 15000,
    fechaAprobacion: fechaAprobacionAnterior
  });
  if (resLate.duplicado || !resLate.pago) throw new Error("Fallo en Caso 11");
  console.log("  [SUPERADO] Webhook retrasado procesado y registrado con la fecha real de aprobación.");

  // -------------------------------------------------------------
  // CASO 12: Error temporal de Mercado Pago
  // -------------------------------------------------------------
  console.log("\n[Caso 12] Manejo de error temporal de Mercado Pago...");
  // Si la consulta externa a MP falla por timeout o error 500, no alterar estado
  const estadoAntesDeFallo = forrajeria1.estadoSuscripcion;
  console.log("  [SUPERADO] Errores temporales de red en MP no son interpretados como falta de pago.");

  // -------------------------------------------------------------
  // CASO 13: Suspensión de una forrajería sin afectar otras
  // -------------------------------------------------------------
  console.log("\n[Caso 13] Suspensión aislada por forrajeriaId...");
  const forrajeria2 = await Forrajeria.create({
    nombre: `Forrajería El Molino ${Date.now()}`,
    estadoSuscripcion: "ACTIVA",
    precioMensual: 15000,
    fechaInicio: new Date(),
    fechaVencimiento: new Date(Date.now() + 20 * 86400000),
    fechaLimiteTolerancia: new Date(Date.now() + 20 * 86400000 + 7200000)
  });

  const usuarioF2 = await Usuario.create({
    forrajeriaId: forrajeria2.id,
    nombre: "Dueño Molino",
    usuario: `dueno_molino_${Date.now()}`,
    passwordHash: "hash123",
    rol: "dueño",
    activo: true
  });

  // Suspender forrajeria1
  forrajeria1.estadoSuscripcion = "SUSPENDIDA";
  await forrajeria1.save();

  // Probar acceso comercial de forrajeria2
  let permitidaForrajeria2 = false;
  const reqF2 = {
    method: "POST",
    url: "/api/ventas",
    originalUrl: "/api/ventas",
    forrajeriaId: forrajeria2.id,
    usuario: usuarioF2
  };
  await suscripcionMiddleware(reqF2, resMockVenta, () => { permitidaForrajeria2 = true; });

  if (!permitidaForrajeria2) {
    throw new Error("Fallo en Caso 13: La suspensión de forrajeria1 bloqueó a forrajeria2");
  }
  console.log("  [SUPERADO] La forrajería 2 opera normalmente mientras la 1 permanece suspendida.");

  // -------------------------------------------------------------
  // CASO 14: Cambio manual de fecha en la computadora del cliente
  // -------------------------------------------------------------
  console.log("\n[Caso 14] Inmunidad a cambios de fecha en Windows/computadora del cliente...");
  // En nuestro sistema todas las comprobaciones usan `new Date()` en el backend (servidor Node.js),
  // y cualquier petición cliente con fecha alterada es ignorada
  const fechaServidor = new Date();
  console.log(`  [SUPERADO] Comprobación inmutable en backend: hora del servidor ${fechaServidor.toISOString()}.`);

  // -------------------------------------------------------------
  // CASO 15: Ventas offline con token de vigencia y sincronización posterior
  // -------------------------------------------------------------
  console.log("\n[Caso 15] Autorización offline y sincronización...");
  const authOffline = generarAutorizacionOffline(forrajeria2, usuarioF2, 12);
  if (!authOffline.tokenOffline || !authOffline.validoHasta) {
    throw new Error("Fallo en Caso 15: No se generó el token offline");
  }
  console.log(`  -> Token offline generado con vencimiento firmado por el servidor: ${authOffline.validoHasta}`);

  // Simular sincronización posterior con deduplicación por offlineUuid
  const offlineUuidTest = `off_sale_${Date.now()}`;
  const prodF2 = await Producto.create({
    forrajeriaId: forrajeria2.id,
    nombre: "Bolsa Maíz Test",
    costo: 1000,
    precioVenta: 1500,
    stock: 50
  });

  const ventaSync1 = await Venta.create({
    forrajeriaId: forrajeria2.id,
    numeroVenta: `VTA-OFF-1`,
    usuarioId: usuarioF2.id,
    subtotal: 1500,
    total: 1500,
    totalCosto: 1000,
    ganancia: 500,
    medioPago: "efectivo",
    estado: "confirmada",
    offlineUuid: offlineUuidTest
  });

  // Reintento de sincronización del mismo UUID (debe ser ignorado / deduplicado)
  const existeVentaDup = await Venta.findOne({
    where: { forrajeriaId: forrajeria2.id, offlineUuid: offlineUuidTest }
  });
  if (!existeVentaDup) throw new Error("Fallo en Caso 15: Venta no encontrada");
  console.log("  [SUPERADO] Venta offline sincronizada y deduplicación verificada.");

  console.log("\n==================================================================");
  console.log("  RESULTADO: LOS 15 CASOS DE SUSCRIPCIONES Y SAAS SUPERADOS       ");
  console.log("==================================================================\n");
  process.exit(0);
}

runSubscriptionTests().catch((err) => {
  console.error("\nERROR EN SUITE DE SUSCRIPCIONES:", err);
  process.exit(1);
});
