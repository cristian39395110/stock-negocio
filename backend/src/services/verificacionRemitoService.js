// Control aritmético de lo que leyó la IA: en cada renglón cantidad × costo unitario tiene que dar el importe.
// No inventa datos: reacomoda renglones solo cuando la cuenta lo prueba y marca lo que no cierra para revisión humana.
const IVAS=[1,1.21,1.105,1.27]; // el importe puede venir con IVA y el precio sin IVA
const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const pesos=v=>'$'+v.toLocaleString('es-AR',{maximumFractionDigits:2});
const cant=v=>v.toLocaleString('es-AR',{maximumFractionDigits:3});

// true = cierra, false = no cierra, null = faltan datos para verificar.
function cierra(cantidad,costo,subtotal){
  if(!num(cantidad)||!num(costo)||!num(subtotal))return null;
  return IVAS.some(f=>Math.abs(cantidad*costo*f-subtotal)<=Math.max(1,subtotal*0.01));
}
const estado=p=>cierra(p.cantidad,p.costoUnitario,p.subtotal);
// La suma de los importes contra el total impreso: solo se tolera redondeo (un peso por renglón).
// Con un margen en % un renglón mal leído pasaba como bien ($950 en un ticket de $1.281.300).
const totalCuadra=(suma,total,renglones)=>num(total)&&IVAS.some(f=>Math.abs(suma*f-total)<=Math.max(1,renglones));

function puntaje(doc){
  const estados=doc.productos.map(estado);
  const subtotales=doc.productos.map(p=>p.subtotal);
  const suma=subtotales.reduce((s,v)=>s+(num(v)?v:0),0);
  return {
    cierran:estados.filter(e=>e===true).length,
    noCierran:estados.filter(e=>e===false).length,
    totalCierra:num(doc.total)&&subtotales.every(num)?totalCuadra(suma,doc.total,subtotales.length):null,
    suma
  };
}

// Error típico de tickets: la línea "cantidad x precio" está arriba de la descripción y la IA la toma
// del renglón vecino, así que queda corrido uno. Puede pasar en todo el ticket o desde la mitad
// (los primeros bien y de ahí para abajo corridos). Se reacomoda cada tramo de renglones seguidos
// que cierran con la cantidad y el precio del vecino, si en el tramo hay 2 o más que hoy no cierran
// (los que cierran de las dos formas, por IVA o precios repetidos, siguen al tramo).
function realinear(doc){
  const ps=doc.productos;
  const tramos=[];
  for(const k of [1,-1]){
    const sirve=ps.map((p,i)=>!!ps[i+k]&&cierra(ps[i+k].cantidad,ps[i+k].costoUnitario,p.subtotal)===true);
    for(let i=0;i<ps.length;i++){
      if(!sirve[i])continue;
      let fin=i;
      while(sirve[fin+1])fin++;
      const malos=ps.slice(i,fin+1).filter(p=>estado(p)!==true).length;
      if(malos>=2)tramos.push({k,ini:i,fin});
      i=fin;
    }
  }
  // Los tramos más largos primero; no se pisan renglones ya usados como destino ni como origen.
  tramos.sort((a,b)=>(b.fin-b.ini)-(a.fin-a.ini));
  const usados=new Set(),elegidos=[];
  for(const t of tramos){
    const filas=[];
    for(let i=t.ini;i<=t.fin;i++)filas.push(i,i+t.k);
    if(filas.some(f=>usados.has(f)))continue;
    filas.forEach(f=>usados.add(f));
    elegidos.push(t);
  }
  if(!elegidos.length)return doc;
  const productos=ps.slice();
  const aviso='No se pudo leer la cantidad ni el precio de este renglón: completalos mirando el comprobante.';
  for(const t of elegidos){
    for(let i=t.ini;i<=t.fin;i++)productos[i]={...ps[i],cantidad:ps[i+t.k].cantidad,costoUnitario:ps[i+t.k].costoUnitario};
    // El vecino que prestó sus datos y queda fuera del tramo se quedó con datos ajenos: se vacía.
    const prestador=t.k===-1?t.ini-1:t.fin+1;
    if(ps[prestador]&&!(prestador>=t.ini&&prestador<=t.fin)&&estado(ps[prestador])!==true&&productos[prestador]===ps[prestador]){
      const p=ps[prestador];
      productos[prestador]={...p,cantidad:null,costoUnitario:null,advertencias:p.advertencias?`${p.advertencias} ${aviso}`:aviso};
    }
  }
  return {...doc,productos,advertencias:[...doc.advertencias,'Se reacomodaron cantidades y precios que la lectura había corrido un renglón (se verificó con los importes). Revisalos igual.']};
}

// Tickets donde cada producto ocupa dos líneas ("200 x 550,00 (21.00)" y "SKIP ULTRA 110.000,00").
// La IA transcribe las líneas tal cual (doc.lineas) y acá se empareja cada "cantidad x precio" con la
// descripción de arriba o de abajo según dé la cuenta con el importe: lo decide el código, no la IA.
const importe=s=>{
  let t=String(s).trim();
  if(t.includes(','))t=t.replace(/\./g,'').replace(',','.');
  else if(!/\.\d{1,2}$/.test(t))t=t.replace(/\./g,'');
  const n=Number(t);return Number.isFinite(n)?n:null;
};
// Al final de la línea se toleran marcas de birome que la copia transcribe ("/", "-", "✓").
const RE_CANT=/^\s*(\d+(?:[.,]\d+)?)\s*[xX×*]\s*\$?\s*(\d[\d.,]*\d)/;
const RE_DESC=/^(.*?\p{L}.*?)\s+\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})[^\d\p{L}]*$/u;
const RE_SOLO_IMPORTE=/^\s*\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})[^\d\p{L}]*$/u;
// Producto entero en una línea: "200 x 550,00 (21.00) SKIP ULTRA POR MAYOR 110.000,00".
const RE_COMBINADA=/^\s*(\d+(?:[.,]\d+)?)\s*[xX×*]\s*\$?\s*(\d[\d.,]*\d)\s*(?:\(\s*\d+(?:[.,]\d+)?\s*\))?\s+(.*?\p{L}.*?)\s+\$?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})[^\d\p{L}]*$/u;
// Mismo producto: mismas letras, o una descripción cortada que es el comienzo de la otra ("POR M").
const letras=s=>String(s||'').toUpperCase().replace(/[^\p{L}]/gu,'');
const mismo=(a,b)=>{const x=letras(a),y=letras(b);return !!x&&!!y&&(x===y||(Math.min(x.length,y.length)>=12&&(x.startsWith(y)||y.startsWith(x))));};
function emparejarLineas(doc){
  if(!Array.isArray(doc.lineas)||!doc.lineas.length)return doc;
  const items=[];
  for(const l of doc.lineas){
    const m=RE_COMBINADA.exec(l);
    if(m){items.push({tipo:'desc',texto:m[3],subtotal:importe(m[4]),propia:{cantidad:importe(m[1]),costo:importe(m[2])}});continue;}
    const c=RE_CANT.exec(l);
    if(c){items.push({tipo:'cant',cantidad:importe(c[1]),costo:importe(c[2])});continue;}
    const d=RE_DESC.exec(l);
    if(d&&!/^\s*(sub\s*)?total/i.test(d[1])){items.push({tipo:'desc',texto:d[1],subtotal:importe(d[2])});continue;}
    // A veces la IA transcribe el importe en una línea aparte, debajo de la descripción.
    const solo=RE_SOLO_IMPORTE.exec(l),previa=items[items.length-1];
    if(solo&&previa?.tipo==='texto'&&!/^\s*(sub\s*)?total/i.test(previa.texto)){items[items.length-1]={tipo:'desc',texto:previa.texto,subtotal:importe(solo[1])};continue;}
    items.push(/\p{L}/u.test(l)?{tipo:'texto',texto:l}:{tipo:'otra'});
  }
  const descs=items.map((x,i)=>({...x,i})).filter(x=>x.tipo==='desc');
  const ps=doc.productos;
  if(descs.length<3)return doc;
  const vecino=(i,k)=>items[i+k]?.tipo==='cant'?items[i+k]:null;
  const da=(c,d)=>!!c&&cierra(c.cantidad,c.costo,d.subtotal)===true;
  const sueltas=descs.filter(d=>!d.propia);
  const arriba=sueltas.filter(d=>da(vecino(d.i,-1),d)).length,abajo=sueltas.filter(d=>da(vecino(d.i,1),d)).length;
  const combinadas=descs.filter(d=>d.propia&&da(d.propia,d)).length;
  // El formato del ticket (cantidad arriba o abajo) se decide por mayoría de cuentas que cierran.
  if(Math.max(arriba,abajo)+combinadas<descs.length/2)return doc;
  const k=arriba>=abajo?-1:1;
  const bloques=descs.map(d=>{const c=d.propia||vecino(d.i,k);return {texto:d.texto.trim(),cantidad:c?c.cantidad:null,costo:c?c.costo:null,subtotal:d.subtotal};});

  // Misma cantidad de productos y en el mismo orden que la lectura: se corrigen los números.
  if(descs.length===ps.length&&descs.filter((d,n)=>mismo(d.texto,ps[n].descripcion)).length>=ps.length*0.7){
    let cambios=0;
    const productos=ps.map((p,n)=>{
      const b=bloques[n];
      const nuevo={...p,subtotal:b.subtotal??p.subtotal,...(b.cantidad!==null?{cantidad:b.cantidad,costoUnitario:b.costo}:{})};
      if(nuevo.cantidad!==p.cantidad||nuevo.costoUnitario!==p.costoUnitario||nuevo.subtotal!==p.subtotal)cambios++;
      return nuevo;
    });
    if(!cambios)return doc;
    return {...doc,productos,advertencias:[...doc.advertencias,`Se corrigieron ${cambios} renglones emparejando cantidad y precio con el importe de cada producto en las líneas del ticket. Revisalos igual.`]};
  }

  // La lectura salteó o inventó renglones: si la copia está completa (cada renglón cierra y la suma
  // da el total) manda la copia. Cada renglón conserva lo que la lectura interpretó de ese producto
  // (envase, contenido, marca); los que faltaban entran solo con lo que dice el ticket.
  const suma=bloques.reduce((s,b)=>s+(num(b.subtotal)?b.subtotal:0),0);
  const completa=bloques.every(b=>cierra(b.cantidad,b.costo,b.subtotal)===true)&&totalCuadra(suma,doc.total,bloques.length);
  if(!completa)return doc;
  const vacio=Object.fromEntries(Object.keys(ps[0]||{descripcion:null}).map(c=>[c,null]));
  let desde=0,agregados=0;
  const productos=bloques.map(b=>{
    let m=-1;
    for(let x=desde;x<ps.length;x++)if(mismo(ps[x].descripcion,b.texto)){m=x;break;}
    if(m>=0)desde=m+1;else agregados++;
    const base=m>=0?ps[m]:{...vacio,descripcion:b.texto,pagina:ps[0]?.pagina||1,advertencias:null};
    return {...base,cantidad:b.cantidad,costoUnitario:b.costo,subtotal:b.subtotal};
  });
  const quitados=ps.length-(bloques.length-agregados);
  return {...doc,productos,advertencias:[...doc.advertencias,`Se armaron los ${bloques.length} renglones con la copia literal del ticket (la lectura había salteado ${agregados}${quitados>0?` y tenía ${quitados} de más`:''}); la suma da el total. Revisalos igual.`]};
}

// Lista de problemas en palabras, para pedirle a la IA que vuelva a mirar.
function problemas(doc){
  const out=[];
  doc.productos.forEach((p,i)=>{
    if(estado(p)===false)out.push(`Renglón ${i+1} (${p.descripcion||'sin descripción'}): ${cant(p.cantidad)} × ${pesos(p.costoUnitario)} = ${pesos(p.cantidad*p.costoUnitario)}, pero el importe leído es ${pesos(p.subtotal)}.`);
    else if(num(p.subtotal)&&(!num(p.cantidad)||!num(p.costoUnitario)))out.push(`Renglón ${i+1} (${p.descripcion||'sin descripción'}): falta la cantidad o el precio unitario; el importe es ${pesos(p.subtotal)}.`);
  });
  const {totalCierra,suma}=puntaje(doc);
  if(totalCierra===false)out.push(`La suma de los importes da ${pesos(suma)} y el total leído es ${pesos(doc.total)}.`);
  return out;
}

// Elige entre la primera lectura y la revisada, siempre que no haya perdido renglones: primero la
// que hace coincidir la suma con el total; después la que tenga menos cuentas que no cierran.
// Una relectura que cambió varios importes sin lograr que cierre el total los acomodó para que den
// las cuentas renglón por renglón (pasó con un ticket real): se descarta.
function mejor(a,b){
  if(!b||b.productos.length<a.productos.length)return a;
  const pa=puntaje(a),pb=puntaje(b);
  if(pb.totalCierra!==pa.totalCierra&&(pa.totalCierra===true||pb.totalCierra===true))return pb.totalCierra===true?b:a;
  const importesCambiados=b.productos.length===a.productos.length
    ?b.productos.filter((p,i)=>num(a.productos[i].subtotal)&&p.subtotal!==a.productos[i].subtotal).length
    :0;
  if(importesCambiados>=2&&pb.totalCierra!==true)return a;
  if(pb.noCierran!==pa.noCierran)return pb.noCierran<pa.noCierran?b:a;
  return pb.cierran>pa.cierran?b:a;
}

// Deja el aviso en cada renglón que no cierra y en el comprobante si el total no da.
function marcar(doc){
  const productos=doc.productos.map(p=>{
    if(estado(p)!==false)return p;
    const aviso=`Revisar: ${cant(p.cantidad)} × ${pesos(p.costoUnitario)} = ${pesos(p.cantidad*p.costoUnitario)}, pero el importe del renglón dice ${pesos(p.subtotal)}.`;
    return {...p,advertencias:(p.advertencias?`${p.advertencias} ${aviso}`:aviso).slice(0,2000)};
  });
  const advertencias=[...doc.advertencias];
  const {totalCierra,suma}=puntaje(doc);
  if(totalCierra===false)advertencias.push(`La suma de los renglones (${pesos(suma)}) no coincide con el total del comprobante (${pesos(doc.total)}). Puede faltar un renglón o haber uno mal leído.`);
  return {...doc,productos,advertencias};
}

module.exports={cierra,puntaje,emparejarLineas,realinear,problemas,mejor,marcar};
