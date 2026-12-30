-- Estructura de la base de Control de stock (sin datos).
-- Generado por deploy/generar-esquema.js el 2026-12-28T15:21:57.720Z desde la base local.
-- Solo crea tablas que no existan: no borra ni modifica nada.


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `asociaciones_producto_proveedor` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `proveedorId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `presentacionId` int(11) NOT NULL,
  `confirmadoPorUsuarioId` int(11) NOT NULL,
  `descripcionOriginal` text NOT NULL,
  `codigoProveedor` varchar(100) DEFAULT NULL,
  `evidencia` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`evidencia`)),
  `claveAsociacion` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_asociacion_proveedor` (`forrajeriaId`,`proveedorId`,`claveAsociacion`),
  KEY `ix_asociacion_codigo` (`forrajeriaId`,`proveedorId`,`codigoProveedor`),
  KEY `ix_asociacion_producto` (`forrajeriaId`,`productoId`,`presentacionId`),
  KEY `confirmadoPorUsuarioId` (`confirmadoPorUsuarioId`),
  CONSTRAINT `asociaciones_producto_proveedor_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`),
  CONSTRAINT `asociaciones_producto_proveedor_ibfk_2` FOREIGN KEY (`forrajeriaId`, `proveedorId`) REFERENCES `proveedores` (`forrajeriaId`, `id`),
  CONSTRAINT `asociaciones_producto_proveedor_ibfk_3` FOREIGN KEY (`forrajeriaId`, `productoId`) REFERENCES `productos` (`forrajeriaId`, `id`),
  CONSTRAINT `asociaciones_producto_proveedor_ibfk_4` FOREIGN KEY (`forrajeriaId`, `productoId`, `presentacionId`) REFERENCES `presentaciones_producto` (`forrajeriaId`, `productoId`, `id`),
  CONSTRAINT `asociaciones_producto_proveedor_ibfk_5` FOREIGN KEY (`confirmadoPorUsuarioId`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `auditorias` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) DEFAULT NULL,
  `usuarioId` int(11) DEFAULT NULL,
  `accion` varchar(100) NOT NULL,
  `modulo` varchar(100) NOT NULL,
  `detalles` text DEFAULT NULL,
  `ip` varchar(50) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `auditorias_forrajeria_id` (`forrajeriaId`),
  KEY `auditorias_modulo` (`modulo`),
  KEY `auditorias_created_at` (`createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `cajas` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `usuarioIdApertura` int(11) NOT NULL,
  `usuarioIdCierre` int(11) DEFAULT NULL,
  `saldoInicial` decimal(12,2) NOT NULL DEFAULT 0.00,
  `saldoFinalEsperado` decimal(12,2) NOT NULL DEFAULT 0.00,
  `saldoFinalReal` decimal(12,2) DEFAULT NULL,
  `diferencia` decimal(12,2) DEFAULT NULL,
  `totalVentasEfectivo` decimal(12,2) NOT NULL DEFAULT 0.00,
  `totalVentasDigital` decimal(12,2) NOT NULL DEFAULT 0.00,
  `totalIngresos` decimal(12,2) NOT NULL DEFAULT 0.00,
  `totalEgresos` decimal(12,2) NOT NULL DEFAULT 0.00,
  `estado` enum('abierta','cerrada') NOT NULL DEFAULT 'abierta',
  `fechaApertura` datetime NOT NULL,
  `fechaCierre` datetime DEFAULT NULL,
  `observaciones` text DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `usuarioIdApertura` (`usuarioIdApertura`),
  KEY `usuarioIdCierre` (`usuarioIdCierre`),
  KEY `cajas_forrajeria_id` (`forrajeriaId`),
  KEY `cajas_forrajeria_id_estado` (`forrajeriaId`,`estado`),
  CONSTRAINT `cajas_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `cajas_ibfk_2` FOREIGN KEY (`usuarioIdApertura`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `cajas_ibfk_3` FOREIGN KEY (`usuarioIdCierre`) REFERENCES `usuarios` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `carniceria_config` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `modo` varchar(10) NOT NULL,
  `productoId` int(11) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `carniceria_config_negocio` (`forrajeriaId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `carniceria_cortes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `mediaResId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `kilos` decimal(14,3) NOT NULL,
  `costoKilo` decimal(14,4) NOT NULL,
  `costoReal` decimal(14,4) DEFAULT NULL,
  `usuarioId` int(11) NOT NULL,
  `clave` varchar(36) NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `carniceria_cortes_clave` (`forrajeriaId`,`clave`),
  KEY `carniceria_cortes_res` (`mediaResId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `carniceria_reses` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `numero` int(11) NOT NULL,
  `modo` varchar(10) NOT NULL,
  `nombre` varchar(60) NOT NULL DEFAULT 'Media res',
  `kilos` decimal(14,3) NOT NULL,
  `costoPagado` decimal(14,2) NOT NULL,
  `merma` decimal(14,3) NOT NULL,
  `estado` varchar(10) NOT NULL,
  `ajusteCosto` decimal(14,2) NOT NULL DEFAULT 0.00,
  `terminadaEn` datetime DEFAULT NULL,
  `usuarioId` int(11) NOT NULL,
  `clave` varchar(36) NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `carniceria_reses_clave` (`forrajeriaId`,`clave`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `clientes_cuenta` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `nombre` varchar(120) NOT NULL,
  `telefono` varchar(40) DEFAULT NULL,
  `documento` varchar(30) DEFAULT NULL,
  `observaciones` text DEFAULT NULL,
  `limite` decimal(12,2) DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `fechaLimitePago` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `clientes_cuenta_forrajeria_id_nombre` (`forrajeriaId`,`nombre`),
  KEY `clientes_cuenta_forrajeria_id_activo` (`forrajeriaId`,`activo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `codigos_producto` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `presentacionId` int(11) NOT NULL,
  `codigo` varchar(100) NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `codigos_producto_forrajeria_id_codigo` (`forrajeriaId`,`codigo`),
  KEY `presentacionId` (`presentacionId`),
  CONSTRAINT `codigos_producto_ibfk_1` FOREIGN KEY (`presentacionId`) REFERENCES `presentaciones_producto` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `comisiones_promotor` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `promotorId` int(11) NOT NULL,
  `forrajeriaId` int(11) NOT NULL,
  `pagoSuscripcionId` int(11) DEFAULT NULL,
  `monto` decimal(12,2) NOT NULL,
  `estado` enum('A_COBRAR','PAGADA') NOT NULL DEFAULT 'A_COBRAR',
  `fechaPagada` datetime DEFAULT NULL,
  `pagadaPorUsuarioId` int(11) DEFAULT NULL,
  `nota` varchar(200) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `comisiones_promotor_forrajeria_id` (`forrajeriaId`),
  KEY `comisiones_promotor_promotor_id` (`promotorId`),
  KEY `comisiones_promotor_estado` (`estado`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `comprobantes_fiscales` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `ventaId` int(11) DEFAULT NULL,
  `usuarioId` int(11) DEFAULT NULL,
  `tipo` int(11) NOT NULL,
  `letra` varchar(1) NOT NULL,
  `esNotaCredito` tinyint(1) NOT NULL DEFAULT 0,
  `comprobanteAsociadoId` int(11) DEFAULT NULL,
  `puntoVenta` int(11) NOT NULL,
  `numero` int(11) NOT NULL,
  `fecha` date NOT NULL,
  `ambiente` varchar(15) NOT NULL,
  `docTipo` int(11) NOT NULL DEFAULT 99,
  `docNro` varchar(20) NOT NULL DEFAULT '0',
  `receptorNombre` varchar(150) DEFAULT NULL,
  `receptorDomicilio` varchar(200) DEFAULT NULL,
  `receptorCondicionIva` int(11) NOT NULL DEFAULT 5,
  `importeNeto` decimal(14,2) NOT NULL,
  `importeIva` decimal(14,2) NOT NULL DEFAULT 0.00,
  `importeTotal` decimal(14,2) NOT NULL,
  `alicuotaIva` decimal(5,2) DEFAULT NULL,
  `items` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`items`)),
  `estado` varchar(15) NOT NULL DEFAULT 'pendiente',
  `cae` varchar(20) DEFAULT NULL,
  `caeVencimiento` date DEFAULT NULL,
  `observaciones` text DEFAULT NULL,
  `emisor` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`emisor`)),
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `comprobantes_fiscales_numero_unico` (`forrajeriaId`,`ambiente`,`tipo`,`puntoVenta`,`numero`),
  KEY `comprobantes_fiscales_forrajeria_id_venta_id` (`forrajeriaId`,`ventaId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `configuracion_sistema` (
  `clave` varchar(60) NOT NULL,
  `valor` text NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`clave`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `configuraciones_fiscales` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `cuit` varchar(11) NOT NULL,
  `razonSocial` varchar(150) NOT NULL,
  `condicionIva` varchar(30) NOT NULL,
  `domicilio` varchar(200) DEFAULT NULL,
  `ingresosBrutos` varchar(40) DEFAULT NULL,
  `inicioActividades` date DEFAULT NULL,
  `puntoVenta` int(11) DEFAULT NULL,
  `alicuotaIva` decimal(5,2) NOT NULL DEFAULT 21.00,
  `ambiente` varchar(15) NOT NULL DEFAULT 'homologacion',
  `estado` varchar(25) NOT NULL DEFAULT 'datos',
  `clavePrivadaCifrada` text DEFAULT NULL,
  `pedidoCertificado` text DEFAULT NULL,
  `certificado` text DEFAULT NULL,
  `certificadoVence` datetime DEFAULT NULL,
  `ticketCifrado` text DEFAULT NULL,
  `ticketVence` datetime DEFAULT NULL,
  `ultimaPrueba` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `forrajeriaId` (`forrajeriaId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `detalles_venta` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `ventaId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `codigoProducto` varchar(100) DEFAULT NULL,
  `presentacionId` int(11) DEFAULT NULL,
  `nombrePresentacion` varchar(100) DEFAULT NULL,
  `factorConversion` decimal(14,3) DEFAULT NULL,
  `cantidadBase` decimal(14,3) DEFAULT NULL,
  `promocionId` int(11) DEFAULT NULL,
  `descuentoAplicado` decimal(14,2) NOT NULL DEFAULT 0.00,
  `estadoDevolucion` varchar(20) DEFAULT NULL,
  `nombreProducto` varchar(200) NOT NULL,
  `unidadVenta` varchar(30) NOT NULL DEFAULT 'unidad',
  `cantidad` decimal(14,3) NOT NULL,
  `costoUnitario` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `precioUnitario` decimal(14,2) NOT NULL,
  `totalCosto` decimal(14,2) NOT NULL DEFAULT 0.00,
  `totalVenta` decimal(14,2) NOT NULL,
  `ganancia` decimal(14,2) NOT NULL DEFAULT 0.00,
  `promocionAplicada` tinyint(1) NOT NULL DEFAULT 0,
  `descripcionPromocion` varchar(255) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ventaId` (`ventaId`),
  KEY `productoId` (`productoId`),
  KEY `detalles_venta_forrajeria_id` (`forrajeriaId`),
  KEY `detalles_venta_forrajeria_id_venta_id` (`forrajeriaId`,`ventaId`),
  KEY `detalles_venta_forrajeria_id_producto_id` (`forrajeriaId`,`productoId`),
  CONSTRAINT `detalles_venta_ibfk_1` FOREIGN KEY (`ventaId`) REFERENCES `ventas` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `detalles_venta_ibfk_2` FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `envases_inventario` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `capacidad` decimal(14,3) NOT NULL,
  `restante` decimal(14,3) NOT NULL,
  `estado` enum('cerrado','abierto','vacio') NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `envases_inventario_forrajeria_id_producto_id_estado` (`forrajeriaId`,`productoId`,`estado`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `forrajerias` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(150) NOT NULL,
  `rubro` varchar(30) NOT NULL DEFAULT 'forrajeria',
  `cuit` varchar(30) DEFAULT NULL,
  `direccion` varchar(255) DEFAULT NULL,
  `telefono` varchar(50) DEFAULT NULL,
  `emailContacto` varchar(120) DEFAULT NULL,
  `estadoSuscripcion` enum('PRUEBA','ACTIVA','TOLERANCIA','SUSPENDIDA','CANCELADA') NOT NULL DEFAULT 'PRUEBA',
  `precioMensual` decimal(12,2) NOT NULL DEFAULT 15000.00,
  `fechaInicio` datetime NOT NULL,
  `fechaVencimiento` datetime NOT NULL,
  `fechaLimiteTolerancia` datetime NOT NULL,
  `ultimoPagoAprobado` datetime DEFAULT NULL,
  `mercadoPagoPreapprovalId` varchar(120) DEFAULT NULL,
  `mercadoPagoPlanId` varchar(120) DEFAULT NULL,
  `diasPrueba` int(11) NOT NULL DEFAULT 7,
  `activa` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `cobroAlias` varchar(20) DEFAULT NULL,
  `cobroCbu` varchar(22) DEFAULT NULL,
  `cobroTitular` varchar(120) DEFAULT NULL,
  `cobroBanco` varchar(60) DEFAULT NULL,
  `promotorId` int(11) DEFAULT NULL,
  `latitud` decimal(10,7) DEFAULT NULL,
  `longitud` decimal(10,7) DEFAULT NULL,
  `numeroPrueba` int(11) NOT NULL DEFAULT 1,
  `vendeCarne` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `forrajerias_promotor_id` (`promotorId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `historial_precios` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `presentacionId` int(11) DEFAULT NULL,
  `precioPresentacionAnterior` decimal(14,2) DEFAULT NULL,
  `precioPresentacionNuevo` decimal(14,2) DEFAULT NULL,
  `forrajeriaId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `importacionId` int(11) DEFAULT NULL,
  `tipoCambio` enum('costo','precio_venta','ambos') NOT NULL,
  `costoAnterior` decimal(14,4) DEFAULT NULL,
  `costoNuevo` decimal(14,4) DEFAULT NULL,
  `precioVentaAnterior` decimal(14,2) DEFAULT NULL,
  `precioVentaNuevo` decimal(14,2) DEFAULT NULL,
  `motivo` varchar(255) NOT NULL,
  `fecha` datetime NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `productoId` (`productoId`),
  KEY `importacionId` (`importacionId`),
  KEY `historial_precios_forrajeria_id` (`forrajeriaId`),
  KEY `historial_precios_forrajeria_id_producto_id` (`forrajeriaId`,`productoId`),
  KEY `historial_precios_forrajeria_id_importacion_id` (`forrajeriaId`,`importacionId`),
  CONSTRAINT `historial_precios_ibfk_1` FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `historial_precios_ibfk_2` FOREIGN KEY (`importacionId`) REFERENCES `importaciones` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `importaciones` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `proveedorId` int(11) DEFAULT NULL,
  `nombreArchivo` varchar(255) NOT NULL,
  `formato` varchar(20) NOT NULL DEFAULT 'excel',
  `hoja` varchar(100) DEFAULT NULL,
  `tipoAccion` enum('cargar_nuevos','actualizar_existentes','importar_nuevos_y_actualizar') NOT NULL,
  `tipoPrecioArchivo` enum('costo','precio_venta') NOT NULL DEFAULT 'costo',
  `modoCalculo` enum('directo','recargo','margen') NOT NULL DEFAULT 'recargo',
  `porcentajeRegla` decimal(10,2) NOT NULL DEFAULT 0.00,
  `redondeoTipo` enum('sin_redondeo','10','50','100','500','1000') NOT NULL DEFAULT 'sin_redondeo',
  `redondeoDireccion` enum('cercano','arriba','abajo') NOT NULL DEFAULT 'cercano',
  `totalFilas` int(11) NOT NULL DEFAULT 0,
  `productosCreados` int(11) NOT NULL DEFAULT 0,
  `productosActualizados` int(11) NOT NULL DEFAULT 0,
  `productosSinCoincidencia` int(11) NOT NULL DEFAULT 0,
  `filasConError` int(11) NOT NULL DEFAULT 0,
  `estado` enum('procesada','revertida') NOT NULL DEFAULT 'procesada',
  `revertidaPorUsuarioId` int(11) DEFAULT NULL,
  `fechaReversion` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `usuarioId` (`usuarioId`),
  KEY `proveedorId` (`proveedorId`),
  KEY `importaciones_forrajeria_id` (`forrajeriaId`),
  KEY `importaciones_forrajeria_id_created_at` (`forrajeriaId`,`createdAt`),
  CONSTRAINT `importaciones_ibfk_1` FOREIGN KEY (`usuarioId`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `importaciones_ibfk_2` FOREIGN KEY (`proveedorId`) REFERENCES `proveedores` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `importaciones_detalle` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `presentacionesCambio` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`presentacionesCambio`)),
  `forrajeriaId` int(11) NOT NULL,
  `importacionId` int(11) NOT NULL,
  `productoId` int(11) DEFAULT NULL,
  `filaNumero` int(11) NOT NULL,
  `codigo` varchar(100) DEFAULT NULL,
  `nombre` varchar(200) DEFAULT NULL,
  `marca` varchar(100) DEFAULT NULL,
  `categoria` varchar(100) DEFAULT NULL,
  `costoAnterior` decimal(14,4) DEFAULT NULL,
  `costoNuevo` decimal(14,4) DEFAULT NULL,
  `precioVentaAnterior` decimal(14,2) DEFAULT NULL,
  `precioVentaNuevo` decimal(14,2) DEFAULT NULL,
  `stockAnterior` decimal(14,3) DEFAULT NULL,
  `stockNuevo` decimal(14,3) DEFAULT NULL,
  `estadoFila` enum('creado','actualizado','ignorado','sin_coincidencia','error') NOT NULL DEFAULT 'creado',
  `mensajeError` varchar(255) DEFAULT NULL,
  `puedeRevertir` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `importacionId` (`importacionId`),
  KEY `importaciones_detalle_forrajeria_id` (`forrajeriaId`),
  KEY `importaciones_detalle_forrajeria_id_importacion_id` (`forrajeriaId`,`importacionId`),
  KEY `importaciones_detalle_forrajeria_id_producto_id` (`forrajeriaId`,`productoId`),
  CONSTRAINT `importaciones_detalle_ibfk_1` FOREIGN KEY (`importacionId`) REFERENCES `importaciones` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `items_cuenta` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `clienteId` int(11) NOT NULL,
  `tipo` enum('venta','saldo_inicial') NOT NULL DEFAULT 'venta',
  `ventaId` int(11) DEFAULT NULL,
  `detalleVentaId` int(11) DEFAULT NULL,
  `productoId` int(11) DEFAULT NULL,
  `presentacionId` int(11) DEFAULT NULL,
  `descripcion` varchar(255) NOT NULL,
  `cantidad` decimal(14,3) DEFAULT NULL,
  `precioOriginal` decimal(14,2) DEFAULT NULL,
  `importeOriginal` decimal(12,2) NOT NULL,
  `saldoOriginal` decimal(14,4) NOT NULL,
  `anulado` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `items_cuenta_forrajeria_id_cliente_id` (`forrajeriaId`,`clienteId`),
  KEY `items_cuenta_forrajeria_id_venta_id` (`forrajeriaId`,`ventaId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `mercadopago_cuentas` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `mpUserId` varchar(40) NOT NULL,
  `nombreCuenta` varchar(150) DEFAULT NULL,
  `accessTokenCifrado` text NOT NULL,
  `refreshTokenCifrado` text DEFAULT NULL,
  `tokenVence` datetime DEFAULT NULL,
  `direccion` text DEFAULT NULL,
  `storeId` varchar(40) DEFAULT NULL,
  `posExternalId` varchar(40) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mercadopago_cuentas_forrajeria` (`forrajeriaId`),
  CONSTRAINT `mercadopago_cuentas_forrajeria_fk` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `movimientos_caja` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `cajaId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `tipo` enum('ingreso','egreso') NOT NULL,
  `medioPago` enum('efectivo','transferencia','billetera_virtual') NOT NULL DEFAULT 'efectivo',
  `monto` decimal(12,2) NOT NULL,
  `motivo` varchar(255) NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `cajaId` (`cajaId`),
  KEY `movimientos_caja_forrajeria_id` (`forrajeriaId`),
  KEY `movimientos_caja_forrajeria_id_caja_id` (`forrajeriaId`,`cajaId`),
  CONSTRAINT `movimientos_caja_ibfk_1` FOREIGN KEY (`cajaId`) REFERENCES `cajas` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `pagos_cuenta` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `clienteId` int(11) NOT NULL,
  `cajaId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `medioPago` enum('efectivo','transferencia','mixto') NOT NULL,
  `monto` decimal(12,2) NOT NULL,
  `montoEfectivo` decimal(12,2) NOT NULL DEFAULT 0.00,
  `montoTransferencia` decimal(12,2) NOT NULL DEFAULT 0.00,
  `deudaAnterior` decimal(12,2) NOT NULL,
  `deudaPosterior` decimal(12,2) NOT NULL,
  `aplicacion` text NOT NULL,
  `observaciones` varchar(255) DEFAULT NULL,
  `estado` enum('confirmado','anulado') NOT NULL DEFAULT 'confirmado',
  `anuladoPorUsuarioId` int(11) DEFAULT NULL,
  `fechaAnulacion` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `pagos_cuenta_forrajeria_id_cliente_id` (`forrajeriaId`,`clienteId`),
  KEY `pagos_cuenta_forrajeria_id_caja_id` (`forrajeriaId`,`cajaId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `pagos_suscripcion` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `suscripcionId` int(11) DEFAULT NULL,
  `mercadoPagoPaymentId` varchar(120) NOT NULL,
  `monto` decimal(12,2) NOT NULL,
  `moneda` varchar(10) NOT NULL DEFAULT 'ARS',
  `estado` enum('approved','pending','rejected','refunded','cancelled') NOT NULL,
  `detalleEstado` varchar(120) DEFAULT NULL,
  `fechaAprobacion` datetime DEFAULT NULL,
  `periodoInicio` datetime DEFAULT NULL,
  `periodoFin` datetime DEFAULT NULL,
  `esExcepcional` tinyint(1) NOT NULL DEFAULT 0,
  `autorizadoPorUsuarioId` int(11) DEFAULT NULL,
  `rawWebhookData` text DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `pagos_suscripcion_mercado_pago_payment_id` (`mercadoPagoPaymentId`),
  KEY `suscripcionId` (`suscripcionId`),
  KEY `pagos_suscripcion_forrajeria_id` (`forrajeriaId`),
  KEY `pagos_suscripcion_estado` (`estado`),
  CONSTRAINT `pagos_suscripcion_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `pagos_suscripcion_ibfk_2` FOREIGN KEY (`suscripcionId`) REFERENCES `suscripciones` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `plantillas_importacion` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `proveedorId` int(11) DEFAULT NULL,
  `nombre` varchar(150) NOT NULL,
  `hojaExcel` varchar(100) NOT NULL DEFAULT '0',
  `filaInicioEncabezados` int(11) NOT NULL DEFAULT 1,
  `filaInicioDatos` int(11) NOT NULL DEFAULT 2,
  `mapeoColumnas` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`mapeoColumnas`)),
  `configuracionComercial` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`configuracionComercial`)),
  `incluyeImpuestos` tinyint(1) NOT NULL DEFAULT 0,
  `tipoPrecioArchivo` enum('costo','precio_venta') NOT NULL DEFAULT 'costo',
  `modoCalculo` enum('directo','recargo','margen') NOT NULL DEFAULT 'recargo',
  `porcentajeRegla` decimal(10,2) NOT NULL DEFAULT 40.00,
  `redondeoTipo` enum('sin_redondeo','10','50','100','500','1000') NOT NULL DEFAULT 'sin_redondeo',
  `redondeoDireccion` enum('cercano','arriba','abajo') NOT NULL DEFAULT 'cercano',
  `accionNoEncontrado` enum('crear','ignorar') NOT NULL DEFAULT 'crear',
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `plantillas_importacion_forrajeria_id` (`forrajeriaId`),
  KEY `plantillas_importacion_forrajeria_id_proveedor_id` (`forrajeriaId`,`proveedorId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `plazos_cuenta` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `clienteId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `fechaAnterior` date DEFAULT NULL,
  `fechaNueva` date DEFAULT NULL,
  `motivo` varchar(255) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `offlineUuid` varchar(100) DEFAULT NULL,
  `fechaOffline` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `plazos_cuenta_forrajeria_id_cliente_id` (`forrajeriaId`,`clienteId`),
  KEY `plazos_cuenta_forrajeria_id_created_at` (`forrajeriaId`,`createdAt`),
  KEY `plazos_cuenta_forrajeria_offline` (`forrajeriaId`,`offlineUuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `presentaciones_producto` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `nombre` varchar(100) NOT NULL,
  `factor` decimal(14,3) NOT NULL,
  `precioVenta` decimal(14,2) NOT NULL,
  `permiteDecimal` tinyint(1) NOT NULL DEFAULT 0,
  `requiereCerrado` tinyint(1) NOT NULL DEFAULT 0,
  `esBase` tinyint(1) NOT NULL DEFAULT 0,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `modoPrecio` enum('manual','porcentaje') NOT NULL DEFAULT 'manual',
  `porcentajeRecargo` decimal(10,2) DEFAULT NULL,
  `redondeoPrecio` smallint(5) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remito_presentaciones_producto` (`forrajeriaId`,`productoId`,`id`),
  KEY `productoId` (`productoId`),
  KEY `presentaciones_producto_forrajeria_id_producto_id` (`forrajeriaId`,`productoId`),
  CONSTRAINT `presentaciones_producto_ibfk_1` FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `productos` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `codigo` varchar(100) DEFAULT NULL,
  `tipoComercial` varchar(30) NOT NULL DEFAULT 'unidad',
  `unidadBase` varchar(30) DEFAULT NULL,
  `controlEnvases` tinyint(1) NOT NULL DEFAULT 0,
  `nombre` varchar(200) NOT NULL,
  `marca` varchar(100) DEFAULT '',
  `categoria` varchar(100) NOT NULL DEFAULT 'General',
  `proveedorId` int(11) DEFAULT NULL,
  `unidadVenta` varchar(30) NOT NULL DEFAULT 'unidad',
  `costo` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `porcentajeGanancia` decimal(10,2) NOT NULL DEFAULT 30.00,
  `modoCalculoPrecio` enum('recargo','margen','manual') NOT NULL DEFAULT 'recargo',
  `precioVenta` decimal(14,2) NOT NULL DEFAULT 0.00,
  `stock` decimal(14,3) NOT NULL DEFAULT 0.000,
  `stockMinimo` decimal(14,3) NOT NULL DEFAULT 0.000,
  `permiteDecimal` tinyint(1) NOT NULL DEFAULT 0,
  `descripcion` text DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `contenidoFisico` decimal(14,3) DEFAULT NULL,
  `unidadMedida` varchar(60) DEFAULT NULL,
  `tipoEnvase` varchar(60) DEFAULT NULL,
  `imagen` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remito_productos` (`forrajeriaId`,`id`),
  UNIQUE KEY `productos_forrajeria_id_codigo` (`forrajeriaId`,`codigo`),
  KEY `proveedorId` (`proveedorId`),
  KEY `productos_forrajeria_id` (`forrajeriaId`),
  KEY `productos_forrajeria_id_categoria` (`forrajeriaId`,`categoria`),
  KEY `productos_forrajeria_id_marca` (`forrajeriaId`,`marca`),
  CONSTRAINT `productos_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `productos_ibfk_2` FOREIGN KEY (`proveedorId`) REFERENCES `proveedores` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `promocion_items` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `promocionId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `presentacionId` int(11) NOT NULL,
  `cantidad` decimal(14,3) NOT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_promocion_items` (`forrajeriaId`,`promocionId`),
  KEY `promocionId` (`promocionId`),
  KEY `productoId` (`productoId`),
  KEY `presentacionId` (`presentacionId`),
  CONSTRAINT `promocion_items_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`),
  CONSTRAINT `promocion_items_ibfk_2` FOREIGN KEY (`promocionId`) REFERENCES `promociones` (`id`) ON DELETE CASCADE,
  CONSTRAINT `promocion_items_ibfk_3` FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`),
  CONSTRAINT `promocion_items_ibfk_4` FOREIGN KEY (`presentacionId`) REFERENCES `presentaciones_producto` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `promociones` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `productoId` int(11) DEFAULT NULL,
  `categoria` varchar(100) DEFAULT NULL,
  `nombre` varchar(160) NOT NULL,
  `presentacionId` int(11) DEFAULT NULL,
  `medioPago` varchar(30) DEFAULT NULL,
  `tipo` enum('porcentaje','cantidad_x_precio','combo') NOT NULL DEFAULT 'porcentaje',
  `cantidadMinima` decimal(14,3) NOT NULL DEFAULT 1.000,
  `porcentajeDescuento` decimal(10,2) NOT NULL DEFAULT 0.00,
  `precioFijo` decimal(12,2) DEFAULT NULL,
  `activa` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `productoId` (`productoId`),
  KEY `promociones_forrajeria_id` (`forrajeriaId`),
  KEY `promociones_forrajeria_id_producto_id` (`forrajeriaId`,`productoId`),
  CONSTRAINT `promociones_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `promociones_ibfk_2` FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `proveedores` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `nombre` varchar(150) NOT NULL,
  `cuit` varchar(30) DEFAULT NULL,
  `telefono` varchar(50) DEFAULT NULL,
  `email` varchar(120) DEFAULT NULL,
  `direccion` varchar(255) DEFAULT NULL,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `whatsapp` varchar(50) DEFAULT NULL,
  `observaciones` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remito_proveedores` (`forrajeriaId`,`id`),
  KEY `proveedores_forrajeria_id` (`forrajeriaId`),
  KEY `proveedores_forrajeria_id_nombre` (`forrajeriaId`,`nombre`),
  CONSTRAINT `proveedores_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `remitos_ia` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `proveedorId` int(11) DEFAULT NULL,
  `estado` varchar(24) NOT NULL DEFAULT 'analizado',
  `claveIdempotencia` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `hashImagenes` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tipoComprobante` varchar(30) DEFAULT NULL,
  `numeroComprobante` varchar(120) DEFAULT NULL,
  `fechaComprobante` date DEFAULT NULL,
  `totalComprobante` decimal(14,2) DEFAULT NULL,
  `claveComprobanteConfirmado` char(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `datosDocumento` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`datosDocumento`)),
  `versionRevision` int(10) unsigned NOT NULL DEFAULT 1,
  `confirmadoPorUsuarioId` int(11) DEFAULT NULL,
  `confirmadoEn` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remito_tenant_id` (`forrajeriaId`,`id`),
  UNIQUE KEY `uq_remito_reintento` (`forrajeriaId`,`claveIdempotencia`),
  UNIQUE KEY `uq_remito_comprobante` (`forrajeriaId`,`claveComprobanteConfirmado`),
  KEY `ix_remito_fotos` (`forrajeriaId`,`hashImagenes`),
  KEY `ix_remito_estado` (`forrajeriaId`,`estado`,`createdAt`),
  KEY `ix_remito_numero` (`forrajeriaId`,`proveedorId`,`numeroComprobante`),
  KEY `usuarioId` (`usuarioId`),
  KEY `confirmadoPorUsuarioId` (`confirmadoPorUsuarioId`),
  CONSTRAINT `remitos_ia_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`),
  CONSTRAINT `remitos_ia_ibfk_2` FOREIGN KEY (`forrajeriaId`, `proveedorId`) REFERENCES `proveedores` (`forrajeriaId`, `id`),
  CONSTRAINT `remitos_ia_ibfk_3` FOREIGN KEY (`usuarioId`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `remitos_ia_ibfk_4` FOREIGN KEY (`confirmadoPorUsuarioId`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `remitos_ia_detalle` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `remitoId` int(11) NOT NULL,
  `filaNumero` int(10) unsigned NOT NULL,
  `productoId` int(11) DEFAULT NULL,
  `presentacionId` int(11) DEFAULT NULL,
  `stockMovimientoId` int(11) DEFAULT NULL,
  `descripcionOriginal` text NOT NULL,
  `datosExtraidos` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`datosExtraidos`)),
  `revision` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`revision`)),
  `cantidad` decimal(14,3) DEFAULT NULL,
  `costoCompra` decimal(14,4) DEFAULT NULL,
  `estadoRevision` varchar(32) NOT NULL DEFAULT 'pendiente_revision',
  `excluido` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remito_fila` (`remitoId`,`filaNumero`),
  UNIQUE KEY `uq_remito_movimiento` (`stockMovimientoId`),
  KEY `ix_remito_detalle` (`forrajeriaId`,`remitoId`),
  KEY `ix_remito_producto` (`forrajeriaId`,`productoId`,`presentacionId`),
  KEY `forrajeriaId` (`forrajeriaId`,`productoId`,`stockMovimientoId`),
  CONSTRAINT `remitos_ia_detalle_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`),
  CONSTRAINT `remitos_ia_detalle_ibfk_2` FOREIGN KEY (`forrajeriaId`, `remitoId`) REFERENCES `remitos_ia` (`forrajeriaId`, `id`),
  CONSTRAINT `remitos_ia_detalle_ibfk_3` FOREIGN KEY (`forrajeriaId`, `productoId`) REFERENCES `productos` (`forrajeriaId`, `id`),
  CONSTRAINT `remitos_ia_detalle_ibfk_4` FOREIGN KEY (`forrajeriaId`, `productoId`, `presentacionId`) REFERENCES `presentaciones_producto` (`forrajeriaId`, `productoId`, `id`),
  CONSTRAINT `remitos_ia_detalle_ibfk_5` FOREIGN KEY (`forrajeriaId`, `productoId`, `stockMovimientoId`) REFERENCES `stock_movimientos` (`forrajeriaId`, `productoId`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `stock_movimientos` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `productoId` int(11) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `tipo` enum('ingreso','egreso','ajuste','venta','importacion','anulacion_venta') NOT NULL,
  `cantidad` decimal(14,3) NOT NULL,
  `stockAnterior` decimal(14,3) NOT NULL,
  `stockNuevo` decimal(14,3) NOT NULL,
  `motivo` varchar(255) DEFAULT NULL,
  `presentacionId` int(11) DEFAULT NULL,
  `envasesDetalle` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`envasesDetalle`)),
  `costoIngreso` decimal(14,4) DEFAULT NULL,
  `costoPromedioAnterior` decimal(14,4) DEFAULT NULL,
  `costoPromedioNuevo` decimal(14,4) DEFAULT NULL,
  `referenciaId` int(11) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_remito_stock_movimientos` (`forrajeriaId`,`productoId`,`id`),
  KEY `productoId` (`productoId`),
  KEY `stock_movimientos_forrajeria_id` (`forrajeriaId`),
  KEY `stock_movimientos_forrajeria_id_producto_id` (`forrajeriaId`,`productoId`),
  CONSTRAINT `stock_movimientos_ibfk_1` FOREIGN KEY (`productoId`) REFERENCES `productos` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `suscripciones` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `planNombre` varchar(100) NOT NULL DEFAULT 'Plan Forrajería Pro',
  `montoMensual` decimal(12,2) NOT NULL DEFAULT 15000.00,
  `estado` enum('PRUEBA','ACTIVA','TOLERANCIA','SUSPENDIDA','CANCELADA') NOT NULL DEFAULT 'PRUEBA',
  `fechaInicio` datetime NOT NULL,
  `fechaVencimiento` datetime NOT NULL,
  `fechaLimiteTolerancia` datetime NOT NULL,
  `ultimoPagoAprobado` datetime DEFAULT NULL,
  `mercadoPagoPreapprovalId` varchar(120) DEFAULT NULL,
  `mercadoPagoPayerId` varchar(120) DEFAULT NULL,
  `initPoint` text DEFAULT NULL,
  `observaciones` text DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `suscripciones_forrajeria_id` (`forrajeriaId`),
  KEY `suscripciones_estado` (`estado`),
  KEY `suscripciones_fecha_vencimiento` (`fechaVencimiento`),
  CONSTRAINT `suscripciones_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `usuarios` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) DEFAULT NULL,
  `nombre` varchar(120) NOT NULL,
  `usuario` varchar(80) NOT NULL,
  `email` varchar(120) DEFAULT NULL,
  `passwordHash` varchar(255) NOT NULL,
  `rol` enum('superadmin','dueño','vendedor','promotor') NOT NULL DEFAULT 'vendedor',
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `ultimoAcceso` datetime DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `modoFacil` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `usuario` (`usuario`),
  UNIQUE KEY `usuarios_usuario` (`usuario`),
  KEY `usuarios_forrajeria_id` (`forrajeriaId`),
  CONSTRAINT `usuarios_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE IF NOT EXISTS `ventas` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `forrajeriaId` int(11) NOT NULL,
  `cajaId` int(11) DEFAULT NULL,
  `numeroVenta` varchar(80) NOT NULL,
  `usuarioId` int(11) NOT NULL,
  `subtotal` decimal(12,2) NOT NULL DEFAULT 0.00,
  `descuento` decimal(12,2) NOT NULL DEFAULT 0.00,
  `total` decimal(12,2) NOT NULL,
  `totalCosto` decimal(12,2) NOT NULL DEFAULT 0.00,
  `ganancia` decimal(12,2) NOT NULL DEFAULT 0.00,
  `medioPago` enum('efectivo','mercado_pago','transferencia','debito','credito','mixto','fiado') NOT NULL DEFAULT 'efectivo',
  `montoEfectivo` decimal(12,2) DEFAULT NULL,
  `montoTransferencia` decimal(12,2) DEFAULT NULL,
  `estado` enum('confirmada','anulada') NOT NULL DEFAULT 'confirmada',
  `observaciones` text DEFAULT NULL,
  `anuladaPorUsuarioId` int(11) DEFAULT NULL,
  `fechaAnulacion` datetime DEFAULT NULL,
  `offlineUuid` varchar(100) DEFAULT NULL,
  `createdAt` datetime NOT NULL,
  `updatedAt` datetime NOT NULL,
  `clienteCuentaId` int(11) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ventas_forrajeria_id_numero_venta` (`forrajeriaId`,`numeroVenta`),
  KEY `cajaId` (`cajaId`),
  KEY `usuarioId` (`usuarioId`),
  KEY `ventas_forrajeria_id` (`forrajeriaId`),
  KEY `ventas_forrajeria_id_created_at` (`forrajeriaId`,`createdAt`),
  KEY `ventas_forrajeria_id_offline_uuid` (`forrajeriaId`,`offlineUuid`),
  KEY `ventas_forrajeria_cliente_cuenta` (`forrajeriaId`,`clienteCuentaId`),
  CONSTRAINT `ventas_ibfk_1` FOREIGN KEY (`forrajeriaId`) REFERENCES `forrajerias` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `ventas_ibfk_2` FOREIGN KEY (`cajaId`) REFERENCES `cajas` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `ventas_ibfk_3` FOREIGN KEY (`usuarioId`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

