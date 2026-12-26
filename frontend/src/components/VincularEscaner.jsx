import React,{useEffect,useRef,useState} from 'react';
// La librería del QR se descarga recién al vincular un celular.
const cargarQR=()=>import('qrcode').then(m=>m.default);
import {apiFetch} from '../services/api';
export default function VincularEscaner({onCodigo,onCerrar}){
  const [session,setSession]=useState(null),[qr,setQR]=useState(''),[url,setURL]=useState(import.meta.env.VITE_PUBLIC_URL||window.location.origin),[error,setError]=useState(''),[connected,setConnected]=useState(false);
  const last=useRef(0),callback=useRef(onCodigo);callback.current=onCodigo;
  async function crear(){try{const base=new URL(url);if(!['http:','https:'].includes(base.protocol))throw new Error('Dirección inválida.');const s=await apiFetch('/escaner/sesiones',{method:'POST',body:'{}'});last.current=0;setSession(s);setConnected(false);setQR(await (await cargarQR()).toDataURL(`${base.origin}/escaner#${s.token}`,{width:240}));setError('');}catch(e){setError(e.message);}}
  useEffect(()=>{if(!session)return;let closed=false,busy=false;
    async function poll(){if(busy)return;busy=true;try{const r=await apiFetch(`/escaner/sesiones/${session.id}?desde=${last.current}`);if(closed)return;setConnected(r.conectado);for(const event of r.eventos){if(event.id<=last.current)continue;last.current=event.id;callback.current(event.codigo);}}catch(e){if(!closed)setError(e.message);}finally{busy=false;}}
    const timer=setInterval(poll,600);poll();return()=>{closed=true;clearInterval(timer);apiFetch(`/escaner/sesiones/${session.id}`,{method:'DELETE'}).catch(()=>{});};
  },[session]);
  return <section className="panel scan-panel"><h3>Vincular celular como escáner</h3><p>El celular envía lecturas a este carrito; el cobro se confirma en la computadora.</p><label>Dirección del sistema accesible desde el celular<input value={url} onChange={e=>setURL(e.target.value)}/></label><p className="muted">Para usar la cámara del celular necesitás una dirección HTTPS accesible en ambos dispositivos. 127.0.0.1 y localhost apuntan al propio dispositivo.</p>{error&&<p className="error" role="alert">{error}</p>}<div className="toolbar"><button className="btn btn-secondary" onClick={crear}>Generar QR temporal</button><button className="btn btn-secondary" onClick={onCerrar}>Desvincular y cerrar</button></div>{qr&&<><img className="scanner-qr" src={qr} alt="QR temporal para vincular el celular"/><p>{connected?'Celular conectado':'Esperando celular…'} · Vence {new Date(session.venceEl).toLocaleTimeString('es-AR',{hourCycle:'h23'})}</p></>}</section>;
}
