require('dotenv').config();
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const sequelize = require('../src/config/database');
const {Forrajeria,Usuario,Producto,Proveedor,Venta} = require('../src/models');
const {registrarPagoAprobado,calcularLimiteTolerancia,sumarMeses,generarAutorizacionOffline,evaluarEstadoVencimiento} = require('../src/services/suscripcionService');
const app = require('../src/app');

async function main() {
  assert.match(process.env.DB_NAME || '', /test/i, 'Usar una base exclusiva de pruebas.');
  await sequelize.authenticate();
  const suffix = crypto.randomUUID().slice(0,8), future = new Date(Date.now()+86400000);
  const tenant = await Forrajeria.create({nombre:`API ${suffix}`,fechaVencimiento:future,fechaLimiteTolerancia:calcularLimiteTolerancia(future),estadoSuscripcion:'ACTIVA'});
  const other = await Forrajeria.create({nombre:`Ajena ${suffix}`,fechaVencimiento:future,fechaLimiteTolerancia:calcularLimiteTolerancia(future)});
  const owner = await Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:`owner-${suffix}`,passwordHash:'not-used',rol:'dueño'});
  const seller = await Usuario.create({forrajeriaId:tenant.id,nombre:'Vendedor',usuario:`seller-${suffix}`,passwordHash:'not-used',rol:'vendedor'});
  const secret = process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!';
  const token = user => jwt.sign({id:user.id},secret,{expiresIn:'1h'});
  const product = await Producto.create({forrajeriaId:tenant.id,nombre:'Alimento',codigo:suffix,costo:100,precioVenta:150,modoCalculoPrecio:'manual',stock:20});
  const server = app.listen(0,'127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(path,body,user=owner,method=body?'POST':'GET') {
    const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token(user)}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    return {status:r.status,body:await r.json()};
  }
  let passed=0;
  async function check(name,fn) {await fn();passed++;console.log(`OK ${name}`);}
  try {
    await check('El vendedor no recibe costos ni puede importar',async()=>{
      const r=await request('/api/productos',null,seller); assert.equal(r.status,200);assert.equal(r.body.productos[0].costo,undefined);
      assert.equal((await request('/api/importaciones/historial',null,seller)).status,403);
    });
    await check('No hay archivos públicos ni pagos simulados',async()=>{
      assert.equal((await fetch(base+'/uploads/test_fixtures/precios_estandar.xlsx')).status,404);
      assert.equal((await request('/api/suscripciones/simular-pago-test',{})).status,404);
    });
    await check('No se pueden leer archivos internos mediante el importador',async()=>{
      assert.equal((await request('/api/importaciones/cambiar-hoja',{rutaTemporal:require('path').resolve('server.js')})).status,403);
    });
    await check('La API exige vista previa y rechaza parámetros alterados',async()=>{
      const params={alcance:'todos',operacion:'aumentar_porcentaje',valor:10};
      assert.equal((await request('/api/precios/actualizacion-masiva/aplicar',params)).status,409);
      const preview=await request('/api/precios/actualizacion-masiva/simular',params);assert.equal(preview.status,200);
      assert.equal((await request('/api/precios/actualizacion-masiva/aplicar',{...params,valor:20,tokenVistaPrevia:preview.body.tokenVistaPrevia})).status,409);
      assert.equal((await request('/api/precios/actualizacion-masiva/aplicar',{...params,tokenVistaPrevia:preview.body.tokenVistaPrevia})).status,200);
      await product.reload();assert.equal(Number(product.precioVenta),165);
      assert.equal((await request(`/api/productos/${product.id}/stock`,{tipo:'ajuste',cantidad:0})).status,200);
      await product.reload();assert.equal(Number(product.precioVenta),165);assert.equal(Number(product.stock),0);
    });
    await check('Proveedor ajeno rechazado',async()=>{
      const p=await Proveedor.create({forrajeriaId:other.id,nombre:'Ajeno'});
      assert.equal((await request('/api/productos',{nombre:'Incorrecto',proveedorId:p.id})).status,400);
    });
    await check('Suspensión manual persistente y excepción de caja estricta',async()=>{
      await tenant.update({estadoSuscripcion:'SUSPENDIDA'});
      await evaluarEstadoVencimiento(tenant.id);await tenant.reload();assert.equal(tenant.estadoSuscripcion,'SUSPENDIDA');
      assert.equal((await request('/api/ventas',{detalles:[{productoId:product.id,cantidad:1}]})).status,403);
      assert.equal((await request('/api/cajas/abrir',{accion:'cerrar'})).status,403);
      assert.equal((await request('/api/ventas')).status,200);
      assert.throws(()=>generarAutorizacionOffline(tenant,owner,1));
    });
    await check('Webhook sin firma rechazado',async()=>{
      process.env.MERCADOPAGO_WEBHOOK_SECRET='test-secret';
      assert.equal((await fetch(base+'/api/mercadopago/webhook?data.id=123',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'payment',data:{id:123}})})).status,401);
    });
    await check('Pagos concurrentes duplicados renuevan una sola vez',async()=>{
      const payment={forrajeriaId:tenant.id,mercadoPagoPaymentId:`api-${suffix}`,monto:15000};
      const results=await Promise.all([registrarPagoAprobado(payment),registrarPagoAprobado(payment)]);
      assert.equal(results.filter(r=>r.duplicado).length,1);
    });
    await check('Fin de mes conserva el último día válido',async()=>{
      assert.equal(sumarMeses('2026-01-31T14:00:00Z').toISOString(),'2026-02-28T14:00:00.000Z');
    });
    await check('La sincronización offline guarda y deduplica ventas',async()=>{
   await tenant.reload();
await product.update({stock:10});

// Abrir una caja de prueba antes de sincronizar ventas offline.
const aperturaCaja = await request('/api/cajas/abrir', {
  saldoInicial: 0
});
assert.equal(aperturaCaja.status, 201, JSON.stringify(aperturaCaja.body));

const auth=generarAutorizacionOffline(tenant,owner,1);
      const sale={
  offlineUuid:crypto.randomUUID(),
  fechaOffline:new Date().toISOString(),
  cajaId:aperturaCaja.body.caja.id,
  detalles:[{productoId:product.id,cantidad:1}],
  medioPago:'efectivo'
};
      const r=await request('/api/ventas/sincronizar-offline',{tokenOffline:auth.tokenOffline,ventas:[sale]});
console.log('DIAGNOSTICO SINCRONIZACION OFFLINE:', JSON.stringify(r.body, null, 2));
assert.equal(r.body.resultados[0].status,'sincronizado');
      const second=await request('/api/ventas/sincronizar-offline',{tokenOffline:auth.tokenOffline,ventas:[sale]});assert.equal(second.body.resultados[0].status,'ya_existia');
      assert.equal(await Venta.count({where:{forrajeriaId:tenant.id,offlineUuid:sale.offlineUuid}}),1);
      await product.reload();assert.equal(Number(product.stock),9);
    });
    await check('Importación HTTP con columnas arbitrarias y confirmación de un solo uso',async()=>{
      const XLSX=require('xlsx'),book=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['ART','REF','MAYORISTA'],['Nuevo alimento',`http-${suffix}`,1000]]),'Lista');
      const form=new FormData();form.append('archivo',new Blob([XLSX.write(book,{type:'buffer',bookType:'xlsx'})]),'lista.xlsx');
      const upload=await fetch(base+'/api/importaciones/subir',{method:'POST',headers:{Authorization:`Bearer ${token(owner)}`},body:form});assert.equal(upload.status,200);
      const info=await upload.json();
      const preview=await request('/api/importaciones/vista-previa',{rutaTemporal:info.archivo.rutaTemporal,hoja:'Lista',mapeo:{ART:'nombre',REF:'codigo',MAYORISTA:'costo'},porcentajeRegla:40});assert.equal(preview.status,200);
      const body={filas:preview.body.simulacion.filas,tokenVistaPrevia:preview.body.tokenVistaPrevia,nombreArchivo:'lista.xlsx',formato:'excel',tipoAccion:'importar_nuevos_y_actualizar',tipoPrecioArchivo:'costo',modoCalculo:'recargo',porcentajeRegla:40};
      assert.equal((await request('/api/importaciones/confirmar',body)).status,200);
      assert.equal((await request('/api/importaciones/confirmar',body)).status,409);
      const imported=await Producto.findOne({where:{forrajeriaId:tenant.id,codigo:`http-${suffix}`}});assert.equal(Number(imported.precioVenta),1400);
    });
    await check('Webhook firmado se verifica y deduplica sin credenciales reales',async()=>{
      const mp=require('../src/services/mercadoPagoService'),original=mp.consultarPago;
      const id=`signed-${suffix}`,ts=String(Date.now()),requestId=crypto.randomUUID();
      mp.consultarPago=async()=>({id,status:'approved',external_reference:String(tenant.id),currency_id:'ARS',transaction_amount:15000,date_approved:new Date().toISOString()});
      const signature=crypto.createHmac('sha256','test-secret').update(`id:${id};request-id:${requestId};ts:${ts};`).digest('hex');
      try {
        for(let i=0;i<2;i++) {
          const response=await fetch(`${base}/api/mercadopago/webhook?data.id=${id}`,{method:'POST',headers:{'Content-Type':'application/json','x-request-id':requestId,'x-signature':`ts=${ts},v1=${signature}`},body:JSON.stringify({type:'payment',data:{id}})});
          assert.equal(response.status,200);
        }
        assert.equal(await require('../src/models').PagoSuscripcion.count({where:{mercadoPagoPaymentId:id}}),1);
      } finally {mp.consultarPago=original;}
    });
    console.log(`${passed} verificaciones de API superadas.`);
  } finally {await new Promise(resolve=>server.close(resolve));await sequelize.close();}
}
main().catch(e=>{console.error(e);process.exit(1);});
