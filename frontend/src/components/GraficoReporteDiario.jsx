import React from 'react';
import {money} from './ComercioUI';

export default function GraficoReporteDiario({dias,onDia}){
  if(!dias.length)return <p className="muted">No hay ventas confirmadas para graficar.</p>;
  const valores=dias.flatMap(d=>[Number(d.totalVendido),Number(d.gananciaBruta || 0)]);
  const maximo=Math.max(0,...valores),minimo=Math.min(0,...valores),rango=maximo-minimo || 1,cero=-minimo/rango*100;
  const barra=valor=>({height:`${Math.abs(Number(valor))/rango*100}%`,bottom:`${Number(valor)<0?cero+Number(valor)/rango*100:cero}%`});
  return <><div className="reporte-leyenda"><span><i className="ventas"/>Ventas netas</span><span><i className="ganancia"/>Ganancia bruta</span></div>
    <div className="reporte-grafico" role="group" aria-label="Gráfico de ventas y ganancias por día">
      {dias.map(d=><button type="button" className="reporte-barra-dia" key={d.fecha} onClick={()=>onDia(d.fecha)} aria-label={`Consultar ventas del ${d.fecha}`}
        title={`${d.fecha}: ventas ${money(d.totalVendido)}, ganancia ${d.gananciaBruta===null?'sin costo verificable':money(d.gananciaBruta)}`}>
        <span className="reporte-barras"><span className="ventas" style={barra(d.totalVendido)}/>
          {d.gananciaBruta!==null && <span className={Number(d.gananciaBruta)<0?'perdida':'ganancia'} style={barra(d.gananciaBruta)}/>}
          <i style={{bottom:`${cero}%`}}/>
        </span><span>{d.fecha.slice(8)}/{d.fecha.slice(5,7)}</span>
        <small>{money(d.totalVendido)}</small><small>{d.gananciaBruta===null?'Costo sin verificar':money(d.gananciaBruta)}</small>
      </button>)}
    </div><p className="muted">Días con ventas confirmadas. Podés seleccionar un día para consultar sus operaciones. Las pérdidas se muestran en rojo.</p>
  </>;
}
