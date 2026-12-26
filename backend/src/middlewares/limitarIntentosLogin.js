/**
 * Freno a los intentos de adivinar contraseñas en el login.
 *
 * - Mismo usuario desde la misma conexión: 5 intentos fallidos → bloqueado 15 minutos.
 * - Misma conexión (IP), cualquier usuario: 20 intentos fallidos → bloqueada 15 minutos.
 *   (Cubre a quien prueba muchos usuarios distintos; alcanza para varios empleados detrás del mismo wifi.)
 * - Un ingreso correcto borra los fallidos de ese usuario en esa conexión.
 *
 * Bloquear por usuario + conexión (y no solo por usuario) evita que un tercero deje afuera
 * al dueño real escribiendo mal su contraseña a propósito desde otro lado.
 *
 * Los contadores viven en memoria: el sistema corre en un solo proceso (pm2 fork, 1 instancia).
 * Si se reinicia, los contadores arrancan de cero, lo cual es aceptable.
 */

const VENTANA_MS = 15 * 60 * 1000;
const MAX_POR_USUARIO = Number(process.env.LOGIN_MAX_INTENTOS_USUARIO) || 5;
const MAX_POR_IP = Number(process.env.LOGIN_MAX_INTENTOS_IP) || 20;
// Tope de memoria: si alguien manda miles de usuarios inventados, se descartan los registros más viejos.
const MAX_REGISTROS = 20000;

const registros = new Map(); // clave → { intentos, expira }

function ipDe(req) {
  const directa = String(req.socket?.remoteAddress || '');
  // Detrás de nginx (en el mismo servidor) la IP real llega en X-Real-IP, que nginx pisa siempre.
  // Solo se le cree si el pedido viene de adentro del servidor; si no, cualquiera podría inventarla.
  const local = directa === '127.0.0.1' || directa === '::1' || directa === '::ffff:127.0.0.1';
  const real = local ? String(req.headers['x-real-ip'] || '').trim() : '';
  return (real || directa || 'desconocida').slice(0, 64);
}

function vigente(clave, ahora) {
  const r = registros.get(clave);
  if (!r) return null;
  if (ahora >= r.expira) { registros.delete(clave); return null; }
  return r;
}

function sumar(clave, maximo, ahora) {
  let r = vigente(clave, ahora);
  if (!r) {
    if (registros.size >= MAX_REGISTROS) registros.delete(registros.keys().next().value);
    r = { intentos: 0, expira: ahora + VENTANA_MS };
    registros.set(clave, r);
  }
  r.intentos += 1;
  // Al llegar al máximo, el bloqueo dura la ventana completa desde ese momento.
  if (r.intentos >= maximo) r.expira = ahora + VENTANA_MS;
}

function minutosRestantes(r, ahora) {
  return Math.max(1, Math.ceil((r.expira - ahora) / 60000));
}

function limitarIntentosLogin(req, res, next) {
  const ahora = Date.now();
  const ip = ipDe(req);
  const usuario = String(req.body?.usuario || '').trim().toLowerCase().slice(0, 100);
  const claveIp = `ip:${ip}`;
  const claveUsuario = `u:${usuario}|${ip}`;

  const porIp = vigente(claveIp, ahora);
  const porUsuario = vigente(claveUsuario, ahora);
  const bloqueo = (porUsuario && porUsuario.intentos >= MAX_POR_USUARIO && porUsuario)
    || (porIp && porIp.intentos >= MAX_POR_IP && porIp);
  if (bloqueo) {
    const minutos = minutosRestantes(bloqueo, ahora);
    res.set('Retry-After', String(minutos * 60));
    return res.status(429).json({
      ok: false,
      codigo: 'DEMASIADOS_INTENTOS',
      mensaje: `Demasiados intentos fallidos. Por seguridad, esperá ${minutos} minuto${minutos === 1 ? '' : 's'} y volvé a probar.`
    });
  }

  // El intento se cuenta al entrar (no al terminar), así una ráfaga de pedidos simultáneos
  // tampoco puede pasar el límite. Si resulta correcto, se descuenta.
  sumar(claveIp, MAX_POR_IP, ahora);
  if (usuario) sumar(claveUsuario, MAX_POR_USUARIO, ahora);

  res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      registros.delete(claveUsuario);
      const r = registros.get(claveIp);
      if (r && r.intentos < MAX_POR_IP) r.intentos = Math.max(0, r.intentos - 1);
    } else if (res.statusCode === 400) {
      // Formulario incompleto (sin usuario o sin contraseña): no es un intento de adivinar.
      const r = registros.get(claveIp);
      if (r && r.intentos < MAX_POR_IP) r.intentos = Math.max(0, r.intentos - 1);
      const u = registros.get(claveUsuario);
      if (u && u.intentos < MAX_POR_USUARIO) u.intentos = Math.max(0, u.intentos - 1);
    }
  });

  next();
}

// Limpieza periódica de registros vencidos (no mantiene vivo el proceso).
setInterval(() => {
  const ahora = Date.now();
  for (const [clave, r] of registros) if (ahora >= r.expira) registros.delete(clave);
}, 10 * 60 * 1000).unref();

limitarIntentosLogin._registros = registros; // solo para pruebas
module.exports = limitarIntentosLogin;
