import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, History, MessageCircle, Minus, Pencil, Plus, Printer, Receipt, Scale, ScanLine, ShoppingCart, Trash2 } from 'lucide-react';
import ImagenProducto from '../ImagenProducto';
import PagoEfectivo, { VueltoEfectivo } from '../PagoEfectivo';
import { cantidad as formatoNumero } from '../ComercioUI';
import { nombreProducto } from '../../services/productoDescripcion';
import { esSuelto, formatoCantidad, textoSuelto } from '../../services/ventaFraccionada';
import { enlaceWhatsApp, imprimirTicket } from '../../services/ticketVenta';
import { mensajeFacil, pesos, textoQuedan } from '../../services/mensajesFaciles';

const COMO_PAGA = {
  efectivo: 'en efectivo', transferencia: 'por transferencia', debito: 'con débito', credito: 'con crédito',
  mercado_pago: 'con Mercado Pago', mixto: 'una parte en efectivo y otra por transferencia'
};

/**
 * Venta en 3 pasos para el modo fácil. No tiene lógica propia: el carrito, el total, el vuelto, el stock, la caja y
 * el cobro son los mismos de la pantalla de Ventas, que los pasa en `v`.
 */
export default function VentaFacil({ v }) {
  const [cuantos, setCuantos] = useState(12);
  const { cart, paso, setPaso, medio, total, confirmacion, faltantesLinea } = v;
  const hayFaltantes = faltantesLinea.some(Boolean);
  const cuenta = v.online && cart.length > 0 && v.calculando;
  const volver = (a, texto) => <button type="button" className="mf-btn" onClick={() => { setPaso(a); window.scrollTo(0, 0); }}><ArrowLeft size={26} aria-hidden="true" /> {texto}</button>;
  const seguir = (a, texto, puede) => <button type="button" className="mf-btn mf-btn-principal" disabled={!puede} onClick={() => { setPaso(a); window.scrollTo(0, 0); }}>{texto} <ArrowRight size={26} aria-hidden="true" /></button>;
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
        const falta = faltantesLinea[index], nombre = nombreProducto(i.producto), pesable = i.presentacion.permiteDecimal === true;
        return (
          <li key={`${i.producto.id}-${i.presentacion.id}`} data-linea={`${i.producto.id}-${i.presentacion.id}`} className={falta ? 'mf-falta' : ''}>
            <ImagenProducto src={i.producto.imagen} className="mf-foto-chica" />
            <div className="mf-linea-texto"><strong>{nombre}</strong><span>{esSuelto(i.producto, i.presentacion) ? `Suelto · ${pesos(textoSuelto(i.producto, i.presentacion).precio)} ${textoSuelto(i.producto, i.presentacion).porUnidad}` : `${i.presentacion.nombre} · ${pesos(i.presentacion.precioVenta)}`}</span>{v.promoDe(i) && <span className="mf-promo">{v.promoDe(i)}</span>}{i.precioManual && <span>Precio cambiado{i.autorizo ? ` · autorizó ${i.autorizo}` : ''}</span>}</div>
            <strong className="mf-linea-total">{pesos(v.totalDe(i))}</strong>
            <div className="mf-linea-botones">
              {pesable ? (
                <button type="button" className="mf-btn" onClick={() => v.editarPeso(index)}><Scale size={24} aria-hidden="true" /> {formatoCantidad(Number(i.cantidad) * Number(i.presentacion.factor || 1), i.producto.unidadBase || i.producto.unidadVenta)} · Cambiar</button>
              ) : (
                <div className="mf-cantidad">
                  <button type="button" aria-label={`Uno menos de ${nombre}`} disabled={Number(i.cantidad) <= 1} onClick={() => v.pasoCantidad(index, -1)}><Minus size={26} aria-hidden="true" /></button>
                  <input aria-label={`Cantidad de ${nombre}`} type="number" inputMode="numeric" min="1" value={i.cantidad} onChange={e => v.cambiarCantidad(index, e.target.value)} />
                  <button type="button" aria-label={`Uno más de ${nombre}`} onClick={() => v.pasoCantidad(index, 1)}><Plus size={26} aria-hidden="true" /></button>
                </div>
              )}
              <button type="button" className="mf-btn" onClick={() => v.quitar(index)}><Trash2 size={24} aria-hidden="true" /> Sacar</button>
              {i.precioManual
                ? <button type="button" className="mf-btn" onClick={() => v.volverPrecio(index)}>Volver al precio normal</button>
                : <button type="button" className="mf-btn" onClick={() => v.cambiarPrecio(index)}><Pencil size={24} aria-hidden="true" /> Cambiar precio</button>}
            </div>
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
        <p className="mf-paso">Paso 2 de 3</p>
        <h1>¿Cómo paga?</h1>
        {avisos}
        <div className="mf-medios" role="group" aria-label="Medio de pago">
          {v.medios.map(([id, texto]) => {
            const Icono = v.iconoMedio[id];
            return <button key={id} type="button" aria-pressed={medio === id} className={`mf-btn${medio === id ? ' mf-elegido' : ''}`} onClick={() => v.setMedio(id)}><Icono size={28} aria-hidden="true" /> {texto}</button>;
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
        {barra(<>{volver('elegir', 'Volver a los productos')}{seguir('confirmar', 'Seguir', v.pagoListo && !hayFaltantes && cart.length > 0)}</>)}
      </div>
    );
  }

  if (paso === 'confirmar' && cart.length > 0) {
    const a = medio === 'fiado' ? v.clienteFiado?.nombre : null;
    return (
      <div className="mf-pagina mf-con-barra">
        <p className="mf-paso">Paso 3 de 3</p>
        <h1>¿Está todo bien?</h1>
        {avisos}
        <div className="mf-tarjeta">
          <p className="mf-resumen">{a ? <>Vas a fiarle <strong>{pesos(total)}</strong> a <strong>{a}</strong></> : <>Vas a cobrar <strong>{pesos(total)}</strong> {COMO_PAGA[medio]}</>}</p>
          {v.vuelto !== null && <p className="mf-vuelto">Le das de vuelto <strong>{pesos(v.vuelto)}</strong></p>}
          {medio === 'mixto' && v.mixtoValido && <p>{pesos(total - v.transferencia)} en efectivo y {pesos(v.transferencia)} por transferencia.</p>}
          <ul className="mf-resumen-lista">{cart.map(i => <li key={`${i.producto.id}-${i.presentacion.id}`}><span>{formatoNumero(i.cantidad)} × {nombreProducto(i.producto)}</span> <strong>{pesos(v.totalDe(i))}</strong></li>)}{v.descuentos > 0 && <li><span>Descuentos y promociones</span> <strong>− {pesos(v.descuentos)}</strong></li>}</ul>
        </div>
        {v.campoDescuento}
        {barra(<>{volver('pagar', 'Volver')}<button type="button" className="mf-btn mf-btn-principal" disabled={!v.puedeConfirmar} onClick={v.confirmar}><CheckCircle2 size={26} aria-hidden="true" /> {v.busy ? 'Guardando…' : cuenta ? 'Haciendo la cuenta…' : medio === 'fiado' ? 'Sí, fiar' : 'Sí, cobrar'}</button></>)}
      </div>
    );
  }

  return (
    <div className="mf-pagina mf-con-barra">
      <p className="mf-paso">Paso 1 de 3</p>
      <h1>¿Qué lleva?</h1>
      {avisos}
      <label className="mf-campo">Escaneá el producto o escribí el nombre
        <input ref={v.buscadorRef} aria-label="Escaneá el producto o escribí el nombre" autoComplete="off" value={v.q} onChange={e => { v.setQ(e.target.value); setCuantos(12); }} onKeyDown={v.enterBusqueda} />
      </label>
      <button type="button" className="mf-btn" onClick={v.abrirCamara}><ScanLine size={26} aria-hidden="true" /> Escanear con la cámara</button>
      {cart.length > 0 && <section aria-label="Venta"><h2><ShoppingCart size={26} aria-hidden="true" /> Lleva {cart.length} producto{cart.length === 1 ? '' : 's'}</h2>{lineas}</section>}
      <section aria-label="Productos">
        <h2>{v.q.trim() ? 'Encontré esto' : 'Tus productos'}</h2>
        <div className="mf-productos">
          {v.visible.slice(0, cuantos).map(p => (
            <article key={p.id} className="mf-tarjeta mf-producto">
              <ImagenProducto src={p.imagen} className="mf-foto-producto" />
              <h3>{nombreProducto(p)}</h3>
              <p>{textoQuedan(p)}</p>
              {(p.presentaciones || []).filter(pr => pr.activo !== false).map(pr => (
                <button key={pr.id} type="button" className="mf-btn mf-agregar" disabled={!(Number(p.stock) > 0)} aria-label={`Agregar ${nombreProducto(p)} - ${pr.nombre}`} onClick={() => (pr.permiteDecimal ? v.fraccionar(p, pr) : v.add(p, pr))}>
                  <Plus size={24} aria-hidden="true" /> <span>{esSuelto(p, pr) ? textoSuelto(p, pr).nombre : pr.nombre}</span> <strong>{esSuelto(p, pr) ? `${pesos(textoSuelto(p, pr).precio)} ${textoSuelto(p, pr).porUnidad}` : pesos(pr.precioVenta)}</strong>
                </button>
              ))}
            </article>
          ))}
        </div>
        {!v.visible.length && <p className="mf-aviso">No lo encontré. Probá con otra palabra del nombre.</p>}
        {v.visible.length > cuantos && <button type="button" className="mf-btn" onClick={() => setCuantos(c => c + 12)}><Plus size={26} aria-hidden="true" /> Mostrar más productos</button>}
      </section>
      <button type="button" className="mf-btn" onClick={v.verHechas}><History size={26} aria-hidden="true" /> Ver las ventas hechas</button>
      {barra(seguir('pagar', 'Seguir', cart.length > 0 && !hayFaltantes))}
    </div>
  );
}
