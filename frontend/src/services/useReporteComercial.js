import {useCallback,useEffect,useRef,useState} from 'react';
import {apiFetch} from './api';
export default function useReporteComercial(url){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),secuencia=useRef(0);
  const load=useCallback(async()=>{
    const id=++secuencia.current;setLoading(true);
    try{const r=await apiFetch(url);if(id===secuencia.current){setData(r);setError('');}return r;}
    catch(e){if(id===secuencia.current)setError(e.message);}
    finally{if(id===secuencia.current)setLoading(false);}
  },[url]);
  useEffect(()=>{load();return()=>{secuencia.current++;};},[load]);
  return {data,error,loading,load};
}
