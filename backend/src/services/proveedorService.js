const { Proveedor } = require('../models');

async function validarAsociacion(tenant, valor, transaction) {
  if (valor === undefined || valor === null || valor === '') return null;
  if (!['string', 'number'].includes(typeof valor) || !/^[1-9]\d*$/.test(String(valor)) || !Number.isSafeInteger(Number(valor))) {
    throw new Error('Proveedor inválido.');
  }
  const id = Number(valor);
  const proveedor = await Proveedor.findOne({where:{id, forrajeriaId:tenant}, transaction});
  if (!proveedor) throw new Error('Proveedor no disponible en este comercio.');
  return id;
}

function validarDatos(body, actual = {}) {
  const datos = {};
  for (const [campo, limite] of Object.entries({nombre:150, cuit:30, telefono:50, email:120, direccion:255, whatsapp:50, observaciones:4000})) {
    const valor = body[campo] === undefined ? actual[campo] : body[campo];
    if (valor !== undefined && valor !== null && typeof valor !== 'string') throw new Error(`El campo ${campo} debe ser texto.`);
    const texto = (valor || '').trim();
    if (texto.length > limite) throw new Error(`El campo ${campo} admite hasta ${limite} caracteres.`);
    datos[campo] = texto || null;
  }
  if (!datos.nombre) throw new Error('El nombre del proveedor es obligatorio.');
  if (datos.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email)) throw new Error('Ingresá un correo electrónico válido.');
  if (datos.whatsapp && (!/^[+\d\s().-]+$/.test(datos.whatsapp) || !/^\d{8,15}$/.test(datos.whatsapp.replace(/\D/g,'')))) throw new Error('WhatsApp debe incluir código de país y entre 8 y 15 dígitos.');
  return datos;
}

// Códigos de proveedor por producto: el mismo artículo puede tener un código distinto en cada distribuidora.
// Se guardan en la tabla de asociaciones de los remitos con IA (la que recuerda "este renglón es este producto"),
// así la búsqueda los encuentra igual que a los aprendidos de un remito.
const { claveAsociacion } = require('./remitoCalculosService');
const modelosRemito = () => require('../models/remitosIA')();

function validarId(valor, nombre) {
  if (!/^[1-9]\d*$/.test(String(valor ?? '')) || !Number.isSafeInteger(Number(valor))) throw new Error(`${nombre} inválido.`);
  return Number(valor);
}

async function productoDelComercio(tenant, productoId, transaction) {
  const { Producto } = require('../models');
  const producto = await Producto.findOne({ where: { id: validarId(productoId, 'Producto'), forrajeriaId: tenant, activo: true }, transaction });
  if (!producto) throw new Error('Producto no disponible en este comercio.');
  return producto;
}

async function listarCodigosProveedor(tenant, productoId) {
  const producto = await productoDelComercio(tenant, productoId);
  const { Asociacion } = modelosRemito();
  const filas = await Asociacion.findAll({
    where: { forrajeriaId: tenant, productoId: producto.id },
    include: [{ model: Proveedor, as: 'proveedor', attributes: ['id', 'nombre'] }],
    order: [['id', 'ASC']]
  });
  // Un mismo código puede haberse aprendido en varios remitos: se muestra una vez por proveedor.
  const vistos = new Set();
  return filas.filter(a => a.codigoProveedor).filter(a => {
    const clave = `${a.proveedorId}|${a.codigoProveedor.trim().toLowerCase()}`;
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  }).map(a => ({
    id: a.id, proveedorId: a.proveedorId, proveedor: a.proveedor?.nombre || '—', codigo: a.codigoProveedor,
    origen: a.evidencia?.origen === 'manual' ? 'manual' : 'remito'
  }));
}

async function agregarCodigoProveedor(tenant, usuarioId, body) {
  const codigo = typeof body.codigo === 'string' ? body.codigo.trim() : '';
  if (!codigo) throw new Error('Escribí el código del proveedor.');
  if (codigo.length > 100) throw new Error('El código admite hasta 100 caracteres.');
  const db = require('../config/database');
  const { PresentacionProducto } = require('../models');
  const { Asociacion } = modelosRemito();
  return db.transaction(async transaction => {
    const producto = await productoDelComercio(tenant, body.productoId, transaction);
    const proveedorId = await validarAsociacion(tenant, body.proveedorId, transaction);
    if (!proveedorId) throw new Error('Elegí el proveedor.');
    const base = await PresentacionProducto.findOne({ where: { forrajeriaId: tenant, productoId: producto.id, esBase: true }, transaction });
    if (!base) throw new Error('El producto no tiene presentación base.');
    // El mismo código de un proveedor no puede ser dos productos distintos.
    const iguales = await Asociacion.findAll({ where: { forrajeriaId: tenant, proveedorId }, transaction });
    const mismo = iguales.find(a => String(a.codigoProveedor || '').trim().toLowerCase() === codigo.toLowerCase());
    if (mismo && mismo.productoId !== producto.id) throw new Error('Ese código de este proveedor ya está asignado a otro producto.');
    if (mismo) throw new Error('Ese código ya está cargado para este producto.');
    return Asociacion.create({
      forrajeriaId: tenant, proveedorId, productoId: producto.id, presentacionId: base.id,
      confirmadoPorUsuarioId: usuarioId, descripcionOriginal: `Código cargado a mano: ${codigo}`,
      codigoProveedor: codigo, evidencia: { origen: 'manual' },
      claveAsociacion: claveAsociacion({ codigoProveedor: codigo })
    }, { transaction });
  });
}

async function quitarCodigoProveedor(tenant, id) {
  const { Asociacion } = modelosRemito();
  const fila = await Asociacion.findOne({ where: { id: validarId(id, 'Código'), forrajeriaId: tenant } });
  if (!fila) throw new Error('Código no encontrado.');
  // Se quitan todas las filas con ese código del proveedor para ese producto (manuales o aprendidas de remitos).
  const filas = await Asociacion.findAll({ where: { forrajeriaId: tenant, proveedorId: fila.proveedorId, productoId: fila.productoId } });
  const codigo = String(fila.codigoProveedor || '').trim().toLowerCase();
  for (const a of filas) if (String(a.codigoProveedor || '').trim().toLowerCase() === codigo) await a.destroy();
}

module.exports = { validarAsociacion, validarDatos, listarCodigosProveedor, agregarCodigoProveedor, quitarCodigoProveedor };
