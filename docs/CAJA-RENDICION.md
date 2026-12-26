# Caja: rendición de turnos

## Revisión e implementación

Se conservaron los modelos, tablas y relaciones existentes: Caja, MovimientoCaja,
Venta y Usuario. La implementación anterior ya guardaba apertura, cierre, usuarios,
acumulados y diferencias, y actualizaba la caja al vender o anular. Faltaban el
desglose, el detalle visible, la paginación, las restricciones de historial del
vendedor y la coordinación transaccional de las escrituras de Caja con Ventas.

No se ejecutó SQL contra MySQL, ni se modificaron modelos o esquemas. No se
modificaron Reportes, costos, márgenes ni las reglas de inventario.

La pantalla conserva navegación, componentes visuales y colores del sistema:

1. Sin turno: dinero inicial y observaciones para abrir.
2. Con turno: ocho tarjetas, con efectivo esperado destacado y fórmula visible.
3. Formulario de ingresos/gastos con importe positivo y motivo obligatorio.
4. Movimientos: ventas, anulaciones/devoluciones completas y movimientos manuales;
   responsable, medio de pago y efecto en efectivo. Páginas de 20 eventos.
5. Rendición: contado físico, diferencia inmediata y observaciones; revisión en
   diálogo antes de confirmar. No se genera retiro por cerrar.
6. Historial de 10 turnos por página, con usuarios de apertura/cierre y detalle
   consultable. Se mantiene acceso a registros anteriores a los últimos 50.

El total vendido proviene de los acumulados de ventas del turno, netos de sus
anulaciones. Las transferencias se desglosan con las ventas vinculadas; otros
medios corresponden al resto del acumulado digital. Las cajas históricas cerradas
conservan sus importes registrados. Las diferencias de datos históricos y pagos
mixtos sin desglose se indican como advertencias, sin corregir registros.

## Integridad y acceso

- Escrituras de Caja y Ventas adquieren primero el bloqueo de la fila del negocio
  y después el de la caja, dentro de una transacción. Así se coordina también la
  apertura inicial, cuando todavía no existe fila de caja.
- Apertura duplicada, movimiento sobre caja cerrada y segundo cierre se rechazan.
- El cierre coteja el efectivo esperado revisado. La interfaz también envía los
  acumulados revisados para detectar cambios digitales o movimientos que se compensen.
- Lecturas de resumen, eventos e historial usan una transacción consistente.
- Dinero del backend calculado con enteros en centavos y guardado con dos decimales.
- Nuevas ventas requieren una caja abierta antes de descontar inventario.
- Los endpoints de Caja nunca consultan ni devuelven costos, márgenes o ganancias.
- Dueño: todos los turnos del negocio. Vendedor: turno abierto y detalles necesarios;
  historial de turnos en los que abrió, cerró, vendió, anuló o registró movimientos.
  El filtro de negocio proviene de la sesión. Superadmin conserva la selección de negocio.

## Offline y límites funcionales

- Al autorizar offline se exige caja abierta y se conserva su ID en las nuevas
  ventas locales. Al sincronizar se exige que ese mismo turno continúe abierto.
- La deduplicación por offlineUuid se verifica antes de exigir caja abierta: un
  reintento de una venta ya confirmada sigue siendo reconocible después del cierre.
  La sincronización reutiliza también la validación de contenido del servicio de ventas.
- La cola local elimina únicamente ventas confirmadas o reconocidas. Ante conflicto
  de turno o falta de identificación en pendientes antiguos, se conserva el pendiente.
  No se reasigna a otra caja ni se vinculan ventas históricas sin caja.
- Caja impide revisar el cierre si encuentra pendientes del usuario en ese dispositivo.
  No existe un registro central de pendientes de otros dispositivos desconectados:
  la pantalla pide sincronizarlos antes de rendir. Si se cierra desde otro equipo,
  los pendientes del turno cerrado requieren una resolución operativa posterior;
  no se implementó reapertura ni reasignación de esos pendientes.
- El modelo admite el valor «mixto», pero no almacena importes por medio; la interfaz
  de Ventas no ofrecía ese método. Las nuevas solicitudes mixtas se rechazan para
  evitar considerar su parte en efectivo como digital. Los registros anteriores
  se conservan con advertencia. Desglosarlos requeriría una ampliación de datos.
- Se conserva la devolución completa por anulación. No existe devolución parcial.
- Una venta de caja cerrada ya no puede anularse: antes se devolvía inventario sin
  reflejar un reintegro de caja. Ahora se rechaza antes de tocar inventario y se
  mantiene la rendición cerrada. Registrar reintegros de turnos anteriores es un
  flujo pendiente, que requiere definir cómo documentar el egreso en otro turno.

## Pruebas ejecutadas

Almacenamiento exclusivo de pruebas: SQLite de Node en memoria mediante un adaptador
de modelos. Se ejecutan los servicios comerciales, controladores y rutas reales;
el adaptador ejecuta el SQL de Caja con funciones compatibles IF/CONCAT. No abre
conexiones con MySQL. El frontend probado es la compilación real servida localmente.

Comandos desde la raíz (Node 24 para las pruebas en memoria):

```powershell
node backend/tests/testCaja.js
node frontend/node_modules/vite/bin/vite.js build frontend
node frontend/tests/testCaja.cjs
```

Para compilar, también se puede ejecutar `node node_modules/vite/bin/vite.js build`
desde `frontend`. La compilación se ejecutó de esta última forma.

Resultados:

- Apertura 20.000 + venta efectivo 15.000 + transferencia 10.000 + ingreso 5.000
  − retiro 3.000: vendido 25.000, transferencias 10.000, efectivo esperado 37.000.
  Cierre contado 36.000: diferencia −1.000 y estado cerrada, responsable e historial correctos.
- Rechazo de venta sin caja, motivos vacíos, precisión excesiva y pagos mixtos nuevos.
- Permisos vendedor/dueño/superadmin, participación por movimientos, acceso ajeno y
  ausencia de campos financieros sensibles en las respuestas de Caja.
- Anulación y devolución completa de efectivo/transferencia, caja desactualizada,
  venta posterior al cierre y conservación de stock al rechazar operaciones.
- Solicitudes simultáneas de apertura y cierre y carrera venta/cierre, bajo la
  serialización del adaptador. También se probó rechazar una confirmación cuyo
  efectivo sigue igual pero recibió otra transferencia.
- Paginación de movimientos y acceso a historial con más de 50 turnos.
- Navegador Edge: recorrido completo desde Ventas y Caja, diálogo cancelable,
  diferencia e historial. Escritorio 1440px y celular 390px, sin errores JS ni
  desborde horizontal de la página; tablas con desplazamiento interno.
- Offline desde navegador: autorización, guardado, bloqueo de cierre local con
  pendientes, sincronización, reintento sin duplicación, cierre desde otro dispositivo
  y conservación de cola ante conflicto de turno. También validación de UUID ya
  registrado tras cerrar y rechazo de pendientes antiguos sin turno.

Capturas: `frontend/test-results/caja-escritorio.png`, `caja-movil.png` y
`caja-cierre-movil.png`.

La compilación pasó; Vite advierte sobre el tamaño del paquete principal (>500 kB).
**Pendiente de validación:** bloqueos, aislamiento y consultas sobre el motor MySQL
real, con solicitudes concurrentes en conexiones independientes. El adaptador
serializa las transacciones y no demuestra las garantías específicas de InnoDB.
No se ejecutaron las pruebas existentes que escriben en MySQL, por la restricción
expresa de no modificarlo sin autorización. La tarea no queda certificada para
concurrencia real en producción hasta realizar esa validación en una base de ensayo.

## Archivos

- `backend/src/services/cajaService.js`: lecturas, cálculos, acceso y transacciones.
- `backend/src/controllers/cajaController.js`: delegación al servicio y respuestas.
- `backend/src/routes/cajaRoutes.js`: detalle por ID, sin sustituir rutas existentes.
- `backend/src/services/ventaComercialService.js`: caja obligatoria, offline, dinero y protección de cierres.
- `backend/src/controllers/ventaController.js`: sincronización con validación de idempotencia del servicio.
- `frontend/src/pages/CajaPage.jsx`: pantalla completa.
- `frontend/src/pages/GestionPages.jsx`: exportación de la nueva página.
- `frontend/src/pages/VentasComercioPage.jsx`: acceso a Caja y explicación offline.
- `frontend/src/services/offline.js`: asociación local con turno de origen.
- `frontend/src/styles/caja.css`: estilos limitados a Caja y adaptación móvil.
- `backend/tests/helpers/cajaMemoria.js`: adaptador de almacenamiento exclusivo de pruebas.
- `backend/tests/testCaja.js`: recorrido API, servicios y controles de integridad.
- `frontend/tests/testCaja.cjs`: recorrido de navegador y offline.
- `docs/CAJA-RENDICION.md`: decisiones, entrega y límites de validación.

También se regeneraron `frontend/dist` y las capturas de prueba. No se creó un commit:
el directorio de trabajo no contiene un repositorio Git disponible.
