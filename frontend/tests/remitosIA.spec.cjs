// Remito con IA: fotos (vista previa, quitar, analizar) y acceso del vendedor. API simulada, sin backend.
// La revisión, los precios, el borrador y la confirmación del remito se prueban en remitosIATabla.spec.cjs.
const {test,expect}=require('@playwright/test');
const baseURL=process.env.REMITOS_UI_URL||'http://127.0.0.1:5187';

function remito(){return {id:1,estado:'analizado',proveedorId:1,tipoComprobante:'remito',numeroComprobante:'0001-00042',fechaComprobante:'2026-10-28',versionRevision:1,datosDocumento:{proveedor:'Distribuidor',advertencias:[]},productos:[],detalles:[]};}

async function preparar(page,rol='dueño'){
  let analisis=0,archivosEnviados=0;
  const errores=[];page.on('pageerror',e=>errores.push(e.message));
  const usuario={id:1,nombre:rol==='dueño'?'Dueño':'Vendedor',rol,forrajeriaId:1,forrajeria:{nombre:'Prueba'}};
  await page.addInitScript(u=>{localStorage.setItem('saas_token','prueba');localStorage.setItem('saas_usuario',JSON.stringify(u));},usuario);
  // Pruebas de la carga detallada (la de siempre): la página abre por defecto en la carga rápida.
  await page.addInitScript(()=>localStorage.setItem('ingreso.vista','detallada'));
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;let data={ok:true};
    if(path==='/api/auth/me')data.usuario=usuario;
    else if(path==='/api/proveedores')data.proveedores=[{id:1,nombre:'Distribuidor'}];
    else if(path==='/api/productos')Object.assign(data,{productos:[],total:0,pagina:1,paginas:1,filtros:{categorias:[],marcas:[]}});
    else if(path==='/api/remitos-ia'&&req.method()==='GET')data.remitos=analisis?[{id:1,numeroComprobante:'0001-00042',estado:'analizado',createdAt:new Date().toISOString()}]:[];
    else if(path==='/api/remitos-ia/analizar'){analisis++;archivosEnviados=(req.postDataBuffer()?.toString('latin1').match(/name="imagenes"/g)||[]).length;data.remito=remito();}
    else if(path==='/api/remitos-ia/1')data.remito=remito();
    await route.fulfill({json:data});
  });
  await page.goto(baseURL+'/productos');
  return {errores,contadores:()=>({analisis,archivosEnviados})};
}

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aabcAAAAASUVORK5CYII=','base64');

for(const viewport of [{width:1440,height:1000},{width:390,height:844}])test(`fotos: vista previa, quitar una y analizar solo las que quedan (${viewport.width}px)`,async({page})=>{
  await page.setViewportSize(viewport);
  const estado=await preparar(page);
  await page.getByRole('button',{name:'Cargar remito con IA',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Ingreso de mercadería'})).toBeVisible();
  const analizar=page.getByRole('button',{name:'Analizar remito con IA'});
  await expect(analizar).toBeDisabled();
  // Entrada "Subir archivo" (la primera; la segunda es la cámara del celular).
  await page.locator('input[type=file]').first().setInputFiles([
    {name:'pagina1.png',mimeType:'image/png',buffer:png},
    {name:'pagina2.png',mimeType:'image/png',buffer:png}
  ]);
  await expect(page.locator('.remitos-ia-foto img')).toHaveCount(2);
  await expect(page.getByAltText('Página 2 del remito')).toBeVisible();
  await page.locator('.remitos-ia-foto').first().getByRole('button',{name:'Quitar'}).click();
  await expect(page.locator('.remitos-ia-foto img')).toHaveCount(1);
  await analizar.click();
  await expect(page.getByText('N° 0001-00042').first()).toBeVisible();
  expect(estado.contadores()).toEqual({analisis:1,archivosEnviados:1});
  const ancho=await page.evaluate(()=>document.documentElement.scrollWidth);
  expect(ancho).toBeLessThanOrEqual(viewport.width);
  expect(estado.errores).toEqual([]);
});

test('archivos no permitidos: muestra el error y no agrega nada',async({page})=>{
  const estado=await preparar(page);
  await page.goto(baseURL+'/ingreso-mercaderia');
  await page.locator('input[type=file]').first().setInputFiles([{name:'notas.txt',mimeType:'text/plain',buffer:Buffer.from('hola')}]);
  await expect(page.getByText('Máximo 6 archivos, 8 MB cada uno y 24 MB en total.')).toBeVisible();
  await expect(page.locator('.remitos-ia-foto')).toHaveCount(0);
  expect(estado.contadores().analisis).toBe(0);
  expect(estado.errores).toEqual([]);
});

test('el vendedor no tiene acceso a la carga de remitos',async({page})=>{
  const estado=await preparar(page,'vendedor');
  await expect(page.getByRole('heading',{name:'Productos y stock'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Cargar remito con IA',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Ingreso de mercadería'})).toHaveCount(0);
  // Escribiendo la dirección a mano vuelve a Productos.
  await page.goto(baseURL+'/ingreso-mercaderia');
  // Entra solo a contar lo que llegó: sin remitos con IA ni costos (la clave del dueño la exige el servidor).
  await expect(page.getByRole('heading',{name:'Llegó mercadería'})).toBeVisible();
  await expect(page.getByText(/factura|costo/i)).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Ingreso de mercadería'})).toHaveCount(0);
  expect(estado.contadores().analisis).toBe(0);
  expect(estado.errores).toEqual([]);
});
