import { apiFetch } from './api';

// Datos para cobrar por transferencia y estado de Mercado Pago del comercio.
// Se guarda una copia en el dispositivo para mostrar el alias aunque no haya internet.

function negocio() {
  try { return JSON.parse(localStorage.getItem('saas_usuario') || 'null')?.forrajeriaId || 'x'; } catch { return 'x'; }
}
const leer = (clave, defecto) => { try { return JSON.parse(localStorage.getItem(clave)) ?? defecto; } catch { return defecto; } };
const escribir = (clave, valor) => { try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ } };

export async function datosTransferencia() {
  const clave = `cobros.transferencia.${negocio()}`;
  try {
    const r = await apiFetch('/cobros-mp/transferencia');
    escribir(clave, r.datos);
    return r.datos;
  } catch {
    return leer(clave, { alias: '', cbu: '', titular: '', banco: '' });
  }
}

export async function guardarDatosTransferencia(datos) {
  const r = await apiFetch('/cobros-mp/transferencia', { method: 'PUT', body: JSON.stringify(datos) });
  escribir(`cobros.transferencia.${negocio()}`, r.datos);
  return r;
}

export async function estadoMercadoPago() {
  try { return await apiFetch('/cobros-mp/estado'); } catch { return { habilitado: false, vinculado: false }; }
}

// Transferencias ya usadas para una venta: no se reconoce dos veces el mismo pago.
const CLAVE_USADAS = () => `cobros.usadas.${negocio()}`;
export const transferenciasUsadas = () => leer(CLAVE_USADAS(), []);
export function marcarTransferenciaUsada(id) {
  escribir(CLAVE_USADAS(), [String(id), ...transferenciasUsadas().filter(x => x !== String(id))].slice(0, 300));
}

export const cargarQR = () => import('qrcode').then(m => m.default);
