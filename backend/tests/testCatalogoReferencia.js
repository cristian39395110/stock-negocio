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
const { Usuario, Forrajeria, CatalogoReferencia } = require('../src/models');
const { distancia, mejores, claveBusqueda } = require('../src/services/busquedaTexto');
const { DIRECTORIO, invalidar } = require('../src/services/catalogoReferenciaService');
const app = require('../src/app');

let base, servidor, fotos;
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
  igual(Object.keys(sinCero.producto).sort(), ['categoria', 'codigo', 'contenido', 'imagen', 'marca', 'nombre'], 'no trae precios ni costos');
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

  // Limpieza: las fotos de prueba y las filas creadas.
  const claves = [codigoPure, codigoFideo, codigoYerba].map(c => c.replace(/^0+/, ''));
  for (const f of await CatalogoReferencia.findAll({ where: { clave: claves } })) {
    if (f.imagen) await fs.promises.unlink(path.join(DIRECTORIO, path.basename(f.imagen))).catch(() => {});
  }
  await CatalogoReferencia.destroy({ where: { clave: claves } }); invalidar();
  console.log('\nOK catálogo de referencia');
})().catch(e => { console.error('FALLÓ:', e.message); process.exitCode = 1; }).finally(async () => { servidor?.close(); fotos?.close(); await sequelize.close(); });
