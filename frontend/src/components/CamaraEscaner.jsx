import React, { useEffect, useRef, useState } from 'react';
import { Flashlight, FlashlightOff } from 'lucide-react';
// El lector de códigos (ZXing) es pesado: se descarga recién al abrir la cámara.
const cargarLector = () => Promise.all([import('@zxing/browser'), import('@zxing/library')]);

// Navegadores internos de apps (WhatsApp, Instagram, Facebook…): suelen no dar acceso a la cámara.
const enNavegadorDeApp = () => /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(navigator.userAgent || '');

function mensajeError(e) {
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'El navegador no tiene permiso para usar la cámara. Tocá el candado al lado de la dirección → Permisos → Cámara → Permitir, y volvé a abrirla.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No se encontró una cámara en este dispositivo.';
    case 'NotReadableError':
    case 'AbortError':
      return 'La cámara está ocupada por otra aplicación. Cerrala y volvé a intentar.';
    default:
      return e?.message || 'No se pudo abrir la cámara.';
  }
}

/**
 * Cámara que lee códigos de barras.
 *  onCodigo(codigo): cada código leído (el mismo no se repite hasta sacarlo de la cámara).
 *  compacto: solo la franja de video con el botón de linterna (para el modo escaneo del celular).
 */
export default function CamaraEscaner({ onCodigo, onCerrar, compacto = false }) {
  const video = useRef(null), callback = useRef(onCodigo), last = useRef(null), pista = useRef(null);
  callback.current = onCodigo;
  const [error, setError] = useState(''), [read, setRead] = useState('');
  const [linterna, setLinterna] = useState(null); // null = el celular no tiene; true/false = prendida/apagada

  useEffect(() => {
    let disposed = false, controls, stream;
    async function start() {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error(enNavegadorDeApp()
            ? 'Este navegador no permite usar la cámara. Abrí el sistema en Chrome (o Safari en iPhone).'
            : 'La cámara requiere HTTPS y permiso del navegador. En esta computadora también funciona en localhost.');
        }
        let BrowserMultiFormatReader, BarcodeFormat, DecodeHintType;
        try { [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await cargarLector(); }
        catch { throw new Error('No se pudo cargar el lector de códigos. Revisá la conexión e intentá de nuevo.'); }
        if (disposed) return;
        const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.CODE_128]]]);
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (disposed) { stream.getTracks().forEach(t => t.stop()); return; }
        pista.current = stream.getVideoTracks()[0] || null;
        try { if (pista.current?.getCapabilities?.().torch) setLinterna(false); } catch { /* sin linterna */ }
        controls = await new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 350 }).decodeFromStream(stream, video.current, (result) => {
          if (disposed) return;
          const now = performance.now();
          if (!result) { if (last.current && now - last.current.seen > 700) last.current = null; return; }
          const code = result.getText(), same = last.current?.code === code;
          last.current = { code, seen: now };
          if (same) return;
          setRead(code);
          callback.current(code);
        });
        if (disposed) controls.stop();
      } catch (e) {
        if (!disposed) setError(enNavegadorDeApp() && e?.name === 'NotAllowedError'
          ? 'Este navegador no permite usar la cámara. Abrí el sistema en Chrome (o Safari en iPhone).'
          : mensajeError(e));
      }
    }
    start();
    return () => { disposed = true; controls?.stop(); stream?.getTracks().forEach(t => t.stop()); pista.current = null; };
  }, []);

  async function alternarLinterna() {
    const prender = !linterna;
    try {
      await pista.current?.applyConstraints({ advanced: [{ torch: prender }] });
      setLinterna(prender);
    } catch {
      setLinterna(null); // el celular dijo que tenía, pero no la deja usar
    }
  }

  const botonLinterna = linterna !== null && (
    <button type="button" className="btn btn-secondary scan-linterna" onClick={alternarLinterna} aria-pressed={linterna}>
      {linterna ? <FlashlightOff size={16} /> : <Flashlight size={16} />} {linterna ? 'Apagar luz' : 'Linterna'}
    </button>
  );

  if (compacto) {
    return (
      <div className="scan-compacto">
        <video ref={video} className="scanner-video" muted playsInline />
        {error && <p className="scan-compacto-error" role="alert">{error}</p>}
        {!error && <span className="scan-compacto-guia" aria-hidden="true" />}
        {botonLinterna}
      </div>
    );
  }

  return (
    <section className="panel scan-panel">
      <h3>Escanear con cámara</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <video ref={video} className="scanner-video" muted playsInline />
      <p className="scan-code" role="status">{read}</p>
      <p className="muted">Apuntá al código. Retirá el producto antes de leerlo de nuevo.</p>
      <div className="toolbar">
        <button type="button" className="btn btn-secondary" onClick={() => { last.current = null; setRead(''); }}>Leer otro igual</button>
        {botonLinterna}
        <button type="button" className="btn btn-secondary" onClick={onCerrar}>Cerrar cámara</button>
      </div>
    </section>
  );
}
