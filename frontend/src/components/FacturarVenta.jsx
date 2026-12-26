import React, { useState } from 'react';
import { FileText, X } from 'lucide-react';
import { CONDICIONES_CLIENTE, anularComprobante, facturar, verComprobante } from '../services/facturacion';
import ComprobanteVista from './ComprobanteVista';
import '../styles/facturacion.css';

const pesos = n => `$ ${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Facturar una venta: el caso común es un toque ("Consumidor final").
 * Con DNI o CUIT se piden los datos del cliente. Al terminar muestra la factura para imprimir o mandar.
 */
export default function FacturarVenta({ venta, config, esDueno = false, onCerrar, onFacturada }) {
  const [tipo, setTipo] = useState('consumidor_final');
  const [numero, setNumero] = useState('');
  const [nombre, setNombre] = useState('');
  const [domicilio, setDomicilio] = useState('');
  const [condicion, setCondicion] = useState('responsable_inscripto');
  const [enviando, setEnviando] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [error, setError] = useState('');
  const [comprobante, setComprobante] = useState(null);

  const monotributo = config?.condicionIva === 'monotributo';
  const letra = monotributo ? 'C' : tipo === 'cuit' && ['responsable_inscripto', 'monotributo'].includes(condicion) ? 'A' : 'B';

  async function emitir(e) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true); setError('');
    try {
      const receptor = tipo === 'consumidor_final' ? { tipo } : { tipo, numero, nombre, domicilio, condicionIva: condicion };
      const r = await facturar(venta.id, receptor);
      setComprobante(r.comprobante);
      onFacturada?.(r.comprobante);
    } catch (err) {
      setError(err.message || 'No se pudo emitir la factura.');
    } finally {
      setEnviando(false);
    }
  }

  async function anular() {
    if (!comprobante || !window.confirm(`¿Anular la ${comprobante.nombre} ${comprobante.numero}? Se hace una nota de crédito por ${pesos(comprobante.importeTotal)}.`)) return;
    setAnulando(true); setError('');
    try {
      await anularComprobante(comprobante.id);
      setComprobante(await verComprobante(comprobante.id));
      onFacturada?.(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setAnulando(false);
    }
  }

  if (comprobante) {
    return (
      <>
        {error && <p className="fv-error-flotante" role="alert">{error}</p>}
        <ComprobanteVista comprobante={comprobante} onCerrar={onCerrar} onAnular={esDueno ? anular : null} anulando={anulando} />
      </>
    );
  }

  return (
    <div className="cv-fondo" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !enviando) onCerrar?.(); }}>
      <form className="fv-caja" role="dialog" aria-modal="true" aria-label="Facturar venta" onSubmit={emitir}>
        <header className="fv-cabecera">
          <h2><FileText size={20} aria-hidden="true" /> Factura {letra}</h2>
          <button type="button" className="cv-btn cv-btn-icono" aria-label="Cerrar" onClick={onCerrar} disabled={enviando}><X size={18} aria-hidden="true" /></button>
        </header>
        <p className="fv-total">Venta #{venta.id} · <strong>{pesos(venta.total)}</strong></p>
        {config?.ambiente === 'homologacion' && <p className="fv-prueba">Modo prueba de ARCA: la factura no tiene validez fiscal.</p>}

        <fieldset className="fv-tipos">
          <legend>¿A quién?</legend>
          {[['consumidor_final', 'Consumidor final'], ['dni', 'Con DNI'], ['cuit', 'Con CUIT']].map(([id, texto]) => (
            <label key={id} className={tipo === id ? 'activo' : ''}>
              <input type="radio" name="tipo-cliente" value={id} checked={tipo === id} onChange={() => setTipo(id)} />
              {texto}
            </label>
          ))}
        </fieldset>

        {tipo !== 'consumidor_final' && (
          <div className="fv-campos">
            <label>{tipo === 'cuit' ? 'CUIT del cliente' : 'DNI'}
              <input inputMode="numeric" autoFocus value={numero} onChange={e => setNumero(e.target.value)} placeholder={tipo === 'cuit' ? '20-12345678-9' : '30111222'} required />
            </label>
            <label>{tipo === 'cuit' ? 'Nombre o razón social' : 'Nombre (opcional)'}
              <input value={nombre} onChange={e => setNombre(e.target.value)} maxLength={150} required={tipo === 'cuit'} />
            </label>
            {tipo === 'cuit' && (
              <label>Condición frente al IVA
                <select value={condicion} onChange={e => setCondicion(e.target.value)}>
                  {CONDICIONES_CLIENTE.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </label>
            )}
            <label>Domicilio (opcional)
              <input value={domicilio} onChange={e => setDomicilio(e.target.value)} maxLength={200} />
            </label>
          </div>
        )}

        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="cv-btn cv-btn-primario fv-emitir" disabled={enviando}>
          {enviando ? 'Pidiendo autorización a ARCA…' : `Emitir Factura ${letra}`}
        </button>
      </form>
    </div>
  );
}
