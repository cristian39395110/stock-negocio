import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Beef, Boxes, ChevronDown, ChevronUp, CirclePlus, CreditCard, FileSpreadsheet, FileText, History, LayoutGrid, LogOut, NotebookPen, Receipt, Search, ShoppingCart, Sparkles, Tags, TrendingUp, Truck, Users, Wallet, BarChart3, BadgeCheck
} from 'lucide-react';
import { useEsCarniceria } from '../services/carniceria';
import { useAuth } from '../context/AuthContext';
import ModoFacilSwitch from '../components/ModoFacilSwitch';

const PRINCIPALES = [
  ['/ventas', 'Vender', ShoppingCart, 'mf-verde'],
  ['/buscar-precio', 'Buscar precio', Search, 'mf-azul'],
  ['/ingreso-mercaderia', 'Llegó mercadería', Truck, 'mf-ambar'],
  ['/fiados', 'Fiados', NotebookPen, 'mf-lila'],
  ['/caja', 'Caja', Wallet, 'mf-rosa']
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
  // En una carnicería "Carne" va adelante y "Llegó mercadería" pasa a Más opciones.
  const carne = useEsCarniceria();
  const principales = carne ? PRINCIPALES.map(p => (p[0] === '/ingreso-mercaderia' ? ['/carniceria', 'Carne', Beef, 'mf-ambar'] : p)) : PRINCIPALES;
  const otras = carne ? [['/ingreso-mercaderia', 'Llegó mercadería', Truck], ...OTRAS] : OTRAS;
  const [mas, setMas] = useState(false);
  return (
    <div className="mf-pagina">
      <h1>Hola, {String(usuario?.nombre || '').split(' ')[0]}. ¿Qué querés hacer?</h1>
      <nav className="mf-inicio" aria-label="Lo principal">
        {principales.map(([ruta, texto, Icono, clase]) => (
          <Link key={ruta} to={ruta} className={`mf-inicio-boton ${clase}`}><span className="mf-inicio-icono"><Icono size={clase === 'mf-verde' ? 44 : 32} aria-hidden="true" /></span> <span>{texto}</span></Link>
        ))}
      </nav>
      <div className="mf-inicio-pie">
        <button type="button" className="mf-btn mf-fila" aria-expanded={mas} onClick={() => setMas(m => !m)}><LayoutGrid size={26} aria-hidden="true" /> Más opciones {mas ? <ChevronUp size={26} aria-hidden="true" /> : <ChevronDown size={26} aria-hidden="true" />}</button>
        <ModoFacilSwitch />
      </div>
      {mas && (
        <nav className="mf-inicio-otras" aria-label="Más opciones">
          {otras.filter(o => dueno || !o[3]).map(([ruta, texto, Icono]) => <Link key={ruta} to={ruta} className="mf-btn"><Icono size={26} aria-hidden="true" /> {texto}</Link>)}
          <button type="button" className="mf-btn" onClick={logout}><LogOut size={26} aria-hidden="true" /> Cerrar sesión</button>
        </nav>
      )}
    </div>
  );
}
