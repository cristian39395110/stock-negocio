import {apiFetch} from './api';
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

export function guardarVentaOffline(usuario, venta) {
  const permiso = leerPermiso(usuario);
  if (!permiso || permiso.usuarioId!==usuario.id || permiso.tenant!==usuario.forrajeriaId) throw new Error('Conectate y autorizá las ventas offline antes de continuar.');
  const ahora = horaServidor(permiso);
  // Un reloj atrasado a mano permitiría fechar ventas fuera del permiso.
  if (ahora < Number(permiso.ultimaHora || 0) - RETROCESO_PERMITIDO) throw new Error('La hora de esta computadora retrocedió. Corregila o conectate para seguir vendiendo.');
  if (ahora < new Date(permiso.emitidoEl).getTime() || ahora >= new Date(permiso.validoHasta).getTime()) throw new Error('La autorización offline venció. Conectate para renovarla.');
  const item={tokenOffline:permiso.tokenOffline,venta:{...venta,cajaId:permiso.cajaId,offlineUuid:uuidVenta(),fechaOffline:new Date(ahora).toISOString()}};
  localStorage.setItem(key(usuario),JSON.stringify([...pendientes(usuario),item]));
  localStorage.setItem(clavePermiso(usuario), JSON.stringify({...permiso, ultimaHora: Math.max(ahora, Number(permiso.ultimaHora || 0))}));
  return item;
}

export async function sincronizarPendientes(usuario) {
  const items=pendientes(usuario);let count=0;
  for(const item of items) {
    const res=await apiFetch('/ventas/sincronizar-offline',{method:'POST',body:JSON.stringify({tokenOffline:item.tokenOffline,ventas:[item.venta]})});
    const result=res.resultados?.[0];
    if(!['sincronizado','ya_existia'].includes(result?.status)) throw new Error(result?.mensaje||'No se pudo sincronizar una venta. Se conserva en este dispositivo.');
    localStorage.setItem(key(usuario),JSON.stringify(pendientes(usuario).filter(p=>p.venta.offlineUuid!==item.venta.offlineUuid)));
    count++;
  }
  return count;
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
