import {useCallback,useEffect,useRef,useState} from 'react';
import {apiFetch} from './api';
export default function useProductosInventario(url) {
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const secuencia=useRef(0);
  const load=useCallback(async()=>{
    const numero=++secuencia.current;setLoading(true);
    try { const r=await apiFetch(url); if(numero===secuencia.current){setData(r);setError('');} return r; }
    catch(e){if(numero===secuencia.current)setError(e.message);}
    finally{if(numero===secuencia.current)setLoading(false);}
  },[url]);
  useEffect(()=>{load();return()=>{secuencia.current++;};},[load]);
  return {data,error,loading,load};
}
