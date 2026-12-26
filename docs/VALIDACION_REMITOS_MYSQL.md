# Validación de solo lectura: remitos con IA

Fecha: 28 de octubre de 2026. Base consultada: `forrajeria_saas`.

**Resultado: no se detectaron bloqueos de esquema o datos para ejecutar el SQL revisado. La migración está técnicamente lista según esta validación de solo lectura, pendiente de autorización de ejecución.** No se ensayó DDL en el servidor ni se garantiza ausencia de errores operativos de permisos, espacio o bloqueos durante una ejecución futura.

No se ejecutaron CREATE, ALTER, INSERT, UPDATE, DELETE, migraciones ni sincronizaciones. No se inició el backend ni sus tareas periódicas. Solo se ejecutaron SELECT contra metadatos, variables del servidor y conteos de integridad. Se crearon únicamente el script de auditoría y los informes locales; el SQL pendiente y el código operativo permanecen sin cambios.

Evidencia detallada y momento exacto de consulta: [VALIDACION_REMITOS_MYSQL.json](VALIDACION_REMITOS_MYSQL.json). Script reproducible: `backend/scripts/validarRemitosSoloLectura.js`; importa exclusivamente la conexión, no app/server/modelos, y rechaza consultas que no empiecen con SELECT.

Archivo auditado: `backend/scripts/remitosIA.pendiente.sql`.

SHA-256: `0d1b8f335db333cde738e67609333f97b697316f29c4d68aa8d20e5c0c93e92f`.

## 1. Tipos y signos de claves foráneas

Se revisaron las 14 FK del SQL, que comprenden 25 pares de columnas. Todos los pares tienen tipo entero INT de 32 bits con signo, sin incompatibilidades SIGNED/UNSIGNED. Las columnas referenciadas existentes son `INT(11)`; el SQL también declara `INT(11)`. El ancho `(11)` no representa otro tamaño de almacenamiento.

| Tabla nueva | Columnas origen | Tabla destino y columnas |
|---|---|---|
| remitos_ia | forrajeriaId | forrajerias(id) |
| remitos_ia | forrajeriaId, proveedorId | proveedores(forrajeriaId, id) |
| remitos_ia | usuarioId | usuarios(id) |
| remitos_ia | confirmadoPorUsuarioId | usuarios(id) |
| remitos_ia_detalle | forrajeriaId | forrajerias(id) |
| remitos_ia_detalle | forrajeriaId, remitoId | remitos_ia(forrajeriaId, id) |
| remitos_ia_detalle | forrajeriaId, productoId | productos(forrajeriaId, id) |
| remitos_ia_detalle | forrajeriaId, productoId, presentacionId | presentaciones_producto(forrajeriaId, productoId, id) |
| remitos_ia_detalle | forrajeriaId, productoId, stockMovimientoId | stock_movimientos(forrajeriaId, productoId, id) |
| asociaciones_producto_proveedor | forrajeriaId | forrajerias(id) |
| asociaciones_producto_proveedor | forrajeriaId, proveedorId | proveedores(forrajeriaId, id) |
| asociaciones_producto_proveedor | forrajeriaId, productoId | productos(forrajeriaId, id) |
| asociaciones_producto_proveedor | forrajeriaId, productoId, presentacionId | presentaciones_producto(forrajeriaId, productoId, id) |
| asociaciones_producto_proveedor | confirmadoPorUsuarioId | usuarios(id) |

Las PK existentes `forrajerias.id` y `usuarios.id` tienen índices PRIMARY BTREE completos. Las referencias compuestas quedan cubiertas por los cuatro índices previstos y `uq_remito_tenant_id` creado en la nueva cabecera. Se verificó la cobertura de índices de todas las referencias: ninguna quedó sin cobertura. Ninguna columna padre referenciada es generada.

## 2. Cuatro índices UNIQUE

Se ejecutaron conteos agrupados sobre los datos reales y controles de nulos, sin leer nombres de productos, importes ni otros datos comerciales.

| Tabla | Índice previsto | Columnas | Grupos duplicados | Filas con nulos | Nombre existente | UNIQUE equivalente |
|---|---|---|---:|---:|---|---|
| proveedores | uq_remito_proveedores | forrajeriaId, id | 0 | 0 | No | No |
| productos | uq_remito_productos | forrajeriaId, id | 0 | 0 | No | No |
| presentaciones_producto | uq_remito_presentaciones_producto | forrajeriaId, productoId, id | 0 | 0 | No | No |
| stock_movimientos | uq_remito_stock_movimientos | forrajeriaId, productoId, id | 0 | 0 | No | No |

Los cuatro incluyen una PK `id` ya única, por lo que las combinaciones son únicas actualmente y no deberían admitir duplicados futuros mientras esa PK permanezca vigente. No se detectó conflicto de nombres ni necesidad de depurar datos.

## 3. Ausencia de objetos previos

No existen `remitos_ia`, `remitos_ia_detalle` ni `asociaciones_producto_proveedor`, ni vistas con esos nombres en la base consultada. Ninguno de los nombres de índices definidos en el SQL aparece en los índices existentes de esa base. Tampoco se encontraron colisiones con los nombres de FK que se generarían automáticamente para las nuevas tablas.

El script no usa `IF NOT EXISTS`: es adecuado para esta primera ejecución, pero no debe reejecutarse ciegamente si una aplicación futura queda parcialmente completada.

## 4. Motores y particiones

Las seis tablas existentes involucradas son tablas base InnoDB: `forrajerias`, `usuarios`, `proveedores`, `productos`, `presentaciones_producto` y `stock_movimientos`. Ninguna está particionada. Las tres tablas nuevas declaran explícitamente InnoDB.

## 5. Versión del servidor

El servidor real es **MariaDB 10.4.32**, distribución `mariadb.org binary distribution`, aunque la conexión Sequelize usa el dialecto MySQL. `foreign_key_checks` está activo (`1`).

Las definiciones propuestas emplean FK explícitas, enteros compatibles, índices BTREE y acciones RESTRICT soportadas por el servidor. No usan la sintaxis abreviada de REFERENCES ni características exclusivas de MySQL 8. El orden de creación es correcto: índices padres, cabecera, detalle y asociaciones.

Esta conclusión combina los metadatos reales con los [requisitos oficiales de FK de MariaDB](https://mariadb.com/docs/server/ha-and-performance/optimization-and-tuning/optimization-and-indexes/foreign-keys). La creación de índices hijos faltantes puede realizarse automáticamente por InnoDB al declarar la FK.

Las columnas JSON son compatibles con MariaDB, donde JSON es un alias textual, con comportamiento distinto al JSON binario de MySQL. Esto no bloquea el SQL; el modelo implementado contempla JSON recibido como texto. Véase la [documentación oficial de JSON](https://mariadb.com/docs/server/reference/data-types/string-data-types/json). No se comprobó un ciclo de escritura/lectura JSON real porque implicaría modificar la base.

## 6. Integridad de datos existentes

Los nueve controles siguientes devolvieron **cero filas inconsistentes**:

- Usuarios cuyo `forrajeriaId` no nulo no existe en forrajerías; el superadmin con tenant nulo no cuenta como huérfano.
- Proveedores sin forrajería válida.
- Productos sin forrajería válida.
- Presentaciones sin forrajería válida.
- Movimientos de stock sin forrajería válida.
- Productos con proveedor inexistente o perteneciente a otra forrajería.
- Presentaciones con producto inexistente o de otro negocio.
- Movimientos de stock con producto inexistente o de otro negocio.
- Movimientos con presentación no nula inexistente, de otro producto o de otra forrajería.

Las FK nuevas se crean en tablas inicialmente vacías y no agregan restricciones referenciales a filas antiguas de las tablas existentes. Los controles anteriores son una comprobación adicional de integridad del inventario actual, no una limpieza ni una modificación de datos.

## 7. Arranque del backend

Revisados `backend/server.js`, scripts de inicio/desarrollo, `src/config/database.js`, índice de modelos, rutas y fábrica diferida de modelos de remitos.

- No se encontró `sequelize.sync({ alter: true })` en el circuito de arranque.
- No se encontró un ejecutor de migraciones automáticas invocado al iniciar.
- **Sí existe `sequelize.sync()` sin opciones en `backend/server.js:17`, condicionado a `DB_SYNC === 'true'`.** Puede crear tablas faltantes de los modelos registrados si se activa. Por lo tanto, no sería correcto afirmar que el código carece por completo de sincronización automática.
- `DB_SYNC` no está activo en el entorno cargado por esta auditoría y la configuración backend actual. Mantenerlo desactivado en el proceso que se vaya a iniciar. Un entorno externo o un lanzador diferente podría sobrescribirlo.
- Los modelos de remitos se definen de forma diferida, fuera del registro global al importar la app, y bloquean su método `sync`. La disponibilidad del módulo se verifica mediante SELECT; no crea sus tablas.
- El arranque también puede crear el superadmin inicial si falta y programa tareas de suscripción que pueden escribir datos. No son migraciones, pero explican por qué esta auditoría no arrancó el servidor.

## Dictamen y riesgos restantes

**Lista para ejecución autorizada desde el punto de vista de tipos, índices, integridad y compatibilidad revisados. Sin cambios requeridos en el SQL por los resultados de esta auditoría.**

Antes de ejecutarla, mantener `DB_SYNC` desactivado, contar con respaldo recuperable y confirmar base/archivo exactos. Los riesgos operativos restantes son:

1. Los ALTER pueden esperar bloqueos de metadatos o afectar temporalmente operaciones concurrentes. No se probaron tiempos ni locks mediante DDL.
2. El conjunto de sentencias DDL no ofrece un rollback único de toda la migración; un error posterior puede dejar índices o tablas ya creados. Reinspeccionar antes de reintentar.
3. Esta lectura describe el estado consultado; una modificación posterior de esquema o configuración puede invalidar el informe. Los SELECT no congelan la base durante una ejecución futura.
4. No se verificaron privilegios efectivos de DDL, espacio disponible en disco ni una restauración de respaldo; no pueden darse por garantizados con estos controles.
5. La compatibilidad se verificó para MariaDB 10.4.32 actual, no para otro servidor MySQL o MariaDB de un despliegue distinto.

La autorización para aplicar la migración sigue pendiente. No se modificó el código operativo para eliminar el `sync` condicional ni se cambiaron variables de entorno durante esta revisión.
