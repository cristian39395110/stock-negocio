import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, Loader2, QrCode, RefreshCw, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { money } from './ComercioUI';
import { cargarQR, marcarTransferenciaUsada, transferenciasUsadas } from '../services/cobros';

const ESPERA_TRANSFERENCIA_MS = 4000;
const ESPERA_QR_MS = 3000;

/**
 * Ventana de cobro antes de registrar la venta.
 *  tipo "transferencia": muestra monto y alias; con Mercado Pago vinculado detecta sola la transferencia.
 *  tipo "mercado_pago":  genera un QR de Mercado Pago con el monto y avisa cuando se paga.
 * Siempre se puede confirmar a mano o cancelar. onAprobado registra la venta.
 */
export default function CobroVenta({ tipo, monto, datos = {}, mp = {}, online = true, esDueno = false, onAprobado, onCancelar }) {
  const [estado, setEstado] = useState('esperando'); // esperando | aprobado | vencido | error
  const [mensaje, setMensaje] = useState('');
  const [qr, setQr] = useState(null); // { id, imagen }
  const [copiado, setCopiado] = useState('');
  const [intento, setIntento] = useState(0);
  const cerrado = useRef(false);
  const aprobadoRef = useRef(false);
  const desde = useRef(new Date().toISOString());
  const automatico = online && mp.vinculado;

  function aprobar(texto) {
    if (aprobadoRef.current) return;
    aprobadoRef.current = true;
    setEstado('aprobado');
    setMensaje(texto);
    setTimeout(() => { if (!cerrado.current) onAprobado(); }, 1300);
  }

  // Transferencia: consulta la cuenta de Mercado Pago hasta que llegue el monto exacto.
  useEffect(() => {
    if (tipo !== 'transferencia' || !automatico) return undefined;
    let activo = true;
    let reloj;
    async function revisar() {
      try {
        const q = new URLSearchParams({ monto: String(monto), desde: desde.current, excluir: transferenciasUsadas().join(',') });
        const r = await apiFetch(`/cobros-mp/transferencias?${q}`);
        if (!activo) return;
        if (r.llego) {
          marcarTransferenciaUsada(r.id);
          aprobar(`Llegó la transferencia de ${money(r.monto)}${r.pagador ? ` de ${r.pagador}` : ''}.`);
          return;
        }
        setMensaje('');
      } catch (e) {
        if (activo) setMensaje(`No se pudo consultar Mercado Pago (${e.message}). Si te llegó, confirmalo a mano.`);
      }
      if (activo) reloj = setTimeout(revisar, ESPERA_TRANSFERENCIA_MS);
    }
    reloj = setTimeout(revisar, 1500);
    return () => { activo = false; clearTimeout(reloj); };
  }, [tipo, automatico, monto]);

  // QR de Mercado Pago: se crea el cobro y se consulta su estado.
  useEffect(() => {
    if (tipo !== 'mercado_pago' || !automatico) return undefined;
    let activo = true;
    let reloj;
    let cobroId = null;
    setEstado('esperando');
    setQr(null);
    setMensaje('');
    (async () => {
      try {
        const { cobro } = await apiFetch('/cobros-mp/cobros', { method: 'POST', body: JSON.stringify({ monto }) });
        cobroId = cobro.id;
        const QR = await cargarQR();
        const imagen = await QR.toDataURL(cobro.qrData, { width: 320, margin: 1 });
        if (!activo) return;
        setQr({ id: cobro.id, imagen });
        const revisar = async () => {
          try {
            const r = await apiFetch(`/cobros-mp/cobros/${encodeURIComponent(cobroId)}`);
            if (!activo) return;
            if (r.cobro.estado === 'aprobado') { aprobar(`Pago aprobado: ${money(monto)}.`); return; }
            if (r.cobro.estado === 'vencido') { setEstado('vencido'); setMensaje('El QR venció sin pago.'); return; }
            if (['cancelado', 'rechazado', 'devuelto'].includes(r.cobro.estado)) { setEstado('error'); setMensaje(`El cobro quedó ${r.cobro.estado}.`); return; }
          } catch { /* se reintenta */ }
          if (activo) reloj = setTimeout(revisar, ESPERA_QR_MS);
        };
        reloj = setTimeout(revisar, ESPERA_QR_MS);
      } catch (e) {
        if (activo) { setEstado('error'); setMensaje(e.message); }
      }
    })();
    return () => {
      activo = false;
      clearTimeout(reloj);
      // Si se cierra sin pagar, el QR se anula para que nadie pague una venta que no se registró.
      if (cobroId && !aprobadoRef.current) apiFetch(`/cobros-mp/cobros/${encodeURIComponent(cobroId)}/cancelar`, { method: 'POST' }).catch(() => {});
    };
  }, [tipo, automatico, monto, intento]);

  // Se reabre al montar: en desarrollo React monta, desmonta y vuelve a montar cada componente.
  useEffect(() => {
    cerrado.current = false;
    return () => { cerrado.current = true; };
  }, []);

  function cancelar() {
    if (estado === 'aprobado') return;
    cerrado.current = true;
    onCancelar();
  }

  function confirmarAMano() {
    if (aprobadoRef.current) return;
    aprobadoRef.current = true;
    onAprobado();
  }

  async function copiar(texto, que) {
    try { await navigator.clipboard.writeText(texto); setCopiado(que); setTimeout(() => setCopiado(''), 1500); } catch { /* sin portapapeles */ }
  }

  const tieneDatos = !!(datos.alias || datos.cbu);
  const titulo = tipo === 'mercado_pago' ? 'Cobro con QR de Mercado Pago' : 'Cobro por transferencia';

  return (
    <div className="cv-fondo" role="dialog" aria-modal="true" aria-label={titulo} onKeyDown={e => { if (e.key === 'Escape') cancelar(); }}>
      <div className={`cv-panel${estado === 'aprobado' ? ' cv-aprobado' : ''}`}>
        <header>
          <strong>{titulo}</strong>
          <button type="button" className="cv-cerrar" aria-label="Cancelar cobro" onClick={cancelar} disabled={estado === 'aprobado'}><X size={20} /></button>
        </header>

        <div className="cv-monto">
          <span>Total a cobrar</span>
          <b>{money(monto)}</b>
        </div>

        {estado === 'aprobado' ? (
          <div className="cv-ok" role="status">
            <CheckCircle2 size={56} />
            <strong>¡Pago recibido!</strong>
            <span>{mensaje}</span>
          </div>
        ) : tipo === 'mercado_pago' && automatico ? (
          <div className="cv-qr">
            {qr ? <img src={qr.imagen} alt="Código QR para pagar con Mercado Pago" /> : estado === 'esperando' && <span className="cv-cargando"><Loader2 className="cv-gira" size={28} /> Generando QR…</span>}
            {qr && estado === 'esperando' && <p>El cliente escanea este QR con Mercado Pago o la app de su banco.</p>}
            {estado === 'vencido' && (
              <button type="button" className="btn btn-secondary" onClick={() => setIntento(n => n + 1)}><RefreshCw size={16} /> Generar otro QR</button>
            )}
          </div>
        ) : tipo === 'mercado_pago' ? (
          <p className="cv-aviso">
            {online ? 'Mercado Pago no está vinculado: cobrá con tu QR de siempre y confirmá cuando te llegue.' : 'Sin internet no se puede generar el QR: cobrá con tu QR de siempre y confirmá cuando te llegue.'}
            {esDueno && online && <> <Link to="/cobros">Vincular Mercado Pago</Link></>}
          </p>
        ) : (
          <div className="cv-datos">
            {tieneDatos ? (
              <>
                <p>Pedile al cliente que transfiera <b>{money(monto)}</b> a:</p>
                {datos.alias && (
                  <div className="cv-alias">
                    <small>Alias</small>
                    <b>{datos.alias}</b>
                    <button type="button" className="btn btn-secondary" onClick={() => copiar(datos.alias, 'alias')}><Copy size={15} /> {copiado === 'alias' ? 'Copiado' : 'Copiar'}</button>
                  </div>
                )}
                {datos.cbu && (
                  <div className="cv-linea">
                    <small>CVU / CBU</small><span>{datos.cbu}</span>
                    <button type="button" className="cv-copiar" onClick={() => copiar(datos.cbu, 'cbu')}>{copiado === 'cbu' ? 'Copiado' : 'Copiar'}</button>
                  </div>
                )}
                {(datos.titular || datos.banco) && <div className="cv-linea"><small>Titular</small><span>{[datos.titular, datos.banco].filter(Boolean).join(' · ')}</span></div>}
              </>
            ) : (
              <p className="cv-aviso">
                Todavía no cargaste tu alias para mostrarle al cliente.
                {esDueno ? <> <Link to="/cobros">Cargalo acá</Link> (una sola vez).</> : ' Pedile al dueño que lo cargue en "Cobros".'}
              </p>
            )}
          </div>
        )}

        {estado !== 'aprobado' && (
          <>
            {(tipo === 'transferencia' && automatico) && !mensaje && (
              <p className="cv-esperando"><Loader2 className="cv-gira" size={16} /> Esperando la transferencia… se detecta sola.</p>
            )}
            {(tipo === 'mercado_pago' && automatico && qr && estado === 'esperando') && (
              <p className="cv-esperando"><QrCode size={16} /> Esperando el pago… avisa solo.</p>
            )}
            {mensaje && <p className={estado === 'error' ? 'cv-error' : 'cv-nota'} role="status">{mensaje}</p>}
            <div className="cv-acciones">
              <button type="button" className="btn btn-secondary" onClick={cancelar}>Cancelar</button>
              <button type="button" className="cv-me-llego" onClick={confirmarAMano} autoFocus={!automatico}>
                <CheckCircle2 size={18} /> {tipo === 'mercado_pago' ? 'Ya me pagó' : 'Me llegó la transferencia'}
              </button>
            </div>
            {automatico && <small className="cv-ayuda">Si ya ves el pago en tu celular y el sistema no lo detectó, confirmalo a mano.</small>}
          </>
        )}
      </div>
    </div>
  );
}
