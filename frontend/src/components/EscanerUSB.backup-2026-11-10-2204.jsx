import React,{useEffect,useRef,useState} from 'react';
export default function EscanerUSB({onCodigo}){
  const [value,setValue]=useState(''),callback=useRef(onCodigo);callback.current=onCodigo;
  useEffect(()=>{
    let buffer='',last=0;
    function key(e){
      if(e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
      if(e.target.closest?.('input,textarea,select,[contenteditable="true"]')){buffer='';return;}
      const now=performance.now();if(now-last>100)buffer='';last=now;
      if(e.key==='Enter'){if(buffer.length>=3){e.preventDefault();callback.current(buffer);}buffer='';}
      else if(e.key.length===1){buffer+=e.key;if(buffer.length>100)buffer='';}
    }
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[]);
  return <form className="toolbar" onSubmit={e=>{e.preventDefault();if(value.trim()){onCodigo(value.trim());setValue('');}}}><label>Código de barras · lector USB o entrada manual<input className="scan-code" autoFocus autoComplete="off" value={value} onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.stopPropagation();}} placeholder="Escaneá y presioná Enter"/></label><button className="btn btn-secondary" type="submit">Agregar código</button></form>;
}
