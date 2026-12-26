import { useEffect, useRef } from 'react';

// Un lector USB/Bluetooth se comporta como un teclado: escribe todo el código
// en milisegundos y termina con Enter (o Tab). Una persona no teclea tan rápido,
// así que una ráfaga así se toma como lectura, esté donde esté el cursor.
const PAUSA_MAX_MS = 80;
const LARGO_MIN = 4;
const LARGO_MAX = 64;

const NO_TEXTO = ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image'];
const esCampoTexto = el =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NO_TEXTO.includes(el.type));

// Devuelve el campo a su valor anterior avisando a React (inputs controlados).
function restaurar(el, valor) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, valor);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Escucha el lector de códigos en toda la pantalla mientras `activo` sea true.
 * onCodigo(codigo, campo): `campo` es el elemento que tenía el foco al escanear
 * (sirve para saber si el cursor estaba en un campo de código en particular).
 * Lo que el lector escribió dentro de un campo de texto se deshace, y su Enter
 * no envía formularios.
 */
export function useLectorCodigo(onCodigo, activo = true) {
  const callback = useRef(onCodigo);
  callback.current = onCodigo;

  useEffect(() => {
    if (!activo) return undefined;
    let buffer = '';
    let ultimo = 0;
    let campo = null;
    let valorPrevio = '';

    function tecla(e) {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      const ahora = performance.now();
      const seguido = ahora - ultimo <= PAUSA_MAX_MS;

      if (e.key === 'Enter' || e.key === 'Tab') {
        const codigo = buffer.trim();
        const destino = campo;
        buffer = '';
        ultimo = 0;
        campo = null;
        if (!seguido || codigo.length < LARGO_MIN) return;
        e.preventDefault();
        e.stopPropagation();
        if (destino && esCampoTexto(destino) && destino.value !== valorPrevio) restaurar(destino, valorPrevio);
        callback.current(codigo, destino);
        return;
      }

      if (e.key === 'Shift') return;
      if (e.key.length !== 1 || e.repeat) {
        buffer = '';
        return;
      }
      if (!seguido || !buffer) {
        buffer = '';
        campo = e.target;
        valorPrevio = esCampoTexto(e.target) ? e.target.value : '';
      }
      buffer += e.key;
      ultimo = ahora;
      if (buffer.length > LARGO_MAX) buffer = '';
    }

    // Fase de captura: se ve la tecla antes que cualquier campo o formulario.
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [activo]);
}
