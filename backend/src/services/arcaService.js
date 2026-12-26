// Conexión directa con ARCA (ex AFIP) para factura electrónica.
//   WSAA  → ticket de acceso (se firma un pedido con el certificado del comercio).
//   WSFEv1 → último número autorizado, autorización de comprobantes (CAE) y consultas.
// Este archivo solo habla con ARCA: no toca la base ni conoce ventas (eso es facturacionService).
// En las pruebas se reemplaza el transporte (usarTransporte) por un ARCA simulado.
const https = require('node:https');
const forge = require('node-forge');

const URLS = {
  homologacion: {
    wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx'
  },
  produccion: {
    wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx'
  }
};
const NS_FE = 'http://ar.gov.afip.dif.FEV1/';
const errorArca = (mensaje, extra = {}) => Object.assign(new Error(mensaje), { status: 502, arca: true, ...extra });

// ---------- Transporte ----------
function enviarHttps(url, accion, xml) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname, path: u.pathname, method: 'POST', timeout: 30000,
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: accion, 'Content-Length': Buffer.byteLength(xml) },
      // Los servidores de ARCA usan parámetros de seguridad antiguos que Node rechaza por defecto.
      ciphers: 'DEFAULT@SECLEVEL=1'
    }, res => {
      let datos = '';
      res.setEncoding('utf8');
      res.on('data', c => { datos += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: datos }));
    });
    req.on('timeout', () => req.destroy(new Error('tiempo de espera agotado')));
    req.on('error', reject);
    req.end(xml);
  });
}
let transporte = enviarHttps;
/** Solo para pruebas: fn(url, accion, xml) → { status, body }. Sin argumento vuelve al real. */
const usarTransporte = fn => { transporte = fn || enviarHttps; };

async function soap(url, accion, cuerpo) {
  const xml = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>`;
  let r;
  try { r = await transporte(url, accion, xml); }
  catch (e) { throw errorArca(`No se pudo conectar con ARCA (${e.message}). Probá de nuevo en unos minutos.`, { sinRespuesta: true }); }
  if (!r || typeof r.body !== 'string' || !r.body) throw errorArca('ARCA no respondió. Probá de nuevo en unos minutos.', { sinRespuesta: true });
  return r.body;
}

// ---------- XML mínimo ----------
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const desesc = v => String(v ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const patron = n => new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`, 'g');
const etiqueta = (xml, n) => { const m = patron(n).exec(String(xml || '')); return m ? m[1] : null; };
const todas = (xml, n) => [...String(xml || '').matchAll(patron(n))].map(m => m[1]);
const texto = (xml, n) => { const v = etiqueta(xml, n); return v === null ? null : desesc(v).trim(); };

// ---------- Clave, pedido de certificado y certificado ----------
/** Clave privada nueva + pedido de certificado (CSR) para subir a ARCA. */
function generarClaveYPedido({ cuit, razonSocial, alias = 'cuentaclara' }) {
  return new Promise((resolve, reject) => {
    forge.pki.rsa.generateKeyPair({ bits: 2048, workers: -1 }, (err, par) => {
      if (err) return reject(err);
      try {
        const csr = forge.pki.createCertificationRequest();
        csr.publicKey = par.publicKey;
        csr.setSubject([
          { name: 'countryName', value: 'AR' },
          { name: 'organizationName', value: String(razonSocial).slice(0, 60) },
          { name: 'commonName', value: alias },
          { name: 'serialNumber', value: `CUIT ${cuit}` }
        ]);
        csr.sign(par.privateKey, forge.md.sha256.create());
        resolve({ clavePrivada: forge.pki.privateKeyToPem(par.privateKey), pedido: forge.pki.certificationRequestToPem(csr) });
      } catch (e) { reject(e); }
    });
  });
}

/** Lee un certificado (.crt / .pem) y comprueba que corresponda a la clave privada. */
function leerCertificado(pem, clavePrivadaPem) {
  let cert;
  try { cert = forge.pki.certificateFromPem(String(pem || '').trim()); }
  catch { throw Object.assign(new Error('El archivo no es un certificado válido. Tiene que ser el .crt que descargaste de ARCA.'), { status: 400 }); }
  if (clavePrivadaPem) {
    const clave = forge.pki.privateKeyFromPem(clavePrivadaPem);
    if (cert.publicKey.n.toString(16) !== clave.n.toString(16)) {
      throw Object.assign(new Error('Este certificado no corresponde al pedido que generó el sistema. Subí en ARCA el pedido que descargaste acá y volvé a bajar el certificado.'), { status: 400 });
    }
  }
  const serie = cert.subject.getField({ name: 'serialNumber' })?.value || '';
  return {
    pem: forge.pki.certificateToPem(cert),
    vence: cert.validity.notAfter,
    desde: cert.validity.notBefore,
    cuit: (String(serie).match(/\d{11}/) || [null])[0]
  };
}

// ---------- WSAA: ticket de acceso ----------
const horaArgentina = fecha => new Date(fecha.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 19) + '-03:00';

function firmarPedidoAcceso(certificadoPem, clavePrivadaPem, servicio = 'wsfe', ahora = new Date()) {
  const tra = `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora.getTime() / 1000)}</uniqueId>` +
    `<generationTime>${horaArgentina(new Date(ahora.getTime() - 10 * 60000))}</generationTime>` +
    `<expirationTime>${horaArgentina(new Date(ahora.getTime() + 10 * 60000))}</expirationTime></header><service>${servicio}</service></loginTicketRequest>`;
  const cert = forge.pki.certificateFromPem(certificadoPem);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, 'utf8');
  p7.addCertificate(cert);
  p7.addSigner({
    key: forge.pki.privateKeyFromPem(clavePrivadaPem),
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: ahora }
    ]
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

async function pedirTicket(ambiente, cms) {
  const body = await soap(URLS[ambiente].wsaa, '', `<loginCms xmlns="http://wsaa.view.sua.dvadac.desein.afip.gov"><in0>${cms}</in0></loginCms>`);
  const falla = texto(body, 'faultstring');
  if (falla) throw errorArca(`ARCA no aceptó el certificado: ${falla}`, { rechazo: true });
  const ta = desesc(etiqueta(body, 'loginCmsReturn') || '');
  const token = texto(ta, 'token'), sign = texto(ta, 'sign'), vence = texto(ta, 'expirationTime');
  if (!token || !sign) throw errorArca('ARCA no devolvió el permiso de acceso. Probá de nuevo en unos minutos.');
  return { token, sign, vence: vence ? new Date(vence) : new Date(Date.now() + 11 * 3600 * 1000) };
}

// ---------- WSFEv1 ----------
const auth = a => `<Auth><Token>${esc(a.token)}</Token><Sign>${esc(a.sign)}</Sign><Cuit>${esc(a.cuit)}</Cuit></Auth>`;
const errores = xml => todas(etiqueta(xml, 'Errors') || '', 'Err').map(e => ({ codigo: Number(texto(e, 'Code')), mensaje: texto(e, 'Msg') }));

async function fe(ambiente, metodo, interior) {
  const body = await soap(URLS[ambiente].wsfe, NS_FE + metodo, `<${metodo} xmlns="${NS_FE}">${interior}</${metodo}>`);
  const falla = texto(body, 'faultstring');
  if (falla) throw errorArca(`ARCA respondió con un error: ${falla}`);
  return etiqueta(body, `${metodo}Result`) ?? body;
}

async function estadoServidores(ambiente) {
  const r = await fe(ambiente, 'FEDummy', '');
  const e = { aplicacion: texto(r, 'AppServer'), base: texto(r, 'DbServer'), autenticacion: texto(r, 'AuthServer') };
  return { ...e, ok: e.aplicacion === 'OK' && e.base === 'OK' && e.autenticacion === 'OK' };
}

async function ultimoAutorizado(ambiente, a, puntoVenta, tipo) {
  const r = await fe(ambiente, 'FECompUltimoAutorizado', `${auth(a)}<PtoVta>${puntoVenta}</PtoVta><CbteTipo>${tipo}</CbteTipo>`);
  const errs = errores(r);
  if (errs.length) throw errorArca(`ARCA: ${errs.map(e => e.mensaje).join(' ')}`, { errores: errs, rechazo: true });
  const n = Number(texto(r, 'CbteNro'));
  if (!Number.isInteger(n) || n < 0) throw errorArca('ARCA no informó el último número de comprobante.');
  return n;
}

async function puntosDeVenta(ambiente, a) {
  const r = await fe(ambiente, 'FEParamGetPtosVenta', auth(a));
  // ARCA escribe "NULL" (texto) cuando el punto de venta no tiene fecha de baja.
  const baja = v => (v && v.toUpperCase() !== 'NULL' ? v : null);
  return todas(etiqueta(r, 'ResultGet') || '', 'PtoVenta').map(p => ({
    numero: Number(texto(p, 'Nro')), tipo: texto(p, 'EmisionTipo'), bloqueado: texto(p, 'Bloqueado') === 'S', baja: baja(texto(p, 'FchBaja'))
  })).filter(p => Number.isInteger(p.numero));
}

/** Datos de un comprobante ya emitido, o null si ARCA no lo tiene. */
async function consultar(ambiente, a, tipo, puntoVenta, numero) {
  const r = await fe(ambiente, 'FECompConsultar', `${auth(a)}<FeCompConsReq><CbteTipo>${tipo}</CbteTipo><CbteNro>${numero}</CbteNro><PtoVta>${puntoVenta}</PtoVta></FeCompConsReq>`);
  const cae = texto(r, 'CodAutorizacion');
  if (!cae) return null;
  return { cae, caeVencimiento: texto(r, 'FchVto'), total: Number(texto(r, 'ImpTotal')), docNro: texto(r, 'DocNro'), resultado: texto(r, 'Resultado') };
}

const num = n => Number(n).toFixed(2);

/**
 * Pide la autorización (CAE) de un comprobante.
 * d: { tipo, puntoVenta, numero, fecha 'AAAAMMDD', docTipo, docNro, condicionIvaReceptor,
 *      total, neto, iva, alicuotaId (o null si no discrimina IVA), asociado: { tipo, puntoVenta, numero, cuit, fecha } }
 */
async function solicitarCAE(ambiente, a, d) {
  const iva = d.alicuotaId ? `<Iva><AlicIva><Id>${d.alicuotaId}</Id><BaseImp>${num(d.neto)}</BaseImp><Importe>${num(d.iva)}</Importe></AlicIva></Iva>` : '';
  const asociado = d.asociado
    ? `<CbtesAsoc><CbteAsoc><Tipo>${d.asociado.tipo}</Tipo><PtoVta>${d.asociado.puntoVenta}</PtoVta><Nro>${d.asociado.numero}</Nro><Cuit>${esc(d.asociado.cuit)}</Cuit><CbteFch>${d.asociado.fecha}</CbteFch></CbteAsoc></CbtesAsoc>`
    : '';
  const interior = `${auth(a)}<FeCAEReq><FeCabReq><CantReg>1</CantReg><PtoVta>${d.puntoVenta}</PtoVta><CbteTipo>${d.tipo}</CbteTipo></FeCabReq>` +
    `<FeDetReq><FECAEDetRequest><Concepto>1</Concepto><DocTipo>${d.docTipo}</DocTipo><DocNro>${esc(d.docNro)}</DocNro>` +
    `<CbteDesde>${d.numero}</CbteDesde><CbteHasta>${d.numero}</CbteHasta><CbteFch>${d.fecha}</CbteFch>` +
    `<ImpTotal>${num(d.total)}</ImpTotal><ImpTotConc>0.00</ImpTotConc><ImpNeto>${num(d.neto)}</ImpNeto><ImpOpEx>0.00</ImpOpEx>` +
    `<ImpTrib>0.00</ImpTrib><ImpIVA>${num(d.iva)}</ImpIVA><MonId>PES</MonId><MonCotiz>1</MonCotiz>` +
    `<CondicionIVAReceptorId>${d.condicionIvaReceptor}</CondicionIVAReceptorId>${asociado}${iva}</FECAEDetRequest></FeDetReq></FeCAEReq>`;
  const r = await fe(ambiente, 'FECAESolicitar', interior);
  const detalle = etiqueta(r, 'FECAEDetResponse') || '';
  const observaciones = todas(etiqueta(detalle, 'Observaciones') || '', 'Obs').map(o => ({ codigo: Number(texto(o, 'Code')), mensaje: texto(o, 'Msg') }));
  const errs = errores(r);
  const resultado = texto(detalle, 'Resultado') || texto(etiqueta(r, 'FeCabResp') || '', 'Resultado');
  const cae = texto(detalle, 'CAE');
  return {
    aprobado: resultado === 'A' && !!cae,
    resultado,
    cae: cae || null,
    caeVencimiento: texto(detalle, 'CAEFchVto') || null,
    observaciones,
    errores: errs,
    motivo: [...errs, ...observaciones].map(x => x.mensaje).filter(Boolean).join(' ')
  };
}

module.exports = {
  URLS, usarTransporte, generarClaveYPedido, leerCertificado, firmarPedidoAcceso, pedirTicket,
  estadoServidores, ultimoAutorizado, puntosDeVenta, consultar, solicitarCAE,
  _xml: { etiqueta, todas, texto, esc }
};
