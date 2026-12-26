import React,{useEffect,useState} from 'react';
import {apiFetch} from '../services/api';
export const money=v=>Number(v||0).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
export const cantidad=v=>Number(v||0).toLocaleString('es-AR',{maximumFractionDigits:3});
export function useResource(url){const [data,setData]=useState(null),[error,setError]=useState('');async function load(){try{const r=await apiFetch(url);setData(r);setError('');return r;}catch(e){setError(e.message);}}useEffect(()=>{load();},[url]);return {data,error,load};}
export function Aviso({error,mensaje}){return <>{error&&<p role="alert" className="error">{error}</p>}{mensaje&&<p role="status" className="success">{mensaje}</p>}</>;}
export function Campo({label,...props}){return <label>{label}<input {...props}/></label>;}

