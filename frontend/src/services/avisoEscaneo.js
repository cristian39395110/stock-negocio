// Pitido y vibración al escanear, para no tener que mirar la pantalla en cada producto.
let audio = null;

function tono(frecuencia, duracionMs, veces = 1) {
  try {
    const Contexto = window.AudioContext || window.webkitAudioContext;
    if (!Contexto) return;
    audio = audio || new Contexto();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    for (let i = 0; i < veces; i++) {
      const inicio = audio.currentTime + i * (duracionMs / 1000 + 0.06);
      const osc = audio.createOscillator();
      const vol = audio.createGain();
      osc.type = 'square';
      osc.frequency.value = frecuencia;
      vol.gain.setValueAtTime(0.08, inicio);
      vol.gain.exponentialRampToValueAtTime(0.0001, inicio + duracionMs / 1000);
      osc.connect(vol).connect(audio.destination);
      osc.start(inicio);
      osc.stop(inicio + duracionMs / 1000);
    }
  } catch {
    // Sin sonido disponible: se sigue igual.
  }
}

const vibrar = patron => { try { navigator.vibrate?.(patron); } catch { /* sin vibración */ } };

/** Producto agregado: un pitido agudo corto. */
export function avisoOk() { tono(1800, 90); vibrar(60); }

/** Código no encontrado: dos tonos graves. */
export function avisoError() { tono(320, 140, 2); vibrar([120, 80, 120]); }
