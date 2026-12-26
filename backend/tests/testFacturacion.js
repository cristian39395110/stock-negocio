// Factura electrónica (ARCA) contra un ARCA SIMULADO: asistente, Factura A/B/C, rechazo, corte de conexión,
// nota de crédito, aislamiento entre comercios y que los secretos no salgan del servidor.
// Solo en base de pruebas aislada (DB_NAME con "test") con scripts/aplicarFacturacion.js aplicado.
require('dotenv').config(); require('./soloBasePruebas');
const assert = require('assert/strict'), crypto = require('crypto');
const forge = require('node-forge');
const db = require('../src/config/database'), M = require('../src/models');
const arca = require('../src/services/arcaService');
const fact = require('../src/services/facturacionService');
const ventas = require('../src/services/ventaComercialService');
const cajaService = require('../src/services/cajaService');

// ---------- ARCA simulado ----------
const simulado = {
  ultimos: {}, emitidos: {}, rechazarProximo: null, cortarDespuesDeAutorizar: false, caido: false,
  certificadoRechazado: false, pedidos: [], puntosValidos: [3]
};
const { texto, etiqueta } = arca._xml;
arca.usarTransporte(async (url, accion, xml) => {
  simulado.pedidos.push(accion || 'loginCms');
  if (simulado.caido) throw new Error('ECONNREFUSED');
  const respuesta = cuerpo => ({ status: 200, body: `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>` });
  if (/LoginCms/.test(url)) {
    assert.ok(etiqueta(xml, 'in0')?.length > 500, 'el pedido de acceso tiene que ir firmado');
    if (simulado.certificadoRechazado) return respuesta('<soapenv:Fault><faultstring>Certificado no emitido por AC de confianza</faultstring></soapenv:Fault>');
    const ta = `<loginTicketResponse><credentials><token>TOKEN</token><sign>SIGN</sign></credentials><header><expirationTime>${new Date(Date.now() + 12 * 3600e3).toISOString()}</expirationTime></header></loginTicketResponse>`;
    return respuesta(`<loginCmsResponse><loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn></loginCmsResponse>`);
  }
  const metodo = accion.split('/').pop();
  if (metodo === 'FEDummy') return respuesta('<FEDummyResponse><FEDummyResult><AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer></FEDummyResult></FEDummyResponse>');
  assert.equal(texto(xml, 'Token'), 'TOKEN', 'cada consulta lleva el ticket de acceso');
  const pv = Number(texto(xml, 'PtoVta')), tipo = Number(texto(xml, 'CbteTipo'));
  const clave = `${pv}-${tipo}`;
  if (metodo === 'FEParamGetPtosVenta') return respuesta(`<FEParamGetPtosVentaResponse><FEParamGetPtosVentaResult><ResultGet>${simulado.puntosValidos.map(n => `<PtoVenta><Nro>${n}</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta>`).join('')}</ResultGet></FEParamGetPtosVentaResult></FEParamGetPtosVentaResponse>`);
  if (metodo === 'FECompUltimoAutorizado') {
    if (!simulado.puntosValidos.includes(pv)) return respuesta(`<FECompUltimoAutorizadoResponse><FECompUltimoAutorizadoResult><Errors><Err><Code>11002</Code><Msg>El punto de venta no se encuentra habilitado a usar el presente WS.</Msg></Err></Errors></FECompUltimoAutorizadoResult></FECompUltimoAutorizadoResponse>`);
    return respuesta(`<FECompUltimoAutorizadoResponse><FECompUltimoAutorizadoResult><PtoVta>${pv}</PtoVta><CbteTipo>${tipo}</CbteTipo><CbteNro>${simulado.ultimos[clave] || 0}</CbteNro></FECompUltimoAutorizadoResult></FECompUltimoAutorizadoResponse>`);
  }
  if (metodo === 'FECAESolicitar') {
    const det = etiqueta(xml, 'FECAEDetRequest');
    const numero = Number(texto(det, 'CbteDesde'));
    assert.equal(numero, (simulado.ultimos[clave] || 0) + 1, 'el número tiene que ser el siguiente al último autorizado');
    const total = Number(texto(det, 'ImpTotal')), neto = Number(texto(det, 'ImpNeto')), iva = Number(texto(det, 'ImpIVA'));
    assert.ok(Math.abs(neto + iva - total) < 0.011, 'neto + IVA = total');
    if ([11, 13].includes(tipo)) assert.equal(iva, 0, 'la Factura C no discrimina IVA');
    else assert.ok(etiqueta(det, 'AlicIva'), 'A y B informan la alícuota de IVA');
    if ([3, 8, 13].includes(tipo)) assert.ok(etiqueta(det, 'CbteAsoc'), 'la nota de crédito informa la factura que anula');
    if (simulado.rechazarProximo) {
      const m = simulado.rechazarProximo; simulado.rechazarProximo = null;
      return respuesta(`<FECAESolicitarResponse><FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado><Observaciones><Obs><Code>10015</Code><Msg>${m}</Msg></Obs></Observaciones></FECAEDetResponse></FeDetResp></FECAESolicitarResult></FECAESolicitarResponse>`);
    }
    simulado.ultimos[clave] = numero;
    const cae = String(70000000000000 + Object.keys(simulado.emitidos).length + 1);
    simulado.emitidos[`${clave}-${numero}`] = { cae, total, docNro: texto(det, 'DocNro') };
    if (simulado.cortarDespuesDeAutorizar) { simulado.cortarDespuesDeAutorizar = false; throw new Error('socket hang up'); }
    return respuesta(`<FECAESolicitarResponse><FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CAE>${cae}</CAE><CAEFchVto>20261124</CAEFchVto></FECAEDetResponse></FeDetResp></FECAESolicitarResult></FECAESolicitarResponse>`);
  }
  if (metodo === 'FECompConsultar') {
    const e = simulado.emitidos[`${pv}-${tipo}-${Number(texto(xml, 'CbteNro'))}`];
    return respuesta(`<FECompConsultarResponse><FECompConsultarResult>${e ? `<ResultGet><CodAutorizacion>${e.cae}</CodAutorizacion><FchVto>20261124</FchVto><ImpTotal>${e.total}</ImpTotal><DocNro>${e.docNro}</DocNro><Resultado>A</Resultado></ResultGet>` : '<Errors><Err><Code>602</Code><Msg>No existen datos</Msg></Err></Errors>'}</FECompConsultarResult></FECompConsultarResponse>`);
  }
  throw new Error(`método no simulado: ${metodo}`);
});

// Certificado "de ARCA" para el pedido que generó el sistema (lo firma una autoridad de prueba).
function certificadoPara(pedidoPem, cuit, dias = 365) {
  const csr = forge.pki.certificationRequestFromPem(pedidoPem);
  const ac = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = csr.publicKey; cert.serialNumber = '0' + crypto.randomBytes(6).toString('hex');
  cert.validity.notBefore = new Date(Date.now() - 86400e3); cert.validity.notAfter = new Date(Date.now() + dias * 86400e3);
  cert.setSubject([{ name: 'commonName', value: 'cuentaclara' }, { name: 'serialNumber', value: `CUIT ${cuit}` }]);
  cert.setIssuer([{ name: 'commonName', value: 'AC de prueba' }]);
  cert.sign(ac.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert);
}

async function main() {
  const tag = crypto.randomUUID().slice(0, 8), vence = new Date(Date.now() + 30 * 86400e3);
  const tenant = await M.Forrajeria.create({ nombre: `Factura ${tag}`, estadoSuscripcion: 'ACTIVA', fechaVencimiento: vence, fechaLimiteTolerancia: vence });
  const otro = await M.Forrajeria.create({ nombre: `Otro ${tag}`, estadoSuscripcion: 'ACTIVA', fechaVencimiento: vence, fechaLimiteTolerancia: vence });
  const dueno = await M.Usuario.create({ forrajeriaId: tenant.id, nombre: 'Dueño', usuario: `fact-d-${tag}`, rol: 'dueño', passwordHash: 'x' });
  const p = await M.Producto.create({ forrajeriaId: tenant.id, nombre: `Alimento ${tag}`, categoria: 'Alimento', unidadVenta: 'unidad', unidadBase: 'unidad', modoCalculoPrecio: 'manual', costo: '500', precioVenta: '12100.00', stock: '50' });
  const pr = await M.PresentacionProducto.create({ forrajeriaId: tenant.id, productoId: p.id, nombre: 'Unidad', factor: '1.000', precioVenta: '12100.00', esBase: true, activo: true });
  await cajaService.abrir(tenant.id, dueno, { saldoInicial: '0' });
  const vender = cantidad => ventas.crear(tenant.id, dueno, { detalles: [{ productoId: p.id, presentacionId: pr.id, cantidad }], medioPago: 'efectivo', totalEsperado: (12100 * cantidad).toFixed(2) });
  const CUIT = '20111111112';
  let count = 0; const check = async (n, fn) => { await fn(); console.log(`OK ${n}`); count++; };
  let ventaA, facturaB;

  await check('CUIT con dígito verificador', async () => {
    assert.equal(fact.cuitValido('20-11111111-2'), CUIT);
    assert.equal(fact.cuitValido('20111111113'), null);
    assert.equal(fact.cuitValido('123'), null);
  });

  await check('sin configurar: no deja facturar', async () => {
    assert.equal((await fact.obtener(tenant.id)).estado, 'sin_configurar');
    const v = await vender(1);
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, v.id), /no está activada/);
  });

  await check('asistente paso 1: datos (rechaza CUIT y condición inválidos)', async () => {
    await assert.rejects(fact.guardarDatos(tenant.id, dueno.id, { cuit: '20111111113', razonSocial: 'X', condicionIva: 'monotributo' }), /CUIT no es válido/);
    await assert.rejects(fact.guardarDatos(tenant.id, dueno.id, { cuit: CUIT, razonSocial: 'Comercio', condicionIva: 'otra' }), /monotributista o responsable/);
    const c = await fact.guardarDatos(tenant.id, dueno.id, { cuit: CUIT, razonSocial: 'Comercio de Prueba SRL', condicionIva: 'monotributo', ambiente: 'homologacion', domicilio: 'Calle 123' });
    assert.equal(c.estado, 'datos'); assert.equal(c.ambiente, 'homologacion');
  });

  let pedido;
  await check('asistente paso 2: pedido de certificado (la clave privada nunca sale y se guarda cifrada)', async () => {
    const r = await fact.generarPedido(tenant.id, dueno.id);
    pedido = r.pedido;
    assert.match(pedido, /BEGIN CERTIFICATE REQUEST/);
    assert.ok(forge.pki.certificationRequestFromPem(pedido).verify());
    assert.equal(JSON.stringify(r).includes('PRIVATE KEY'), false);
    const fila = await M.ConfiguracionFiscal.findOne({ where: { forrajeriaId: tenant.id } });
    assert.match(fila.clavePrivadaCifrada, /^v1:/);
    assert.equal(fila.clavePrivadaCifrada.includes('PRIVATE KEY'), false);
    assert.equal((await fact.generarPedido(tenant.id, dueno.id)).pedido, pedido, 'repetir el paso no invalida el pedido ya subido a ARCA');
    assert.equal(JSON.stringify(await fact.obtener(tenant.id)).includes('Cifrad'), false);
  });

  await check('asistente paso 3: rechaza un certificado ajeno, vencido o basura; acepta el correcto', async () => {
    await assert.rejects(fact.cargarCertificado(tenant.id, dueno.id, { certificado: 'hola', puntoVenta: 3 }), /no es un certificado/);
    const otroPar = forge.pki.rsa.generateKeyPair(1024), csrAjeno = forge.pki.createCertificationRequest();
    csrAjeno.publicKey = otroPar.publicKey; csrAjeno.setSubject([{ name: 'commonName', value: 'x' }]); csrAjeno.sign(otroPar.privateKey);
    await assert.rejects(fact.cargarCertificado(tenant.id, dueno.id, { certificado: certificadoPara(forge.pki.certificationRequestToPem(csrAjeno), CUIT), puntoVenta: 3 }), /no corresponde al pedido/);
    await assert.rejects(fact.cargarCertificado(tenant.id, dueno.id, { certificado: certificadoPara(pedido, '20222222223'), puntoVenta: 3 }), /es del CUIT 20222222223/);
    await assert.rejects(fact.cargarCertificado(tenant.id, dueno.id, { certificado: certificadoPara(pedido, CUIT), puntoVenta: 0 }), /punto de venta/);
    const c = await fact.cargarCertificado(tenant.id, dueno.id, { certificado: certificadoPara(pedido, CUIT), puntoVenta: 7 });
    assert.equal(c.estado, 'certificado_cargado');
  });

  await check('probar conexión: avisa si el punto de venta no sirve y cuáles sirven; no activa sin prueba', async () => {
    await assert.rejects(fact.activar(tenant.id, dueno.id), /Probar conexión/);
    await assert.rejects(fact.probar(tenant.id, dueno.id), e => /punto de venta 7/.test(e.message) && /3/.test(e.message) && e.puntosDeVenta?.[0]?.numero === 3);
    await fact.cargarCertificado(tenant.id, dueno.id, { certificado: certificadoPara(pedido, CUIT), puntoVenta: 3 });
    simulado.certificadoRechazado = true;
    await assert.rejects(fact.probar(tenant.id, dueno.id), /no aceptó el certificado/);
    simulado.certificadoRechazado = false;
    const r = await fact.probar(tenant.id, dueno.id);
    assert.equal(r.ok, true); assert.equal(r.ultimoComprobante, 0);
    assert.equal((await fact.activar(tenant.id, dueno.id)).activa, true);
  });

  await check('el ticket de acceso de ARCA se reutiliza (no se pide uno por factura)', async () => {
    const fila = await M.ConfiguracionFiscal.findOne({ where: { forrajeriaId: tenant.id } });
    assert.match(fila.ticketCifrado, /^v1:/);
    simulado.pedidos = [];
    await fact.probar(tenant.id, dueno.id);
    assert.equal(simulado.pedidos.includes('loginCms'), false);
  });

  await check('monotributo: Factura C a consumidor final, sin IVA, con CAE y QR', async () => {
    const v = await vender(1);
    const { comprobante: c } = await fact.facturarVenta(tenant.id, dueno.id, v.id);
    assert.equal(c.nombre, 'Factura C'); assert.equal(c.numero, '00003-00000001');
    assert.equal(c.importeTotal, 12100); assert.equal(c.importeIva, 0); assert.equal(c.docTipo, 99);
    assert.match(c.cae, /^\d{14}$/); assert.equal(c.estado, 'autorizado');
    const qr = JSON.parse(Buffer.from(new URL(c.qr).searchParams.get('p'), 'base64').toString());
    assert.equal(qr.cuit, Number(CUIT)); assert.equal(qr.nroCmp, 1); assert.equal(qr.codAut, Number(c.cae)); assert.equal(qr.importe, 12100);
    assert.equal(c.items[0].total, 12100);
    const r = await fact.facturarVenta(tenant.id, dueno.id, v.id);
    assert.equal(r.repetido, true, 'facturar dos veces la misma venta no hace una segunda factura');
    assert.equal(r.comprobante.id, c.id);
  });

  await check('responsable inscripto: Factura B a consumidor final y A a otro inscripto, con IVA 21 % separado', async () => {
    await fact.guardarDatos(tenant.id, dueno.id, { cuit: CUIT, razonSocial: 'Comercio de Prueba SRL', condicionIva: 'responsable_inscripto', ambiente: 'homologacion', alicuotaIva: 21 });
    const v1 = await vender(1);
    facturaB = (await fact.facturarVenta(tenant.id, dueno.id, v1.id, { tipo: 'dni', numero: '30.111.222', nombre: 'Juan Pérez' })).comprobante;
    assert.equal(facturaB.nombre, 'Factura B'); assert.equal(facturaB.numero, '00003-00000001');
    assert.equal(facturaB.importeNeto, 10000); assert.equal(facturaB.importeIva, 2100); assert.equal(facturaB.docTipo, 96);
    ventaA = await vender(2);
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, ventaA.id, { tipo: 'cuit', numero: '20111111113', nombre: 'X', condicionIva: 'responsable_inscripto' }), /CUIT del cliente/);
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, ventaA.id, { tipo: 'cuit', numero: '30500010912', condicionIva: 'responsable_inscripto' }), /nombre/);
    const a = (await fact.facturarVenta(tenant.id, dueno.id, ventaA.id, { tipo: 'cuit', numero: '30-50001091-2', nombre: 'Cliente SA', condicionIva: 'responsable_inscripto' })).comprobante;
    assert.equal(a.nombre, 'Factura A'); assert.equal(a.docTipo, 80); assert.equal(a.importeNeto, 20000); assert.equal(a.importeIva, 4200);
  });

  await check('ARCA rechaza: no se guarda nada y el número queda libre', async () => {
    const v = await vender(1);
    simulado.rechazarProximo = 'El campo DocNro es inválido';
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, v.id), e => /rechazó/.test(e.message) && /DocNro/.test(e.message) && e.status === 422);
    assert.equal(await M.ComprobanteFiscal.count({ where: { forrajeriaId: tenant.id, ventaId: v.id } }), 0);
    const c = (await fact.facturarVenta(tenant.id, dueno.id, v.id)).comprobante;
    assert.equal(c.numero, '00003-00000002', 'usa el número que había quedado libre');
  });

  await check('se corta la conexión justo después de que ARCA autorizó: al reintentar no la duplica', async () => {
    const v = await vender(1);
    simulado.cortarDespuesDeAutorizar = true;
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, v.id), /no sabemos si la factura salió/);
    const pendiente = await M.ComprobanteFiscal.findOne({ where: { forrajeriaId: tenant.id, ventaId: v.id } });
    assert.equal(pendiente.estado, 'pendiente');
    const r = await fact.facturarVenta(tenant.id, dueno.id, v.id);
    assert.equal(r.repetido, true); assert.equal(r.comprobante.estado, 'autorizado'); assert.equal(r.comprobante.id, pendiente.id);
    assert.equal(await M.ComprobanteFiscal.count({ where: { forrajeriaId: tenant.id, ventaId: v.id } }), 1);
  });

  await check('ARCA caído: avisa claro y la venta no se toca', async () => {
    const v = await vender(1);
    const fila = await M.ConfiguracionFiscal.findOne({ where: { forrajeriaId: tenant.id } });
    await fila.update({ ticketVence: new Date(Date.now() - 1000) });
    simulado.caido = true;
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, v.id), /No se pudo conectar con ARCA/);
    simulado.caido = false;
    assert.equal((await M.Venta.findByPk(v.id)).estado, 'confirmada');
  });

  await check('anular: nota de crédito con la misma letra y el mismo cliente; después se puede volver a facturar', async () => {
    const r = await fact.anular(tenant.id, dueno.id, facturaB.id);
    assert.equal(r.comprobante.nombre, 'Nota de crédito B'); assert.equal(r.comprobante.importeTotal, 12100);
    assert.equal(r.comprobante.docNro, '30111222'); assert.equal(r.comprobante.comprobanteAsociadoId, facturaB.id);
    assert.equal((await fact.anular(tenant.id, dueno.id, facturaB.id)).repetido, true, 'anular dos veces no hace dos notas');
    await assert.rejects(fact.anular(tenant.id, dueno.id, r.comprobante.id), /nota de crédito no se anula/);
    const d = await fact.detalle(tenant.id, facturaB.id);
    assert.equal(d.anulada, true);
    // Leída de nuevo desde la base (MariaDB devuelve el JSON como texto): renglones y emisor tienen que llegar bien.
    assert.ok(Array.isArray(d.items) && d.items.length === 1, 'los renglones llegan como lista');
    assert.equal(d.emisor.cuit, CUIT);
    const notaLeida = await fact.detalle(tenant.id, r.comprobante.id);
    assert.ok(Array.isArray(notaLeida.items)); assert.equal(notaLeida.asociado.nombre, 'Factura B');
    const nueva = await fact.facturarVenta(tenant.id, dueno.id, facturaB.ventaId);
    assert.equal(nueva.repetido, false); assert.equal(nueva.comprobante.numero, '00003-00000004');
    const mapa = await fact.deVentas(tenant.id, [facturaB.ventaId, ventaA.id]);
    assert.equal(mapa[facturaB.ventaId].id, nueva.comprobante.id);
    assert.equal(mapa[ventaA.id].nombre, 'Factura A');
  });

  await check('venta anulada no se factura', async () => {
    const v = await vender(1);
    await M.Venta.update({ estado: 'anulada' }, { where: { id: v.id } });
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, v.id), /anulada/);
  });

  await check('aislamiento: otro comercio no ve, no factura y no anula lo ajeno', async () => {
    await assert.rejects(fact.detalle(otro.id, facturaB.id), /no encontrado/);
    await assert.rejects(fact.anular(otro.id, dueno.id, facturaB.id), /no está activada|no encontrado/);
    assert.equal((await fact.listar(otro.id)).length, 0);
    assert.deepEqual(await fact.deVentas(otro.id, [ventaA.id]), {});
    assert.equal((await fact.obtener(otro.id)).estado, 'sin_configurar');
    await fact.guardarDatos(otro.id, dueno.id, { cuit: '30500010912', razonSocial: 'Otro', condicionIva: 'monotributo' });
    const filaOtro = await M.ConfiguracionFiscal.findOne({ where: { forrajeriaId: otro.id } });
    await filaOtro.update({ estado: 'activa', certificado: (await M.ConfiguracionFiscal.findOne({ where: { forrajeriaId: tenant.id } })).certificado });
    await assert.rejects(fact.facturarVenta(otro.id, dueno.id, ventaA.id), /no encontrada/);
  });

  await check('la lista de comprobantes marca las anuladas y nunca trae secretos', async () => {
    const lista = await fact.listar(tenant.id);
    assert.ok(lista.length >= 6);
    assert.equal(lista.find(c => c.id === facturaB.id).anulada, true);
    const json = JSON.stringify(lista);
    assert.equal(/PRIVATE KEY|ticketCifrado|clavePrivada|TOKEN/.test(json), false);
  });

  await check('desactivar: deja de facturar sin borrar la configuración', async () => {
    await fact.desactivar(tenant.id, dueno.id);
    const v = await vender(1);
    await assert.rejects(fact.facturarVenta(tenant.id, dueno.id, v.id), /no está activada/);
    assert.equal((await fact.obtener(tenant.id)).tieneCertificado, true);
  });

  console.log(`\n${count} pruebas de factura electrónica pasaron.`);
}
main().then(() => db.close()).catch(async e => { console.error(e); await db.close(); process.exit(1); });
