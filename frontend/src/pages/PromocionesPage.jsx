import React,{useState} from 'react';
import {Gift, Package, Plus, Trash2} from 'lucide-react';
import {apiFetch} from '../services/api';
import {useResource,Aviso,money} from '../components/ComercioUI';
import {useAuth} from '../context/AuthContext';
import {configRubro} from '../services/rubros';
import '../styles/promociones.css';

const MEDIOS=[['','Cualquier medio'],['efectivo','Efectivo'],['transferencia','Transferencia'],['debito','Débito'],['credito','Crédito'],['mercado_pago','Mercado Pago']];
const num=v=>Number(String(v??'').replace(',','.'));
const filaVacia=()=>({productoId:'',presentacionId:'',cantidad:'1'});

export default function PromocionesPage(){
  const products=useResource('/productos'),promos=useResource('/promociones');
  // Ejemplos de los textos de ayuda según el rubro del negocio.
  const ejemplo=configRubro(useAuth()?.usuario?.forrajeria?.rubro).promo;
  const productos=products.data?.productos||[];
  const [modo,setModo]=useState('producto');
  const [error,setError]=useState(''),[mensaje,setMensaje]=useState(''),[busy,setBusy]=useState(false);

  // Promoción de un producto: mismos campos que antes, con resumen como el combo.
  const simpleVacia=()=>({nombre:'',productoId:'',presentacionId:'',tipo:'cantidad_x_precio',cantidadMinima:'2',precioFijo:'',porcentajeDescuento:'',medioPago:''});
  const [simple,setSimple]=useState(simpleVacia);
  const cambiarSimple=cambios=>setSimple(s=>({...s,...cambios}));
  const productoSimple=productos.find(p=>String(p.id)===String(simple.productoId));
  const presSimple=(productoSimple?.presentaciones||[]).find(x=>String(x.id)===String(simple.presentacionId));
  const precioUnitario=productoSimple?num(presSimple?presSimple.precioVenta:productoSimple.precioVenta):null;
  const normalSimple=precioUnitario!==null&&num(simple.cantidadMinima)>0?precioUnitario*num(simple.cantidadMinima):0;
  const promoSimple=simple.tipo==='porcentaje'?normalSimple*(1-num(simple.porcentajeDescuento)/100):num(simple.precioFijo);
  const ahorroSimple=normalSimple-promoSimple;
  const erroresSimple=[];
  if(!simple.nombre.trim())erroresSimple.push('Poné un nombre a la promoción.');
  if(!simple.productoId)erroresSimple.push('Elegí el producto.');
  if(!(num(simple.cantidadMinima)>0))erroresSimple.push('La cantidad debe ser mayor que cero.');
  if(simple.tipo==='porcentaje'){if(!(num(simple.porcentajeDescuento)>0&&num(simple.porcentajeDescuento)<=100))erroresSimple.push('Indicá un descuento entre 0 y 100 %.');}
  else if(!(num(simple.precioFijo)>0))erroresSimple.push('Indicá el precio de la promoción.');
  else if(normalSimple>0&&ahorroSimple<=0)erroresSimple.push('El precio de la promoción debe ser menor que el precio normal.');
  async function crearSimple(e){
    e.preventDefault();if(erroresSimple.length||busy)return;setBusy(true);setMensaje('');
    try{
      const decimal=v=>String(v).replace(',','.');
      const b={nombre:simple.nombre.trim(),productoId:simple.productoId,presentacionId:simple.presentacionId,tipo:simple.tipo,cantidadMinima:decimal(simple.cantidadMinima),medioPago:simple.medioPago,
        ...(simple.tipo==='porcentaje'?{porcentajeDescuento:decimal(simple.porcentajeDescuento)}:{precioFijo:decimal(simple.precioFijo)})};
      await apiFetch('/promociones',{method:'POST',body:JSON.stringify(b)});await promos.load();setError('');setMensaje('Promoción creada. Se aplica sola en el carrito.');setSimple(simpleVacia());
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }

  // Combo de varios productos.
  const [combo,setCombo]=useState({nombre:'',precioFijo:'',medioPago:'',items:[filaVacia(),filaVacia()]});
  const presentacionesDe=id=>productos.find(p=>String(p.id)===String(id))?.presentaciones||[];
  const precioItem=it=>{const pr=presentacionesDe(it.productoId).find(x=>String(x.id)===String(it.presentacionId));return pr?num(pr.precioVenta)*num(it.cantidad):null;};
  const precioNormal=combo.items.reduce((s,it)=>s+(precioItem(it)||0),0);
  const ahorro=precioNormal-num(combo.precioFijo);
  const cambiarItem=(i,cambios)=>setCombo(c=>({...c,items:c.items.map((it,j)=>j===i?{...it,...cambios}:it)}));
  const erroresCombo=[];
  if(!combo.nombre.trim())erroresCombo.push('Poné un nombre al combo.');
  if(combo.items.some(it=>!it.productoId||!it.presentacionId))erroresCombo.push('Elegí producto y presentación en cada fila.');
  if(combo.items.some(it=>!(num(it.cantidad)>0)))erroresCombo.push('Cada cantidad debe ser mayor que cero.');
  if(new Set(combo.items.map(it=>`${it.productoId}:${it.presentacionId}`)).size!==combo.items.length)erroresCombo.push('Hay un producto repetido: sumá la cantidad en una sola fila.');
  if(!(num(combo.precioFijo)>0))erroresCombo.push('Indicá el precio del combo.');
  else if(precioNormal>0&&ahorro<=0)erroresCombo.push('El precio del combo debe ser menor que el precio normal.');
  async function crearCombo(e){
    e.preventDefault();if(erroresCombo.length||busy)return;setBusy(true);setMensaje('');
    try{
      await apiFetch('/promociones',{method:'POST',body:JSON.stringify({tipo:'combo',nombre:combo.nombre.trim(),precioFijo:String(combo.precioFijo).replace(',','.'),medioPago:combo.medioPago,
        items:combo.items.map(it=>({productoId:Number(it.productoId),presentacionId:Number(it.presentacionId),cantidad:String(it.cantidad).replace(',','.')}))})});
      await promos.load();setError('');setMensaje('Combo creado. Se aplica solo cuando el carrito tiene todos sus productos.');
      setCombo({nombre:'',precioFijo:'',medioPago:'',items:[filaVacia(),filaVacia()]});
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }

  async function alternar(p){
    try{await apiFetch(`/promociones/${p.id}/estado`,{method:'PUT',body:JSON.stringify({activa:!p.activa})});await promos.load();}
    catch(err){setError(err.message);}
  }

  const describir=p=>p.tipo==='combo'
    ?`Combo por ${money(p.precioFijo)}`
    :p.tipo==='porcentaje'?`${Number(p.porcentajeDescuento)}% desde ${Number(p.cantidadMinima)}`:`${Number(p.cantidadMinima)} por ${money(p.precioFijo)}`;

  return <div className="promos">
    <h1>Promociones</h1>
    <p>El carrito aplica sola la mejor promoción compatible, también al escanear con el celular. Las promociones no se acumulan.</p>
    <Aviso error={error||products.error||promos.error} mensaje={mensaje}/>

    <div className="promos-pestanas" role="tablist" aria-label="Tipo de promoción">
      <button type="button" role="tab" aria-selected={modo==='producto'} className={modo==='producto'?'activa':''} onClick={()=>setModo('producto')}><Package size={16}/> Un producto</button>
      <button type="button" role="tab" aria-selected={modo==='combo'} className={modo==='combo'?'activa':''} onClick={()=>setModo('combo')}><Gift size={16}/> Combo de varios productos</button>
    </div>

    {modo==='producto'&&<form className="panel promos-form" onSubmit={crearSimple} aria-label="Nueva promoción de un producto">
      <h2>Promoción de un producto</h2>
      <p className="muted">{ejemplo.simple}</p>
      <div className="form-grid">
        <label>Nombre de la promoción<input aria-label="Nombre de la promoción" maxLength={160} value={simple.nombre} onChange={e=>cambiarSimple({nombre:e.target.value})} placeholder={ejemplo.simpleNombre}/></label>
        <label>Medio de pago<select aria-label="Medio de pago de la promoción" value={simple.medioPago} onChange={e=>cambiarSimple({medioPago:e.target.value})}>{MEDIOS.filter(([v])=>v!=='mercado_pago').map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      </div>

      <div className="promos-tipo" role="radiogroup" aria-label="Tipo de promoción">
        <button type="button" role="radio" aria-checked={simple.tipo==='cantidad_x_precio'} className={simple.tipo==='cantidad_x_precio'?'activa':''} onClick={()=>cambiarSimple({tipo:'cantidad_x_precio'})}><strong>Precio especial por cantidad</strong><small>Ej.: llevando 5 kg, $5.000</small></button>
        <button type="button" role="radio" aria-checked={simple.tipo==='porcentaje'} className={simple.tipo==='porcentaje'?'activa':''} onClick={()=>cambiarSimple({tipo:'porcentaje'})}><strong>% de descuento</strong><small>Ej.: llevando 3 o más, 10 % menos</small></button>
      </div>

      <div className="promos-items">
        <div className="promos-item promos-item-simple">
          <span className="promos-item-num">1</span>
          <label>Producto<select aria-label="Producto de la promoción" value={simple.productoId} onChange={e=>cambiarSimple({productoId:e.target.value,presentacionId:''})}>
            <option value="">Seleccionar…</option>{productos.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
          <label>Presentación<select aria-label="Presentación de la promoción" value={simple.presentacionId} onChange={e=>cambiarSimple({presentacionId:e.target.value})}>
            <option value="">Unidad base{productoSimple?` · ${money(productoSimple.precioVenta)}`:''}</option>
            {presentacionesDe(simple.productoId).map(pr=><option key={pr.id} value={pr.id}>{pr.nombre} · {money(pr.precioVenta)}</option>)}</select></label>
          <label>{simple.tipo==='porcentaje'?'Desde (cantidad)':'Cantidad'}<input aria-label="Cantidad de la promoción" inputMode="decimal" value={simple.cantidadMinima} onChange={e=>cambiarSimple({cantidadMinima:e.target.value})}/></label>
          <span className="promos-item-precio">{normalSimple>0?money(normalSimple):'—'}</span>
        </div>
      </div>

      <div className="promos-resumen">
        <span>Precio normal: <b>{money(normalSimple)}</b></span>
        {simple.tipo==='porcentaje'
          ?<label>Descuento %<input aria-label="Porcentaje de descuento" inputMode="decimal" value={simple.porcentajeDescuento} onChange={e=>cambiarSimple({porcentajeDescuento:e.target.value})}/></label>
          :<label>Precio de la promoción<input aria-label="Precio de la promoción" inputMode="decimal" value={simple.precioFijo} onChange={e=>cambiarSimple({precioFijo:e.target.value})}/></label>}
        {simple.tipo==='porcentaje'&&normalSimple>0&&num(simple.porcentajeDescuento)>0&&<span>Queda en: <b>{money(promoSimple)}</b></span>}
        <span className={ahorroSimple>0?'promos-ahorro':'promos-sin-ahorro'}>Ahorro del cliente: <b>{normalSimple>0&&(simple.tipo==='porcentaje'?num(simple.porcentajeDescuento)>0:num(simple.precioFijo)>0)?money(ahorroSimple):'—'}</b></span>
      </div>

      {erroresSimple.length>0&&(simple.nombre||simple.productoId||simple.precioFijo||simple.porcentajeDescuento)&&<ul className="promos-errores" role="alert">{erroresSimple.map(x=><li key={x}>{x}</li>)}</ul>}
      <div className="toolbar"><button className="btn btn-primary" disabled={busy||erroresSimple.length>0}>Crear promoción</button></div>
    </form>}

    {modo==='combo'&&<form className="panel promos-form" onSubmit={crearCombo} aria-label="Nuevo combo">
      <h2>Combo de varios productos</h2>
      <p className="muted">{ejemplo.combo}</p>
      <div className="form-grid">
        <label>Nombre del combo<input aria-label="Nombre del combo" maxLength={160} value={combo.nombre} onChange={e=>setCombo(c=>({...c,nombre:e.target.value}))} placeholder="Ej.: Combo perro grande"/></label>
        <label>Medio de pago<select aria-label="Medio de pago del combo" value={combo.medioPago} onChange={e=>setCombo(c=>({...c,medioPago:e.target.value}))}>{MEDIOS.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
      </div>

      <div className="promos-items">
        {combo.items.map((it,i)=>{const pres=presentacionesDe(it.productoId),precio=precioItem(it);return <div className="promos-item" key={i}>
          <span className="promos-item-num">{i+1}</span>
          <label>Producto<select aria-label={`Producto ${i+1}`} value={it.productoId} onChange={e=>{const p=productos.find(x=>String(x.id)===e.target.value);cambiarItem(i,{productoId:e.target.value,presentacionId:p?.presentaciones?.[0]?String(p.presentaciones[0].id):''});}}>
            <option value="">Seleccionar…</option>{productos.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
          <label>Presentación<select aria-label={`Presentación ${i+1}`} value={it.presentacionId} onChange={e=>cambiarItem(i,{presentacionId:e.target.value})}>
            <option value="">Elegir…</option>{pres.map(pr=><option key={pr.id} value={pr.id}>{pr.nombre} · {money(pr.precioVenta)}</option>)}</select></label>
          <label>Cantidad<input aria-label={`Cantidad ${i+1}`} inputMode="decimal" value={it.cantidad} onChange={e=>cambiarItem(i,{cantidad:e.target.value})}/></label>
          <span className="promos-item-precio">{precio!==null?money(precio):'—'}</span>
          <button type="button" className="promos-quitar" aria-label={`Quitar producto ${i+1}`} disabled={combo.items.length<=2} onClick={()=>setCombo(c=>({...c,items:c.items.filter((_,j)=>j!==i)}))}><Trash2 size={16}/></button>
        </div>;})}
        <button type="button" className="btn btn-secondary" disabled={combo.items.length>=10} onClick={()=>setCombo(c=>({...c,items:[...c.items,filaVacia()]}))}><Plus size={15}/> Agregar producto</button>
      </div>

      <div className="promos-resumen">
        <span>Precio normal: <b>{money(precioNormal)}</b></span>
        <label>Precio del combo<input aria-label="Precio del combo" inputMode="decimal" value={combo.precioFijo} onChange={e=>setCombo(c=>({...c,precioFijo:e.target.value}))}/></label>
        <span className={ahorro>0?'promos-ahorro':'promos-sin-ahorro'}>Ahorro del cliente: <b>{num(combo.precioFijo)>0?money(ahorro):'—'}</b></span>
      </div>

      {erroresCombo.length>0&&(combo.nombre||combo.precioFijo)&&<ul className="promos-errores" role="alert">{erroresCombo.map(x=><li key={x}>{x}</li>)}</ul>}
      <div className="toolbar"><button className="btn btn-primary" disabled={busy||erroresCombo.length>0}>Crear combo</button></div>
    </form>}

    <section className="panel">
      <h2>Promociones creadas</h2>
      {!(promos.data?.promociones||[]).length&&<p className="muted">Todavía no hay promociones.</p>}
      <div className="promos-lista">
        {(promos.data?.promociones||[]).map(p=><article key={p.id} className={`promos-card${p.activa?'':' inactiva'}`}>
          <div className="promos-card-titulo">{p.tipo==='combo'?<Gift size={18}/>:<Package size={18}/>}<strong>{p.nombre}</strong><span className={p.activa?'promos-estado activa':'promos-estado'}>{p.activa?'Activa':'Inactiva'}</span></div>
          <p>{describir(p)} · {MEDIOS.find(([v])=>v===(p.medioPago||''))?.[1]||p.medioPago}</p>
          {p.tipo==='combo'&&<ul>{(p.items||[]).map(i=><li key={`${i.productoId}-${i.presentacionId}`}>{Number(i.cantidad).toLocaleString('es-AR',{maximumFractionDigits:3})} × {i.producto} {i.presentacion&&`(${i.presentacion})`}</li>)}</ul>}
          <button type="button" className="btn btn-secondary" onClick={()=>alternar(p)}>{p.activa?'Desactivar':'Activar'}</button>
        </article>)}
      </div>
    </section>
  </div>;
}
