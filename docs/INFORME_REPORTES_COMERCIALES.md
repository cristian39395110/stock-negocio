# Reportes comerciales: entrega y verificación

Fecha: 24 de octubre de 2026.

## 1. Funcionalidades completas

- Períodos: Hoy, Ayer, Últimos 7 días, Este mes, Mes anterior y rango personalizado inclusivo desde/hasta. Las consultas usan límites UTC derivados del calendario del comercio, con inicio inclusivo y fin exclusivo.
- Zona horaria IANA explícita. Valor predeterminado: `America/Argentina/Buenos_Aires`. Puede configurarse mediante `REPORTES_ZONA_HORARIA`, por comercio mediante `REPORTES_ZONAS_COMERCIO`, o seleccionarse para la consulta en la interfaz. No se toma la zona del navegador ni la del sistema operativo para determinar los días.
- La agrupación SQL por día contempla transiciones de horario de verano, sin requerir que las tablas de zonas horarias estén cargadas en MySQL.
- Seis indicadores: ventas netas, costo histórico vendido, ganancia bruta, margen bruto, cantidad de ventas y ticket promedio. Se aclara que no se descuentan gastos operativos del negocio.
- Gráfico y tabla diarios alimentados por los mismos valores del backend. El gráfico permite consultar las operaciones de un día; las pérdidas se representan debajo de cero y en rojo. Se muestran los días con ventas confirmadas; un período sin ventas informa cero operaciones.
- Detalle de productos por identidad histórica del producto, presentación, unidad base y precio unitario histórico. Se separan kilos, litros, bolsas, bidones y unidades, sin sumarlos como una cantidad genérica.
- Historial de ventas paginado de 10 operaciones: número, fecha/hora local, vendedor, medio de pago, importe, costo, ganancia y estado.
- Detalle individual: nombres y presentaciones guardados al vender, cantidades, consumo del inventario base, precios y costos unitarios históricos, subtotales, descuentos, promociones, importes finales, costo total, ganancia, margen, estado y devolución.
- Las ventas anuladas siguen consultables en el historial, pero no participan de los indicadores, de los días ni de los productos vendidos vigentes.
- La exportación JSON preexistente de datos del comercio se conserva con su autorización original; no se usa para calcular los indicadores del período.
- Las rutas anteriores `/reportes/ganancias` y `/reportes/productos-top` reutilizan el cálculo SQL histórico y conservan los nombres de campos de sus respuestas. El ranking separa presentaciones y precios históricos, y se ordena por facturación, evitando comparar cantidades de distintas unidades.
- Autenticación y autorización en backend: sólo dueño y superadministrador, dentro del comercio seleccionado. El vendedor no puede acceder a las rutas ni a la pantalla. Consultar una venta de otro comercio devuelve 404.

## 2. Archivos modificados o agregados

Backend:

- `backend/src/services/periodoReportesService.js` — nuevo: períodos y agrupación local por zona horaria.
- `backend/src/services/reporteComercialService.js` — nuevo: agregaciones SQL, calidad histórica, conciliación, historial y detalle.
- `backend/src/controllers/reporteController.js` — conexión de las rutas nuevas y compatibilidad de las anteriores.
- `backend/src/routes/reporteRoutes.js` — reportes comerciales y detalle de venta bajo los permisos existentes.
- `backend/.env.example` — documentación de configuración horaria global y por comercio.
- `backend/tests/testPeriodosReportes.js` — nuevo: calendario, rangos y cambios de horario.

Frontend:

- `frontend/src/pages/ReportesPage.jsx` — nuevo: pantalla completa.
- `frontend/src/pages/GestionPages.jsx` — utiliza la nueva página de reportes.
- `frontend/src/components/GraficoReporteDiario.jsx` — nuevo: barras y consulta por día.
- `frontend/src/services/useReporteComercial.js` — nuevo: carga y protección frente a respuestas obsoletas.
- `frontend/src/styles/reportes.css` — nuevo: estilos exclusivos de Reportes, sin cambios globales.
- `frontend/tests/testReportesComerciales.cjs` — nuevo: pruebas reales de backend e interfaz.
- `frontend/dist/` — compilación regenerada.
- `frontend/test-results/reportes-escritorio.png` y `reportes-movil.png` — capturas de la prueba.

Documentación: este informe.

No se modificaron los algoritmos de Ventas, Caja, Productos, Stock ni Promociones.

## 3. Pruebas realizadas y resultados

Todas las pruebas de integración se ejecutaron en `forrajeria_contenido_test`, contra Express y MySQL reales, con dos comercios temporales. El navegador utilizado fue Edge headless. No se simularon respuestas de la API. Al terminar se limpiaron únicamente los datos creados para cada ejecución.

### Calendario

`node backend/tests/testPeriodosReportes.js` — aprobado:

- Los seis períodos solicitados.
- Día local anterior cuando el reloj UTC ya pasó medianoche.
- Fechas inexistentes y rangos invertidos rechazados.
- Días de 23 y 25 horas por cambio de horario de verano.

### Integración real e interfaz

`DB_NAME=forrajeria_contenido_test node frontend/tests/testReportesComerciales.cjs` — aprobado:

- Ventas de distintos días, incluidas operaciones un segundo antes y exactamente después de medianoche local.
- Kilos y bolsas del mismo producto; litros, medidas de 500 ml y 5 litros, bidones y unidades.
- Promociones y descuento general ya distribuido entre líneas por el sistema de ventas.
- Anulación y devolución completa de un bidón, conservando el detalle y excluyendo sus importes del resultado vigente.
- Cambios posteriores de nombre, costo y precio del producto; nombre de presentación y nombre de promoción. Los reportes originales permanecieron iguales.
- Conciliación exacta entre resumen, días, presentaciones y ventas vigentes, sin duplicación por joins.
- Agrupación SQL real durante un cambio de horario de verano en Nueva York: sólo las dos ventas correspondientes al día local de 23 horas.
- Períodos vacíos, parámetros inválidos, historial de 11 ventas en páginas de 10 y 1, sin duplicados.
- Conteo constante de consultas, SQL con límite/offset, y ausencia de joins al catálogo actual para obtener costos o nombres históricos.
- Datos legados sin costo verificable y venta sin líneas: advertencias y valores desconocidos en lugar de ganancias inventadas.
- Pérdidas y ventas con ingreso cero; costos cero actuales guardados explícitamente se reconocen como válidos.
- Bloqueo del vendedor en todas las rutas de reportes, incluida exportación; bloqueo visual y aislamiento entre dos comercios.
- Interfaz de escritorio y móvil de 390 px sin desbordamientos de las tablas; gráfico, consulta por día, detalle histórico, anulación, filtros, advertencias y paginación funcionando. Sin errores JavaScript.

### Compilación

`node node_modules/vite/bin/vite.js build`, desde `frontend` — aprobado. Vite informa una advertencia de tamaño del paquete principal; no impide compilar.

## 4. Ejemplos de conciliación

Período de prueba: 10 y 11 de octubre de 2026, zona Buenos Aires.

| Sección | Ventas netas | Costo histórico | Ganancia bruta |
|---|---:|---:|---:|
| 10/10/2026 | $107.495,00 | $78.300,00 | $29.195,00 |
| 11/10/2026 | $43.635,00 | $33.100,00 | $10.535,00 |
| Resumen del período | **$151.130,00** | **$111.400,00** | **$39.730,00** |
| Suma de presentaciones | $151.130,00 | $111.400,00 | $39.730,00 |
| Suma de ventas vigentes | $151.130,00 | $111.400,00 | $39.730,00 |

- Ventas vigentes: 6. Una venta anulada adicional permanece visible en el historial y no suma a estos importes.
- Ticket promedio: $25.188,33.
- Margen bruto: 26,29 %.
- Agrocan: 3 bolsas de 22 kg consumen 66 kg; 12 ventas por kilo consumen otros 12 kg. Se presentan como filas independientes.
- Detergente: 6 presentaciones de 500 ml consumen 3 litros; 2 presentaciones de 5 litros consumen 10 litros.
- Una venta de 2 unidades a $150 tiene subtotal $300, promoción de $30 y descuento general de $10: ingreso real $260, costo histórico $200 y ganancia bruta $60. El reporte usa el importe neto ya guardado por Ventas; no vuelve a aplicar descuentos.
- Caso de pérdida: $50 vendidos menos $110 de costo produce ganancia bruta de -$60 y margen -120 %.

## 5. Costos históricos y limitaciones reales

El esquema y el servicio de ventas actuales ya guardan `costoUnitario`, `totalCosto`, `precioUnitario`, `totalVenta`, nombres históricos, presentación, factor y cantidad base. Los descuentos generales ya están distribuidos consistentemente antes de persistir cada detalle. Los reportes leen esos snapshots; no recalculan desde el catálogo ni modifican los registros originales.

No es posible demostrar retrospectivamente que todos los registros antiguos contienen costos confiables. Se detectan cabeceras sin detalles, costos faltantes/negativos, cabeceras y líneas que no concilian, y costos cero legados sin metadatos históricos suficientes. En esos casos:

- Se conservan y muestran los ingresos registrados.
- El costo, la ganancia y el margen afectados se devuelven como desconocidos; no se muestran estimaciones como cifras exactas.
- Si no se registró consumo de inventario base, aparece “No registrado”; no se interpreta el factor actual del catálogo.
- Si los ingresos de cabecera y líneas difieren, se informa la diferencia y se permite revisar las ventas. No se redistribuye ni se reescribe información para fabricar una conciliación.
- Los costos cero con snapshots actuales y consistentes se consideran válidos; no se confunden automáticamente con costos ausentes.

La lógica existente de devoluciones consiste en anular y devolver la venta completa. Reportes respeta esa regla: excluye la venta de su período original y conserva el estado y la devolución histórica. No se implementó un sistema nuevo de devoluciones parciales ni un reporte de flujo de caja por fecha de devolución.

El nombre del vendedor se obtiene de la cuenta asociada; los nombres de productos, presentaciones y promociones provienen de los snapshots históricos.

## 6. MySQL pendiente de autorización

No hay SQL pendiente. No se necesitaron columnas, tablas ni índices nuevos: la información histórica indispensable ya existe. No se ejecutaron migraciones ni cambios de estructura, ni se usó `sync`, `alter: true` o `force: true`. Los datos reales no se modificaron.
