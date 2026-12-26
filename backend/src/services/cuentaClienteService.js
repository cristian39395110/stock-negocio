// Fiados: clientes con cuenta corriente.
// La deuda sigue al precio: cada ítem guarda lo que falta pagar a precio del día de la venta (saldoOriginal)
// y su valor de hoy es saldoOriginal × precio de hoy / precio original. Si el precio baja, no baja la deuda.
// Los pagos cancelan primero lo más viejo (FIFO) y entran a la caja abierta del día.
const { Op } = require('sequelize');
const db = require('../config/database');
const { Forrajeria, Caja, MovimientoCaja, Producto, PresentacionProducto, ClienteCuenta, ItemCuenta, PagoCuenta, PlazoCuenta, Usuario, Venta, Auditoria } = require('../models');
const D = require('./cantidadesService');
const { centavos, admiteMedioPago } = require('./cajaService');

const MAX_IMPORTE = 999999999999n;
const DIAS_AVISOS = 7;

// Fecha de hoy (o de una venta offline) en Argentina, como 'AAAA-MM-DD'.
const fechaAR = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const fechaTexto = f => f ? String(f).slice(0, 10).split('-').reverse().join('/') : '';
// "desde": el día en que se eligió la fecha (hoy, o el día de una extensión hecha sin internet).
function fechaPago(value, campo = 'Fecha de pago', desde = new Date()) {
  if (value === undefined) return undefined;
  if (value === null || String(value).trim() === '') return null;
  const s = String(value).trim().slice(0, 10);
  const d = new Date(`${s}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error(`${campo}: fecha inválida.`);
  if (s < fechaAR(desde)) throw new Error(`${campo}: no puede ser una fecha pasada.`);
  if (s > fechaAR(new Date(desde.getTime() + 3 * 366 * 86400000))) throw new Error(`${campo}: como máximo 3 años.`);
  return s;
}
const vencido = (cliente, dia = fechaAR()) => !!cliente.fechaLimitePago && String(cliente.fechaLimitePago).slice(0, 10) < dia;

function tenantValido(tenant) {
  if (!Number.isSafeInteger(tenant) || tenant <= 0) throw new Error('Seleccioná un negocio válido.');
}
function idValido(value, texto = 'Cliente inválido.') {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(texto);
  return n;
}
function textoOpcional(value, max, campo) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (s.length > max) throw new Error(`${campo}: hasta ${max} caracteres.`);
  return s || null;
}
function importeOpcional(value, campo) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  let n;
  try { n = D.money(value); } catch { throw new Error(`${campo}: ingresá un importe válido.`); }
  if (n > MAX_IMPORTE) throw new Error(`${campo}: el importe supera el máximo permitido.`);
  return n;
}
const pesos = n => D.fixed(n, 2);
// saldoOriginal se guarda con 4 decimales: 1 peso = 10000.
const s4 = value => D.cost(value);
const s4aCentavos = n => D.round(n, 100n);

// Precio de lista de hoy de cada presentación (null si el producto o la presentación ya no está activo).
async function preciosActuales(tenant, items, transaction) {
  const ids = [...new Set(items.map(i => i.presentacionId).filter(Boolean))];
  const precios = new Map();
  if (!ids.length) return precios;
  const presentaciones = await PresentacionProducto.findAll({ where: { id: ids, forrajeriaId: tenant }, transaction });
  const productos = await Producto.findAll({ where: { id: [...new Set(presentaciones.map(p => p.productoId))], forrajeriaId: tenant }, transaction });
  const porId = new Map(productos.map(p => [p.id, p]));
  for (const pr of presentaciones) {
    const p = porId.get(pr.productoId);
    if (!p || p.activo === false || pr.activo === false) continue;
    const precio = pr.esBase ? p.precioVenta : pr.precioVenta;
    if (precio !== null && precio !== undefined) precios.set(pr.id, D.money(precio));
  }
  return precios;
}

// Valor de hoy de un ítem, en centavos.
function valorItem(item, precios) {
  const saldo = s4(item.saldoOriginal);
  if (saldo <= 0n) return { saldo, valor: 0n, original: 0n, original4: null, actual: null };
  const original = item.precioOriginal !== null && item.precioOriginal !== undefined ? D.money(item.precioOriginal) : 0n;
  const actual = item.presentacionId ? precios.get(item.presentacionId) : undefined;
  const sube = original > 0n && actual !== undefined && actual > original;
  const valor = sube ? D.round(saldo * actual, original * 100n) : s4aCentavos(saldo);
  return { saldo, valor, original, actual: sube ? actual : (original || null), sube };
}

async function itemsPendientes(tenant, clienteIds, transaction, lock = false) {
  const where = { forrajeriaId: tenant, anulado: false, saldoOriginal: { [Op.gt]: 0 } };
  if (clienteIds) where.clienteId = clienteIds;
  return ItemCuenta.findAll({ where, order: [['createdAt', 'ASC'], ['id', 'ASC']], transaction, ...(lock ? { lock: transaction.LOCK.UPDATE } : {}) });
}

// Deuda de hoy por cliente (centavos).
async function deudas(tenant, clienteIds, transaction, lock = false) {
  const items = await itemsPendientes(tenant, clienteIds, transaction, lock);
  const precios = await preciosActuales(tenant, items, transaction);
  const porCliente = new Map();
  for (const item of items) {
    const v = valorItem(item, precios);
    const c = porCliente.get(item.clienteId) || { deuda: 0n, items: [] };
    c.deuda += v.valor;
    c.items.push({ item, ...v });
    porCliente.set(item.clienteId, c);
  }
  return porCliente;
}

function presentarCliente(c, deuda = 0n, ultimoPago = null) {
  const limite = c.limite === null || c.limite === undefined ? null : D.money(c.limite);
  return {
    id: c.id, nombre: c.nombre, telefono: c.telefono, documento: c.documento, observaciones: c.observaciones,
    limite: limite === null ? null : pesos(limite), activo: c.activo, createdAt: c.createdAt,
    deuda: pesos(deuda), disponible: limite === null ? null : pesos(limite > deuda ? limite - deuda : 0n),
    superaLimite: limite !== null && deuda > limite, ultimoPago,
    fechaLimitePago: c.fechaLimitePago || null, vencido: vencido(c)
  };
}

// Avisos para el dueño: plazos extendidos y fiados que pasaron las reglas (últimos días).
async function avisos(tenant) {
  const filas = await Auditoria.findAll({
    where: { forrajeriaId: tenant, modulo: 'fiados', accion: ['fiado_extension_plazo', 'fiado_excepcion'], createdAt: { [Op.gte]: new Date(Date.now() - DIAS_AVISOS * 86400000) } },
    order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 20
  });
  const usuarios = await nombresUsuarios(tenant, filas.map(f => f.usuarioId));
  return filas.map(f => {
    let d = {};
    try { d = JSON.parse(f.detalles || '{}'); } catch { /* detalle ilegible */ }
    return { id: f.id, tipo: f.accion === 'fiado_extension_plazo' ? 'plazo' : 'excepcion', fecha: f.createdAt, usuario: usuarios.get(f.usuarioId) || null, clienteId: d.clienteId || null, cliente: d.nombre || null, texto: d.texto || '' };
  });
}
async function nombresUsuarios(tenant, ids) {
  ids = [...new Set(ids.filter(Boolean))];
  const usuarios = ids.length ? await Usuario.findAll({ where: { id: ids, forrajeriaId: tenant }, attributes: ['id', 'nombre'] }) : [];
  return new Map(usuarios.map(u => [u.id, u.nombre]));
}

// Cambio de la fecha de pago (inicial o extensión): queda en el historial y, si es extensión, avisa al dueño.
async function registrarPlazo(tenant, usuario, cliente, fechaNueva, motivo, transaction, offline = null) {
  const fechaAnterior = cliente.fechaLimitePago || null;
  if (String(fechaAnterior || '') === String(fechaNueva || '')) return false;
  await PlazoCuenta.create({ forrajeriaId: tenant, clienteId: cliente.id, usuarioId: usuario.id, fechaAnterior, fechaNueva, motivo: motivo || null, ...(offline ? { offlineUuid: offline.uuid, fechaOffline: offline.fecha } : {}) }, { transaction });
  if (fechaAnterior) {
    const texto = fechaNueva
      ? `${offline ? 'sin conexión, ' : ''}extendió el plazo de ${cliente.nombre} del ${fechaTexto(fechaAnterior)} al ${fechaTexto(fechaNueva)}${motivo ? ` (${motivo})` : ''}`
      : `sacó la fecha de pago de ${cliente.nombre} (era el ${fechaTexto(fechaAnterior)})${motivo ? ` (${motivo})` : ''}`;
    await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'fiado_extension_plazo', modulo: 'fiados', detalles: JSON.stringify({ clienteId: cliente.id, nombre: cliente.nombre, anterior: fechaAnterior, nueva: fechaNueva, motivo, texto }) }, { transaction });
  }
  return true;
}

async function listar(tenant, query = {}) {
  tenantValido(tenant);
  const incluirInactivos = query.inactivos === '1';
  const clientes = await ClienteCuenta.findAll({ where: { forrajeriaId: tenant, ...(incluirInactivos ? {} : { activo: true }) }, order: [['nombre', 'ASC']] });
  const mapa = await deudas(tenant, null);
  const ultimos = await PagoCuenta.findAll({
    attributes: ['clienteId', [db.fn('MAX', db.col('createdAt')), 'fecha']],
    where: { forrajeriaId: tenant, estado: 'confirmado' }, group: ['clienteId'], raw: true
  });
  const ultimoPorCliente = new Map(ultimos.map(u => [u.clienteId, u.fecha]));
  const lista = clientes.map(c => presentarCliente(c, mapa.get(c.id)?.deuda || 0n, ultimoPorCliente.get(c.id) || null));
  const total = [...mapa.values()].reduce((s, c) => s + c.deuda, 0n);
  return { clientes: lista, totalFiado: pesos(total), conDeuda: lista.filter(c => D.money(c.deuda) > 0n).length, hoy: fechaAR(), avisos: await avisos(tenant) };
}

async function ficha(tenant, id) {
  tenantValido(tenant);
  id = idValido(id);
  const cliente = await ClienteCuenta.findOne({ where: { id, forrajeriaId: tenant } });
  if (!cliente) throw new Error('Cliente inexistente.');
  const mapa = await deudas(tenant, [id]);
  const estado = mapa.get(id) || { deuda: 0n, items: [] };
  const pendientes = estado.items.map(({ item, valor, saldo, sube }) => {
    const importe = D.money(item.importeOriginal);
    const proporcion = importe > 0n ? Number(saldo) / Number(importe * 100n) : 0;
    return {
      id: item.id, tipo: item.tipo, ventaId: item.ventaId, fecha: item.createdAt, descripcion: item.descripcion,
      cantidad: item.cantidad, cantidadPendiente: item.cantidad !== null ? (Number(item.cantidad) * proporcion).toFixed(3) : null,
      importeOriginal: item.importeOriginal, pendienteOriginal: pesos(s4aCentavos(saldo)), valorHoy: pesos(valor), subioPrecio: !!sube
    };
  });
  const historialItems = await ItemCuenta.findAll({ where: { forrajeriaId: tenant, clienteId: id }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 300 });
  const ventasIds = [...new Set(historialItems.map(i => i.ventaId).filter(Boolean))];
  const ventas = ventasIds.length ? await Venta.findAll({ where: { id: ventasIds, forrajeriaId: tenant }, attributes: ['id', 'numeroVenta', 'usuarioId', 'estado', 'observaciones'] }) : [];
  const pagos = await PagoCuenta.findAll({ where: { forrajeriaId: tenant, clienteId: id }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 100 });
  const plazos = await PlazoCuenta.findAll({ where: { forrajeriaId: tenant, clienteId: id }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 50 });
  const nombreUsuario = await nombresUsuarios(tenant, [...pagos.map(p => p.usuarioId), ...ventas.map(v => v.usuarioId), ...plazos.map(p => p.usuarioId)]);
  const ventaPorId = new Map(ventas.map(v => [v.id, v]));
  // Compras agrupadas por venta (o el saldo inicial).
  const compras = [];
  const porClave = new Map();
  for (const i of historialItems) {
    const clave = i.ventaId ? `v${i.ventaId}` : `i${i.id}`;
    if (!porClave.has(clave)) {
      const v = i.ventaId ? ventaPorId.get(i.ventaId) : null;
      // Nota de la venta: fiado sin conexión, tope pasado con autorización, plazo vencido.
      const nota = v?.observaciones ? (String(v.observaciones).match(/\[Fiado: [^\]]*\]/g) || []).map(s => s.slice(8, -1)).join(' ') : '';
      const compra = { clave, ventaId: i.ventaId, tipo: i.tipo, fecha: i.createdAt, vendedor: v ? nombreUsuario.get(v.usuarioId) || null : null, nota: nota || null, anulada: false, total: 0n, pendiente: false, lineas: [] };
      porClave.set(clave, compra); compras.push(compra);
    }
    const c = porClave.get(clave);
    c.total += D.money(i.importeOriginal);
    if (i.anulado) c.anulada = true;
    if (!i.anulado && s4(i.saldoOriginal) > 0n) c.pendiente = true;
    c.lineas.push({ descripcion: i.descripcion, cantidad: i.cantidad, importe: i.importeOriginal });
  }
  return {
    cliente: presentarCliente(cliente, estado.deuda),
    pendientes,
    compras: compras.map(c => ({ ...c, total: pesos(c.total) })),
    pagos: pagos.map(p => ({
      id: p.id, fecha: p.createdAt, medioPago: p.medioPago, monto: p.monto, montoEfectivo: p.montoEfectivo, montoTransferencia: p.montoTransferencia,
      deudaAnterior: p.deudaAnterior, deudaPosterior: p.deudaPosterior, observaciones: p.observaciones, estado: p.estado,
      cajaId: p.cajaId, usuario: nombreUsuario.get(p.usuarioId) || null
    })),
    plazos: plazos.map(p => ({ id: p.id, fecha: p.createdAt, fechaAnterior: p.fechaAnterior, fechaNueva: p.fechaNueva, motivo: p.motivo, usuario: nombreUsuario.get(p.usuarioId) || null }))
  };
}

function datosCliente(body, parcial = false) {
  const datos = {};
  if (!parcial || body.nombre !== undefined) {
    const nombre = String(body.nombre || '').trim();
    if (nombre.length < 2 || nombre.length > 120) throw new Error('Ingresá el nombre del cliente (de 2 a 120 caracteres).');
    datos.nombre = nombre;
  }
  if (!parcial || body.telefono !== undefined) datos.telefono = textoOpcional(body.telefono, 40, 'Teléfono');
  if (!parcial || body.documento !== undefined) datos.documento = textoOpcional(body.documento, 30, 'Documento');
  if (!parcial || body.observaciones !== undefined) datos.observaciones = textoOpcional(body.observaciones, 2000, 'Observaciones');
  if (!parcial || body.limite !== undefined) {
    const limite = importeOpcional(body.limite, 'Tope de deuda');
    datos.limite = limite === null ? null : pesos(limite);
  }
  if (!parcial || body.fechaLimitePago !== undefined) datos.fechaLimitePago = fechaPago(body.fechaLimitePago) ?? null;
  return datos;
}

async function documentoRepetido(tenant, documento, excluirId, transaction) {
  if (!documento) return;
  const otro = await ClienteCuenta.findOne({ where: { forrajeriaId: tenant, documento, activo: true, ...(excluirId ? { id: { [Op.ne]: excluirId } } : {}) }, transaction });
  if (otro) throw new Error(`Ya hay un cliente con ese documento: ${otro.nombre}.`);
}

async function crear(tenant, usuario, body = {}) {
  tenantValido(tenant);
  const datos = datosCliente(body);
  const saldoInicial = importeOpcional(body.saldoInicial, 'Saldo anterior');
  return db.transaction(async transaction => {
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    await documentoRepetido(tenant, datos.documento, null, transaction);
    const cliente = await ClienteCuenta.create({ forrajeriaId: tenant, ...datos, fechaLimitePago: null, activo: true }, { transaction });
    if (datos.fechaLimitePago) {
      await registrarPlazo(tenant, usuario, cliente, datos.fechaLimitePago, 'Fecha acordada al abrir la cuenta', transaction);
      await cliente.update({ fechaLimitePago: datos.fechaLimitePago }, { transaction });
    }
    if (saldoInicial && saldoInicial > 0n) {
      await ItemCuenta.create({
        forrajeriaId: tenant, clienteId: cliente.id, tipo: 'saldo_inicial', descripcion: 'Saldo anterior (libreta)',
        importeOriginal: pesos(saldoInicial), saldoOriginal: D.fixed(saldoInicial * 100n, 4)
      }, { transaction });
      await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'fiado_saldo_inicial', modulo: 'fiados', detalles: JSON.stringify({ clienteId: cliente.id, nombre: cliente.nombre, saldo: pesos(saldoInicial) }) }, { transaction });
    }
    return presentarCliente(cliente, saldoInicial || 0n);
  });
}

async function actualizar(tenant, usuario, id, body = {}) {
  tenantValido(tenant);
  id = idValido(id);
  const { fechaLimitePago, ...resto } = body;
  const datos = datosCliente(resto, true);
  return db.transaction(async transaction => {
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    const cliente = await ClienteCuenta.findOne({ where: { id, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    if (!cliente) throw new Error('Cliente inexistente.');
    // La fecha de pago solo se valida si cambió (puede estar vencida y no tocarse).
    if (fechaLimitePago !== undefined && String(fechaLimitePago || '').slice(0, 10) !== String(cliente.fechaLimitePago || '')) datos.fechaLimitePago = fechaPago(fechaLimitePago) ?? null;
    if (datos.documento !== undefined) await documentoRepetido(tenant, datos.documento, id, transaction);
    const deuda = (await deudas(tenant, [id], transaction)).get(id)?.deuda || 0n;
    if (body.activo !== undefined) {
      const activo = body.activo === true || body.activo === 'true';
      if (!activo && deuda > 0n) throw new Error(`No se puede dar de baja: todavía debe $${pesos(deuda)}.`);
      datos.activo = activo;
    }
    const limiteAnterior = cliente.limite;
    if (datos.fechaLimitePago !== undefined) await registrarPlazo(tenant, usuario, cliente, datos.fechaLimitePago, textoOpcional(body.motivoPlazo, 200, 'Motivo') || 'Cambio desde los datos del cliente', transaction);
    await cliente.update(datos, { transaction });
    if (datos.limite !== undefined && String(limiteAnterior ?? '') !== String(cliente.limite ?? '')) {
      await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'fiado_cambio_tope', modulo: 'fiados', detalles: JSON.stringify({ clienteId: id, nombre: cliente.nombre, anterior: limiteAnterior, nuevo: cliente.limite }) }, { transaction });
    }
    return presentarCliente(cliente, deuda);
  });
}

// Extender (o cambiar) la fecha de pago: el vendedor o el dueño. Queda avisado al dueño.
async function extenderPlazo(tenant, usuario, id, body = {}) {
  tenantValido(tenant);
  id = idValido(id);
  const fecha = fechaPago(body.fecha, 'Nueva fecha de pago');
  if (!fecha) throw new Error('Elegí la nueva fecha de pago.');
  const motivo = textoOpcional(body.motivo, 200, 'Motivo');
  return db.transaction(async transaction => {
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    const cliente = await ClienteCuenta.findOne({ where: { id, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    if (!cliente) throw new Error('Cliente inexistente.');
    if (!cliente.activo) throw new Error('El cliente está dado de baja.');
    if (!(await registrarPlazo(tenant, usuario, cliente, fecha, motivo, transaction))) throw new Error('Esa ya es la fecha de pago del cliente.');
    await cliente.update({ fechaLimitePago: fecha }, { transaction });
    const deuda = (await deudas(tenant, [id], transaction)).get(id)?.deuda || 0n;
    return presentarCliente(cliente, deuda);
  });
}

/**
 * Extensión de plazo hecha sin internet, al sincronizar (el permiso offline ya lo validó el controller).
 * La fecha se controla contra el día en que se hizo. No se duplica (offlineUuid) y nunca acorta
 * un plazo que mientras tanto alguien extendió más con internet.
 */
async function sincronizarPlazo(tenant, usuario, item = {}) {
  tenantValido(tenant);
  const uuid = String(item.offlineUuid || '').trim();
  if (!uuid || uuid.length > 100) throw new Error('Identificador de la extensión inválido.');
  const hecha = new Date(item.fechaOffline);
  if (Number.isNaN(hecha.getTime())) throw new Error('Fecha de la extensión inválida.');
  const id = idValido(item.clienteId);
  const fecha = fechaPago(item.fecha, 'Nueva fecha de pago', hecha);
  if (!fecha) throw new Error('Falta la nueva fecha de pago.');
  const motivo = textoOpcional(item.motivo, 200, 'Motivo');
  return db.transaction(async transaction => {
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    if (await PlazoCuenta.findOne({ where: { forrajeriaId: tenant, offlineUuid: uuid }, transaction })) return { status: 'ya_existia' };
    const cliente = await ClienteCuenta.findOne({ where: { id, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    if (!cliente) throw new Error('Cliente inexistente.');
    if (cliente.fechaLimitePago && String(cliente.fechaLimitePago) >= fecha) return { status: 'sin_cambios' };
    await registrarPlazo(tenant, usuario, cliente, fecha, motivo, transaction, { uuid, fecha: hecha });
    await cliente.update({ fechaLimitePago: fecha }, { transaction });
    return { status: 'sincronizado' };
  });
}

// Usado por Ventas al fiar: bloquea el cliente y devuelve su deuda de hoy.
// Sin conexión la mercadería ya se entregó: se acepta aunque el cliente esté dado de baja (queda anotado).
async function prepararFiado(tenant, clienteId, transaction, offline = false) {
  const id = idValido(clienteId, 'Elegí a qué cliente se le fía.');
  const cliente = await ClienteCuenta.findOne({ where: { id, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
  if (!cliente || (!cliente.activo && !offline)) throw new Error('El cliente del fiado no existe o está dado de baja.');
  const deuda = (await deudas(tenant, [id], transaction, true)).get(id)?.deuda || 0n;
  return { cliente, deuda };
}
/**
 * Reglas de corte del fiado. Devuelve la nota a guardar en la venta ('' si no hubo excepciones).
 * Con conexión: plazo vencido → no se fía (hay que extender el plazo); tope pasado → solo si el vendedor o el dueño autoriza.
 * Sin conexión (al sincronizar): la mercadería ya se entregó, se registra siempre y queda anotado qué regla no se cumplía.
 */
function aplicarReglas(cliente, deuda, total, { offline = false, fechaVenta = null, autorizar = false, usuario } = {}) {
  const problemas = [];
  const dia = fechaAR(fechaVenta ? new Date(fechaVenta) : new Date());
  if (!cliente.activo) problemas.push('cliente dado de baja');
  if (vencido(cliente, dia)) {
    if (!offline) throw new Error(`No se puede fiar: el plazo de pago de ${cliente.nombre} venció el ${fechaTexto(cliente.fechaLimitePago)}. Extendé el plazo para seguir fiándole.`);
    problemas.push(`plazo vencido el ${fechaTexto(cliente.fechaLimitePago)}`);
  }
  if (cliente.limite !== null && cliente.limite !== undefined) {
    const limite = D.money(cliente.limite);
    if (deuda + total > limite) {
      if (!offline && !autorizar) throw new Error(`No se puede fiar: ${cliente.nombre} debe $${pesos(deuda)} y con esta compra pasaría su tope de $${pesos(limite)}. Podés autorizarlo igual, subir el tope o que pague una parte primero.`);
      problemas.push(`pasó el tope de $${pesos(limite)} (queda debiendo $${pesos(deuda + total)})`);
    }
  }
  if (!problemas.length) return '';
  const quien = autorizar ? `autorizó ${usuario?.nombre || 'el vendedor'}` : 'sin autorización';
  return `[Fiado: ${offline ? 'sin conexión, ' : ''}${problemas.join('; ')}; ${quien}]`;
}
async function anotarExcepcion(tenant, usuario, cliente, ventaId, nota, transaction) {
  const texto = `fió a ${cliente.nombre}: ${nota.slice(8, -1)}`;
  await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'fiado_excepcion', modulo: 'fiados', detalles: JSON.stringify({ clienteId: cliente.id, nombre: cliente.nombre, ventaId, texto }) }, { transaction });
}
// Una línea de venta fiada pasa a ser un ítem de la cuenta.
async function registrarItemVenta(tenant, clienteId, venta, detalle, item, transaction) {
  const neto = item.neto;
  if (neto <= 0n) return null;
  const precio = D.money(item.presentacion.precioVenta);
  const nombre = item.presentacion.esBase ? item.producto.nombre : `${item.producto.nombre} (${item.presentacion.nombre})`;
  return ItemCuenta.create({
    forrajeriaId: tenant, clienteId, tipo: 'venta', ventaId: venta.id, detalleVentaId: detalle.id,
    productoId: item.producto.id, presentacionId: item.presentacion.id, descripcion: String(nombre).slice(0, 255),
    cantidad: item.cantidad, precioOriginal: precio > 0n ? pesos(precio) : null,
    importeOriginal: pesos(neto), saldoOriginal: D.fixed(neto * 100n, 4)
  }, { transaction });
}
// Anulación de una venta fiada: solo si todavía no se le aplicó ningún pago.
async function anularVenta(tenant, ventaId, transaction) {
  const items = await ItemCuenta.findAll({ where: { forrajeriaId: tenant, ventaId, anulado: false }, transaction, lock: transaction.LOCK.UPDATE });
  if (items.some(i => s4(i.saldoOriginal) !== D.money(i.importeOriginal) * 100n)) {
    throw new Error('Esta venta fiada ya tiene pagos aplicados. Anulá primero esos pagos desde Fiados.');
  }
  for (const i of items) await i.update({ anulado: true, saldoOriginal: '0.0000' }, { transaction });
}

function mediosDelPago(body, monto) {
  const medio = body.medioPago;
  if (!['efectivo', 'transferencia', 'mixto'].includes(medio)) throw new Error('Elegí cómo paga: efectivo, transferencia o mixto.');
  if (medio === 'efectivo') return { medio, efectivo: monto, transferencia: 0n };
  if (medio === 'transferencia') return { medio, efectivo: 0n, transferencia: monto };
  let efectivo, transferencia;
  try { efectivo = D.money(body.pagos?.efectivo); transferencia = D.money(body.pagos?.transferencia); }
  catch { throw new Error('En el pago mixto indicá cuánto paga en efectivo y cuánto por transferencia.'); }
  if (efectivo <= 0n || transferencia <= 0n) throw new Error('En el pago mixto, el efectivo y la transferencia deben ser mayores a cero.');
  if (efectivo + transferencia !== monto) throw new Error(`El efectivo y la transferencia deben sumar exactamente $${pesos(monto)}.`);
  return { medio, efectivo, transferencia };
}

async function movimientoCaja(tenant, usuario, caja, tipo, medioPago, monto, motivo, conMedios, transaction) {
  const data = { forrajeriaId: tenant, cajaId: caja.id, usuarioId: usuario.id, tipo, monto: pesos(monto), motivo: motivo.slice(0, 255) };
  if (conMedios) data.medioPago = medioPago;
  const m = await MovimientoCaja.create(data, { transaction, fields: Object.keys(data) });
  // Igual que Caja: los acumulados del turno representan solo efectivo.
  if (medioPago === 'efectivo') {
    const campo = tipo === 'ingreso' ? 'totalIngresos' : 'totalEgresos';
    caja[campo] = D.fixed(centavos(caja[campo]) + monto, 2);
    caja.saldoFinalEsperado = D.fixed(centavos(caja.saldoFinalEsperado) + (tipo === 'ingreso' ? monto : -monto), 2);
  }
  return m.id;
}

async function registrarPago(tenant, usuario, clienteId, body = {}) {
  tenantValido(tenant);
  clienteId = idValido(clienteId);
  let monto;
  try { monto = D.money(body.monto); } catch { throw new Error('Ingresá cuánto paga.'); }
  if (monto <= 0n || monto > MAX_IMPORTE) throw new Error('El pago tiene que ser mayor a cero.');
  const medios = mediosDelPago(body, monto);
  const observaciones = textoOpcional(body.observaciones, 255, 'Observaciones');
  return db.transaction(async transaction => {
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    const caja = await Caja.findOne({ where: { forrajeriaId: tenant, estado: 'abierta' }, transaction, lock: transaction.LOCK.UPDATE });
    if (!caja) throw new Error('Primero tenés que abrir la caja: el pago del fiado entra a la caja del día.');
    const conMedios = await admiteMedioPago(transaction);
    if (!conMedios && medios.transferencia > 0n) throw new Error('Los cobros por transferencia en la caja todavía no están habilitados. Registralo en efectivo.');
    const cliente = await ClienteCuenta.findOne({ where: { id: clienteId, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    if (!cliente) throw new Error('Cliente inexistente.');
    const estado = (await deudas(tenant, [clienteId], transaction, true)).get(clienteId) || { deuda: 0n, items: [] };
    if (estado.deuda <= 0n) throw new Error(`${cliente.nombre} no tiene deuda.`);
    if (monto > estado.deuda) throw new Error(`El pago supera lo que debe hoy ($${pesos(estado.deuda)}).`);
    // Se cancela primero lo más viejo, al precio de hoy.
    let resto = monto;
    const aplicacion = [];
    for (const { item, valor, saldo, original, actual, sube } of estado.items) {
      if (resto <= 0n) break;
      let quitar;
      if (resto >= valor) { quitar = saldo; resto -= valor; }
      else {
        quitar = sube ? D.round(resto * 100n * original, actual) : resto * 100n;
        if (quitar >= saldo) quitar = saldo;
        resto = 0n;
      }
      let nuevo = saldo - quitar;
      // Un remanente menor a medio centavo no se deja colgado.
      const valorRestante = sube ? D.round(nuevo * actual, original * 100n) : s4aCentavos(nuevo);
      if (nuevo > 0n && valorRestante === 0n) { quitar = saldo; nuevo = 0n; }
      await item.update({ saldoOriginal: D.fixed(nuevo, 4) }, { transaction });
      aplicacion.push({ itemId: item.id, saldoOriginal: D.fixed(quitar, 4) });
    }
    const movimientos = [];
    const motivo = `Cobro de fiado: ${cliente.nombre}`;
    if (medios.efectivo > 0n) movimientos.push(await movimientoCaja(tenant, usuario, caja, 'ingreso', 'efectivo', medios.efectivo, motivo, conMedios, transaction));
    if (medios.transferencia > 0n) movimientos.push(await movimientoCaja(tenant, usuario, caja, 'ingreso', 'transferencia', medios.transferencia, motivo, conMedios, transaction));
    await caja.save({ transaction });
    const deudaPosterior = estado.deuda - monto;
    const pago = await PagoCuenta.create({
      forrajeriaId: tenant, clienteId, cajaId: caja.id, usuarioId: usuario.id, medioPago: medios.medio, monto: pesos(monto),
      montoEfectivo: pesos(medios.efectivo), montoTransferencia: pesos(medios.transferencia),
      deudaAnterior: pesos(estado.deuda), deudaPosterior: pesos(deudaPosterior),
      aplicacion: JSON.stringify({ items: aplicacion, movimientos }), observaciones, estado: 'confirmado'
    }, { transaction });
    return { pago, deudaAnterior: pesos(estado.deuda), deudaPosterior: pesos(deudaPosterior), cliente: cliente.nombre };
  });
}

async function anularPago(tenant, usuario, pagoId, body = {}) {
  tenantValido(tenant);
  pagoId = idValido(pagoId, 'Pago inválido.');
  const motivoAnulacion = textoOpcional(body.motivo, 200, 'Motivo') || 'Sin motivo';
  return db.transaction(async transaction => {
    await Forrajeria.findByPk(tenant, { transaction, lock: transaction.LOCK.UPDATE });
    const pago = await PagoCuenta.findOne({ where: { id: pagoId, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    if (!pago || pago.estado !== 'confirmado') throw new Error('Pago inexistente o ya anulado.');
    const caja = await Caja.findOne({ where: { id: pago.cajaId, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    if (!caja || caja.estado !== 'abierta') throw new Error('El pago pertenece a una caja cerrada. No se puede modificar una rendición ya cerrada.');
    const cliente = await ClienteCuenta.findOne({ where: { id: pago.clienteId, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
    const { items = [] } = JSON.parse(pago.aplicacion || '{}');
    for (const a of items) {
      const item = await ItemCuenta.findOne({ where: { id: a.itemId, forrajeriaId: tenant }, transaction, lock: transaction.LOCK.UPDATE });
      if (!item) throw new Error('No se encontró una compra del pago. Revisalo manualmente.');
      const restaurado = s4(item.saldoOriginal) + s4(a.saldoOriginal);
      if (restaurado > D.money(item.importeOriginal) * 100n) throw new Error('El pago no se puede anular: la cuenta cambió. Revisala manualmente.');
      await item.update({ saldoOriginal: D.fixed(restaurado, 4) }, { transaction });
    }
    const conMedios = await admiteMedioPago(transaction);
    const motivo = `Anulación cobro de fiado: ${cliente?.nombre || `cliente #${pago.clienteId}`}`;
    const efectivo = D.money(pago.montoEfectivo), transferencia = D.money(pago.montoTransferencia);
    if (efectivo > 0n) await movimientoCaja(tenant, usuario, caja, 'egreso', 'efectivo', efectivo, motivo, conMedios, transaction);
    if (transferencia > 0n) await movimientoCaja(tenant, usuario, caja, 'egreso', 'transferencia', transferencia, motivo, conMedios, transaction);
    await caja.save({ transaction });
    await pago.update({ estado: 'anulado', anuladoPorUsuarioId: usuario.id, fechaAnulacion: new Date(), observaciones: `${pago.observaciones || ''} [Anulado: ${motivoAnulacion}]`.trim().slice(0, 255) }, { transaction });
    await Auditoria.create({ forrajeriaId: tenant, usuarioId: usuario.id, accion: 'fiado_anular_pago', modulo: 'fiados', detalles: JSON.stringify({ pagoId, clienteId: pago.clienteId, monto: pago.monto, motivo: motivoAnulacion }) }, { transaction });
    return pago;
  });
}

module.exports = { listar, ficha, crear, actualizar, extenderPlazo, sincronizarPlazo, registrarPago, anularPago, prepararFiado, aplicarReglas, anotarExcepcion, registrarItemVenta, anularVenta, deudas, fechaAR };
