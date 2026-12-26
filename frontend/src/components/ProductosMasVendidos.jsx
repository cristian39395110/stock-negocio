import React, { useMemo, useState } from 'react';
import { money, cantidad } from './ComercioUI';

// Importes en centavos enteros para sumar sin errores de redondeo.
const aCentavos = v => Math.round(Number(v || 0) * 100);
const LIMITE_INICIAL = 20;

/**
 * Ranking de productos más vendidos del período elegido en Reportes.
 * Recibe las filas del reporte comercial (una por producto + presentación + precio)
 * y las junta en una sola fila por producto.
 */
export function agruparPorProducto(filas = []) {
  const grupos = new Map();
  for (const f of filas) {
    const clave = f.productoId != null ? `id:${f.productoId}` : `nombre:${f.nombreProducto}`;
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave, nombre: f.nombreProducto, unidad: f.unidadBase || 'unidad',
        cantidadBase: 0, cantidadCompleta: true, venta: 0, costo: 0, costoCompleto: true, presentaciones: new Map()
      });
    }
    const g = grupos.get(clave);
    // Cantidad en la unidad de inventario (kg, litros, unidades…) para sumar bolsas y sueltos juntos.
    const base = f.cantidadBase != null
      ? Number(f.cantidadBase)
      : Number(f.factorConversion) > 0 ? Number(f.cantidadPresentaciones || 0) * Number(f.factorConversion) : null;
    if (base === null) g.cantidadCompleta = false; else g.cantidadBase += base;
    g.venta += aCentavos(f.totalVendido);
    if (f.totalCosto == null) g.costoCompleto = false; else g.costo += aCentavos(f.totalCosto);
    const nombrePres = f.nombrePresentacion || f.unidadBase || 'unidad';
    g.presentaciones.set(nombrePres, (g.presentaciones.get(nombrePres) || 0) + Number(f.cantidadPresentaciones || 0));
  }
  const totalVenta = [...grupos.values()].reduce((s, g) => s + g.venta, 0);
  return [...grupos.values()].map(g => ({
    ...g,
    totalVendido: g.venta / 100,
    ganancia: g.costoCompleto ? (g.venta - g.costo) / 100 : null,
    participacion: totalVenta > 0 ? (g.venta * 100) / totalVenta : 0,
    detalle: [...g.presentaciones.entries()].map(([n, c]) => `${cantidad(c)} × ${n}`).join(' · ')
  }));
}

export default function ProductosMasVendidos({ filas = [], desde, hasta }) {
  const [orden, setOrden] = useState('plata');
  const [todos, setTodos] = useState(false);
  const ranking = useMemo(() => {
    const lista = agruparPorProducto(filas);
    return lista.sort((a, b) => orden === 'cantidad'
      ? b.cantidadBase - a.cantidadBase || b.totalVendido - a.totalVendido
      : b.totalVendido - a.totalVendido || b.cantidadBase - a.cantidadBase);
  }, [filas, orden]);
  const visibles = todos ? ranking : ranking.slice(0, LIMITE_INICIAL);

  return (
    <section className="panel reporte-top">
      <div className="reporte-top-cabecera">
        <div>
          <h2>Productos más vendidos{desde && hasta ? ` · ${desde === hasta ? `el ${desde}` : `del ${desde} al ${hasta}`}` : ''}</h2>
          <p className="muted">Para cambiar las fechas usá "Rango personalizado" arriba. Cada producto suma todas sus presentaciones (bolsas, sueltos, packs) y todos sus precios.</p>
        </div>
        <div className="reporte-top-orden" role="group" aria-label="Ordenar ranking">
          <button type="button" className={`btn ${orden === 'plata' ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={orden === 'plata'} onClick={() => setOrden('plata')}>Por plata vendida</button>
          <button type="button" className={`btn ${orden === 'cantidad' ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={orden === 'cantidad'} onClick={() => setOrden('cantidad')}>Por cantidad</button>
        </div>
      </div>
      {orden === 'cantidad' && <p className="muted">La cantidad se mide en la unidad de cada producto (kg, litros, unidades), así que conviene comparar productos parecidos.</p>}

      <div className="reporte-tabla">
        <table>
          <thead><tr><th>Producto</th><th>Cantidad vendida</th><th>Cómo se vendió</th><th>Total vendido</th><th>% de la venta</th><th>Ganancia bruta</th></tr></thead>
          <tbody>
            {visibles.map((p, i) => (
              <tr key={p.clave}>
                <td data-label="Producto"><span className="reporte-top-puesto">{i + 1}.</span> <b>{p.nombre}</b></td>
                <td data-label="Cantidad vendida">{cantidad(p.cantidadBase)} {p.unidad}{!p.cantidadCompleta && ' (incompleto)'}</td>
                <td data-label="Cómo se vendió">{p.detalle}</td>
                <td data-label="Total vendido">{money(p.totalVendido)}</td>
                <td data-label="% de la venta">{p.participacion.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %</td>
                <td data-label="Ganancia bruta">{p.ganancia === null ? 'Sin costo verificable' : money(p.ganancia)}</td>
              </tr>
            ))}
            {!ranking.length && <tr><td colSpan={6}>No hubo ventas en este período.</td></tr>}
          </tbody>
        </table>
      </div>
      {ranking.length > LIMITE_INICIAL && (
        <button type="button" className="btn btn-secondary" onClick={() => setTodos(v => !v)}>
          {todos ? `Ver solo los primeros ${LIMITE_INICIAL}` : `Ver los ${ranking.length} productos`}
        </button>
      )}
    </section>
  );
}
