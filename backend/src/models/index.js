const Forrajeria = require("./Forrajeria");
const Usuario = require("./Usuario");
const Producto = require("./Producto");
const StockMovimiento = require("./StockMovimiento");
const Caja = require("./Caja");
const MovimientoCaja = require("./MovimientoCaja");
const Venta = require("./Venta");
const DetalleVenta = require("./DetalleVenta");
const Promocion = require("./Promocion");
const Proveedor = require("./Proveedor");
const PlantillaImportacion = require("./PlantillaImportacion");
const Importacion = require("./Importacion");
const ImportacionDetalle = require("./ImportacionDetalle");
const HistorialPrecio = require("./HistorialPrecio");
const Suscripcion = require("./Suscripcion");
const PagoSuscripcion = require("./PagoSuscripcion");
const ConfiguracionSistema = require("./ConfiguracionSistema");
const Auditoria = require("./Auditoria");
const ComisionPromotor = require("./ComisionPromotor");
const PresentacionProducto=require('./PresentacionProducto');
const CodigoProducto=require('./CodigoProducto');
const EnvaseInventario=require('./EnvaseInventario');
const PromocionItem=require('./PromocionItem');
const ClienteCuenta=require('./ClienteCuenta');
const ItemCuenta=require('./ItemCuenta');
const PagoCuenta=require('./PagoCuenta');
const PlazoCuenta=require('./PlazoCuenta');
// Factura electrónica (ARCA). Sin restricciones automáticas: el servicio filtra por negocio.
const ConfiguracionFiscal=require('./ConfiguracionFiscal');
const ComprobanteFiscal=require('./ComprobanteFiscal');
// Fiados (cuenta corriente de clientes). Sin restricciones automáticas: el servicio filtra por negocio.
ClienteCuenta.hasMany(ItemCuenta,{foreignKey:'clienteId',as:'items',constraints:false});
ClienteCuenta.hasMany(PagoCuenta,{foreignKey:'clienteId',as:'pagos',constraints:false});
Producto.hasMany(PresentacionProducto,{foreignKey:'productoId',as:'presentaciones'});
PresentacionProducto.belongsTo(Producto,{foreignKey:'productoId',as:'producto'});
PresentacionProducto.hasMany(CodigoProducto,{foreignKey:'presentacionId',as:'codigos'});
CodigoProducto.belongsTo(PresentacionProducto,{foreignKey:'presentacionId',as:'presentacion'});

// Relaciones Forrajería (Tenant)
Forrajeria.hasMany(Usuario, { foreignKey: "forrajeriaId", as: "usuarios", onDelete: "RESTRICT" });
Usuario.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

Forrajeria.hasMany(Producto, { foreignKey: "forrajeriaId", as: "productos", onDelete: "RESTRICT" });
Producto.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

Forrajeria.hasMany(Venta, { foreignKey: "forrajeriaId", as: "ventas", onDelete: "RESTRICT" });
Venta.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

Forrajeria.hasMany(Caja, { foreignKey: "forrajeriaId", as: "cajas", onDelete: "RESTRICT" });
Caja.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

Forrajeria.hasMany(Promocion, { foreignKey: "forrajeriaId", as: "promociones", onDelete: "RESTRICT" });
Promocion.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });
// Ítems de promociones combo (sin include automático: solo se consultan si hay combos).
Promocion.hasMany(PromocionItem, { foreignKey: "promocionId", as: "items", constraints: false });

Forrajeria.hasMany(Proveedor, { foreignKey: "forrajeriaId", as: "proveedores", onDelete: "RESTRICT" });
Proveedor.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

Forrajeria.hasOne(Suscripcion, { foreignKey: "forrajeriaId", as: "suscripcion", onDelete: "RESTRICT" });
Suscripcion.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

Forrajeria.hasMany(PagoSuscripcion, { foreignKey: "forrajeriaId", as: "pagos", onDelete: "RESTRICT" });
PagoSuscripcion.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria" });

// Relaciones Producto
Proveedor.hasMany(Producto, { foreignKey: "proveedorId", as: "productos" });
Producto.belongsTo(Proveedor, { foreignKey: "proveedorId", as: "proveedor" });
Producto.hasMany(Promocion,{foreignKey:'productoId',as:'promociones'});
Promocion.belongsTo(Producto,{foreignKey:'productoId',as:'producto'});

Producto.hasMany(DetalleVenta, { foreignKey: "productoId", as: "detallesVenta" });
DetalleVenta.belongsTo(Producto, { foreignKey: "productoId", as: "producto" });

Producto.hasMany(StockMovimiento, { foreignKey: "productoId", as: "movimientosStock" });
StockMovimiento.belongsTo(Producto, { foreignKey: "productoId", as: "producto" });

Producto.hasMany(HistorialPrecio, { foreignKey: "productoId", as: "historialPrecios" });
HistorialPrecio.belongsTo(Producto, { foreignKey: "productoId", as: "producto" });

// Relaciones Venta
Usuario.hasMany(Venta, { foreignKey: "usuarioId", as: "ventas" });
Venta.belongsTo(Usuario, { foreignKey: "usuarioId", as: "vendedor" });

Caja.hasMany(Venta, { foreignKey: "cajaId", as: "ventas" });
Venta.belongsTo(Caja, { foreignKey: "cajaId", as: "caja" });

Venta.hasMany(DetalleVenta, { foreignKey: "ventaId", as: "detalles", onDelete: "CASCADE" });
DetalleVenta.belongsTo(Venta, { foreignKey: "ventaId", as: "venta" });

// Relaciones Caja
Usuario.hasMany(Caja, { foreignKey: "usuarioIdApertura", as: "cajasAbiertas" });
Caja.belongsTo(Usuario, { foreignKey: "usuarioIdApertura", as: "usuarioApertura" });
Caja.belongsTo(Usuario, { foreignKey: "usuarioIdCierre", as: "usuarioCierre" });

Caja.hasMany(MovimientoCaja, { foreignKey: "cajaId", as: "movimientos" });
MovimientoCaja.belongsTo(Caja, { foreignKey: "cajaId", as: "caja" });

// Relaciones Importación
Usuario.hasMany(Importacion, { foreignKey: "usuarioId", as: "importaciones" });
Importacion.belongsTo(Usuario, { foreignKey: "usuarioId", as: "usuario" });

Proveedor.hasMany(Importacion, { foreignKey: "proveedorId", as: "importaciones" });
Importacion.belongsTo(Proveedor, { foreignKey: "proveedorId", as: "proveedor" });

Importacion.hasMany(ImportacionDetalle, { foreignKey: "importacionId", as: "detalles", onDelete: "CASCADE" });
ImportacionDetalle.belongsTo(Importacion, { foreignKey: "importacionId", as: "importacion" });

Importacion.hasMany(HistorialPrecio, { foreignKey: "importacionId", as: "cambiosPrecios" });
HistorialPrecio.belongsTo(Importacion, { foreignKey: "importacionId", as: "importacion" });

// Relaciones Suscripción
Suscripcion.hasMany(PagoSuscripcion, { foreignKey: "suscripcionId", as: "pagos" });
PagoSuscripcion.belongsTo(Suscripcion, { foreignKey: "suscripcionId", as: "suscripcion" });

// Promotores (venden el sistema). Sin restricciones en la base: solo para consultar.
Forrajeria.belongsTo(Usuario, { foreignKey: "promotorId", as: "promotor", constraints: false });
ComisionPromotor.belongsTo(Forrajeria, { foreignKey: "forrajeriaId", as: "forrajeria", constraints: false });
ComisionPromotor.belongsTo(Usuario, { foreignKey: "promotorId", as: "promotor", constraints: false });

// Catálogo de referencia (uno solo para todos los negocios, sin precios).
const CatalogoReferencia=require('./CatalogoReferencia');
const CatalogoDescarte=require('./CatalogoDescarte');

module.exports = {
  ...require('./carniceria'),
  CatalogoReferencia,
  CatalogoDescarte,
  PresentacionProducto,CodigoProducto,EnvaseInventario,PromocionItem,
  ClienteCuenta,ItemCuenta,PagoCuenta,PlazoCuenta,
  ConfiguracionFiscal,ComprobanteFiscal,
  Forrajeria,
  Usuario,
  Producto,
  StockMovimiento,
  Caja,
  MovimientoCaja,
  Venta,
  DetalleVenta,
  Promocion,
  Proveedor,
  PlantillaImportacion,
  Importacion,
  ImportacionDetalle,
  HistorialPrecio,
  Suscripcion,
  PagoSuscripcion,
  ConfiguracionSistema,
  Auditoria,
  ComisionPromotor
};
