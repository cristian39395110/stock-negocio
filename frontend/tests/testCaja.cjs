// Navegador + endpoints/servicios reales, almacenamiento de pruebas en memoria. Sin MySQL.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,expect}=require('@playwright/test');
const {preparar,memoria}=require('../../backend/tests/testCaja');
const express=require('../../backend/node_modules/express');
async function main(){
  const f=await preparar(),{app,token}=memoria;
  app.use(express.static(path.resolve(__dirname,'../dist')));
  app.get('*',(req,res)=>res.sendFile(path.resolve(__dirname,'../dist/index.html')));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const url=`http://127.0.0.1:${server.address().port}`;let browser;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});
    const context=await browser.newContext({viewport:{width:1440,height:1000}});
    await context.addInitScript(({token,user})=>{localStorage.setItem('saas_token',token);localStorage.setItem('saas_usuario',JSON.stringify(user));},{token:token(f.seller),user:f.seller.toJSON()});
    const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
    console.log('Navegador iniciado; verificando venta sin caja.');
    await page.goto(url+'/ventas');
    await page.getByRole('button',{name:/Agregar Alimento/}).click();
    await expect(page.getByRole('alert')).toContainText('necesitás una caja abierta');
    await expect(page.getByRole('button',{name:'Confirmar venta',exact:true})).toBeDisabled();
    await page.getByRole('link',{name:'Ir a Caja'}).click();
    await page.getByLabel('Dinero inicial',{exact:true}).fill('20000');
    await page.getByRole('button',{name:'Abrir caja',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Caja abierta — turno actual'})).toBeVisible();
    console.log('Apertura desde interfaz correcta; registrando ventas.');
    async function vender(cantidad,medio){
      await page.getByRole('link',{name:'Ventas',exact:true}).click();
      await page.getByRole('button',{name:/Agregar Alimento/}).click();
      await page.getByRole('spinbutton',{name:/Cantidad de/}).fill(String(cantidad));
      await page.getByRole('button',{name:{efectivo:'Efectivo',transferencia:'Transferencia'}[medio],exact:true}).click();
      await page.getByRole('button',{name:'Confirmar venta',exact:true}).click();
      // Transferencia: primero la ventana de cobro (alias + monto), se confirma a mano.
      if(medio==='transferencia')await page.getByRole('button',{name:'Me llegó la transferencia'}).click();
      await expect(page.getByText(/Venta registrada/)).toBeVisible();
    }
    await vender(3,'efectivo');await vender(2,'transferencia');
    await page.getByRole('link',{name:'Caja',exact:true}).click();
    async function mover(tipo,monto,motivo,pago='efectivo'){
      const form=page.locator('form').filter({has:page.getByRole('heading',{name:'Registrar movimiento de dinero'})});
      await form.locator('select[name="tipo"]').selectOption(tipo);
      await form.locator('select[name="medioPago"]').selectOption(pago);
      await form.getByLabel('Importe',{exact:true}).fill(monto);
      await form.getByLabel('Motivo obligatorio').fill(motivo);
      await form.getByRole('button',{name:'Registrar movimiento',exact:true}).click();
      await expect(form.getByLabel('Importe',{exact:true})).toHaveValue('');
    }
    await mover('ingreso','5000','Cambio');await mover('egreso','3000','Flete');
    const card=label=>page.locator('.caja-card').filter({has:page.getByText(label,{exact:true})}).locator('strong');
    await expect(card('Total vendido durante el turno')).toContainText('25.000,00');
    await expect(card('Efectivo esperado en caja')).toContainText('37.000,00');
    await expect(card('Ventas por transferencia')).toContainText('10.000,00');
    await expect(page.locator('tr').filter({hasText:'Flete'})).toContainText('María');
    const out=path.resolve(__dirname,'../test-results');fs.mkdirSync(out,{recursive:true});
    await page.screenshot({path:path.join(out,'caja-escritorio.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:path.join(out,'caja-movil.png'),fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Sin desborde horizontal de página');
    await page.getByLabel('¿Cuánto efectivo contaste realmente?').fill('36000');
    await expect(page.getByText(/Falta dinero en caja/)).toContainText('1.000,00');
    await page.getByRole('button',{name:'Revisar cierre',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button',{name:'Volver a revisar'}).click();
    await expect(page.getByRole('heading',{name:'Caja abierta — turno actual'})).toBeVisible();
    await page.getByRole('button',{name:'Revisar cierre',exact:true}).click();
    await page.getByRole('button',{name:'Confirmar cierre de caja'}).click();
    await expect(page.getByRole('heading',{name:'Abrir caja',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Ver detalle',exact:true}).click();
    await expect(page.getByRole('region',{name:'Detalle del turno'})).toContainText('cerrada');
    await expect(page.getByRole('region',{name:'Detalle del turno'})).toContainText('Falta dinero en caja');
    await page.screenshot({path:path.join(out,'caja-cierre-movil.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('OK navegador: recorrido completo real de Caja/Ventas, totales 25.000/37.000/10.000, cierre contado 36.000, diferencia -1.000, confirmación cancelable e historial. Escritorio y móvil sin desborde ni errores JS.');

    // Tres medios manuales: los digitales no cambian el efectivo ni son ventas.
    await page.getByLabel('Dinero inicial',{exact:true}).fill('50000');await page.getByRole('button',{name:'Abrir caja',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Caja abierta — turno actual'})).toBeVisible();
    await mover('egreso','30000','Pago por transferencia','transferencia');
    await expect(card('Efectivo esperado en caja')).toContainText('50.000,00');
    await mover('egreso','10000','Retiro en efectivo');
    await expect(card('Efectivo esperado en caja')).toContainText('40.000,00');
    await mover('ingreso','5000','Ingreso en billetera','billetera_virtual');
    await expect(card('Efectivo esperado en caja')).toContainText('40.000,00');
    await expect(card('Total vendido durante el turno')).toContainText('0,00');
    await expect(page.locator('tr').filter({hasText:'Pago por transferencia'})).toContainText('Transferencia');
    await expect(page.locator('tr').filter({hasText:'Retiro en efectivo'})).toContainText('Efectivo');
    await expect(page.locator('tr').filter({hasText:'Ingreso en billetera'})).toContainText('Billetera virtual');
    await page.screenshot({path:path.join(out,'caja-medios-movil.png'),fullPage:true});
    await page.getByLabel('¿Cuánto efectivo contaste realmente?').fill('40000');await page.getByRole('button',{name:'Revisar cierre'}).click();
    await page.getByRole('button',{name:'Confirmar cierre de caja'}).click();
    await expect(page.getByRole('heading',{name:'Abrir caja',exact:true})).toBeVisible();
    console.log('OK navegador medios manuales: transferencia -30.000 conserva 50.000, efectivo -10.000 baja a 40.000, billetera +5.000 conserva 40.000; medios visibles y total vendido cero.');

    // Offline: usar la cola real del navegador; repetir sync no duplica ventas.
    await page.getByLabel('Dinero inicial',{exact:true}).fill('0');await page.getByRole('button',{name:'Abrir caja',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Caja abierta — turno actual'})).toBeVisible();
    await page.getByRole('link',{name:'Ventas',exact:true}).click();
    // Con la caja abierta el permiso sin internet se pide solo; el botón manual sigue en "Más opciones".
    await expect(page.locator('.vc-permiso-ok')).toContainText('Sin internet hasta');
    await page.getByText('Más opciones · Ventas sin internet').click();
    await page.getByRole('button',{name:'Autorizar ventas offline'}).click();
    await expect(page.getByText(/Autorización offline hasta/)).toBeVisible();
    await page.getByRole('button',{name:/Agregar Alimento/}).click();
    await context.setOffline(true);await page.getByRole('button',{name:'Guardar venta offline'}).click();
    await expect(page.getByText(/Venta pendiente guardada/)).toBeVisible();
    // "Sincronizar pendientes" está dentro de "Más opciones", que se cierra al volver a Ventas.
    const sincronizar=async()=>{const d=page.locator('details.venta-opciones-extra');if(!await d.evaluate(e=>e.open))await d.locator('summary').click();await page.getByRole('button',{name:'Sincronizar pendientes'}).click();};
    const queue=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),`ventas_offline_${f.t.id}_${f.seller.id}`);
    assert.equal((await queue()).length,1);assert.ok((await queue())[0].venta.cajaId);
    await context.setOffline(false);
    // Abrir Caja sin recargar conserva el módulo offline y detecta pendientes locales.
    await page.getByRole('link',{name:'Caja',exact:true}).click();
    await page.getByLabel('¿Cuánto efectivo contaste realmente?').fill('0');await page.getByRole('button',{name:'Revisar cierre'}).click();
    await expect(page.getByRole('alert')).toContainText('ventas offline pendientes');
    await page.getByRole('link',{name:'Ventas',exact:true}).click();
    await sincronizar();
    await expect(page.getByText('1 ventas sincronizadas.')).toBeVisible();assert.equal((await queue()).length,0);
    await sincronizar();await expect(page.getByText('0 ventas sincronizadas.')).toBeVisible();
    // Conflicto: otro dispositivo cierra; la venta local sigue guardada tras el error.
    await page.getByRole('button',{name:/Agregar Alimento/}).click();await context.setOffline(true);
    await page.getByRole('button',{name:'Guardar venta offline'}).click();await expect(page.getByText(/Venta pendiente guardada/)).toBeVisible();
    await context.setOffline(false);
    const svc=require('../../backend/src/services/cajaService'),c=(await svc.actual(f.t.id,f.seller)).caja;
    await svc.cerrar(f.t.id,f.owner,c.id,{saldoFinalReal:5000,esperadoConfirmado:5000});
    await svc.abrir(f.t.id,f.owner,{saldoInicial:0});
    await sincronizar();
    await expect(page.getByRole('alert')).toContainText('no corresponde al turno abierto');assert.equal((await queue()).length,1);
    console.log('OK navegador offline: guardado vinculado al turno, cierre local bloqueado con pendientes, sincronización sin duplicados y cola conservada ante cierre desde otro dispositivo.');
  }catch(e){console.error(e);throw e;}
  finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));memoria.sqlite.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
