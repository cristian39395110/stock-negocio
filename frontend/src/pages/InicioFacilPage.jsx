import React from 'react';
import { Link } from 'react-router-dom';
import {
  Boxes, CirclePlus, CreditCard, FileSpreadsheet, FileText, History, LogOut, NotebookPen, Receipt, Search, ShoppingCart, Sparkles, Tags, TrendingUp, Truck, Users, Wallet, BarChart3, BadgeCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ModoFacilSwitch from '../components/ModoFacilSwitch';

const PRINCIPALES = [
  ['/ventas', 'Vender', ShoppingCart, 'mf-verde'],
  ['/buscar-precio', 'Buscar precio', Search],
  ['/ingreso-mercaderia', 'Llegó mercadería', Truck, '', true],
  ['/fiados', 'Fiados', NotebookPen],
  ['/caja', 'Caja', Wallet]
];
const OTRAS = [
  ['/ventas?ver=hechas', 'Ventas hechas', History],
  ['/productos', 'Productos y stock', Boxes],
  ['/productos?nuevo=1', 'Cargar un producto nuevo', CirclePlus, true],
  ['/precios', 'Actualizar precios', TrendingUp, true],
  ['/ingreso-mercaderia?ver=lista', 'Precios nuevos con una foto o Excel', Sparkles, true],
  ['/importaciones', 'Importar lista de Excel', FileSpreadsheet, true],
  ['/promociones', 'Promociones', Tags, true],
  ['/facturacion', 'Factura electrónica', FileText, true],
  ['/cobros', 'Cobros y Mercado Pago', CreditCard, true],
  ['/proveedores', 'Proveedores', Receipt, true],
  ['/equipo', 'Equipo', Users, true],
  ['/reportes', 'Reportes', BarChart3, true],
  ['/suscripcion', 'Mi suscripción', BadgeCheck, true]
];

/** Inicio del modo fácil: botones grandes, solo los que el usuario tiene permitido. */
export default function InicioFacilPage() {
  const { usuario, esDueno, esSuperadmin, logout } = useAuth();
  const dueno = esDueno || esSuperadmin;
  return (
    <div className="mf-pagina">
      <h1>Hola, {String(usuario?.nombre || '').split(' ')[0]}. ¿Qué querés hacer?</h1>
      <nav className="mf-inicio" aria-label="Lo principal">
        {PRINCIPALES.filter(p => dueno || !p[4]).map(([ruta, texto, Icono, clase = '']) => (
          <Link key={ruta} to={ruta} className={`mf-inicio-boton ${clase}`}><Icono size={44} aria-hidden="true" /> <span>{texto}</span></Link>
        ))}
      </nav>
      <section aria-labelledby="mf-mas">
        <h2 id="mf-mas">Más opciones</h2>
        <div className="mf-inicio-otras">
          {OTRAS.filter(o => dueno || !o[3]).map(([ruta, texto, Icono]) => <Link key={ruta} to={ruta} className="mf-btn"><Icono size={26} aria-hidden="true" /> {texto}</Link>)}
          <button type="button" className="mf-btn" onClick={logout}><LogOut size={26} aria-hidden="true" /> Cerrar sesión</button>
        </div>
      </section>
      <ModoFacilSwitch />
    </div>
  );
}
