const db=require('../config/database');
const base=require('../models');
const modelos=require('../models/remitosIA');
const comercial=require('./productoComercialService');
const {validarAsociacion}=require('./proveedorService');
const D=require('./cantidadesService');
const C=require('./remitoCalculosService');
const {candidatos}=require('./coincidenciasRemitoService');
const vision=require('./remitoVisionService');
const documentos=require('./remitoDocumentoService');
const textoIA=require('./remitoTextoIAService');
const excelColumnas=require('./excelColumnasService');
const verificacion=require('./verificacionRemitoService');
const error=(mensaje,status=400)=>Object.assign(new Error(mensaje),{status});
const id=v=>{if(!/^[1-9]\d*$/.test(String(v))||!Number.isSafeInteger(Number(v)))throw error('Identificador inválido.');return Number(v);};
const plain=r=>r.toJSON?r.toJSON():r;
const text=(v,max)=>{if(v===null||v===undefined||v==='')return null;if(typeof v!=='string'||v.length>max)throw error('Texto inválido o demasiado largo.');return v.trim()||null;};
function fecha(v){if(!v)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw error('Fecha inválida.');return v;}
async function disponible(){
  // Solo SELECT. No se importa ningún modelo nuevo antes de comprobar las tablas.
  try{for(const table of ['remitos_ia','remitos_ia_detalle','asociaciones_producto_proveedor'])await db.query(`SELECT id FROM \`${table}\` LIMIT 0`,{replacements:{}});}
  catch{throw error('Remitos con IA pendiente de habilitación: falta aplicar la migración autorizada.',503);}
}
async function cabecera(tenant,remitoId,transaction){const r=await modelos().Remito.findOne({where:{id:id(remitoId),forrajeriaId:tenant},transaction,...(transaction?{lock:transaction.LOCK.UPDATE}:{})});if(!r)throw error('Remito no encontrado.',404);return r;}
async function catalogo(tenant,transaction){
  const productos=(await base.Producto.findAll({where:{forrajeriaId:tenant,activo:true},transaction})).map(plain);
  const prs=(await base.PresentacionProducto.findAll({where:{forrajeriaId:tenant,activo:true},transaction})).map(plain);
  const codigos=(await base.CodigoProducto.findAll({where:{forrajeriaId:tenant},transaction})).map(plain);
  for(const pr of prs)pr.codigos=codigos.filter(c=>c.productoId===pr.productoId&&c.presentacionId===pr.id);
  for(const p of productos)p.presentaciones=prs.filter(pr=>pr.productoId===p.id).map(pr=>{const actual={...pr,precioVenta:pr.esBase?p.precioVenta:pr.precioVenta};return {...actual,snapshot:snapshot(p,actual)};});
  return productos;
}
function snapshot(p,pr){return C.hash([p.id,p.stock,p.costo,p.precioVenta,p.controlEnvases,p.permiteDecimal,p.unidadBase,pr.id,pr.factor,pr.precioVenta,pr.modoPrecio,pr.porcentajeRecargo,pr.redondeoPrecio,pr.requiereCerrado,pr.permiteDecimal].map(String));}
async function obtener(tenant,remitoId){
  const r=plain(await cabecera(tenant,remitoId)),{Detalle,Asociacion}=modelos();
  const productos=await catalogo(tenant),asociaciones=r.proveedorId?await Asociacion.findAll({where:{forrajeriaId:tenant,proveedorId:r.proveedorId}}):[];
  const ultimas=new Map();
  for(const fila of await Detalle.findAll({where:{forrajeriaId:tenant,estadoRevision:'listo_para_ingresar'},order:[['id','DESC']]})){const key=`${fila.productoId}:${fila.presentacionId}`;if(!ultimas.has(key))ultimas.set(key,fila);}
  r.detalles=(await Detalle.findAll({where:{remitoId:r.id,forrajeriaId:tenant},order:[['filaNumero','ASC']]})).map(plain).map(d=>{
    d.candidatos=candidatos(d.datosExtraidos,productos,asociaciones);const ai=d.datosExtraidos.recomendacionIA;
    // La IA solamente puede reforzar una coincidencia
    // que el motor local ya consideró aceptable.
    // Nunca agrega productos descartados por el filtro.
    if (ai) {
      const encontrado = d.candidatos.find(
        c =>
          Number(c.productoId) === Number(ai.productoId) &&
          Number(c.presentacionId) === Number(ai.presentacionId)
      );

      if (encontrado) {
        encontrado.razones.push(`IA: ${ai.motivo}`);
      }
    }
    const rev=d.revision||{};
    const p=productos.find(p=>p.id===rev.productoId),pr=p?.presentaciones.find(pr=>pr.id===rev.presentacionId);
    if(p&&pr){try{d.comparacion=C.comparar(p,pr,rev.cantidad,rev.costoCompra);const ultima=ultimas.get(`${p.id}:${pr.id}`);d.ultimaCompraComparable=ultima&&Number(ultima.revision?.resultado?.factor)===Number(pr.factor)?ultima.costoCompra:null;d.snapshot=snapshot(p,pr);d.precioActual=pr.precioVenta;d.recargoConfigurado=pr.porcentajeRecargo;d.precioPropuesto=C.precio(d.comparacion.costoBaseCompra,pr,rev.precio).precioVenta;}catch(e){d.errorRevision=e.message;}}
    return d;
  });
  r.productos=productos;
  r.modoCarga=r.datosDocumento?.modoCarga==='precios'?'precios':'ingreso';
  r.posiblesDuplicados=r.modoCarga==='precios'?[]:await buscarDuplicados(tenant,r);
  return r;
}
// Aviso temprano: remitos anteriores con el mismo número de comprobante o con los mismos archivos.
// Funciona aunque todavía no se haya elegido el proveedor (justo después del análisis).
const numeroNormalizado=v=>String(v||'').toLowerCase().replace(/[^0-9a-z]/g,'').replace(/^0+(?=\d)/,'');
async function buscarDuplicados(tenant,r){
  const {Op}=require('sequelize');
  const numero=numeroNormalizado(r.numeroComprobante);
  const condiciones=[];
  if(r.hashImagenes)condiciones.push({hashImagenes:r.hashImagenes});
  if(numero)condiciones.push({numeroComprobante:{[Op.ne]:null}});
  if(!condiciones.length)return [];
  const otros=(await modelos().Remito.findAll({
    where:{forrajeriaId:tenant,id:{[Op.ne]:r.id},[Op.or]:condiciones},
    attributes:['id','estado','numeroComprobante','tipoComprobante','proveedorId','fechaComprobante','confirmadoEn','createdAt','hashImagenes','datosDocumento'],
    order:[['id','DESC']],limit:500
  })).map(plain);
  return otros.filter(x=>x.estado!=='precios_actualizados'&&x.datosDocumento?.modoCarga!=='precios').map(x=>{
    const mismoArchivo=Boolean(r.hashImagenes&&x.hashImagenes===r.hashImagenes);
    const mismoNumero=Boolean(numero&&numeroNormalizado(x.numeroComprobante)===numero&&(!r.proveedorId||!x.proveedorId||x.proveedorId===r.proveedorId));
    if(!mismoArchivo&&!mismoNumero)return null;
    return {id:x.id,estado:x.estado,numeroComprobante:x.numeroComprobante,tipoComprobante:x.tipoComprobante,proveedorId:x.proveedorId,fechaComprobante:x.fechaComprobante,confirmadoEn:x.confirmadoEn,cargadoEn:x.createdAt,motivo:mismoArchivo?'mismo_archivo':'mismo_numero'};
  }).filter(Boolean).sort((a,b)=>(b.estado==='confirmado')-(a.estado==='confirmado')).slice(0,10);
}
// Lectura de un PDF como texto. Devuelve null cuando conviene la lectura visual.
async function leerPDFComoTexto(archivo,modo){
  let contenido;
  try{contenido=await documentos.leerPDF(archivo);}catch{return null;} // escaneado o ilegible
  const texto=String(contenido?.texto||'');
  if(texto.replace(/\s+/g,'').length<80||!/\d/.test(texto))return null;
  let doc;
  try{doc=await textoIA.analizarTexto(contenido,undefined,modo);}catch{return null;}
  if(!doc||!Array.isArray(doc.productos)||!doc.productos.length)return null;
  // Control de coherencia: la suma de subtotales debe cerrar con el total (2 % de tolerancia).
  const subtotales=doc.productos.map(p=>p.subtotal).filter(v=>Number.isFinite(v));
  if(doc.total>0&&subtotales.length===doc.productos.length){
    const suma=subtotales.reduce((s,v)=>s+v,0);
    if(Math.abs(suma-doc.total)>Math.max(1,doc.total*0.02))return null;
  }
  return doc;
}

// Lectura de fotos con control de cuentas: si cantidad × precio no da el importe en algún renglón,
// la IA vuelve a mirar una sola vez y se queda la lectura que mejor cierra.
// Lista de precios: si la lectura dejó un producto sin precio pero la copia literal tiene la línea
// ("Nutricare Mord Gde 20 24 $ 37,514 $ 1,875.70"), se toma el primer importe con $ de esa línea.
// Se recorre en orden para respetar productos repetidos con otro tamaño. Solo modo 'precios'.
const letrasDe=s=>String(s||'').toUpperCase().replace(/[^\p{L}]/gu,'');
function importeLista(s){
  let t=String(s).trim();
  const coma=t.lastIndexOf(','),punto=t.lastIndexOf('.');
  if(coma>=0&&punto>=0)t=coma>punto?t.replace(/\./g,'').replace(',','.'):t.replace(/,/g,'');
  else if(coma>=0)t=/,\d{3}$/.test(t)?t.replace(/,/g,''):t.replace(',','.');
  else if(punto>=0&&/\.\d{3}$/.test(t))t=t.replace(/\./g,'');
  const n=Number(t);return Number.isFinite(n)&&n>0?n:null;
}
function preciosDesdeCopia(doc){
  if(!Array.isArray(doc.lineas)||!doc.lineas.length)return doc;
  const lineas=doc.lineas.map(l=>{const m=/\$\s*(\d[\d.,]*\d|\d)/.exec(l);return m?{letras:letrasDe(l.slice(0,m.index)),precio:importeLista(m[1])}:null;});
  let desde=0,completados=0;
  const productos=doc.productos.map(p=>{
    const clave=letrasDe(p.descripcion);
    if(!clave)return p;
    let k=-1;
    for(let x=desde;x<lineas.length;x++)if(lineas[x]&&lineas[x].letras===clave){k=x;break;}
    if(k<0)return p;
    desde=k+1;
    if(p.costoUnitario!==null||!lineas[k].precio)return p;
    completados++;
    const aviso='Precio tomado de la copia literal de la lista. Revisalo.';
    return {...p,costoUnitario:lineas[k].precio,precioPor:p.precioPor??'envase',advertencias:p.advertencias?`${p.advertencias} ${aviso}`:aviso};
  });
  if(!completados)return doc;
  return {...doc,productos,advertencias:[...doc.advertencias,`Se completaron ${completados} precios con la copia literal de la lista. Revisalos igual.`]};
}

async function leerImagenesVerificadas(imagenes,modo){
  // La copia literal (modelo más capaz) corre en paralelo con la lectura: no suma tiempo.
  const [lectura,copia]=await Promise.all([vision.analizar(imagenes,undefined,modo),vision.transcribir(imagenes)]);
  const conCopia=doc=>copia?{...doc,lineas:copia.lineas,total:doc.total??copia.total}:doc;
  // Una lista de precios no tiene cantidades ni importes para verificar: solo se completan precios.
  if(modo==='precios')return preciosDesdeCopia(conCopia(lectura));
  const ordenar=doc=>verificacion.realinear(verificacion.emparejarLineas(conCopia(doc)));
  const primera=ordenar(lectura);
  const problemas=verificacion.problemas(primera);
  if(!problemas.length)return primera;
  let segunda=null;
  try{segunda=ordenar(await vision.revisar(imagenes,primera,problemas));}catch{} // si falla, queda la primera con avisos
  return verificacion.mejor(primera,segunda);
}

// Datos mínimos que necesita la IA para comparar (menos tokens por consulta).
const resumenLeido=e=>({descripcion:e.descripcion,marca:e.marca,variante:e.variante,contenido:e.contenido,unidad:e.unidad,codigoProveedor:e.codigoProveedor});
const resumenCandidato=c=>({productoId:c.productoId,presentacionId:c.presentacionId,nombre:c.nombre,marca:c.marca,presentacion:c.presentacion,factor:c.factor,unidad:c.unidad});
// Mismas palabras sin importar orden, mayúsculas, acentos, puntos ni "gr"/"g" ("YERBA PLAYADITO 500 gr").
const palabrasDe=s=>[...new Set(String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ')
  .filter(t=>t&&!['de','x','por','y','con','la','el'].includes(t)).map(t=>t.replace(/^(gr|grs|gramos?)$/,'g').replace(/^(kgs|kilos?)$/,'kg')))].sort().join(' ');
// Un renglón es dudoso si hay candidatos pero ninguno seguro. Seguro = código de barras o asociación
// confirmada (900 puntos o más) o un único producto con exactamente las mismas palabras. Todo lo demás
// lo revisa la IA, sin listas de productos (16/11/2026): el puntaje del servidor solo mira palabras sueltas
// y le daba 100 a "TE TARAGUI" contra "YERBA TARAGUI".
// Sin el renglón leído (e) se usa la regla anterior.
function renglonDudoso(cs,e=null){
  if(!cs.length)return false;
  if(cs.some(c=>c.puntos>=900))return false;
  if(e&&e.descripcion){
    const leido=palabrasDe([e.descripcion,e.marca,e.variante].filter(Boolean).join(' '));
    const iguales=cs.filter(c=>palabrasDe([c.nombre,c.marca].filter(Boolean).join(' '))===leido);
    return new Set(iguales.map(c=>c.productoId)).size!==1;
  }
  if(cs.some(c=>c.puntos>=100))return false;
  const [primero,segundo]=cs;
  if(primero.puntos>=75&&!primero.diferencias.length&&(!segundo||primero.puntos-segundo.puntos>=20))return false;
  return true;
}

// Respuestas a "¿cuál es la columna de…?": { indiceDeHoja: { campo: 'D' } }. Solo campos y letras conocidos.
function respuestasColumnas(v){
  // La carga detallada no muestra la pregunta: sin este dato se lee como siempre.
  if(v===undefined)return null;
  let r;try{r=JSON.parse(v||'{}');}catch{throw error('Respuesta de columnas inválida.');}
  if(!r||typeof r!=='object'||Array.isArray(r))throw error('Respuesta de columnas inválida.');
  const limpio={};
  for(const [hoja,campos] of Object.entries(r)){if(!/^\d{1,2}$/.test(hoja)||!campos||typeof campos!=='object')throw error('Respuesta de columnas inválida.');limpio[hoja]={};for(const [c,l] of Object.entries(campos)){if(!['descripcion','cantidad','costoUnitario'].includes(c)||!/^[A-Z]{0,3}$/.test(l))throw error('Respuesta de columnas inválida.');limpio[hoja][c]=l;}}
  return limpio;
}

async function analizar(tenant,user,files,key,modo,columnas){
  const respuestas=respuestasColumnas(columnas);
  const modoCarga=modo==='precios'?'precios':'ingreso';
  if(typeof key!=='string'||!/^[0-9a-f-]{36}$/i.test(key))throw error('La carga necesita una clave de reintento válida.');
  const {Remito,Detalle}=modelos();
  const hashes=files.map(f=>C.hash(f.buffer.toString('base64'))).sort();const hashImagenes=C.hash([...new Set(hashes)]);
  let existente=await Remito.findOne({where:{forrajeriaId:tenant,claveIdempotencia:key}});
  if(existente){if(existente.hashImagenes!==hashImagenes)throw error('La clave de carga ya corresponde a otras fotos.',409);return obtener(tenant,existente.id);}
  // No reutilizar análisis anteriores por contenido del archivo.
// Cada nueva carga debe pasar por el lector actualizado.
// La claveIdempotencia sigue evitando repetir el mismo envío.
  const imagenes = files.filter(f =>
  ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)
);

const archivosDocumento = files.filter(f =>
  [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ].includes(f.mimetype)
);

if (imagenes.length && archivosDocumento.length) {
  throw error(
    'Por ahora cargá fotografías o un documento, no ambos juntos.'
  );
}

if (archivosDocumento.length > 1) {
  throw error(
    'Por ahora cargá un solo PDF o Excel por comprobante.'
  );
}

let doc;

if (archivosDocumento.length === 1) {
  const archivo = archivosDocumento[0];

  if (documentos.esPDF(archivo)) {
    // Ahorro de tokens: un PDF con texto se lee como texto (mucho más barato que imágenes).
    // Si es escaneado, si no se obtienen productos o si los subtotales no cierran
    // con el total, se usa la lectura visual de siempre.
    doc = await leerPDFComoTexto(archivo, modoCarga);

    if (!doc) {
      // Convertir las páginas del PDF en imágenes.
      const paginas = await documentos.convertirPDFaImagenes(archivo);

      // Usar el mismo lector visual que funciona con fotografías.
      doc = await leerImagenesVerificadas(paginas, modoCarga);
    }
  } else if (documentos.esExcel(archivo)) {
    // Excel conserva su lectura actual.
    const contenido = await documentos.leerExcel(archivo);
    // Primero por columnas (la IA solo dice qué es cada columna; se leen todas las filas sin IA).
    // Si no se pueden reconocer las columnas, por bloques con IA (remitoTextoIAService.analizarExcel).
    doc = await excelColumnas.leer(contenido, undefined, modoCarga, respuestas)
      || await textoIA.analizarExcel(contenido, undefined, modoCarga);
  } else {
    throw error('Formato de documento no compatible.');
  }
} else {
  // Las fotografías siguen funcionando igual.
  doc = await leerImagenesVerificadas(imagenes, modoCarga);
}
  // Avisos en los renglones cuyas cuentas siguen sin cerrar (también para PDF de texto y Excel).
  doc = verificacion.marcar(verificacion.realinear(doc));
  const productos=await catalogo(tenant);
  // Segunda consulta a la IA solo para renglones realmente dudosos, sin enviar el catálogo
  // completo: los renglones sin candidatos se resuelven con la búsqueda manual o como producto nuevo.
  // Hasta 90 renglones dudosos, de a 30 por consulta y en paralelo (antes solo 30 en total).
  const ambiguas=doc.productos.map((e,i)=>{const cs=candidatos(e,productos);return renglonDudoso(cs,e)?{fila:i,leido:resumenLeido(e),candidatos:cs.slice(0,6).map(resumenCandidato)}:null;}).filter(Boolean).slice(0,90);
  if(ambiguas.length){
    const tandas=[];for(let i=0;i<ambiguas.length;i+=30)tandas.push(ambiguas.slice(i,i+30));
    const respuestas=await Promise.all(tandas.map(t=>vision.sugerir(t).catch(()=>null)));
    for(const lista of respuestas)for(const s of lista||[])if(doc.productos[s.fila])doc.productos[s.fila].recomendacionIA=s;
    if(respuestas.some(r=>r===null))doc.advertencias.push('No se pudo completar la comparación semántica; revisá las coincidencias y buscá el producto manualmente.');
  }
  const remito=await db.transaction(async transaction=>{
    await base.Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
    const previo=await Remito.findOne({where:{forrajeriaId:tenant,claveIdempotencia:key},transaction});if(previo)return previo;
    const r=await Remito.create({forrajeriaId:tenant,usuarioId:user,claveIdempotencia:key,hashImagenes,estado:'analizado',tipoComprobante:text(doc.tipoComprobante,30),numeroComprobante:text(doc.numeroComprobante,120),fechaComprobante:(()=>{try{return fecha(doc.fecha);}catch{return null;}})(),totalComprobante:doc.total===null?null:D.fixed(D.money(doc.total),2),datosDocumento:{...doc,modoCarga},versionRevision:1},{transaction});
    for(const [i,p] of doc.productos.entries())await Detalle.create({forrajeriaId:tenant,remitoId:r.id,filaNumero:i+1,descripcionOriginal:p.descripcion||'(Descripción ilegible)',datosExtraidos:p,estadoRevision:'pendiente_revision',excluido:false,revision:{cantidad:p.cantidad===null?'':String(p.cantidad),costoCompra:p.costoUnitario===null?'':String(p.costoUnitario),precio:{modo:'mantener'}}},{transaction});
    return r;
  });return obtener(tenant,remito.id);
}
function revisionEntrada(v){
  if(!v||typeof v!=='object')throw error('Revisión inválida.');
  if(JSON.stringify(v).length>30000)throw error('Revisión demasiado grande.');
  const normalizarDecisionPrecio = (precio = { modo: 'mantener' }) => {
    if (!precio || typeof precio !== 'object') {
      throw error('Decisión de precio inválida.');
    }

    if (!['mantener', 'anterior', 'recargo', 'manual'].includes(precio.modo)) {
      throw error('Decisión de precio inválida.');
    }

    return {
      modo: precio.modo,
      valor: precio.valor ?? null,
      aprobado: precio.aprobado === true,
      guardar: precio.guardar === true,
      redondeo: precio.redondeo ?? null,
      direccion: ['arriba', 'cercano', 'abajo'].includes(precio.direccion) ? precio.direccion : 'arriba'
    };
  };

  const precio = normalizarDecisionPrecio(v.precio || { modo: 'mantener' });

  const preciosPresentaciones = Array.isArray(v.preciosPresentaciones)
    ? v.preciosPresentaciones.map(item => ({
        presentacionId: id(item.presentacionId),
        precio: normalizarDecisionPrecio(item.precio)
      }))
    : [];

  if (preciosPresentaciones.length > 50) {
    throw error('Demasiadas presentaciones para revisar.');
  }

  if (
    new Set(preciosPresentaciones.map(p => p.presentacionId)).size !==
    preciosPresentaciones.length
  ) {
    throw error('Hay presentaciones repetidas en la revisión.');
  }

  const r = {
    productoId: v.productoId ? id(v.productoId) : null,
    presentacionId: v.presentacionId ? id(v.presentacionId) : null,
    cantidad: text(String(v.cantidad ?? ''), 30),
    costoCompra: text(String(v.costoCompra ?? ''), 30),
    confirmado: v.confirmado === true,
    costoRevisado: v.costoRevisado === true,
    precio,
    preciosPresentaciones,
    snapshot: text(v.snapshot, 64),

    // Código de barras revisado y aprobado por el dueño.
    codigoBarras: text(v.codigoBarras, 100),
    aprobarCodigoBarras: v.aprobarCodigoBarras === true,

    // Presentación que recibe el código. Sin valor: la presentación de compra.
    presentacionCodigoId: v.presentacionCodigoId ? id(v.presentacionCodigoId) : null,
    presentacionCodigoIndex:
      Number.isInteger(v.presentacionCodigoIndex) &&
      v.presentacionCodigoIndex >= 0 &&
      v.presentacionCodigoIndex < 30
        ? v.presentacionCodigoIndex
        : null,

    // Asignación manual: renombrar el producto existente con el nombre del remito.
    actualizarNombre: v.actualizarNombre === true,
    nombreProducto: text(v.nombreProducto, 200)
  };
  if(v.nuevo){r.nuevo=v.nuevo;r.confirmado=v.confirmado===true;}
  return r;
}
async function guardar(tenant,remitoId,body){
  await db.transaction(async transaction=>{
    await base.Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});const r=await cabecera(tenant,remitoId,transaction);
    if(r.estado==='confirmado')throw error('El remito ya fue confirmado.',409);
    if(body.versionRevision!==r.versionRevision)throw error('La revisión cambió. Recargá el remito.',409);
    const proveedorId=await validarAsociacion(tenant,body.proveedorId,transaction);
    if(!Array.isArray(body.detalles)||body.detalles.length>150)throw error('Detalle inválido.');
    const detalles=await modelos().Detalle.findAll({where:{forrajeriaId:tenant,remitoId:r.id},transaction});
    if(body.detalles.length!==detalles.length||new Set(body.detalles.map(d=>d.id)).size!==detalles.length)throw error('Revisá todos los renglones del documento.');
    const productos=await catalogo(tenant,transaction);
    for(const entrada of body.detalles){const d=detalles.find(d=>d.id===entrada.id);if(!d)throw error('Renglón ajeno.');const rev=revisionEntrada(entrada.revision);
      if(rev.productoId){const p=productos.find(p=>p.id===rev.productoId),pr=p?.presentaciones.find(pr=>pr.id===rev.presentacionId);if(!pr)throw error('Producto o presentación no disponible en este negocio.');}
      await d.update({revision:rev,excluido:entrada.excluido===true,productoId:rev.productoId,presentacionId:rev.presentacionId,estadoRevision:rev.confirmado?'coincidencia_confirmada':rev.nuevo?'producto_nuevo':'pendiente_revision'},{transaction});
    }
    await r.update({proveedorId,tipoComprobante:text(body.tipoComprobante,30),numeroComprobante:text(body.numeroComprobante,120),fechaComprobante:fecha(body.fechaComprobante),versionRevision:r.versionRevision+1},{transaction});
  });return obtener(tenant,remitoId);
}
function nuevoValidado(n,proveedorId){
  if(!n||typeof n!=='object')throw error('Completá el producto nuevo.');
  // Lista explícita: ignora stock, costos y opciones arbitrarias enviados por el cliente.
  const out={};for(const k of ['nombre','marca','categoria','codigo','tipoComercial','unidadBase','contenidoFisico','unidadMedida','tipoEnvase'])if(n[k]!==undefined)out[k]=n[k];
  if(!['unidad','pack','bolsa','liquido','metro','otras'].includes(n.tipoComercial))throw error('Seleccioná el tipo comercial.');
  if(!n.presentaciones){n={...n,presentaciones:[{nombre:n.unidadBase||'unidad',factor:1,precioVenta:n.precioVenta,codigo:n.codigo,permiteDecimal:n.permiteDecimal===true},...(n.modoCarga!=='directo'&&n.tipoComercial!=='unidad'&&Number(n.contenidoEnvase)>0?[{nombre:n.nombreEnvase||'Envase',factor:n.contenidoEnvase,precioVenta:n.precioEnvase,requiereCerrado:n.controlEnvases!==false,codigo:n.codigoEnvase}]:[])]};}
  if(!Array.isArray(n.presentaciones)||!n.presentaciones.length)throw error('Configurá las presentaciones.');
  out.presentaciones=n.presentaciones.map(p=>({nombre:text(p.nombre,100),factor:p.factor,precioVenta:p.precioVenta,permiteDecimal:p.permiteDecimal===true,requiereCerrado:p.requiereCerrado===true,codigo:p.codigo,modoPrecio:p.modoPrecio||'manual',porcentajeRecargo:p.porcentajeRecargo??null,redondeoPrecio:p.redondeoPrecio||0}));
  if(out.presentaciones.some(p=>D.money(p.precioVenta)<=0n))throw error('Definí un precio positivo para todas las presentaciones del producto nuevo.');
  return {...out,proveedorId,controlEnvases:n.controlEnvases??(['bolsa','liquido','metro'].includes(n.tipoComercial)&&n.modoCarga!=='directo'),permiteDecimal:n.permiteDecimal??['bolsa','liquido','metro'].includes(n.tipoComercial),stock:0,cantidadComprada:0,envasesAbiertos:[],contenidoEnvase:n.contenidoEnvase||1,costo:0,precioVenta:out.presentaciones.find(p=>D.quantity(p.factor)===1000n)?.precioVenta,modoCalculoPrecio:'manual',porcentajeGanancia:0};
}
async function confirmar(tenant,user,remitoId,body){
  return db.transaction(async transaction=>{
    await base.Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
    const r=await cabecera(tenant,remitoId,transaction),{Remito,Detalle,Asociacion}=modelos();
    if(r.estado==='confirmado')return {id:r.id,estado:r.estado,repetido:true};
    if(r.datosDocumento?.modoCarga==='precios')throw error('Esta carga es solo para actualizar precios: no ingresa mercadería.');
    if(body.aprobado!==true||body.versionRevision!==r.versionRevision)throw error('Confirmá la versión completa y vigente del remito.',409);
    const proveedorId=await validarAsociacion(tenant,r.proveedorId,transaction),clave=C.identidad(tenant,proveedorId,r.tipoComprobante,r.numeroComprobante);
    const previo=await Remito.findOne({where:{forrajeriaId:tenant,claveComprobanteConfirmado:clave},transaction});if(previo)throw error(`El comprobante ya fue ingresado (remito ${previo.id}).`,409);
    const detalles=await Detalle.findAll({where:{forrajeriaId:tenant,remitoId:r.id},order:[['filaNumero','ASC']],transaction});
    const incluidos=detalles.filter(d=>!d.excluido);if(!incluidos.length)throw error('Seleccioná al menos un renglón para ingresar.');
    const preparados = [];
const selecciones = new Set();
const presentacionesCompradas = new Set();
const decisionesPorPresentacion = new Map();
const preciosAplicados = new Set();
const renombres = new Map();
    for(const d of incluidos){const rev=d.revision||{};if(!rev.confirmado||!rev.costoRevisado)throw error(`Revisá asociación, unidad y costo del renglón ${d.filaNumero}.`);
      D.quantity(rev.cantidad);D.cost(rev.costoCompra);if(!D.quantity(rev.cantidad))throw error('La cantidad debe ser mayor que cero.');
      if(rev.nuevo&&!rev.productoId){const nuevo=nuevoValidado(rev.nuevo,proveedorId);const claveNuevo=C.normalizar(`${nuevo.nombre} ${nuevo.marca||''} ${nuevo.contenidoFisico||''} ${nuevo.unidadMedida||''}`);if(selecciones.has(claveNuevo))throw error('El mismo producto nuevo aparece repetido. Unificá y excluí las filas duplicadas.');selecciones.add(claveNuevo);preparados.push({d,rev,nuevo});continue;}
      const p=await base.Producto.findOne({where:{id:id(rev.productoId),forrajeriaId:tenant,activo:true},transaction,lock:transaction.LOCK.UPDATE});
      const pr=p&&await base.PresentacionProducto.findOne({where:{id:id(rev.presentacionId),productoId:p.id,forrajeriaId:tenant,activo:true},transaction,lock:transaction.LOCK.UPDATE});
      if(!pr)throw error('Producto o presentación ajena/inactiva.');if(pr.esBase)pr.precioVenta=p.precioVenta;
      if(snapshot(p,pr)!==rev.snapshot)throw error('Cambió el inventario o precio desde la revisión. Actualizá y revisá los valores.',409);
      const cmp = C.comparar(p, pr, rev.cantidad, rev.costoCompra);

// La lista por presentaciones tiene prioridad.
// La decisión antigua se valida solamente si no existe esa lista.
const preciosPresentaciones = rev.preciosPresentaciones || [];

if (!preciosPresentaciones.length) {
  C.precio(
    cmp.costoBaseCompra,
    pr,
    rev.precio || { modo: 'mantener' }
  );
}

if (preciosPresentaciones.length) {
  const presentaciones = await base.PresentacionProducto.findAll({
    where: {
      forrajeriaId: tenant,
      productoId: p.id,
      activo: true
    },
    transaction,
    lock: transaction.LOCK.UPDATE
  });

  for (const itemPrecio of preciosPresentaciones) {
    const otraPresentacion = presentaciones.find(
      x => x.id === itemPrecio.presentacionId
    );

    if (!otraPresentacion) {
      throw error(
        'Una presentación seleccionada no pertenece al producto.'
      );
    }

    if (otraPresentacion.esBase) {
      otraPresentacion.precioVenta = p.precioVenta;
    }

    // El costo de compra se convierte a costo por unidad base.
    // Cada presentación multiplica ese costo por su propio factor.
    C.precio(
      cmp.costoBaseCompra,
      otraPresentacion,
      itemPrecio.precio
    );
  }
}
      // Un único renglón por producto evita decisiones de costo/precio contradictorias.
   // Un mismo producto puede ingresar en distintas presentaciones.
// Por seguridad, no se permite repetir exactamente la misma
// presentación dentro de un comprobante.
const claveCompra = `${p.id}:${pr.id}`;

if (presentacionesCompradas.has(claveCompra)) {
  throw error(
    `La presentación "${pr.nombre}" del producto "${p.nombre}" ` +
    'aparece más de una vez. Unificá esas cantidades antes de confirmar.'
  );
}

presentacionesCompradas.add(claveCompra);

// Las decisiones de precio se controlan por presentación,
// incluso si provienen de diferentes renglones del remito.
const decisiones = preciosPresentaciones.length
  ? preciosPresentaciones
  : [{
      presentacionId: pr.id,
      precio: rev.precio || { modo: 'mantener' }
    }];

for (const item of decisiones) {
  const clavePrecio = `${p.id}:${item.presentacionId}`;
  const anterior = decisionesPorPresentacion.get(clavePrecio);

  if (anterior) {
    // No permitir que un renglón mantenga el precio
    // mientras otro intente modificarlo.
    if (JSON.stringify(anterior) !== JSON.stringify(item.precio)) {
      throw error(
        `Hay decisiones de precio diferentes para "${p.nombre}". ` +
        'Revisá todas sus presentaciones antes de confirmar.'
      );
    }

    // Tampoco aplicamos dos veces una modificación aprobada.
    if (item.precio.modo !== 'mantener') {
      throw error(
        `El precio de una presentación de "${p.nombre}" ` +
        'se intenta modificar en más de un renglón.'
      );
    }
  } else {
    decisionesPorPresentacion.set(clavePrecio, item.precio);
  }
}

// Renombrar con el nombre del remito: se valida antes de escribir nada.
if (rev.actualizarNombre === true) {
  const nombreNuevo = String(rev.nombreProducto || '').trim();

  if (!nombreNuevo) {
    throw error(`Falta el nombre nuevo del producto del renglón ${d.filaNumero}.`);
  }

  const previoNombre = renombres.get(p.id);
  if (previoNombre !== undefined && previoNombre !== nombreNuevo) {
    throw error(
      `Se intenta renombrar "${p.nombre}" con dos nombres distintos. Dejá uno solo.`
    );
  }
  renombres.set(p.id, nombreNuevo);

  const mismoNombre = (await base.Producto.findAll({
    where: { forrajeriaId: tenant, activo: true, nombre: nombreNuevo },
    transaction
  })).find(x => x.id !== p.id);

  if (mismoNombre) {
    throw error(
      `Ya existe otro producto llamado "${nombreNuevo}". Elegí otro nombre o asociá ese producto.`
    );
  }
}

preparados.push({ d, rev, p, pr });
    }
for (const item of preparados) {
  let { d, rev, p, pr } = item;

  if (item.nuevo) {
    p = await comercial.crear(
      tenant,
      user,
      item.nuevo,
      transaction
    );

    const prs = await base.PresentacionProducto.findAll({
      where: {
        forrajeriaId: tenant,
        productoId: p.id
      },
      order: [['id', 'ASC']],
      transaction
    });

    pr = prs[Number(rev.nuevo.presentacionCompraIndex || 0)];

    if (!pr) {
      throw error(
        'Seleccioná presentación de compra del producto nuevo.'
      );
    }
  }

  // Recuperar el estado actualizado del inventario.
  // Esto es necesario si el mismo producto ya ingresó
  // anteriormente en otro renglón del remito.
  const productoActual = await base.Producto.findOne({
    where: {
      id: p.id,
      forrajeriaId: tenant,
      activo: true
    },
    transaction,
    lock: transaction.LOCK.UPDATE
  });

  if (!productoActual) {
    throw error('El producto ya no está disponible.');
  }

  p = productoActual;

  if (pr.esBase) {
    pr.precioVenta = p.precioVenta;
  }

  const cmp = C.comparar(
    p,
    pr,
    rev.cantidad,
    rev.costoCompra
  );

 const decision = item.nuevo
  ? { modo: 'mantener' }
  : rev.precio || { modo: 'mantener' };

// Si el dueño revisó los precios por presentación,
// esa revisión tiene prioridad sobre la decisión antigua.
const decisionesRevisadas =
  !item.nuevo &&
  Array.isArray(rev.preciosPresentaciones) &&
  rev.preciosPresentaciones.length > 0;

const decisionCompra = decisionesRevisadas
  ? rev.preciosPresentaciones.find(
      x => Number(x.presentacionId) === Number(pr.id)
    )?.precio || { modo: 'mantener' }
  : decision;

const venta = C.precio(
  cmp.costoBaseCompra,
  pr,
  decisionCompra
);

const precioAnterior = pr.precioVenta;

  const ingreso = await comercial.ajustar(
    tenant,
    user,
    p.id,
    {
      tipo: 'ingreso',
      presentacionId: pr.id,
      cantidad: rev.cantidad,
      costoCompra: rev.costoCompra,
      motivo: `Remito IA ${r.id}: ${r.numeroComprobante}`
    },
    transaction,
    { devolverMovimiento: true }
  );

  // Asignación manual aprobada: el producto toma el nombre del remito.
  const nombreRemito = !item.nuevo && rev.actualizarNombre === true
    ? String(rev.nombreProducto || '').trim()
    : '';

  if (nombreRemito && nombreRemito !== ingreso.producto.nombre) {
    const nombreAnterior = ingreso.producto.nombre;

    await ingreso.producto.update(
      { nombre: nombreRemito },
      { transaction, hooks: false }
    );

    await base.Auditoria.create({
      forrajeriaId: tenant,
      usuarioId: user,
      accion: 'renombrar_producto_remito_ia',
      modulo: 'inventario',
      detalles: JSON.stringify({
        remitoId: r.id,
        productoId: p.id,
        nombreAnterior,
        nombreNuevo: nombreRemito
      })
    }, { transaction });
  }
      // Decisiones de precio individuales.
      // Si no existen, conservamos el comportamiento anterior.
      const decisionesPrecio = item.nuevo
        ? []
        : Array.isArray(rev.preciosPresentaciones) &&
          rev.preciosPresentaciones.length
          ? rev.preciosPresentaciones
          : [{ presentacionId: pr.id, precio: decision }];

      // El stock ya se ingresó una única vez arriba.
      // A partir de acá solamente modificamos precios.
      for (const itemPrecio of decisionesPrecio) {
        const decisionPrecio = itemPrecio.precio;

  if (!decisionPrecio || decisionPrecio.modo === 'mantener') {
  continue;
}

if (decisionPrecio.aprobado !== true) {
  throw error(
    'Falta aprobar el precio de una presentación.'
  );
}

const clavePrecioAplicado = `${p.id}:${itemPrecio.presentacionId}`;

if (preciosAplicados.has(clavePrecioAplicado)) {
  throw error(
    `El precio de una presentación de "${p.nombre}" ` +
    'ya fue actualizado en este remito.'
  );
}

preciosAplicados.add(clavePrecioAplicado);

        const presentacionPrecio =
          await base.PresentacionProducto.findOne({
            where: {
              id: itemPrecio.presentacionId,
              productoId: p.id,
              forrajeriaId: tenant,
              activo: true
            },
            transaction,
            lock: transaction.LOCK.UPDATE
          });

        if (!presentacionPrecio) {
          throw error(
            'La presentación seleccionada no está disponible.'
          );
        }

        const precioVentaAnterior = presentacionPrecio.esBase
          ? p.precioVenta
          : presentacionPrecio.precioVenta;

        presentacionPrecio.precioVenta = precioVentaAnterior;

        const nuevoPrecio = C.precio(
          cmp.costoBaseCompra,
          presentacionPrecio,
          decisionPrecio
        );

        await presentacionPrecio.update(nuevoPrecio, {
          transaction
        });

        if (presentacionPrecio.esBase) {
          await ingreso.producto.update(
            { precioVenta: nuevoPrecio.precioVenta },
            { transaction, hooks: false }
          );
        }

        await base.HistorialPrecio.create({
          forrajeriaId: tenant,
          productoId: p.id,
          usuarioId: user,
          presentacionId: presentacionPrecio.id,
          tipoCambio: 'precio_venta',
          costoAnterior: p.costo,
          costoNuevo: ingreso.producto.costo,
          precioVentaAnterior: p.precioVenta,
          precioVentaNuevo: ingreso.producto.precioVenta,
          precioPresentacionAnterior: precioVentaAnterior,
          precioPresentacionNuevo: nuevoPrecio.precioVenta,
          motivo: `Precio aprobado en remito IA ${r.id}`
        }, { transaction });
      }
       // Código de barras aprobado por el dueño.
       // Solo se guarda al confirmar definitivamente el remito.
       if (rev.aprobarCodigoBarras === true) {
         const codigo = String(rev.codigoBarras || '').trim();

         if (!codigo) {
           throw error(
             `Falta el código de barras del renglón ${d.filaNumero}.`
           );
         }

         if (!/^[0-9A-Za-z._-]{4,100}$/.test(codigo)) {
           throw error(
             `El código de barras del renglón ${d.filaNumero} tiene un formato inválido.`
           );
         }

         // Presentación destino: la elegida por el dueño o, si no, la de compra.
         // Ej.: la bolsa y el kilo suelto pueden tener códigos distintos.
         let prCodigo = pr;

         if (!item.nuevo && rev.presentacionCodigoId) {
           prCodigo = await base.PresentacionProducto.findOne({
             where: {
               id: rev.presentacionCodigoId,
               productoId: p.id,
               forrajeriaId: tenant,
               activo: true
             },
             transaction
           });

           if (!prCodigo) {
             throw error(
               `La presentación elegida para el código del renglón ${d.filaNumero} no pertenece al producto.`
             );
           }
         } else if (item.nuevo && rev.presentacionCodigoIndex !== null && rev.presentacionCodigoIndex !== undefined) {
           const prsNuevo = await base.PresentacionProducto.findAll({
             where: { forrajeriaId: tenant, productoId: p.id },
             order: [['id', 'ASC']],
             transaction
           });

           prCodigo = prsNuevo[rev.presentacionCodigoIndex];

           if (!prCodigo) {
             throw error(
               `La presentación elegida para el código del renglón ${d.filaNumero} no existe.`
             );
           }
         }

         // Un código que sigue a nombre de un producto eliminado queda libre para este.
         await comercial.liberarCodigosDeEliminados(tenant, [codigo], transaction);

         // Comprobar si ya está registrado en codigos_producto.
         const existente = await base.CodigoProducto.findOne({
           where: {
             forrajeriaId: tenant,
             codigo
           },
           transaction
         });

         if (existente) {
           if (
             Number(existente.productoId) !== Number(p.id) ||
             Number(existente.presentacionId) !== Number(prCodigo.id)
           ) {
             throw error(
               `El código ${codigo} ya pertenece a otro producto o presentación.`
             );
           }

           // Si ya pertenece a esta presentación, no lo duplicamos.
         } else {
           // Compatibilidad con el código histórico de Producto.
           const productoConCodigo = await base.Producto.findOne({
             where: {
               forrajeriaId: tenant,
               codigo
             },
             transaction
           });

           if (
             productoConCodigo &&
             Number(productoConCodigo.id) !== Number(p.id)
           ) {
             throw error(
               `El código ${codigo} ya pertenece a otro producto.`
             );
           }

           // Un código histórico del mismo producto solo puede
           // asignarse a la presentación base.
           if (
             productoConCodigo &&
             Number(productoConCodigo.id) === Number(p.id) &&
             !prCodigo.esBase
           ) {
             throw error(
               `El código ${codigo} ya corresponde al producto base. Revisá la presentación seleccionada.`
             );
           }

           await base.CodigoProducto.create({
             forrajeriaId: tenant,
             productoId: p.id,
             presentacionId: prCodigo.id,
             codigo
           }, { transaction });
         }
       }

       const extra=d.datosExtraidos,asoc={productoId:p.id,presentacionId:pr.id,confirmadoPorUsuarioId:user,descripcionOriginal:d.descripcionOriginal,codigoProveedor:text(extra.codigoProveedor,100),evidencia:{marca:extra.marca,variante:extra.variante,contenido:extra.contenido,unidad:extra.unidad}};
      const where={forrajeriaId:tenant,proveedorId,claveAsociacion:C.claveAsociacion(extra)};
      const anterior=await Asociacion.findOne({where,transaction});if(anterior)await anterior.update(asoc,{transaction});else await Asociacion.create({...where,...asoc},{transaction});
      await d.update({productoId:p.id,presentacionId:pr.id,stockMovimientoId:ingreso.movimiento.id,cantidad:rev.cantidad,costoCompra:rev.costoCompra,estadoRevision:'listo_para_ingresar',revision:{...rev,resultado:{...cmp,factor:pr.factor,precioAnterior,precioFinal:venta.precioVenta}}},{transaction});
    }
    await base.Auditoria.create({forrajeriaId:tenant,usuarioId:user,accion:'confirmar_remito_ia',modulo:'inventario',detalles:JSON.stringify({remitoId:r.id,filas:preparados.length,clave})},{transaction});
    await r.update({estado:'confirmado',claveComprobanteConfirmado:clave,confirmadoPorUsuarioId:user,confirmadoEn:new Date(),versionRevision:r.versionRevision+1},{transaction});
    return {id:r.id,estado:'confirmado',repetido:false};
  });
}
// Lista de precios del proveedor: actualiza costo y precios de venta de productos que ya tenés.
// No toca stock, no crea productos y no marca el comprobante como mercadería ingresada.
async function actualizarPrecios(tenant,user,remitoId,body){
  return db.transaction(async transaction=>{
    await base.Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
    const r=await cabecera(tenant,remitoId,transaction);
    if(r.datosDocumento?.modoCarga!=='precios')throw error('Esta carga es de mercadería: confirmala como ingreso.');
    if(r.estado==='precios_actualizados')return {id:r.id,estado:r.estado,repetido:true,productos:0,precios:0};
    const items=Array.isArray(body?.items)?body.items:[];
    if(!items.length)throw error('Elegí al menos un producto para actualizar.');
    if(items.length>500)throw error('Demasiados productos en una sola lista.');
    const motivo=`Lista de precios ${r.numeroComprobante||'#'+r.id}`;
    const vistos=new Set();let productos=0,precios=0;
    for(const it of items){
      const p=await base.Producto.findOne({where:{id:id(it?.productoId),forrajeriaId:tenant,activo:true},transaction,lock:transaction.LOCK.UPDATE});
      const prs=p?await base.PresentacionProducto.findAll({where:{forrajeriaId:tenant,productoId:p.id,activo:true},transaction,lock:transaction.LOCK.UPDATE}):[];
      const compra=prs.find(x=>x.id===id(it?.presentacionId));
      if(!p||!compra)throw error('Un producto o su presentación ya no está disponible. Volvé a abrir la lista.');
      if(vistos.has(p.id))throw error(`"${p.nombre}" aparece más de una vez. Dejá tildada una sola fila.`);
      vistos.add(p.id);
      let costoCompra;try{costoCompra=D.cost(it.costoCompra);}catch{throw error(`Costo inválido en "${p.nombre}".`);}
      if(costoCompra<=0n)throw error(`Falta el costo de "${p.nombre}".`);
      const costoBase=D.fixed(D.round(costoCompra*1000n,D.quantity(compra.factor)),4);
      const costoAnterior=p.costo,ventaBaseAnterior=p.precioVenta;
      const usadas=new Set();
      for(const x of Array.isArray(it.precios)?it.precios:[]){
        const dec=x?.precio;
        if(!dec||dec.modo==='mantener')continue;
        if(!['recargo','manual'].includes(dec.modo))throw error('Decisión de precio inválida.');
        const prp=prs.find(y=>y.id===Number(x.presentacionId));
        if(!prp)throw error(`Una presentación de "${p.nombre}" no está disponible.`);
        if(usadas.has(prp.id))throw error(`Hay dos precios para la misma presentación de "${p.nombre}".`);
        usadas.add(prp.id);
        const anterior=prp.esBase?p.precioVenta:prp.precioVenta;
        prp.precioVenta=anterior;
        const nuevo=C.precio(costoBase,prp,{modo:dec.modo,valor:dec.valor,aprobado:true,redondeo:dec.redondeo??0,direccion:dec.direccion});
        if(String(nuevo.precioVenta)===String(Number(anterior).toFixed(2)))continue;
        await prp.update(nuevo,{transaction});
        if(prp.esBase)await p.update({precioVenta:nuevo.precioVenta},{transaction,hooks:false});
        await base.HistorialPrecio.create({forrajeriaId:tenant,productoId:p.id,usuarioId:user,presentacionId:prp.id,tipoCambio:'precio_venta',costoAnterior,costoNuevo:costoBase,precioVentaAnterior:ventaBaseAnterior,precioVentaNuevo:p.precioVenta,precioPresentacionAnterior:anterior,precioPresentacionNuevo:nuevo.precioVenta,motivo},{transaction});
        precios++;
      }
      if(it.actualizarCosto!==false&&Number(p.costo)!==Number(costoBase)){
        await p.update({costo:costoBase},{transaction,hooks:false});
        await base.HistorialPrecio.create({forrajeriaId:tenant,productoId:p.id,usuarioId:user,tipoCambio:'costo',costoAnterior,costoNuevo:costoBase,precioVentaAnterior:ventaBaseAnterior,precioVentaNuevo:p.precioVenta,motivo},{transaction});
      }
      productos++;
    }
    await base.Auditoria.create({forrajeriaId:tenant,usuarioId:user,accion:'actualizar_precios_lista_ia',modulo:'inventario',detalles:JSON.stringify({remitoId:r.id,productos,precios})},{transaction});
    await r.update({estado:'precios_actualizados',confirmadoPorUsuarioId:user,confirmadoEn:new Date(),versionRevision:r.versionRevision+1},{transaction});
    return {id:r.id,estado:'precios_actualizados',repetido:false,productos,precios};
  });
}
// Borra un remito que nunca se confirmó: no tocó stock, costos ni precios.
async function eliminar(tenant,user,remitoId){
  return db.transaction(async transaction=>{
    await base.Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
    const r=await cabecera(tenant,remitoId,transaction);
    if(r.estado==='confirmado')throw error('Un remito confirmado ya ingresó al stock y no se puede borrar.',409);
    if(r.estado==='precios_actualizados')throw error('Esta lista ya actualizó precios y queda en el historial.',409);
    const {Detalle}=modelos();
    const detalles=await Detalle.findAll({where:{forrajeriaId:tenant,remitoId:r.id},transaction,lock:transaction.LOCK.UPDATE});
    if(detalles.some(d=>d.stockMovimientoId))throw error('El remito tiene movimientos de stock registrados y no se puede borrar.',409);
    await Detalle.destroy({where:{forrajeriaId:tenant,remitoId:r.id},transaction});
    await r.destroy({transaction});
    await base.Auditoria.create({forrajeriaId:tenant,usuarioId:user,accion:'eliminar_remito_ia',modulo:'inventario',detalles:JSON.stringify({remitoId:r.id,numeroComprobante:r.numeroComprobante,estado:r.estado,filas:detalles.length})},{transaction});
    return {id:r.id,eliminado:true};
  });
}
module.exports={disponible,obtener,analizar,guardar,confirmar,actualizarPrecios,eliminar,catalogo,snapshot,nuevoValidado,leerPDFComoTexto,renglonDudoso,preciosDesdeCopia,importeLista};
