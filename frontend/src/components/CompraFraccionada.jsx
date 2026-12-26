import React from 'react';
import {Campo, money} from './ComercioUI';

// tipoActual: el tipo elegido en pantalla ("peso" = por peso suelto: kilos con stock directo, sin bolsas).
export default function CompraFraccionada({f, edit, set, cambiarCarga, cambiarTipo, tipos, tipoActual = f.tipoComercial}) {
  const bolsa=f.tipoComercial==='bolsa', directo=f.modoCarga==='directo', suelto=tipoActual==='peso';
  const unidad=bolsa?'kg':'litros', envase=bolsa?'bolsa':'bidón';
  const stock=edit?Number(f.stock):directo?Number(f.cantidadDisponible):Number(f.cantidadComprada)*Number(f.contenidoEnvase)+(f.envasesAbiertos||[]).reduce((a,q)=>a+Number(q),0);
  const costo=edit?Number(f.costo):Number(f.costoCompra)/(directo?1:Number(f.contenidoEnvase));
  return <section className="producto-seccion">
    <h3>2. Cómo compro y cargo la mercadería</h3>
    {!edit && <>
      <div className="producto-tipos">{tipos.map(t=><label key={t.id} className={`producto-tipo ${tipoActual===t.id?'seleccionado':''}`}>
        <input type="radio" name="tipoComercial" checked={tipoActual===t.id} onChange={()=>cambiarTipo(t.id)}/>
        <span className="producto-tipo-icono">{t.icono}</span><strong>{t.titulo}</strong><small>{t.descripcion}</small>
      </label>)}</div>
      {!suelto && <div className="producto-campos">
        <label className="check-field"><input type="radio" name="modoCarga" checked={!directo} onChange={()=>cambiarCarga(f.tipoComercial,'envases')}/>{bolsa?'Controlar bolsas cerradas y abiertas':'Controlar bidones cerrados y abiertos'}</label>
        <label className="check-field"><input type="radio" name="modoCarga" checked={directo} onChange={()=>cambiarCarga(f.tipoComercial,'directo')}/>{bolsa?'Cargar kilos disponibles':'Cargar litros disponibles'}</label>
      </div>}
    </>}
    <div className="producto-campos">
      {!edit && (directo ? <Campo label={suelto?'¿Cuántos kilos tenés? (ej.: una pieza de 3,5 kg)':bolsa?'¿Cuántos kilos tenés disponibles?':'¿Cuántos litros tenés disponibles?'} type="number" min="0" step="0.001" required value={f.cantidadDisponible} onChange={e=>set('cantidadDisponible',e.target.value)}/>
        : <><Campo label={bolsa?'Cantidad de bolsas cerradas':'Cantidad de bidones cerrados'} type="number" min="0" max="10000" step="1" required value={f.cantidadComprada} onChange={e=>set('cantidadComprada',e.target.value)}/>
          <Campo label={bolsa?'¿Cuántos kilos trae cada bolsa?':'¿Cuántos litros trae cada bidón?'} type="number" min="0.001" step="0.001" required value={f.contenidoEnvase} onChange={e=>set('contenidoEnvase',e.target.value)}/></>)}
      <Campo label={edit||directo ? `Costo por ${bolsa?'kg':'litro'}` : `¿Cuánto te cuesta cada ${envase}?`} type="number" min="0" step="0.0001" required value={edit?f.costo:f.costoCompra} onChange={e=>set(edit?'costo':'costoCompra',e.target.value)}/>
      <Campo label="Avisar cuando quede menos de" type="number" min="0" step="0.001" value={f.stockMinimo} onChange={e=>set('stockMinimo',e.target.value)}/>
      {/* Producto por peso: número con el que figura en la balanza (es su código; la etiqueta lo trae adentro). */}
      {bolsa && directo && <Campo label="Código de la balanza (opcional)" inputMode="numeric" maxLength={6} placeholder="Ej.: 123" value={f.codigo||''}
        onChange={e=>set('codigo',e.target.value.replace(/\D/g,''))}/>}
    </div>
    <p>Stock disponible: <b>{Number.isFinite(stock)?`${stock} ${unidad}`:'Completá las cantidades'}</b>. Costo por {bolsa?'kilo':'litro'}: <b>{Number.isFinite(costo)?money(costo):'Pendiente'}</b>.</p>
    <small>{edit?'Las existencias se modifican desde Inventario; editar no agrega mercadería.':suelto?'Se vende por peso (gramos o kilos) o por importe ("$2.000 de queso"). Si usás balanza con etiqueta, poné el número del producto en "Código de la balanza".':directo?'Todas las presentaciones comparten este inventario.':`Al vender fraccionado se consume primero el ${envase} abierto y se abre otro solamente cuando hace falta.`}</small>
  </section>;
}
