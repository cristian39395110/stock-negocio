// Catálogo de referencia: el superadmin sube la planilla (con fotos), el dueño lo consulta por código y por nombre
// (perdona errores de tipeo), no tiene precios, el vendedor y el dueño no lo pueden cargar, y subirlo de nuevo no
// vuelve a bajar las fotos. Corre contra una base de pruebas (DB_NAME con "test").
const path = require('path');
const fs = require('fs');
const http = require('http');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('./soloBasePruebas');
const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');
const sequelize = require('../src/config/database');
const { Usuario, Forrajeria, CatalogoReferencia, CatalogoDescarte, Producto } = require('../src/models');
const { distancia, mejores, claveBusqueda } = require('../src/services/busquedaTexto');
const { DIRECTORIO, invalidar } = require('../src/services/catalogoReferenciaService');
const superService = require('../src/services/superService');
const app = require('../src/app');

let base, servidor, fotos, superFalso;
const pedir = async (ruta, { token, method = 'GET', body } = {}) => {
  const formulario = body instanceof FormData;
  const r = await fetch(`${base}/api${ruta}`, { method, headers: { ...(formulario ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: formulario ? body : JSON.stringify(body) } : {}) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const igual = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: esperaba ${JSON.stringify(b)} y vino ${JSON.stringify(a)}`); console.log(`  ✔ ${msg}`); };
const entrar = async (usuario, password) => (await pedir('/auth/login', { method: 'POST', body: { usuario, password } })).token;
const planilla = filas => { const libro = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Catálogo'); return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }); };
const subir = (token, buffer) => { const f = new FormData(); f.append('archivo', new Blob([buffer]), 'catalogo.xlsx'); return pedir('/catalogo-referencia/importacion', { token, method: 'POST', body: f }); };

(async () => {
  console.log('\n[0] Búsqueda que perdona errores');
  igual(distancia('fiedeo', 'fideo'), 1, '"fiedeo" está a una letra de "fideo"');
  const items = ['Fideos Matarazzo tallarín 500 g', 'Puré de tomate Marolio 520 g', 'Yerba Playadito 1 kg', 'Pan dulce Marolio con frutas 400 g'].map(nombre => ({ nombre, clave: claveBusqueda({ nombre }) }));
  igual(mejores(items, 'pure', 5).map(i => i.nombre), ['Puré de tomate Marolio 520 g'], '"pure" encuentra el puré');
  igual(mejores(items, 'yerva', 5).map(i => i.nombre), ['Yerba Playadito 1 kg'], '"yerva" encuentra la yerba');
  igual(mejores(items, 'pandulce', 5).map(i => i.nombre), ['Pan dulce Marolio con frutas 400 g'], '"pandulce" junto encuentra el pan dulce');
  igual(mejores(items, 'matarazo', 5).map(i => i.nombre), ['Fideos Matarazzo tallarín 500 g'], '"matarazo" encuentra Matarazzo');

  await sequelize.sync();
  // Base de pruebas: el catálogo arranca vacío para que los resultados no dependan de corridas anteriores.
  await CatalogoReferencia.destroy({ where: {} }); invalidar();
  servidor = app.listen(0); base = `http://127.0.0.1:${servidor.address().port}`;
  // Un "sitio de fotos" de prueba (en pruebas se permite 127.0.0.1 por http).
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  let pedidosFoto = 0;
  fotos = http.createServer((req, res) => { pedidosFoto++; if (req.url === '/pure.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(PNG); } else if (req.url === '/texto.png') { res.writeHead(200); res.end('no soy una foto'); } else { res.writeHead(404); res.end(); } }).listen(0);
  const sitio = `http://127.0.0.1:${fotos.address().port}`;

  const s = Date.now();
  await Usuario.create({ forrajeriaId: null, nombre: 'SA', usuario: `sa${s}`, passwordHash: await bcrypt.hash('clave-super-123', 4), rol: 'superadmin', activo: true });
  const vigencia = { estadoSuscripcion: 'ACTIVA', fechaInicio: new Date(), fechaVencimiento: new Date(Date.now() + 30 * 86400000), fechaLimiteTolerancia: new Date(Date.now() + 32 * 86400000) };
  const negocio = await Forrajeria.create({ nombre: `Almacén ${s}`, ...vigencia });
  await Usuario.create({ forrajeriaId: negocio.id, nombre: 'Dueño', usuario: `dueno${s}`, passwordHash: await bcrypt.hash('clave-dueno-123', 4), rol: 'dueño', activo: true });
  await Usuario.create({ forrajeriaId: negocio.id, nombre: 'Vende', usuario: `vende${s}`, passwordHash: await bcrypt.hash('clave-vende-123', 4), rol: 'vendedor', activo: true });
  const sa = await entrar(`sa${s}`, 'clave-super-123'), dueno = await entrar(`dueno${s}`, 'clave-dueno-123'), vende = await entrar(`vende${s}`, 'clave-vende-123');

  const codigoPure = `0779${String(s).slice(-9)}`, codigoFideo = `779${String(s).slice(-10)}`, codigoYerba = `778${String(s).slice(-10)}`;
  const archivo = planilla([
    ['Código de barras', 'Nombre', 'Marca', 'Contenido', 'Categoría', 'Foto'],
    [codigoPure, 'Puré de tomate Marolio 520 g', 'Marolio', '520 g', 'Almacén', `${sitio}/pure.png`],
    [Number(codigoFideo), 'Fideos Matarazzo tallarín 500 g', 'Matarazzo', '500 g', 'Fideos', `${sitio}/texto.png`],
    [codigoYerba, 'Yerba Playadito 1 kg', '', '1 kg', 'Yerbas', 'https://otro-sitio.com/foto.jpg'],
    ['12AB', 'Código roto', '', '', '', ''],
    ['7790000000001', '', '', '', '', '']
  ]);

  console.log('\n[1] Solo el superadmin carga el catálogo');
  igual((await subir(dueno, archivo)).status, 403, 'el dueño no puede subirlo');
  igual((await subir(vende, archivo)).status, 403, 'el vendedor no puede subirlo');
  const r = await subir(sa, archivo);
  igual(r.status, 200, 'el superadmin lo sube');
  igual([r.productos, r.nuevos, r.fotos.bajadas, r.fotos.fallidas], [3, 3, 1, 1], '3 productos, 1 foto bajada y 1 que no era foto');
  igual(r.errores.some(t => /12AB/.test(t)) && r.errores.some(t => /falta el nombre/.test(t)) && r.errores.some(t => /sitio permitido/.test(t)), true, 'avisa código roto, falta de nombre y foto de otro sitio');

  console.log('\n[2] El dueño lo consulta por código, sin precios');
  const sinCero = await pedir(`/catalogo-referencia/codigo/${codigoPure.replace(/^0+/, '')}`, { token: dueno });
  igual(sinCero.producto?.nombre, 'Puré de tomate Marolio 520 g', 'encuentra el código aunque falte el 0 de adelante');
  igual(Object.keys(sinCero.producto).sort(), ["categoria", "codigo", "contenido", "fuente", "imagen", "marca", "nombre"], 'no trae precios ni costos');
  const foto = await fetch(`${base}${sinCero.producto.imagen}`);
  igual([foto.status, foto.headers.get('content-type')], [200, 'image/png'], 'la foto se sirve desde el propio sistema');
  igual((await pedir(`/catalogo-referencia/codigo/${codigoFideo}`, { token: dueno })).producto.imagen, null, 'el que no tenía una foto válida queda sin foto');
  igual((await pedir('/catalogo-referencia/codigo/7790000099999', { token: dueno })).producto, null, 'un código que no está devuelve vacío');
  igual((await pedir(`/catalogo-referencia/codigo/${codigoPure}`, { token: vende })).status, 403, 'el vendedor no lo consulta (no carga productos)');

  console.log('\n[3] Por nombre, mientras escribe');
  igual((await pedir('/catalogo-referencia?q=pure', { token: dueno })).productos.map(p => p.nombre), ['Puré de tomate Marolio 520 g'], '"pure" sugiere el puré');
  igual((await pedir('/catalogo-referencia?q=fiedeo%20matarazo', { token: dueno })).productos.map(p => p.nombre), ['Fideos Matarazzo tallarín 500 g'], '"fiedeo matarazo" sugiere los fideos');
  igual((await pedir('/catalogo-referencia?q=p', { token: dueno })).productos, [], 'con una letra no busca');

  console.log('\n[4] Subirlo de nuevo actualiza sin repetir fotos');
  const antes = pedidosFoto;
  const otra = await subir(sa, planilla([['Código de barras', 'Nombre', 'Foto'], [codigoPure, 'Puré de tomate Marolio 520 g tetra', `${sitio}/pure.png`]]));
  igual([otra.nuevos, otra.actualizados, otra.fotos.bajadas, otra.fotos.yaEstaban], [0, 1, 0, 1], 'actualiza el nombre y no baja la foto de nuevo');
  igual(pedidosFoto, antes, 'no se pidió ninguna foto');
  igual((await pedir(`/catalogo-referencia/codigo/${codigoPure}`, { token: dueno })).producto.nombre, 'Puré de tomate Marolio 520 g tetra', 'el nombre nuevo ya se ve (sin esperar el caché)');
  const resumen = await pedir('/catalogo-referencia/resumen', { token: sa });
  igual([resumen.total >= 3, resumen.conFoto >= 1], [true, true], 'el resumen cuenta productos y fotos');
  igual((await pedir('/catalogo-referencia/resumen', { token: dueno })).status, 403, 'el resumen es solo del superadmin');
  igual((await subir(sa, planilla([['Nada', 'Otra'], ['1', '2']]))).status, 400, 'una planilla sin las columnas se rechaza');

  console.log('\n[5] Sugerencias: lo que cargan los negocios y el catálogo no tiene');
  const otro = await Forrajeria.create({ nombre: `Despensa ${s}`, ...vigencia });
  const codigoNuevo = `7795${String(s).slice(-9)}`, codigoRaro = `7796${String(s).slice(-9)}`, codigoBalanza = `2${String(s).slice(-12).padStart(12, '0')}`;
  const RAIZ = path.resolve(DIRECTORIO, '..');
  const fotoNegocio = `${otro.id}-prueba-${s}.png`;
  await fs.promises.mkdir(RAIZ, { recursive: true });
  await fs.promises.writeFile(path.join(RAIZ, fotoNegocio), PNG);
  const creados = await Promise.all([
    Producto.create({ forrajeriaId: negocio.id, nombre: 'Galletitas Criollitas 300 g', codigo: codigoNuevo, categoria: 'Galletitas', costo: 1234 }),
    Producto.create({ forrajeriaId: otro.id, nombre: 'Galletitas Criollitas 300 g', codigo: `0${codigoNuevo}`, categoria: 'General', costo: 999, imagen: `/api/imagenes-productos/${fotoNegocio}` }),
    Producto.create({ forrajeriaId: otro.id, nombre: 'criollitas x3', codigo: codigoNuevo, categoria: 'General', costo: 999 }),
    Producto.create({ forrajeriaId: otro.id, nombre: 'Cosa rara', codigo: codigoRaro, costo: 50 }),
    Producto.create({ forrajeriaId: otro.id, nombre: 'Queso por kilo', codigo: codigoBalanza, costo: 50 }),
    Producto.create({ forrajeriaId: otro.id, nombre: 'Puré que ya está', codigo: codigoPure, costo: 50 })
  ]);
  igual((await pedir('/catalogo-referencia/sugerencias', { token: dueno })).status, 403, 'el dueño no ve las sugerencias');
  igual((await pedir('/catalogo-referencia/sugerencias/aprobar', { token: dueno, method: 'POST', body: { codigo: codigoNuevo, nombre: 'x' } })).status, 403, 'el dueño no puede aprobar');
  const sugeridas = async () => (await pedir('/catalogo-referencia/sugerencias?limite=300', { token: sa })).sugerencias;
  let lista = await sugeridas();
  const sug = lista.find(x => x.clave === codigoNuevo);
  igual([sug?.nombre, sug?.negocios, sug?.categoria, sug?.otrosNombres], ['Galletitas Criollitas 300 g', 2, 'Galletitas', ['criollitas x3']], 'sugiere el nombre más repetido y cuenta 2 negocios');
  igual(sug.imagen, `/api/imagenes-productos/${fotoNegocio}`, 'trae la foto de un negocio');
  igual(/precio|costo|forrajeria/i.test(JSON.stringify(lista)), false, 'no muestra precios, costos ni qué negocio');
  igual([codigoBalanza, codigoPure].map(c => lista.some(x => x.clave === c.replace(/^0+/, ''))), [false, false], 'no sugiere códigos de balanza ni lo que ya está');

  const r5 = await pedir('/catalogo-referencia/sugerencias/aprobar', { token: sa, method: 'POST', body: { codigo: sug.codigo, nombre: 'Galletitas Criollitas 3 × 100 g', marca: 'Criollitas', contenido: '300 g', categoria: 'Galletitas', conFoto: true } });
  igual([r5.status, r5.producto?.nombre], [200, 'Galletitas Criollitas 3 × 100 g'], 'aprobar la agrega con el nombre corregido');
  const ya = (await pedir(`/catalogo-referencia/codigo/${codigoNuevo}`, { token: dueno })).producto;
  igual([ya?.nombre, ya?.marca, ya?.imagen?.startsWith('/api/imagenes-productos/referencia/')], ['Galletitas Criollitas 3 × 100 g', 'Criollitas', true], 'a los negocios ya se les completa, con la foto copiada al catálogo');
  igual(fs.existsSync(path.join(RAIZ, fotoNegocio)) && fs.existsSync(path.join(DIRECTORIO, path.basename(ya.imagen))), true, 'la foto del negocio sigue y el catálogo tiene su copia');
  igual((await pedir('/catalogo-referencia/sugerencias/aprobar', { token: sa, method: 'POST', body: { codigo: codigoNuevo, nombre: 'Otra vez' } })).status, 409, 'aprobar dos veces no duplica');
  igual((await pedir('/catalogo-referencia/sugerencias/aprobar', { token: sa, method: 'POST', body: { codigo: '12', nombre: 'x' } })).status, 400, 'un código inválido se rechaza');
  igual((await pedir('/catalogo-referencia/sugerencias/aprobar', { token: sa, method: 'POST', body: { codigo: codigoRaro, nombre: '  ' } })).status, 400, 'sin nombre no se agrega');
  igual((await pedir('/catalogo-referencia/sugerencias/descartar', { token: sa, method: 'POST', body: { codigo: codigoRaro, nombre: 'Cosa rara' } })).status, 200, 'descartar responde bien');
  lista = await sugeridas();
  igual([codigoNuevo, codigoRaro].map(c => lista.some(x => x.clave === c)), [false, false], 'lo aprobado y lo descartado ya no se sugieren');
  igual(await Producto.count({ where: { id: creados.map(p => p.id) } }), creados.length, 'los productos de los negocios no se tocan');
  await Producto.destroy({ where: { id: creados.map(p => p.id) } });
  await CatalogoDescarte.destroy({ where: { clave: codigoRaro } });
  await CatalogoReferencia.destroy({ where: { clave: codigoNuevo } });
  await fs.promises.unlink(path.join(RAIZ, fotoNegocio)).catch(() => {});
  await fs.promises.unlink(path.join(DIRECTORIO, path.basename(ya.imagen))).catch(() => {});

  console.log('\n[6] Primero el supermercado (canal privado), después el catálogo');
  const CLAVE = 'c'.repeat(40);
  let pedidosSuper = 0, superCaido = false;
  const codigoSuperSolo = `7701${String(s).slice(-9)}`, segundoCodigo = `7702${String(s).slice(-9)}`;
  superFalso = http.createServer((req, res) => {
    if (req.url === '/api/v1/interno/catalogo-stock') {
      pedidosSuper++;
      if (superCaido || req.headers['x-clave-stock'] !== CLAVE) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ productos: [
        { nombre: 'Puré de tomate Marolio del súper 520 g', categoria: 'Almacén', marca: '', foto: 77, presentaciones: [{ nombre: 'Unidad', contenido: '520 g', codigos: [codigoPure.replace(/^0+/, '')] }] },
        { nombre: 'Aceite Natura girasol 900 ml', categoria: 'Almacén', marca: 'Natura', foto: 78, presentaciones: [{ nombre: 'Unidad', contenido: '900 ml', codigos: [codigoSuperSolo, `0${segundoCodigo}`] }] }
      ] }));
    }
    if (req.url === '/media/77' || req.url === '/media/78') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    res.writeHead(404); res.end();
  }).listen(0);
  process.env.SUPER_URL = `http://127.0.0.1:${superFalso.address().port}`;
  process.env.SUPER_CLAVE = CLAVE; superService.olvidar();
  const delSuper = (await pedir(`/catalogo-referencia/codigo/${codigoPure}`, { token: dueno })).producto;
  igual([delSuper?.nombre, delSuper?.fuente], ['Puré de tomate Marolio del súper 520 g', 'Supermercado'], 'si está en el súper gana el súper (aunque también esté en el catálogo)');
  igual(delSuper.imagen, '/api/imagenes-productos/super/77.png', 'con la foto del súper copiada a este sistema');
  const fotoSuper = await fetch(`${base}${delSuper.imagen}`);
  igual([fotoSuper.status, fotoSuper.headers.get('content-type')], [200, 'image/png'], 'la foto se ve desde el propio sistema');
  igual((await pedir(`/catalogo-referencia/codigo/${segundoCodigo}`, { token: dueno })).producto?.nombre, 'Aceite Natura girasol 900 ml', 'encuentra también por el segundo código de barras');
  igual((await pedir(`/catalogo-referencia/codigo/${codigoFideo}`, { token: dueno })).producto?.fuente, 'Catálogo de productos', 'si no está en el súper, sigue con el catálogo');
  const antes6 = pedidosSuper;
  for (let i = 0; i < 5; i++) await pedir(`/catalogo-referencia/codigo/${codigoSuperSolo}`, { token: dueno });
  igual(pedidosSuper, antes6, 'cinco escaneos no le vuelven a preguntar al súper (usa la lista en memoria)');
  const pures = (await pedir('/catalogo-referencia?q=pure', { token: dueno })).productos;
  igual([pures[0]?.fuente, pures.filter(p => p.codigo.replace(/^0+/, '') === codigoPure.replace(/^0+/, '')).length], ['Supermercado', 1], 'al escribir, primero lo del súper y sin repetir');
  igual(/precio|costo/i.test(JSON.stringify(pures)), false, 'sin precios ni costos');
  igual((await sugeridas()).some(x => x.clave === codigoSuperSolo), false, 'lo que está en el súper no se sugiere para el catálogo');

  process.env.SUPER_CLAVE = 'x'.repeat(40); superService.olvidar();
  igual((await pedir(`/catalogo-referencia/codigo/${codigoPure}`, { token: dueno })).producto?.fuente, 'Catálogo de productos', 'con otra clave el súper no contesta y sigue con el catálogo');
  process.env.SUPER_CLAVE = CLAVE; superService.olvidar(); superCaido = true;
  const conSuperCaido = await pedir(`/catalogo-referencia/codigo/${codigoPure}`, { token: dueno });
  igual([conSuperCaido.status, conSuperCaido.producto?.fuente], [200, 'Catálogo de productos'], 'si el súper está caído, sigue funcionando con el catálogo');
  delete process.env.SUPER_URL; delete process.env.SUPER_CLAVE; superService.olvidar();
  await fs.promises.rm(superService.DIRECTORIO, { recursive: true, force: true });

  // Limpieza: las fotos de prueba y las filas creadas.
  const claves = [codigoPure, codigoFideo, codigoYerba].map(c => c.replace(/^0+/, ''));
  for (const f of await CatalogoReferencia.findAll({ where: { clave: claves } })) {
    if (f.imagen) await fs.promises.unlink(path.join(DIRECTORIO, path.basename(f.imagen))).catch(() => {});
  }
  await CatalogoReferencia.destroy({ where: { clave: claves } }); invalidar();
  console.log('\nOK catálogo de referencia');
})().catch(e => { console.error('FALLÓ:', e.message); process.exitCode = 1; }).finally(async () => { servidor?.close(); fotos?.close(); superFalso?.close(); await sequelize.close(); });
