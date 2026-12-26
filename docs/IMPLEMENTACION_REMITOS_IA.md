# Remitos con IA: implementación preparada

Actualización del 28/10/2026: la migración fue autorizada y aplicada exclusivamente en la instalación local `127.0.0.1:3306/forrajeria_saas`. Ver [resultado de ejecución y pruebas nativas](RESULTADO_MIGRACION_REMITOS_LOCAL.md). Las referencias a migración pendiente que siguen describen la etapa previa y continúan siendo aplicables a otros despliegues.

Estado: código implementado y probado con base SQLite en memoria y navegador con API simulada. **Migración MySQL pendiente de autorización. No se ejecutó DDL ni se modificaron datos de MySQL.**

## Archivos modificados

- `backend/src/app.js`: montaje de rutas `/api/remitos-ia`.
- `backend/src/services/productoComercialService.js`: `crear` y `ajustar` admiten transacción externa; sus llamadas anteriores conservan transacciones propias. Recepción valida indivisibilidad de presentación y permite devolver movimiento mediante opción interna. No cambia el cálculo ponderado ni activa recálculos de precios.
- `frontend/src/pages/ProductosComercioPage.jsx`: acceso para dueño al formulario nuevo.
- `backend/tests/helpers/cajaMemoria.js`: admite modelos adicionales y JSON para probar remitos sin MySQL; comportamiento anterior preservado.

## Archivos creados

Backend:

- `src/models/remitosIA.js`: fábrica diferida de los tres modelos, relaciones y bloqueo explícito de `sync`.
- `src/services/remitoIAService.js`: análisis, borradores, revisión y confirmación transaccional.
- `src/services/remitoCalculosService.js`: identidades, conversiones, comparación y decisiones de precios con aritmética fija.
- `src/services/coincidenciasRemitoService.js`: evidencia estructurada, abreviaturas, diferencias y asociaciones previas.
- `src/services/remitoVisionService.js`: extracción estructurada y comparación semántica acotada, exclusivamente en backend.
- `src/middlewares/imagenesRemitoMiddleware.js`: carga en memoria y validación de archivos.
- `src/routes/remitoIARoutes.js`: permisos, aislamiento y respuestas de errores.
- `scripts/inspeccionarEsquemaRemitos.js`: consultas de metadatos de solo lectura.
- `scripts/prepararMigracionRemitos.js`: verifica tipos/índices/motores y genera SQL local; no ejecuta DDL.
- `scripts/remitosIA.pendiente.sql`: SQL generado, **no aplicado**.
- `tests/testRemitosIA.js`: pruebas de servicios reales con adaptador SQLite y HTTP local.

Frontend:

- `src/components/CargaRemitoIA.jsx`: cámara/galería, previsualización, borradores, coincidencias, alta propuesta, revisión de costos/precios, exclusiones y confirmación.
- `src/styles/remitosIA.css`: estilos limitados al nuevo formulario.
- `tests/remitosIA.spec.cjs`: pruebas de navegador de escritorio y celular.

Documentación:

- `docs/ESQUEMA_REMITOS_VERIFICADO.json`: columnas, tipos, índices y motores obtenidos mediante SELECT de `information_schema`; no contiene datos de negocio ni claves.
- Este informe. La propuesta previa permanece en `docs/PROPUESTA_REMITOS_IA.md`.

La compilación también actualizó `frontend/dist` con los artefactos generados. No se instaló ninguna dependencia.

## Migración pendiente

La inspección real encontró identificadores `INT(11)` compatibles y motor InnoDB en las seis tablas de referencia. Faltan los cuatro índices únicos compuestos requeridos por las FK nuevas:

1. `proveedores (forrajeriaId,id)`.
2. `productos (forrajeriaId,id)`.
3. `presentaciones_producto (forrajeriaId,productoId,id)`.
4. `stock_movimientos (forrajeriaId,productoId,id)`.

El SQL pendiente agrega esos índices y crea `remitos_ia`, `remitos_ia_detalle` y `asociaciones_producto_proveedor`, con FK compuestas, unicidad de reintento/documento y eliminación restringida. Incluye `tipoComprobante` y `versionRevision` aprobados en el diseño detallado.

Los modelos nuevos no se registran al importar la aplicación. Antes de usarlos, las rutas comprueban las tablas con SELECT; sin migración responden 503 con mensaje de habilitación pendiente. Su `sync` también está bloqueado. **No activar el módulo mediante `DB_SYNC`.**

Para regenerar el archivo local, sin aplicar SQL: `node backend/scripts/prepararMigracionRemitos.js`. Antes de una futura aplicación autorizada se deben repetir metadatos sobre la base destino, revisar respaldo y SQL completo. El DDL de MySQL no ofrece rollback transaccional completo: no se incluyó un ejecutor automático ni reversión destructiva.

## Flujo y garantías

Rutas bajo `/api/remitos-ia`:

- `GET /`: últimos 50 documentos del cliente.
- `POST /analizar`: hasta seis fotos JPEG/PNG/WebP, 8 MB cada una y 24 MB totales; `claveIdempotencia` UUID estable por carga.
- `GET /:id`: revisión, productos y candidatos del cliente.
- `PUT /:id`: guardar revisión con control de versión; no mueve inventario.
- `POST /:id/confirmar`: requiere versión vigente y aprobación completa.

Se reutilizan autenticación JWT, tenant, suscripción, permisos dueño/superadmin, validación de proveedores, creación y recepción comercial, aritmética decimal, envases, movimientos e historial de precios. No se alteraron caja, ventas, Mercado Pago ni autenticación.

OpenAI solo interpreta y sugiere. Se usa `OPENAI_API_KEY` existente, modelo `gpt-4.1-mini`, Responses API con JSON Schema estricto, sin SDK adicional y `store:false`. La selección sigue la documentación oficial de [modelo](https://developers.openai.com/api/docs/models/gpt-4.1-mini) y [salidas estructuradas](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses). La calidad para fotos reales queda pendiente de evaluación, no se afirma una precisión medida.

La extracción recibe todas las páginas juntas. La comparación semántica recibe únicamente candidatos del negocio, como máximo 30 filas ambiguas y listas acotadas; si falla se conserva la revisión manual. Nunca se toman IDs arbitrarios devueltos por IA. Cambiar porcentajes o precios no llama nuevamente a OpenAI.

Las fotos se mantienen en buffers limitados durante la solicitud, sin archivos públicos o almacenamiento temporal acumulativo. El navegador libera las URL de previsualización al eliminar fotos o cerrar el formulario. Los borradores conservan datos extraídos, no imágenes; al retomarlos no se pueden recuperar los originales.

Al confirmar se bloquea el negocio siguiendo el orden de los servicios existentes y se bloquea la cabecera. Se revisan identidad del comprobante, asociaciones, cantidades, costos, presentaciones y snapshot de inventario/precios. Se ejecutan todas las creaciones, recepciones, envases, costos, decisiones de precio, asociaciones, historial y auditoría en **una transacción compartida**. Cualquier error revierte el conjunto.

El costo por presentación se convierte a unidad base y se aplica el promedio ponderado actual. La sugerencia de precio se calcula sobre el costo efectivo de esta compra y el recargo de esa presentación. Mantener precio es la opción inicial; los cambios exigen aprobación expresa y solo afectan la presentación elegida. Se muestran recargo y margen separados, con división por cero protegida.

La protección de duplicados combina UUID persistente por cliente, hash de fotos, bloqueo transaccional de cabecera y clave única del comprobante normalizado por negocio/proveedor/tipo/número completo. Reintentar una confirmación devuelve el resultado ya registrado. Una segunda cabecera con la misma identidad se rechaza. Sin proveedor/tipo/número revisados no se confirma.

## Pruebas ejecutadas

Todas las pruebas siguientes pasaron; no usan MySQL:

- `node backend/tests/testRemitosIA.js`: 17 grupos. Conversiones bolsa/kilo y bidón/litro; costo ponderado, aumento/disminución/cero; recargo previo/nuevo/manual y ausencia de configuración; mantenimiento de precios; evidencia por código/abreviaturas/variantes/asociación; reintentos e imágenes repetidas; multipágina con respuesta IA simulada; concurrentes serializadas por adaptador; rechazo de comprobante repetido; producto/presentación ajenos; revisión obsoleta; alta solo al confirmar; rollback de stock, envases, costos, precios, asociaciones y producto nuevo ante fallo al finalizar; HTTP sin JWT, vendedor, otro negocio y archivo inválido; preparación SQL y rechazo de motores/tipos incompatibles.
- `node backend/tests/testCargaFraccionada.js`.
- `node backend/tests/testPrecioPresentacion.js`.
- `node backend/tests/testProductoDescripcion.js`.
- `node backend/tests/testCaja.js`: incluye ventas, stock, devoluciones, caja y reintentos offline sobre memoria.
- `node backend/tests/testCajaMediosPago.js`.
- En `frontend`: `node node_modules/@playwright/test/cli.js test tests/remitosIA.spec.cjs --reporter=line --workers=1`: tres pruebas, escritorio 1440 px, celular 390 px, fotos/previsualización/eliminación, decisiones y aprobación de precio, borrador, confirmación y ausencia del acceso para vendedor. Requiere Vite en `127.0.0.1:5187` o `REMITOS_UI_URL` configurada; la API está simulada.
- Compilación Vite de producción correcta. Advierte un bundle mayor a 500 kB; no se hizo una refactorización de empaquetado ajena al módulo.

## Límites y verificaciones pendientes

- No se aplicó ni probó DDL en MySQL. Las FK y los bloqueos concurrentes nativos deben probarse en una base separada después de la autorización. El adaptador serializa transacciones: no demuestra el comportamiento de bloqueos/deadlocks de InnoDB.
- No se hicieron llamadas pagas a OpenAI ni se midió reconocimiento con fotografías reales. Las pruebas de multipágina/lectura fallida usan respuestas simuladas.
- Una identidad de proveedor o comprobante corregida erróneamente por el usuario puede impedir reconocer duplicados. Se exige revisión del número completo, incluido punto de venta/serie. Un mismo proveedor duplicado en el catálogo también requiere resolución manual.
- Los renglones repetidos del mismo producto deben unificarse por cantidad y costo efectivo y excluirse las filas repetidas; se rechazan decisiones contradictorias para un producto dentro del mismo ingreso.
- Descuentos e impuestos se conservan literalmente: el dueño debe revisar y completar el costo efectivo por presentación. No se aplica una interpretación fiscal automática de importes ambiguos.
- `Producto.costo` es promedio, no última compra. La interfaz lo rotula como tal. La última compra comparable se muestra solo si hay un antecedente del nuevo circuito con factor histórico verificable; no se inventa para movimientos antiguos sin esa evidencia.
- La revisión de documentos ya confirmados conserva su resultado registrado y muestra, además, comparaciones con valores actuales. No se implementó una anulación automática de remitos confirmados; un rollback por error durante la aprobación sí es atómico y está probado.
- Las coincidencias son sugerencias, incluida la IA. Siempre requieren confirmación humana. El catálogo manual del formulario corresponde exclusivamente al cliente autenticado.
