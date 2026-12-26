// Pruebas reales de los servicios sobre SQLite en memoria; no conecta a MySQL.
const assert=require('node:assert/strict');
const modelos=require('../src/models/remitosIA')();
const memoria=require('./helpers/cajaMemoria')(modelos);
const {models:M,sqlite,run,app,token}=memoria;
const service=require('../src/services/remitoIAService');
const C=require('../src/services/remitoCalculosService');
const {candidatos}=require('../src/services/coincidenciasRemitoService');
const vision=require('../src/services/remitoVisionService');
const D=require('../src/services/cantidadesService');
// Operaciones necesarias para los envases/altas, también dentro de la transacción SQLite.
M.EnvaseInventario.bulkCreate=async(rows,opts)=>{for(const row of rows)await M.EnvaseInventario.create(row,opts);};
M.PresentacionProducto.findOrCreate=async({where,defaults,transaction})=>{const found=await M.PresentacionProducto.findOne({where,transaction});return found?[found,false]:[await M.PresentacionProducto.create({...defaults,...where},{transaction}),true];};
sqlite.exec('CREATE UNIQUE INDEX remito_idem ON remitos_ia(forrajeriaId,claveIdempotencia); CREATE UNIQUE INDEX remito_doc ON remitos_ia(forrajeriaId,claveComprobanteConfirmado)');
let checks=0;
const test=async(name,fn)=>{await fn();checks++;console.log('OK',name);};
async function main(){
  const a=await M.Forrajeria.create({nombre:'Negocio A',estadoSuscripcion:'ACTIVA'}),b=await M.Forrajeria.create({nombre:'Negocio B',estadoSuscripcion:'ACTIVA'});
  const owner=await M.Usuario.create({forrajeriaId:a.id,nombre:'Dueño',usuario:'owner',rol:'dueño',activo:true}),seller=await M.Usuario.create({forrajeriaId:a.id,nombre:'Vendedor',usuario:'seller',rol:'vendedor',activo:true});
  const proveedor=await M.Proveedor.create({forrajeriaId:a.id,nombre:'Distribuidor'});
  const p=await M.Producto.create({forrajeriaId:a.id,nombre:'Nutricar Adulto',marca:'Nutricar',tipoComercial:'bolsa',unidadBase:'kg',controlEnvases:true,permiteDecimal:true,stock:'20.000',costo:'1000.0000',precioVenta:'1400.00',modoCalculoPrecio:'manual'});
  const kg=await M.PresentacionProducto.create({forrajeriaId:a.id,productoId:p.id,nombre:'Kilo',factor:'1.000',esBase:true,precioVenta:'1400.00',activo:true,permiteDecimal:true});
  const bolsa=await M.PresentacionProducto.create({forrajeriaId:a.id,productoId:p.id,nombre:'Bolsa 20 kg',factor:'20.000',precioVenta:'28000.00',porcentajeRecargo:'40.00',modoPrecio:'porcentaje',redondeoPrecio:0,requiereCerrado:true,permiteDecimal:false,activo:true});
  await M.EnvaseInventario.create({forrajeriaId:a.id,productoId:p.id,capacidad:'20.000',restante:'20.000',estado:'cerrado'});
  const ajeno=await M.Producto.create({forrajeriaId:b.id,nombre:'Producto ajeno',stock:0,costo:1,precioVenta:2,activo:true});
  const prAjena=await M.PresentacionProducto.create({forrajeriaId:b.id,productoId:ajeno.id,nombre:'Unidad',factor:1,precioVenta:2,activo:true});
  const extra={descripcion:'NUT ADUL 20KG',codigoProveedor:'X',codigoBarras:null,marca:'Nutricar',variante:'Adulto',contenido:'20 kg',unidad:'bolsa',cantidad:10,costoUnitario:23000,subtotal:230000,descuentos:null,impuestos:null,advertencias:null,pagina:1};
  async function borrador(numero,rev={}){
    const prod=await M.Producto.findByPk(p.id),pr=await M.PresentacionProducto.findByPk(bolsa.id);
    const r=await M.Remito.create({forrajeriaId:a.id,usuarioId:owner.id,proveedorId:proveedor.id,claveIdempotencia:require('crypto').randomUUID(),hashImagenes:numero,tipoComprobante:'remito',numeroComprobante:numero,estado:'analizado',versionRevision:1,datosDocumento:{productos:[extra]}});
    await M.Detalle.create({forrajeriaId:a.id,remitoId:r.id,filaNumero:1,descripcionOriginal:extra.descripcion,datosExtraidos:extra,revision:{productoId:p.id,presentacionId:bolsa.id,cantidad:'10',costoCompra:'23000',confirmado:true,costoRevisado:true,snapshot:service.snapshot(prod,pr),precio:{modo:'mantener'},...rev},excluido:false});return r;
  }
  await test('conversión 10 bolsas = 200 kg, promedio y precio independiente',async()=>{const c=C.comparar(p,bolsa,'10','23000');assert.equal(c.cantidadBase,'200.000');assert.equal(c.stockPropuesto,'220.000');assert.equal(c.costoBaseCompra,'1150.0000');assert.equal(c.costoPromedioNuevo,'1136.3636');assert.equal(C.precio(c.costoBaseCompra,bolsa).precioVenta,'28000.00');assert.throws(()=>C.comparar(p,bolsa,'0.5','23000'));});
  await test('recargo, margen, rechazo de precio sin aprobación y cero',async()=>{assert.equal(C.precio('1150',bolsa,{modo:'anterior',aprobado:true}).precioVenta,'32200.00');assert.equal(C.precio('1150',bolsa,{modo:'recargo',valor:'50',aprobado:true}).precioVenta,'34500.00');assert.equal(C.precio('1150',bolsa,{modo:'manual',valor:'30000',aprobado:true}).precioVenta,'30000.00');assert.throws(()=>C.precio('1150',bolsa,{modo:'manual',valor:'30000'}));assert.throws(()=>C.precio('1150',{...bolsa,porcentajeRecargo:null},{modo:'anterior',aprobado:true}));assert.equal(C.comparar({...p,costo:0},bolsa,1,0).recargoCompra,null);assert.equal(C.precio(0,bolsa,{modo:'recargo',valor:40,aprobado:true}).precioVenta,'0.00');assert.ok(C.comparar(p,bolsa,1,15000).variacion<0);});
  await test('identidad estable, proveedor/tipo/negocio separados',async()=>{assert.equal(C.identidad(a.id,1,'Remito','0001-001'),C.identidad(a.id,1,'remito','0001 001'));assert.notEqual(C.identidad(a.id,1,'remito','1'),C.identidad(b.id,1,'remito','1'));assert.throws(()=>C.identidad(a.id,1,'remito',''));});
  await test('lectura inválida, firma y JSON del driver',async()=>{assert.throws(()=>vision.validar({productos:[{...extra,cantidad:-1}],advertencias:[],proveedor:null,tipoComprobante:null,numeroComprobante:null,fecha:null,total:null}));assert.equal(require('../src/middlewares/imagenesRemitoMiddleware').firma({buffer:Buffer.from('fake'),mimetype:'image/jpeg'}),false);assert.deepEqual(require('../src/models/remitosIA')().Detalle.build({revision:'{"a":1}'}).revision,{a:1});await assert.rejects(modelos.Remito.sync());});
  await test('similitud, variantes, código, presentación y asociación previa',async()=>{const catalog=[{...p,presentaciones:[{...bolsa,codigos:[{codigo:'123'}]}]},{...p,id:99,nombre:'Nutricar Cachorro',presentaciones:[{...bolsa,id:99,codigos:[]}]}];const c=candidatos(extra,catalog);assert.equal(c[0].productoId,p.id);assert.ok(c.find(c=>c.productoId===99)?.diferencias.length||!c.some(c=>c.productoId===99));assert.ok(candidatos({...extra,codigoBarras:'123'},catalog)[0].razones.some(r=>r.includes('barras')));assert.ok(candidatos(extra,catalog,[{claveAsociacion:C.claveAsociacion(extra),productoId:p.id,presentacionId:bolsa.id}])[0].razones.some(r=>r.includes('Asociación')));assert.deepEqual(candidatos({...extra,descripcion:'zzzz',marca:null,variante:null,contenido:null,unidad:null},catalog),[]);});
  let confirmado;
  await test('confirmación real recibe envases y conserva ambos precios',async()=>{const r=await borrador('001');confirmado=r;await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});const actualizado=await M.Producto.findByPk(p.id);assert.equal(actualizado.stock,'220.000');assert.equal(actualizado.costo,'1136.3636');assert.equal(actualizado.precioVenta,'1400.00');assert.equal((await M.PresentacionProducto.findByPk(bolsa.id)).precioVenta,'28000.00');assert.equal(await M.EnvaseInventario.count({where:{productoId:p.id}}),11);assert.equal(await M.StockMovimiento.count({where:{productoId:p.id}}),1);assert.equal((await M.Asociacion.findAll())[0].productoId,p.id);});
  await test('reintento y confirmaciones concurrentes no duplican',async()=>{const args=[a.id,owner.id,confirmado.id,{aprobado:true,versionRevision:1}];const out=await Promise.all([service.confirmar(...args),service.confirmar(...args)]);assert.ok(out.every(r=>r.repetido));assert.equal(await M.StockMovimiento.count({where:{productoId:p.id}}),1);const r=await borrador('002');await Promise.all([service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1})]);assert.equal(await M.StockMovimiento.count({where:{productoId:p.id}}),2);});
  await test('documento duplicado desde otro borrador bloqueado',async()=>{const r=await borrador('001');const antes=(await M.Producto.findByPk(p.id)).stock;await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),/ya fue ingresado/);assert.equal((await M.Producto.findByPk(p.id)).stock,antes);});
  await test('revisión vieja, sin aprobación y producto ajeno bloqueados',async()=>{let r=await borrador('003',{productoId:ajeno.id,presentacionId:prAjena.id});await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}));r=await borrador('004',{snapshot:'viejo'});await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),/Cambió/);r=await borrador('005',{confirmado:false});await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}));await assert.rejects(service.obtener(b.id,r.id),/no encontrado/);});
  await test('precio aprobado afecta solo la presentación elegida',async()=>{const r=await borrador('006',{precio:{modo:'anterior',aprobado:true}});await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});assert.equal((await M.PresentacionProducto.findByPk(bolsa.id)).precioVenta,'32200.00');assert.equal((await M.Producto.findByPk(p.id)).precioVenta,'1400.00');});
  await test('código de barras en otra presentación, coincidencias unidas y lectura de envase',async()=>{
    let r=await borrador('016',{aprobarCodigoBarras:true,codigoBarras:'7790001000040',presentacionCodigoId:kg.id});
    await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});
    const cod=await M.CodigoProducto.findOne({where:{codigo:'7790001000040'}});assert.equal(cod.presentacionId,kg.id);assert.equal(cod.productoId,p.id);
    r=await borrador('017',{aprobarCodigoBarras:true,codigoBarras:'7790001000057',presentacionCodigoId:prAjena.id});const stock=(await M.Producto.findByPk(p.id)).stock;
    await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),/no pertenece al producto/);assert.equal((await M.Producto.findByPk(p.id)).stock,stock);
    r=await borrador('018',{aprobarCodigoBarras:true,codigoBarras:'7790001000057'});await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});
    assert.equal((await M.CodigoProducto.findOne({where:{codigo:'7790001000057'}})).presentacionId,bolsa.id);
    const catalogo=[{id:7,nombre:'Agrocan Adulto 15kg',marca:'Agrocan',unidadBase:'kg',presentaciones:[{id:70,nombre:'Bolsa 15 kg',factor:'15',activo:true,codigos:[]}]},{id:8,nombre:'Sabrositos Gato Adulto',unidadBase:'kg',presentaciones:[{id:80,nombre:'Bolsa 15 kg',factor:'15',activo:true,codigos:[]}]}];
    assert.deepEqual(candidatos({descripcion:'Agro Can Perro Adulto 15 KG'},catalogo).map(c=>c.productoId),[7]);
    assert.deepEqual(candidatos({descripcion:'Sabrositos Adulto Mix 15kg'},catalogo).map(c=>c.productoId),[8]);
    const leido=vision.validar({proveedor:null,tipoComprobante:null,numeroComprobante:null,fecha:null,total:null,advertencias:[],productos:[{...extra},{...extra,envase:'pack',unidadesPorEnvase:12,precioPor:'otro'}]});
    assert.deepEqual([leido.productos[0].envase,leido.productos[0].unidadesPorEnvase,leido.productos[0].precioPor],[null,null,null]);
    assert.deepEqual([leido.productos[1].envase,leido.productos[1].unidadesPorEnvase,leido.productos[1].precioPor],['pack',12,null]);
    assert.ok(vision.schema.properties.productos.items.required.includes('unidadesPorEnvase'));
  });
  await test('asignación manual renombra con el nombre del remito y protege duplicados',async()=>{
    const original=(await M.Producto.findByPk(p.id)).nombre;
    const otro=await M.Producto.create({forrajeriaId:a.id,nombre:'Nombre ocupado',stock:0,costo:1,precioVenta:2,activo:true});
    let r=await borrador('012',{actualizarNombre:true,nombreProducto:'Nombre ocupado'});const stock=(await M.Producto.findByPk(p.id)).stock;
    await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),/Ya existe otro producto/);assert.equal((await M.Producto.findByPk(p.id)).stock,stock);
    r=await borrador('013',{actualizarNombre:true,nombreProducto:''});await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),/Falta el nombre nuevo/);
    r=await borrador('014',{actualizarNombre:false,nombreProducto:'No aplicar'});await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});assert.equal((await M.Producto.findByPk(p.id)).nombre,original);
    r=await borrador('015',{actualizarNombre:true,nombreProducto:'NUT ADUL 20KG'});await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});
    assert.equal((await M.Producto.findByPk(p.id)).nombre,'NUT ADUL 20KG');assert.equal(await M.Auditoria.count({where:{accion:'renombrar_producto_remito_ia'}}),1);
    await (await M.Producto.findByPk(p.id)).update({nombre:original});await otro.update({activo:false});
  });
  await test('rollback revierte stock, envases, costos, precios y alta nueva',async()=>{
    const r=await borrador('007',{precio:{modo:'manual',valor:'40000',aprobado:true}});
    await M.Detalle.create({forrajeriaId:a.id,remitoId:r.id,filaNumero:2,descripcionOriginal:'Nuevo',datosExtraidos:{...extra,descripcion:'Nuevo'},excluido:false,revision:{confirmado:true,costoRevisado:true,cantidad:'2',costoCompra:'100',nuevo:{nombre:'Producto nuevo rollback',tipoComercial:'unidad',unidadBase:'unidad',controlEnvases:false,permiteDecimal:false,presentaciones:[{nombre:'unidad',factor:1,precioVenta:200}],presentacionCompraIndex:0}}});
    const dump=()=>JSON.stringify(['productos','presentaciones_producto','envases_inventario','stock_movimientos','historial_precios','asociaciones_producto_proveedor','remitos_ia_detalle'].map(t=>run(`SELECT * FROM ${t} ORDER BY id`)));
    const antes=dump(),crear=M.Auditoria.create;M.Auditoria.create=async()=>{throw new Error('Fallo de almacenamiento simulado');};
    await assert.rejects(service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1}),/Fallo de almacenamiento/);M.Auditoria.create=crear;
    assert.equal(dump(),antes);assert.equal((await M.Remito.findByPk(r.id)).estado,'analizado');
  });
  await test('guardar borrador no cambia inventario ni costos',async()=>{const r=await borrador('008');const antes=JSON.stringify(run('SELECT * FROM productos'));const d=(await M.Detalle.findAll({where:{remitoId:r.id}}))[0];const out=await service.guardar(a.id,r.id,{versionRevision:1,proveedorId:proveedor.id,tipoComprobante:'remito',numeroComprobante:'008',detalles:[{id:d.id,revision:d.revision}]});assert.equal(out.versionRevision,2);assert.equal(JSON.stringify(run('SELECT * FROM productos')),antes);});
  await test('análisis multipágina, reintento e imágenes repetidas sin escribir stock',async()=>{
    const analizar=vision.analizar,sugerir=vision.sugerir;let llamadas=0;vision.analizar=async()=>{llamadas++;return {proveedor:'Distribuidor',tipoComprobante:'remito',numeroComprobante:'009',fecha:'2026-10-28',total:230000,advertencias:[],productos:[extra,{...extra,descripcion:'Otra fila',pagina:2}]};};vision.sugerir=async()=>[];
    const antes=JSON.stringify(run('SELECT * FROM productos')),files=[{buffer:Buffer.from('foto1')},{buffer:Buffer.from('foto2')}],key=require('crypto').randomUUID();
    try{const r=await service.analizar(a.id,owner.id,files,key);assert.equal(r.detalles.length,2);assert.equal(r.detalles[1].datosExtraidos.pagina,2);assert.equal((await service.analizar(a.id,owner.id,files,key)).id,r.id);const segundo = await service.analizar(
  a.id,
  owner.id,
  files,
  require('crypto').randomUUID()
);

assert.notEqual(segundo.id, r.id);
assert.equal(segundo.detalles.length, 2);
assert.equal(llamadas, 2);await assert.rejects(service.analizar(a.id,owner.id,[{buffer:Buffer.from('otras fotos')}],key),/otras fotos/);assert.equal(JSON.stringify(run('SELECT * FROM productos')),antes);}finally{vision.analizar=analizar;vision.sugerir=sugerir;}
  });
  await test('ahorro de tokens: PDF con texto, respaldo visual y consultas solo para dudosos',async()=>{
    const documentos=require('../src/services/remitoDocumentoService'),textoIA=require('../src/services/remitoTextoIAService');
    const orig={leerPDF:documentos.leerPDF,convertir:documentos.convertirPDFaImagenes,texto:textoIA.analizarTexto,analizar:vision.analizar,sugerir:vision.sugerir};
    const llamadas={texto:0,vision:0,sugerir:[]};
    const fila=(descripcion,subtotal)=>({...extra,descripcion,subtotal,cantidad:1,costoUnitario:subtotal});
    let respuestaTexto;
    documentos.convertirPDFaImagenes=async()=>[{buffer:Buffer.from('pagina'),mimetype:'image/png'}];
    textoIA.analizarTexto=async()=>{llamadas.texto++;return respuestaTexto;};
    vision.analizar=async()=>{llamadas.vision++;return {proveedor:null,tipoComprobante:'remito',numeroComprobante:'V-1',fecha:null,total:null,advertencias:[],productos:[fila('Leído por imagen',100)]};};
    vision.sugerir=async filas=>{llamadas.sugerir.push(filas);return [];};
    const pdf=nombre=>[{buffer:Buffer.from(nombre),mimetype:'application/pdf'}];
    try{
      // 1) PDF con texto y subtotales que cierran con el total: solo lectura de texto.
      documentos.leerPDF=async()=>({tipo:'pdf',paginas:1,texto:'REMITO 0001 NUT ADUL 20KG 10 x 23000 = 230000 TOTAL 230000 '.repeat(2)});
      respuestaTexto={proveedor:null,tipoComprobante:'remito',numeroComprobante:'T-1',fecha:null,total:230000,advertencias:[],productos:[fila('NUT ADUL 20KG',230000)]};
      let r=await service.analizar(a.id,owner.id,pdf('pdf-texto'),require('crypto').randomUUID());
      assert.equal(r.detalles[0].descripcionOriginal,'NUT ADUL 20KG');assert.deepEqual([llamadas.texto,llamadas.vision],[1,0]);
      // 2) Subtotales que no cierran con el total: se usa la lectura visual.
      respuestaTexto={...respuestaTexto,total:999999};
      r=await service.analizar(a.id,owner.id,pdf('pdf-incoherente'),require('crypto').randomUUID());
      assert.equal(r.detalles[0].descripcionOriginal,'Leído por imagen');assert.deepEqual([llamadas.texto,llamadas.vision],[2,1]);
      // 3) PDF escaneado (sin texto): lectura visual directa.
      documentos.leerPDF=async()=>{throw new Error('El PDF no contiene texto extraíble.');};
      r=await service.analizar(a.id,owner.id,pdf('pdf-escaneado'),require('crypto').randomUUID());
      assert.equal(r.detalles[0].descripcionOriginal,'Leído por imagen');assert.deepEqual([llamadas.texto,llamadas.vision],[2,2]);
      // 4) Texto demasiado corto: ni se consulta como texto, va directo a la lectura visual.
      documentos.leerPDF=async()=>({tipo:'pdf',paginas:1,texto:'Remito 123'});
      r=await service.analizar(a.id,owner.id,pdf('pdf-corto'),require('crypto').randomUUID());
      assert.deepEqual([llamadas.texto,llamadas.vision],[2,3]);
      // 5) Texto largo pero sin productos legibles: lectura visual.
      documentos.leerPDF=async()=>({tipo:'pdf',paginas:1,texto:'Documento con números 123 pero sin renglones de productos legibles. '.repeat(3)});
      respuestaTexto={...respuestaTexto,total:null,productos:[]};
      r=await service.analizar(a.id,owner.id,pdf('pdf-vacio'),require('crypto').randomUUID());
      assert.deepEqual([llamadas.texto,llamadas.vision],[3,4]);
      // Ninguna consulta mandó el catálogo completo ni renglones sin candidatos.
      for(const filas of llamadas.sugerir)for(const f of filas){assert.ok(f.candidatos.length>0&&f.candidatos.length<=5);assert.deepEqual(Object.keys(f.candidatos[0]).sort(),['factor','marca','nombre','presentacion','presentacionId','productoId','unidad']);assert.equal(f.leido.pagina,undefined);}
    }finally{documentos.leerPDF=orig.leerPDF;documentos.convertirPDFaImagenes=orig.convertir;textoIA.analizarTexto=orig.texto;vision.analizar=orig.analizar;vision.sugerir=orig.sugerir;}
    // Reglas de renglón dudoso.
    assert.equal(service.renglonDudoso([]),false,'sin candidatos no se consulta a la IA');
    assert.equal(service.renglonDudoso([{puntos:1000,diferencias:[]}]),false);
    assert.equal(service.renglonDudoso([{puntos:90,diferencias:[]},{puntos:50,diferencias:[]}]),false,'claro y único');
    assert.equal(service.renglonDudoso([{puntos:80,diferencias:[]},{puntos:75,diferencias:[]}]),true,'dos parecidos');
    assert.equal(service.renglonDudoso([{puntos:90,diferencias:['Variante distinta']}]),true,'con diferencias');
  });
  await test('alta nueva solo al confirmar y en la unidad base configurada',async()=>{const r=await borrador('010',{productoId:null,presentacionId:null,nuevo:{nombre:'Bidón nuevo',tipoComercial:'liquido',unidadBase:'litro',controlEnvases:true,permiteDecimal:true,presentacionCompraIndex:1,presentaciones:[{nombre:'Litro',factor:1,precioVenta:2000,permiteDecimal:true},{nombre:'Bidón 5L',factor:5,precioVenta:9000,requiereCerrado:true}]},cantidad:'2',costoCompra:'5000'});await service.confirmar(a.id,owner.id,r.id,{aprobado:true,versionRevision:1});const n=await M.Producto.findOne({where:{nombre:'Bidón nuevo'}});assert.equal(n.stock,'10.000');assert.equal(n.costo,'1000.0000');assert.equal(await M.EnvaseInventario.count({where:{productoId:n.id}}),2);});
  await test('rechazo de borrador obsoleto y error de IA sin datos parciales',async()=>{const r=await borrador('011');await assert.rejects(service.guardar(a.id,r.id,{versionRevision:999,detalles:[]}),/revisión cambió/);const antes=await M.Remito.count(),analizar=vision.analizar;vision.analizar=async()=>{throw new Error('Foto ilegible');};try{await assert.rejects(service.analizar(a.id,owner.id,[{buffer:Buffer.from('ilegible')}],require('crypto').randomUUID()),/ilegible/);assert.equal(await M.Remito.count(),antes);}finally{vision.analizar=analizar;}});
  await test('migración preparada desde metadatos, rechazo de tipos/motor incompatibles',async()=>{const {generar}=require('../scripts/prepararMigracionRemitos');const meta=require('../../docs/ESQUEMA_REMITOS_VERIFICADO.json');const sql=generar(meta);assert.equal((sql.match(/CREATE TABLE /g)||[]).length,3);assert.ok(sql.includes('FOREIGN KEY (`forrajeriaId`,`productoId`,`presentacionId`)'));const malo=structuredClone(meta);malo.motores[0].ENGINE='MyISAM';assert.throws(()=>generar(malo),/Motor/);const tipos=structuredClone(meta);tipos.columnas.find(c=>c.TABLE_NAME==='productos'&&c.COLUMN_NAME==='id').COLUMN_TYPE='bigint unsigned';assert.throws(()=>generar(tipos),/tipo/);});
  app.use('/api/remitos-ia',require('../src/routes/remitoIARoutes'));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  try{await test('HTTP sin JWT, vendedor, negocio ajeno y archivo inválido',async()=>{const url=`http://127.0.0.1:${server.address().port}/api/remitos-ia`;assert.equal((await fetch(url)).status,401);assert.equal((await fetch(url,{headers:{Authorization:`Bearer ${token(seller)}`}})).status,403);const r=await fetch(url+'/'+confirmado.id,{headers:{Authorization:`Bearer ${token(owner)}`}});assert.equal(r.status,200);const ajenoOwner=await M.Usuario.create({forrajeriaId:b.id,nombre:'Otro dueño',usuario:'otro-owner',rol:'dueño',activo:true});assert.equal((await fetch(url+'/'+confirmado.id,{headers:{Authorization:`Bearer ${token(ajenoOwner)}`}})).status,404);const form=new FormData();form.append('imagenes',new Blob(['fake'],{type:'image/jpeg'}),'fake.jpg');form.append('claveIdempotencia',require('crypto').randomUUID());assert.equal((await fetch(url+'/analizar',{method:'POST',headers:{Authorization:`Bearer ${token(owner)}`},body:form})).status,400);});}finally{await new Promise(resolve=>server.close(resolve));}
  console.log(`${checks} grupos de pruebas completados. MySQL no se modificó.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>sqlite.close());
