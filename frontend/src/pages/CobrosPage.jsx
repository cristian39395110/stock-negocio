import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Landmark, Loader2, QrCode, RefreshCw, Smartphone, Unlink, Wallet } from 'lucide-react';
import { apiFetch } from '../services/api';
import { cargarQR, datosTransferencia, estadoMercadoPago, guardarDatosTransferencia } from '../services/cobros';
import { Aviso } from '../components/ComercioUI';
import '../styles/comercio.css';
import '../styles/cobros.css';

const PROVINCIAS = ['Buenos Aires', 'Capital Federal', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'];

/** Cobros del comercio: alias para transferencias y vinculación de Mercado Pago escaneando un QR. */
export default function CobrosPage() {
  const [datos, setDatos] = useState({ alias: '', cbu: '', titular: '', banco: '' });
  const [mp, setMp] = useState(null);
  const [vinculo, setVinculo] = useState(null); // { id, imagen, url, vence }
  const [direccion, setDireccion] = useState({ calle: '', numero: '', ciudad: '', provincia: '', referencia: '' });
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sondeo = useRef(null);
  // Ciudades que acepta Mercado Pago para la provincia elegida (null = cargando o sin listado).
  const [ciudades, setCiudades] = useState(null);

  useEffect(() => {
    const provincia = direccion.provincia;
    if (!provincia || !mp?.vinculado) { setCiudades(null); return undefined; }
    let vigente = true;
    setCiudades(null);
    apiFetch(`/cobros-mp/ciudades?provincia=${encodeURIComponent(provincia)}`)
      .then(r => {
        if (!vigente) return;
        const lista = r.disponible ? r.ciudades : [];
        setCiudades(lista);
        // Si lo escrito coincide con una ciudad oficial (sin importar mayúsculas ni tildes), se elige esa.
        const simple = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
        setDireccion(x => {
          const igual = lista.find(c => simple(c) === simple(x.ciudad));
          return igual && igual !== x.ciudad ? { ...x, ciudad: igual } : x;
        });
      })
      .catch(() => { if (vigente) setCiudades([]); });
    return () => { vigente = false; };
  }, [direccion.provincia, mp?.vinculado]);

  async function recargar() {
    const [d, e] = await Promise.all([datosTransferencia(), estadoMercadoPago()]);
    setDatos(d);
    setMp(e);
    if (e.direccion) setDireccion(x => ({ ...x, ...e.direccion }));
  }
  useEffect(() => { recargar(); return () => clearTimeout(sondeo.current); }, []);

  async function accion(fn) {
    if (busy) return;
    setBusy(true); setError(''); setMensaje('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const guardarTransferencia = e => { e.preventDefault(); accion(async () => { const r = await guardarDatosTransferencia(datos); setDatos(r.datos); setMensaje(r.mensaje); }); };

  // Vincular: QR con un enlace que el celular abre para autorizar en Mercado Pago.
  function vincular() {
    accion(async () => {
      const r = await apiFetch('/cobros-mp/vinculos', { method: 'POST' });
      const QR = await cargarQR();
      setVinculo({ ...r, imagen: await QR.toDataURL(r.url, { width: 280, margin: 1 }), estado: 'pendiente' });
      const revisar = async () => {
        try {
          const s = await apiFetch(`/cobros-mp/vinculos/${encodeURIComponent(r.id)}`);
          if (s.estado === 'conectado') { setVinculo(null); setMensaje(`¡Mercado Pago vinculado! Cuenta: ${s.mensaje}`); await recargar(); return; }
          if (s.estado === 'error') { setVinculo(v => v && { ...v, estado: 'error', mensaje: s.mensaje }); return; }
          if (s.estado === 'vencido') { setVinculo(v => v && { ...v, estado: 'vencido' }); return; }
        } catch { /* se reintenta */ }
        sondeo.current = setTimeout(revisar, 2000);
      };
      clearTimeout(sondeo.current);
      sondeo.current = setTimeout(revisar, 2000);
    });
  }

  const guardarDireccion = e => {
    e.preventDefault();
    accion(async () => { const r = await apiFetch('/cobros-mp/direccion', { method: 'PUT', body: JSON.stringify(direccion) }); setMp(r); setMensaje(r.mensaje); });
  };

  const desvincular = () => {
    if (!window.confirm('¿Desvincular Mercado Pago? Ya no se van a detectar los pagos solos hasta que lo vuelvas a vincular.')) return;
    accion(async () => { const r = await apiFetch('/cobros-mp/cuenta', { method: 'DELETE' }); setMensaje(r.mensaje); await recargar(); });
  };

  const campo = (obj, set) => (nombre, etiqueta, extra = {}) => (
    <label>{etiqueta}<input value={obj[nombre] || ''} onChange={e => set(x => ({ ...x, [nombre]: e.target.value }))} {...extra} /></label>
  );
  const cTransf = campo(datos, setDatos);
  const cDir = campo(direccion, setDireccion);

  return (
    <div className="cobros">
      <header className="cobros-cabecera">
        <h1><Wallet size={26} /> Cobros</h1>
        <p>Cómo te pagan tus clientes en la caja.</p>
      </header>
      <Aviso error={error} mensaje={mensaje} />

      <section className="panel cobros-bloque">
        <h2><Landmark size={20} /> Transferencia (sin comisión)</h2>
        <p className="muted">Al cobrar por transferencia, la caja le muestra al cliente el monto y estos datos.</p>
        <form className="cobros-form" onSubmit={guardarTransferencia}>
          {cTransf('alias', 'Alias', { placeholder: 'mi.negocio.mp', maxLength: 20, autoComplete: 'off' })}
          {cTransf('cbu', 'CVU o CBU (opcional)', { inputMode: 'numeric', maxLength: 26, placeholder: '22 números' })}
          {cTransf('titular', 'Titular (opcional)', { maxLength: 120 })}
          {cTransf('banco', 'Banco o billetera (opcional)', { maxLength: 60, placeholder: 'Mercado Pago, Banco Nación…' })}
          <button className="btn btn-primary" disabled={busy}>Guardar datos</button>
        </form>
      </section>

      <section className="panel cobros-bloque">
        <h2><Smartphone size={20} /> Mercado Pago: que el sistema te avise cuando te pagan</h2>
        <ul className="cobros-beneficios">
          <li><b>Transferencias:</b> la caja detecta sola cuando llega la plata a tu Mercado Pago. Sin comisión.</li>
          <li><b>QR con el monto:</b> el cliente escanea y paga; la caja avisa "¡Pago recibido!". Mercado Pago cobra su comisión.</li>
        </ul>

        {!mp ? <p className="muted"><Loader2 className="cv-gira" size={16} /> Cargando…</p>
          : !mp.habilitado ? <p className="cobros-aviso">La conexión con Mercado Pago todavía no está habilitada en el sistema. Mientras tanto podés cobrar por transferencia confirmando a mano.</p>
          : !mp.vinculado ? (
            vinculo ? (
              <div className="cobros-vinculo">
                {vinculo.estado === 'pendiente' && <>
                  <img src={vinculo.imagen} alt="Código QR para vincular Mercado Pago" />
                  <ol>
                    <li>Abrí la <b>cámara de tu celular</b> y apuntá a este código.</li>
                    <li>Se abre <b>Mercado Pago</b>: tocá <b>Autorizar</b>.</li>
                    <li>Listo: esta pantalla se actualiza sola.</li>
                  </ol>
                  <p className="muted"><Loader2 className="cv-gira" size={15} /> Esperando que autorices… <a href={vinculo.url} target="_blank" rel="noreferrer">o abrilo en esta computadora</a></p>
                </>}
                {vinculo.estado !== 'pendiente' && <>
                  <p className="cobros-aviso">{vinculo.estado === 'vencido' ? 'El código venció.' : `No se pudo vincular: ${vinculo.mensaje}`}</p>
                  <button className="btn btn-primary" onClick={vincular} disabled={busy}><RefreshCw size={16} /> Generar otro código</button>
                </>}
              </div>
            ) : (
              <button className="btn btn-primary cobros-vincular" onClick={vincular} disabled={busy}><QrCode size={18} /> Vincular Mercado Pago</button>
            )
          ) : (
            <div className="cobros-vinculado">
              <p className="cobros-ok"><CheckCircle2 size={20} /> Vinculado{mp.nombreCuenta ? `: ${mp.nombreCuenta}` : ''}. Las transferencias se detectan solas.</p>
              <form className="cobros-form" onSubmit={guardarDireccion}>
                <p className="cobros-sub">
                  {mp.cajaLista ? <><CheckCircle2 size={16} /> Listo para cobrar con QR.</> : 'Para cobrar con QR, Mercado Pago pide la dirección del local (una sola vez):'}
                </p>
                {cDir('calle', 'Calle', { maxLength: 80, required: true })}
                {cDir('numero', 'Número', { maxLength: 10, required: true, inputMode: 'numeric' })}
                <label>Provincia
                  <select value={direccion.provincia} required onChange={e => setDireccion(x => ({ ...x, provincia: e.target.value }))}>
                    <option value="">Elegí…</option>
                    {PROVINCIAS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                {ciudades && ciudades.length > 0 ? (
                  <label>Ciudad (como la registra Mercado Pago)
                    <select value={ciudades.includes(direccion.ciudad) ? direccion.ciudad : ''} required onChange={e => setDireccion(x => ({ ...x, ciudad: e.target.value }))}>
                      <option value="">Elegí…</option>
                      {ciudades.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <small className="muted">¿No está tu localidad? Elegí el departamento o partido al que pertenece.</small>
                  </label>
                ) : direccion.provincia && ciudades === null ? (
                  <label>Ciudad o localidad<input value={direccion.ciudad || ''} disabled placeholder="Cargando ciudades…" /></label>
                ) : (
                  cDir('ciudad', 'Ciudad o localidad', { maxLength: 80, required: true })
                )}
                {cDir('referencia', 'Referencia (opcional)', { maxLength: 100, placeholder: 'Entre calles, local 2…' })}
                <button className="btn btn-primary" disabled={busy}>{mp.cajaLista ? 'Actualizar dirección' : 'Guardar y activar QR'}</button>
              </form>
              <button type="button" className="btn btn-secondary cobros-desvincular" onClick={desvincular} disabled={busy}><Unlink size={16} /> Desvincular</button>
            </div>
          )}
      </section>
    </div>
  );
}
