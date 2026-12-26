// Productos de ejemplo según el rubro, para la prueba gratis.
// Se crean con el mismo servicio de alta que usa la pantalla (stock inicial, envases, historial de precios),
// dentro de la transacción del alta del negocio: si algo falla, no se crea nada.
const { RUBROS } = require('../config/rubros');
const productos = require('./productoComercialService');

const UNIDAD = { unidad: 'unidad', pack: 'unidad', bolsa: 'kg', liquido: 'litro', metro: 'metro' };
const SUELTA = { unidad: '1 unidad', pack: '1 unidad', bolsa: '1 kilo', liquido: '1 litro', metro: '1 metro' };
const fraccionado = tipo => ['bolsa', 'liquido', 'metro'].includes(tipo);

function nombreEnvase(e) {
  if (e.tipo === 'pack') return `Caja x${e.contenido}`;
  if (e.tipo === 'bolsa') return `${e.envase === 'caja' ? 'Caja' : 'Bolsa'} ${e.contenido} kg`;
  if (e.tipo === 'liquido') return `Bidón ${e.contenido} L`;
  return `Rollo ${e.contenido} m`;
}

const presentacion = (nombre, factor, precio, extra = {}) => ({
  nombre, factor, precioVenta: String(precio), permiteDecimal: false, requiereCerrado: false,
  activo: true, modoPrecio: 'manual', porcentajeRecargo: null, redondeoPrecio: 0, codigo: '', ...extra
});

/** Cuerpo para POST /productos a partir de un ejemplo de config/rubros.js. */
function cuerpoEjemplo(e) {
  const [precioSuelto, precioEnvase] = e.precios;
  // Por peso suelto (fiambre, verdura): kilos disponibles, sin bolsas ni envases (igual que "Por peso" en la pantalla).
  if (e.suelto) return {
    nombre: e.nombre, categoria: e.categoria, marca: '',
    tipoComercial: 'bolsa', modoCarga: 'directo', unidadBase: 'kg', contenidoEnvase: 1,
    controlEnvases: false, permiteDecimal: true, cantidadDisponible: String(e.stock), envasesAbiertos: [],
    costoCompra: String(e.costo), stockMinimo: '0', precioVenta: String(precioSuelto), modoCalculoPrecio: 'manual',
    presentaciones: [presentacion('1 kilo', 1, precioSuelto, { permiteDecimal: true })]
  };
  const lista = [presentacion(SUELTA[e.tipo], 1, precioSuelto, { permiteDecimal: fraccionado(e.tipo) })];
  if (e.tipo !== 'unidad') lista.push(presentacion(nombreEnvase(e), e.contenido, precioEnvase, { requiereCerrado: fraccionado(e.tipo) }));
  return {
    nombre: e.nombre, categoria: e.categoria, marca: '',
    tipoComercial: e.tipo, unidadBase: UNIDAD[e.tipo], contenidoEnvase: e.contenido,
    controlEnvases: fraccionado(e.tipo), permiteDecimal: fraccionado(e.tipo),
    cantidadComprada: String(e.stock), envasesAbiertos: [], costoCompra: String(e.costo),
    stockMinimo: '0', precioVenta: String(precioSuelto), modoCalculoPrecio: 'manual',
    presentaciones: lista
  };
}

async function cargar(forrajeriaId, rubro, usuarioId, transaction) {
  const ejemplos = (RUBROS[rubro] || RUBROS.otro).ejemplos;
  for (const e of ejemplos) await productos.crear(forrajeriaId, usuarioId, cuerpoEjemplo(e), transaction);
  return ejemplos.length;
}

module.exports = { cargar, cuerpoEjemplo };
