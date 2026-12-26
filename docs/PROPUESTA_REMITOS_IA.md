# Carga de remitos con IA: análisis previo y propuesta

Estado: pendiente de autorización de cambios de esquema. No se ejecutó SQL, no se modificó código operativo y no se consultaron secretos ni se enviaron imágenes a OpenAI.

## 1. Arquitectura encontrada

Fuente: modelos, asociaciones, servicios, controladores y rutas de `backend/src`, y pantallas/componentes de `frontend/src`. Esta revisión describe el código; no verifica que el esquema MySQL desplegado coincida con los modelos.

- `Forrajeria` (`forrajerias`) es el cliente del SaaS. Tiene muchos usuarios, productos, proveedores, ventas y cajas; tiene una suscripción. La clave de aislamiento es `forrajeriaId`.
- `Usuario` (`usuarios`): PK `id`, FK `forrajeriaId`; roles reales `superadmin`, `dueño`, `vendedor`. No existe un rol separado llamado administrador.
- `Producto` (`productos`): PK `id`, `forrajeriaId`, `proveedorId`; pertenece a Forrajeria y Proveedor. Tiene muchas presentaciones, movimientos, detalles de venta e historiales de precio. Código único por `(forrajeriaId, codigo)`.
- `PresentacionProducto` (`presentaciones_producto`): PK `id`, `productoId`, `forrajeriaId`; pertenece al producto. Contiene `factor`, `esBase`, `requiereCerrado`, `permiteDecimal`, precio independiente y configuración de recargo/redondeo.
- `CodigoProducto` (`codigos_producto`): PK `id`, `productoId`, `presentacionId`, `forrajeriaId`; pertenece explícitamente a la presentación. Código único por cliente. No modela códigos privados de cada proveedor.
- `EnvaseInventario` (`envases_inventario`): PK `id`, identificadores de producto/cliente, `capacidad`, `restante`, `estado` cerrado/abierto/vacío. No tiene asociación declarada en `models/index.js`; los servicios filtran por los identificadores.
- `StockMovimiento` (`stock_movimientos`): producto, cliente, usuario, tipo, cantidad base, stock anterior/nuevo, presentación, detalle de envases, costo de ingreso y costos promedio anterior/nuevo. `referenciaId` es un entero genérico; no hay relación declarada con un remito.
- `HistorialPrecio` (`historial_precios`): pertenece al producto y opcionalmente a Importacion; registra usuario, costos y precios anteriores/nuevos, y cambios por presentación.
- `Importacion` y `ImportacionDetalle` (`importaciones`, `importaciones_detalle`): usuario/proveedor, detalles y cambios de precios. Estados de cabecera limitados a procesada/revertida. Orientados al importador existente; no representan borradores de remitos ni una clave única de procesamiento.
- `PlantillaImportacion`: mapeo de columnas y configuración comercial por proveedor/cliente; no es un registro de equivalencias de productos.
- `Auditoria`: cliente, usuario, acción, módulo y detalles de texto. No reemplaza un registro transaccional con restricciones de unicidad para remitos.
- `Venta` y `DetalleVenta`: conservan presentación, factor y cantidad base. La venta descuenta mediante `inventarioService` y actualiza caja dentro de una transacción. No se propone cambiar este circuito.

Los modelos anteriores usan PK entera `id`. No se encontró relación `belongsToMany` en el índice de modelos. Tener un atributo llamado `productoId` no equivale por sí solo a una asociación Sequelize ni garantiza una FK física: eso debe verificarse al preparar la migración.

## 2. Stock y presentaciones reales

`Producto.stock` es el único saldo agregado, con tres decimales, expresado en `unidadBase` (con compatibilidad para `unidadVenta`). Las presentaciones convierten mediante `factor`; no tienen stock independiente.

Ejemplo: recibir 10 bolsas con factor 20 agrega 200 kg al producto; si usa control físico, crea diez envases cerrados de capacidad 20. No agrega un segundo saldo de diez bolsas. Los litros y los packs siguen su propia unidad base y factores configurados; el tipo comercial por sí solo no determina toda la conversión.

`inventarioService.resumen` verifica que el contenido de envases coincida con el stock agregado. Al vender fraccionado consume abiertos antes de abrir cerrados; al vender una presentación cerrada exige envases de la capacidad correspondiente. La recepción actual de productos con control físico exige una presentación `requiereCerrado`; el contenido abierto se resuelve mediante ajuste físico.

## 3. Costos y precios

`productoComercialService.ajustar` convierte el costo por presentación a costo base y calcula promedio ponderado sobre stock existente e ingresado. Conserva los precios mediante `hooks:false` y registra movimientos e historial. La propuesta conserva esta política: la revisión mostrará por separado costo de la última compra disponible, costo de esta compra y costo promedio resultante. El costo de última compra no debe confundirse con `Producto.costo`, que es promedio.

`Producto` tiene un hook que recalcula precio al crear o modificar costo, modo o porcentaje en modos recargo/margen. No se puede guardar un costo nuevo ingenuamente sin riesgo de cambiar el precio. El flujo nuevo debe usar las operaciones existentes que preservan precios y registrar únicamente cambios aprobados.

Cada presentación guarda `modoPrecio`, `porcentajeRecargo` nullable y `redondeoPrecio` (0/10/50/100). El campo legado `porcentajeGanancia` del producto tiene valor predeterminado 30: no se interpretará ese valor como autorización de un recargo para todas las presentaciones. `precioService` distingue recargo y margen y admite los redondeos del importador; `precioPorcentaje.js` usa decimales exactos en frontend. Las decisiones finales se validarán y calcularán también en backend, usando `cantidadesService`.

## 4. Reutilización e integración

- `autenticar`, `tenantMiddleware`, `suscripcionMiddleware` y `permitirRoles`: JWT, cliente, suscripción y autorización de dueño/superadmin. Exigir cliente válido también para superadmin. Vendedor sin acceso al flujo de costos.
- `productoComercialService`: creación, presentaciones, códigos y recepción. Actualmente `crear` y `ajustar` abren sus propias transacciones; habrá que extraer operaciones internas que acepten una transacción compartida manteniendo los wrappers actuales, para confirmar todo el remito atómicamente.
- `inventarioService`, `cantidadesService`, `proveedorService.validarAsociacion`, `precioPresentacionService`: envases, cantidades exactas, pertenencia del proveedor y configuración de precios.
- `consultaProductosService`: consulta manual aislada por cliente. El cotejo incorporará códigos y evidencia de variante/contenido, sin confirmar similitudes automáticamente.
- `ProductoForm`, `StockForm`, `PrecioPresentacion`, `ComercioUI`, `apiFetch` y pantalla `ProductosComercioPage`: reutilizar controles, alta y estilos. El alta desde el remito debe quedar como propuesta hasta la confirmación transaccional, sin crear anticipadamente stock.
- La carga actual usa multer y acepta Excel/CSV/PDF; no acepta fotos. Crear una carga específica autenticada con límites de cantidad/tamaño y verificación real de firmas de imágenes. No ampliar indiscriminadamente la ruta actual ni servir archivos públicamente.
- No reutilizar la confirmación del importador como confirmación del remito: admite errores parciales por fila, incompatibles con el requisito de atomicidad total del remito.

## 5. Cambios MySQL propuestos (nombres nuevos, aún no existentes)

No se propone alterar columnas de stock, ventas, caja ni precios existentes. Se proponen tres tablas nuevas, con timestamps y motor transaccional compatible con la instalación:

### `remitos_ia`

- `id` INT PK autoincremental; `forrajeriaId`, `usuarioId` INT obligatorios; `proveedorId` INT nullable durante revisión.
- `estado` VARCHAR(24): borrador, analizado, confirmado, descartado; validado por backend.
- `claveIdempotencia` CHAR(36) obligatoria; UNIQUE `(forrajeriaId, claveIdempotencia)`.
- `hashImagenes` CHAR(64) obligatorio; índice `(forrajeriaId, hashImagenes)` para detectar imágenes repetidas, sin asumir que una foto distinta es otro comprobante.
- `numeroComprobante` VARCHAR(120), `fechaComprobante` DATE, `totalComprobante` DECIMAL(14,2), nullable para documentos incompletos.
- `claveComprobanteConfirmado` CHAR(64) nullable; UNIQUE `(forrajeriaId, claveComprobanteConfirmado)`. Se completa al confirmar con identidad revisada del proveedor, tipo/número de comprobante y datos necesarios para distinguir numeraciones. Si no hay identificación fiable, exigir resolución manual antes de confirmar. No bloquear todos los documentos sin número como si fueran uno solo.
- `datosDocumento` JSON para extracción, advertencias y metadatos de páginas; `confirmadoPorUsuarioId` INT y `confirmadoEn` DATETIME nullable.

### `remitos_ia_detalle`

- `id` INT PK; `forrajeriaId`, `remitoId`, `filaNumero` INT obligatorios; UNIQUE `(remitoId, filaNumero)`.
- `productoId`, `presentacionId`, `stockMovimientoId` INT nullable durante revisión.
- `descripcionOriginal` TEXT, `datosExtraidos` JSON, `revision` JSON: conservar códigos, marca, variante, contenido, unidad, descuentos, impuestos, subtotal, páginas y evidencias, más selección y aprobaciones explícitas. Validación estricta y límites en backend.
- `cantidad` DECIMAL(14,3), `costoCompra` DECIMAL(14,4) nullable hasta completar; costo referido a la presentación aprobada.
- `estadoRevision` VARCHAR(32), `excluido` BOOLEAN; las filas pendientes se conservan en borrador y bloquean confirmación salvo exclusión expresa.

### `asociaciones_producto_proveedor`

- `id` INT PK; `forrajeriaId`, `proveedorId`, `productoId`, `presentacionId`, `confirmadoPorUsuarioId` INT obligatorios.
- `descripcionOriginal` TEXT, `codigoProveedor` VARCHAR(100) nullable, `evidencia` JSON (marca, variante, peso/volumen/unidad).
- `claveAsociacion` CHAR(64); UNIQUE `(forrajeriaId, proveedorId, claveAsociacion)`. Hash de identidad normalizada que incluye código/descripción y evidencia relevante; un cambio de contenido o variante exige nueva revisión.

Crear FKs hacia las tablas existentes y cabecera/detalle, con eliminación restringida para registros confirmados. Las referencias entre cliente/producto/presentación se comprobarán en backend dentro de la transacción; donde sea viable se agregarán restricciones compuestas para impedir cruces de cliente también en BD. Antes del SQL definitivo se verificarán tipos, índices, FKs y versión MySQL reales mediante consulta de metadatos de solo lectura. No se registrarán estos modelos en el arranque hasta autorizar la migración: `DB_SYNC=true` puede crear tablas faltantes.

No guardar imágenes en JSON. Usar buffers limitados durante análisis; si se necesita conservar temporalmente originales, almacenamiento privado por cliente, nombres aleatorios y vencimiento con limpieza. Persistir el borrador y advertencias permite revisar después sin volver a consultar IA por cambios de precio.

## 6. Archivos y endpoints propuestos

Crear modelos `RemitoIA.js`, `RemitoIADetalle.js`, `AsociacionProductoProveedor.js`; servicios `remitoIAService.js`, `remitoVisionService.js`, `coincidenciasRemitoService.js`; controlador `remitoIAController.js`, rutas `remitoIARoutes.js` y middleware `imagenesRemitoMiddleware.js`. Crear un script SQL pendiente de revisión y un ejecutor explícito solo después de autorizar el esquema.

Modificar de forma acotada `models/index.js`, `app.js` y `productoComercialService.js` para asociaciones, montaje y transacciones compartidas. Crear `frontend/src/components/CargaRemitoIA.jsx` y estilos propios; integrar su acceso en `ProductosComercioPage.jsx`. Los nombres anteriores son propuestas de archivos nuevos, no funcionalidades existentes.

Rutas propuestas bajo `/api/remitos-ia`: `POST /analizar`, `GET /`, `GET /:id`, `PUT /:id` para revisión, `POST /:id/confirmar`. Todas con autenticación, permisos y aislamiento; el análisis no mueve stock ni cambia precios. Respuestas de costos exclusivas para roles autorizados.

## 7. Flujo y garantías

Fotos de cámara/galería/escritorio → validación → extracción estructurada backend con `OPENAI_API_KEY` existente → validación de respuesta → candidatos del cliente → revisión editable de documento, unidades, cantidades, costos y decisiones por presentación → confirmación explícita.

La selección final del modelo de visión y contrato de API queda para la implementación, con consulta de documentación oficial vigente y evaluación de costo/precisión. No se ha elegido ni probado un modelo en esta etapa. Texto del documento tratado como datos no confiables; nunca como instrucciones ni SQL.

Confirmación: bloquear cabecera y cliente/productos siguiendo el orden existente; verificar idempotencia, duplicados, pertenencia, revisiones y aprobaciones; crear productos nuevos y recibir todas las filas dentro de una sola transacción; guardar historial, asociaciones y auditoría, y marcar confirmado al final. Una repetición del mismo pedido devuelve el resultado existente; un error revierte todas las operaciones. No aplicar precios a otras presentaciones por propagación implícita. Revalidar stock/costos/precios actuales frente a lo aprobado para evitar confirmar una vista desactualizada.

## 8. Validación pendiente

Solo se realizó inspección estática. No se ejecutaron pruebas funcionales, consultas a MySQL, migraciones, llamadas a IA ni cambios de stock.

Tras autorizar e implementar: ejecutar los 25 casos solicitados, incluyendo abreviaturas/equivalencias y variantes incompatibles, códigos, asociaciones previas, unidades diferentes, bolsa/kilo compartidos, costo subido/bajado/cero, recargo ausente y decisiones de precio, fotos ilegibles/multipágina, duplicados, concurrencia, rollback completo, roles y aislamiento. Añadir regresión de ventas/caja/envases con los tests existentes, únicamente contra base de pruebas protegida. Pruebas de contrato con respuestas simuladas no sustituyen validación real de visión con remitos de prueba autorizados.

## Autorización solicitada

Autorizar el diseño de estas tres tablas nuevas para continuar con la implementación y preparar la migración revisable. La ejecución de la migración sobre MySQL requiere autorización explícita e identificación de la base destino; no está implícita en aprobar esta propuesta.
