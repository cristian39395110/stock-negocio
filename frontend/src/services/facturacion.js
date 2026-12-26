// Factura electrónica (ARCA): llamadas al servidor y estado de la configuración del comercio.
import { useEffect, useState } from 'react';
import { apiFetch } from './api';

let cache = null; // { valor, hora }
const oyentes = new Set();

export async function cargarConfiguracion({ forzar = false } = {}) {
  if (!forzar && cache && Date.now() - cache.hora < 60000) return cache.valor;
  const r = await apiFetch('/facturacion/configuracion');
  cache = { valor: r.config, hora: Date.now() };
  oyentes.forEach(fn => fn(r.config));
  return r.config;
}

export function guardarEnCache(config) {
  cache = { valor: config, hora: Date.now() };
  oyentes.forEach(fn => fn(config));
}

/** Configuración fiscal del comercio ({ activa, ... }) o null mientras carga / si falla. */
export function useFacturacion() {
  const [config, setConfig] = useState(cache?.valor || null);
  useEffect(() => {
    oyentes.add(setConfig);
    if (navigator.onLine) cargarConfiguracion().then(setConfig).catch(() => {});
    return () => oyentes.delete(setConfig);
  }, []);
  return config;
}

export const facturar = (ventaId, receptor) =>
  apiFetch(`/facturacion/ventas/${ventaId}/facturar`, { method: 'POST', body: JSON.stringify({ receptor }) });
export const anularComprobante = id => apiFetch(`/facturacion/comprobantes/${id}/anular`, { method: 'POST' });
export const verComprobante = id => apiFetch(`/facturacion/comprobantes/${id}`).then(r => r.comprobante);
export const facturasDeVentas = ids => apiFetch(`/facturacion/ventas?ids=${ids.join(',')}`).then(r => r.facturas || {});

export const CONDICIONES = {
  monotributo: 'Monotributista',
  responsable_inscripto: 'Responsable inscripto'
};
export const CONDICIONES_CLIENTE = [
  ['responsable_inscripto', 'Responsable inscripto'],
  ['monotributo', 'Monotributista'],
  ['exento', 'Exento'],
  ['consumidor_final', 'Consumidor final']
];
const CONDICION_POR_CODIGO = { 1: 'Responsable inscripto', 4: 'Exento', 5: 'Consumidor final', 6: 'Monotributista' };
export const condicionCliente = codigo => CONDICION_POR_CODIGO[codigo] || 'Consumidor final';
export const documentoCliente = (tipo, nro) => (tipo === 80 ? `CUIT ${nro}` : tipo === 96 ? `DNI ${nro}` : 'Consumidor final');
