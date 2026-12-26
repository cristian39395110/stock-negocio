// Promotores: alta de negocio con 2 días de prueba y ubicación, aviso de prueba repetida, comisión solo
// en la primera cuota, ranking/meta, permisos (no da de baja ni ve otros negocios) y "solo mirar" del superadmin.
// Corre contra una base de pruebas (DB_NAME con "test") que ya tenga aplicado scripts/aplicarPromotores.js.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('./soloBasePruebas');
const bcrypt = require('bcryptjs');
const sequelize = require('../src/config/database');
const { Usuario, Forrajeria, ComisionPromotor } = require('../src/models');
const app = require('../src/app');

let base, servidor;
const pedir = async (ruta, { token, method = 'GET', body } = {}) => {
  const r = await fetch(`${base}/api${ruta}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, ...(await r.json()) };
};
const igual = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: esperaba ${JSON.stringify(b)} y vino ${JSON.stringify(a)}`); console.log(`  ✔ ${msg}`); };
const entrar = async (usuario, password) => (await pedir('/auth/login', { method: 'POST', body: { usuario, password } })).token;

(async () => {
  await sequelize.sync();
  servidor = app.listen(0); base = `http://127.0.0.1:${servidor.address().port}`;
  const s = Date.now();
  await Usuario.create({ forrajeriaId: null, nombre: 'SA', usuario: `sa${s}`, passwordHash: await bcrypt.hash('clave-super-123', 4), rol: 'superadmin', activo: true });
  const sa = await entrar(`sa${s}`, 'clave-super-123');

  console.log('\n[1] El superadmin crea promotores');
  igual((await pedir('/superadmin/promotores', { token: sa, method: 'POST', body: { nombre: 'Juan', usuario: `juan${s}`, password: 'corta' } })).status, 400, 'clave corta rechazada');
  igual((await pedir('/superadmin/promotores', { token: sa, method: 'POST', body: { nombre: 'Juan', usuario: `juan${s}`, password: 'clave-juan-1' } })).status, 201, 'promotor Juan creado');
  igual((await pedir('/superadmin/promotores', { token: sa, method: 'POST', body: { nombre: 'Lucía', usuario: `lucia${s}`, password: 'clave-lucia-1' } })).status, 201, 'promotora Lucía creada');
  const juan = await entrar(`juan${s}`, 'clave-juan-1');
  const lucia = await entrar(`lucia${s}`, 'clave-lucia-1');
  const juanId = (await Usuario.findOne({ where: { usuario: `juan${s}` } })).id;

  console.log('\n[2] Alta de negocio por el promotor');
  const panel = await pedir('/promotor/panel', { token: juan });
  igual(panel.diasPrueba, 2, 'la prueba de los promotores es de 2 días');
  const plan = panel.planes[0];
  const datos = { nombre: `Kiosco ${s}`, email: `kiosco${s}@x.test`, telefono: `341 ${String(s).slice(-7)}`, password: 'clave-dueno-1', plan: plan.id, rubro: 'kiosco', latitud: -32.9468, longitud: -60.6393 };
  igual((await pedir('/promotor/negocios', { token: juan, method: 'POST', body: { ...datos, latitud: undefined } })).status, 400, 'sin ubicación no se crea');
  igual((await pedir('/promotor/negocios', { token: juan, method: 'POST', body: { ...datos, plan: 'inventado' } })).status, 400, 'plan que no existe rechazado');
  const alta = await pedir('/promotor/negocios', { token: juan, method: 'POST', body: { ...datos, precioMensual: 1 } });
  igual(alta.status, 201, 'negocio creado');
  const negocio = await Forrajeria.findByPk(alta.negocio.id);
  igual(negocio.promotorId, juanId, 'queda asignado al promotor');
  igual(Number(negocio.precioMensual), Number(plan.precio), 'el precio sale del plan, no de lo que mande el promotor');
  igual(negocio.estadoSuscripcion, 'PRUEBA', 'arranca en prueba');
  const horas = (new Date(negocio.fechaVencimiento) - new Date(negocio.fechaInicio)) / 3600000;
  igual(Math.round(horas / 24), 2, 'vence a los 2 días');
  igual(Number(negocio.latitud).toFixed(4), '-32.9468', 'guarda la ubicación');
  igual(!!(await entrar(datos.email, 'clave-dueno-1')), true, 'el dueño entra con su email y la clave que puso el promotor');

  console.log('\n[3] Prueba repetida: mismo teléfono con otro email');
  igual((await pedir('/promotor/negocios', { token: lucia, method: 'POST', body: { ...datos } })).status, 409, 'el mismo email no puede repetirse');
  const repetido = await pedir('/promotor/negocios', { token: lucia, method: 'POST', body: { ...datos, nombre: `Kiosco bis ${s}`, email: `otro${s}@x.test`, telefono: `+54 9 ${datos.telefono}` } });
  igual(repetido.status, 201, 'se puede dar otra prueba');
  igual(repetido.negocio.numeroPrueba, 2, 'queda marcado como 2.ª prueba');
  const resumen = await pedir('/superadmin/promotores', { token: sa });
  igual(resumen.pruebasRepetidas.some(f => f.id === repetido.negocio.id), true, 'al superadmin le aparece el aviso');

  console.log('\n[4] Permisos del promotor');
  igual((await pedir(`/superadmin/forrajerias/${negocio.id}/baja`, { token: juan, method: 'POST', body: {} })).status, 403, 'no puede dar de baja');
  igual((await pedir(`/superadmin/forrajerias/${negocio.id}/dias-adicionales`, { token: juan, method: 'POST', body: { dias: 30 } })).status, 403, 'no puede sumar días');
  igual((await pedir('/productos', { token: juan })).status, 403, 'no entra a las pantallas de un negocio');
  igual((await pedir('/promotor/panel', { token: lucia })).negocios.some(f => f.id === negocio.id), false, 'no ve negocios de otro promotor');

  console.log('\n[5] Comisión: solo la primera cuota');
  const pagar = ref => pedir(`/superadmin/forrajerias/${negocio.id}/pago-excepcional`, { token: sa, method: 'POST', body: { monto: plan.precio, referencia: `${ref}-${s}`, motivo: 'Transferencia' } });
  igual((await pagar('a')).ok, true, 'primer pago registrado');
  igual((await pagar('b')).ok, true, 'segundo pago registrado');
  const comisiones = await ComisionPromotor.findAll({ where: { forrajeriaId: negocio.id } });
  igual(comisiones.length, 1, 'una sola comisión aunque pague dos meses');
  igual(Number(comisiones[0].monto), Number(plan.precio), 'la comisión es la primera cuota');
  let rank = (await pedir('/promotor/panel', { token: lucia })).ranking;
  igual(rank.mes.find(f => f.promotorId === juanId)?.cantidad, 1, 'Juan suma 1 en el ranking del mes (lo ve Lucía)');
  igual((await pedir('/superadmin/meta-promotores', { token: sa, method: 'PUT', body: { cantidad: 5 } })).meta, 5, 'meta del mes guardada');
  igual((await pedir('/promotor/panel', { token: juan })).meta, 5, 'el promotor ve la meta');
  igual((await pedir(`/superadmin/comisiones/${comisiones[0].id}/pagar`, { token: sa, method: 'POST', body: { nota: 'transferencia' } })).ok, true, 'comisión marcada pagada');
  igual((await ComisionPromotor.findByPk(comisiones[0].id)).estado, 'PAGADA', 'queda como pagada');

  console.log('\n[6] Solo mirar');
  const mirar = await pedir(`/superadmin/forrajerias/${negocio.id}/mirar`, { token: sa, method: 'POST', body: {} });
  igual(mirar.ok, true, 'el superadmin obtiene acceso para mirar');
  igual((await pedir('/productos', { token: mirar.token })).status, 200, 'puede ver los productos del negocio');
  const intento = await pedir('/productos', { token: mirar.token, method: 'POST', body: { nombre: 'X' } });
  igual(intento.status === 403 && intento.codigo === 'SOLO_MIRAR', true, 'no puede crear nada');
  igual((await pedir('/auth/licencia-offline', { token: mirar.token })).status, 403, 'no puede sacar permiso para vender sin internet');
  igual((await pedir('/promotor/panel', { token: juan })).negocios.find(f => f.id === negocio.id).estadoSuscripcion, 'ACTIVA', 'mirar no cambió el negocio');

  console.log('\n[7] Clave del dueño y pausa del promotor');
  igual((await pedir(`/superadmin/forrajerias/${negocio.id}/clave-dueno`, { token: sa, method: 'PUT', body: { password: 'nueva-clave-9' } })).ok, true, 'el superadmin cambia la clave del dueño');
  igual(!!(await entrar(datos.email, 'nueva-clave-9')), true, 'el dueño entra con la clave nueva');
  await pedir(`/superadmin/promotores/${juanId}/estado`, { token: sa, method: 'PUT', body: { activo: false } });
  igual((await pedir('/promotor/panel', { token: juan })).status, 401, 'promotor pausado no puede entrar');
  igual((await Forrajeria.findByPk(negocio.id)).estadoSuscripcion, 'ACTIVA', 'sus negocios siguen igual');

  console.log('\nTODAS LAS PRUEBAS DE PROMOTORES PASARON');
})().catch(e => { console.error('\n✖', e.message); process.exitCode = 1; }).finally(async () => { servidor?.close(); await sequelize.close(); });
