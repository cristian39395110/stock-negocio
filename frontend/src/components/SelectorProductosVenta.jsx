import React, { useState } from 'react';
import { Bird, Box, Cat, Dog, PawPrint, Scale, ShoppingCart, SprayCan, Sprout } from 'lucide-react';
import { nombreProducto } from '../services/productoDescripcion';
import { money, cantidad } from './ComercioUI';
import ImagenProducto from './ImagenProducto';
import { pesos } from '../services/mensajesFaciles';
import { esSuelto, textoSuelto } from '../services/ventaFraccionada';
import '../styles/selectorProductosVenta.css';

/** Ícono según la categoría o el nombre del producto. */
export function iconoCategoria(texto) {
  const t = String(texto || '').toLowerCase();
  if (/perr|can\b|canin/.test(t)) return Dog;
  if (/gat|felin/.test(t)) return Cat;
  if (/\bave|pajar|loro|canario/.test(t)) return Bird;
  if (/caball|equin/.test(t)) return PawPrint;
  if (/limp|deterg|lavand|clor|jab/.test(t)) return SprayCan;
  if (/semill|cereal|maiz|maíz|trigo|alpiste/.test(t)) return Sprout;
  return Box;
}

function Fila({ producto: p, onAgregar, onFraccionar }) {
  const presentaciones = p.presentaciones || [];
  const [id, setId] = useState('');

  const seleccionada =
    presentaciones.find(pr => String(pr.id) === String(id)) ||
    presentaciones[0];

  const sueltoElegido = !!onFraccionar && esSuelto(p, seleccionada);
  const stock = Number(p.stock || 0);
  const sinStock = stock <= 0;
  const stockBajo = p.stockMinimo != null && stock <= Number(p.stockMinimo);
  const Icono = iconoCategoria(`${p.categoria || ''} ${p.nombre || ''}`);

  function agregar() {
    if (!seleccionada || sinStock) return;
    // Suelto: nunca se suma 1 kilo sin preguntar; se abre la ventana de peso o importe.
    if (sueltoElegido) { onFraccionar(p, seleccionada); return; }
    onAgregar(p, seleccionada);
  }

  return (
    <article className="venta-producto-card">
      <div className="venta-producto-superior">
        <ImagenProducto
          src={p.imagen}
          className="venta-producto-foto"
          alternativa={<span className="venta-producto-icono" aria-hidden="true"><Icono size={20} /></span>}
        />

        <div className="venta-producto-info">
          <h3 title={nombreProducto(p)}>{nombreProducto(p)}</h3>
          {(p.marca || p.categoria) && (
            <p className="venta-producto-detalle">
              {[p.marca, p.categoria].filter(Boolean).join(' · ')}
            </p>
          )}
          {p.codigo && <span className="venta-producto-codigo">Código: {p.codigo}</span>}
        </div>
      </div>

      <div
        className={
          'venta-producto-stock ' +
          (sinStock ? 'venta-stock-agotado' : stockBajo ? 'venta-stock-bajo' : 'venta-stock-disponible')
        }
      >
        {sinStock ? 'Sin stock' : `${p.esCorte ? 'Carne en total' : 'Stock'}: ${cantidad(p.stock)} ${p.unidadBase}`}
      </div>

      <div
        className="venta-producto-presentaciones"
        role="group"
        aria-label={`Presentaciones de ${nombreProducto(p)}`}
      >
        {presentaciones.map(pr => {
          const activa = String(seleccionada?.id) === String(pr.id);
          const factor = Number(pr.factor || 1);
          const fraccionable = pr.permiteDecimal === true;
          const suelto = esSuelto(p, pr) ? textoSuelto(p, pr) : null;
          // Una presentación fraccionada se puede vender aunque quede menos de 1 unidad.
          const disponible = !sinStock && (fraccionable || factor <= stock + 0.000001);

          return (
            <button
              key={pr.id}
              type="button"
              className={
                'venta-presentacion-opcion ' +
                (activa ? 'activa ' : '') +
                (fraccionable ? 'fraccionable ' : '') +
                (suelto ? 'suelto' : '')
              }
              onClick={() => {
                setId(String(pr.id));
                // Presentación fraccionada: abrir el panel de peso / importe.
                if (fraccionable && onFraccionar) onFraccionar(p, pr);
              }}
              disabled={!disponible}
              aria-pressed={activa}
              title={
                disponible
                  ? fraccionable
                    ? `${pr.nombre}: ${money(pr.precioVenta)} · vender por peso o importe`
                    : `${pr.nombre}: ${money(pr.precioVenta)}`
                  : 'Stock insuficiente para esta presentación'
              }
            >
              <span className="venta-presentacion-nombre">
                {fraccionable && <Scale size={suelto ? 15 : 11} aria-hidden="true" />} {suelto ? suelto.nombre : pr.nombre}
              </span>
              <strong className="venta-presentacion-precio">{suelto ? `${pesos(suelto.precio)} ${suelto.porUnidad}` : money(pr.precioVenta)}</strong>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className="venta-producto-agregar"
        disabled={
          !seleccionada ||
          sinStock ||
          // Suelto se puede vender aunque quede menos de 1 kilo.
          (!sueltoElegido && Number(seleccionada.factor || 1) > stock + 0.000001)
        }
        onClick={agregar}
        aria-label={`Agregar ${nombreProducto(p)} - ${seleccionada?.nombre || ''}`}
      >
        <ShoppingCart size={15} aria-hidden="true" />
        Agregar
      </button>
    </article>
  );
}

export default function SelectorProductosVenta({
  productos = [],
  onAgregar,
  onFraccionar,
  vista = 'grilla'
}) {
  if (!productos.length) {
    return (
      <div className="venta-productos-vacio">
        No hay productos que coincidan con la búsqueda.
      </div>
    );
  }

  return (
    <div className={`venta-selector-nuevo venta-vista-${vista}`}>
      {productos.map(p => (
        <Fila
          key={p.clave || p.id}
          producto={p}
          onAgregar={onAgregar}
          onFraccionar={onFraccionar}
        />
      ))}
    </div>
  );
}
