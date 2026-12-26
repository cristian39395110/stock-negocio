import React, { useEffect, useRef, useState } from 'react';
import { TrendingUp, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { money } from './ComercioUI';

// Subir el precio de venta de un producto (todas sus presentaciones) desde la lista.
// Usa la misma vista previa con token que "Actualizar precios": se aplica exactamente lo que se ve.
const OPERACIONES = [['aumentar_porcentaje', '% sobre precio actual'], ['recargo_costo', '% sobre costo']];
const REDONDEOS = [['sin_redondeo', 'Sin redondeo'], ['10', 'A $10'], ['50', 'A $50'], ['100', 'A $100'], ['500', 'A $500'], ['1000', 'A $1.000']];

export default function AjustePrecioProducto({ producto, onCerrar, onAplicado }) {
  const [operacion, setOperacion] = useState('aumentar_porcentaje');
  const [porcentaje, setPorcentaje] = useState('');
  const [redondeoTipo, setRedondeoTipo] = useState('sin_redondeo');
  const [vista, setVista] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pedido = useRef(0);
  const entrada = useRef(null);

  const valor = Number(String(porcentaje).trim().replace(',', '.'));
  const valido = porcentaje.trim() !== '' && Number.isFinite(valor) && valor > 0 && valor <= 999;
  const cuerpo = { alcance: 'seleccion', productoIds: [producto.id], operacion, valor: valido ? valor : 0, redondeoTipo, redondeoDireccion: 'arriba' };
  const clave = JSON.stringify(cuerpo);

  useEffect(() => { entrada.current?.focus(); }, []);

  useEffect(() => {
    const id = ++pedido.current;
    const espera = setTimeout(async () => {
      try {
        const r = await apiFetch('/precios/actualizacion-masiva/simular', { method: 'POST', body: clave });
        if (id === pedido.current) { setVista({ clave, token: r.tokenVistaPrevia, producto: r.vistaPrevia?.[0] || null }); setError(''); }
      } catch (e) {
        if (id === pedido.current) setError(e.message || 'No se pudo calcular el precio.');
      }
    }, 300);
    return () => clearTimeout(espera);
  }, [clave]);

  const actual = vista?.clave === clave ? vista.producto : null;
  const filas = actual
    ? (actual.presentaciones.length ? actual.presentaciones : [{ id: 'base', nombre: producto.unidadBase || 'Precio', costo: actual.costo, precioActual: actual.precioActual, nuevoPrecio: actual.nuevoPrecio }])
    : [];
  const hayCambios = valido && filas.some(x => x.nuevoPrecio !== x.precioActual);

  async function aplicar() {
    if (!hayCambios || busy || vista?.clave !== clave) return;
    setBusy(true); setError('');
    try {
      const r = await apiFetch('/precios/actualizacion-masiva/aplicar', {
        method: 'POST',
        body: JSON.stringify({ ...cuerpo, tokenVistaPrevia: vista.token, motivo: `${OPERACIONES.find(o => o[0] === operacion)[1]}: ${String(porcentaje).replace('.', ',')} % (desde la lista de productos)` })
      });
      onAplicado(r.mensaje || 'Precio actualizado.');
    } catch (e) {
      setError(e.message || 'No se pudo actualizar el precio.');
      setBusy(false);
    }
  }

  return (
    <div className="productos-modal" role="dialog" aria-modal="true" aria-label={`Subir precio de ${producto.nombre}`}
      onKeyDown={e => { if (e.key === 'Escape' && !busy) onCerrar(); }}>
      <div className="productos-modal-caja">
        <div className="productos-modal-titulo">
          <h3><TrendingUp size={18} /> Subir precio · {producto.nombre}</h3>
          <button type="button" className="productos-modal-cerrar" aria-label="Cerrar" disabled={busy} onClick={onCerrar}><X size={18} /></button>
        </div>

        <div className="ajuste-precio-opciones" role="radiogroup" aria-label="Sobre qué precio">
          {OPERACIONES.map(([v, t]) => (
            <button key={v} type="button" role="radio" aria-checked={operacion === v} className={operacion === v ? 'activa' : ''} onClick={() => setOperacion(v)}>{t}</button>
          ))}
        </div>

        <div className="ajuste-precio-campos">
          <label>Porcentaje
            <span className="ajuste-precio-pct">
              <input ref={entrada} aria-label="Porcentaje a subir" inputMode="decimal" placeholder="Ej.: 10" value={porcentaje}
                onChange={e => setPorcentaje(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') aplicar(); }} />
              <b>%</b>
            </span>
          </label>
          <label>Redondeo (hacia arriba)
            <select aria-label="Redondeo del precio" value={redondeoTipo} onChange={e => setRedondeoTipo(e.target.value)}>
              {REDONDEOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
        </div>

        <table className="ajuste-precio-tabla">
          <thead><tr><th>Presentación</th><th>Costo</th><th>Actual</th><th>Nuevo</th></tr></thead>
          <tbody>
            {filas.map(x => (
              <tr key={x.id}>
                <td data-label="Presentación">{x.nombre}</td>
                <td data-label="Costo">{x.costo > 0 ? money(x.costo) : '—'}</td>
                <td data-label="Actual">{money(x.precioActual)}</td>
                <td data-label="Nuevo" className={valido && x.nuevoPrecio > x.precioActual ? 'sube' : ''}>{valido ? money(x.nuevoPrecio) : '—'}</td>
              </tr>
            ))}
            {!filas.length && <tr><td colSpan={4} className="muted">Calculando…</td></tr>}
          </tbody>
        </table>
        {actual?.sinCosto && operacion === 'recargo_costo' && <p className="productos-alerta">Este producto no tiene costo cargado: el % sobre costo no lo modifica.</p>}
        {error && <p className="error" role="alert">{error}</p>}

        <div className="productos-modal-acciones">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCerrar}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={busy || !hayCambios || vista?.clave !== clave} onClick={aplicar}>
            {busy ? 'Guardando…' : 'Aplicar nuevo precio'}
          </button>
        </div>
        <small className="muted">Queda registrado en el historial de precios.</small>
      </div>
    </div>
  );
}
