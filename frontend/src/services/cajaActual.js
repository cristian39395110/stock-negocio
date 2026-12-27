import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';

/**
 * Estado de la caja del negocio, para mostrarlo fuera de la pantalla Caja:
 *  undefined = todavía no se sabe · null = cerrada · { id, fechaApertura } = abierta.
 * Se guarda lo último que dijo el servidor, para poder mostrarlo también sin internet.
 */
const clave = usuario => `caja_offline_${usuario.forrajeriaId}_${usuario.id}`;

export function recordarCaja(usuario, caja) {
  if (!usuario || caja === undefined) return;
  try { localStorage.setItem(clave(usuario), JSON.stringify(caja ? { id: caja.id, fechaApertura: caja.fechaApertura } : null)); }
  catch { /* sin espacio: se consulta de nuevo con internet */ }
}

export function ultimaCaja(usuario) {
  try {
    const guardada = usuario && localStorage.getItem(clave(usuario));
    return guardada ? JSON.parse(guardada) : undefined;
  } catch { return undefined; }
}

const HORAS_CAJA_VIEJA = 24;
/** Más de 24 h abierta: conviene rendirla y cerrarla (solo es un aviso, no bloquea nada). */
export const cajaVieja = (caja, ahora = Date.now()) =>
  !!caja?.fechaApertura && Number(ahora) - new Date(caja.fechaApertura).getTime() > HORAS_CAJA_VIEJA * 3600000;

export function useCajaActual(usuario, online) {
  const [caja, setCaja] = useState(() => (navigator.onLine ? undefined : ultimaCaja(usuario)));

  const actualizar = useCallback(async () => {
    if (!usuario) return;
    if (!navigator.onLine) { setCaja(actual => (actual === undefined ? ultimaCaja(usuario) : actual)); return; }
    try {
      const r = await apiFetch('/cajas/actual');
      if (r.caja === undefined) return;
      recordarCaja(usuario, r.caja);
      setCaja(r.caja);
    } catch { /* servidor sin respuesta: queda lo último que se sabía */ }
  }, [usuario?.id, usuario?.forrajeriaId]);

  // Otra persona puede abrir o cerrar la caja desde otro equipo: se revisa al volver a la pantalla y cada 2 minutos.
  useEffect(() => {
    actualizar();
    const alVolver = () => { if (document.visibilityState === 'visible') actualizar(); };
    document.addEventListener('visibilitychange', alVolver);
    const reloj = setInterval(alVolver, 120000);
    return () => { document.removeEventListener('visibilitychange', alVolver); clearInterval(reloj); };
  }, [actualizar, online]);

  return { caja, actualizar };
}
