import React,{useEffect,useRef,useState} from 'react';
import {apiFetch} from '../services/api';
import {money,cantidad,Campo,Aviso} from '../components/ComercioUI';
import {useAuth} from '../context/AuthContext';
import useReporteComercial from '../services/useReporteComercial';
import GraficoReporteDiario from '../components/GraficoReporteDiario';
import ProductosMasVendidos from '../components/ProductosMasVendidos';
import '../styles/reportes.css';

const PERIODOS=[['hoy','Hoy'],['ayer','Ayer'],['ultimos7','Últimos 7 días'],['mes','Este mes'],['mesAnterior','Mes anterior'],['personalizado','Rango personalizado']];
const importe=n=>n===null || n===undefined?'Sin costo verificable':money(n);
const porcentaje=n=>n===null || n===undefined?'—':Number(n).toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})+' %';
const costoUnitario=n=>Number(n).toLocaleString('es-AR',{style:'currency',currency:'ARS',minimumFractionDigits:2,maximumFractionDigits:4});
const fecha=s=>s.split('-').reverse().join('/');
function Tabla({columnas,filas,vacio='No hay registros para este período.'}){
  return <div className="reporte-tabla"><table><thead><tr>{columnas.map(c=><th key={c}>{c}</th>)}</tr></thead>
    <tbody>{filas.map((fila,i)=><tr key={i}>{fila.map((v,j)=><td key={j} data-label={columnas[j]}>{v}</td>)}</tr>)}
      {!filas.length && <tr><td colSpan={columnas.length}>{vacio}</td></tr>}</tbody></table></div>;
}
export default function ReportesPage(){
  const {esDueno,esSuperadmin}=useAuth();
  const [consulta,setConsulta]=useState({periodo:'hoy'}),[preset,setPreset]=useState('hoy'),[desde,setDesde]=useState(''),[hasta,setHasta]=useState(''),[zona,setZona]=useState(''),[zonaEntrada,setZonaEntrada]=useState(null);
  const [pagina,setPagina]=useState(1),[dia,setDia]=useState(''),[detalle,setDetalle]=useState(null),[abierto,setAbierto]=useState(false),[cargandoDetalle,setCargandoDetalle]=useState(false),[errorDetalle,setErrorDetalle]=useState(''),[errorAccion,setErrorAccion]=useState('');
  const secuenciaDetalle=useRef(0),panelDetalle=useRef(null);
  const params=new URLSearchParams({...consulta,pagina:String(pagina),...(zona?{zonaHoraria:zona}:{}),...(dia?{dia}:{})});
  const resource=useReporteComercial(`/reportes/comercial?${params}`),r=resource.data;
  useEffect(()=>()=>{secuenciaDetalle.current++;},[]);
  useEffect(()=>{if(abierto && detalle)panelDetalle.current?.scrollIntoView({block:'start',behavior:'smooth'});},[detalle,abierto]);
  function limpiarDetalle(){secuenciaDetalle.current++;setAbierto(false);setDetalle(null);setErrorDetalle('');}
  function seleccionar(p){setPreset(p);limpiarDetalle();if(p==='personalizado'){setDesde(r?.periodo.desde || '');setHasta(r?.periodo.hasta || '');return;}setZona(zonaEntrada?.trim() || zona);setConsulta({periodo:p});setPagina(1);setDia('');}
  function aplicar(e){e.preventDefault();limpiarDetalle();setZona(zonaEntrada?.trim() || zona);setConsulta(preset==='personalizado'?{periodo:preset,desde,hasta}:{periodo:preset});setPagina(1);setDia('');}
  function seleccionarDia(d){setDia(d);setPagina(1);limpiarDetalle();}
  async function abrirVenta(id){
    const numero=++secuenciaDetalle.current;setAbierto(true);setDetalle(null);setErrorDetalle('');setCargandoDetalle(true);
    try{const res=await apiFetch(`/reportes/ventas/${id}`);if(numero===secuenciaDetalle.current)setDetalle(res.venta);}
    catch(e){if(numero===secuenciaDetalle.current)setErrorDetalle(e.message);}
    finally{if(numero===secuenciaDetalle.current)setCargandoDetalle(false);}
  }
  async function exportar(){
    setErrorAccion('');try{const datos=await apiFetch('/reportes/exportar');const url=URL.createObjectURL(new Blob([JSON.stringify(datos,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='cuenta-clara-datos.json';a.click();URL.revokeObjectURL(url);}catch(e){setErrorAccion(e.message);}
  }
  const zonaActual=r?.periodo.zonaHoraria || zona || 'America/Argentina/Buenos_Aires';
  const fechaHora=valor=>new Intl.DateTimeFormat('es-AR',{timeZone:zonaActual,dateStyle:'short',timeStyle:'short',hourCycle:'h23'}).format(new Date(valor));
  if(!esDueno && !esSuperadmin)return <p className="error">No tenés permisos para consultar reportes comerciales.</p>;
  return <div className="reportes-comerciales"><h1>Reportes comerciales</h1><p>Ventas netas, costo histórico y ganancia bruta de tu comercio.</p>
    <form className="panel reporte-filtros" onSubmit={aplicar}>
      <div className="reporte-periodos">{PERIODOS.map(([id,label])=><button type="button" aria-pressed={preset===id} className={`btn ${preset===id?'btn-primary':'btn-secondary'}`} key={id} onClick={()=>seleccionar(id)}>{label}</button>)}</div>
      <div className="form-grid">
        {preset==='personalizado' && <><Campo label="Reportes desde" type="date" required value={desde} onChange={e=>setDesde(e.target.value)}/><Campo label="Reportes hasta" type="date" required value={hasta} onChange={e=>setHasta(e.target.value)}/></>}
        <Campo label="Zona horaria del comercio" list="zonas-reportes" required value={zonaEntrada ?? zonaActual} onChange={e=>setZonaEntrada(e.target.value)}/>
        <datalist id="zonas-reportes">{['America/Argentina/Buenos_Aires','America/Montevideo','America/Santiago','America/Asuncion','America/New_York','UTC'].map(z=><option key={z} value={z}/>)}</datalist>
      </div><div className="toolbar"><button className="btn btn-primary" disabled={resource.loading}>Aplicar período</button><button type="button" className="btn btn-secondary" disabled={resource.loading} onClick={()=>{limpiarDetalle();resource.load();}}>Actualizar reporte</button></div>
      {r && <p className="muted">Período aplicado: {fecha(r.periodo.desde)} al {fecha(r.periodo.hasta)} · {r.periodo.zonaHoraria}.</p>}
    </form>
    <Aviso error={resource.error || errorAccion}/>{resource.loading && <p role="status">Cargando reporte…</p>}
    {r && !resource.loading && !resource.error && <>
      <div className="reporte-indicadores">{[
        ['Total vendido',money(r.resumen.totalVendido)],['Costo de mercadería vendida',importe(r.resumen.totalCosto)],['Ganancia bruta',importe(r.resumen.gananciaBruta)],
        ['Margen bruto',porcentaje(r.resumen.margenPorcentual)],['Cantidad de ventas',r.resumen.cantidadVentas],['Ticket promedio',money(r.resumen.ticketPromedio)]
      ].map(([label,valor])=><article className="panel" key={label}><h2>{label}</h2><strong>{valor}</strong></article>)}</div>
      <p className="muted">La ganancia bruta no descuenta alquiler, sueldos, servicios ni otros gastos. Las ventas anuladas y sus devoluciones completas se excluyen de los indicadores.</p>
      {!!r.conciliacion.ventasSinCosto && <p role="alert" className="notice">{r.conciliacion.ventasSinCosto} venta(s) sin costo histórico verificable. Se muestran los ingresos registrados; no se estiman costos, ganancias ni márgenes.</p>}
      {!!r.conciliacion.ventasDescuadradas && <p role="alert" className="notice">Hay {r.conciliacion.ventasDescuadradas} venta(s) histórica(s) cuyo importe no coincide con sus líneas. Diferencia entre cabeceras y productos: {money(r.conciliacion.diferenciaIngresos)}. Consultá los detalles; los registros no se modificaron.</p>}
      <section className="panel"><h2>Ventas y ganancias por día</h2><GraficoReporteDiario dias={r.diarios} onDia={seleccionarDia}/>
        <Tabla columnas={['Fecha','Ventas','Total vendido','Costo de mercadería','Ganancia bruta','Margen']} filas={r.diarios.map(d=>[
          <button className="btn btn-secondary" onClick={()=>seleccionarDia(d.fecha)} aria-label={`Ver ventas del ${d.fecha}`}>{fecha(d.fecha)}</button>,d.cantidadVentas,money(d.totalVendido),importe(d.totalCosto),importe(d.gananciaBruta),porcentaje(d.margenPorcentual)
        ])}/>
      </section>
      <ProductosMasVendidos filas={r.productos} desde={fecha(r.periodo.desde)} hasta={fecha(r.periodo.hasta)}/>
      <section className="panel"><h2>Detalle de productos vendidos</h2><p className="muted">Se separan las presentaciones, los nombres y los precios históricos. Cada fila indica su unidad de inventario base.</p>
        <Tabla columnas={['Producto','Presentación','Cantidad vendida','Inventario consumido','Precio unitario histórico','Importe vendido','Costo histórico','Ganancia bruta','Margen']} filas={r.productos.map(p=>[
          p.nombreProducto,p.nombrePresentacion || 'Presentación histórica no registrada',`${cantidad(p.cantidadPresentaciones)} × ${p.nombrePresentacion || p.unidadBase}`,
          p.cantidadBase===null?'No registrado':`${cantidad(p.cantidadBase)} ${p.unidadBase}`,money(p.precioUnitario),money(p.totalVendido),importe(p.totalCosto),importe(p.gananciaBruta),porcentaje(p.margenPorcentual)
        ])}/>
      </section>
      <section className="panel"><h2>Ventas del período</h2><p className="muted">{r.ventas.total} operaciones{dia?` del ${fecha(dia)}`:''}. Las anuladas conservan su historial y no suman a los indicadores.</p>
        {dia && <button type="button" className="btn btn-secondary" onClick={()=>seleccionarDia('')}>Ver todo el período</button>}
        <Tabla columnas={['Número','Fecha y hora','Vendedor','Medio de pago','Importe vendido','Costo histórico','Ganancia bruta','Estado','Detalle']} filas={r.ventas.registros.map(v=>[
          v.numeroVenta,fechaHora(v.createdAt),v.vendedor,v.medioPago,money(v.totalVendido),importe(v.totalCosto),importe(v.gananciaBruta),v.estado==='anulada'?'Anulada · excluida':'Confirmada',
          <button className="btn btn-secondary" onClick={()=>abrirVenta(v.id)} aria-label={`Detalle de ${v.numeroVenta}`}>Ver detalle</button>
        ])}/>
        <div className="toolbar"><button className="btn btn-secondary" disabled={r.ventas.pagina<=1} onClick={()=>{setPagina(r.ventas.pagina-1);limpiarDetalle();}}>Anterior</button>
          <span>Página {r.ventas.pagina} de {r.ventas.paginas}</span><button className="btn btn-secondary" disabled={r.ventas.pagina>=r.ventas.paginas} onClick={()=>{setPagina(r.ventas.pagina+1);limpiarDetalle();}}>Siguiente</button></div>
      </section>
      {abierto && <section className="panel reporte-detalle" ref={panelDetalle} aria-label="Detalle de venta"><div className="toolbar"><h2>Detalle de venta</h2><button className="btn btn-secondary" onClick={limpiarDetalle}>Cerrar detalle</button></div>
        <Aviso error={errorDetalle}/>{cargandoDetalle && <p role="status">Cargando detalle…</p>}
        {detalle && <><p>{detalle.numeroVenta} · {fechaHora(detalle.createdAt)} · {detalle.vendedor} · {detalle.medioPago} · {detalle.estado}</p>
          {detalle.estado==='anulada' && <p className="notice">Esta venta está anulada y no contribuye a los indicadores vigentes.</p>}
          <Tabla columnas={['Producto histórico','Presentación histórica','Cantidad','Inventario base','Precio unitario histórico','Subtotal','Descuento total','Promoción','Total final de línea','Costo unitario histórico','Costo histórico','Ganancia bruta','Devolución']} filas={detalle.detalles.map(d=>[
            d.nombreProducto,d.nombrePresentacion || 'No registrada',cantidad(d.cantidad),d.cantidadBase===null?'No registrado':`${cantidad(d.cantidadBase)} ${d.unidadVenta}`,
            money(d.precioUnitario),money(d.subtotalHistorico),money(d.descuentoTotal),d.descripcionPromocion || '—',money(d.totalVendido),d.costoHistoricoConfiable?costoUnitario(d.costoUnitario):'Sin costo verificable',importe(d.totalCosto),importe(d.gananciaBruta),d.estadoDevolucion || '—'
          ])}/>
          <p>Subtotal: <strong>{money(detalle.subtotal)}</strong> · Descuentos y promociones: <strong>{money(detalle.descuento)}</strong> · Total final: <strong>{money(detalle.totalVendido)}</strong></p>
          <p>Costo histórico: <strong>{importe(detalle.totalCosto)}</strong> · Ganancia bruta: <strong>{importe(detalle.gananciaBruta)}</strong> · Margen: <strong>{porcentaje(detalle.margenPorcentual)}</strong></p>
          {detalle.observaciones && <p>{detalle.observaciones}</p>}
        </>}
      </section>}
    </>}
    <button className="btn btn-secondary" onClick={exportar}>Exportar datos disponibles (JSON)</button>
  </div>;
}
