import React,{useEffect,useState,useRef} from 'react';
import CamaraEscaner from '../components/CamaraEscaner';
import '../styles/comercio.css';
export default function EscanerCelularPage(){
  const [token,setToken]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[camera,setCamera]=useState(true);
  const pairing=useRef(null);
  useEffect(()=>{const join=window.location.hash.slice(1);if(!join){setError('Escaneá un QR nuevo desde la computadora.');return;}let cancelled=false;
    if(!pairing.current)pairing.current=fetch('/api/escaner/vincular',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:join})}).then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.mensaje);return b;});
    pairing.current.then(b=>{if(!cancelled){setToken(b.token);window.history.replaceState(null,'','/escaner');setMessage('Vinculado. Podés comenzar a escanear.');}}).catch(e=>{if(!cancelled)setError(e.message);});return()=>{cancelled=true;};
  },[]);
  async function send(code){try{const eventId=crypto.randomUUID();const r=await fetch('/api/escaner/lectura',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({codigo:code,eventId})});const b=await r.json();if(!r.ok)throw new Error(b.mensaje);setMessage(`Código enviado: ${code}`);setError('');}catch(e){setError(e.message);}}
  return <main className="mobile-scanner"><h1>Escáner del celular</h1><p>La venta y el cobro se realizan en la computadora vinculada.</p>{error&&<p className="error" role="alert">{error}</p>}<p className="notice" role="status">{message}</p>{token&&camera&&<CamaraEscaner onCodigo={send} onCerrar={()=>setCamera(false)}/>} {token&&!camera&&<button className="btn btn-primary" onClick={()=>setCamera(true)}>Abrir cámara</button>}<p className="muted">Al cerrar o recargar esta pantalla, generá un QR nuevo para volver a vincular.</p></main>;
}
