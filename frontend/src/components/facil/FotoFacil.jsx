import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus } from 'lucide-react';
import { achicarImagen } from '../../services/imagenProducto';

/**
 * Foto del producto en modo fácil: "Sacar foto" (en el celular abre la cámara directo) o "Elegir de la galería",
 * se ve entera y recién con "Usar esta foto" queda elegida. Mismo contrato que FotoProducto:
 *  actual: foto ya guardada · sugerida: { url, fuente } · valor: { blob, vista, origen } | null
 */
export default function FotoFacil({ actual = null, sugerida = null, valor = null, onCambiar, disabled = false }) {
  const [prueba, setPrueba] = useState(null); // { blob, vista } todavía sin aceptar
  const [bien, setBien] = useState(false); // dijo que la foto que ya estaba (o la del súper) está bien
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const camara = useRef(null), galeria = useRef(null), aplicada = useRef('');

  async function preparar(fuente) {
    setCargando(true); setError('');
    try { const blob = await achicarImagen(fuente); return { blob, vista: URL.createObjectURL(blob) }; }
    catch { setError(typeof fuente === 'string' ? 'No se pudo traer la foto. Sacale una vos.' : 'No se pudo abrir esa foto. Probá con otra.'); return null; }
    finally { setCargando(false); }
  }
  // La foto del súper o del catálogo se pone sola y se pregunta si está bien.
  useEffect(() => {
    if (!sugerida?.url || actual || valor || aplicada.current === sugerida.url) return;
    aplicada.current = sugerida.url;
    preparar(sugerida.url).then(f => { if (f) { setBien(false); onCambiar({ ...f, origen: 'sugerida' }); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugerida?.url]);

  async function elegir(e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (archivo) setPrueba(await preparar(archivo));
  }
  const vista = prueba?.vista || valor?.vista || actual;
  const deAfuera = !prueba && valor?.origen === 'sugerida';
  const pregunta = !prueba && !bien && (deAfuera || (!valor && actual));
  const fuente = sugerida?.fuente === 'Supermercado' ? 'del súper' : sugerida?.fuente ? `de ${sugerida.fuente}` : 'sugerida';
  const tomar = texto => (
    <button type="button" className="mf-btn mf-btn-principal" disabled={disabled || cargando} onClick={() => camara.current?.click()}><Camera size={26} aria-hidden="true" /> {texto}</button>
  );
  const deGaleria = <button type="button" className="mf-btn" disabled={disabled || cargando} onClick={() => galeria.current?.click()}><ImagePlus size={26} aria-hidden="true" /> Elegir de la galería</button>;

  return (
    <div className="mf-foto">
      {vista && <img src={vista} alt="Foto del producto" className="mf-foto-vista" />}
      {cargando && <p role="status">Preparando la foto…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {prueba ? (
        <div className="mf-botones">
          <button type="button" className="mf-btn mf-btn-principal" disabled={disabled} onClick={() => { onCambiar({ ...prueba, origen: 'archivo' }); setPrueba(null); setBien(true); }}><CheckCircle2 size={26} aria-hidden="true" /> Usar esta foto</button>
          <button type="button" className="mf-btn" disabled={disabled} onClick={() => camara.current?.click()}><Camera size={26} aria-hidden="true" /> Sacar otra</button>
        </div>
      ) : pregunta ? (
        <>
          <p className="mf-pregunta">{deAfuera ? `Foto ${fuente}. ¿Está bien?` : 'Esta es la foto de ahora. ¿Está bien?'}</p>
          <div className="mf-botones">
            <button type="button" className="mf-btn mf-btn-principal" disabled={disabled} onClick={() => { setBien(true); if (!deAfuera) onCambiar(null); }}><CheckCircle2 size={26} aria-hidden="true" /> Sí</button>
            <button type="button" className="mf-btn" disabled={disabled || cargando} onClick={() => camara.current?.click()}><Camera size={26} aria-hidden="true" /> Sacar otra</button>
            {deGaleria}
          </div>
        </>
      ) : (
        <div className="mf-botones">{tomar(vista ? 'Sacar otra' : 'Sacar foto')}{deGaleria}</div>
      )}
      <input ref={camara} type="file" accept="image/*" capture="environment" hidden data-foto="camara" onChange={elegir} />
      <input ref={galeria} type="file" accept="image/*" hidden data-foto="galeria" onChange={elegir} />
    </div>
  );
}
