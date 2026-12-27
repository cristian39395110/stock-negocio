// Actualizar precios por proveedor, promoción de un producto, pestañas de remitos y menú.
// Backend real + frontend compilado. Uso: npx vite build && DB_NAME=forrajeria_test_xxx node tests/testPreciosPromosRemitos.cjs
const path=require('path');process.chdir(path.resolve(__dirname,'../../backend'));
require('../../backend/node_modules/dotenv').config();
if(!/test/i.test(process.env.DB_NAME||''))throw new Error('Usar base de pruebas.');
const {chromium,expect}=require('@playwright/test');
const db=require('../../backend/src/config/database'),M=require('../../backend/src/models');
const crypto=require('crypto'),bcrypt=require('../../backend/node_modules/bcryptjs');
const app=require('../../backend/src/app');
(async()=>{
  const id=crypto.randomUUID().slice(0,8),username=`precios-ui-${id}`,password=crypto.randomUUID(),date=new Date(Date.now()+86400000);
  const tenant=await M.Forrajeria.create({nombre:`Precios UI ${id}`,estadoSuscripcion:'ACTIVA',fechaVencimiento:date,fechaLimiteTolerancia:new Date(date.getTime()+7200000)});
  await M.Usuario.create({forrajeriaId:tenant.id,nombre:'Dueño',usuario:username,passwordHash:await bcrypt.hash(password,10),rol:'dueño'});
  const prov=await M.Proveedor.create({forrajeriaId:tenant.id,nombre:`Distribuidora ${id}`});
  const otro=await M.Proveedor.create({forrajeriaId:tenant.id,nombre:`Otra ${id}`});
  const crear=async(datos,pres)=>{const p=await M.Producto.create({forrajeriaId:tenant.id,categoria:'Alimentos',modoCalculoPrecio:'manual',unidadVenta:datos.unidadBase,stock:'10',...datos});for(const x of pres)await M.PresentacionProducto.create({forrajeriaId:tenant.id,productoId:p.id,activo:true,...x});return p;};
  const alimento=await crear({nombre:`Agrocan ${id}`,unidadBase:'kg',costo:'666.6667',precioVenta:'1000.00',proveedorId:prov.id},[{nombre:'1 kilo',factor:'1.000',precioVenta:'1000.00',esBase:true},{nombre:'Bolsa 15 kg',factor:'15.000',precioVenta:'13000.00'}]);
  const arroz=await crear({nombre:`Arroz ${id}`,unidadBase:'unidad',costo:'916.6667',precioVenta:'1200.00',proveedorId:prov.id},[{nombre:'Unidad',factor:'1.000',precioVenta:'1200.00',esBase:true},{nombre:'Pack x12',factor:'12.000',precioVenta:'13000.00'}]);
  const ajeno=await crear({nombre:`Lavandina ${id}`,unidadBase:'litro',costo:'500',precioVenta:'900.00',proveedorId:otro.id},[{nombre:'1 litro',factor:'1.000',precioVenta:'900.00',esBase:true}]);
  const precio=async(p,nombre)=>String((await M.PresentacionProducto.findOne({where:{productoId:p.id,nombre}})).precioVenta);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}`;
  const shots=path.resolve(__dirname,'../test-results');require('fs').mkdirSync(shots,{recursive:true});
  let browser;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});
    for(const [nombre,viewport] of [['compu',{width:1366,height:900}],['celular',{width:390,height:844}]]){
      const context=await browser.newContext({viewport});const page=await context.newPage();
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);await page.getByLabel('Usuario',{exact:true}).fill(username);await page.getByLabel('Contraseña',{exact:true}).fill(password);await page.getByRole('button',{name:'Ingresar',exact:true}).click();
      const menu=page.locator('nav');
      await expect(menu.getByRole('link',{name:'Actualizar precios',exact:true})).toHaveCount(1);
      await expect(menu.getByRole('link',{name:'Importar productos'})).toHaveCount(0);
      await expect(menu.getByRole('link',{name:'Ingreso de mercadería',exact:true})).toHaveCount(1);

      // Actualizar precios por proveedor.
      await page.goto(`${url}/precios`);
      await page.getByLabel('Proveedor',{exact:true}).selectOption(String(prov.id));
      await expect(page.locator('.precios-item')).toHaveCount(2);
      await expect(page.locator('.precios-lista')).not.toContainText(`Lavandina ${id}`);
      const aplicarBtn=page.getByRole('button',{name:/^Aplicar/});
      await expect(aplicarBtn).toBeDisabled();
      if(nombre==='compu'){
        // % sobre precio del proveedor, solo Agrocan: bolsa 10.000 × 1,40 = 14.000; kilo 666,67 × 1,40 = 933,33 → $940 (redondeo $10 arriba).
        await page.getByRole('radio',{name:/sobre precio del proveedor/}).click();
        await page.getByLabel('Porcentaje',{exact:true}).fill('40');
        await page.getByLabel('Redondeo',{exact:true}).selectOption('10');
        await page.getByLabel(`Seleccionar Agrocan ${id}`).check();
        const item=page.locator('.precios-item',{hasText:`Agrocan ${id}`});
        await expect(item).toContainText('$ 14.000');await expect(item).toContainText('$ 940');
        await expect(aplicarBtn).toHaveText(/Aplicar 40 % a 1 producto/);
        await page.screenshot({path:path.join(shots,`precios-${nombre}.png`),fullPage:true});
        await aplicarBtn.click();
        await expect(page.getByRole('dialog',{name:'Confirmar precios'})).toContainText('2');
        await page.getByRole('button',{name:/^Aplicar a \d+ productos?$/}).click();
        await expect(page.getByRole('status')).toContainText('Precios actualizados');
        if(await precio(alimento,'Bolsa 15 kg')!=='14000.00'||await precio(alimento,'1 kilo')!=='940.00')throw new Error('Agrocan no quedó con los precios esperados.');
        if(await precio(arroz,'Pack x12')!=='13000.00')throw new Error('Se modificó un producto no seleccionado.');
        console.log('OK compu: % sobre precio del proveedor solo a lo marcado (bolsa $14.000, kilo $940); lo demás intacto.');
      }else{
        // Celular: toda la línea, % sobre precio actual 10 %.
        await page.getByLabel('Porcentaje',{exact:true}).fill('10');
        await page.getByLabel('Seleccionar toda la línea').check();
        await expect(aplicarBtn).toHaveText(/a 2 productos/);
        const desborde=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
        if(desborde>1){const quienes=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>window.innerWidth+1).slice(0,8).map(e=>`${e.tagName.toLowerCase()}.${[...e.classList].join('.')} → ${Math.round(e.getBoundingClientRect().right)}`));throw new Error(`Actualizar precios se desborda ${desborde}px en celular: ${quienes.join(' | ')}`);}
        await page.screenshot({path:path.join(shots,`precios-${nombre}.png`),fullPage:true});
        await aplicarBtn.click();await page.getByRole('button',{name:/^Aplicar a \d+ productos?$/}).click();
        await expect(page.getByRole('status')).toContainText('Precios actualizados');
        if(await precio(arroz,'Pack x12')!=='14300.00'||await precio(arroz,'Unidad')!=='1320.00'||await precio(alimento,'Bolsa 15 kg')!=='15400.00')throw new Error('Toda la línea no subió 10 %.');
        if(await precio(ajeno,'1 litro')!=='900.00')throw new Error('Se modificó un producto de otro proveedor.');
        console.log('OK celular: toda la línea del proveedor +10 % sobre precio actual; otro proveedor intacto; sin desborde.');
      }

      // Promoción de un producto con el nuevo diseño.
      await page.goto(`${url}/promociones`);
      await page.getByLabel('Nombre de la promoción').fill(`5 kg Agrocan ${nombre}`);
      await page.getByLabel('Producto de la promoción').selectOption(String(alimento.id));
      await page.getByLabel('Cantidad de la promoción').fill('5');
      await expect(page.locator('.promos-resumen')).toContainText('Precio normal');
      await page.getByLabel('Precio de la promoción').fill('99999999');
      await expect(page.locator('.promos-errores')).toContainText('menor que el precio normal');
      await page.getByLabel('Precio de la promoción').fill('4000');
      await expect(page.locator('.promos-ahorro')).toBeVisible();
      if(nombre==='celular'){const d=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);if(d>1)throw new Error(`Promociones se desborda ${d}px en celular.`);}
      await page.screenshot({path:path.join(shots,`promo-${nombre}.png`),fullPage:true});
      await page.getByRole('button',{name:'Crear promoción',exact:true}).click();
      await expect(page.getByRole('status')).toContainText('Promoción creada');
      const promo=await M.Promocion.findOne({where:{forrajeriaId:tenant.id,nombre:`5 kg Agrocan ${nombre}`}});
      if(!promo||promo.tipo!=='cantidad_x_precio'||Number(promo.cantidadMinima)!==5||Number(promo.precioFijo)!==4000||promo.productoId!==alimento.id)throw new Error('La promoción no se guardó como se esperaba.');
      console.log(`OK ${nombre}: promoción de un producto creada con el nuevo diseño (5 × Agrocan = $4.000).`);

      // Remitos anteriores en pestaña, con número de comprobante (listado simulado).
      await page.route('**/api/remitos-ia',r=>r.request().method()==='GET'?r.fulfill({json:{ok:true,remitos:[
        {id:9,estado:'confirmado',numeroComprobante:'0001-00004567',createdAt:'2026-10-30T23:15:00.000Z'},
        {id:8,estado:'analizado',numeroComprobante:'A-0002-00000088',createdAt:'2026-10-29T12:00:00.000Z'},
        {id:7,estado:'analizado',numeroComprobante:null,createdAt:'2026-10-28T12:00:00.000Z'}]}}):r.continue());
      await page.goto(`${url}/productos`);
      await page.getByRole('button',{name:'Cargar remito con IA'}).click();
      await expect(page).toHaveURL(/\/ingreso-mercaderia$/);
      await expect(page.getByRole('heading',{name:'Ingreso de mercadería',exact:true})).toBeVisible();
      await expect(page.locator('.ps-tabla')).toHaveCount(0);
      await expect(page.getByRole('tab',{name:/Cargar remito/})).toHaveAttribute('aria-selected','true');
      await expect(page.locator('.remitos-ia-historial')).toHaveCount(0);
      await page.getByRole('tab',{name:/Remitos anteriores/}).click();
      const hist=page.locator('.remitos-ia-historial');
      await expect(hist).toContainText('N° 0001-00004567');await expect(hist).toContainText('N° A-0002-00000088');
      await expect(hist).toContainText('Sin número');await expect(hist).not.toContainText('Remito #9');
      await page.getByLabel('Filtrar remitos por estado').selectOption('pendientes');
      await expect(hist.locator('.remitos-ia-historial-item')).toHaveCount(2);
      await page.getByLabel('Buscar por número de comprobante').fill('4567');
      await expect(hist).toContainText('No hay remitos con ese filtro');
      await page.getByLabel('Filtrar remitos por estado').selectOption('todos');
      await expect(hist.locator('.remitos-ia-historial-item')).toHaveCount(1);
      await page.getByLabel('Buscar por número de comprobante').fill('');
      if(nombre==='celular'){const d=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);if(d>1)throw new Error(`Remitos se desborda ${d}px en celular.`);}
      await page.screenshot({path:path.join(shots,`remitos-${nombre}.png`),fullPage:false});
      console.log(`OK ${nombre}: Ingreso de mercadería en su propia página; remitos anteriores en pestaña, con N° de comprobante, filtro y búsqueda.`);
      await page.unroute('**/api/remitos-ia');

      // Lista de productos: costo por presentación, subir precio y ajustar stock desde la fila.
      await page.goto(`${url}/productos`);
      const filaArroz=page.locator('.ps-tabla tbody tr',{hasText:`Arroz ${id}`});
      await expect(filaArroz).toContainText('costo $ 916,67');
      await expect(filaArroz).toContainText('costo $ 11.000,00');
      await filaArroz.getByRole('button',{name:'Subir precio'}).click();
      const modalPrecio=page.getByRole('dialog',{name:`Subir precio de Arroz ${id}`});
      await expect(modalPrecio).toBeVisible();
      if(nombre==='compu'){
        await page.keyboard.press('Escape');
        await expect(modalPrecio).toBeHidden();
        await filaArroz.getByRole('button',{name:'Sumar o corregir stock'}).click();
        const modalStock=page.getByRole('dialog',{name:`Ingreso o ajuste de Arroz ${id}`});
        await expect(modalStock).toBeVisible();
        await modalStock.getByRole('button',{name:'Cerrar'}).click();
        await expect(modalStock).toBeHidden();
        console.log('OK compu: costo por presentación en la lista; ventanas de subir precio y de stock abren y cierran.');
      }else{
        // Arroz venía de +10 % en toda la línea: unidad 1.320 y pack 14.300 → +10 % = 1.452 y 15.730.
        await modalPrecio.getByLabel('Porcentaje a subir').fill('10');
        await expect(modalPrecio).toContainText('$ 15.730');
        await expect(modalPrecio).toContainText('$ 1.452');
        const d=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);if(d>1)throw new Error(`Ventana de precio se desborda ${d}px en celular.`);
        await page.screenshot({path:path.join(shots,`subir-precio-${nombre}.png`)});
        await modalPrecio.getByRole('button',{name:'Aplicar nuevo precio'}).click();
        await expect(modalPrecio).toBeHidden();
        await expect(page.getByRole('status')).toContainText('Precios actualizados');
        if(await precio(arroz,'Pack x12')!=='15730.00'||await precio(arroz,'Unidad')!=='1452.00')throw new Error('Subir precio desde la lista no guardó lo esperado.');
        await expect(filaArroz).toContainText('$ 15.730,00');

        // Ingreso de 5 unidades desde la fila: stock 10 → 15.
        await filaArroz.getByRole('button',{name:'Sumar o corregir stock'}).click();
        const modalStock=page.getByRole('dialog',{name:`Ingreso o ajuste de Arroz ${id}`});
        await modalStock.getByLabel('Cantidad',{exact:true}).fill('5');
        await modalStock.getByLabel('Motivo',{exact:true}).fill('Prueba desde la lista');
        await page.screenshot({path:path.join(shots,`stock-${nombre}.png`)});
        await modalStock.getByRole('button',{name:'Registrar movimiento'}).click();
        await expect(modalStock).toBeHidden();
        if(Number((await M.Producto.findByPk(arroz.id)).stock)!==15)throw new Error('El ingreso de stock desde la lista no sumó 5.');
        await expect(filaArroz).toContainText('15 unidad');
        console.log('OK celular: subir 10 % desde la fila (pack $15.730, unidad $1.452) e ingreso de 5 unidades (stock 15).');
      }

      if(errors.length)throw new Error(errors.join('\n'));
      await context.close();
    }
    console.log('OK sin errores JavaScript.');
  }finally{await browser?.close();await new Promise(r=>server.close(r));await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
