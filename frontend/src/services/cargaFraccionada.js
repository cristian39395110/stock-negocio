export const esFraccionado = tipo => ['liquido', 'bolsa'].includes(tipo);
let secuencia = 0;
export const clavePresentacion = () => `carga-${++secuencia}`;

export function cargaInicial(tipo, modo = 'envases') {
  const directo = esFraccionado(tipo) && modo === 'directo';
  const unidad = tipo === 'liquido' ? 'litro' : tipo === 'bolsa' ? 'kg' : 'unidad';
  return {
    modoCarga: directo ? 'directo' : 'envases', unidadBase: unidad,
    cantidadDisponible: '', cantidadComprada: 0, costoCompra: '',
    contenidoEnvase: tipo === 'bolsa' ? 22 : tipo === 'liquido' ? 5 : 1,
    controlEnvases: esFraccionado(tipo) && !directo,
    permiteDecimal: esFraccionado(tipo), envasesAbiertos: [], abiertosTexto: '',
    precioVenta: 0, precioEnvase: 0, codigo: '', codigoEnvase: '', nombreEnvase: '',
    presentaciones: esFraccionado(tipo) ? (tipo === 'liquido'
      ? [['500 ml', 0.5], ['1 litro', 1], ['2 litros', 2], ['5 litros', 5]]
      : [['1 kilo', 1]]).map(([nombre, factor]) => ({
        clavePrecio: clavePresentacion(), nombre, factor, esBase: factor === 1,
        sugerida: true, precioVenta: '', codigo: '', activo: true,
        permiteDecimal: factor === 1, requiereCerrado: false, modoPrecio:'manual', porcentajeRecargo:null, redondeoPrecio:0
      })).concat(directo ? [] : [{clavePrecio:clavePresentacion(), esEnvaseCarga:true, nombre:tipo === 'bolsa' ? 'Bolsa completa' : 'Bidón completo (cerrado)', factor:tipo === 'bolsa' ? 22 : 5, precioVenta:'', codigo:'', activo:true, requiereCerrado:true, permiteDecimal:false, modoPrecio:'manual', porcentajeRecargo:null, redondeoPrecio:0}]) : []
  };
}

export const CAMPOS_CARGA = ['modoCarga', 'unidadBase', 'cantidadDisponible', 'cantidadComprada',
  'costoCompra', 'contenidoEnvase', 'controlEnvases', 'permiteDecimal', 'envasesAbiertos',
  'abiertosTexto', 'precioVenta', 'precioEnvase', 'codigo', 'codigoEnvase', 'nombreEnvase', 'presentaciones'];
export const borradorCarga = f => Object.fromEntries(CAMPOS_CARGA.map(k => [k, f[k]]));
