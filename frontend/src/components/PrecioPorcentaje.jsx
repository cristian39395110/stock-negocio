import React, { useEffect, useRef, useState } from 'react';
import { Campo, money } from './ComercioUI';
import { calcularPrecio } from '../services/precioPorcentaje';

export default function PrecioPorcentaje({ f, setF, edit }) {
  const [modo, setModo] = useState('manual');
  const [general, setGeneral] = useState('50');
  const [individuales, setIndividuales] = useState({});
  const [redondeo, setRedondeo] = useState('0');
  const [error, setError] = useState('');
  const [pendiente, setPendiente] = useState(false);
  const costo = edit ? f.costo : f.costoCompra;
  const directo = ['liquido', 'bolsa'].includes(f.tipoComercial) && f.modoCarga === 'directo';
  const divisor = !edit && !directo && f.tipoComercial !== 'unidad' ? f.contenidoEnvase : 1;
  const filas = f.presentaciones.length ? f.presentaciones.map((p, i) => ({
    clave: p.clavePrecio || `p${i}`, nombre: p.nombre, factor: p.factor, precio: p.precioVenta
  })).filter((row, i) => f.presentaciones[i].activo !== false) : [
    { clave: 'base', nombre: f.unidadBase, factor: 1, precio: f.precioVenta },
    ...(!edit && !directo && f.tipoComercial !== 'unidad' ? [{ clave: 'envase', nombre: 'Envase completo', factor: f.contenidoEnvase, precio: f.precioEnvase }] : [])
  ];
  const calcular = (g = general, ind = individuales, r = redondeo) => {
    try {
      const precios = Object.fromEntries(filas.map(row => [row.clave, calcularPrecio({
        costo, divisor, factor: row.factor, porcentaje: ind[row.clave] ?? g, redondeo: r
      })]));
      setF(actual => {
        const presentaciones = actual.presentaciones.map((p, i) => ({ ...p, precioVenta: precios[p.clavePrecio || `p${i}`] ?? p.precioVenta }));
        return { ...actual,
          precioVenta: presentaciones.find(p => p.esBase || Number(p.factor) === 1)?.precioVenta ?? precios.base ?? actual.precioVenta,
          precioEnvase: precios.envase ?? actual.precioEnvase,
          presentaciones
        };
      });
      setError(''); setPendiente(false);
    } catch (e) { setError(e.message); }
  };
  // Los precios escritos manualmente no disparan un nuevo cálculo.
  const firma = JSON.stringify([costo, divisor, filas.map(p => [p.clave, p.factor])]);
  const anterior = useRef(firma);
  useEffect(() => {
    if (anterior.current === firma) return;
    anterior.current = firma;
    if (modo !== 'porcentaje') return;
    if (edit) setPendiente(true);
    else calcular();
  }, [firma]);

  return <div className="producto-opciones">
    <label>Cómo establecer los precios
      <select value={modo} onChange={e => {
        setModo(e.target.value); setError('');
        if (e.target.value === 'porcentaje' && !edit) calcular();
      }}>
        <option value="manual">Precio manual</option>
        <option value="porcentaje">Calcular por porcentaje</option>
      </select>
    </label>
    {modo === 'porcentaje' && <>
      <p>Recargo sobre el costo. Podés ajustar los precios de venta antes de guardar.</p>
      <div className="producto-campos">
        <Campo label="Porcentaje general (%)" type="number" min="0" step="0.01" required value={general}
          onChange={e => { setGeneral(e.target.value); calcular(e.target.value); }} />
        <label>Redondear al múltiplo más cercano
          <select value={redondeo} onChange={e => { setRedondeo(e.target.value); calcular(general, individuales, e.target.value); }}>
            <option value="0">Sin redondeo (centavos)</option>
            {[10, 50, 100].map(n => <option key={n} value={n}>${n}</option>)}
          </select>
        </label>
      </div>
      <button className="btn btn-secondary" type="button" onClick={() => { setIndividuales({}); calcular(general, {}); }}>Aplicar porcentaje general a todas</button>
      {filas.map(row => <div className="producto-campos" key={row.clave}>
        <Campo label={`${row.nombre || 'Presentación'} · recargo (%)`} type="number" min="0" step="0.01" required
          value={individuales[row.clave] ?? general} onChange={e => {
            const next = { ...individuales, [row.clave]: e.target.value };
            setIndividuales(next); calcular(general, next);
          }} />
        <p aria-live="polite">Precio de venta: <strong>{money(row.precio)}</strong></p>
      </div>)}
      {edit && <p>Los cambios de costo requieren recalcular. Los precios se guardan solamente al guardar el producto.</p>}
      {pendiente && <p role="status">Cambió el costo o una presentación. Los precios se conservaron.</p>}
      <button className="btn btn-secondary" type="button" onClick={() => calcular()}>Recalcular precios</button>
      {error && <p className="error" role="alert">{error}</p>}
      <small>Los porcentajes y el redondeo se usan en esta edición; se guardan los precios finales.</small>
    </>}
  </div>;
}
