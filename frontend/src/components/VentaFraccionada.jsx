import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Package, Scale, Banknote, X } from 'lucide-react';
import { money } from './ComercioUI';
import { nombreProducto } from '../services/productoDescripcion';
import {
  esSuelto,
  textoSuelto,
  etiquetaUnidad,
  formatoCantidad,
  porImporte,
  porPeso,
  tipoUnidad,
  unidadesEntrada
} from '../services/ventaFraccionada';

// Panel compacto para vender gramos/kilos (o ml/litros) o un importe.
// No modifica precios: usa el precio configurado de la presentación.
// cerradas: al escanear, el código de la bolsa puede ser el mismo que el del suelto; se ofrece llevarla cerrada.
export default function VentaFraccionada({
  producto,
  presentacion,
  disponible,
  enCarrito = 0,
  cantidadInicial,
  aviso = '',
  cerradas = [],
  onCerrada,
  onConfirmar,
  onCerrar
}) {
  const unidadBase = producto.unidadBase || producto.unidadVenta;
  const tipo = tipoUnidad(unidadBase);
  const unidades = unidadesEntrada(unidadBase);
  const factor = Number(presentacion.factor || 1);
  const editando = cantidadInicial !== undefined && cantidadInicial !== null;

  const [modo, setModo] = useState('peso');
  const [unidad, setUnidad] = useState(unidades[0].id);
  const [valor, setValor] = useState(() => {
    if (!editando) return '';
    const base = Number(cantidadInicial) * factor;
    return unidades[0].milis === 1n ? String(Math.round(base * 1000)) : String(base);
  });
  const [importe, setImporte] = useState('');
  const entrada = useRef(null);

  useEffect(() => { entrada.current?.focus(); }, [modo]);

  const comunes = { factor: presentacion.factor, precioVenta: presentacion.precioVenta, stock: disponible, unidadBase };
  const r = modo === 'peso'
    ? (valor === '' ? null : porPeso({ ...comunes, valor, unidadEntrada: unidad }))
    : (importe === '' ? null : porImporte({ ...comunes, importe }));

  const valido = r && !r.error;
  const etiqueta = etiquetaUnidad(unidadBase);
  const precioBase = Number(presentacion.precioVenta) / factor;

  const rapidos = modo === 'peso'
    ? (tipo === 'otra' ? [] : [['100', 'g'], ['250', 'g'], ['500', 'g'], ['1', 'kg']].map(([v, u]) => {
        const id = tipo === 'litro' ? (u === 'g' ? 'ml' : 'l') : u;
        return { texto: `${v} ${tipo === 'litro' ? (u === 'g' ? 'ml' : 'L') : u}`, aplicar: () => { setUnidad(id); setValor(v); } };
      }))
    : ['500', '1000', '2000', '5000'].map(v => ({ texto: money(v).replace(',00', ''), aplicar: () => setImporte(v) }));

  // Al pasar de gramos a kilos (o ml a litros) se convierte el número: 750 g → 0,75 kg.
  function cambiarUnidad(id) {
    if (id === unidad) return;
    const desde = unidades.find(u => u.id === unidad), hasta = unidades.find(u => u.id === id);
    const n = Number(String(valor).replace(',', '.'));
    if (valor !== '' && Number.isFinite(n) && desde && hasta) {
      const convertido = n * Number(desde.milis) / Number(hasta.milis);
      setValor(String(Math.round(convertido * 1000) / 1000).replace('.', ','));
    }
    setUnidad(id);
  }

  function confirmar(e) {
    e?.preventDefault();
    if (!valido) return;
    onConfirmar(r.cantidad);
  }

  return (
    <div className="vf-fondo" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onCerrar(); }}>
      <form
        className="vf-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`Venta fraccionada de ${nombreProducto(producto)}`}
        onSubmit={confirmar}
        onKeyDown={e => { if (e.key === 'Escape') onCerrar(); }}
      >
        <header>
          <div>
            <strong>{nombreProducto(producto)}</strong>
            <small>{esSuelto(producto, presentacion) ? textoSuelto(producto, presentacion).nombre : presentacion.nombre}</small>
          </div>
          <button type="button" className="vf-cerrar" aria-label="Cerrar" onClick={onCerrar}><X size={18} /></button>
        </header>

        {aviso && <p className="vf-ignorado" role="alert"><AlertTriangle size={20} aria-hidden="true" /> <span>{aviso}</span></p>}

        {cerradas.length > 0 && (
          <div className="vf-cerradas">
            <span>¿Lleva el envase cerrado?</span>
            {cerradas.map(pr => (
              <button key={pr.id} type="button" disabled={Number(pr.factor || 1) > disponible} onClick={() => onCerrada(pr)}>
                <Package size={18} aria-hidden="true" /> <span>{pr.nombre}</span> <b>{money(pr.precioVenta)}</b>
              </button>
            ))}
            <span>¿O suelto? Poné cuánto es:</span>
          </div>
        )}

        <div className="vf-datos">
          <span>Stock disponible <b>{formatoCantidad(disponible, unidadBase)}</b></span>
          <span>Precio <b>{money(precioBase)}/{etiqueta}</b></span>
        </div>

        <div className="vf-modos" role="tablist" aria-label="Forma de venta">
          <button type="button" role="tab" aria-selected={modo === 'peso'} className={modo === 'peso' ? 'activo' : ''} onClick={() => setModo('peso')}>
            <Scale size={16} /> Por {tipo === 'litro' ? 'volumen' : tipo === 'kg' ? 'peso' : 'cantidad'}
          </button>
          <button type="button" role="tab" aria-selected={modo === 'importe'} className={modo === 'importe' ? 'activo' : ''} onClick={() => setModo('importe')}>
            <Banknote size={16} /> Por importe
          </button>
        </div>

        {modo === 'peso' ? (
          <div className="vf-entrada">
            <input
              ref={entrada}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label={`Cantidad en ${unidades.find(u => u.id === unidad)?.nombre}`}
              placeholder="0"
              value={valor}
              onChange={e => setValor(e.target.value)}
            />
            {unidades.length > 1 && (
              <div className="vf-unidades" role="group" aria-label="Unidad">
                {unidades.map(u => (
                  <button
                    key={u.id}
                    type="button"
                    aria-pressed={unidad === u.id}
                    className={unidad === u.id ? 'activo' : ''}
                    onClick={() => cambiarUnidad(u.id)}
                  >
                    {u.id === 'l' ? 'L' : u.id}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="vf-entrada">
            <span className="vf-prefijo">$</span>
            <input
              ref={entrada}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-label="Importe en pesos"
              placeholder="0"
              value={importe}
              onChange={e => setImporte(e.target.value)}
            />
          </div>
        )}

        {rapidos.length > 0 && (
          <div className="vf-rapidos">
            {rapidos.map(x => <button key={x.texto} type="button" onClick={x.aplicar}>{x.texto}</button>)}
          </div>
        )}

        <div className={`vf-resultado${r?.error ? ' vf-error' : ''}`} aria-live="polite">
          {!r ? (
            <span className="vf-ayuda">
              {modo === 'peso' ? 'Ingresá la cantidad que pide el cliente.' : 'Ingresá cuánto quiere gastar el cliente.'}
            </span>
          ) : r.error && !r.base ? (
            <span>{r.error}</span>
          ) : r.error ? (
            // El único error que trae la cantidad calculada es que no alcanza el stock.
            <div className="vf-falta" role="alert">
              <AlertTriangle size={26} aria-hidden="true" />
              <div>
                <strong>Pusiste {formatoCantidad(r.base, unidadBase)} y {enCarrito > 0 ? 'quedan' : 'hay'} {formatoCantidad(disponible, unidadBase)}</strong>
                <span>{enCarrito > 0 ? `Ya hay ${formatoCantidad(enCarrito, unidadBase)} de este producto en el carrito. ` : ''}Corregí la cantidad para poder agregarlo.</span>
              </div>
            </div>
          ) : (
            <>
              <div className="vf-linea">
                <b>{formatoCantidad(r.base, unidadBase)}</b>
                <span>× {money(precioBase)}/{etiqueta}</span>
                <strong>= {money(r.total)}</strong>
              </div>
              <small>Se descuentan {Number(r.base).toLocaleString('es-AR', { minimumFractionDigits: 3 })} {etiqueta} del stock.</small>
              {r.ajustado && (
                <small className="vf-aviso">
                  El peso se redondeó al {tipo === 'litro' ? 'ml' : 'gramo'}: se cobrará {money(r.total)} en lugar de {money(importe)}.
                </small>
              )}
            </>
          )}
        </div>

        <button type="submit" className="vf-agregar" disabled={!valido}>
          {editando ? 'Actualizar carrito' : 'Agregar al carrito'}
        </button>
        <small className="vf-nota">Las promociones se aplican en el total del carrito.</small>
      </form>
    </div>
  );
}
