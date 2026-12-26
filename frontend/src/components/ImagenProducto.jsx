import React, { useState } from 'react';

/**
 * Foto del producto con respaldo: si no tiene foto o no carga (por ejemplo sin internet),
 * muestra `alternativa` (el ícono de siempre).
 */
export default function ImagenProducto({ src, alt = '', className = '', alternativa = null }) {
  const [fallo, setFallo] = useState(null);
  if (!src || fallo === src) return alternativa;
  return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFallo(src)} />;
}
