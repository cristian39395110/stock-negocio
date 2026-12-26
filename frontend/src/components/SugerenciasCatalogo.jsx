import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, ImageOff } from 'lucide-react';
import { buscarNombreEnCatalogo } from '../services/buscarCodigoBarras';
import '../styles/catalogoReferencia.css';

/**
 * Mientras se escribe el nombre de un producto nuevo ("pure", "fideos marolio"), muestra los del catálogo
 * de productos del sistema que coinciden (perdona errores de tipeo). Al tocar uno, se completan nombre,
 * código, marca, categoría y foto. No trae precios.
 *  texto:    lo escrito en el nombre
 *  activo:   mostrar o no (por ejemplo, solo si todavía no hay código de barras)
 *  onElegir: recibe { codigo, nombre, marca, contenido, categoria, imagen }
 */
export default function SugerenciasCatalogo({ texto, activo = true, onElegir }) {
  const [lista, setLista] = useState([]), [cerrado, setCerrado] = useState('');
  const pedido = useRef(0);
  const t = String(texto || '').trim();

  useEffect(() => {
    if (!activo || t.length < 3 || t === cerrado) { setLista([]); return undefined; }
    const yo = ++pedido.current;
    const reloj = setTimeout(async () => {
      const r = await buscarNombreEnCatalogo(t);
      if (yo === pedido.current) setLista(r);
    }, 300);
    return () => clearTimeout(reloj);
  }, [t, activo, cerrado]);

  if (!activo || !lista.length || t === cerrado) return null;
  return (
    <div className="sc-caja" role="listbox" aria-label="Productos del catálogo">
      <div className="sc-titulo"><BookOpen size={14} aria-hidden="true" /> ¿Es alguno de estos? Tocalo y se completa solo</div>
      {lista.map(p => (
        <button type="button" role="option" aria-selected="false" key={p.codigo} className="sc-item" onClick={() => { setCerrado(p.nombre); setLista([]); onElegir(p); }}>
          <span className="sc-foto">{p.imagen ? <img src={p.imagen} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} /> : <ImageOff size={16} aria-hidden="true" />}</span>
          <span className="sc-texto"><strong>{p.nombre}</strong><small>{[p.marca, p.categoria, p.codigo].filter(Boolean).join(' · ')}</small></span>
        </button>
      ))}
      <button type="button" className="sc-ninguno" onClick={() => { setCerrado(t); setLista([]); }}>Ninguno, lo escribo yo</button>
    </div>
  );
}
