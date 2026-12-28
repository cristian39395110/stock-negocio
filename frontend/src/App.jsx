import React, { Component, Suspense, lazy, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import ProductosComercioPage from './pages/ProductosComercioPage';
import VentasComercioPage from './pages/VentasComercioPage';
import InicioFacilPage from './pages/InicioFacilPage';
import BuscarPrecioPage from './pages/BuscarPrecioPage';
import ModoFacilSwitch from './components/ModoFacilSwitch';
import { ArrowLeft } from 'lucide-react';
import './styles/modoFacil.css';
import { useAuth } from './context/AuthContext';
import { iniciarSincronizacionAutomatica } from './services/offline';
import { tieneCarne } from './services/carniceria';

// Productos y Ventas llegan con la app. El resto de las pantallas se descarga al abrirlas
// y, en segundo plano, apenas la app termina de abrir: así el service worker las guarda y
// siguen funcionando sin internet aunque nunca se hayan abierto.
const PANTALLAS = {
  escaner: () => import('./pages/EscanerCelularPage'),
  promociones: () => import('./pages/PromocionesPage'),
  ingreso: () => import('./pages/IngresoMercaderiaPage'),
  importaciones: () => import('./pages/ImportacionesPage'),
  precios: () => import('./pages/ActualizacionPreciosPage'),
  carniceria: () => import('./pages/CarniceriaPage'),
  caja: () => import('./pages/CajaPage'),
  proveedores: () => import('./pages/ProveedoresPage'),
  reportes: () => import('./pages/ReportesPage'),
  gestion: () => import('./pages/GestionPages'),
  cobros: () => import('./pages/CobrosPage'),
  fiados: () => import('./pages/FiadosPage'),
  facturacion: () => import('./pages/FacturacionPage'),
  promotor: () => import('./pages/PromotorPage')
};
const pantalla = (clave, nombre = 'default') => lazy(() => PANTALLAS[clave]().then(m => ({ default: m[nombre] })));
const EscanerCelularPage = pantalla('escaner');
const PromocionesPage = pantalla('promociones');
const IngresoMercaderiaPage = pantalla('ingreso');
const ImportacionesPage = pantalla('importaciones', 'ImportacionesPage');
const ActualizacionPreciosPage = pantalla('precios', 'ActualizacionPreciosPage');
const CarniceriaPage = pantalla('carniceria');
const CajaPage = pantalla('caja');
const ProveedoresPage = pantalla('proveedores');
const ReportesPage = pantalla('reportes');
const SuscripcionPage = pantalla('gestion', 'SuscripcionPage');
const AdminPage = pantalla('gestion', 'AdminPage');
const UsuariosPage = pantalla('gestion', 'UsuariosPage');
const CobrosPage = pantalla('cobros');
const FiadosPage = pantalla('fiados');
const FacturacionPage = pantalla('facturacion');
const PromotorPage = pantalla('promotor');

function descargarPantallasEnSegundoPlano() {
  const descargar = () => Object.values(PANTALLAS).forEach(cargar => cargar().catch(() => {}));
  if ('requestIdleCallback' in window) window.requestIdleCallback(descargar, { timeout: 4000 });
  else setTimeout(descargar, 1500);
}

// Si una pantalla no se pudo descargar (por ejemplo, sin internet y sin copia guardada), avisa en lugar de quedar en blanco.
class PantallaSegura extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return <Suspense fallback={<p className="muted" role="status">Cargando…</p>}>{this.props.children}</Suspense>;
    return <div className="panel" role="alert"><h2>No se pudo abrir esta pantalla</h2><p>{navigator.onLine === false ? 'Estás sin internet y esta pantalla todavía no quedó guardada en este dispositivo. Abrila una vez con conexión.' : 'Revisá la conexión e intentá de nuevo.'}</p><button className="btn btn-primary" onClick={() => window.location.reload()}>Reintentar</button></div>;
  }
}

function Login() {
  const { login } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    const data = new FormData(e.currentTarget);
    try { await login(data.get('usuario'), data.get('password')); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className="login"><form className="panel" onSubmit={submit}><span className="eyebrow">GESTIÓN PARA TU NEGOCIO</span><h1>Cuenta Clara</h1><p>Ingresá a tu negocio</p><label>Usuario<input name="usuario" autoComplete="username" required /></label><label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>{error && <p role="alert" className="error">{error}</p>}<button disabled={busy} className="btn btn-primary">{busy ? 'Ingresando…' : 'Ingresar'}</button></form></main>;
}

export default function App() {
  const location=useLocation();
  const { usuario, cargando, logout, esSuperadmin, esDueno, esPromotor, mirando, salirDeMirar, modoFacil, avisoTolerancia, bloqueoSuspension } = useAuth();
  useEffect(() => { if (usuario) descargarPantallasEnSegundoPlano(); }, [usuario?.id]);
  // Lo anotado sin internet (ventas, fiados y extensiones de plazo) se sube solo cuando vuelve la conexión.
  const [avisoSync, setAvisoSync] = useState(null);
  useEffect(() => {
    // Mirando un negocio como administrador no se sube nada (es solo lectura).
    if (!usuario || esSuperadmin || esPromotor || mirando) return undefined;
    const detener = iniciarSincronizacionAutomatica(usuario);
    let reloj;
    const mostrar = aviso => { setAvisoSync(aviso); clearTimeout(reloj); reloj = setTimeout(() => setAvisoSync(null), 10000); };
    const ok = e => { if (e.detail > 0) mostrar({ ok: true, texto: `Volvió internet: se subieron ${e.detail} ${e.detail === 1 ? 'venta anotada' : 'ventas anotadas'} sin conexión.` }); };
    const error = e => mostrar({ ok: false, texto: `No se pudo subir todo lo anotado sin conexión: ${e.detail}` });
    window.addEventListener('cuentaclara:sincronizado', ok);
    window.addEventListener('cuentaclara:sincronizacion-error', error);
    return () => { detener(); clearTimeout(reloj); window.removeEventListener('cuentaclara:sincronizado', ok); window.removeEventListener('cuentaclara:sincronizacion-error', error); };
  }, [usuario?.id, esSuperadmin, esPromotor, !!mirando]);
  if(location.pathname==='/escaner')return <PantallaSegura><EscanerCelularPage/></PantallaSegura>;
  if (cargando) return <main className="login">Cargando sesión…</main>;
  if (!usuario) return <Login />;
  // Promotor: solo su panel (alta de negocios, sus negocios, ranking y comisiones).
  if (esPromotor) return <div className="shell"><aside className="sidebar"><div><h2 className="sidebar-negocio">Promotores</h2><p className="sidebar-marca">con <strong>Cuenta Clara</strong></p></div><nav><NavLink to="/promotor">Mi panel</NavLink></nav><footer><strong>{usuario.nombre}</strong><small>promotor</small><button className="btn btn-secondary" onClick={logout}>Cerrar sesión</button></footer></aside><main className="workspace"><PantallaSegura key={location.pathname}><Routes><Route path="/promotor" element={<PromotorPage />} /><Route path="*" element={<Navigate replace to="/promotor" />} /></Routes></PantallaSegura></main></div>;
  const owner = esDueno || esSuperadmin;
  // Franja fija mientras el superadmin mira un negocio: recuerda que es solo lectura y cómo volver.
  const franjaMirando = mirando && <div className="notice" role="status" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', position: 'sticky', top: 0, zIndex: 50, background: '#eff6ff', borderColor: '#bfdbfe' }}><span>👁 Estás <strong>mirando «{mirando.nombre}»</strong> como administrador. Solo mirar: no se puede cambiar nada.</span><button className="btn btn-primary" onClick={salirDeMirar}>Volver a mi panel</button></div>;
  // Modo fácil: sin menú al costado. Se llega a todo desde el inicio de botones grandes.
  const menu = modoFacil
    ? <header className="mf-cabecera">{location.pathname !== '/inicio' && <Link className="mf-btn" to="/inicio"><ArrowLeft size={26} aria-hidden="true" /> Volver al inicio</Link>}<strong>{usuario.forrajeria?.nombre}</strong></header>
    : <aside className="sidebar"><div><h2 className="sidebar-negocio">{usuario.forrajeria?.nombre || 'Administración general'}</h2><p className="sidebar-marca">con <strong>Cuenta Clara</strong></p></div><nav>{esSuperadmin ? <NavLink to="/administracion">Negocios</NavLink> : <><NavLink to="/productos">Productos y stock</NavLink><NavLink to="/ventas">Ventas</NavLink><NavLink to="/caja">Caja</NavLink><NavLink to="/fiados">Fiados</NavLink>{tieneCarne(usuario.forrajeria) && <NavLink to="/carniceria">Carne</NavLink>}{!owner && <NavLink to="/ingreso-mercaderia">Llegó mercadería</NavLink>}{owner && <><NavLink to="/ingreso-mercaderia">Ingreso de mercadería</NavLink><NavLink to="/precios">Actualizar precios</NavLink><NavLink to="/importaciones">Importar lista Excel</NavLink><NavLink to="/promociones">Promociones</NavLink><NavLink to="/facturacion">Factura electrónica</NavLink><NavLink to="/cobros">Cobros y Mercado Pago</NavLink><NavLink to="/proveedores">Proveedores</NavLink><NavLink to="/equipo">Equipo</NavLink><NavLink to="/reportes">Reportes</NavLink><NavLink to="/suscripcion">Mi suscripción</NavLink></>}</>}</nav><footer><strong>{usuario.nombre}</strong><small>{usuario.rol}</small>{!esSuperadmin && !mirando && <ModoFacilSwitch />}<button className="btn btn-secondary" onClick={logout}>{mirando ? 'Volver a mi panel' : 'Cerrar sesión'}</button></footer></aside>;
  return <div className={modoFacil ? 'shell modo-facil' : 'shell'}>{menu}<main className="workspace">{franjaMirando}{avisoSync && <div className={avisoSync.ok ? 'success' : 'notice'} role="status">{avisoSync.texto}</div>}{(avisoTolerancia || bloqueoSuspension) && <div className="notice" role="alert">{bloqueoSuspension ? 'Suscripción suspendida. Podés consultar el historial y cerrar la caja.' : `Pago pendiente. Tolerancia hasta ${new Date(avisoTolerancia.fin).toLocaleString('es-AR',{hourCycle:'h23'})}.`}{owner && <NavLink to="/suscripcion"> Regularizar pago</NavLink>}</div>}<PantallaSegura key={location.pathname}><Routes>{esSuperadmin ? <Route path="/administracion" element={<AdminPage />} /> : <>{modoFacil && <Route path="/inicio" element={<InicioFacilPage />} />}{tieneCarne(usuario.forrajeria) && <Route path="/carniceria" element={<CarniceriaPage />} />}<Route path="/buscar-precio" element={<BuscarPrecioPage />} /><Route path="/productos" element={<ProductosComercioPage />} /><Route path="/ventas" element={<VentasComercioPage />} /><Route path="/caja" element={<CajaPage />} /><Route path="/fiados" element={<FiadosPage />} /><Route path="/ingreso-mercaderia" element={<IngresoMercaderiaPage />} />{owner && <><Route path="/importaciones" element={<ImportacionesPage />} /><Route path="/precios" element={<ActualizacionPreciosPage />} /><Route path="/promociones" element={<PromocionesPage />} /><Route path="/facturacion" element={<FacturacionPage />} /><Route path="/cobros" element={<CobrosPage />} /><Route path="/proveedores" element={<ProveedoresPage />} /><Route path="/equipo" element={<UsuariosPage />} /><Route path="/reportes" element={<ReportesPage />} /><Route path="/suscripcion/*" element={<SuscripcionPage />} /></>}</>}<Route path="*" element={<Navigate replace to={esSuperadmin ? '/administracion' : modoFacil ? '/inicio' : '/productos'} />} /></Routes></PantallaSegura></main></div>;
}
