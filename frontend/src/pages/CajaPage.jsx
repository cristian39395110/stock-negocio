import React, {useEffect, useRef, useState} from 'react';
import {apiFetch} from '../services/api';
import {useAuth} from '../context/AuthContext';
import {pendientes} from '../services/offline';
import {cajaVieja,recordarCaja} from '../services/cajaActual';
import {importesFaciles,pesos} from '../services/mensajesFaciles';
import '../styles/caja.css';

const money=n=>importesFaciles()?pesos(n):Number(n??0).toLocaleString('es-AR',{style:'currency',currency:'ARS',minimumFractionDigits:2,maximumFractionDigits:2});
const date=d=>d?new Date(d).toLocaleString('es-AR',{hourCycle:'h23'}):'—';
const hora=d=>d?new Date(d).toLocaleTimeString('es-AR',{hourCycle:'h23',hour:'2-digit',minute:'2-digit'}):'—';
const medio=m=>({efectivo:'Efectivo',transferencia:'Transferencia',billetera_virtual:'Billetera virtual',debito:'Débito',credito:'Crédito',mercado_pago:'Mercado Pago',mixto:'Mixto sin desglose',fiado:'Fiado (sin cobrar)'}[m]||m);
// Pago mixto con desglose: muestra cuánto fue en efectivo y cuánto por transferencia.
const medioMovimiento=m=>m.medioPago==='mixto'&&m.montoEfectivo!=null?`Mixto: ${money(m.montoEfectivo)} efectivo + ${money(m.montoTransferencia)} transf.`:medio(m.medioPago);
// La venta se nombra por su número corto (el mismo del historial), no por el código interno VTA-….
const descripcionMovimiento=m=>{const n=/^(venta|anulacion)-(\d+)$/.exec(m.id);if(!n)return m.descripcion;return n[1]==='venta'?`Venta #${n[2]}`:[`Venta #${n[2]}`,m.descripcion?.trim()].filter(Boolean).join(' · ');};
const cents=v=>Math.round(Number(v)*100);

// Un turno pertenece a la jornada del día en que se abrió, aunque cierre después de medianoche.
const diaLocal=d=>{const x=new Date(d);return new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();};
const jornada=d=>d?new Date(d).toLocaleDateString('es-AR',{weekday:'long',day:'2-digit',month:'2-digit'}):'—';
const cruzaMedianoche=(apertura,cierre)=>apertura&&diaLocal(cierre||Date.now())>diaLocal(apertura);
function duracion(desde){
  const min=Math.max(0,Math.floor((Date.now()-new Date(desde).getTime())/60000));
  return min<60?`${min} min`:`${Math.floor(min/60)} h ${min%60} min`;
}

function Diferencia({valor}) {
  return <p className={valor===0?'success':'notice'} role="status"><strong>{valor===0?'La caja coincide':valor<0?'Falta dinero en caja':'Sobra dinero en caja'}: {money(valor)}</strong></p>;
}
function Paginacion({pagina,total,porPagina,onChange,busy}) {
  return <div className="toolbar caja-pagination"><button type="button" className="btn btn-secondary" disabled={busy||pagina<=1} onClick={()=>onChange(pagina-1)}>Anterior</button><span>Página {pagina} de {Math.max(1,Math.ceil(total/porPagina))} · {total} registros</span><button type="button" className="btn btn-secondary" disabled={busy||pagina*porPagina>=total} onClick={()=>onChange(pagina+1)}>Siguiente</button></div>;
}
function Resumen({caja}) {
  const r=caja.resumen;
  return <>
    {/* El cuadre del efectivo, paso a paso. */}
    <div className="caja-cuadre" aria-label="Cuadre del efectivo">
      <div><small>Dinero inicial</small><b>{money(r.dineroInicial)}</b></div>
      <span className="caja-op">+</span>
      <div><small>Ventas en efectivo</small><b>{money(r.ventasEfectivo)}</b></div>
      <span className="caja-op">+</span>
      <div><small>Ingresos</small><b>{money(r.ingresos)}</b></div>
      <span className="caja-op">−</span>
      <div><small>Gastos y retiros</small><b>{money(r.egresos)}</b></div>
      <span className="caja-op">=</span>
      <div className="caja-cuadre-total"><small>Efectivo esperado</small><b>{money(r.efectivoEsperado)}</b></div>
    </div>
    <div className="caja-cards">{[
      ['Dinero inicial',r.dineroInicial],['Ventas en efectivo',r.ventasEfectivo],
      ['Ventas por transferencia',r.ventasTransferencia],['Ventas por otros medios',r.ventasOtros],
      ['Ingresos adicionales de efectivo',r.ingresos],['Gastos y retiros de efectivo',r.egresos],
      ['Total vendido durante el turno',r.totalVendido],['Efectivo esperado en caja',r.efectivoEsperado]
    ].map(([label,value],i)=><div key={label} className={`panel caja-card ${i===7?'caja-expected':''} ${i===6?'caja-total':''}`}><span>{label}</span><strong>{money(value)}</strong>{i===6&&<small>Ventas de todos los medios. No representa ganancia.</small>}{i===7&&<small>Dinero físico que debería haber.</small>}</div>)}</div>
    <p className="muted caja-formula">Las transferencias y otros pagos digitales no agregan efectivo: se controlan aparte.</p>
    {Number(r.ventasFiado)>0&&<p className="muted caja-formula">Fiado en este turno: <b>{money(r.ventasFiado)}</b>. Es mercadería entregada sin cobrar: no suma al efectivo ni al total vendido. Cuando el cliente paga, entra como "Cobro de fiado".</p>}
    <details className="panel caja-digitales"><summary>Movimientos manuales digitales</summary><p className="muted">Ingresos y egresos registrados manualmente. Se muestran separados de las ventas digitales y no cambian el efectivo esperado ni el total vendido.</p><div className="table-scroll"><table className="caja-tabla"><thead><tr><th>Medio de pago</th><th>Ingresos manuales</th><th>Egresos manuales</th></tr></thead><tbody>{caja.movimientosManualesDigitales?.map(m=><tr key={m.medioPago}><td data-label="Medio">{medio(m.medioPago)}</td><td data-label="Ingresos">{money(m.ingresos)}</td><td data-label="Egresos">{money(m.egresos)}</td></tr>)}</tbody></table></div></details>
    {caja.advertencias?.map(a=><p className="notice" key={a}>{a}</p>)}</>;
}
function Movimientos({data,onPage,busy}) {
  const cols=['Fecha y hora','Tipo de operación','Descripción o motivo','Usuario responsable','Medio de pago','Importe','Efecto en efectivo'];
  return <section className="panel"><h2>Movimientos del turno</h2><p className="muted">Cada venta aparece una vez. Su anulación, si existe, se muestra por separado para explicar el reintegro.</p><div className="table-scroll"><table className="caja-tabla"><thead><tr>{cols.map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{data?.registros?.length?data.registros.map(m=><tr key={m.id} className={Number(m.efectoEfectivo)<0?'caja-negativo':''}><td data-label={cols[0]}>{date(m.fecha)}</td><td data-label={cols[1]}>{m.tipo}</td><td data-label={cols[2]}>{descripcionMovimiento(m)}</td><td data-label={cols[3]}>{m.responsable||'Usuario no disponible'}</td><td data-label={cols[4]}>{medioMovimiento(m)}</td><td data-label={cols[5]}>{money(m.importe)}</td><td data-label={cols[6]}>{Number(m.efectoEfectivo)>0?'+':''}{money(m.efectoEfectivo)}</td></tr>):<tr><td colSpan="7">Todavía no hay movimientos en este turno.</td></tr>}</tbody></table></div>{data&&<Paginacion {...data} onChange={onPage} busy={busy}/>}</section>;
}
export default function CajaPage() {
  const {usuario,esVendedor,modoFacil}=useAuth();
  const [cerrando,setCerrando]=useState(false);
  const [actual,setActual]=useState(null),[historial,setHistorial]=useState(null),[detalle,setDetalle]=useState(null);
  const [page,setPage]=useState(1),[movPage,setMovPage]=useState(1),[detailPage,setDetailPage]=useState(1);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[mensaje,setMensaje]=useState('');
  const [contado,setContado]=useState(''),[observaciones,setObservaciones]=useState(''),[confirmacion,setConfirmacion]=useState(null);
  const [,setReloj]=useState(0);
  const lock=useRef(false),version=useRef(0),detailVersion=useRef(0),dialog=useRef(null);
  const caja=actual?.caja;
  async function load() {
    const v=++version.current;setLoading(true);
    try {
      const [a,h]=await Promise.all([apiFetch(`/cajas/actual?pagina=${movPage}`),apiFetch(`/cajas/historial?pagina=${page}`)]);
      if(v===version.current){recordarCaja(usuario,a.caja);setActual(a);setHistorial(h);setError('');}
    }catch(e){if(v===version.current)setError(e.message);}
    finally{if(v===version.current)setLoading(false);}
  }
  useEffect(()=>{load();return()=>{version.current++;};},[page,movPage]);
  useEffect(()=>{setCerrando(false);setContado('');setObservaciones('');setConfirmacion(null);},[caja?.id]);
  useEffect(()=>{if(confirmacion){dialog.current?.showModal();}else dialog.current?.close();},[confirmacion]);
  // Actualiza "hace X h" del turno cada minuto.
  useEffect(()=>{const t=setInterval(()=>setReloj(n=>n+1),60000);return()=>clearInterval(t);},[]);
  async function verDetalle(id,pagina=1) {
    const v=++detailVersion.current;setBusy(true);setError('');
    try{const d=await apiFetch(`/cajas/${id}?pagina=${pagina}`);if(v===detailVersion.current){setDetalle(d);setDetailPage(pagina);}}
    catch(e){setError(e.message);}finally{if(v===detailVersion.current)setBusy(false);}
  }
  async function ejecutar(url,body,reset) {
    if(lock.current)return;lock.current=true;setBusy(true);setError('');setMensaje('');
    try{const r=await apiFetch(url,{method:'POST',body:JSON.stringify(body)});setMensaje(r.mensaje);reset?.();setConfirmacion(null);setDetalle(null);setMovPage(1);await load();}
    catch(e){setError(e.message);setConfirmacion(null);await load();setError(e.message);}
    finally{lock.current=false;setBusy(false);}
  }
  function prepararCierre(e) {
    e.preventDefault();setError('');
    try{if(pendientes(usuario).length){setError('Tenés ventas offline pendientes en este dispositivo. Sincronizalas desde Ventas antes de cerrar la caja.');return;}}
    catch(e){setError(e.message);return;}
    const resumenConfirmado=Object.fromEntries(['totalVentasEfectivo','totalVentasDigital','totalIngresos','totalEgresos'].map(k=>[k,caja[k]]));
    setConfirmacion({id:caja.id,esperado:caja.saldoFinalEsperado,resumenConfirmado,contado,observaciones});
  }
  const diferencia=(cents(contado)-cents(caja?.saldoFinalEsperado))/100;
  const colsHistorial=['Jornada','Apertura','Cierre','Abrió','Cerró','Dinero inicial','Total vendido','Efectivo esperado','Efectivo contado','Diferencia','Estado','Detalle'];

  const formMovimiento=caja&&<form className="panel" onSubmit={e=>{e.preventDefault();const f=e.currentTarget;ejecutar(`/cajas/${caja.id}/movimiento`,Object.fromEntries(new FormData(f)),()=>f.reset());}}><h2>Registrar movimiento de dinero</h2>{caja.admiteMovimientosDigitales===false&&<p className="notice">Los movimientos por transferencia o billetera virtual todavía no están habilitados. Podés registrar movimientos en efectivo.</p>}<p className="muted">Registrá un ingreso o egreso y elegí el medio utilizado. Solo el efectivo modifica el efectivo esperado. Las ventas se registran automáticamente.</p><div className="form-grid"><label>Tipo<select name="tipo"><option value="ingreso">Ingreso adicional</option><option value="egreso">Gasto o retiro</option></select></label><label>Medio de pago<select name="medioPago" required defaultValue=""><option value="" disabled>Seleccionar medio</option><option value="efectivo">Efectivo</option><option value="transferencia" disabled={caja.admiteMovimientosDigitales===false}>Transferencia</option><option value="billetera_virtual" disabled={caja.admiteMovimientosDigitales===false}>Billetera virtual</option></select></label><label>Importe<input name="monto" type="number" min="0.01" max="9999999999.99" step="0.01" required/></label><label>Motivo obligatorio<input name="motivo" maxLength="255" required pattern=".*\S.*"/></label></div><button className="btn btn-secondary" disabled={busy||loading}>Registrar movimiento</button></form>;
  const formCierre=caja&&<form className="panel caja-cierre" onSubmit={prepararCierre}><h2>Rendir y cerrar caja</h2><p>Lo hace el vendedor al entregar el turno, o el dueño al auditarlo. Contá únicamente el efectivo físico; las transferencias y otros medios se registran por separado.</p><p className="caja-esperado">Efectivo esperado: <strong>{money(caja.saldoFinalEsperado)}</strong></p><div className="form-grid"><label>¿Cuánto efectivo contaste realmente?<input type="number" min="0" max="9999999999.99" step="0.01" required value={contado} onChange={e=>setContado(e.target.value)}/></label><label>Observaciones del cierre (opcional)<textarea value={observaciones} onChange={e=>setObservaciones(e.target.value)} maxLength="2000"/></label></div>{contado!==''&&Number.isFinite(diferencia)&&<Diferencia valor={diferencia}/>}<p className="muted">Sincronizá las ventas pendientes de todos los dispositivos antes de cerrar. Cerrar guarda la rendición; no registra un retiro.</p><button className="btn btn-primary" disabled={busy||loading}>Revisar cierre</button></form>;
  const seccionHistorial=<section className="panel"><h2>Historial de cajas y rendiciones</h2>{esVendedor?<p className="muted">Mostramos los turnos en los que participaste.</p>:<p className="muted">Cada turno figura en la jornada en que se abrió, aunque haya cerrado después de medianoche.</p>}<div className="table-scroll"><table className="caja-tabla caja-historial"><thead><tr>{colsHistorial.map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{historial?.cajas?.length?historial.cajas.map(c=>{const dif=c.diferencia===null?null:Number(c.diferencia);return <tr key={c.id}>
        <td data-label="Jornada"><span className="caja-dia">{jornada(c.fechaApertura)}</span>{cruzaMedianoche(c.fechaApertura,c.fechaCierre)&&<small className="caja-noche"> · {c.fechaCierre?'cerró al día siguiente':'sigue abierta después de medianoche'}</small>}</td>
        <td data-label="Apertura">{date(c.fechaApertura)}</td><td data-label="Cierre">{date(c.fechaCierre)}</td><td data-label="Abrió">{c.usuarioApertura?.nombre||'—'}</td><td data-label="Cerró">{c.usuarioCierre?.nombre||'—'}</td><td data-label="Dinero inicial">{money(c.saldoInicial)}</td><td data-label="Total vendido">{money(c.totalVendido)}</td><td data-label="Efectivo esperado">{money(c.saldoFinalEsperado)}</td><td data-label="Efectivo contado">{c.saldoFinalReal===null?'—':money(c.saldoFinalReal)}</td>
        <td data-label="Diferencia" className={dif===null?'':dif===0?'caja-ok':'caja-mal'}>{dif===null?'—':money(dif)}</td>
        <td data-label="Estado"><span className={`caja-chip ${c.estado==='abierta'?'caja-chip-abierta':'caja-chip-cerrada'}`}>{c.estado}</span></td><td data-label="Detalle"><button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>verDetalle(c.id)}>Ver detalle</button></td></tr>;}):<tr><td colSpan={colsHistorial.length}>No hay turnos para mostrar.</td></tr>}</tbody></table></div>{historial&&<Paginacion {...historial} onChange={setPage} busy={busy||loading}/>}</section>;

  return <div className="caja-page"><div className="caja-cabecera"><div><h1>Caja</h1><p>Controlá el dinero de tu turno y rendí el efectivo al finalizar.</p></div>
      <button type="button" className="btn btn-secondary" disabled={busy||loading} onClick={load}>Actualizar caja</button></div>
    <div aria-live="polite">{error&&<p role="alert" className="error">{error}</p>}{mensaje&&<p role="status" className="success">{mensaje}</p>}</div>
    {loading&&<p role="status">Actualizando caja…</p>}

    {actual&&!caja&&<form className="panel caja-abrir" onSubmit={e=>{e.preventDefault();const f=e.currentTarget;ejecutar('/cajas/abrir',Object.fromEntries(new FormData(f)),()=>f.reset());}}><h2>Abrir caja</h2><p>Indicá cuánto efectivo hay físicamente antes de comenzar a vender. Este dinero se utilizará para calcular la rendición al finalizar el turno.</p><div className="form-grid"><label>Dinero inicial<input name="saldoInicial" type="number" min="0" max="9999999999.99" step="0.01" required/></label><label>Observaciones opcionales<input name="observaciones" maxLength="2000"/></label></div><button className="btn btn-primary" disabled={busy||loading}>Abrir caja</button></form>}

    {/* Modo fácil: primero cuánto tiene que haber y cerrar; lo demás, plegado. */}
    {caja&&modoFacil&&<>
      {cajaVieja(caja)&&<p className="notice caja-vieja" role="status"><strong>Esta caja lleva más de 24 horas abierta.</strong> Conviene rendirla y cerrarla, y abrir una nueva para el próximo turno. Mientras tanto podés seguir vendiendo.</p>}
      <section className="panel caja-facil" aria-label="Resumen del turno actual">
        <p className="caja-facil-hay">Tiene que haber <strong>{money(caja.saldoFinalEsperado)}</strong> en la caja</p>
        <p>Caja abierta desde las <b>{hora(caja.fechaApertura)}</b> · hace {duracion(caja.fechaApertura)} · abrió {caja.usuarioApertura?.nombre||'Usuario no disponible'}</p>
        {!cerrando&&<button type="button" className="mf-btn mf-btn-principal" disabled={busy||loading} onClick={()=>setCerrando(true)}>Cerrar caja</button>}
      </section>
      {cerrando&&formCierre}
      <details className="panel caja-plegado"><summary>Ver detalle</summary><Resumen caja={caja}/><Movimientos data={actual.movimientos} onPage={setMovPage} busy={busy||loading}/></details>
      <details className="panel caja-plegado caja-repite"><summary>Registrar movimiento de dinero</summary>{formMovimiento}</details>
    </>}

    {caja&&!modoFacil&&<><section aria-label="Resumen del turno actual">
        <div className="caja-estado">
          <span className="caja-chip caja-chip-abierta">● Abierta</span>
          <h2>Caja abierta — turno actual</h2>
          <p>Desde las <b>{hora(caja.fechaApertura)}</b> · hace {duracion(caja.fechaApertura)} · abrió {caja.usuarioApertura?.nombre||'Usuario no disponible'}</p>
          <p className="caja-jornada">Jornada del <b>{jornada(caja.fechaApertura)}</b>{cruzaMedianoche(caja.fechaApertura)&&<span className="caja-chip caja-chip-noche">Cruzó la medianoche: las ventas siguen en este turno</span>}</p>
          <p className="muted">Apertura: {date(caja.fechaApertura)}</p>
        </div>
        {cajaVieja(caja)&&<p className="notice caja-vieja" role="status"><strong>Esta caja lleva más de 24 horas abierta.</strong> Conviene rendirla y cerrarla, y abrir una nueva para el próximo turno. Mientras tanto podés seguir vendiendo.</p>}
        <Resumen caja={caja}/>
      </section>

      <div className="caja-acciones">
        {formMovimiento}

        {formCierre}
      </div>

      <Movimientos data={actual.movimientos} onPage={setMovPage} busy={busy||loading}/></>}

    {modoFacil?<details className="panel caja-plegado caja-repite"><summary>Historial de cajas y rendiciones</summary>{seccionHistorial}</details>:seccionHistorial}

    {detalle&&<section className="caja-detail" aria-label="Detalle del turno"><div className="toolbar"><h2>Detalle del turno #{detalle.caja.id} · {detalle.caja.estado}</h2><button type="button" className="btn btn-secondary" onClick={()=>{detailVersion.current++;setDetalle(null);setBusy(false);}}>Ocultar detalle</button></div><p>Jornada del {jornada(detalle.caja.fechaApertura)}. Abrió {detalle.caja.usuarioApertura?.nombre||'—'} · {date(detalle.caja.fechaApertura)}. Cerró {detalle.caja.usuarioCierre?.nombre||'—'} · {date(detalle.caja.fechaCierre)}.</p><Resumen caja={detalle.caja}/>{detalle.caja.estado==='cerrada'&&<><p>Efectivo contado: <strong>{money(detalle.caja.saldoFinalReal)}</strong></p><Diferencia valor={Number(detalle.caja.diferencia)}/></>}{detalle.caja.observaciones&&<p className="caja-observaciones">Observaciones: {detalle.caja.observaciones}</p>}<Movimientos data={{...detalle.movimientos,pagina:detailPage}} onPage={p=>verDetalle(detalle.caja.id,p)} busy={busy}/></section>}

    <dialog ref={dialog} className="panel caja-dialog" onCancel={()=>setConfirmacion(null)} aria-labelledby="caja-confirm-title">{confirmacion&&<><h2 id="caja-confirm-title">Confirmar rendición del turno</h2><p>Dinero inicial: {money(caja?.saldoInicial)} · Ventas en efectivo: {money(caja?.resumen.ventasEfectivo)}</p><p>Ingresos adicionales: {money(caja?.totalIngresos)} · Gastos y retiros: {money(caja?.totalEgresos)}</p><p>Transferencias: {money(caja?.resumen.ventasTransferencia)} · Otros medios: {money(caja?.resumen.ventasOtros)}</p><p>Efectivo esperado: <strong>{money(confirmacion.esperado)}</strong></p><p>Efectivo contado: <strong>{money(confirmacion.contado)}</strong></p><Diferencia valor={(cents(confirmacion.contado)-cents(confirmacion.esperado))/100}/><p className="caja-observaciones">Observaciones: {confirmacion.observaciones||'Sin observaciones'}</p><p>Verificá que todos los dispositivos hayan sincronizado sus ventas. La rendición quedará guardada a tu nombre.</p><div className="toolbar"><button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>setConfirmacion(null)}>Volver a revisar</button><button className="btn btn-primary" type="button" disabled={busy} onClick={()=>ejecutar(`/cajas/${confirmacion.id}/cerrar`,{saldoFinalReal:confirmacion.contado,esperadoConfirmado:confirmacion.esperado,resumenConfirmado:confirmacion.resumenConfirmado,observaciones:confirmacion.observaciones})}>{busy?'Guardando…':'Confirmar cierre de caja'}</button></div></>}</dialog>
  </div>;
}
