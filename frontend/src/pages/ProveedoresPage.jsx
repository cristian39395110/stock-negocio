import React,{useState} from 'react';
import {Mail, MapPin, MessageCircle, Pencil, Phone, Plus, Search, Truck, X} from 'lucide-react';
import {useResource,Aviso} from '../components/ComercioUI';
import {apiFetch} from '../services/api';
import {useAuth} from '../context/AuthContext';
import ProveedorCampos,{proveedorVacio,enlaceWhatsApp} from '../components/ProveedorCampos';
import '../styles/proveedores.css';

const normalizar=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');

export default function ProveedoresPage() {
  const resource=useResource('/proveedores'), {esDueno,esSuperadmin}=useAuth();
  const [datos,setDatos]=useState(proveedorVacio),[id,setId]=useState(null),[abierto,setAbierto]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[mensaje,setMensaje]=useState(''),[busqueda,setBusqueda]=useState('');
  const autorizado=esDueno || esSuperadmin;
  const proveedores=resource.data?.proveedores || [];
  const q=normalizar(busqueda);
  const visibles=q?proveedores.filter(p=>normalizar([p.nombre,p.cuit,p.telefono,p.whatsapp,p.email,p.direccion].join(' ')).includes(q)):proveedores;

  function abrir(p) {
    setDatos(p?{...proveedorVacio,...p}:proveedorVacio);setId(p?.id||null);setAbierto(true);setError('');setMensaje('');
  }
  function cerrar() { if(busy)return; setAbierto(false);setId(null);setDatos(proveedorVacio); }
  async function guardar(e) {
    e.preventDefault(); if(busy) return; setBusy(true); setError('');
    try {
      const r=await apiFetch(id?`/proveedores/${id}`:'/proveedores',{method:id?'PUT':'POST',body:JSON.stringify(datos)});
      setMensaje(r.mensaje);setAbierto(false);setId(null);setDatos(proveedorVacio);await resource.load();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }

  return <div className="prov">
    <div className="prov-cabecera">
      <div><h1>Proveedores</h1><p className="muted">Contactos de tu negocio: llamalos, escribiles por WhatsApp o mandales un correo desde acá.</p></div>
      {autorizado && <button type="button" className="btn btn-primary" onClick={()=>abrir(null)}><Plus size={16}/> Nuevo proveedor</button>}
    </div>
    <Aviso error={!abierto && (error || resource.error)} mensaje={mensaje}/>

    <div className="panel prov-barra">
      <label className="prov-buscar"><Search size={16}/><input aria-label="Buscar proveedor" placeholder="Buscar por nombre, CUIT, teléfono…" value={busqueda} onChange={e=>setBusqueda(e.target.value)}/></label>
      <span className="muted">{visibles.length} de {proveedores.length} proveedores</span>
    </div>

    {!resource.data && !resource.error && <p className="muted">Cargando proveedores…</p>}
    {resource.data && !proveedores.length && <div className="panel prov-vacio"><Truck size={28}/><p>Todavía no cargaste proveedores.</p>{autorizado&&<button type="button" className="btn btn-primary" onClick={()=>abrir(null)}><Plus size={16}/> Agregar el primero</button>}</div>}
    {proveedores.length>0 && !visibles.length && <p className="muted">No hay proveedores con esa búsqueda.</p>}

    <div className="prov-lista">
      {visibles.map(p=>{const wa=enlaceWhatsApp(p.whatsapp);return <article key={p.id} className="prov-card" aria-label={`Proveedor ${p.nombre}`}>
        <div className="prov-card-titulo">
          <span className="prov-avatar" aria-hidden="true">{String(p.nombre||'?').trim().charAt(0).toUpperCase()}</span>
          <div><strong>{p.nombre}</strong>{p.cuit&&<small>CUIT {p.cuit}</small>}</div>
          {autorizado&&<button type="button" className="prov-editar" aria-label={`Editar ${p.nombre}`} title="Editar proveedor" disabled={busy} onClick={()=>abrir(p)}><Pencil size={16}/></button>}
        </div>
        <div className="prov-contacto">
          {p.telefono&&<a className="prov-chip" href={`tel:${String(p.telefono).replace(/[^\d+]/g,'')}`}><Phone size={14}/> {p.telefono}</a>}
          {wa?<a className="prov-chip prov-chip-wa" href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={14}/> WhatsApp</a>:p.whatsapp&&<span className="prov-chip"><MessageCircle size={14}/> {p.whatsapp}</span>}
          {p.email&&<a className="prov-chip" href={`mailto:${p.email}`}><Mail size={14}/> {p.email}</a>}
          {!p.telefono&&!p.whatsapp&&!p.email&&<span className="muted">Sin datos de contacto</span>}
        </div>
        {p.direccion&&<p className="prov-dato"><MapPin size={14}/> {p.direccion}</p>}
        {p.observaciones&&<p className="prov-notas">{p.observaciones}</p>}
      </article>;})}
    </div>

    {abierto && <div className="prov-modal" role="dialog" aria-modal="true" aria-label={id?'Editar proveedor':'Nuevo proveedor'} onKeyDown={e=>{if(e.key==='Escape')cerrar();}}>
      <form className="prov-modal-caja" onSubmit={guardar}>
        <div className="prov-modal-titulo"><h2>{id?'Editar proveedor':'Nuevo proveedor'}</h2><button type="button" className="prov-cerrar" aria-label="Cerrar" disabled={busy} onClick={cerrar}><X size={18}/></button></div>
        {error&&<p className="error" role="alert">{error}</p>}
        <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><div className="form-grid">
          <ProveedorCampos datos={datos} onChange={(campo,valor)=>setDatos(actual=>({...actual,[campo]:valor}))}/>
        </div></fieldset>
        <div className="prov-modal-acciones">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={cerrar}>Cancelar</button>
          <button className="btn btn-primary" disabled={busy}>{busy?'Guardando…':'Guardar proveedor'}</button>
        </div>
      </form>
    </div>}
  </div>;
}
