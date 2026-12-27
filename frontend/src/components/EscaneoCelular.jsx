import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Minus, Plus, ScanLine, ShoppingCart, Trash2, X } from 'lucide-react';
import CamaraEscaner from './CamaraEscaner';
import ImagenProducto from './ImagenProducto';
import { iconoCategoria } from './SelectorProductosVenta';
import { money, cantidad as formatoNumero } from './ComercioUI';
import { nombreProducto } from '../services/productoDescripcion';
import { esSuelto, formatoCantidad } from '../services/ventaFraccionada';

const pesoDe = l => formatoCantidad(Number(l.cantidad || 0) * Number(l.presentacion.factor || 1), l.producto.unidadBase || l.producto.unidadVenta);

/**
 * Modo escaneo para el celular, a pantalla completa:
 *  arriba la cámara (franja chica y fija), en el medio el último producto leído con −1 / +1 / quitar,
 *  la lista corta del ticket y abajo una barra fija con el total y "Cobrar".
 * La página de atrás no se mueve: no hace falta subir y bajar entre escaneos.
 */
export default function EscaneoCelular({
  cart, ultimoIndex, error, total, totalLinea, onCodigo, onSumar, onRestar, onQuitar, onCobrar, onCerrar
}) {
  // Mientras está abierto, la página de atrás no se desplaza.
  useEffect(() => {
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previo; };
  }, []);

  const ultimo = ultimoIndex >= 0 ? cart[ultimoIndex] : null;
  const Icono = iconoCategoria(`${ultimo?.producto.categoria || ''} ${ultimo?.producto.nombre || ''}`);
  const fraccionable = ultimo?.presentacion.permiteDecimal === true;
  const unidades = cart.length;
  // El ticket se muestra con lo último arriba (lo que se acaba de escanear se ve primero).
  const lineas = cart.map((linea, index) => ({ linea, index })).reverse();

  return (
    <div className="ec" role="dialog" aria-modal="true" aria-label="Escanear productos con la cámara">
      <div className="ec-camara">
        <CamaraEscaner compacto onCodigo={onCodigo} onCerrar={onCerrar} />
        <button type="button" className="ec-cerrar" onClick={onCerrar} aria-label="Cerrar cámara"><X size={20} /></button>
      </div>

      <div className="ec-estado" aria-live="polite">
        {error ? (
          <div className="ec-aviso ec-aviso-error" role="alert"><AlertTriangle size={20} /> <span>{error}</span></div>
        ) : ultimo ? (
          <div className="ec-ultimo">
            <ImagenProducto src={ultimo.producto.imagen} className="ec-ultimo-foto" alternativa={<span className="ec-ultimo-foto ec-ultimo-foto-vacia" aria-hidden="true"><Icono size={26} /></span>} />
            <div className="ec-ultimo-datos">
              <small><CheckCircle2 size={13} /> Agregado</small>
              <b>{nombreProducto(ultimo.producto)}</b>
              <span>{esSuelto(ultimo.producto, ultimo.presentacion) ? `Suelto · ${pesoDe(ultimo)}` : `${ultimo.presentacion.nombre} · ${formatoNumero(ultimo.cantidad)} × ${money(totalLinea(ultimo) / Number(ultimo.cantidad || 1))}`} = <b>{money(totalLinea(ultimo))}</b></span>
            </div>
            <div className="ec-ultimo-botones">
              {!fraccionable && (
                <>
                  <button type="button" onClick={() => onRestar(ultimoIndex)} disabled={Number(ultimo.cantidad) <= 1} aria-label="Restar uno"><Minus size={18} /> 1</button>
                  <button type="button" onClick={() => onSumar(ultimoIndex)} aria-label="Sumar uno"><Plus size={18} /> 1</button>
                </>
              )}
              <button type="button" className="ec-quitar" onClick={() => onQuitar(ultimoIndex)} aria-label="Quitar este producto"><Trash2 size={18} /></button>
            </div>
          </div>
        ) : (
          <div className="ec-aviso"><ScanLine size={20} /> <span>Apuntá la cámara al código de barras.</span></div>
        )}
      </div>

      <ul className="ec-ticket" aria-label="Productos del ticket">
        {lineas.map(({ linea, index }) => (
          <li key={`${linea.producto.id}-${linea.presentacion.id}`} className={index === ultimoIndex ? 'ec-ticket-actual' : ''}>
            <span className="ec-ticket-cant">{esSuelto(linea.producto, linea.presentacion) ? pesoDe(linea) : `${formatoNumero(linea.cantidad)} ×`}</span>
            <span className="ec-ticket-nombre">{nombreProducto(linea.producto)} <small>{esSuelto(linea.producto, linea.presentacion) ? 'Suelto' : linea.presentacion.nombre}</small></span>
            <b>{money(totalLinea(linea))}</b>
          </li>
        ))}
        {!cart.length && <li className="ec-ticket-vacio">Todavía no hay productos.</li>}
      </ul>

      <div className="ec-barra">
        <span><ShoppingCart size={18} /> {unidades} {unidades === 1 ? 'producto' : 'productos'}</span>
        <b>{money(total)}</b>
        <button type="button" className="ec-cobrar" onClick={onCobrar} disabled={!cart.length}>Cobrar</button>
      </div>
    </div>
  );
}
