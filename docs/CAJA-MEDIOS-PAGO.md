# Movimientos manuales de dinero en Caja

Cambio limitado al modelo MovimientoCaja, servicio y pantalla de Caja, pruebas y
SQL pendiente. No se modificaron Reportes, Productos, Inventario ni Ventas.

- El formulario «Registrar movimiento de dinero» exige medio de pago: efectivo,
  transferencia o billetera virtual. El backend rechaza medios ausentes o inválidos.
- Ambos tipos (ingreso y egreso) se admiten con los tres medios.
- Sólo efectivo actualiza totalIngresos, totalEgresos y saldoFinalEsperado de Caja.
- Los movimientos digitales se guardan en MovimientoCaja y se agrupan por medio y
  tipo en una sección separada de las ventas. No aumentan totalVendido.
- La tabla de movimientos del turno y el detalle accesible desde el historial
  muestran el medio real y efecto cero para movimientos manuales digitales.
- Se conservan permisos, filtros de negocio y transacciones existentes. No se
  recalculan ni actualizan los cierres históricos.

## MySQL: migración autorizada y aplicada

El modelo anterior no podía guardar medioPago. El SQL exacto se dejó en
`backend/scripts/cajaMediosPago.pendiente.sql`. **Fue autorizado por el usuario y aplicado el 25/10/2026 en `forrajeria_saas`.** La columna
ENUM tiene DEFAULT 'efectivo', por lo que los movimientos anteriores mantienen su
clasificación y efecto histórico sin modificar los importes ni los cierres.

Hasta aplicar la migración autorizada, el servicio inspecciona las columnas en
modo lectura: las consultas y movimientos en efectivo siguen funcionando. Los
medios digitales quedan deshabilitados en el selector y son rechazados por el
backend, sin guardar movimientos ni modificar saldos. No se agregó ninguna
migración automática ni se ejecutó sync sobre MySQL.

## Validación

Pruebas con Node y base exclusiva en memoria, sin conexión a MySQL:

```powershell
node backend/tests/testCajaMediosPago.js
node backend/tests/testCaja.js
node frontend/tests/testCaja.cjs
```

Se compiló el frontend desde `frontend` con:
`node node_modules/vite/bin/vite.js build`.

Caso solicitado aprobado por API y navegador Edge:

| Operación | Efectivo esperado |
| --- | ---: |
| Apertura | $50.000,00 |
| Egreso por transferencia $30.000 | $50.000,00 |
| Egreso en efectivo $10.000 | $40.000,00 |
| Ingreso por billetera virtual $5.000 | $40.000,00 |

Los tres registros muestran el medio correcto. Se probaron además ambos sentidos
de cada medio, validación backend, permisos, aislamiento entre negocios, separación
respecto de una venta digital, funcionamiento anterior a la migración y conservación
exacta de los registros de cierre anteriores. La suite previa de Caja y el recorrido
offline siguen pasando. Captura: `frontend/test-results/caja-medios-movil.png`.

La prueba de almacenamiento usa SQLite de Node y un adaptador; no valida una
migración ni los bloqueos en MySQL real. Después de la autorización se aplicó el cambio en MySQL y se verificó la lectura real del detalle de Caja. No se insertaron movimientos de prueba en la base real.


## Resultado de la aplicación

- Respaldo previo: `backend/backups/forrajeria_saas-1792974006729.sql`.
- Ejecución: `backend/scripts/aplicarCajaMediosPago.js`, con respaldo obligatorio.
- Columna creada con el ENUM, NOT NULL y DEFAULT autorizados.
- Un movimiento anterior conserva sus datos y queda clasificado como efectivo.
- Dos registros de Caja verificados mediante hash antes/después: sin cambios en importes ni cierres.
- Lectura real de detalle mediante cajaService: medios digitales habilitados.
