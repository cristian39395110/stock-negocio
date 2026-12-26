const path = require('node:path');
require('../../backend/node_modules/dotenv').config({path:path.resolve(__dirname,'../../backend/.env')});
require('../../backend/tests/soloBasePruebas');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('../../backend/node_modules/jsonwebtoken');
const {chromium, expect} = require('@playwright/test');
const M = require('../../backend/src/models');
const db = require('../../backend/src/config/database');
const products = require('../../backend/src/services/productoComercialService');
const sales = require('../../backend/src/services/ventaComercialService');
const inventory = require('../../backend/src/services/inventarioService');
const app = require('../../backend/src/app');

(async () => {
  // Usa exclusivamente una base de pruebas ya preparada. Nunca sync ni DDL.
  await db.authenticate();
  const tag = crypto.randomUUID(), fecha = new Date(Date.now()+86400000*10);
  let tenant, server, browser;
  try {
    tenant = await M.Forrajeria.create({nombre:`Carga fraccionada ${tag}`, estadoSuscripcion:'ACTIVA', fechaVencimiento:fecha, fechaLimiteTolerancia:fecha});
    const owner = await M.Usuario.create({forrajeriaId:tenant.id, nombre:'Prueba', usuario:tag, rol:'dueño', passwordHash:'sin-login'});
    // Vender requiere la caja abierta.
    await require('../../backend/src/services/cajaService').abrir(tenant.id, owner, {saldoInicial:0});
    const token = jwt.sign({id:owner.id}, process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
    server = app.listen(0,'127.0.0.1');
    await new Promise(r => server.once('listening',r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const api = async (url, body, method='POST') => {
      const res = await fetch(base+'/api'+url,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
      return {status:res.status,...await res.json()};
    };
    browser = await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    const context = await browser.newContext({permissions:['camera']});
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.addInitScript(({token,id,forrajeriaId}) => {
      localStorage.setItem('saas_token',token);
      localStorage.setItem('saas_usuario',JSON.stringify({id,forrajeriaId,rol:'dueño',nombre:'Prueba'}));
    },{token,id:owner.id,forrajeriaId:tenant.id});
    const nuevo = async (tipo,nombre) => {
      await page.goto(base+'/productos');
      await page.getByRole('button',{name:'+ Nuevo producto',exact:true}).click();
      await page.getByLabel('Nombre del producto',{exact:true}).fill(nombre);
      await page.getByRole('radio',{name:tipo==='liquido'?/Bidón y litros/:/Bolsa y kilos/}).check();
    };
    const guardar = async () => {
      const respuesta = page.waitForResponse(r=>r.url().endsWith('/api/productos') && r.request().method()==='POST');
      await page.getByRole('button',{name:'Guardar producto',exact:true}).click();
      const r = await respuesta, data = await r.json();
      assert.equal(r.status(),201,JSON.stringify(data));
      return M.Producto.findByPk(data.producto.id);
    };
    const presentaciones = p => M.PresentacionProducto.findAll({where:{productoId:p.id},order:[['id','ASC']]});
    const vender = (p,pr,cantidad) => sales.crear(tenant.id,owner,{detalles:[{productoId:p.id,presentacionId:pr?.id,cantidad}]});

    await nuevo('liquido','Detergente directo');
    await page.getByRole('radio',{name:'Cargar litros disponibles',exact:true}).check();
    await page.getByLabel('Costo por litro',{exact:true}).fill('1000');
    await page.getByLabel('¿Cuántos litros tenés disponibles?',{exact:true}).fill('200');
    const precios = page.getByLabel('Precio final de venta',{exact:true});
    for (const [i,valor] of ['800','1500','2900','7000'].entries()) await precios.nth(i).fill(valor);
    const filaBase = page.locator('.producto-presentacion').filter({has:page.getByRole('checkbox',{name:'Vender 1 litro',exact:true})});
    await filaBase.locator('summary').click();
    await filaBase.getByLabel('Código de barras de esta presentación (opcional)',{exact:true}).fill(`litro-${tag}`);
    await filaBase.getByRole('button',{name:'📷 Escanear presentación',exact:true}).click();
    await expect(page.locator('video')).toBeVisible();
    await page.getByRole('button',{name:'Cerrar cámara',exact:true}).click();
    await page.getByRole('checkbox',{name:'Vender 5 litros',exact:true}).uncheck();
    await expect(precios.nth(3)).toBeDisabled();
    // Cambiar de modalidad conserva el borrador directo, sin arrastrar stock a envases.
    await page.getByRole('radio',{name:'Controlar bidones cerrados y abiertos',exact:true}).check();
    await expect(page.getByLabel('Cantidad de bidones cerrados',{exact:true})).toHaveValue('0');
    await page.getByLabel('¿Cuánto te cuesta cada bidón?',{exact:true}).fill('20000');
    await page.getByRole('radio',{name:'Cargar litros disponibles',exact:true}).check();
    await expect(page.getByLabel('Costo por litro',{exact:true})).toHaveValue('1000');
    await expect(page.getByLabel('¿Cuántos litros tenés disponibles?',{exact:true})).toHaveValue('200');
    await expect(precios.nth(2)).toHaveValue('2900');
    const liquido = await guardar(), prs = await presentaciones(liquido);
    assert.equal(liquido.stock,'200.000'); assert.equal(liquido.costo,'1000.0000'); assert.equal(liquido.controlEnvases,false);
    assert.equal(await M.EnvaseInventario.count({where:{productoId:liquido.id}}),0);
    assert.equal(prs.length,4); assert.equal(prs[3].activo,false);
    await vender(liquido,prs[0],1); await vender(liquido,prs[2],1);
    await liquido.reload(); assert.equal(liquido.stock,'197.500');
    const movimientos = await M.StockMovimiento.count({where:{productoId:liquido.id}});
    await assert.rejects(()=>vender(liquido,prs[2],100),/Stock insuficiente/);
    await assert.rejects(()=>vender(liquido,prs[3],1),/inactiva/);
    await liquido.reload(); assert.equal(liquido.stock,'197.500');
    assert.equal(await M.StockMovimiento.count({where:{productoId:liquido.id}}),movimientos);
    console.log('OK: UI alta 200 litros; precios independientes; 500 ml y 2 litros descuentan 2,5; stock insuficiente revierte la venta; medida desactivada no se vende.');

    await page.reload();
    await page.getByRole('row').filter({hasText:'Detergente directo'}).getByRole('button',{name:'Editar',exact:true}).click();
    await expect(page.getByLabel('Costo por litro',{exact:true})).toHaveValue('1000.0000');
    await page.getByRole('checkbox',{name:'Vender 5 litros',exact:true}).check();
    await page.getByLabel('Precio final de venta',{exact:true}).nth(2).fill('2950');
    await page.getByLabel('Modo de precio',{exact:true}).nth(0).selectOption('porcentaje');
    await page.getByLabel('Porcentaje de recargo',{exact:true}).fill('50');
    await page.getByLabel('Costo por litro',{exact:true}).fill('1100');
    await expect(page.getByLabel('Precio final de venta',{exact:true}).nth(2)).toHaveValue('2950');
    const editResponse=page.waitForResponse(r=>r.url().endsWith(`/api/productos/${liquido.id}`)&&r.request().method()==='PUT');
    await page.getByRole('button',{name:'Guardar producto',exact:true}).click();
    assert.equal((await editResponse).status(),200);
    await liquido.reload(); assert.equal(liquido.stock,'197.500');
    assert.equal((await presentaciones(liquido))[2].precioVenta,'2950.00');
    assert.equal((await presentaciones(liquido))[3].activo,true);
    assert.equal(await M.CodigoProducto.count({where:{productoId:liquido.id,codigo:`litro-${tag}`}}),1);
    const historico = await M.DetalleVenta.findOne({where:{productoId:liquido.id,presentacionId:prs[2].id}});
    assert.equal(historico.precioUnitario,'2900.00');
    console.log('OK: edición conserva stock, códigos y precios históricos; reactiva medidas y respeta precios manuales al cambiar costo.');

    await nuevo('liquido','Bidones');
    await page.getByRole('radio',{name:'Controlar bidones cerrados y abiertos',exact:true}).check();
    await page.getByLabel('¿Cuánto te cuesta cada bidón?',{exact:true}).fill('20000');
    await page.getByLabel('Cantidad de bidones cerrados',{exact:true}).fill('10');
    await page.getByLabel('¿Cuántos litros trae cada bidón?',{exact:true}).fill('20');
    for(const [i,precio] of ['750','1500','2900','7000','25000'].entries())await page.getByLabel('Precio final de venta',{exact:true}).nth(i).fill(precio);
    const bidones = await guardar(), bidonPrs = await presentaciones(bidones), litro=bidonPrs.find(p=>Number(p.factor)===1),bidon=bidonPrs.find(p=>p.requiereCerrado);
    assert.equal(bidones.stock,'200.000');
    await products.ajustar(tenant.id,owner.id,bidones.id,{tipo:'ajuste',capacidadEnvase:20,envasesCerrados:10,envasesAbiertos:['5.5'],motivo:'Registrar contenido abierto mediante ajuste físico'});
    await bidones.reload();
    assert.equal(bidones.stock,'205.500'); assert.equal(bidones.costo,'1000.0000');
    await vender(bidones,litro,'0.5'); await vender(bidones,bidon,1); await bidones.reload();
    let resumen = await inventory.resumen(bidones); assert.equal(resumen.cerrados,9); assert.equal(resumen.contenidoAbierto,'5.000'); assert.equal(bidones.stock,'185.000');
    console.log('OK: 10 bidones de 20 L más 5,5 abiertos; venta fraccionada consume abiertos y venta completa consume un bidón cerrado.');

    await nuevo('bolsa','Kilos directos');
    await page.getByRole('radio',{name:'Cargar kilos disponibles',exact:true}).check();
    await page.getByLabel('Costo por kg',{exact:true}).fill('1000');
    await page.getByLabel('¿Cuántos kilos tenés disponibles?',{exact:true}).fill('50.25');
    await page.getByLabel('Modo de precio',{exact:true}).selectOption('porcentaje');
    await page.getByLabel('Porcentaje de recargo',{exact:true}).fill('50');
    await expect(page.getByLabel('Precio final de venta',{exact:true})).toHaveValue('1500.00');
    await page.getByRole('button',{name:'+ Agregar presentación',exact:true}).click();
    await page.getByLabel('Nombre de la presentación',{exact:true}).last().fill('Bolsa 22 kg');
    await page.getByLabel('Cantidad de kg que descuenta',{exact:true}).fill('22');
    await page.getByLabel('Modo de precio',{exact:true}).nth(1).selectOption('porcentaje');
    await page.getByLabel('Porcentaje de recargo',{exact:true}).nth(1).fill('35');
    await expect(page.getByLabel('Precio final de venta',{exact:true}).nth(1)).toHaveValue('29700.00');
    const kilos = await guardar(), [kg,paquete] = await presentaciones(kilos);
    await vender(kilos,kg,'0.25'); await vender(kilos,paquete,1); await kilos.reload(); assert.equal(kilos.stock,'28.000');
    await products.ajustar(tenant.id,owner.id,kilos.id,{tipo:'ingreso',cantidad:2,costoCompra:1500});
    await kilos.reload(); assert.equal(kilos.stock,'30.000'); assert.equal(kilos.precioVenta,'1500.00');
    console.log('OK: kilos directos, recargos 50% por kilo y 35% por 22 kg, stock compartido y recepción con costo sin modificar precios.');

    await nuevo('bolsa','Bolsas');
    await page.getByRole('radio',{name:'Controlar bolsas cerradas y abiertas',exact:true}).check();
    await page.getByLabel('¿Cuánto te cuesta cada bolsa?',{exact:true}).fill('22000');
    await page.getByLabel('Cantidad de bolsas cerradas',{exact:true}).fill('10');
    await page.getByLabel('¿Cuántos kilos trae cada bolsa?',{exact:true}).fill('22');
    await page.getByLabel('Precio final de venta',{exact:true}).nth(0).fill('1500');
    await page.getByLabel('Precio final de venta',{exact:true}).nth(1).fill('29700');
    const bolsas = await guardar(), [porKilo,bolsa] = await presentaciones(bolsas);
    await vender(bolsas,porKilo,'0.5'); await vender(bolsas,bolsa,1); await bolsas.reload();
    resumen = await inventory.resumen(bolsas); assert.equal(bolsas.stock,'197.500'); assert.equal(resumen.cerrados,8); assert.equal(resumen.contenidoAbierto,'21.500');
    await assert.rejects(()=>vender(bolsas,bolsa,9),/cerrados|insuficiente/);
    const fallo = await api(`/productos/${bolsas.id}`,{controlEnvases:false},'PUT'); assert.equal(fallo.status,400);
    const previo = await products.crear(tenant.id,owner.id,{nombre:'Anterior',tipoComercial:'liquido',contenidoEnvase:20,cantidadComprada:10,costoCompra:20000,precioVenta:1500,precioEnvase:25000});
    assert.equal(previo.stock,'200.000'); assert.equal(previo.controlEnvases,true);
    const editado = await api(`/productos/${previo.id}`,{nombre:'Anterior editado',precioVenta:1600},'PUT'); assert.equal(editado.status,200);
    await previo.reload(); assert.equal(previo.stock,'200.000');
    const desactivar = await api(`/productos/${liquido.id}`,{presentaciones:[{id:prs[1].id,activo:false}]},'PUT'); assert.equal(desactivar.status,200);
    await assert.rejects(()=>vender(liquido,null,1),/inactiva/);
    const vendedor = (await products.listar(tenant.id,'vendedor')).find(p=>p.id===liquido.id);
    assert.equal(vendedor.costo,undefined); assert.equal(vendedor.presentacionesInactivas,undefined); assert.ok(!vendedor.presentaciones.some(p=>p.id===prs[1].id));
    assert.deepEqual(errors,[]);
    await page.setViewportSize({width:390,height:844});
    await page.goto(base+'/productos');
    await page.getByRole('row').filter({hasText:'Detergente directo'}).getByRole('button',{name:'Editar',exact:true}).click();
    assert.ok(await page.locator('.producto-form-nuevo').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    console.log('OK: bolsas cerradas/abiertas, stock insuficiente, edición de productos anteriores, vendedor sin costos ni medidas inactivas y formulario móvil sin desborde.');
  } finally {
    await browser?.close();
    if(server) await new Promise(r=>server.close(r));
    if(tenant) {
      // Sólo eliminar los registros creados por esta ejecución, en la base de pruebas.
      await db.transaction(async transaction=>{
        for(const model of [M.DetalleVenta,M.StockMovimiento,M.HistorialPrecio,M.CodigoProducto,M.EnvaseInventario,M.Promocion,M.PresentacionProducto,M.Venta,M.Producto,M.Usuario]) {
          await model.destroy({where:{forrajeriaId:tenant.id},transaction});
        }
        await tenant.destroy({transaction});
      });
    }
    await db.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
