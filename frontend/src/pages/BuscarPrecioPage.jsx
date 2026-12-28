import React, { useState } from 'react';
import { ScanLine, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useResource, cantidad } from '../components/ComercioUI';
import { catalogoGuardado } from '../services/offline';
import { coincideProducto, nombreProducto } from '../services/productoDescripcion';
import { useLectorCodigo } from '../services/lectorCodigo';
import { mensajeFacil, pesos, textoQuedan } from '../services/mensajesFaciles';
import { separarCortes } from '../services/carniceria';
import CamaraEscaner from '../components/CamaraEscaner';
import ImagenProducto from '../components/ImagenProducto';

export default function BuscarPrecioPage() {
  const { usuario } = useAuth();
  const recurso = useResource('/productos');
  const productos = separarCortes(recurso.data?.productos || catalogoGuardado(usuario)?.productos || []);
  const [q, setQ] = useState('');
  const [camara, setCamara] = useState(false);
  const texto = q.trim();
  const hallados = texto.length < 2 ? [] : productos.filter(p => coincideProducto(p, texto) || (p.presentaciones || []).some(pr => (pr.codigos || []).some(c => String(c.codigo) === texto))).slice(0, 12);
  const leer = codigo => { setQ(codigo); setCamara(false); };
  useLectorCodigo(leer);
  return (
    <div className="mf-pagina">
      <h1>Buscar precio</h1>
      <label className="mf-campo">Escaneá el producto o escribí el nombre
        <input autoFocus autoComplete="off" value={q} onChange={e => setQ(e.target.value)} aria-label="Escaneá el producto o escribí el nombre" />
      </label>
      <div className="mf-botones">
        <button type="button" className="mf-btn" onClick={() => setCamara(c => !c)}><ScanLine size={26} aria-hidden="true" /> {camara ? 'Cerrar la cámara' : 'Escanear con la cámara'}</button>
        {q && <button type="button" className="mf-btn" onClick={() => setQ('')}><X size={26} aria-hidden="true" /> Buscar otro</button>}
      </div>
      {camara && <CamaraEscaner onCodigo={leer} onCerrar={() => setCamara(false)} />}
      {recurso.error && !productos.length && <p className="error" role="alert">{mensajeFacil(recurso.error)}</p>}
      <div className="mf-precios" aria-live="polite">
        {hallados.map(p => (
          <article key={p.clave || p.id} className="mf-tarjeta mf-precio-tarjeta">
            <ImagenProducto src={p.imagen} alt="" className="mf-foto-producto" />
            <div>
              <h2>{nombreProducto(p)}</h2>
              {(p.presentaciones?.length ? p.presentaciones : [{ id: 0, nombre: p.unidadBase, precioVenta: p.precioVenta }]).filter(pr => pr.activo !== false).map(pr => (
                <p key={pr.id} className="mf-precio-linea"><span>Precio de venta ({pr.nombre})</span> <strong>{pesos(pr.precioVenta)}</strong></p>
              ))}
              <p>{textoQuedan(p)}</p>
            </div>
          </article>
        ))}
        {texto.length >= 2 && !hallados.length && recurso.data && <p className="mf-aviso">No lo encontré. Probá con otra palabra del nombre.</p>}
      </div>
    </div>
  );
}
