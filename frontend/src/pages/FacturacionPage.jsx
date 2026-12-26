import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, Download, FileText, ShieldCheck, Upload, XCircle } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Aviso } from '../components/ComercioUI';
import ComprobanteVista from '../components/ComprobanteVista';
import { CONDICIONES, anularComprobante, cargarConfiguracion, documentoCliente, guardarEnCache, verComprobante } from '../services/facturacion';
import '../styles/facturacion.css';

const pesos = n => `$ ${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = f => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '—');

// En qué paso del asistente está el comercio.
const pasoActual = c => {
  if (!c?.cuit) return 1;
  if (!c.tienePedido) return 2;
  if (!c.tieneCertificado) return 3;
  return c.activa ? 5 : 4;
};

export default function FacturacionPage() {
  const { esDueno } = useAuth();
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false);
  const [editando, setEditando] = useState(false);
  const [comprobantes, setComprobantes] = useState([]);
  const [viendo, setViendo] = useState(null);
  const [prueba, setPrueba] = useState(null);

  async function recargar() {
    try {
      const c = await cargarConfiguracion({ forzar: true });
      setConfig(c);
      if (c.tieneCertificado || c.activa) {
        const r = await apiFetch('/facturacion/comprobantes');
        setComprobantes(r.comprobantes || []);
      }
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { recargar(); }, []);

  async function ejecutar(fn) {
    setBusy(true); setError(''); setMensaje('');
    try { await fn(); } catch (e) { setError(e.message); if (e.pasos) setPrueba({ ok: false, pasos: e.pasos }); } finally { setBusy(false); }
  }
  const actualizar = c => { setConfig(c); guardarEnCache(c); };

  if (!config) return <><h1>Factura electrónica</h1><Aviso error={error} /><p className="muted">Cargando…</p></>;
  const paso = editando ? 1 : pasoActual(config);

  return (
    <div className="fe">
      <div className="fe-cabecera">
        <div>
          <h1>Factura electrónica</h1>
          <p className="muted">Facturá tus ventas con ARCA (ex AFIP) desde el mismo sistema. Se configura una sola vez.</p>
        </div>
        {config.activa && (
          <span className={`fe-estado ${config.ambiente === 'homologacion' ? 'fe-estado-prueba' : ''}`}>
            <CheckCircle2 size={18} aria-hidden="true" /> {config.ambiente === 'homologacion' ? 'Activa en modo prueba' : 'Activa'}
          </span>
        )}
      </div>
      <Aviso error={error} mensaje={mensaje} />

      {!esDueno && !config.activa && <p className="fe-caja">La factura electrónica la configura el dueño del comercio.</p>}

      {esDueno && paso < 5 && (
        <>
          <ol className="fe-pasos" aria-label="Pasos para activar">
            {['Tus datos', 'Pedido para ARCA', 'Certificado', 'Probar y activar'].map((t, i) => (
              <li key={t} className={paso > i + 1 ? 'hecho' : paso === i + 1 ? 'actual' : ''}>
                {paso > i + 1 ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}<span>{i + 1}. {t}</span>
              </li>
            ))}
          </ol>
          {paso === 1 && <PasoDatos config={config} busy={busy} onGuardar={body => ejecutar(async () => { const r = await apiFetch('/facturacion/configuracion', { method: 'PUT', body: JSON.stringify(body) }); actualizar(r.config); setEditando(false); setMensaje('Datos guardados.'); })} onCancelar={editando ? () => setEditando(false) : null} />}
          {paso === 2 && <PasoPedido config={config} busy={busy} onEditar={() => setEditando(true)} onGenerar={() => ejecutar(async () => { const r = await apiFetch('/facturacion/configuracion/pedido', { method: 'POST' }); actualizar(r.config); descargar(r.pedido, config.cuit); setMensaje('Se descargó el archivo del pedido. Ahora seguí los pasos en ARCA.'); })} />}
          {paso === 3 && <PasoCertificado config={config} busy={busy} onEditar={() => setEditando(true)}
            onDescargarPedido={() => ejecutar(async () => { const r = await apiFetch('/facturacion/configuracion/pedido', { method: 'POST' }); descargar(r.pedido, config.cuit); })}
            onCargar={body => ejecutar(async () => { const r = await apiFetch('/facturacion/configuracion/certificado', { method: 'POST', body: JSON.stringify(body) }); actualizar(r.config); setPrueba(null); setMensaje(r.mensaje); })} />}
          {paso === 4 && <PasoProbar config={config} busy={busy} prueba={prueba} onEditar={() => setEditando(true)}
            onCambiarCertificado={() => ejecutar(async () => { actualizar({ ...config, tieneCertificado: false, estado: 'esperando_certificado' }); })}
            onProbar={() => ejecutar(async () => { setPrueba(null); const r = await apiFetch('/facturacion/configuracion/probar', { method: 'POST' }); setPrueba(r); actualizar(r.config); })}
            onActivar={() => ejecutar(async () => { const r = await apiFetch('/facturacion/configuracion/activar', { method: 'POST' }); actualizar(r.config); setMensaje('¡Listo! Ya podés facturar desde Ventas.'); })} />}
        </>
      )}

      {paso === 5 && (
        <section className="fe-caja fe-resumen">
          <div>
            <strong>{config.razonSocial}</strong>
            <span>CUIT {config.cuit} · {CONDICIONES[config.condicionIva]} · Punto de venta {config.puntoVenta}</span>
            <span>Emitís Factura {config.condicionIva === 'monotributo' ? 'C' : 'A y B'}. Certificado vence el {fecha(config.certificadoVence)}.</span>
          </div>
          {esDueno && (
            <div className="fe-botones">
              <button type="button" className="cv-btn" onClick={() => setEditando(true)}>Cambiar datos</button>
              <button type="button" className="cv-btn" disabled={busy} onClick={() => { if (window.confirm('¿Desactivar la factura electrónica? No se borra nada; se puede volver a activar.')) ejecutar(async () => { const r = await apiFetch('/facturacion/configuracion/desactivar', { method: 'POST' }); actualizar(r.config); setMensaje('Factura electrónica desactivada.'); }); }}>Desactivar</button>
            </div>
          )}
          <p className="fe-ayuda">Para facturar: en <b>Ventas</b>, después de cobrar tocá <b>Facturar</b>. También desde el <b>Historial</b>, abriendo cualquier venta.</p>
        </section>
      )}

      {comprobantes.length > 0 && (
        <section className="fe-caja">
          <h2>Comprobantes emitidos</h2>
          <div className="fe-tabla-caja">
            <table className="fe-tabla">
              <thead><tr><th>Fecha</th><th>Comprobante</th><th>Cliente</th><th>Total</th><th>CAE</th><th><span className="fe-oculto">Ver</span></th></tr></thead>
              <tbody>
                {comprobantes.map(c => (
                  <tr key={c.id} className={c.anulada ? 'fe-anulada' : ''}>
                    <td>{fecha(c.fecha)}</td>
                    <td><b>{c.nombre}</b> {c.numero}{c.anulada && <small> · anulada</small>}{c.ambiente === 'homologacion' && <small> · prueba</small>}</td>
                    <td>{c.receptorNombre || documentoCliente(c.docTipo, c.docNro)}</td>
                    <td>{c.esNotaCredito ? '−' : ''}{pesos(c.importeTotal)}</td>
                    <td><small>{c.cae}</small></td>
                    <td><button type="button" className="cv-btn cv-btn-chico" onClick={async () => setViendo(await verComprobante(c.id))}>Ver</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {viendo && (
        <ComprobanteVista
          comprobante={viendo}
          onCerrar={() => setViendo(null)}
          anulando={busy}
          onAnular={esDueno ? () => {
            if (!window.confirm(`¿Anular la ${viendo.nombre} ${viendo.numero}? Se hace una nota de crédito por ${pesos(viendo.importeTotal)}.`)) return;
            ejecutar(async () => { const r = await anularComprobante(viendo.id); setMensaje(r.mensaje); setViendo(await verComprobante(viendo.id)); await recargar(); });
          } : null}
        />
      )}
    </div>
  );
}

function descargar(texto, cuit) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'application/pkcs10' }));
  const a = document.createElement('a');
  a.href = url; a.download = `pedido-certificado-${cuit}.csr`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function PasoDatos({ config, busy, onGuardar, onCancelar }) {
  const [f, setF] = useState({
    cuit: config.cuit || '', razonSocial: config.razonSocial || '', condicionIva: config.condicionIva || 'monotributo',
    domicilio: config.domicilio || '', ingresosBrutos: config.ingresosBrutos || '', inicioActividades: config.inicioActividades || '',
    alicuotaIva: config.alicuotaIva ?? 21, ambiente: config.ambiente || 'produccion'
  });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return (
    <form className="fe-caja fe-form" onSubmit={e => { e.preventDefault(); onGuardar(f); }}>
      <h2>1. Tus datos fiscales</h2>
      <p className="fe-ayuda">Tal como figuran en ARCA. Salen impresos en cada factura.</p>
      <div className="fe-grilla">
        <label>CUIT<input inputMode="numeric" value={f.cuit} onChange={e => set('cuit', e.target.value)} placeholder="20-12345678-9" required /></label>
        <label>Nombre o razón social<input value={f.razonSocial} onChange={e => set('razonSocial', e.target.value)} maxLength={150} required /></label>
        <label>Condición frente al IVA
          <select value={f.condicionIva} onChange={e => set('condicionIva', e.target.value)}>
            <option value="monotributo">Monotributista (Factura C)</option>
            <option value="responsable_inscripto">Responsable inscripto (Factura A y B)</option>
          </select>
        </label>
        {f.condicionIva === 'responsable_inscripto' && (
          <label>IVA de tus productos
            <select value={f.alicuotaIva} onChange={e => set('alicuotaIva', e.target.value)}>
              <option value="21">21 %</option><option value="10.5">10,5 %</option><option value="27">27 %</option><option value="5">5 %</option><option value="2.5">2,5 %</option><option value="0">0 %</option>
            </select>
          </label>
        )}
        <label>Domicilio comercial<input value={f.domicilio} onChange={e => set('domicilio', e.target.value)} maxLength={200} /></label>
        <label>Ingresos brutos (opcional)<input value={f.ingresosBrutos} onChange={e => set('ingresosBrutos', e.target.value)} maxLength={40} /></label>
        <label>Inicio de actividades (opcional)<input type="date" value={f.inicioActividades || ''} onChange={e => set('inicioActividades', e.target.value)} /></label>
      </div>
      <details className="fe-avanzado">
        <summary>Opciones avanzadas</summary>
        <label className="fe-check"><input type="checkbox" checked={f.ambiente === 'homologacion'} onChange={e => set('ambiente', e.target.checked ? 'homologacion' : 'produccion')} />
          Usar el modo prueba de ARCA (homologación): las facturas no tienen validez. Requiere un certificado de prueba.</label>
      </details>
      <div className="fe-botones">
        {onCancelar && <button type="button" className="cv-btn" onClick={onCancelar}>Cancelar</button>}
        <button type="submit" className="cv-btn cv-btn-primario" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y seguir'}</button>
      </div>
    </form>
  );
}

function PasoPedido({ config, busy, onGenerar, onEditar }) {
  return (
    <section className="fe-caja">
      <h2>2. Generar el pedido para ARCA</h2>
      <p>El sistema arma un archivo (<b>pedido de certificado</b>) con tus datos. Lo vas a subir en ARCA para que te den el certificado que permite facturar desde acá.</p>
      <p className="fe-ayuda"><ShieldCheck size={16} aria-hidden="true" /> La clave secreta queda guardada cifrada en el sistema y nunca sale de acá.</p>
      <div className="fe-botones">
        <button type="button" className="cv-btn" onClick={onEditar}>Cambiar datos</button>
        <button type="button" className="cv-btn cv-btn-primario" onClick={onGenerar} disabled={busy}><Download size={17} aria-hidden="true" /> {busy ? 'Generando…' : 'Generar y descargar el pedido'}</button>
      </div>
      <small className="muted">CUIT {config.cuit} · {config.razonSocial}</small>
    </section>
  );
}

function PasoCertificado({ config, busy, onCargar, onDescargarPedido, onEditar }) {
  const [certificado, setCertificado] = useState('');
  const [nombreArchivo, setNombreArchivo] = useState('');
  const [puntoVenta, setPuntoVenta] = useState(config.puntoVenta || '');
  const leer = async e => {
    const archivo = e.target.files?.[0];
    if (!archivo) return;
    if (archivo.size > 20000) return;
    setCertificado(await archivo.text());
    setNombreArchivo(archivo.name);
  };
  return (
    <section className="fe-caja">
      <h2>3. Hacer el trámite en ARCA y subir el certificado</h2>
      <p>Entrá a <a href="https://www.arca.gob.ar" target="_blank" rel="noreferrer">arca.gob.ar</a> con tu CUIT y clave fiscal (nivel 3) y hacé esto <b>una sola vez</b>:</p>
      <ol className="fe-instrucciones">
        <li><b>Certificado:</b> en <i>Administración de Certificados Digitales</i> (si no aparece, agregalo desde <i>Administrador de Relaciones de Clave Fiscal → Adherir servicio</i>), tocá <i>Agregar alias</i>, poné <b>cuentaclara</b>, subí el archivo del pedido y descargá el certificado (.crt).</li>
        <li><b>Permiso:</b> en <i>Administrador de Relaciones de Clave Fiscal → Nueva relación</i>, buscá <b>Facturación Electrónica</b> (web services) y elegí como representante el certificado <b>cuentaclara</b>.</li>
        <li><b>Punto de venta:</b> en <i>Administración de puntos de venta y domicilios</i>, agregá uno nuevo del tipo <b>"Web Services"</b> (Factura electrónica - Monotributo - Web Services, o RECE para aplicativo y web services) y anotá el número.</li>
      </ol>
      <p className="fe-ayuda">Los nombres de los menús de ARCA pueden cambiar un poco. Si te trabás, tu contador lo hace en 5 minutos con estos mismos pasos.</p>
      <button type="button" className="cv-btn cv-btn-chico" onClick={onDescargarPedido} disabled={busy}><Download size={15} aria-hidden="true" /> Volver a descargar el pedido</button>

      <form className="fe-form" onSubmit={e => { e.preventDefault(); onCargar({ certificado, puntoVenta: Number(puntoVenta) }); }}>
        <div className="fe-grilla">
          <label>Certificado que descargaste de ARCA (.crt)
            <span className="fe-archivo"><Upload size={16} aria-hidden="true" />{nombreArchivo || 'Elegir archivo'}<input type="file" accept=".crt,.pem,.cer,application/x-x509-ca-cert" onChange={leer} required={!certificado} /></span>
          </label>
          <label>Número de punto de venta<input inputMode="numeric" value={puntoVenta} onChange={e => setPuntoVenta(e.target.value.replace(/\D/g, ''))} placeholder="Ej.: 2" required /></label>
        </div>
        <div className="fe-botones">
          <button type="button" className="cv-btn" onClick={onEditar}>Cambiar datos</button>
          <button type="submit" className="cv-btn cv-btn-primario" disabled={busy || !certificado || !puntoVenta}>{busy ? 'Revisando…' : 'Cargar certificado'}</button>
        </div>
      </form>
    </section>
  );
}

function PasoProbar({ config, busy, prueba, onProbar, onActivar, onEditar, onCambiarCertificado }) {
  return (
    <section className="fe-caja">
      <h2>4. Probar la conexión con ARCA</h2>
      <p>Comprobamos que ARCA acepta tu certificado y tu punto de venta <b>{config.puntoVenta}</b>. No se emite ninguna factura.</p>
      {prueba?.pasos && (
        <ul className="fe-checks">
          {prueba.pasos.map(p => <li key={p.paso} className={p.ok ? 'ok' : 'mal'}>{p.ok ? <CheckCircle2 size={18} aria-hidden="true" /> : <XCircle size={18} aria-hidden="true" />}{p.paso}</li>)}
        </ul>
      )}
      <div className="fe-botones">
        <button type="button" className="cv-btn" onClick={onEditar}>Cambiar datos</button>
        <button type="button" className="cv-btn" onClick={onCambiarCertificado}>Cambiar certificado o punto de venta</button>
        <button type="button" className="cv-btn" onClick={onProbar} disabled={busy}><FileText size={16} aria-hidden="true" /> {busy && !prueba ? 'Probando…' : 'Probar conexión'}</button>
        <button type="button" className="cv-btn cv-btn-primario" onClick={onActivar} disabled={busy || !prueba?.ok}>Activar factura electrónica</button>
      </div>
    </section>
  );
}
