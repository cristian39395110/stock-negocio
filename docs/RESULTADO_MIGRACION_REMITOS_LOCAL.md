# Migración de remitos IA aplicada en la base local

Fecha: 28 de octubre de 2026. Autorización del usuario: aplicar únicamente `backend/scripts/remitosIA.pendiente.sql` en su base local de pruebas, sin respaldo.

## Destino confirmado

- Host y socket remoto: `127.0.0.1:3306`.
- Base: `forrajeria_saas`, identificada por el usuario como su instalación local de pruebas; no se renombró ni cambió el destino.
- Servidor: `LAPTOP-7E5QJS7A`, MariaDB `10.4.32`.
- Directorio de datos: `C:\xampp\mysql\data\`.
- Proceso local observado: `c:\xampp\mysql\bin\mysqld.exe`.
- No se usó conexión al VPS ni a producción. `NODE_ENV=development`.
- `DB_SYNC=false` quedó explícito en `backend/.env`. No se modificaron otras variables.

La consulta administrativa de puertos mediante PowerShell estaba restringida; la ubicación se comprobó mediante el socket TCP real de mysql2, variables del servidor y el proceso local de XAMPP.

## Ejecución

Se aplicaron secuencialmente las siete sentencias del archivo aprobado, sin cambios a su contenido:

1. UNIQUE `proveedores.uq_remito_proveedores (forrajeriaId,id)`.
2. UNIQUE `productos.uq_remito_productos (forrajeriaId,id)`.
3. UNIQUE `presentaciones_producto.uq_remito_presentaciones_producto (forrajeriaId,productoId,id)`.
4. UNIQUE `stock_movimientos.uq_remito_stock_movimientos (forrajeriaId,productoId,id)`.
5. Tabla `remitos_ia`.
6. Tabla `remitos_ia_detalle`.
7. Tabla `asociaciones_producto_proveedor`.

No falló ninguna sentencia. No se ejecutaron otras migraciones, `sync`, semillas ni reparaciones. No se hizo respaldo, por indicación expresa del usuario. El archivo conserva su nombre histórico `.pendiente.sql`, pero **ya está aplicado en esta base y no debe volver a ejecutarse**.

SHA-256 del SQL ejecutado: `0d1b8f335db333cde738e67609333f97b697316f29c4d68aa8d20e5c0c93e92f`.

Evidencia de ejecución y metadatos posteriores: [EJECUCION_REMITOS_LOCAL.json](EJECUCION_REMITOS_LOCAL.json).

El ejecutor `backend/scripts/ejecutarRemitosLocalAutorizado.js` verifica destino local exacto, `DB_SYNC=false` y hash; registra cada sentencia aplicada y se detiene ante el primer error, sin borrados ni recuperación destructiva. No se invoca automáticamente al arrancar.

## Verificación posterior

- Tres tablas creadas con InnoDB.
- Cuatro índices compuestos creados con `NON_UNIQUE=0`.
- Catorce FK, con 25 componentes de relación; reglas UPDATE y DELETE `RESTRICT` verificadas en `information_schema`.
- Lectura del módulo mediante `remitoIAService.disponible()` correcta.
- Conteos y hashes de todas las filas de `productos`, `ventas`, `usuarios`, `presentaciones_producto` y `stock_movimientos` idénticos antes de migrar y después de finalizar las pruebas.
- Las tres tablas nuevas quedaron vacías al finalizar las pruebas nativas: no hay remitos de prueba persistentes.
- No se ejecutó DELETE ni se borraron productos, ventas o usuarios.

## Pruebas ejecutadas y aprobadas

- `node backend/tests/testRemitosIA.js`: 17 grupos con SQLite en memoria, incluyendo duplicados, conversiones, costos, precios, permisos, aislamiento y rollback.
- `node backend/tests/testRemitosIALocalRollback.js --local-autorizado`: prueba nativa contra MariaDB local, sin DDL. Creación de fixtures dentro de una transacción exterior y confirmaciones mediante SAVEPOINT reales. Verificó JSON del servidor, 10 bolsas de 20 kg → 200 kg, envases, promedio ponderado, conservación de precios, reintento sin doble ingreso, comprobante duplicado y reversión de stock/costos/envases/precios por fallo controlado en auditoría. ROLLBACK exterior confirmado; no dejó fixtures.
- `testCargaFraccionada.js`, `testPrecioPresentacion.js`, `testProductoDescripcion.js`, `testCaja.js`, `testCajaMediosPago.js` y `testPeriodosReportes.js`: regresiones aprobadas. Incluyen ventas, devoluciones, caja y stock en memoria.
- Playwright `frontend/tests/remitosIA.spec.cjs`: tres pruebas aprobadas, con API simulada, en escritorio y celular; fotos, revisión, aprobación, borrador y permisos de vendedor.

Las pruebas nativas usan SAVEPOINT en una única conexión y no constituyen una prueba de concurrencia entre conexiones independientes. Las pruebas de concurrencia previas del adaptador son serializadas. Las inserciones revertidas pueden consumir valores AUTO_INCREMENT: eso no elimina ni modifica filas originales y los saltos de IDs son normales.

No se ejecutó el runner general que crea otra base y sincroniza modelos, porque la autorización limita los cambios de esquema a esta migración.

## Preparación para una fotografía real

**El esquema y el acceso del módulo están habilitados. El análisis real de IA aún requiere configuración:** la variable backend `OPENAI_API_KEY` está vacía/no definida en el entorno consultado. No se mostraron claves ni se hicieron llamadas pagas a OpenAI.

Configurar esa variable existente en `backend/.env`, mantener `DB_SYNC=false` y reiniciar el backend. Después, ingresar como dueño a **Productos y stock → Cargar remito con IA** y subir una foto. Analizar y guardar borrador no debe mover mercadería: el ingreso requiere la confirmación completa del dueño.

No se inició ni reinició el backend durante esta tarea para evitar activar la creación inicial de usuarios o tareas de suscripción. Solo se inició una vista previa frontend temporal para Playwright y se detuvo al finalizar.
