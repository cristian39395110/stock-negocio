import React, { useEffect, useRef, useState } from 'react';

// Mapa para marcar dónde está el negocio cuando el GPS no la toma (por ejemplo en una compu).
// Se busca la dirección (o el nombre del lugar), se toca el mapa encima del local o se arrastra el pin.
// Usa Leaflet + OpenStreetMap (gratis, sin clave). Leaflet se descarga recién cuando se abre el mapa.

const CENTRO_ARGENTINA = [-34.6, -64.2];

// Si en el buscador pegan coordenadas o un enlace largo de Google Maps, se usan directo.
// Devuelve { latitud, longitud } o null.
export function leerCoordenadas(texto) {
  let t = String(texto || '').trim();
  if (!t) return null;
  try { t = decodeURIComponent(t); } catch { /* se usa tal cual */ }
  const num = s => Number(String(s).replace(',', '.'));
  let lat, lng;
  const dms = t.match(/(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.,]+)\s*(?:"|″|'')?\s*([NS])[\s,;]+(\d+)\s*°\s*(\d+)\s*['′]\s*([\d.,]+)\s*(?:"|″|'')?\s*([EOW])/i);
  const m = t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
    || t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
    || t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
    || t.match(/^\(?\s*(-?\d+\.\d+)\s*[,;\s]\s*(-?\d+\.\d+)\s*\)?$/)
    || t.match(/^\(?\s*(-?\d+,\d+)\s*[;\s]\s*(-?\d+,\d+)\s*\)?$/)
    || t.match(/^\(?\s*(-?\d+,\d+)\s*,\s+(-?\d+,\d+)\s*\)?$/);
  if (dms) {
    lat = (Number(dms[1]) + Number(dms[2]) / 60 + num(dms[3]) / 3600) * (/S/i.test(dms[4]) ? -1 : 1);
    lng = (Number(dms[5]) + Number(dms[6]) / 60 + num(dms[7]) / 3600) * (/[OW]/i.test(dms[8]) ? -1 : 1);
  } else if (m) { lat = num(m[1]); lng = num(m[2]); }
  else return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  return { latitud: Number(lat.toFixed(7)), longitud: Number(lng.toFixed(7)) };
}

async function buscarLugares(texto) {
  const pedir = async soloArgentina => {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=es'
      + (soloArgentina ? '&countrycodes=ar' : '') + '&q=' + encodeURIComponent(texto);
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('El buscador del mapa no respondió. Probá de nuevo en un momento, o tocá directamente el mapa.');
    return r.json();
  };
  let lista = await pedir(true);
  if (!lista.length) lista = await pedir(false);
  // El nombre completo de OpenStreetMap es larguísimo (barrio, municipio, departamento, CP…): se muestran las primeras partes.
  const corto = n => String(n || '').split(',').map(s => s.trim()).filter(s => s && !/^[A-Z]?\d{4}[A-Z]{0,3}$/.test(s) && s !== 'Argentina').slice(0, 4).join(', ');
  return lista.map(l => ({ nombre: corto(l.display_name),latitud: Number(l.lat), longitud: Number(l.lon), tipo: l.addresstype || l.type }));
}

export default function MapaUbicacion({ valor, onChange, buscarAlAbrir = '' }) {
  const caja = useRef(null);
  const mapa = useRef(null);
  const pin = useRef(null);
  const L = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [listo, setListo] = useState(false);
  const [texto, setTexto] = useState(buscarAlAbrir);
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState('');

  const marcar = (lat, lng) => onChangeRef.current({ latitud: Number(lat.toFixed(7)), longitud: Number(lng.toFixed(7)), manual: true, mapa: true });

  // Arma el mapa una sola vez.
  useEffect(() => {
    let vivo = true;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([mod]) => {
      if (!vivo || !caja.current) return;
      const Lf = mod.default || mod;
      L.current = Lf;
      const calles = Lf.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; colaboradores de OpenStreetMap'
      });
      const satelite = Lf.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19, attribution: 'Imágenes &copy; Esri'
      });
      const m = Lf.map(caja.current, { layers: [calles], zoomControl: true });
      m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
      Lf.control.layers({ Calles: calles, 'Satélite': satelite }, null, { position: 'topright' }).addTo(m);
      if (valor) m.setView([valor.latitud, valor.longitud], 18);
      else m.setView(CENTRO_ARGENTINA, 4);
      m.on('click', e => marcar(e.latlng.lat, e.latlng.lng));
      mapa.current = m;
      setListo(true);
    }).catch(() => vivo && setError('No se pudo cargar el mapa. Revisá la conexión a internet y volvé a abrirlo.'));
    return () => { vivo = false; mapa.current?.remove(); mapa.current = null; pin.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El pin sigue al valor elegido (por el mapa o por el GPS).
  useEffect(() => {
    const m = mapa.current, Lf = L.current;
    if (!listo || !m || !Lf) return;
    if (!valor) { pin.current?.remove(); pin.current = null; return; }
    const punto = [valor.latitud, valor.longitud];
    if (!pin.current) {
      const icono = Lf.divIcon({ className: 'prm-pin', html: '<span></span>', iconSize: [30, 42], iconAnchor: [15, 40] });
      pin.current = Lf.marker(punto, { draggable: true, icon: icono, title: 'Arrastrame encima del local', keyboard: false }).addTo(m);
      pin.current.on('dragend', () => { const p = pin.current.getLatLng(); marcar(p.lat, p.lng); });
    } else pin.current.setLatLng(punto);
    if (!m.getBounds().contains(punto)) m.setView(punto, Math.max(m.getZoom(), 17));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, valor?.latitud, valor?.longitud]);

  // Si ya había escrito la dirección, la busca sola al abrir.
  useEffect(() => { if (listo && buscarAlAbrir.trim()) buscar(buscarAlAbrir); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [listo]);

  function irA(lugar) {
    setResultados([]);
    mapa.current?.setView([lugar.latitud, lugar.longitud], 18);
    marcar(lugar.latitud, lugar.longitud);
    setAviso('Fijate que el pin quede justo encima del local. Si no, tocá el lugar correcto en el mapa o arrastrá el pin.');
  }

  async function buscar(q = texto) {
    const t = String(q || '').trim();
    if (!t) { setError('Escribí la dirección o el nombre del lugar.'); return; }
    const coords = leerCoordenadas(t);
    if (coords) { irA(coords); return; }
    setBuscando(true); setError(''); setAviso(''); setResultados([]);
    try {
      const lista = await buscarLugares(t);
      if (!lista.length) setError('No encontré esa dirección. Probá con calle, número y localidad (ej.: San Martín 1234, Rosario), o mové el mapa y tocá encima del local.');
      else if (lista.length === 1) irA(lista[0]);
      else setResultados(lista);
    } catch (e) {
      setError(e.message || 'No se pudo buscar. Probá de nuevo o tocá directamente el mapa.');
    } finally { setBuscando(false); }
  }

  return <div className="prm-mapa-caja">
    <div className="prm-ubicacion-fila">
      <input
        value={texto}
        onChange={e => setTexto(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } }}
        placeholder="Dirección o lugar. Ej.: San Martín 1234, Rosario"
        aria-label="Buscar la dirección en el mapa"
        autoComplete="off"
      />
      <button type="button" className="btn btn-secondary" onClick={() => buscar()} disabled={buscando}>{buscando ? 'Buscando…' : '🔎 Buscar'}</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {resultados.length > 0 && <div className="prm-mapa-resultados" role="list" aria-label="Lugares encontrados">
      <p className="prm-ayuda">Encontré varios. Elegí el correcto:</p>
      {resultados.map((r, i) => <button type="button" role="listitem" key={i} onClick={() => irA(r)}>📍 {r.nombre}</button>)}
    </div>}
    <div ref={caja} className="prm-mapa" aria-label="Mapa: tocá encima del local para marcarlo" />
    <p className="prm-ayuda">{aviso || (valor ? 'Si no quedó justo encima del local, tocá el lugar correcto o arrastrá el pin.' : 'Buscá la dirección o acercate con el mapa y tocá justo encima del local. Arriba a la derecha podés pasar a vista Satélite.')}</p>
  </div>;
}
