import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { MessageCircle, Printer, RotateCcw, X } from 'lucide-react';
import { CONDICIONES, condicionCliente, documentoCliente } from '../services/facturacion';
import '../styles/facturacion.css';

const pesos = n => `$ ${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = f => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '—');
const cantidad = n => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });

/**
 * Factura o nota de crédito lista para ver, imprimir o compartir.
 * onAnular: si se pasa (y la factura no está anulada), muestra "Anular con nota de crédito".
 */
export default function ComprobanteVista({ comprobante: c, onCerrar, onAnular, anulando = false }) {
  const [qr, setQr] = useState('');
  useEffect(() => {
    let vivo = true;
    if (c?.qr) QRCode.toDataURL(c.qr, { margin: 1, width: 220 }).then(u => { if (vivo) setQr(u); }).catch(() => {});
    return () => { vivo = false; };
  }, [c?.qr]);
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onCerrar?.(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onCerrar]);
  if (!c) return null;

  const emisor = c.emisor || {};
  const discrimina = c.letra === 'A';
  const prueba = c.ambiente === 'homologacion';
  const textoWhatsApp = encodeURIComponent(
    `${emisor.razonSocial || ''}\n${c.nombre} ${c.numero} del ${fecha(c.fecha)}\nTotal: ${pesos(c.importeTotal)}\nCAE ${c.cae}\nVerificala en ARCA: ${c.qr}`
  );

  return (
    <div className="cv-fondo" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onCerrar?.(); }}>
      <div className="cv-caja" role="dialog" aria-modal="true" aria-label={`${c.nombre} ${c.numero}`}>
        <div className="cv-acciones no-imprimir">
          <button type="button" className="cv-btn cv-btn-primario" onClick={() => window.print()}><Printer size={17} aria-hidden="true" /> Imprimir</button>
          <a className="cv-btn" href={`https://wa.me/?text=${textoWhatsApp}`} target="_blank" rel="noreferrer"><MessageCircle size={17} aria-hidden="true" /> WhatsApp</a>
          {onAnular && !c.esNotaCredito && !c.anulada && c.estado === 'autorizado' && (
            <button type="button" className="cv-btn cv-btn-peligro" onClick={onAnular} disabled={anulando}>
              <RotateCcw size={16} aria-hidden="true" /> {anulando ? 'Anulando…' : 'Anular con nota de crédito'}
            </button>
          )}
          <button type="button" className="cv-btn cv-btn-icono" aria-label="Cerrar" onClick={onCerrar}><X size={18} aria-hidden="true" /></button>
        </div>

        <article className="cv-hoja">
          {prueba && <p className="cv-prueba">MODO PRUEBA DE ARCA · SIN VALIDEZ FISCAL</p>}
          {c.anulada && <p className="cv-anulada">ANULADA CON NOTA DE CRÉDITO</p>}
          <header className="cv-cabecera">
            <div className="cv-emisor">
              <strong>{emisor.razonSocial}</strong>
              {emisor.domicilio && <span>{emisor.domicilio}</span>}
              <span>{CONDICIONES[emisor.condicionIva] || ''}</span>
            </div>
            <div className="cv-letra" aria-label={`Letra ${c.letra}`}>
              <b>{c.letra}</b>
              <small>Cód. {String(c.tipo).padStart(3, '0')}</small>
            </div>
            <div className="cv-datos">
              <strong>{c.nombre.toUpperCase()}</strong>
              <span>N.º {c.numero}</span>
              <span>Fecha: {fecha(c.fecha)}</span>
              <span>CUIT: {emisor.cuit}</span>
              {emisor.ingresosBrutos && <span>IIBB: {emisor.ingresosBrutos}</span>}
              {emisor.inicioActividades && <span>Inicio de actividades: {fecha(emisor.inicioActividades)}</span>}
            </div>
          </header>

          <section className="cv-cliente">
            <span><b>Cliente:</b> {c.receptorNombre || 'Consumidor final'}</span>
            {c.docTipo !== 99 && <span><b>{documentoCliente(c.docTipo, c.docNro)}</b> · {condicionCliente(c.receptorCondicionIva)}</span>}
            {c.receptorDomicilio && <span><b>Domicilio:</b> {c.receptorDomicilio}</span>}
            {c.asociado && <span><b>Anula:</b> {c.asociado.nombre} {c.asociado.numero}</span>}
          </section>

          <table className="cv-items">
            <thead><tr><th>Cant.</th><th>Descripción</th><th>P. unitario</th><th>Importe</th></tr></thead>
            <tbody>
              {(c.items || []).map((it, i) => (
                <tr key={i}>
                  <td>{cantidad(it.cantidad)}</td>
                  <td>{it.descripcion}</td>
                  <td>{pesos(it.precioUnitario)}</td>
                  <td>{pesos(it.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="cv-totales">
            {discrimina && <div><dt>Importe neto gravado</dt><dd>{pesos(c.importeNeto)}</dd></div>}
            {discrimina && <div><dt>IVA {Number(c.alicuotaIva).toLocaleString('es-AR')} %</dt><dd>{pesos(c.importeIva)}</dd></div>}
            <div className="cv-total"><dt>Total</dt><dd>{pesos(c.importeTotal)}</dd></div>
          </dl>
          {c.letra === 'B' && c.importeIva > 0 && (
            <p className="cv-ley">Régimen de Transparencia Fiscal al Consumidor (Ley 27.743): IVA contenido {pesos(c.importeIva)}.</p>
          )}

          <footer className="cv-pie">
            {qr ? <img src={qr} alt="Código QR de ARCA para verificar el comprobante" /> : <span className="cv-qr-vacio" />}
            <div>
              <strong>Comprobante autorizado por ARCA</strong>
              <span>CAE N.º {c.cae}</span>
              <span>Vencimiento del CAE: {fecha(c.caeVencimiento)}</span>
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
}
