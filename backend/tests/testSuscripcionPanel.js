// Panel de suscripciones del superadmin: planes, alta con prueba, pagos por transferencia,
// cambio de plan, fecha de fin, bloqueo, baja y reactivación. Corre contra una base de pruebas.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('./soloBasePruebas');
const bcrypt = require('bcryptjs');
const sequelize = require('../src/config/database');
const { Usuario, Forrajeria } = require('../src/models');
const app = require('../src/app');

let base, servidor;
const pedir = async (ruta, { token, method = 'GET', body } = {}) => {
  const r = await fetch(`${base}/api${ruta}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, ...(await r.json()) };
};
const igual = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: esperaba ${JSON.stringify(b)} y vino ${JSON.stringify(a)}`); console.log(`  ✔ ${msg}`); };
const dia = d => new Date(d).toISOString().slice(0, 10);
const fecha = deltaDias => new Date(Date.now() + deltaDias * 86400000 - 3 * 3600000).toISOString().slice(0, 10);

(async () => {
  await sequelize.sync();
  servidor = app.listen(0); base = `http://127.0.0.1:${servidor.address().port}`;
  const sufijo = Date.now();
  await Usuario.create({ forrajeriaId: null, nombre: 'SA', usuario: `sa${sufijo}`, email: `sa${sufijo}@x.test`, passwordHash: await bcrypt.hash('clave-super-123', 4), rol: 'superadmin', activo: true });
  const sa = (await pedir('/auth/login', { method: 'POST', body: { usuario: `sa${sufijo}`, password: 'clave-super-123' } })).token;

  console.log('\n[1] Planes y datos de transferencia');
  igual((await pedir('/superadmin/configuracion', { token: sa })).planes.length, 2, 'planes por defecto');
  igual((await pedir('/superadmin/configuracion', { token: sa, method: 'PUT', body: { transferencia: { alias: 'mal alias!' } } })).status, 400, 'alias inválido rechazado');
  const conf = await pedir('/superadmin/configuracion', { token: sa, method: 'PUT', body: { planes: [{ nombre: 'Chico', precio: 12000 }, { nombre: 'Grande', precio: 30000 }], transferencia: { alias: 'cuenta.clara.ar', titular: 'Cuenta Clara' } } });
  igual(conf.planes[1].precio, 30000, 'precio del plan Grande guardado');

  console.log('\n[2] Alta con 7 días de prueba en plan Chico');
  const alta = await pedir('/superadmin/forrajerias', { token: sa, method: 'POST', body: { nombre: `Kiosco ${sufijo}`, duenoUsuario: `dueno${sufijo}`, duenoPassword: 'clave-dueno-123', plan: 'Chico', precioMensual: 12000, diasPrueba: 7, rubro: 'kiosco' } });
  igual(alta.status, 201, 'negocio creado');
  const id = alta.forrajeria.id;
  const leer = async () => (await pedir('/superadmin/forrajerias', { token: sa })).forrajerias.find(f => f.id === id);
  let f = await leer();
  igual(f.estadoSuscripcion, 'PRUEBA', 'arranca en prueba');
  igual(f.suscripcion.planNombre, 'Chico', 'plan Chico guardado');
  const finPrueba = new Date(f.fechaVencimiento);

  console.log('\n[3] Días extra durante la prueba');
  await pedir(`/superadmin/forrajerias/${id}/dias-adicionales`, { token: sa, method: 'POST', body: { dias: 3 } });
  f = await leer();
  igual(f.estadoSuscripcion, 'PRUEBA', 'sigue en prueba (antes pasaba a Activa)');
  igual(dia(f.fechaVencimiento), dia(finPrueba.getTime() + 3 * 86400000), 'suma 3 días a la prueba');

  console.log('\n[4] Pago por transferencia');
  const venceAntes = new Date(f.fechaVencimiento);
  const pago = await pedir(`/superadmin/forrajerias/${id}/pago-excepcional`, { token: sa, method: 'POST', body: { monto: 12000, referencia: `${Date.now()}-123`, motivo: 'Transferencia (operación 123)' } });
  igual(pago.ok, true, 'pago registrado');
  f = await leer();
  igual(f.estadoSuscripcion, 'ACTIVA', 'queda al día');
  const esperado = new Date(venceAntes); esperado.setUTCMonth(esperado.getUTCMonth() + 1);
  igual(dia(f.fechaVencimiento), dia(esperado), 'suma 1 mes desde el fin de la prueba');

  console.log('\n[5] Cambio a plan Grande');
  await pedir(`/superadmin/forrajerias/${id}/precio`, { token: sa, method: 'PUT', body: { nuevoPrecio: 30000, plan: 'Grande' } });
  f = await leer();
  igual(Number(f.precioMensual), 30000, 'precio nuevo');
  igual(f.suscripcion.planNombre, 'Grande', 'plan nuevo');

  console.log('\n[6] Fecha de fin vencida hace 5 días → bloqueado (pasaron los 2 días)');
  await pedir(`/superadmin/forrajerias/${id}/vencimiento`, { token: sa, method: 'PUT', body: { fecha: fecha(-5) } });
  igual((await leer()).estadoSuscripcion, 'SUSPENDIDA', 'bloqueado');
  igual((await pedir(`/superadmin/forrajerias/${id}/reactivar`, { token: sa, method: 'POST', body: {} })).status, 409, 'no reactiva si no tiene días pagos');

  console.log('\n[7] Fecha de fin vencida ayer → 2 días para pagar');
  await pedir(`/superadmin/forrajerias/${id}/vencimiento`, { token: sa, method: 'PUT', body: { fecha: fecha(-1) } });
  igual((await leer()).estadoSuscripcion, 'SUSPENDIDA', 'si ya estaba bloqueado, sigue bloqueado hasta que pague');
  await pedir(`/superadmin/forrajerias/${id}/vencimiento`, { token: sa, method: 'PUT', body: { fecha: fecha(20) } });
  igual((await leer()).estadoSuscripcion, 'ACTIVA', 'con fecha futura vuelve a estar al día');
  await Forrajeria.update({ fechaVencimiento: new Date(Date.now() - 3600000), fechaLimiteTolerancia: new Date(Date.now() + 47 * 3600000) }, { where: { id } });
  await require('../src/services/suscripcionService').evaluarEstadoVencimiento(id);
  igual((await leer()).estadoSuscripcion, 'TOLERANCIA', 'vencido hace 1 hora → 2 días para pagar');
  await Forrajeria.update({ fechaLimiteTolerancia: new Date(Date.now() - 60000) }, { where: { id } });
  await require('../src/services/suscripcionService').evaluarEstadoVencimiento(id);
  igual((await leer()).estadoSuscripcion, 'SUSPENDIDA', 'pasados los 2 días → bloqueado solo');
  await pedir(`/superadmin/forrajerias/${id}/pago-excepcional`, { token: sa, method: 'POST', body: { monto: 30000, referencia: `${Date.now()}`, motivo: 'Efectivo' } });
  f = await leer();
  igual(f.estadoSuscripcion, 'ACTIVA', 'al pagar se habilita');
  igual(dia(f.fechaVencimiento) > fecha(27), true, 'pagado ~1 mes desde hoy');

  console.log('\n[8] Suspender y reactivar');
  await pedir(`/superadmin/forrajerias/${id}/estado`, { token: sa, method: 'PUT', body: { nuevoEstado: 'SUSPENDIDA' } });
  igual((await leer()).estadoSuscripcion, 'SUSPENDIDA', 'suspendido a mano');
  await pedir(`/superadmin/forrajerias/${id}/reactivar`, { token: sa, method: 'POST', body: {} });
  igual((await leer()).estadoSuscripcion, 'ACTIVA', 'reactivado');

  console.log('\n[9] Dar de baja');
  await pedir(`/superadmin/forrajerias/${id}/baja`, { token: sa, method: 'POST', body: { motivo: 'Prueba' } });
  f = await leer();
  igual(f.estadoSuscripcion, 'CANCELADA', 'dado de baja');
  igual(f.mercadoPagoPreapprovalId, null, 'sin débito automático');
  igual((await pedir(`/superadmin/forrajerias/${id}/dias-adicionales`, { token: sa, method: 'POST', body: { dias: 5 } })).status, 409, 'no se dan días a un negocio de baja');
  const dueno = (await pedir('/auth/login', { method: 'POST', body: { usuario: `dueno${sufijo}`, password: 'clave-dueno-123' } })).token;
  igual((await pedir('/ventas', { token: dueno, method: 'POST', body: {} })).status, 403, 'el dueño no puede operar');

  console.log('\n[10] Lo que ve el dueño en "Mi suscripción"');
  await pedir(`/superadmin/forrajerias/${id}/reactivar`, { token: sa, method: 'POST', body: {} });
  const mia = (await pedir('/suscripciones/mi-suscripcion', { token: dueno })).suscripcion;
  igual(mia.estado, 'ACTIVA', 'reactivado después de la baja');
  igual(mia.transferencia.alias, 'cuenta.clara.ar', 've tu alias para transferir');
  igual(mia.planNombre, 'Grande', 've su plan');

  console.log('\n[11] Pago automático sin correo: enlace → el dueño lo activa → entra el cobro');
  const mp = require('../src/services/mercadoPagoService');
  const alta2 = await pedir('/superadmin/forrajerias', { token: sa, method: 'POST', body: { nombre: `Almacén ${sufijo}`, duenoUsuario: `dueno2${sufijo}`, duenoPassword: 'clave-dueno-123', plan: 'Chico', precioMensual: 12000, diasPrueba: 7, rubro: 'almacen' } });
  const id2 = alta2.forrajeria.id;
  const dueno2 = (await pedir('/auth/login', { method: 'POST', body: { usuario: `dueno2${sufijo}`, password: 'clave-dueno-123' } })).token;
  let mia2 = (await pedir('/suscripciones/mi-suscripcion', { token: dueno2 })).suscripcion;
  igual(mia2.pagoAutomaticoActivo, false, 'todavía no activó el pago');
  igual(/example\.test\/pago\//.test(mia2.enlacePagoMercadoPago || ''), true, 'tiene enlace para activar el pago (sin correo)');
  const finPrueba2 = new Date(mia2.fechaVencimiento);
  const originales = { buscarAdhesiones: mp.buscarAdhesiones, buscarCobros: mp.buscarCobros, consultarPago: mp.consultarPago };
  const planId = (await Forrajeria.findByPk(id2)).mercadoPagoPlanId;
  igual(planId, `test-plan-${id2}`, 'el plan quedó guardado como plan (no como adhesión)');
  mp.buscarAdhesiones = async p => ({ results: p === planId ? [{ id: `adh-${id2}`, status: 'authorized', preapproval_plan_id: p }] : [] });
  mp.buscarCobros = async a => ({ results: a === `adh-${id2}` ? [{ id: 'cobro-1', payment: { id: `pay-${id2}` } }] : [] });
  mp.consultarPago = async pid => ({ id: pid, status: 'approved', transaction_amount: 12000, currency_id: 'ARS', date_approved: new Date().toISOString() });
  try {
    mia2 = (await pedir('/suscripciones/mi-suscripcion', { token: dueno2 })).suscripcion;
    igual(mia2.pagoAutomaticoActivo, true, 'al volver de Mercado Pago figura activado');
    igual(mia2.enlacePagoMercadoPago, null, 'ya no muestra el botón Activar pago');
    igual(mia2.estado, 'ACTIVA', 'el primer cobro lo deja al día');
    const esperado2 = new Date(finPrueba2); esperado2.setUTCMonth(esperado2.getUTCMonth() + 1);
    igual(dia(mia2.fechaVencimiento), dia(esperado2), 'no pierde los días de prueba: fin de prueba + 1 mes');
    mia2 = (await pedir('/suscripciones/mi-suscripcion', { token: dueno2 })).suscripcion;
    igual(mia2.historialPagos.filter(p => p.estado === 'approved').length, 1, 'el mismo cobro no se registra dos veces');
    igual(dia(mia2.fechaVencimiento), dia(esperado2), 'y no suma otro mes');
  } finally { Object.assign(mp, originales); }
  await pedir(`/superadmin/forrajerias/${id2}/baja`, { token: sa, method: 'POST', body: {} });
  const f2 = await Forrajeria.findByPk(id2);
  igual(f2.mercadoPagoPlanId === null && f2.mercadoPagoPreapprovalId === null, true, 'la baja borra enlace y adhesión');

  console.log('\nTODAS LAS PRUEBAS DEL PANEL DE SUSCRIPCIONES PASARON');
})().catch(e => { console.error('\n✖', e.message); process.exitCode = 1; }).finally(async () => { servidor?.close(); await sequelize.close(); });
