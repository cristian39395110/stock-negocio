import React, {useEffect, useRef, useState} from 'react';
import {Campo, money} from './ComercioUI';
import {calcularPrecio} from '../services/precioPorcentaje';

export default function PrecioPresentacion({p, costo, divisor, edit, costoAnterior, onChange}) {
  const inicial = useRef(`${costoAnterior ?? costo}:${divisor}:${p.factor}`);
  const [resuelto, setResuelto] = useState('');
  const clave = `${costo}:${divisor}:${p.factor}`;
  let calculado, error;
  try { calculado = calcularPrecio({costo, divisor, factor:p.factor, porcentaje:p.porcentajeRecargo ?? 0, redondeo:p.redondeoPrecio ?? 0}); }
  catch(e) { error=e.message; }
  const pendiente = edit && p.modoPrecio === 'porcentaje' && inicial.current !== clave && resuelto !== clave;
  useEffect(()=>{
    if(!edit && p.modoPrecio === 'porcentaje' && calculado !== undefined && inicial.current !== clave) {
      inicial.current=clave;
      onChange({...p,precioVenta:calculado});
    }
  },[clave, edit, calculado, p.modoPrecio]);
  function configurar(campo, valor) {
    const siguiente={...p,[campo]:valor};
    if(siguiente.modoPrecio === 'porcentaje') {
      try { siguiente.precioVenta=calcularPrecio({costo,divisor,factor:p.factor,porcentaje:siguiente.porcentajeRecargo ?? 0,redondeo:siguiente.redondeoPrecio ?? 0}); }
      catch { /* La validación del formulario impide guardar valores incompletos. */ }
    }
    onChange(siguiente);
  }
  let costoPresentacion;
  try { costoPresentacion=calcularPrecio({costo,divisor,factor:p.factor,porcentaje:0}); } catch { /* Entrada incompleta. */ }
  return <div className="producto-campos" style={{gridColumn:'1 / -1'}}>
    <p>Costo de esta presentación: <b>{costoPresentacion === undefined ? 'Completá el costo y la capacidad' : money(costoPresentacion)}</b></p>
    <label>Modo de precio<select aria-label="Modo de precio" value={p.modoPrecio || 'manual'} onChange={e=>configurar('modoPrecio',e.target.value)}>
      <option value="manual">Precio manual</option><option value="porcentaje">Calcular por porcentaje</option>
    </select></label>
    {p.modoPrecio === 'porcentaje' && <>
      <Campo label="Porcentaje de recargo" type="number" min="0" max="99999999.99" step="0.01" required value={p.porcentajeRecargo ?? ''} onChange={e=>configurar('porcentajeRecargo',e.target.value)}/>
      <label>Redondeo<select aria-label="Redondeo" value={p.redondeoPrecio || 0} onChange={e=>configurar('redondeoPrecio',Number(e.target.value))}>
        {[0,10,50,100].map(v=><option key={v} value={v}>{v ? `A $${v}` : 'Sin redondeo'}</option>)}
      </select></label>
      {error ? <p className="error" role="alert">{error}</p> : <p>Precio calculado: <b>{money(calculado)}</b></p>}
    </>}
    {pendiente && <div className="producto-resumen">
      <p>Cambió el costo. Precio anterior: {money(p.precioVenta)}. Precio sugerido: {calculado === undefined ? 'Pendiente' : money(calculado)}.</p>
      <button type="button" className="btn btn-secondary" disabled={!!error} onClick={()=>{onChange({...p,precioVenta:calculado});setResuelto(clave);}}>Aceptar nuevo precio</button>
      <button type="button" className="btn btn-secondary" onClick={()=>setResuelto(clave)}>Conservar precio anterior</button>
    </div>}
    <Campo label="Precio final de venta" type="number" min="0" step="0.01" required value={p.precioVenta} onChange={e=>onChange({...p,precioVenta:e.target.value})}/>
    <strong>Precio final: {p.precioVenta === '' ? 'Pendiente' : money(p.precioVenta)}</strong>
    <small>El porcentaje es un recargo sobre el costo. Se guarda el precio final que confirmes.</small>
  </div>;
}
