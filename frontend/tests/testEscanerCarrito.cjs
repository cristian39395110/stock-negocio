// Escaneo del carrito con el celular, de punta a punta (backend real + frontend compilado).
// Uso: npx vite build && DB_NAME=forrajeria_test_xxx node tests/testEscanerCarrito.cjs
const path=require('path');process.chdir(path.resolve(__dirname,'../../backend'));
require('../../backend/node_modules/dotenv').config();
if(!/test/i.test(process.env.DB_NAME||''))throw new Error('Usar base de pruebas.');
const {chromium,expect}=require('@playwright/test');
const db=require('../../backend/src/config/database'),M=require('../../backend/src/models');
const crypto=require('crypto'),bcrypt=require('../../backend/node_modules/bcryptjs');
const app=require('../../backend/src/app');
(async()=>{
  const id=crypto.randomUUID().slice(0,8),username=`escaner-${id}`,password=crypto.randomUUID(),date=new Date(Date.now()+86400000);
  const tenant=await M.Forrajeria.create({nombre:`Escáner ${id}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño escáner',usuario:username,passwordHash:await bcrypt.hash(password,10),rol:'dueño'});
  const codigo=`779${String(Date.now()).slice(-10)}`;
  const p=await M.Producto.create({forrajeriaId:tenant.id,nombre:`Arroz escáner ${id}`,categoria:'Almacén',codigo,unidadVenta:'unidad',unidadBase:'unidad',modoCalculoPrecio:'manual',costo:'500',precioVenta:'900.00',stock:'20'});
  await M.PresentacionProducto.create({forrajeriaId:tenant.id,productoId:p.id,nombre:'Unidad',factor:'1.000',precioVenta:'900.00',esBase:true,activo:true});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}`;
  let browser;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    const context=await browser.newContext({permissions:['camera'],viewport:{width:1366,height:900}});const page=await context.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);await page.getByLabel('Usuario',{exact:true}).fill(username);await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:'Ingresar',exact:true}).click();
    await page.getByRole('link',{name:'Ventas',exact:true}).click();
    const carrito=page.locator('#vc-carrito');
    await expect(carrito).toContainText('Agregá productos para comenzar.');

    // Computadora: vincular otro celular como lector.
    await page.getByRole('button',{name:/Escanear con celular/}).click();
    await page.getByRole('button',{name:/Vincular otro celular como lector/}).click();
    const sesion=page.waitForResponse(r=>r.url().endsWith('/api/escaner/sesiones')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Generar QR temporal',exact:true}).click();
    const session=await (await sesion).json();
    await expect(page.getByAltText('QR temporal para vincular el celular')).toBeVisible();

    // Celular (390 px): abre el link del QR, se vincula, abre la cámara y manda lecturas.
    const phoneContext=await browser.newContext({permissions:['camera'],viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const phone=await phoneContext.newPage();phone.on('pageerror',e=>errors.push(`celular: ${e.message}`));
    const vinculo=phone.waitForResponse(r=>r.url().endsWith('/api/escaner/vincular'));
    await phone.goto(`${url}/escaner#${session.token}`);
    const paired=await (await vinculo).json();
    await expect(phone.getByText('Vinculado. Podés comenzar a escanear.',{exact:true})).toBeVisible();
    await expect(phone.locator('video')).toBeVisible();
    await expect(page.getByText(/Celular conectado/)).toBeVisible();
    const enviar=()=>phone.evaluate(async ({token,codigo})=>{const r=await fetch('/api/escaner/lectura',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({codigo,eventId:crypto.randomUUID()})});return r.status;},{token:paired.token,codigo});
    if(await enviar()!==200)throw new Error('El celular no pudo enviar la lectura.');
    await expect(carrito).toContainText(`Arroz escáner ${id}`);
    await expect(carrito.locator('.vc-contador')).toHaveText('1');
    if(await enviar()!==200)throw new Error('Segunda lectura rechazada.');
    await expect(carrito).toContainText('$ 1.800');
    console.log('OK celular vinculado por QR: cada lectura llega al carrito de la computadora (2 lecturas = 2 unidades).');
    await page.getByRole('button',{name:'Desvincular y cerrar',exact:true}).click();await phoneContext.close();

    // Mismo celular usado como caja: cámara del propio dispositivo, sin desborde horizontal.
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:/Usar cámara de este dispositivo/}).click();
    await expect(page.locator('video')).toBeVisible();
    const desborde=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    if(desborde>1)throw new Error(`La pantalla de ventas se desborda ${desborde}px en celular.`);
    console.log('OK pantalla de celular: cámara del dispositivo abierta y sin desborde horizontal.');
    if(errors.length)throw new Error(errors.join('\n'));
    console.log('OK sin errores JavaScript. (No reemplaza la prueba con un celular físico.)');
  }finally{await browser?.close();await new Promise(r=>server.close(r));await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
