import React,{useEffect,useState} from 'react';
import {apiFetch} from '../services/api';
import {useAuth} from '../context/AuthContext';
import {importesFaciles,mensajeFacil,pesos} from '../services/mensajesFaciles';
// En modo fácil, sin ",00".
export const money=v=>importesFaciles()?pesos(v):Number(v||0).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
export const cantidad=v=>Number(v||0).toLocaleString('es-AR',{maximumFractionDigits:3});
export function useResource(url){const [data,setData]=useState(null),[error,setError]=useState('');async function load(){try{const r=await apiFetch(url);setData(r);setError('');return r;}catch(e){setError(e.message);}}useEffect(()=>{load();},[url]);return {data,error,load};}
export function Aviso({error,mensaje}){const facil=useAuth()?.modoFacil;return <>{error&&<p role="alert" className="error">{facil?mensajeFacil(error):error}</p>}{mensaje&&<p role="status" className="success">{mensaje}</p>}</>;}
export function Campo({label,...props}){return <label>{label}<input {...props}/></label>;}

