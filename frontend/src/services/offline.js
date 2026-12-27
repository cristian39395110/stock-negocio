import {apiFetch} from './api';
import {recordarCaja} from './cajaActual';
export function uuidVenta() {
  if(crypto.randomUUID)return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
const key = usuario => `ventas_offline_${usuario.forrajeriaId}_${usuario.id}`;
const clavePermiso = usuario => `permiso_offline_${usuario.forrajeriaId}_${usuario.id}`;
const claveCatalogo = usuario => `catalogo_offline_${usuario.forrajeriaId}`;
// Tolerancia ante pequeños ajustes del reloj de la computadora (sincronización automática).
const RETROCESO_PERMITIDO = 5 * 60000;

export const pendientes = usuario => {try{return JSON.parse(localStorage.getItem(key(usuario))||'[]');}catch{throw new Error('La cola de ventas está dañada. Conservá los datos locales y contactá a soporte.');}};

function leerPermiso(usuario) {
  try { return JSON.parse(localStorage.getItem(clavePermiso(usuario)) || 'null'); }
  catch { return null; }
}

// Hora estimada del servidor: reloj local corregido por la diferencia medida al emitir el permiso.
const horaServidor = permiso => Date.now() + Number(permiso.desfase || 0);

/** Permiso offline vigente de este usuario y negocio, o null. Sobrevive a recargas y reinicios. */
export function permisoVigente(usuario) {
  if (!usuario) return null;
  const permiso = leerPermiso(usuario);
  if (!permiso || permiso.usuarioId !== usuario.id || permiso.tenant !== usuario.forrajeriaId) return null;
  const ahora = horaServidor(permiso);
  if (ahora < new Date(permiso.emitidoEl).getTime() || ahora >= new Date(permiso.validoHasta).getTime()) return null;
  return permiso;
}

/** Pide al servidor la autorización para vender sin internet (requiere caja abierta). */
export async function autorizarOffline(usuario) {
  const actual = await apiFetch('/cajas/actual');
  recordarCaja(usuario, actual.caja);
  if (!actual.caja) throw new Error('Primero tenés que abrir la caja para registrar ventas');
  const res = await apiFetch('/auth/licencia-offline');
  const permiso = {
    ...res.autorizacion,
    validoHasta: new Date(res.autorizacion.validoHasta).toISOString(),
    cajaId: actual.caja.id,
    usuarioId: usuario.id,
    tenant: usuario.forrajeriaId,
    desfase: new Date(res.autorizacion.emitidoEl).getTime() - Date.now(),
    ultimaHora: new Date(res.autorizacion.emitidoEl).getTime()
  };
  localStorage.setItem(clavePermiso(usuario), JSON.stringify(permiso));
  return permiso.validoHasta;
}

// Permiso para anotar sin internet (ventas, fiados y extensiones de plazo). Vence, como máximo,
// a las 48 h del vencimiento del sistema: pasado eso no se anota nada aunque se corte internet.
function permisoParaAnotar(usuario) {
  const permiso = leerPermiso(usuario);
  if (!permiso || permiso.usuarioId!==usuario.id || permiso.tenant!==usuario.forrajeriaId) throw new Error('Conectate y autorizá las ventas offline antes de continuar.');
  const ahora = horaServidor(permiso);
  // Un reloj atrasado a mano permitiría fechar ventas fuera del permiso.
  if (ahora < Number(permiso.ultimaHora || 0) - RETROCESO_PERMITIDO) throw new Error('La hora de esta computadora retrocedió. Corregila o conectate para seguir vendiendo.');
  if (ahora < new Date(permiso.emitidoEl).getTime() || ahora >= new Date(permiso.validoHasta).getTime()) throw new Error('La autorización offline venció. Conectate para renovarla.');
  return { permiso, ahora };
}
function marcarHora(usuario, permiso, ahora) {
  localStorage.setItem(clavePermiso(usuario), JSON.stringify({...permiso, ultimaHora: Math.max(ahora, Number(permiso.ultimaHora || 0))}));
}

export function guardarVentaOffline(usuario, venta) {
  const { permiso, ahora } = permisoParaAnotar(usuario);
  const item={tokenOffline:permiso.tokenOffline,venta:{...venta,cajaId:permiso.cajaId,offlineUuid:uuidVenta(),fechaOffline:new Date(ahora).toISOString()}};
  localStorage.setItem(key(usuario),JSON.stringify([...pendientes(usuario),item]));
  marcarHora(usuario, permiso, ahora);
  return item;
}

/** Extensiones de plazo de fiado hechas sin internet (se suben antes que las ventas). */
const clavePlazos = usuario => `plazos_offline_${usuario.forrajeriaId}_${usuario.id}`;
export const plazosPendientes = usuario => { try { return JSON.parse(localStorage.getItem(clavePlazos(usuario)) || '[]'); } catch { return []; } };
export function guardarPlazoOffline(usuario, { clienteId, fecha, motivo }) {
  const { permiso, ahora } = permisoParaAnotar(usuario);
  const d = new Date(ahora), hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || '')) || fecha < hoy) throw new Error('Elegí una nueva fecha de pago de hoy en adelante.');
  const item = { tokenOffline: permiso.tokenOffline, plazo: { offlineUuid: uuidVenta(), clienteId, fecha, motivo: String(motivo || '').trim().slice(0, 200), fechaOffline: d.toISOString() } };
  localStorage.setItem(clavePlazos(usuario), JSON.stringify([...plazosPendientes(usuario), item]));
  marcarHora(usuario, permiso, ahora);
  // La copia local de clientes queda con la nueva fecha: ya se le puede fiar sin conexión.
  const copia = clientesFiadoGuardados(usuario);
  if (copia) {
    copia.clientes = copia.clientes.map(c => c.id === clienteId ? { ...c, fechaLimitePago: fecha, vencido: false } : c);
    try { localStorage.setItem(claveFiados(usuario), JSON.stringify(copia)); } catch { /* sin espacio */ }
  }
  return item;
}

export const hayPendientes = usuario => { try { return pendientes(usuario).length + plazosPendientes(usuario).length > 0; } catch { return true; } };

// Una sola sincronización a la vez (la automática y el botón comparten la misma).
let sincronizando = null;
export function sincronizarPendientes(usuario) {
  if (!sincronizando) sincronizando = subirPendientes(usuario).finally(() => { sincronizando = null; });
  return sincronizando;
}
async function subirPendientes(usuario) {
  // 1) Extensiones de plazo: así los fiados hechos sin internet entran con el plazo ya extendido.
  const rechazados = [];
  for (const item of plazosPendientes(usuario)) {
    const res = await apiFetch('/fiados/sincronizar-plazos', { method: 'POST', body: JSON.stringify({ tokenOffline: item.tokenOffline, plazos: [item.plazo] }) });
    const r = res.resultados?.[0];
    if (r?.status === 'error') rechazados.push(r.mensaje);
    else if (!['sincronizado', 'ya_existia', 'sin_cambios'].includes(r?.status)) throw new Error('No se pudo subir una extensión de plazo. Se conserva en este dispositivo.');
    localStorage.setItem(clavePlazos(usuario), JSON.stringify(plazosPendientes(usuario).filter(p => p.plazo.offlineUuid !== item.plazo.offlineUuid)));
  }
  // 2) Ventas (y fiados) hechas sin internet.
  const items=pendientes(usuario);let count=0;
  for(const item of items) {
    const res=await apiFetch('/ventas/sincronizar-offline',{method:'POST',body:JSON.stringify({tokenOffline:item.tokenOffline,ventas:[item.venta]})});
    const result=res.resultados?.[0];
    if(!['sincronizado','ya_existia'].includes(result?.status)) throw new Error(result?.mensaje||'No se pudo sincronizar una venta. Se conserva en este dispositivo.');
    localStorage.setItem(key(usuario),JSON.stringify(pendientes(usuario).filter(p=>p.venta.offlineUuid!==item.venta.offlineUuid)));
    count++;
  }
  if (rechazados.length) throw new Error(`Se subieron ${count} ventas, pero no se aceptó una extensión de plazo: ${rechazados.join(' / ')}`);
  return count;
}

/**
 * Sincronización automática: apenas vuelve internet (y cada minuto, por si quedó algo) sube lo anotado sin conexión.
 * Avisa con eventos de la ventana: "cuentaclara:sincronizado" (detalle: cantidad de ventas) o "cuentaclara:sincronizacion-error".
 */
export function iniciarSincronizacionAutomatica(usuario) {
  if (!usuario) return () => {};
  let activo = true;
  const intentar = async () => {
    if (!activo || !navigator.onLine || !hayPendientes(usuario)) return;
    try {
      const n = await sincronizarPendientes(usuario);
      window.dispatchEvent(new CustomEvent('cuentaclara:sincronizado', { detail: n }));
    } catch (e) {
      window.dispatchEvent(new CustomEvent('cuentaclara:sincronizacion-error', { detail: e.message }));
    }
  };
  const alVolver = () => setTimeout(intentar, 1500);
  window.addEventListener('online', alVolver);
  const reloj = setInterval(intentar, 60000);
  intentar();
  return () => { activo = false; window.removeEventListener('online', alVolver); clearInterval(reloj); };
}

/** Copia local de los clientes de fiado (deuda, tope y fecha de pago) para poder fiar sin internet. */
const claveFiados = usuario => `fiados_offline_${usuario.forrajeriaId}`;
export function guardarClientesFiado(usuario, datos) {
  if (!usuario || !Array.isArray(datos?.clientes)) return;
  try {
    localStorage.setItem(claveFiados(usuario), JSON.stringify({ guardadoEl: new Date().toISOString(), clientes: datos.clientes }));
  } catch { /* sin espacio: se fía solo con internet */ }
}
export function clientesFiadoGuardados(usuario) {
  if (!usuario) return null;
  try { return JSON.parse(localStorage.getItem(claveFiados(usuario)) || 'null'); }
  catch { return null; }
}
export async function actualizarClientesFiado(usuario) {
  const r = await apiFetch('/fiados');
  guardarClientesFiado(usuario, r);
  return r;
}
/** Después de fiar sin internet: suma la compra a la deuda guardada (para la próxima venta sin conexión). */
export function sumarFiadoLocal(usuario, clienteId, monto) {
  const copia = clientesFiadoGuardados(usuario);
  if (!copia) return;
  copia.clientes = copia.clientes.map(c => {
    if (c.id !== clienteId) return c;
    const deuda = Number(c.deuda || 0) + Number(monto || 0);
    const limite = c.limite === null ? null : Number(c.limite);
    return { ...c, deuda: deuda.toFixed(2), superaLimite: limite !== null && deuda > limite, disponible: limite === null ? null : Math.max(0, limite - deuda).toFixed(2) };
  });
  try { localStorage.setItem(claveFiados(usuario), JSON.stringify(copia)); } catch { /* sin espacio */ }
}

/** Copia local del catálogo para vender sin internet (solo lo necesario para vender). */
export function guardarCatalogo(usuario, productos) {
  if (!usuario || !Array.isArray(productos)) return;
  try {
    localStorage.setItem(claveCatalogo(usuario), JSON.stringify({ guardadoEl: new Date().toISOString(), productos }));
  } catch {
    // Sin espacio en el dispositivo: se sigue vendiendo con el catálogo en memoria.
  }
}

export function catalogoGuardado(usuario) {
  if (!usuario) return null;
  try { return JSON.parse(localStorage.getItem(claveCatalogo(usuario)) || 'null'); }
  catch { return null; }
}
