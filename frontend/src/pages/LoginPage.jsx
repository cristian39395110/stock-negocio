import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Package, ScanBarcode, ShoppingCart, User, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import '../styles/login.css';

const TAREAS = [[Package, 'Stock'], [ShoppingCart, 'Ventas'], [Wallet, 'Caja']];

/** Dibujo decorativo: un estante con mercadería. */
function Estante() {
  return (
    <svg className="acceso-estante" viewBox="0 0 400 250" aria-hidden="true" focusable="false">
      <g fill="#0c2c25"><rect x="8" y="112" width="384" height="10" rx="5" /><rect x="8" y="232" width="384" height="10" rx="5" /></g>
      <rect x="30" y="48" width="62" height="64" rx="6" fill="#f3c26b" /><path d="M54 48h14v24l-7-5-7 5z" fill="#d99a35" />
      <rect x="98" y="66" width="46" height="46" rx="6" fill="#e2a94c" /><path d="M115 66h12v16l-6-4-6 4z" fill="#bd8128" />
      <g><rect x="176" y="40" width="14" height="12" rx="3" fill="#e7f2ed" /><path d="M172 52h22l6 16v38a6 6 0 0 1-6 6h-22a6 6 0 0 1-6-6V68z" fill="#6ee7b7" /><rect x="166" y="76" width="34" height="18" fill="#fff" /></g>
      <g><rect x="214" y="40" width="14" height="12" rx="3" fill="#e7f2ed" /><path d="M210 52h22l6 16v38a6 6 0 0 1-6 6h-22a6 6 0 0 1-6-6V68z" fill="#34d399" /><rect x="204" y="76" width="34" height="18" fill="#fff" /></g>
      <path d="M276 44h70l-6 10 8 14v38a6 6 0 0 1-6 6h-62a6 6 0 0 1-6-6V68l8-14z" fill="#f4ead7" /><path d="M286 80h50v18h-50z" fill="#123c32" opacity=".75" />
      <g><rect x="34" y="180" width="42" height="52" rx="7" fill="#f08a6c" /><rect x="34" y="194" width="42" height="20" fill="#fff" /><rect x="31" y="174" width="48" height="10" rx="4" fill="#cfded7" /></g>
      <g><rect x="88" y="180" width="42" height="52" rx="7" fill="#f3c26b" /><rect x="88" y="194" width="42" height="20" fill="#fff" /><rect x="85" y="174" width="48" height="10" rx="4" fill="#cfded7" /></g>
      <rect x="156" y="156" width="96" height="76" rx="7" fill="#e2a94c" /><path d="M196 156h16v26l-8-6-8 6z" fill="#bd8128" /><path d="M168 204v16M173 204v16M180 204v16M184 204v16M191 204v16" stroke="#6b4511" strokeWidth="2.5" />
      <rect x="276" y="150" width="38" height="82" rx="5" fill="#7cc4e8" /><rect x="276" y="172" width="38" height="28" fill="#fff" />
      <rect x="320" y="162" width="38" height="70" rx="5" fill="#a7dcc4" /><rect x="320" y="182" width="38" height="24" fill="#fff" />
    </svg>
  );
}

export default function LoginPage() {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [ver, setVer] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    const data = new FormData(event.currentTarget);
    try { await login(data.get('usuario'), data.get('password')); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <main className="acceso">
      <section className="acceso-marca">
        <div className="acceso-logo"><span><ScanBarcode size={26} aria-hidden="true" /></span>Cuenta <b>Clara</b></div>
        <Estante />
        <div className="acceso-texto">
          <h2>Tu negocio, en orden.</h2>
          <ul>{TAREAS.map(([Icono, texto]) => <li key={texto}><Icono size={18} aria-hidden="true" />{texto}</li>)}</ul>
        </div>
      </section>
      <section className="acceso-lado">
        <form className="acceso-form" onSubmit={submit}>
          <header><h1>Ingresá a tu negocio</h1><p>Escribí tu usuario y tu contraseña.</p></header>
          <div className="acceso-campo">
            <label htmlFor="acceso-usuario">Usuario</label>
            <div><User size={20} aria-hidden="true" /><input id="acceso-usuario" name="usuario" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required /></div>
          </div>
          <div className="acceso-campo">
            <label htmlFor="acceso-clave">Contraseña</label>
            <div><Lock size={20} aria-hidden="true" /><input id="acceso-clave" name="password" type={ver ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
              <button type="button" className="acceso-ver" aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setVer(v => !v)}>{ver ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}</button></div>
          </div>
          {error && <p role="alert" className="acceso-error"><AlertCircle size={20} aria-hidden="true" /><span>{error}</span></p>}
          <button type="submit" disabled={busy} className="acceso-boton">{busy ? 'Ingresando…' : <>Ingresar<ArrowRight size={20} aria-hidden="true" /></>}</button>
        </form>
      </section>
    </main>
  );
}
