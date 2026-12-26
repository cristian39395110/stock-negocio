// Aritmética decimal fija: inventario 3 decimales, costos 4 y dinero 2.
function scaled(value,places=3){
  const s=String(value ?? '').trim().replace(',','.');
  if(!/^\d+(\.\d+)?$/.test(s))throw new Error('Cantidad o importe inválido.');
  const [whole,decimal='']=s.split('.');
  if(decimal.slice(places).replace(/0/g,''))throw new Error(`Se admiten hasta ${places} decimales.`);
  const n=BigInt(whole)*10n**BigInt(places)+BigInt(decimal.slice(0,places).padEnd(places,'0'));
  if(n>99999999999999n)throw new Error('Cantidad fuera de rango.');return n;
}
function fixed(n,places=3){const neg=n<0n;if(neg)n=-n;const s=n.toString().padStart(places+1,'0');return (neg?'-':'')+(places?s.slice(0,-places)+'.'+s.slice(-places):s);}
const round=(n,d)=>(n+d/2n)/d;
const quantity=v=>scaled(v,3);
const money=v=>scaled(v,2);
const cost=v=>scaled(v,4);
const multiply=(a,b)=>{const n=quantity(a)*quantity(b);if(n%1000n)throw new Error('La conversión requiere más de tres decimales de inventario.');return n/1000n;};
const totalPrecio=(precio,cantidad)=>round(money(precio)*quantity(cantidad),1000n);
const totalCosto=(costo,cantidad)=>round(cost(costo)*quantity(cantidad),100000n);
module.exports={scaled,fixed,round,quantity,money,cost,multiply,totalPrecio,totalCosto};
