// Mercado Pago de cada comercio: vincular la cuenta (OAuth, con QR desde el celular),
// cobrar con QR dinámico y detectar transferencias recibidas.
// Es independiente de mercadoPagoService.js (la suscripción del sistema usa la cuenta del dueño del SaaS).
//
// Variables de entorno:
//   MP_CLIENT_ID, MP_CLIENT_SECRET  → aplicación registrada en Mercado Pago Developers (una sola vez).
//   MP_URL_PUBLICA                  → dirección pública con https del sistema (si falta, se usa APP_URL).
//   MP_CIFRADO_CLAVE                → 32 bytes en base64 para cifrar las credenciales (recomendado).
const crypto = require('crypto');
const MercadoPagoCuenta = require('../models/MercadoPagoCuenta');
const { Forrajeria } = require('../models');

const API = 'https://api.mercadopago.com';
const AUTORIZACION = 'https://auth.mercadopago.com/authorization';
const MINUTOS_VINCULO = 10;
const DIAS_RENOVAR = 7;

const errorCon = (mensaje, status = 400) => Object.assign(new Error(mensaje), { status });

// ---------- Configuración ----------
const urlPublica = () => String(process.env.MP_URL_PUBLICA || process.env.APP_URL || '').replace(/\/+$/, '');
const habilitado = () => !!(process.env.MP_CLIENT_ID && process.env.MP_CLIENT_SECRET && urlPublica());
const redirectUri = () => `${urlPublica()}/api/cobros-mp/oauth/callback`;

// ---------- Cifrado de credenciales (AES-256-GCM) ----------
function clave() {
  if (process.env.MP_CIFRADO_CLAVE) {
    const b = Buffer.from(process.env.MP_CIFRADO_CLAVE, 'base64');
    if (b.length !== 32) throw errorCon('MP_CIFRADO_CLAVE debe tener 32 bytes en base64.', 500);
    return b;
  }
  return crypto.createHash('sha256')
    .update(`cuenta-clara-mp:${process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!'}`)
    .digest();
}
function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave(), iv);
  const datos = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), datos.toString('base64')].join(':');
}
function descifrar(valor) {
  const [v, iv, tag, datos] = String(valor || '').split(':');
  if (v !== 'v1') throw errorCon('Credencial de Mercado Pago ilegible. Volvé a vincular la cuenta.', 409);
  const d = crypto.createDecipheriv('aes-256-gcm', clave(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]).toString('utf8');
}

// ---------- Llamadas a Mercado Pago ----------
async function llamar(token, ruta, { method = 'GET', body, idempotencia } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (idempotencia) headers['X-Idempotency-Key'] = idempotencia;
  const r = await fetch(`${API}${ruta}`, { method, headers, signal: AbortSignal.timeout(15000), ...(body ? { body: JSON.stringify(body) } : {}) });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detalle = datos.message || datos.error_description || datos.error || (Array.isArray(datos.errors) && datos.errors[0]?.message) || `error ${r.status}`;
    throw Object.assign(new Error(`Mercado Pago: ${detalle}`), { status: r.status >= 500 ? 502 : 400, mp: datos, mpStatus: r.status });
  }
  return datos;
}

const pedirToken = cuerpo => llamar(null, '/oauth/token', {
  method: 'POST',
  body: { client_id: process.env.MP_CLIENT_ID, client_secret: process.env.MP_CLIENT_SECRET, ...cuerpo }
});

// ---------- Vinculación con QR ----------
// Sesiones cortas en memoria: si el servidor se reinicia durante los 10 minutos, se genera otro QR.
const sesiones = new Map();
function limpiarSesiones() {
  const ahora = Date.now();
  for (const [k, s] of sesiones) if (s.vence < ahora - 3600000) sesiones.delete(k);
}

function crearVinculo(tenant) {
  if (!habilitado()) throw errorCon('La conexión con Mercado Pago todavía no está habilitada en el sistema.', 503);
  limpiarSesiones();
  const state = crypto.randomBytes(24).toString('base64url');
  const vence = Date.now() + MINUTOS_VINCULO * 60000;
  sesiones.set(state, { tenant: Number(tenant), vence, estado: 'pendiente', mensaje: '' });
  return { id: state, url: `${urlPublica()}/api/cobros-mp/oauth/inicio?s=${state}`, vence: new Date(vence).toISOString() };
}

function sesionValida(state) {
  const s = sesiones.get(String(state || ''));
  if (!s) throw errorCon('El código QR no es válido. Generá uno nuevo desde la computadora.');
  if (s.vence < Date.now()) throw errorCon('El código QR venció. Generá uno nuevo desde la computadora.');
  return s;
}

function urlAutorizacion(state) {
  const s = sesionValida(state);
  if (s.estado !== 'pendiente') throw errorCon('Este código QR ya se usó. Generá uno nuevo desde la computadora.');
  const p = new URLSearchParams({ client_id: process.env.MP_CLIENT_ID, response_type: 'code', platform_id: 'mp', state, redirect_uri: redirectUri() });
  return `${AUTORIZACION}?${p}`;
}

function estadoVinculo(tenant, state) {
  const s = sesiones.get(String(state || ''));
  if (!s || s.tenant !== Number(tenant)) throw errorCon('Vinculación no encontrada.', 404);
  return { estado: s.vence < Date.now() && s.estado === 'pendiente' ? 'vencido' : s.estado, mensaje: s.mensaje };
}

async function completarVinculo(state, code) {
  const s = sesionValida(state);
  if (s.estado !== 'pendiente') throw errorCon('Este código QR ya se usó.');
  s.estado = 'procesando';
  try {
    const t = await pedirToken({ grant_type: 'authorization_code', code: String(code || ''), redirect_uri: redirectUri() });
    if (!t.access_token || !t.user_id) throw errorCon('Mercado Pago no devolvió las credenciales.');
    let nombre = '';
    try {
      const yo = await llamar(t.access_token, '/users/me');
      nombre = [yo.first_name, yo.last_name].filter(Boolean).join(' ') || yo.nickname || yo.email || '';
    } catch { /* el nombre es solo informativo */ }
    const anterior = await MercadoPagoCuenta.findOne({ where: { forrajeriaId: s.tenant } });
    const datos = {
      forrajeriaId: s.tenant,
      mpUserId: String(t.user_id),
      nombreCuenta: nombre.slice(0, 150) || null,
      accessTokenCifrado: cifrar(t.access_token),
      refreshTokenCifrado: t.refresh_token ? cifrar(t.refresh_token) : null,
      tokenVence: t.expires_in ? new Date(Date.now() + Number(t.expires_in) * 1000) : null
    };
    // Otra cuenta de Mercado Pago: la caja del QR se vuelve a crear en esa cuenta.
    if (anterior && anterior.mpUserId !== datos.mpUserId) Object.assign(datos, { storeId: null, posExternalId: null });
    if (anterior) await anterior.update(datos); else await MercadoPagoCuenta.create(datos);
    s.estado = 'conectado';
    s.mensaje = nombre || `cuenta ${t.user_id}`;
    return s.mensaje;
  } catch (e) {
    s.estado = 'error';
    s.mensaje = e.message;
    throw e;
  }
}

// ---------- Cuenta vinculada ----------
async function cuentaDe(tenant) {
  const c = await MercadoPagoCuenta.findOne({ where: { forrajeriaId: tenant } });
  if (!c) throw errorCon('Mercado Pago no está vinculado. Vinculalo desde "Cobros y Mercado Pago".', 409);
  return c;
}

async function tokenDe(cuenta) {
  const restante = cuenta.tokenVence ? new Date(cuenta.tokenVence).getTime() - Date.now() : Infinity;
  if (restante < DIAS_RENOVAR * 86400000 && cuenta.refreshTokenCifrado) {
    try {
      const t = await pedirToken({ grant_type: 'refresh_token', refresh_token: descifrar(cuenta.refreshTokenCifrado) });
      await cuenta.update({
        accessTokenCifrado: cifrar(t.access_token),
        refreshTokenCifrado: t.refresh_token ? cifrar(t.refresh_token) : cuenta.refreshTokenCifrado,
        tokenVence: t.expires_in ? new Date(Date.now() + Number(t.expires_in) * 1000) : null
      });
      return t.access_token;
    } catch (e) {
      if (restante <= 0) throw errorCon('La conexión con Mercado Pago venció. Volvé a vincular la cuenta.', 409);
    }
  }
  return descifrar(cuenta.accessTokenCifrado);
}

async function estado(tenant) {
  const c = await MercadoPagoCuenta.findOne({ where: { forrajeriaId: tenant } });
  let direccion = null;
  try { direccion = c?.direccion ? JSON.parse(c.direccion) : null; } catch { direccion = null; }
  return { habilitado: habilitado(), vinculado: !!c, nombreCuenta: c?.nombreCuenta || null, cajaLista: !!c?.posExternalId, direccion };
}

async function desvincular(tenant) {
  await MercadoPagoCuenta.destroy({ where: { forrajeriaId: tenant } });
}

// ---------- Sucursal y caja (obligatorias para el QR) ----------
const texto = (v, max) => String(v ?? '').trim().slice(0, max);

function validarDireccion(d = {}) {
  const dir = { calle: texto(d.calle, 80), numero: texto(d.numero, 10), ciudad: texto(d.ciudad, 80), provincia: texto(d.provincia, 60), referencia: texto(d.referencia, 100) };
  if (!dir.calle || !dir.numero || !dir.ciudad || !dir.provincia) throw errorCon('Completá calle, número, ciudad y provincia del local.');
  return dir;
}

// Mercado Pago exige latitud y longitud para crear la sucursal. No se pide la ubicación del
// navegador: se usa la capital de la provincia elegida (solo sirve para el mapa de la app de MP).
const COORDENADAS_PROVINCIA = {
  'buenos aires': [-34.9214, -57.9545], 'capital federal': [-34.6037, -58.3816], 'catamarca': [-28.4696, -65.7795],
  'chaco': [-27.4606, -58.9839], 'chubut': [-43.3002, -65.1023], 'cordoba': [-31.4201, -64.1888],
  'corrientes': [-27.4692, -58.8306], 'entre rios': [-31.7413, -60.5115], 'formosa': [-26.1775, -58.1781],
  'jujuy': [-24.1858, -65.2995], 'la pampa': [-36.6203, -64.2906], 'la rioja': [-29.4131, -66.8558],
  'mendoza': [-32.8895, -68.8458], 'misiones': [-27.3671, -55.8961], 'neuquen': [-38.9516, -68.0591],
  'rio negro': [-40.8135, -62.9967], 'salta': [-24.7821, -65.4232], 'san juan': [-31.5375, -68.5364],
  'san luis': [-33.2950, -66.3356], 'santa cruz': [-51.6230, -69.2168], 'santa fe': [-31.6107, -60.6973],
  'santiago del estero': [-27.7951, -64.2615], 'tierra del fuego': [-54.8019, -68.3030], 'tucuman': [-26.8083, -65.2176]
};
function coordenadasDe(provincia) {
  const clave = String(provincia || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const punto = COORDENADAS_PROVINCIA[clave];
  if (!punto) throw errorCon('Elegí la provincia del local de la lista para activar el QR.');
  return { latitude: punto[0], longitude: punto[1] };
}

// ---------- Ciudades oficiales ----------
// Mercado Pago solo acepta la ciudad (city_name) y la provincia (state_name) tal cual figuran en el
// listado público de ubicaciones de Mercado Libre. Ahí la provincia de Buenos Aires está partida en
// zonas, y en algunas provincias las "ciudades" son los departamentos (San Luis, Villa Mercedes → General Pedernera).
const UBICACIONES = 'https://api.mercadolibre.com/classified_locations';
const ZONAS_PROVINCIA = {
  'buenos aires': ['Bs.As. G.B.A. Norte', 'Bs.As. G.B.A. Oeste', 'Bs.As. G.B.A. Sur', 'Bs.As. Costa Atlántica', 'Buenos Aires Interior', 'Província de Buenos Aires']
};
const HORAS_CACHE_CIUDADES = 24;
const cacheUbicaciones = new Map(); // url → { datos, vence }
const normalizar = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\bgral\b\.?/g, 'general').replace(/[^a-z0-9]+/g, ' ').trim();

async function leerUbicacion(ruta) {
  const url = `${UBICACIONES}${ruta}`;
  const guardado = cacheUbicaciones.get(url);
  if (guardado && guardado.vence > Date.now()) return guardado.datos;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`ubicaciones ${r.status}`);
  const datos = await r.json();
  cacheUbicaciones.set(url, { datos, vence: Date.now() + HORAS_CACHE_CIUDADES * 3600000 });
  return datos;
}

/**
 * Ciudades oficiales de una provincia: [{ ciudad, zona }] (zona = state_name que espera Mercado Pago).
 * Devuelve null si el listado no se puede consultar (sin internet, servicio caído).
 */
async function ciudadesDe(provincia) {
  try {
    const pais = await leerUbicacion('/countries/AR');
    const clave = normalizar(provincia);
    const zonas = (ZONAS_PROVINCIA[clave] || [provincia]).map(normalizar);
    const estados = (pais.states || []).filter(s => zonas.includes(normalizar(s.name)));
    if (!estados.length) return null;
    const listas = await Promise.all(estados.map(s => leerUbicacion(`/states/${encodeURIComponent(s.id)}`)));
    const vistas = new Set();
    const ciudades = [];
    for (const estado of listas) {
      for (const c of estado.cities || []) {
        const k = normalizar(c.name);
        if (!k || vistas.has(k)) continue;
        vistas.add(k);
        ciudades.push({ ciudad: c.name, zona: estado.name });
      }
    }
    return ciudades.sort((a, b) => a.ciudad.localeCompare(b.ciudad, 'es'));
  } catch (e) {
    console.error('[MP] No se pudo leer el listado de ciudades:', e.message);
    return null;
  }
}

/** Nombre oficial de la ciudad y zona para Mercado Pago. Corrige mayúsculas, tildes y "Gral.". */
async function ubicacionOficial(dir) {
  const ciudades = await ciudadesDe(dir.provincia);
  // Sin listado: se manda como la escribieron, con mayúscula inicial en cada palabra.
  if (!ciudades) {
    const prolija = dir.ciudad.toLowerCase().replace(/(^|\s)\S/g, l => l.toUpperCase());
    return { ciudad: prolija, zona: dir.provincia };
  }
  const buscada = normalizar(dir.ciudad);
  const hallada = ciudades.find(c => normalizar(c.ciudad) === buscada);
  if (hallada) return hallada;
  const opciones = ciudades.map(c => c.ciudad);
  throw errorCon(`Mercado Pago no tiene "${dir.ciudad}" en su listado de ${dir.provincia}. Elegí una de la lista` +
    `${opciones.length <= 40 ? `: ${opciones.join(', ')}` : ''}. Si tu localidad no aparece, elegí el departamento o partido al que pertenece.`);
}

const esperar = ms => new Promise(r => setTimeout(r, ms));
// Recién creado el local, Mercado Pago tarda unos segundos en reconocerlo para crear la caja.
const localTodaviaNoListo = e => /external.?store.?id|store.*not.*found|does not refer/i.test(String(e?.message || ''));

async function asegurarCaja(tenant, cuenta = null) {
  cuenta = cuenta || await cuentaDe(tenant);
  if (cuenta.posExternalId) return cuenta;
  let dir;
  try { dir = JSON.parse(cuenta.direccion || 'null'); } catch { dir = null; }
  if (!dir) throw errorCon('Para cobrar con QR, cargá una vez la dirección del local en "Cobros y Mercado Pago".', 409);
  const token = await tokenDe(cuenta);
  const negocio = await Forrajeria.findByPk(tenant, { attributes: ['nombre'] });
  const storeExterno = `CC${tenant}SUC1`;
  const posExterno = `CC${tenant}CAJA1`;

  let storeId = cuenta.storeId;
  if (!storeId) {
    try {
      const store = await llamar(token, `/users/${encodeURIComponent(cuenta.mpUserId)}/stores`, {
        method: 'POST',
        body: {
          name: texto(negocio?.nombre || 'Mi local', 60),
          external_id: storeExterno,
          location: {
            street_number: dir.numero, street_name: dir.calle,
            city_name: dir.ciudadMp || dir.ciudad, state_name: dir.zonaMp || dir.provincia,
            reference: dir.referencia || dir.calle, ...coordenadasDe(dir.provincia)
          }
        }
      });
      storeId = String(store.id);
      // Se guarda enseguida: si la caja falla, el próximo intento no vuelve a crear el local.
      await cuenta.update({ storeId });
    } catch (e) {
      if (!e.mpStatus) throw e; // error propio (p. ej. provincia inválida): se muestra tal cual
      // Si ya existía (por un intento anterior), se busca.
      const busca = await llamar(token, `/users/${encodeURIComponent(cuenta.mpUserId)}/stores/search?external_id=${storeExterno}`).catch(() => null);
      storeId = busca?.results?.[0]?.id ? String(busca.results[0].id) : null;
      if (storeId) await cuenta.update({ storeId });
      if (!storeId) {
        console.error(`[MP] No se pudo crear la sucursal del comercio #${tenant}:`, e.message);
        throw errorCon(
          `Mercado Pago no aceptó la dirección del local. Revisá calle, número, ciudad y provincia y volvé a intentar. (Detalle de Mercado Pago: ${String(e.message).replace(/^Mercado Pago:\s*/, '')})`,
          e.status || 400
        );
      }
    }
  }

  const cuerpoCaja = { name: 'Caja Cuenta Clara', external_store_id: storeExterno, store_id: Number(storeId) || undefined, external_id: posExterno, fixed_amount: true };
  const crearCaja = async () => {
    try {
      await llamar(token, '/pos', { method: 'POST', body: cuerpoCaja, idempotencia: crypto.randomUUID() });
    } catch (e) {
      if (e.mpStatus !== 404) throw e;
      await llamar(token, '/v2/pos', { method: 'POST', body: cuerpoCaja, idempotencia: crypto.randomUUID() });
    }
  };
  // Hasta 4 intentos (≈ 15 s en total) mientras Mercado Pago termina de registrar el local nuevo.
  const ESPERAS_MS = [2000, 4000, 8000];
  for (let intento = 0; ; intento++) {
    try {
      await crearCaja();
      break;
    } catch (e) {
      const existe = await llamar(token, `/pos?external_id=${posExterno}`).catch(() => null);
      if (existe?.results?.length) break; // ya estaba creada (intento anterior)
      if (localTodaviaNoListo(e) && intento < ESPERAS_MS.length) { await esperar(ESPERAS_MS[intento]); continue; }
      if (localTodaviaNoListo(e)) {
        throw errorCon('Mercado Pago todavía está registrando tu local. Esperá un minuto y tocá "Guardar y activar QR" de nuevo (no hace falta cambiar nada).', 503);
      }
      throw e;
    }
  }
  await cuenta.update({ storeId, posExternalId: posExterno });
  return cuenta;
}

async function guardarDireccion(tenant, datos) {
  const dir = validarDireccion(datos);
  coordenadasDe(dir.provincia); // provincia de la lista (si no, avisa antes de llamar a Mercado Pago)
  const oficial = await ubicacionOficial(dir);
  dir.ciudad = oficial.ciudad; // "san luis" → "San Luis"
  dir.ciudadMp = oficial.ciudad;
  dir.zonaMp = oficial.zona;
  const cuenta = await cuentaDe(tenant);
  await cuenta.update({ direccion: JSON.stringify(dir), ...(cuenta.storeId ? {} : { posExternalId: null }) });
  await asegurarCaja(tenant, cuenta);
  return estado(tenant);
}

// ---------- Cobro con QR ----------
function montoValido(monto) {
  const n = Math.round(Number(String(monto).replace(',', '.')) * 100) / 100;
  if (!(n > 0) || n > 50000000) throw errorCon('Monto inválido.');
  return n;
}

const ESTADOS = { processed: 'aprobado', expired: 'vencido', canceled: 'cancelado', refunded: 'devuelto', failed: 'rechazado' };

async function crearCobroQR(tenant, monto) {
  const total = montoValido(monto);
  const cuenta = await asegurarCaja(tenant);
  const token = await tokenDe(cuenta);
  const orden = await llamar(token, '/v1/orders', {
    method: 'POST',
    idempotencia: crypto.randomUUID(),
    body: {
      type: 'qr',
      total_amount: total.toFixed(2),
      description: 'Compra en el local',
      external_reference: `CC-${tenant}-${crypto.randomUUID()}`.slice(0, 64),
      expiration_time: 'PT10M',
      config: { qr: { external_pos_id: cuenta.posExternalId, mode: 'dynamic' } },
      transactions: { payments: [{ amount: total.toFixed(2) }] }
    }
  });
  const qrData = orden.type_response?.qr_data || orden.qr_data;
  if (!orden.id || !qrData) throw errorCon('Mercado Pago no devolvió el código QR.', 502);
  return { id: String(orden.id), qrData, monto: total };
}

const idValido = id => { if (!/^[\w-]{1,80}$/.test(String(id || ''))) throw errorCon('Cobro inválido.'); return String(id); };

async function estadoCobro(tenant, id) {
  const cuenta = await cuentaDe(tenant);
  const orden = await llamar(await tokenDe(cuenta), `/v1/orders/${idValido(id)}`);
  return { id: String(orden.id), estado: ESTADOS[orden.status] || 'pendiente', detalle: orden.status_detail || orden.status };
}

async function cancelarCobro(tenant, id) {
  const cuenta = await cuentaDe(tenant);
  try {
    await llamar(await tokenDe(cuenta), `/v1/orders/${idValido(id)}/cancel`, { method: 'POST', idempotencia: crypto.randomUUID() });
  } catch (e) {
    // Si ya estaba pagada o vencida no se puede cancelar: se informa el estado real.
    return estadoCobro(tenant, id);
  }
  return { id: String(id), estado: 'cancelado' };
}

// ---------- Transferencias recibidas ----------
// Mercado Pago no documenta oficialmente este uso: se buscan cobros aprobados de la cuenta
// por monto exacto, a partir del momento en que se abrió la ventana de cobro.
async function buscarTransferencia(tenant, monto, desde, excluir = []) {
  const total = montoValido(monto);
  const inicio = new Date(desde);
  if (Number.isNaN(inicio.getTime()) || Date.now() - inicio.getTime() > 3 * 3600000) throw errorCon('Fecha de inicio inválida.');
  const cuenta = await cuentaDe(tenant);
  const consulta = new URLSearchParams({
    sort: 'date_created', criteria: 'desc', range: 'date_created',
    begin_date: new Date(inicio.getTime() - 60000).toISOString(), end_date: new Date(Date.now() + 60000).toISOString(),
    status: 'approved', limit: '50'
  });
  const r = await llamar(await tokenDe(cuenta), `/v1/payments/search?${consulta}`);
  const usados = new Set((excluir || []).map(String));
  const centavos = Math.round(total * 100);
  const pago = (r.results || []).find(p =>
    Math.round(Number(p.transaction_amount) * 100) === centavos &&
    !usados.has(String(p.id)) &&
    new Date(p.date_approved || p.date_created).getTime() >= inicio.getTime() - 5000
  );
  if (!pago) return { llego: false };
  const pagador = [pago.payer?.first_name, pago.payer?.last_name].filter(Boolean).join(' ') ||
    pago.transaction_details?.bank_info?.payer?.long_name || '';
  return { llego: true, id: String(pago.id), monto: Number(pago.transaction_amount), fecha: pago.date_approved || pago.date_created, pagador: pagador.slice(0, 120) };
}

module.exports = {
  habilitado, redirectUri, crearVinculo, urlAutorizacion, estadoVinculo, completarVinculo,
  estado, desvincular, guardarDireccion, ciudadesDe, crearCobroQR, estadoCobro, cancelarCobro, buscarTransferencia,
  // para pruebas
  _cifrar: cifrar, _descifrar: descifrar, _coordenadasDe: coordenadasDe, _ubicacionOficial: ubicacionOficial, _localTodaviaNoListo: localTodaviaNoListo, _asegurarCaja: asegurarCaja
};
