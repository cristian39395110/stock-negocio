import React,{useEffect,useRef,useState} from 'react';
// El lector de códigos (ZXing) es pesado: se descarga recién al abrir la cámara.
const cargarLector=()=>Promise.all([import('@zxing/browser'),import('@zxing/library')]);
export default function CamaraEscaner({onCodigo,onCerrar}){
  const video=useRef(null),callback=useRef(onCodigo),last=useRef(null);callback.current=onCodigo;
  const [error,setError]=useState(''),[read,setRead]=useState('');
  useEffect(()=>{
    let disposed=false,controls,stream;
    async function start(){
      try{
        if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('La cámara requiere HTTPS y permiso del navegador. En esta computadora también funciona en localhost.');
        let BrowserMultiFormatReader,BarcodeFormat,DecodeHintType;
        try{[{BrowserMultiFormatReader},{BarcodeFormat,DecodeHintType}]=await cargarLector();}
        catch{throw new Error('No se pudo cargar el lector de códigos. Revisá la conexión e intentá de nuevo.');}
        if(disposed)return;
        const hints=new Map([[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,BarcodeFormat.UPC_A,BarcodeFormat.CODE_128]]]);
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
        if(disposed){stream.getTracks().forEach(t=>t.stop());return;}
        controls=await new BrowserMultiFormatReader(hints,{delayBetweenScanAttempts:150,delayBetweenScanSuccess:350}).decodeFromStream(stream,video.current,(result)=>{
          if(disposed)return;const now=performance.now();
          if(!result){if(last.current&&now-last.current.seen>700)last.current=null;return;}
          const code=result.getText(),same=last.current?.code===code;last.current={code,seen:now};if(same)return;setRead(code);callback.current(code);
        });
        if(disposed)controls.stop();
      }catch(e){if(!disposed)setError(e.message||'No se pudo acceder a la cámara.');}
    }
    start();return()=>{disposed=true;controls?.stop();stream?.getTracks().forEach(t=>t.stop());};
  },[]);
  return <section className="panel scan-panel"><h3>Escanear con cámara</h3>{error&&<p className="error" role="alert">{error}</p>}<video ref={video} className="scanner-video" muted playsInline/><p className="scan-code" role="status">{read}</p><p className="muted">Apuntá al código. Retirá el producto antes de leerlo de nuevo.</p><div className="toolbar"><button type="button" className="btn btn-secondary" onClick={()=>{last.current=null;setRead('');}}>Leer otro igual</button><button type="button" className="btn btn-secondary" onClick={onCerrar}>Cerrar cámara</button></div></section>;
}
