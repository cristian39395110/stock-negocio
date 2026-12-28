import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Ellipsis, History, MessageCircle, Minus, Pencil, Plus, Printer, Receipt, Scale, ScanLine, Scissors, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import ImagenProducto from '../ImagenProducto';
import { colorProducto, iconoProducto } from './iconoProducto';
import PagoEfectivo, { VueltoEfectivo } from '../PagoEfectivo';
import { cantidad as formatoNumero } from '../ComercioUI';
import { nombreProducto } from '../../services/productoDescripcion';
import { esSuelto, formatoCantidad, textoSuelto } from '../../services/ventaFraccionada';
import { enlaceWhatsApp, imprimirTicket } from '../../services/ticketVenta';
import { nombreRes } from '../../services/carniceria';
import { mensajeFacil, pesos, textoQuedan } from '../../services/mensajesFaciles';

const COMO_PAGA = {
  efectivo: 'en efectivo', transferencia: 'por transferencia', debito: 'con débito', credito: 'con crédito',
  mercado_pago: 'con Mercado Pago', mixto: 'una parte en efectivo y otra por transferencia'
};

// Desde 900 px "Lo que lleva" va fijo a la derecha; en pantallas más chicas se abre desde la barra de abajo.
function usePantallaAncha() {
  const consulta = window.matchMedia('(min-width: 900px)');
  const [ancha, setAncha] = useState(consulta.matches);
  useEffect(() => {
    const cambio = e => setAncha(e.matches);
    consulta.addEventListener('change', cambio);
    return () => consulta.removeEventListener('change', cambio);
  }, []);
  return ancha;
}

/** Foto entera del producto; si no hay, un ícono según lo que es. */
function FotoProductoFacil({ producto }) {
  const Icono = iconoProducto(producto);
  return <ImagenProducto src={producto.imagen} className="mf-p-foto" alternativa={<span className={`mf-p-foto mf-p-icono mf-t-${colorProducto(producto)}`} aria-hidden="true"><Icono size={40} /></span>} />;
}

/**
 * Tarjeta de un producto. Si se vende de una sola forma, toda la tarjeta agrega; si no, un botón por forma
 * ("Por kilo $1.400" y "Bolsa $19.200").
 */
function TarjetaProducto({ producto: p, onElegir, colgada, onCortar }) {
  const formas = (p.presentaciones || []).filter(pr => pr.activo !== false), hay = Number(p.stock) > 0;
  const sueltas = formas.filter(pr => esSuelto(p, pr));
  const datos = pr => {
    if (!esSuelto(p, pr)) {
      // "Bolsa 15 kg" al lado de "Por kilo" se lee mejor como "Bolsa": el tamaño ya está en el nombre del producto.
      const corto = sueltas.length === 1 && formas.length === 2 ? pr.nombre.replace(/\s+(de\s+)?\d[\d.,]*\s*(kg|kilos?|l|lts?|litros?)\.?$/i, '') : pr.nombre;
      return { nombre: corto || pr.nombre, precio: pesos(pr.precioVenta) };
    }
    const t = textoSuelto(p, pr);
    return sueltas.length > 1 ? { nombre: pr.nombre, precio: pesos(pr.precioVenta) } : { nombre: t.porUnidad === 'el litro' ? 'Por litro' : 'Por kilo', precio: pesos(t.precio), unidad: t.porUnidad };
  };
  const etiqueta = pr => `Agregar ${nombreProducto(p)} - ${pr.nombre}`;
  const arriba = <span className="mf-p-arriba"><FotoProductoFacil producto={p} /><span className="mf-p-texto"><b>{nombreProducto(p)}</b><span>{textoQuedan(p)}</span></span></span>;
  // Carnicería: el corte se terminó, pero hay una media res colgada de donde sacarlo.
  if (colgada) {
    return (
      <button type="button" className="mf-producto mf-producto-entero mf-sin-cortar" onClick={() => onCortar(p)}>
        <span className="mf-p-arriba"><FotoProductoFacil producto={p} /><span className="mf-p-texto"><b>{nombreProducto(p)}</b><span>Sin cortar. Hay en {nombreRes(colgada)}</span></span></span>
        <span className="mf-p-precio"><strong>Sacar y pesar</strong> <Scissors size={26} aria-hidden="true" /></span>
      </button>
    );
  }
  if (formas.length === 1) {
    const d = datos(formas[0]);
    return (
      <button type="button" className="mf-producto mf-producto-entero" disabled={!hay} aria-label={etiqueta(formas[0])} onClick={() => onElegir(p, formas[0])}>
        {arriba}
        <span className="mf-p-precio"><strong>{d.precio}{d.unidad ? ` ${d.unidad}` : ''}</strong> {hay && <Plus size={28} aria-hidden="true" />}</span>
      </button>
    );
  }
  return (
    <article className="mf-producto">
      {arriba}
      <div className="mf-p-formas">
        {formas.map(pr => { const d = datos(pr); return <button key={pr.id} type="button" disabled={!hay} aria-label={etiqueta(pr)} onClick={() => onElegir(p, pr)}><span>{d.nombre}</span> <strong>{d.precio}</strong></button>; })}
      </div>
    </article>
  );
}

/**
 * Venta en 3 pasos para el modo fácil. No tiene lógica propia: el carrito, el total, el vuelto, el stock, la caja y
 * el cobro son los mismos de la pantalla de Ventas, que los pasa en `v`.
 */
export default function VentaFacil({ v }) {
  const [cuantos, setCuantos] = useState(12);
  const { cart, paso, setPaso, medio, total, confirmacion, faltantesLinea } = v;
  const hayFaltantes = faltantesLinea.some(Boolean);
  const ancha = usePantallaAncha();
  const [abierto, setAbierto] = useState(false), [menu, setMenu] = useState(null);
  const verLleva = abierto && !ancha && paso === 'elegir' && !confirmacion;
  // Si algo no alcanza, en el celular se abre el carrito: ahí se corrige.
  useEffect(() => { if (hayFaltantes && paso === 'elegir') setAbierto(true); }, [hayFaltantes, paso]);
  useEffect(() => { if (!cart.length) setAbierto(false); }, [cart.length]);
  useEffect(() => {
    if (!verLleva) return undefined;
    const previo = document.body.style.overflow, tecla = e => { if (e.key === 'Escape' && !document.querySelector('.vf-fondo')) setAbierto(false); };
    document.body.style.overflow = 'hidden'; window.addEventListener('keydown', tecla);
    return () => { document.body.style.overflow = previo; window.removeEventListener('keydown', tecla); };
  }, [verLleva]);
  const cuenta = v.online && cart.length > 0 && v.calculando;
  const volver = (a, texto) => <button type="button" className="mf-btn" onClick={() => { setPaso(a); window.scrollTo(0, 0); }}><ArrowLeft size={26} aria-hidden="true" /> {texto}</button>;
  const seguir = (a, texto, puede) => <button type="button" className="mf-btn mf-btn-principal" disabled={!puede} onClick={() => { setPaso(a); window.scrollTo(0, 0); }}>{texto} <ArrowRight size={26} aria-hidden="true" /></button>;
  const titulo = (texto, n) => <div className="mf-titulo"><h1>{texto}</h1><p className="mf-paso">Paso {n} de 3</p></div>;
  const barra = botones => (
    <div className="mf-barra-total">
      <p className="mf-total"><span>{medio === 'fiado' && paso !== 'elegir' ? 'Total a fiar' : 'Total'}</span> <strong>{pesos(total)}</strong></p>
      <div className="mf-botones">{botones}</div>
    </div>
  );
  const errores = [v.errorVisible, v.errorCobro].filter(Boolean);
  const avisos = <>
    {errores.map(e => <p key={e} className="error" role="alert">{mensajeFacil(e)}</p>)}
    {v.cajaCerrada && <div className="mf-aviso mf-aviso-rojo" role="alert"><p>La caja está cerrada. Para vender primero hay que abrirla. Lo que cargaste no se pierde.</p><Link className="mf-btn" to="/caja">Abrir la caja</Link></div>}
    {hayFaltantes && paso !== 'elegir' && <div className="mf-aviso mf-aviso-rojo" role="alert"><p>De un producto no alcanza lo que hay. Volvé a los productos y te digo cuántos quedan.</p><button type="button" className="mf-btn" onClick={() => setPaso('elegir')}>Volver a los productos</button></div>}
    {!v.online && <p className="mf-aviso" role="status">No hay internet. Podés vender igual: se guarda acá y se sube sola cuando vuelva.</p>}
    {v.bloqueoSinClave && <p className="error" role="alert">{v.bloqueoSinClave}</p>}
  </>;

  if (confirmacion) {
    return (
      <div className="mf-pagina mf-listo" role="status">
        <CheckCircle2 size={80} aria-hidden="true" />
        <h1>Listo, venta guardada</h1>
        <p className="mf-resumen">{confirmacion.fiado ? 'Fiaste' : 'Cobraste'} <strong>{pesos(confirmacion.total)}</strong></p>
        {confirmacion.vuelto != null && <p className="mf-vuelto">Vuelto <strong>{pesos(confirmacion.vuelto)}</strong></p>}
        {confirmacion.fiado && <p>{confirmacion.titulo}. {confirmacion.detalle}</p>}
        <div className="mf-botones">
          <button type="button" className="mf-btn mf-btn-principal" onClick={() => { setPaso('elegir'); v.nuevaVenta(); }}><Plus size={26} aria-hidden="true" /> Nueva venta</button>
          {confirmacion.ticket && <button type="button" className="mf-btn" onClick={() => imprimirTicket(confirmacion.ticket)}><Printer size={26} aria-hidden="true" /> Imprimir ticket</button>}
          {confirmacion.ticket && <a className="mf-btn" href={enlaceWhatsApp(confirmacion.ticket, confirmacion.telefono)} target="_blank" rel="noreferrer"><MessageCircle size={26} aria-hidden="true" /> Mandar por WhatsApp</a>}
          {v.puedeFacturar && confirmacion.venta && <button type="button" className="mf-btn" onClick={v.facturar}><Receipt size={26} aria-hidden="true" /> Hacer factura</button>}
        </div>
      </div>
    );
  }

  const lineas = (
    <ul className="mf-carrito" aria-label="Lo que estás vendiendo">
      {cart.map((i, index) => {
        const falta = faltantesLinea[index], nombre = nombreProducto(i.producto), pesable = i.presentacion.permiteDecimal === true, clave = `${i.producto.id}-${i.presentacion.id}`;
        return (
          <li key={`${i.producto.id}-${i.presentacion.id}`} data-linea={`${i.producto.id}-${i.presentacion.id}`} className={falta ? 'mf-falta' : ''}>
            <div className="mf-linea-texto"><strong>{nombre}</strong><span>{esSuelto(i.producto, i.presentacion) ? `Suelto · ${pesos(textoSuelto(i.producto, i.presentacion).precio)} ${textoSuelto(i.producto, i.presentacion).porUnidad}` : `${i.presentacion.nombre} · ${pesos(i.presentacion.precioVenta)}`}</span>{v.promoDe(i) && <span className="mf-promo">{v.promoDe(i)}</span>}{i.precioManual && <span>Precio cambiado{i.autorizo ? ` · autorizó ${i.autorizo}` : ''}</span>}</div>
            <strong className="mf-linea-total">{pesos(v.totalDe(i))}</strong>
            <div className="mf-linea-botones">
              {pesable ? (
                <button type="button" className="mf-btn" aria-label={`Cambiar cantidad de ${nombre}: ${formatoCantidad(Number(i.cantidad) * Number(i.presentacion.factor || 1), i.producto.unidadBase || i.producto.unidadVenta)}`} onClick={() => v.editarPeso(index)}><Scale size={24} aria-hidden="true" /> {formatoCantidad(Number(i.cantidad) * Number(i.presentacion.factor || 1), i.producto.unidadBase || i.producto.unidadVenta)}</button>
              ) : (
                <div className="mf-cantidad">
                  <button type="button" aria-label={`Uno menos de ${nombre}`} disabled={Number(i.cantidad) <= 1} onClick={() => v.pasoCantidad(index, -1)}><Minus size={26} aria-hidden="true" /></button>
                  <input aria-label={`Cantidad de ${nombre}`} type="number" inputMode="numeric" min="1" value={i.cantidad} onChange={e => v.cambiarCantidad(index, e.target.value)} />
                  <button type="button" aria-label={`Uno más de ${nombre}`} onClick={() => v.pasoCantidad(index, 1)}><Plus size={26} aria-hidden="true" /></button>
                </div>
              )}
              <button type="button" className="mf-btn" onClick={() => v.quitar(index)}><Trash2 size={24} aria-hidden="true" /> Sacar</button>
              <button type="button" className="mf-btn mf-puntos" aria-label={`Más opciones de ${nombre}`} aria-expanded={menu === clave} onClick={() => setMenu(m => (m === clave ? null : clave))}><Ellipsis size={28} aria-hidden="true" /></button>
            </div>
            {menu === clave && (
              <div className="mf-menu">
                {i.precioManual
                  ? <button type="button" className="mf-btn" onClick={() => { setMenu(null); v.volverPrecio(index); }}>Volver al precio normal</button>
                  : <button type="button" className="mf-btn" onClick={() => { setMenu(null); v.cambiarPrecio(index); }}><Pencil size={24} aria-hidden="true" /> Cambiar precio</button>}
              </div>
            )}
            {v.edicionPrecio(index)}
            {falta && (
              <div className="mf-aviso mf-aviso-rojo" role="alert">
                {falta.hay > 0 ? <>
                  <p>Quedan {falta.textoHay} y pusiste {falta.textoPedida}. ¿Vendemos {falta.textoHay}?</p>
                  <button type="button" className="mf-btn mf-btn-principal" onClick={() => v.cambiarCantidad(index, falta.valor)}>Sí, vender {falta.textoHay}</button>
                </> : <><p>No queda ninguno de {nombre}. Hay que sacarlo de la venta.</p><button type="button" className="mf-btn" onClick={() => v.quitar(index)}>Sacarlo</button></>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  if (paso === 'pagar') {
    return (
      <div className="mf-pagina mf-con-barra">
        {titulo('¿Cómo paga?', 2)}
        {avisos}
        <div className="mf-pago">
        <div className="mf-medios" role="group" aria-label="Medio de pago">
          {v.medios.map(([id, texto]) => {
            const Icono = v.iconoMedio[id];
            return <button key={id} type="button" aria-pressed={medio === id} data-medio={id} className={`mf-btn${medio === id ? ' mf-elegido' : ''}`} onClick={() => v.setMedio(id)}><Icono size={28} aria-hidden="true" /> {texto}</button>;
          })}
        </div>
        {medio === 'efectivo' && <div className="mf-tarjeta"><PagoEfectivo pago={v.pagoEfectivo} onCambiar={v.setPagoEfectivo} totalCentavos={v.totalCentavos} titulo="¿Con cuánto paga?" /><VueltoEfectivo resultado={v.resultadoEfectivo} /></div>}
        {medio === 'mixto' && (
          <div className="mf-tarjeta">
            <label className="mf-campo">¿Cuánto paga en efectivo?<input inputMode="decimal" value={v.efectivoMixto} onChange={e => v.setEfectivoMixto(e.target.value)} /></label>
            {v.mixtoValido ? <p>El resto por transferencia: <strong>{pesos(v.transferencia)}</strong></p> : v.efectivoMixto.trim() !== '' && <p className="error" role="alert">Tiene que ser más que cero y menos que {pesos(total)}.</p>}
          </div>
        )}
        {medio === 'fiado' && <div className="mf-tarjeta">{v.selectorFiado}</div>}
        </div>
        {barra(<>{volver('elegir', 'Volver a los productos')}{seguir('confirmar', 'Seguir', v.pagoListo && !hayFaltantes && cart.length > 0)}</>)}
      </div>
    );
  }

  if (paso === 'confirmar' && cart.length > 0) {
    const a = medio === 'fiado' ? v.clienteFiado?.nombre : null;
    return (
      <div className="mf-pagina mf-con-barra">
        {titulo('¿Está todo bien?', 3)}
        {avisos}
        <div className="mf-tarjeta">
          <p className="mf-resumen">{a ? <>Vas a fiarle <strong>{pesos(total)}</strong> a <strong>{a}</strong></> : <>Vas a cobrar <strong>{pesos(total)}</strong> {COMO_PAGA[medio]}</>}</p>
          {v.vuelto !== null && <p className="mf-vuelto">Le das de vuelto <strong>{pesos(v.vuelto)}</strong></p>}
          {medio === 'mixto' && v.mixtoValido && <p>{pesos(total - v.transferencia)} en efectivo y {pesos(v.transferencia)} por transferencia.</p>}
          <ul className="mf-resumen-lista">{cart.map(i => <li key={`${i.producto.id}-${i.presentacion.id}`}><span>{esSuelto(i.producto, i.presentacion) ? formatoCantidad(Number(i.cantidad) * Number(i.presentacion.factor || 1), i.producto.unidadBase || i.producto.unidadVenta) : formatoNumero(i.cantidad)} × {nombreProducto(i.producto)}</span> <strong>{pesos(v.totalDe(i))}</strong></li>)}{v.descuentos > 0 && <li><span>Descuentos y promociones</span> <strong>− {pesos(v.descuentos)}</strong></li>}</ul>
        </div>
        {v.campoDescuento}
        {barra(<>{volver('pagar', 'Volver')}<button type="button" className="mf-btn mf-btn-principal" disabled={!v.puedeConfirmar} onClick={v.confirmar}><CheckCircle2 size={26} aria-hidden="true" /> {v.busy ? 'Guardando…' : cuenta ? 'Haciendo la cuenta…' : medio === 'fiado' ? 'Sí, fiar' : 'Sí, cobrar'}</button></>)}
      </div>
    );
  }

  const lleva = cart.length ? `Lleva ${cart.length} producto${cart.length === 1 ? '' : 's'}` : 'Lo que lleva';
  return (
    <div className="mf-pagina mf-vender">
      <div className="mf-elegir">
        {titulo('¿Qué lleva?', 1)}
        {avisos}
        <div className="mf-buscar">
          <label>
            <Search size={24} aria-hidden="true" />
            <input ref={v.buscadorRef} aria-label="Escaneá el producto o escribí el nombre" placeholder={ancha ? 'Escaneá o escribí el nombre' : 'Buscar producto'} autoComplete="off" value={v.q} onChange={e => { v.setQ(e.target.value); setCuantos(12); }} onKeyDown={v.enterBusqueda} />
          </label>
          <button type="button" className="mf-btn" aria-label="Escanear con la cámara" onClick={v.abrirCamara}><ScanLine size={26} aria-hidden="true" /> Cámara</button>
        </div>
        <section aria-label="Productos">
          <h2>{v.q.trim() ? 'Encontré esto' : 'Tus productos'}</h2>
          <div className="mf-productos">
            {v.visible.slice(0, cuantos).map(p => <TarjetaProducto key={p.clave || p.id} producto={p} colgada={v.sinCortar(p)} onCortar={v.cortar} onElegir={(x, pr) => (pr.permiteDecimal ? v.fraccionar(x, pr) : v.add(x, pr))} />)}
          </div>
          {!v.visible.length && <p className="mf-aviso">No lo encontré. Probá con otra palabra del nombre.</p>}
        </section>
        <div className="mf-botones">
          {v.visible.length > cuantos && <button type="button" className="mf-btn" onClick={() => setCuantos(c => c + 12)}><Plus size={26} aria-hidden="true" /> Mostrar más productos</button>}
          {v.puedeCortar && <button type="button" className="mf-btn" onClick={() => v.cortar(null)}><Scissors size={26} aria-hidden="true" /> Sacar un corte</button>}
          <button type="button" className="mf-btn" onClick={v.verHechas}><History size={26} aria-hidden="true" /> Ver las ventas hechas</button>
        </div>
      </div>

      {verLleva && <div className="mf-velo" role="presentation" onClick={() => setAbierto(false)} />}
      <section className={`mf-lleva${verLleva ? ' mf-abierto' : ''}`} aria-label="Lo que lleva">
        <div className="mf-lleva-cab">
          <ShoppingCart size={26} aria-hidden="true" /> <h2>{lleva}</h2>
          {!ancha && <button type="button" className="mf-btn" onClick={() => setAbierto(false)}><X size={26} aria-hidden="true" /> Cerrar</button>}
        </div>
        {cart.length ? lineas : <div className="mf-lleva-vacio"><ShoppingCart size={48} aria-hidden="true" /><p>Todavía no hay productos.</p></div>}
        <div className="mf-lleva-pie">
          {ancha
            ? <p className="mf-total"><span>Total</span> <strong>{pesos(total)}</strong></p>
            : <button type="button" className="mf-total" aria-expanded={verLleva} onClick={() => setAbierto(a => !a)}><span><ShoppingCart size={22} aria-hidden="true" /> {cart.length ? `Lleva ${cart.length}` : 'Total'} {verLleva ? <ChevronDown size={22} aria-hidden="true" /> : <ChevronUp size={22} aria-hidden="true" />}</span> <strong>{pesos(total)}</strong></button>}
          {seguir('pagar', 'Seguir', cart.length > 0 && !hayFaltantes)}
        </div>
      </section>
    </div>
  );
}
