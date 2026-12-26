# Bolsas, kilos, bidones y litros — entrega del 24/10/2026

## Resultado

El formulario de productos fraccionados se organiza en datos del producto, compra e inventario, venta y precios por presentación, y resumen. Usa los estilos existentes, sin modificar la pantalla de ventas ni la paginación.

Las bolsas y los bidones permiten cargar cantidad cerrada × capacidad, con costo por bolsa/bidón; se conserva la alternativa de kilos/litros directos. La capacidad actualiza la presentación cerrada del alta, sin duplicar inventario. No se exige contenido abierto al crear. En edición se mantienen las existencias y se muestran los datos físicos registrados; las correcciones usan la operación de Inventario existente.

Cada presentación reúne nombre, cantidad consumida, costo calculado, modo manual/porcentaje, recargo independiente, redondeo, precio final editable, código y activación. Los líquidos mantienen 500 ml, 1, 2 y 5 litros, además de presentaciones personalizadas. Una presentación de 5 litros fraccionados se distingue explícitamente del bidón cerrado de la misma capacidad; ambos consumen el mismo inventario y la segunda requiere un cerrado.

Los importes se calculan con la aritmética decimal exacta existente. El redondeo porcentual admite 0, 10, 50 y 100, al múltiplo más cercano, con empate hacia arriba. Un precio manual no se redondea. El precio final confirmado es el que se guarda y utiliza Ventas, incluso si se ajustó manualmente después del cálculo.

Cambiar el costo durante la edición ofrece aceptar o conservar el precio por presentación. Rechazar mantiene también el modo, recargo y redondeo. Las recepciones que cambian el costo promedio abren la misma revisión; cerrar sin confirmar conserva los precios. Los metadatos no recalculan precios. La API valida la configuración y no recalcula importes silenciosamente.

Se reutilizó el consumo transaccional existente: primero contenido abierto, luego apertura de los cerrados necesarios; la venta completa utiliza únicamente cerrados de su capacidad. No se cambiaron históricos de ventas. Los vendedores no reciben costos ni configuración de recargo desde la API; se conservan las autorizaciones y filtros por comercio.

## MySQL autorizado y aplicado

Tras inspeccionar los esquemas reales y recibir autorización explícita para ambas bases, se agregaron únicamente estas columnas a `presentaciones_producto`:

```sql
ALTER TABLE presentaciones_producto
  ADD COLUMN modoPrecio ENUM('manual','porcentaje') NOT NULL DEFAULT 'manual',
  ADD COLUMN porcentajeRecargo DECIMAL(10,2) NULL,
  ADD COLUMN redondeoPrecio SMALLINT UNSIGNED NOT NULL DEFAULT 0;
```

`precioVenta` ya existía y no se modificó durante la migración. Los registros anteriores quedan manuales, sin inferir porcentajes. Se compararon las filas y el hash de todas las columnas previas antes/después: 7 presentaciones en `forrajeria_saas` y 79 en `forrajeria_contenido_test`, sin diferencias.

Respaldos completos anteriores a cada ALTER, dentro de `backend/backups/`:

- `forrajeria_saas-1792891238909.sql`
- `forrajeria_contenido_test-1792891246623.sql`

No hay SQL pendiente para este pedido. No se ejecutó `sync({alter:true})` ni `sync({force:true})`.

## Archivos creados o modificados

Frontend:

- `frontend/src/components/ProductoForm.jsx`: organización, integración de tarjetas, códigos sincronizados y resumen sin modificar stock al editar.
- `frontend/src/components/CompraFraccionada.jsx` (nuevo): carga de bolsas/bidones o kilos/litros.
- `frontend/src/components/PrecioPresentacion.jsx` (nuevo): configuración independiente y revisión de precios por cambios de costo.
- `frontend/src/services/cargaFraccionada.js`: presentaciones iniciales y carga cerrada predeterminada.
- `frontend/src/pages/ProductosComercioPage.jsx`: revisión opcional de precios después de una recepción con cambio de costo.

Backend:

- `backend/src/models/PresentacionProducto.js`: tres atributos persistentes.
- `backend/src/services/precioPresentacionService.js` (nuevo): validación y ocultación de configuración financiera.
- `backend/src/services/productoComercialService.js`: persistencia al crear, recuperación al consultar, descripción opcional y sanitización del vendedor.
- `backend/src/controllers/productoComercialController.js`: persistencia al editar sin recalcular precios.
- `backend/src/services/inventarioService.js`: resumen adicional de capacidades físicas presentes, sin cambiar el algoritmo de consumo.
- `backend/scripts/preciosPresentaciones.sql` y `backend/scripts/aplicarPreciosPresentaciones.js` (nuevos): SQL controlado y verificación de conservación de datos con respaldo obligatorio.

Pruebas y documentación:

- `backend/tests/testPrecioPresentacion.js` (nuevo).
- `frontend/tests/testBolsasBidonesPersistencia.cjs` (nuevo).
- `frontend/tests/testCargaFraccionada.cjs`: actualizado a los controles nuevos; el contenido abierto inicial de prueba se registra mediante el ajuste físico existente.
- `frontend/tests/testModulosCompletos.cjs`: selectores actualizados a los botones de la pantalla de ventas que ya existía; no se modificó esa pantalla.
- Este informe. Se regeneró `frontend/dist/`, ignorado por Git.

## Pruebas ejecutadas y aprobadas

Todas las pruebas con escritura de datos utilizaron exclusivamente `forrajeria_contenido_test`, con comercios temporales y limpieza de sus registros. La base principal se utilizó únicamente para respaldo, inspección y el ALTER autorizado.

1. `node backend/tests/testPrecioPresentacion.js`: modo manual legado, conservación parcial, precisión/límites del porcentaje, redondeos admitidos y eliminación de campos financieros para vendedores.
2. `node frontend/tests/testPrecioPorcentaje.mjs`: ejemplos, división por capacidad, precisión decimal, redondeos y entradas inválidas.
3. `node backend/tests/testCargaFraccionada.js`: normalización directa, incompatibilidades entre modos y altas anteriores.
4. `DB_NAME=forrajeria_contenido_test node frontend/tests/testBolsasBidonesPersistencia.cjs`: MySQL real, API y Edge. Creación por interfaz de 5 bolsas de 22 kg a $14.000, 110 kg, costo/kg $636,3636, recargos 50% y 30%, precio/kg $954,55 y bolsa $18.200. Redondeo a $50 guarda $950. Se verificaron los cuatro campos en filas Sequelize leídas de MySQL y se reabrió el formulario recuperando recargos y reglas. Cambiar costo/kg a $1.000 y aceptar sólo el kilo guarda $1.500; rechazar la bolsa conserva $18.200 y su 30%. Editar metadatos conserva precios y stock.
5. La misma prueba verificó bolsas: 110 → 105 kg (4 cerradas + 17 abiertos) → 95 (4 + 7) → 85 (3 + 19); venta cerrada, anulación con devolución cerrada, rechazo sin cerradas aunque haya contenido abierto, agotamiento y rechazo por falta de stock.
6. Líquidos: 5 × 20 L a $20.000, 100 L a $1.000/L; venta de 500 ml → 99,5 L, 2 L → 97,5, venta de 20 L fraccionados cruzando envases → 77,5, bidón cerrado → 57,5. Devolución abierta, recepción con costo promedio y revisión de precios sin cambios automáticos. Dos ventas simultáneas de dos bidones, con sólo tres cerrados: una se confirma y otra se rechaza. También se probó concurrencia en litros directos sin envases ficticios.
7. `DB_NAME=forrajeria_contenido_test node frontend/tests/testCargaFraccionada.cjs`: creación/edición por interfaz de litros, kilos, bolsas y bidones; activación/desactivación, ajustes físicos, códigos, ingreso con costo, productos anteriores y móvil. Aprobada.
8. `DB_NAME=forrajeria_contenido_test node frontend/tests/testModulosCompletos.cjs`: proveedores y filtros conservados; ventas normales, lector USB emulado y cámara, unidades/kilos/litros/bolsas/bidones, promociones y descuento, doble clic/idempotencia, concurrencia, permisos, aislamiento y conservación histórica. Aprobada. Los selectores desactualizados de esta prueba se corrigieron sin modificar la pantalla de ventas.
9. `DB_NAME=forrajeria_contenido_test node frontend/tests/testReportesComerciales.cjs`: reportes con ventas reales de prueba, costos y precios históricos, anulaciones/devoluciones, fechas, conciliación, permisos y aislamiento, escritorio/móvil. Aprobada: $151.130 vendidos − $111.400 de costo = $39.730 de ganancia; modificar el catálogo no altera esos históricos.
10. `node node_modules/vite/bin/vite.js build`, desde `frontend`: aprobada. Única advertencia: tamaño del bundle superior a 500 kB.

Las pruebas nuevas también comprobaron rechazo de presentaciones ajenas, edición bloqueada al vendedor, lectura aislada entre comercios, cámara del formulario y ausencia de errores JavaScript y desbordes a 390 px.

Capturas en `frontend/test-results/bolsas-bidones-escritorio.png` y `bolsas-bidones-movil.png`.

## Límites de la verificación

El lector USB se comprobó mediante entrada de teclado emulada y la cámara mediante dispositivo emulado de Edge; no se usó un lector físico. No se reinició un proceso de backend que el usuario pudiera tener abierto: necesita cargar el código actualizado para usar los atributos nuevos. Las pruebas arrancaron la aplicación en puertos temporales con la base de pruebas.
