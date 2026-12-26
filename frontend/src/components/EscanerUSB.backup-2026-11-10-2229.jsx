import React, { useState } from 'react';
import { useLectorCodigo } from '../services/lectorCodigo';

// Lector USB activo en toda la pantalla (no hace falta hacer clic en ningún campo)
// y entrada manual: escribir el código y presionar Enter.
export default function EscanerUSB({ onCodigo }) {
  const [value, setValue] = useState('');
  useLectorCodigo(codigo => onCodigo(codigo));

  return (
    <form className="toolbar" onSubmit={e => { e.preventDefault(); if (value.trim()) { onCodigo(value.trim()); setValue(''); } }}>
      <label>
        Código de barras · el lector USB funciona sin hacer clic; también podés escribirlo
        <input className="scan-code" autoFocus autoComplete="off" value={value} onChange={e => setValue(e.target.value)} placeholder="Escaneá o escribí el código y Enter" />
      </label>
      <button className="btn btn-secondary" type="submit">Agregar código</button>
    </form>
  );
}
