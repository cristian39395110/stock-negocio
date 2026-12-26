import React, { useEffect, useRef, useState } from 'react';
import { Camera, ClipboardPaste, ImageOff, Search, Sparkles, Trash2 } from 'lucide-react';
import { achicarImagen } from '../services/imagenProducto';
import { buscarDatosCodigo, codigoBuscable } from '../services/buscarCodigoBarras';

const AVISO_ENLACE = 'Copiaste un enlace, no la imagen. Hacé clic derecho sobre la foto → "Copiar imagen" y pegala de nuevo.';

/**
 * Elegir la foto del producto en un formulario. No sube nada: deja la elección en `valor`
 * y el formulario la aplica al guardar (aplicarFoto).
 *  actual:   foto ya guardada del producto (o null)
 *  sugerida: { url, fuente } encontrada por el código de barras (o null)
 *  valor:    { blob, vista, origen } | { quitar: true } | null
 * Si hay sugerida y el producto todavía no tiene foto, se usa sola (se puede quitar).
 */
export default function FotoProducto({ actual = null, sugerida = null, valor = null, onCambiar, codigo = '', rubro, compacto = false }) {
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState('');
  const [encontrada, setEncontrada] = useState(null);
  const aplicadaSola = useRef('');
  const propuesta = sugerida || encontrada;

  const vista = valor?.vista || (valor?.quitar ? null : actual);

  async function usar(fuente, origen) {
    setProcesando(true);
    setError('');
    try {
      const blob = await achicarImagen(fuente);
      onCambiar({ blob, vista: URL.createObjectURL(blob), origen });
    } catch (e) {
      setError(e.message || 'No se pudo usar esa foto.');
    } finally {
      setProcesando(false);
    }
  }

  // Pegar una foto copiada (Ctrl + V) con el formulario abierto. Si lo copiado es texto,
  // el pegado sigue normal en el campo donde esté el cursor.
  const usarActual = useRef(usar);
  usarActual.current = usar;
  const ocupado = useRef(false);
  ocupado.current = procesando;
  useEffect(() => {
    function alPegar(e) {
      if (ocupado.current) return;
      const items = [...(e.clipboardData?.items || [])];
      const archivo = items.find(i => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
      if (archivo) {
        e.preventDefault();
        usarActual.current(archivo, 'pegada');
        return;
      }
      // Pegó un enlace fuera de un campo de texto: probablemente quiso pegar la foto.
      const destino = e.target;
      const enCampo = destino instanceof HTMLInputElement || destino instanceof HTMLTextAreaElement || destino?.isContentEditable;
      const texto = e.clipboardData?.getData('text') || '';
      if (!enCampo && /^https?:\/\/\S+$/i.test(texto.trim())) setError(AVISO_ENLACE);
    }
    document.addEventListener('paste', alPegar);
    return () => document.removeEventListener('paste', alPegar);
  }, []);

  // Botón "Pegar foto": lee lo copiado (el navegador puede pedir permiso la primera vez).
  async function pegarDesdeBoton() {
    setError('');
    if (!navigator.clipboard?.read) { setError('Este navegador no permite pegar con el botón. Copiá la foto y apretá Ctrl + V.'); return; }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const tipo = item.types.find(t => t.startsWith('image/'));
        if (tipo) { usar(await item.getType(tipo), 'pegada'); return; }
      }
      const texto = items.some(i => i.types.includes('text/plain'))
        ? await (await items.find(i => i.types.includes('text/plain')).getType('text/plain')).text()
        : '';
      setError(/^https?:\/\/\S+$/i.test(texto.trim()) ? AVISO_ENLACE : 'No hay ninguna foto copiada. Hacé clic derecho sobre una foto → "Copiar imagen" y volvé a tocar "Pegar foto".');
    } catch (e) {
      setError(e?.name === 'NotAllowedError'
        ? 'El navegador no dio permiso para leer lo copiado. Tocá "Permitir" cuando lo pregunte, o apretá Ctrl + V.'
        : 'No se pudo pegar la foto. Probá con Ctrl + V.');
    }
  }

  // Foto sugerida por el código: se aplica sola si el producto no tiene foto ni se eligió otra.
  useEffect(() => {
    if (!sugerida?.url || actual || valor || aplicadaSola.current === sugerida.url) return;
    aplicadaSola.current = sugerida.url;
    usar(sugerida.url, 'sugerida');
  }, [sugerida?.url]);

  async function buscarPorCodigo() {
    setProcesando(true);
    setError('');
    const datos = await buscarDatosCodigo(codigo, rubro);
    setProcesando(false);
    if (!datos?.imagen) { setError('No encontramos una foto pública para este código. Podés sacarla o subirla.'); return; }
    setEncontrada({ url: datos.imagen, fuente: datos.fuente });
    usar(datos.imagen, 'sugerida');
  }

  return (
    <div className={`foto-producto${compacto ? ' foto-producto-compacta' : ''}`}>
      <div className="foto-producto-vista" aria-live="polite">
        {vista
          ? <img src={vista} alt="Foto del producto" />
          : <span><ImageOff size={22} aria-hidden="true" />{procesando ? 'Cargando…' : 'Sin foto'}</span>}
      </div>
      <div className="foto-producto-acciones">
        <strong>Foto (opcional)</strong>
        <div className="foto-producto-botones">
          <label className="btn btn-secondary">
            <Camera size={15} aria-hidden="true" /> {vista ? 'Cambiar foto' : 'Sacar o subir foto'}
            <input
              type="file"
              accept="image/*"
              hidden
              disabled={procesando}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) usar(f, 'archivo'); }}
            />
          </label>
          <button type="button" className="btn btn-secondary" disabled={procesando} onClick={pegarDesdeBoton} title="Pegá una foto copiada (también con Ctrl + V)">
            <ClipboardPaste size={15} aria-hidden="true" /> Pegar foto
          </button>
          {propuesta && valor?.origen !== 'sugerida' && (
            <button type="button" className="btn btn-secondary" disabled={procesando} onClick={() => usar(propuesta.url, 'sugerida')}>
              <Sparkles size={15} aria-hidden="true" /> Usar foto sugerida
            </button>
          )}
          {!propuesta && !vista && codigoBuscable(codigo) && (
            <button type="button" className="btn btn-secondary" disabled={procesando} onClick={buscarPorCodigo}>
              <Search size={15} aria-hidden="true" /> Buscar foto por código
            </button>
          )}
          {vista && (
            <button type="button" className="btn btn-secondary foto-producto-quitar" disabled={procesando} onClick={() => onCambiar(actual ? { quitar: true } : null)}>
              <Trash2 size={15} aria-hidden="true" /> Quitar foto
            </button>
          )}
        </div>
        {!vista && !error && <small>También podés copiar una foto y pegarla con Ctrl + V.</small>}
        {valor?.origen === 'sugerida' && propuesta && <small>Foto sugerida de {propuesta.fuente}. Revisá que sea la correcta.</small>}
        {valor && !valor.quitar && valor.origen !== 'sugerida' && <small>La foto se guarda al guardar el producto.</small>}
        {valor?.quitar && <small>La foto se quita al guardar el producto.</small>}
        {error && <small className="foto-producto-error" role="alert">{error}</small>}
      </div>
    </div>
  );
}
