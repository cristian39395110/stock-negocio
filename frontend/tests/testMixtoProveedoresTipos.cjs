// Pago mixto en el carrito y la caja, borrar remito pendiente, % por tipo en precios y Proveedores.
// Backend real + frontend compilado, en compu y celular.
// Uso: npx vite build && DB_NAME=forrajeria_test_xxx node tests/testMixtoProveedoresTipos.cjs
// La base de prueba necesita las columnas del pago mixto y las tablas de remitos IA: remitos_ia, remitos_ia_detalle y asociaciones_producto_proveedor (CREATE TABLE ... LIKE la base local).
const path=require('path');process.chdir(path.resolve(__dirname,'../../backend'));
require('../../backend/node_modules/dotenv').config();
if(!/test/i.test(process.env.DB_NAME||''))throw new Error('Usar base de pruebas.');
const {chromium,expect}=require('@playwright/test');
const db=require('../../backend/src/config/database'),M=require('../../backend/src/models');
const cajaService=require('../../backend/src/services/cajaService');
const modelosRemito=require('../../backend/src/models/remitosIA');
const crypto=require('crypto'),bcrypt=require('../../backend/node_modules/bcryptjs');
const app=require('../../backend/src/app');
(async()=>{
  const id=crypto.randomUUID().slice(0,8),username=`mixto-ui-${id}`,password=crypto.randomUUID(),date=new Date(Date.now()+86400000);
  const tenant=await M.Forrajeria.create({nombre:`Mixto UI ${id}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  const owner=await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:username,passwordHash:await bcrypt.hash(password,10),rol:'dueño'});
  const mayorista=await M.Proveedor.create({forrajeriaId:tenant.id,nombre:`Mayorista ${id}`,telefono:'3511234567',whatsapp:'3511234567'});
  const crear=async(datos,pres)=>{const p=await M.Producto.create({forrajeriaId:tenant.id,categoria:'Limpieza',modoCalculoPrecio:'manual',unidadVenta:datos.unidadBase,stock:'40',...datos});for(const x of pres)await M.PresentacionProducto.create({forrajeriaId:tenant.id,productoId:p.id,activo:true,...x});return p;};
  const cloro=await crear({nombre:`Cloro ${id}`,unidadBase:'litro',tipoComercial:'liquido',costo:'500',precioVenta:'900.00',proveedorId:mayorista.id},[
    {nombre:'1 litro',factor:'1.000',precioVenta:'900.00',esBase:true},{nombre:'5 litros',factor:'5.000',precioVenta:'4000.00'},{nombre:'Bidón 20 L',factor:'20.000',precioVenta:'14000.00',requiereCerrado:true}]);
  const galletitas=await crear({nombre:`Galletitas ${id}`,unidadBase:'unidad',costo:'400',precioVenta:'1000.00'},[{nombre:'unidad',factor:'1.000',precioVenta:'1000.00',esBase:true}]);
  const precio=async(p,nombre)=>String((await M.PresentacionProducto.findOne({where:{productoId:p.id,nombre}})).precioVenta);
  await cajaService.abrir(tenant.id,owner,{saldoInicial:'5000'});
  const {Remito,Detalle}=modelosRemito();
  const remitoPendiente=await Remito.create({forrajeriaId:tenant.id,usuarioId:owner.id,estado:'analizado',claveIdempotencia:crypto.randomUUID(),hashImagenes:crypto.randomBytes(32).toString('hex'),numeroComprobante:`0009-${id}`,datosDocumento:{}});
  await Detalle.create({forrajeriaId:tenant.id,remitoId:remitoPendiente.id,filaNumero:1,descripcionOriginal:'Cloro',datosExtraidos:{descripcion:'Cloro'}});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}`;
  const shots=path.resolve(__dirname,'../test-results');require('fs').mkdirSync(shots,{recursive:true});
  const desborde=async(page,que)=>{const d=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);if(d>1)throw new Error(`${que} se desborda ${d}px en celular.`);};
  let browser;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});
    for(const [nombre,viewport] of [['compu',{width:1366,height:900}],['celular',{width:390,height:844}]]){
      const context=await browser.newContext({viewport});const page=await context.newPage();
      const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
      await page.goto(url);await page.getByLabel('Usuario',{exact:true}).fill(username);await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:'Ingresar',exact:true}).click();
      await expect(page.locator('nav')).toBeVisible();

      // Pago mixto: 3 galletitas = $3.000 → $1.200 efectivo + $1.800 transferencia.
      await page.goto(`${url}/ventas`);
      await page.getByRole('button',{name:`Agregar Galletitas ${id} - unidad`,exact:true}).click();
      await page.getByRole('button',{name:`Agregar Galletitas ${id} - unidad`,exact:true}).click();
      await page.getByRole('button',{name:`Agregar Galletitas ${id} - unidad`,exact:true}).click();
      await expect(page.locator('.vc-total')).toContainText('$ 3.000');
      await page.getByRole('button',{name:'Mixto',exact:true}).click();
      const confirmar=page.getByRole('button',{name:/Confirmar venta/});
      await expect(confirmar).toBeDisabled();
      await page.getByLabel('Monto en efectivo').fill('3500');
      await expect(page.getByRole('alert')).toContainText('menor que el total');
      await expect(confirmar).toBeDisabled();
      await page.getByLabel('Monto en efectivo').fill('1200');
      await expect(page.getByLabel('Monto por transferencia')).toHaveText('$ 1.800,00');
      if(nombre==='celular')await desborde(page,'Ventas con pago mixto');
      await page.screenshot({path:path.join(shots,`mixto-${nombre}.png`),fullPage:nombre==='celular'});
      await expect(confirmar).toBeEnabled();await confirmar.click();
      // Pago mixto: la ventana de cobro muestra la parte por transferencia ($1.800) y se confirma a mano.
      const cobro=page.getByRole('dialog',{name:'Cobro por transferencia'});
      await expect(cobro).toContainText('$ 1.800,00');
      await cobro.getByRole('button',{name:'Me llegó la transferencia'}).click();
      await expect(page.locator('#vc-carrito')).toContainText('Agregá productos para comenzar.');
      const venta=await M.Venta.findOne({where:{forrajeriaId:tenant.id,medioPago:'mixto'},order:[['id','DESC']]});
      if(!venta||String(venta.montoEfectivo)!=='1200.00'||String(venta.montoTransferencia)!=='1800.00'||String(venta.total)!=='3000.00')throw new Error('La venta mixta no se guardó con su desglose.');
      await page.goto(`${url}/caja`);
      await expect(page.getByText(/Mixto: \$\s1\.200,00 efectivo \+ \$\s1\.800,00 transf\./).first()).toBeVisible();
      console.log(`OK ${nombre}: pago mixto $1.200 efectivo + $1.800 transferencia; guardado con desglose y visible en la caja.`);

      if(nombre==='compu'){
        const caja=await M.Caja.findOne({where:{forrajeriaId:tenant.id,estado:'abierta'}});
        if(String(caja.saldoFinalEsperado)!=='6200.00'||String(caja.totalVentasDigital)!=='1800.00')throw new Error(`La caja no sumó bien el mixto: esperado ${caja.saldoFinalEsperado}, digital ${caja.totalVentasDigital}.`);
        console.log('OK compu: la caja suma solo el efectivo al esperado ($5.000 + $1.200 = $6.200) y la transferencia a digital.');

        // Borrar un remito pendiente desde "Remitos anteriores".
        await page.goto(`${url}/ingreso-mercaderia`);
        await page.getByRole('tab',{name:/Remitos anteriores/}).click();
        const item=page.locator('.remitos-ia-historial-item',{hasText:`N° 0009-${id}`});
        await expect(item).toBeVisible();
        await item.getByRole('button',{name:/Borrar remito/}).click();
        await expect(item).toHaveCount(0);
        if(await Remito.count({where:{id:remitoPendiente.id}})!==0||await Detalle.count({where:{remitoId:remitoPendiente.id}})!==0)throw new Error('El remito pendiente no se borró.');
        console.log('OK compu: remito sin confirmar borrado desde la lista (con sus renglones).');

        // % distinto por tipo: cerrado 10 %, suelto 20 %.
        await page.goto(`${url}/precios`);
        await page.getByLabel('Proveedor',{exact:true}).selectOption(String(mayorista.id));
        await page.getByRole('radio',{name:'% distinto por tipo'}).click();
        await page.getByLabel('Porcentaje Envase cerrado').fill('10');
        await page.getByLabel('Porcentaje Suelto').fill('20');
        const item2=page.locator('.precios-item',{hasText:`Cloro ${id}`});
        await expect(item2).toContainText('$ 15.400');await expect(item2).toContainText('$ 4.800');await expect(item2).toContainText('$ 1.080');
        await expect(item2.locator('.precios-grupo-cerrado')).toHaveCount(1);await expect(item2.locator('.precios-grupo-suelto')).toHaveCount(2);
        await page.getByLabel('Seleccionar toda la línea').check();
        await page.screenshot({path:path.join(shots,`precios-tipos-${nombre}.png`),fullPage:true});
        await page.getByRole('button',{name:/Aplicar % por tipo/}).click();
        await page.getByRole('button',{name:/^Aplicar a \d+ productos?$/}).click();
        await expect(page.getByRole('status')).toContainText('Precios actualizados');
        if(await precio(cloro,'Bidón 20 L')!=='15400.00'||await precio(cloro,'5 litros')!=='4800.00'||await precio(cloro,'1 litro')!=='1080.00')throw new Error('Los % por tipo no se guardaron.');
        console.log('OK compu: % por tipo (bidón cerrado +10 % = $15.400; 5 litros y 1 litro sueltos +20 %).');
      }

      // Proveedores: tarjetas, alta y edición en ventana.
      await page.goto(`${url}/proveedores`);
      const tarjeta=page.getByRole('article',{name:`Proveedor Mayorista ${id}`});
      await expect(tarjeta).toBeVisible();
      await expect(tarjeta.getByRole('link',{name:/WhatsApp/})).toHaveAttribute('href',/wa\.me|whatsapp/);
      await expect(tarjeta.getByRole('link',{name:/3511234567/})).toHaveAttribute('href','tel:3511234567');
      await page.getByRole('button',{name:'Nuevo proveedor'}).first().click();
      const modal=page.getByRole('dialog',{name:'Nuevo proveedor'});
      await expect(modal).toBeVisible();
      await modal.getByLabel(/Nombre/).first().fill(`Distribuidora ${nombre} ${id}`);
      if(nombre==='celular')await desborde(page,'Ventana de proveedor');
      await modal.getByRole('button',{name:'Guardar proveedor'}).click();
      await expect(modal).toBeHidden();
      await expect(page.getByRole('article',{name:`Proveedor Distribuidora ${nombre} ${id}`})).toBeVisible();
      await page.getByLabel('Buscar proveedor').fill(`Distribuidora ${nombre}`);
      await expect(page.locator('.prov-card')).toHaveCount(1);
      await page.getByRole('button',{name:`Editar Distribuidora ${nombre} ${id}`}).click();
      const edicion=page.getByRole('dialog',{name:'Editar proveedor'});
      await edicion.getByLabel(/Nombre/).first().fill(`Distribuidora ${nombre} ${id} SRL`);
      await edicion.getByRole('button',{name:'Guardar proveedor'}).click();
      await expect(page.getByRole('article',{name:`Proveedor Distribuidora ${nombre} ${id} SRL`})).toBeVisible();
      if(!await M.Proveedor.findOne({where:{forrajeriaId:tenant.id,nombre:`Distribuidora ${nombre} ${id} SRL`}}))throw new Error('No se guardó la edición del proveedor.');
      await page.getByLabel('Buscar proveedor').fill('');
      if(nombre==='celular')await desborde(page,'Proveedores');
      await page.screenshot({path:path.join(shots,`proveedores-${nombre}.png`),fullPage:true});
      console.log(`OK ${nombre}: proveedores en tarjetas con llamar/WhatsApp, alta y edición en ventana, búsqueda.`);

      if(errors.length)throw new Error(errors.join('\n'));
      await context.close();
    }
    console.log('OK sin errores JavaScript.');
  }finally{await browser?.close();await new Promise(r=>server.close(r));await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
