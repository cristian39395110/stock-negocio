// Factura electrónica de cada comercio: configuración (asistente), emisión desde una venta,
// nota de crédito para anular y consulta de comprobantes. Habla con ARCA por arcaService.
// Reglas de seguridad: la clave privada y el ticket de acceso se guardan cifrados (AES-256-GCM)
// y nunca salen del servidor; todo se filtra por comercio (forrajeriaId).
const crypto = require('node:crypto');
const { Op } = require('sequelize');
const arca = require('./arcaService');
const ConfiguracionFiscal = require('../models/ConfiguracionFiscal');
const ComprobanteFiscal = require('../models/ComprobanteFiscal');
const Venta = require('../models/Venta');
const DetalleVenta = require('../models/DetalleVenta');
const Auditoria = require('../models/Auditoria');

const error = (mensaje, status = 400, extra = {}) => Object.assign(new Error(mensaje), { status, ...extra });

// ---------- Cifrado (misma clave del servidor que las credenciales de Mercado Pago) ----------
function clave() {
  if (process.env.MP_CIFRADO_CLAVE) {
    const b = Buffer.from(process.env.MP_CIFRADO_CLAVE, 'base64');
    if (b.length !== 32) throw error('MP_CIFRADO_CLAVE debe tener 32 bytes en base64.', 500);
    return b;
  }
  return crypto.createHash('sha256').update(`cuenta-clara-fiscal:${process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!'}`).digest();
}
function cifrar(textoPlano) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave(), iv);
  const datos = Buffer.concat([c.update(String(textoPlano), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), datos.toString('base64')].join(':');
}
function descifrar(valor) {
  try {
    const [v, iv, tag, datos] = String(valor || '').split(':');
    if (v !== 'v1') throw new Error('formato');
    const d = crypto.createDecipheriv('aes-256-gcm', clave(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw error('No se pudo leer la clave de facturación guardada. Hay que volver a hacer el paso del certificado.', 409);
  }
}

// ---------- Datos fijos de ARCA ----------
const TIPOS = { A: 1, B: 6, C: 11 };
const NOTA_CREDITO = { 1: 3, 6: 8, 11: 13 };
const LETRA = { 1: 'A', 6: 'B', 11: 'C', 3: 'A', 8: 'B', 13: 'C' };
const ALICUOTAS = { '21.00': 5, '10.50': 4, '27.00': 6, '0.00': 3, '5.00': 8, '2.50': 9 };
const CONDICIONES_EMISOR = ['monotributo', 'responsable_inscripto'];
// Condición frente al IVA del receptor (códigos de ARCA).
const CONDICION_RECEPTOR = { consumidor_final: 5, responsable_inscripto: 1, monotributo: 6, exento: 4 };
const AMBIENTES = ['produccion', 'homologacion'];

function cuitValido(valor) {
  const c = String(valor || '').replace(/\D/g, '');
  if (c.length !== 11) return null;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((s, p, i) => s + p * Number(c[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10 || dv !== Number(c[10])) return null;
  return c;
}
const dinero = n => Math.round(Number(n) * 100) / 100;
// Fecha de hoy en la Argentina (el servidor puede estar en otra zona horaria).
const hoyArgentina = (ahora = new Date()) => new Date(ahora.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const compacta = fecha => String(fecha).replace(/-/g, '');
const fechaDeArca = v => (/^\d{8}$/.test(String(v || '')) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);

// ---------- Vista para el navegador (sin secretos) ----------
function vista(c) {
  if (!c) return { estado: 'sin_configurar' };
  return {
    estado: c.estado,
    cuit: c.cuit,
    razonSocial: c.razonSocial,
    condicionIva: c.condicionIva,
    domicilio: c.domicilio,
    ingresosBrutos: c.ingresosBrutos,
    inicioActividades: c.inicioActividades,
    puntoVenta: c.puntoVenta,
    alicuotaIva: Number(c.alicuotaIva),
    ambiente: c.ambiente,
    tienePedido: !!c.pedidoCertificado,
    tieneCertificado: !!c.certificado,
    certificadoVence: c.certificadoVence,
    ultimaPrueba: c.ultimaPrueba,
    activa: c.estado === 'activa'
  };
}

const buscar = (tenant, opciones = {}) => ConfiguracionFiscal.findOne({ where: { forrajeriaId: tenant }, ...opciones });
async function obtener(tenant) { return vista(await buscar(tenant)); }

async function auditar(tenant, usuarioId, accion, detalles) {
  try { await Auditoria.create({ forrajeriaId: tenant, usuarioId, accion, modulo: 'facturacion', detalles: JSON.stringify(detalles) }); }
  catch { /* la auditoría no debe impedir la operación */ }
}

// ---------- Asistente: paso 1, datos del comercio ----------
async function guardarDatos(tenant, usuarioId, body = {}) {
  const cuit = cuitValido(body.cuit);
  if (!cuit) throw error('El CUIT no es válido. Revisá los 11 números.');
  const razonSocial = String(body.razonSocial || '').trim();
  if (razonSocial.length < 2 || razonSocial.length > 150) throw error('Escribí el nombre o la razón social tal como figura en ARCA.');
  if (!CONDICIONES_EMISOR.includes(body.condicionIva)) throw error('Elegí si sos monotributista o responsable inscripto.');
  const ambiente = AMBIENTES.includes(body.ambiente) ? body.ambiente : 'produccion';
  const alicuota = Number(body.alicuotaIva ?? 21).toFixed(2);
  if (!ALICUOTAS[alicuota]) throw error('La alícuota de IVA no es válida (21, 10,5, 27, 5, 2,5 o 0).');
  const inicio = body.inicioActividades ? String(body.inicioActividades) : null;
  if (inicio && !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) throw error('La fecha de inicio de actividades no es válida.');
  const texto = (v, max) => { const t = String(v || '').trim(); if (t.length > max) throw error('Uno de los datos es demasiado largo.'); return t || null; };
  const datos = {
    cuit, razonSocial, condicionIva: body.condicionIva, ambiente, alicuotaIva: alicuota,
    domicilio: texto(body.domicilio, 200), ingresosBrutos: texto(body.ingresosBrutos, 40), inicioActividades: inicio
  };
  let c = await buscar(tenant);
  if (!c) {
    c = await ConfiguracionFiscal.create({ forrajeriaId: tenant, ...datos, estado: 'datos' });
  } else {
    // Cambiar el CUIT o el ambiente invalida el certificado: cada uno es para un CUIT y un ambiente.
    const cambiaIdentidad = c.cuit !== cuit || c.ambiente !== ambiente;
    await c.update({
      ...datos,
      ...(cambiaIdentidad ? { certificado: null, certificadoVence: null, ticketCifrado: null, ticketVence: null, ultimaPrueba: null, estado: c.clavePrivadaCifrada && c.cuit === cuit ? 'esperando_certificado' : 'datos' } : {}),
      ...(c.cuit !== cuit ? { clavePrivadaCifrada: null, pedidoCertificado: null } : {})
    });
  }
  await auditar(tenant, usuarioId, 'facturacion_datos', { cuit, condicionIva: datos.condicionIva, ambiente });
  return vista(c);
}

// ---------- Asistente: paso 2, pedido de certificado ----------
async function generarPedido(tenant, usuarioId) {
  const c = await buscar(tenant);
  if (!c) throw error('Primero completá los datos del comercio.');
  // Si ya hay un pedido sin certificado cargado, se devuelve el mismo (no invalidar lo que ya subió a ARCA).
  if (c.pedidoCertificado && c.clavePrivadaCifrada && !c.certificado) return { pedido: c.pedidoCertificado, config: vista(c) };
  const { clavePrivada, pedido } = await arca.generarClaveYPedido({ cuit: c.cuit, razonSocial: c.razonSocial });
  await c.update({
    clavePrivadaCifrada: cifrar(clavePrivada), pedidoCertificado: pedido,
    certificado: null, certificadoVence: null, ticketCifrado: null, ticketVence: null, ultimaPrueba: null, estado: 'esperando_certificado'
  });
  await auditar(tenant, usuarioId, 'facturacion_pedido_certificado', { cuit: c.cuit });
  return { pedido, config: vista(c) };
}

// ---------- Asistente: paso 3, certificado y punto de venta ----------
async function cargarCertificado(tenant, usuarioId, body = {}) {
  const c = await buscar(tenant);
  if (!c?.clavePrivadaCifrada) throw error('Primero generá el pedido de certificado (paso 2).');
  const pem = String(body.certificado || '');
  if (pem.length > 20000) throw error('El archivo es demasiado grande para ser un certificado.');
  const info = arca.leerCertificado(pem, descifrar(c.clavePrivadaCifrada));
  if (info.vence <= new Date()) throw error('Ese certificado ya venció. Generá uno nuevo en ARCA.');
  if (info.cuit && info.cuit !== c.cuit) throw error(`El certificado es del CUIT ${info.cuit} y el comercio está cargado con el ${c.cuit}.`);
  const puntoVenta = Number(body.puntoVenta);
  if (!Number.isInteger(puntoVenta) || puntoVenta < 1 || puntoVenta > 99998) throw error('Escribí el número del punto de venta que creaste en ARCA (por ejemplo 2).');
  await c.update({ certificado: info.pem, certificadoVence: info.vence, puntoVenta, ticketCifrado: null, ticketVence: null, ultimaPrueba: null, estado: 'certificado_cargado' });
  await auditar(tenant, usuarioId, 'facturacion_certificado', { cuit: c.cuit, puntoVenta, vence: info.vence });
  return vista(c);
}

// ---------- Ticket de acceso de ARCA (se reutiliza hasta que vence) ----------
async function credenciales(c) {
  if (!c?.certificado || !c.clavePrivadaCifrada) throw error('Falta cargar el certificado de ARCA.', 409);
  if (c.certificadoVence && new Date(c.certificadoVence) <= new Date()) throw error('El certificado de ARCA venció. Hay que generar uno nuevo desde "Factura electrónica".', 409);
  if (c.ticketCifrado && c.ticketVence && new Date(c.ticketVence).getTime() - Date.now() > 5 * 60000) {
    try { return { ...JSON.parse(descifrar(c.ticketCifrado)), cuit: c.cuit }; } catch { /* se pide uno nuevo */ }
  }
  const cms = arca.firmarPedidoAcceso(c.certificado, descifrar(c.clavePrivadaCifrada));
  const t = await arca.pedirTicket(c.ambiente, cms);
  await c.update({ ticketCifrado: cifrar(JSON.stringify({ token: t.token, sign: t.sign })), ticketVence: t.vence });
  return { token: t.token, sign: t.sign, cuit: c.cuit };
}

const tipoBase = c => (c.condicionIva === 'monotributo' ? TIPOS.C : TIPOS.B);

// ---------- Asistente: probar la conexión (no emite nada) ----------
async function probar(tenant, usuarioId) {
  const c = await buscar(tenant);
  if (!c?.certificado) throw error('Primero cargá el certificado (paso 3).');
  const pasos = [];
  const estado = await arca.estadoServidores(c.ambiente);
  pasos.push({ paso: 'ARCA está funcionando', ok: estado.ok });
  if (!estado.ok) throw error('ARCA está con problemas en este momento. Probá de nuevo más tarde.', 502, { pasos });
  const a = await credenciales(c);
  pasos.push({ paso: 'ARCA aceptó tu certificado', ok: true });
  let ultimo;
  try { ultimo = await arca.ultimoAutorizado(c.ambiente, a, c.puntoVenta, tipoBase(c)); }
  catch (e) {
    pasos.push({ paso: `Punto de venta ${c.puntoVenta}`, ok: false });
    let disponibles = [];
    try { disponibles = (await arca.puntosDeVenta(c.ambiente, a)).filter(p => !p.bloqueado && !p.baja); } catch { /* opcional */ }
    throw error(
      `ARCA no acepta el punto de venta ${c.puntoVenta}. ${e.message}` +
      (disponibles.length ? ` Puntos de venta habilitados para factura electrónica: ${disponibles.map(p => p.numero).join(', ')}.` : ' Revisá que sea un punto de venta del tipo "factura electrónica / web services".'),
      400, { pasos, puntosDeVenta: disponibles }
    );
  }
  pasos.push({ paso: `Punto de venta ${c.puntoVenta} (último comprobante: ${ultimo})`, ok: true });
  await c.update({ ultimaPrueba: new Date() });
  await auditar(tenant, usuarioId, 'facturacion_prueba', { ambiente: c.ambiente, puntoVenta: c.puntoVenta, ultimo });
  return { ok: true, pasos, ultimoComprobante: ultimo, config: vista(c) };
}

async function activar(tenant, usuarioId) {
  const c = await buscar(tenant);
  if (!c?.certificado) throw error('Primero cargá el certificado (paso 3).');
  if (!c.ultimaPrueba) throw error('Antes de activar, tocá "Probar conexión" y esperá la tilde verde.');
  await c.update({ estado: 'activa' });
  await auditar(tenant, usuarioId, 'facturacion_activada', { ambiente: c.ambiente });
  return vista(c);
}

async function desactivar(tenant, usuarioId) {
  const c = await buscar(tenant);
  if (!c) return vista(null);
  if (c.estado === 'activa') await c.update({ estado: 'certificado_cargado' });
  await auditar(tenant, usuarioId, 'facturacion_desactivada', {});
  return vista(c);
}

// ---------- Emisión ----------
// Una emisión por comercio a la vez: el número de comprobante sale de ARCA y no se puede repetir.
const colas = new Map();
function enFila(tenant, fn) {
  const anterior = colas.get(tenant) || Promise.resolve();
  const turno = anterior.catch(() => {}).then(fn);
  colas.set(tenant, turno);
  turno.catch(() => {}).finally(() => { if (colas.get(tenant) === turno) colas.delete(tenant); });
  return turno;
}

/** Comprobantes que quedaron "pendientes" (se cortó la conexión): se le pregunta a ARCA qué pasó. */
async function resolverPendientes(c, a) {
  const pendientes = await ComprobanteFiscal.findAll({ where: { forrajeriaId: c.forrajeriaId, ambiente: c.ambiente, estado: 'pendiente' } });
  for (const p of pendientes) {
    const enArca = await arca.consultar(c.ambiente, a, p.tipo, p.puntoVenta, p.numero);
    if (enArca?.cae && Math.abs(Number(enArca.total) - Number(p.importeTotal)) < 0.01) {
      await p.update({ estado: 'autorizado', cae: enArca.cae, caeVencimiento: fechaDeArca(enArca.caeVencimiento) });
    } else {
      // ARCA no lo tiene (o tiene otro con ese número): el número queda libre para el próximo.
      await p.destroy();
    }
  }
}

function receptorValidado(c, r = {}) {
  const tipo = r.tipo || 'consumidor_final';
  const nombre = String(r.nombre || '').trim().slice(0, 150) || null;
  const domicilio = String(r.domicilio || '').trim().slice(0, 200) || null;
  if (tipo === 'consumidor_final') return { docTipo: 99, docNro: '0', nombre, domicilio, condicion: CONDICION_RECEPTOR.consumidor_final, letra: c.condicionIva === 'monotributo' ? 'C' : 'B' };
  if (tipo === 'dni') {
    const dni = String(r.numero || '').replace(/\D/g, '');
    if (dni.length < 7 || dni.length > 8) throw error('El DNI tiene que tener 7 u 8 números.');
    return { docTipo: 96, docNro: dni, nombre, domicilio, condicion: CONDICION_RECEPTOR.consumidor_final, letra: c.condicionIva === 'monotributo' ? 'C' : 'B' };
  }
  if (tipo === 'cuit') {
    const cuit = cuitValido(r.numero);
    if (!cuit) throw error('El CUIT del cliente no es válido.');
    const condicion = CONDICION_RECEPTOR[r.condicionIva];
    if (!condicion) throw error('Elegí la condición frente al IVA del cliente.');
    if (!nombre) throw error('Escribí el nombre o la razón social del cliente.');
    // Responsable inscripto → Factura A a inscriptos y monotributistas; B al resto.
    const letra = c.condicionIva === 'monotributo' ? 'C' : (['responsable_inscripto', 'monotributo'].includes(r.condicionIva) ? 'A' : 'B');
    return { docTipo: 80, docNro: cuit, nombre, domicilio, condicion, letra };
  }
  throw error('Tipo de cliente inválido.');
}

function importes(c, letra, total) {
  // Factura C (monotributo): no discrimina IVA. A y B: el precio del sistema es final, se separa el IVA.
  if (letra === 'C') return { total, neto: total, iva: 0, alicuota: null, alicuotaId: null };
  const alicuota = Number(c.alicuotaIva).toFixed(2);
  const neto = dinero(total / (1 + Number(alicuota) / 100));
  return { total, neto, iva: dinero(total - neto), alicuota, alicuotaId: ALICUOTAS[alicuota] };
}

const emisorDe = c => ({
  cuit: c.cuit, razonSocial: c.razonSocial, condicionIva: c.condicionIva, domicilio: c.domicilio,
  ingresosBrutos: c.ingresosBrutos, inicioActividades: c.inicioActividades
});

async function pedirYGuardar(c, a, datos) {
  // 1) Se deja registrado ANTES de pedirlo: si se corta la conexión, queda para consultar después.
  const numero = (await arca.ultimoAutorizado(c.ambiente, a, c.puntoVenta, datos.tipo)) + 1;
  const comprobante = await ComprobanteFiscal.create({ ...datos, puntoVenta: c.puntoVenta, numero, ambiente: c.ambiente, estado: 'pendiente', emisor: emisorDe(c) });
  let r;
  try {
    r = await arca.solicitarCAE(c.ambiente, a, {
      tipo: datos.tipo, puntoVenta: c.puntoVenta, numero, fecha: compacta(datos.fecha),
      docTipo: datos.docTipo, docNro: datos.docNro, condicionIvaReceptor: datos.receptorCondicionIva,
      total: datos.importeTotal, neto: datos.importeNeto, iva: datos.importeIva, alicuotaId: datos.alicuotaId,
      asociado: datos.asociado
    });
  } catch (e) {
    if (e.sinRespuesta) throw error('Se cortó la conexión con ARCA y no sabemos si la factura salió. Volvé a intentar: el sistema lo verifica solo y no la duplica.', 502);
    await comprobante.destroy();
    throw e;
  }
  if (!r.aprobado) {
    await comprobante.destroy(); // ARCA no consumió el número
    throw error(`ARCA rechazó el comprobante: ${r.motivo || 'sin detalle'}`, 422, { rechazoArca: true });
  }
  await comprobante.update({
    estado: 'autorizado', cae: r.cae, caeVencimiento: fechaDeArca(r.caeVencimiento),
    observaciones: r.observaciones.length ? r.observaciones.map(o => o.mensaje).join(' ') : null
  });
  return comprobante;
}

async function configuracionActiva(tenant) {
  const c = await buscar(tenant);
  if (!c || c.estado !== 'activa') throw error('La factura electrónica no está activada en este comercio.', 409);
  return c;
}

const vigente = { estado: { [Op.in]: ['autorizado', 'pendiente'] } };

/** Factura de una venta. receptor: { tipo: 'consumidor_final'|'dni'|'cuit', numero, nombre, domicilio, condicionIva } */
function facturarVenta(tenant, usuarioId, ventaId, receptor) {
  return enFila(tenant, async () => {
    const c = await configuracionActiva(tenant);
    const venta = await Venta.findOne({ where: { id: Number(ventaId) || 0, forrajeriaId: tenant } });
    if (!venta) throw error('Venta no encontrada.', 404);
    if (venta.estado === 'anulada') throw error('Esa venta está anulada: no se puede facturar.');
    const total = dinero(venta.total);
    if (!(total > 0)) throw error('La venta no tiene importe para facturar.');
    const a = await credenciales(c);
    await resolverPendientes(c, a);

    // Una venta tiene una sola factura vigente (si se anuló con nota de crédito se puede volver a facturar).
    const facturas = await ComprobanteFiscal.findAll({ where: { forrajeriaId: tenant, ventaId: venta.id, esNotaCredito: false, ambiente: c.ambiente, ...vigente } });
    for (const f of facturas) {
      const anulada = await ComprobanteFiscal.count({ where: { forrajeriaId: tenant, comprobanteAsociadoId: f.id, esNotaCredito: true, estado: 'autorizado' } });
      if (!anulada) return { comprobante: publico(f), repetido: true };
    }

    const r = receptorValidado(c, receptor);
    const tipo = TIPOS[r.letra];
    const imp = importes(c, r.letra, total);
    const detalles = await DetalleVenta.findAll({ where: { ventaId: venta.id, forrajeriaId: tenant }, order: [['id', 'ASC']] });
    const items = detalles.map(d => ({
      descripcion: [d.nombreProducto, d.nombrePresentacion].filter(Boolean).join(' · ').slice(0, 200),
      cantidad: Number(d.cantidad), precioUnitario: dinero(d.precioUnitario), total: dinero(d.totalVenta)
    }));
    const suma = dinero(items.reduce((s, i) => s + i.total, 0));
    if (Math.abs(suma - total) >= 0.01) items.push({ descripcion: suma > total ? 'Descuento' : 'Ajuste', cantidad: 1, precioUnitario: dinero(total - suma), total: dinero(total - suma) });

    const comprobante = await pedirYGuardar(c, a, {
      forrajeriaId: tenant, ventaId: venta.id, usuarioId, tipo, letra: r.letra, esNotaCredito: false,
      fecha: hoyArgentina(), docTipo: r.docTipo, docNro: r.docNro, receptorNombre: r.nombre, receptorDomicilio: r.domicilio,
      receptorCondicionIva: r.condicion, importeNeto: imp.neto, importeIva: imp.iva, importeTotal: imp.total,
      alicuotaIva: imp.alicuota, alicuotaId: imp.alicuotaId, items
    });
    await auditar(tenant, usuarioId, 'factura_emitida', { comprobanteId: comprobante.id, ventaId: venta.id, tipo, numero: comprobante.numero, total });
    return { comprobante: publico(comprobante), repetido: false };
  });
}

/** Anula una factura con su nota de crédito (misma letra, mismo cliente, mismo importe). */
function anular(tenant, usuarioId, comprobanteId) {
  return enFila(tenant, async () => {
    const c = await configuracionActiva(tenant);
    const factura = await ComprobanteFiscal.findOne({ where: { id: Number(comprobanteId) || 0, forrajeriaId: tenant } });
    if (!factura) throw error('Comprobante no encontrado.', 404);
    if (factura.esNotaCredito) throw error('Una nota de crédito no se anula.');
    if (factura.estado !== 'autorizado') throw error('Solo se anulan facturas autorizadas por ARCA.');
    if (factura.ambiente !== c.ambiente) throw error('Esa factura se hizo en otro modo (prueba / real) y no se puede anular desde acá.');
    const a = await credenciales(c);
    await resolverPendientes(c, a);
    const previa = await ComprobanteFiscal.findOne({ where: { forrajeriaId: tenant, comprobanteAsociadoId: factura.id, esNotaCredito: true, ...vigente } });
    if (previa) return { comprobante: publico(previa), repetido: true };

    const nota = await pedirYGuardar(c, a, {
      forrajeriaId: tenant, ventaId: factura.ventaId, usuarioId, tipo: NOTA_CREDITO[factura.tipo], letra: factura.letra,
      esNotaCredito: true, comprobanteAsociadoId: factura.id, fecha: hoyArgentina(),
      docTipo: factura.docTipo, docNro: factura.docNro, receptorNombre: factura.receptorNombre, receptorDomicilio: factura.receptorDomicilio,
      receptorCondicionIva: factura.receptorCondicionIva, importeNeto: factura.importeNeto, importeIva: factura.importeIva,
      importeTotal: factura.importeTotal, alicuotaIva: factura.alicuotaIva,
      alicuotaId: factura.alicuotaIva === null ? null : ALICUOTAS[Number(factura.alicuotaIva).toFixed(2)],
      items: json(factura.items) || [],
      asociado: { tipo: factura.tipo, puntoVenta: factura.puntoVenta, numero: factura.numero, cuit: c.cuit, fecha: compacta(factura.fecha) }
    });
    await auditar(tenant, usuarioId, 'factura_anulada', { facturaId: factura.id, notaCreditoId: nota.id, numero: nota.numero });
    return { comprobante: publico(nota), repetido: false };
  });
}

// ---------- Consulta ----------
const numeroCompleto = c => `${String(c.puntoVenta).padStart(5, '0')}-${String(c.numero).padStart(8, '0')}`;
// MariaDB guarda las columnas JSON como texto y Sequelize a veces las devuelve sin convertir.
const json = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };

/** Enlace del código QR que exige ARCA en el comprobante impreso. */
function enlaceQr(c) {
  if (!c.cae) return null;
  const datos = {
    ver: 1, fecha: c.fecha, cuit: Number(json(c.emisor)?.cuit), ptoVta: c.puntoVenta, tipoCmp: c.tipo, nroCmp: c.numero,
    importe: Number(c.importeTotal), moneda: 'PES', ctz: 1, tipoDocRec: c.docTipo, nroDocRec: Number(c.docNro) || 0,
    tipoCodAut: 'E', codAut: Number(c.cae)
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString('base64')}`;
}

function publico(c, extra = {}) {
  const crudo = c.toJSON ? c.toJSON() : c;
  const p = { ...crudo, items: json(crudo.items) || [], emisor: json(crudo.emisor) || {} };
  return {
    id: p.id, ventaId: p.ventaId, tipo: p.tipo, letra: p.letra, esNotaCredito: p.esNotaCredito,
    nombre: `${p.esNotaCredito ? 'Nota de crédito' : 'Factura'} ${p.letra}`,
    numero: numeroCompleto(p), fecha: p.fecha, ambiente: p.ambiente, estado: p.estado,
    docTipo: p.docTipo, docNro: p.docNro, receptorNombre: p.receptorNombre, receptorDomicilio: p.receptorDomicilio,
    receptorCondicionIva: p.receptorCondicionIva,
    importeNeto: Number(p.importeNeto), importeIva: Number(p.importeIva), importeTotal: Number(p.importeTotal),
    alicuotaIva: p.alicuotaIva === null ? null : Number(p.alicuotaIva),
    items: p.items, cae: p.cae, caeVencimiento: p.caeVencimiento, observaciones: p.observaciones,
    emisor: p.emisor, comprobanteAsociadoId: p.comprobanteAsociadoId, qr: enlaceQr(p), ...extra
  };
}

async function listar(tenant, { limite = 50 } = {}) {
  const filas = await ComprobanteFiscal.findAll({ where: { forrajeriaId: tenant, estado: 'autorizado' }, order: [['id', 'DESC']], limit: Math.min(200, Math.max(1, Number(limite) || 50)) });
  const anuladas = new Set(filas.filter(f => f.esNotaCredito).map(f => f.comprobanteAsociadoId));
  return filas.map(f => publico(f, { anulada: anuladas.has(f.id) }));
}

async function detalle(tenant, id) {
  const c = await ComprobanteFiscal.findOne({ where: { id: Number(id) || 0, forrajeriaId: tenant } });
  if (!c) throw error('Comprobante no encontrado.', 404);
  const nota = c.esNotaCredito ? null : await ComprobanteFiscal.findOne({ where: { forrajeriaId: tenant, comprobanteAsociadoId: c.id, esNotaCredito: true, estado: 'autorizado' } });
  const original = c.comprobanteAsociadoId ? await ComprobanteFiscal.findOne({ where: { id: c.comprobanteAsociadoId, forrajeriaId: tenant } }) : null;
  return publico(c, { anulada: !!nota, notaCreditoId: nota?.id || null, asociado: original ? { nombre: `Factura ${original.letra}`, numero: numeroCompleto(original) } : null });
}

/** Para la lista de ventas: qué ventas ya tienen factura vigente. */
async function deVentas(tenant, ids = []) {
  const limpios = [...new Set(ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))].slice(0, 200);
  if (!limpios.length) return {};
  const filas = await ComprobanteFiscal.findAll({ where: { forrajeriaId: tenant, ventaId: { [Op.in]: limpios }, estado: 'autorizado' }, order: [['id', 'ASC']] });
  const anuladas = new Set(filas.filter(f => f.esNotaCredito).map(f => f.comprobanteAsociadoId));
  const salida = {};
  for (const f of filas) {
    if (f.esNotaCredito) continue;
    if (anuladas.has(f.id)) { if (!salida[f.ventaId]) salida[f.ventaId] = null; continue; }
    salida[f.ventaId] = { id: f.id, nombre: `Factura ${f.letra}`, numero: numeroCompleto(f) };
  }
  return salida;
}

module.exports = {
  obtener, guardarDatos, generarPedido, cargarCertificado, probar, activar, desactivar,
  facturarVenta, anular, listar, detalle, deVentas, cuitValido, enlaceQr, LETRA
};
