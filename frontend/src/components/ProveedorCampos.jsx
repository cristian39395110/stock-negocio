import React from 'react';
import {Campo} from './ComercioUI';
export const proveedorVacio = {nombre:'',cuit:'',telefono:'',email:'',direccion:'',whatsapp:'',observaciones:''};
export function enlaceWhatsApp(valor) {
  const digitos=String(valor || '').replace(/\D/g,'');
  return /^\d{8,15}$/.test(digitos) ? `https://wa.me/${digitos}` : null;
}
export default function ProveedorCampos({datos,onChange,rapido=false}) {
  return <>
    {[
      ['nombre','Nombre comercial del proveedor',150],['cuit','CUIT del proveedor (opcional)',30],
      ['telefono','Teléfono del proveedor (opcional)',50],['email','Correo del proveedor (opcional)',120],
      ['direccion','Dirección del proveedor (opcional)',255],['whatsapp','WhatsApp del proveedor (opcional)',50]
    ].map(([campo,label,maxLength])=><Campo key={campo} label={label} maxLength={maxLength}
      required={!rapido && campo==='nombre'} inputMode={['telefono','whatsapp'].includes(campo)?'tel':campo==='email'?'email':'text'}
      value={datos[campo] || ''} onChange={e=>onChange(campo,e.target.value)}/>)}
    <label>Observaciones del proveedor (opcional)<textarea aria-label="Observaciones del proveedor (opcional)" rows="3" maxLength={4000}
      value={datos.observaciones || ''} onChange={e=>onChange('observaciones',e.target.value)}/></label>
    <small>WhatsApp: incluí el código de país, por ejemplo +54 9 11 1234 5678.</small>
  </>;
}
