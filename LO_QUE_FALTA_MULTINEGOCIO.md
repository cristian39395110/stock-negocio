# Lo que falta para que sea multinegocio y para venderlo por mes

Estado al 01/11/2026. Lista de trabajo para seguir: marcar con `[x]` lo que se vaya terminando.
Orden sugerido: **1 → 2 → 3 → 4**. Lo de la sección 1 vale para cualquier rubro y va primero.

---

## 1. Antes de cobrarle al primer cliente (obligatorio)

### Cobro con Mercado Pago
- [ ] En el `.env` del VPS el token tiene que llamarse **`MERCADOPAGO_ACCESS_TOKEN`** (el código lee ese nombre; en el `.env` local está como `MERCADO_PAGO_ACCESS_TOKEN` y no se usa).
- [ ] Revisar `MERCADOPAGO_WEBHOOK_SECRET`: hoy tiene un valor que empieza con `TEST-` (parece un token, no la clave secreta del webhook). La clave real está en Mercado Pago Developers → tu aplicación → Webhooks → "Clave secreta". Si está mal, los pagos no renuevan la suscripción solos.
- [ ] En local usar credenciales de prueba (`TEST-…`), no las de producción (`APP_USR-…`).
- [ ] Hacer un pago real chico de punta a punta: pagar → se renueva → vence → se corta a las 48 h → se reactiva al pagar.

### Despliegue en el VPS (siempre con respaldo previo de la base)
- [ ] `node scripts/respaldarBase.js`
- [ ] `node scripts/aplicarPromocionesCombo.js --aplicar --produccion-autorizada` (tabla de combos)
- [ ] `node scripts/aplicarPagoMixto.js --aplicar --produccion-autorizada` (columnas del pago mixto). **Si se sube el código sin esta migración, las ventas y la caja fallan.**
- [ ] `node scripts/aplicarRubro.js --aplicar --produccion-autorizada` (columna `forrajerias.rubro`; los negocios existentes quedan como forrajería). **Sin esta migración falla el ingreso al sistema**, porque el modelo ya lee el rubro.
- [ ] `.env` del VPS: `HORAS_TOLERANCIA_VENCIMIENTO=48` y `OFFLINE_TOKEN_DURACION_HORAS=48`.
- [ ] Reiniciar el backend y hacer una venta de prueba (efectivo, mixto) y un cierre de caja.

### Que no se pierdan datos y enterarse si algo se cae
- [ ] Respaldo automático diario de la base de producción, guardado **fuera del VPS** (otro servidor, Google Drive, S3…), y probar una restauración al menos una vez.
- [ ] Monitor de disponibilidad (UptimeRobot o similar) que avise por WhatsApp o mail si el sitio no responde.
- [ ] HTTPS en el dominio (también es necesario para usar la cámara del celular como escáner).

---

## 2. Que sirva para cualquier negocio (no solo forrajerías)

### Nombre y textos
- [x] Elegir un **nombre comercial neutro**: **Cuenta Clara** (02/11/2026). Pendiente: revisar que esté libre en el INPI (clases 9 y 42), el dominio en nic.ar y las redes.
- [x] Cambiar los textos visibles (02/11/2026): pantalla de ingreso ("Cuenta Clara", "Ingresá a tu negocio"), barra lateral (nombre del local grande y "con Cuenta Clara" chico), título de la pestaña, panel del superadmin ("Negocios"), Equipo, Importaciones, archivo exportado `cuenta-clara-datos.json`, descripción del pago en Mercado Pago ("Cuenta Clara - <negocio>") y nombre del plan para suscripciones nuevas. Las suscripciones ya creadas en Mercado Pago conservan su descripción anterior.
- [x] **No cambiar** los nombres internos (`forrajeriaId`, tablas, claves de `offline.js`): el cliente no los ve, y cambiarlos rompería datos y ventas sin internet pendientes.

### Rubro del negocio
- [x] Al dar de alta un negocio, elegir el **rubro**: forrajería, ferretería, almacén, artículos de limpieza, kiosco, otro. *(02/11/2026: panel del superadmin; columna "Rubro" en la tabla.)*
- [x] Según el rubro, cargar:
  - categorías iniciales; *(sugeridas en el Alta rápida)*
  - tipos de presentación sugeridos en el **Alta rápida**; *(orden de los tipos; en ferretería, almacén, etc. "Bolsa" se muestra como "Por peso")*
  - ejemplos de promociones y textos de ayuda. *(Promociones ya no nombra marcas)*
- [x] Datos de ejemplo por rubro para la prueba gratis (el ferretero ve tornillos y cables, no alimento balanceado). *(casilla "Cargar productos de ejemplo" en el alta; 7 a 9 productos por rubro, en `backend/src/config/rubros.js`)*
- [x] Permitir cambiar el rubro de un negocio ya creado. *(02/11/2026: selector en la columna "Rubro" del panel del superadmin, con confirmación y registro en auditoría; no toca productos ni ventas.)*

---

## 3. Lo que necesita una ferretería (y otros comercios grandes)

- [ ] **Volver a mostrar "Importar productos" (Excel)**, al menos para ferreterías o en ciertos planes. Las listas de precios de proveedores tienen miles de artículos y el remito con IA no las reemplaza. El código de la página sigue en `frontend/src/pages/ImportacionesPage.jsx`: solo se sacó el enlace del menú en `App.jsx`, y la ruta `/importaciones` sigue existiendo.
- [x] **Venta por metro** (cable, cadena, manguera, alambre): nuevo tipo en el Alta rápida (por ejemplo, rollo de 100 m que se vende de a metro), usando el fraccionado que ya existe. *(tipo `metro`; rollo o bobina; detecta "rollo 100 m" o "50 mts" en el nombre. El formulario completo de producto todavía no lo ofrece: se carga por Alta rápida.)*
- [x] **Venta por peso genérica** (tornillos o clavos por kilo) y por caja/unidad. *(tipo "Por peso" con envase bolsa, caja o bulto; caja/unidad ya existía con "Pack o caja")*
- [x] **Búsqueda rápida en catálogos grandes:** código interno, código del proveedor, marca y medida ("tornillo 8x1"). Probarla con 5.000 artículos o más. *(busca por palabras en cualquier orden; "8x1" = "8 x 1", "2.5" = "2,5". Con 5.000 artículos, la búsqueda más lenta tardó 245 ms.)*
- [ ] **Presupuestos:** armar, imprimir o mandar por WhatsApp, y convertir en venta.
- [x] Varios códigos de proveedor por producto (el mismo artículo con distinto código según la distribuidora). *(botón "Códigos de proveedor" en cada producto; usa la tabla de asociaciones de los remitos con IA, sin migración nueva)*
- [x] Que el remito con IA reconozca un producto por el código de proveedor cargado a mano. *(02/11/2026: lo propone como candidato con el motivo "Código del proveedor coincidente"; el usuario lo revisa antes de confirmar.)*

---

## 4. Mejoras para venderlo por mes

### Funciones que más ayudan a vender (en este orden)
1. [ ] **Factura electrónica ARCA (ex AFIP)**: es lo primero que pregunta cualquier comercio.
2. [ ] **Cuenta corriente / fiado** de clientes (muy usado en forrajerías, ferreterías y almacenes de barrio).
3. [ ] **Carga por escaneo** con base de códigos de barras argentinos (Open Food Facts + caché propia): reduce el trabajo del primer día. Pendiente: probar cobertura con 10–15 códigos reales.
4. [ ] **Resumen diario por WhatsApp al dueño**: ventas del día, efectivo esperado, stock bajo.
5. [ ] **Exportar datos a Excel** (ventas y productos): da confianza de que los datos son del cliente.

### Precio y planes
- [ ] Cobrar en **pesos con ajuste trimestral** (o atado al dólar) para que la inflación no se coma el margen.
- [ ] **Limitar los remitos con IA por plan** (por ejemplo 30 por mes) y cobrar el excedente: cada remito tiene costo de IA.
- [ ] Planes por tamaño, no por rubro:
  - **Básico:** ventas, stock, caja, 1 usuario.
  - **Completo:** remitos con IA, promociones, varios vendedores, reportes.
  - **Sucursales:** más adelante.
- [ ] **Prueba gratis de 7 a 14 días** con datos de ejemplo del rubro.
- [ ] Ofrecer la **carga del catálogo inicial** como servicio (pago o incluido el primer mes).

### Que no se den de baja
- [ ] **Arranque guiado** el primer día: abrir caja → cargar 5 productos con Alta rápida → subir un remito → hacer una venta.
- [ ] **Soporte por WhatsApp** con horario claro.
- [ ] **Videos de 1 minuto** por tarea: cobrar mixto, cerrar la caja, subir un remito, actualizar precios por proveedor.

### Legal y administrativo
- [ ] **Términos y condiciones** y **política de privacidad**: qué datos se guardan, que el cliente es dueño de sus datos, qué pasa si deja de pagar (corte a las 48 h, puede seguir consultando).
- [ ] Facturarles a tus clientes (monotributo u otra categoría, según corresponda).

### Cómo salir a vender
- [ ] Conseguir **1 o 2 negocios por rubro** (forrajería, ferretería, almacén) que lo usen gratis o a mitad de precio 1 o 2 meses, a cambio de decirte qué les falta.
- [ ] Una página de venta por rubro ("Sistema para ferreterías", "Sistema para forrajerías") con capturas de ese rubro.
- [ ] Con esos casos reales, fijar el precio final.

---

## 5. Notas técnicas para retomar

- **Base local:** MariaDB de XAMPP reconstruida el 01/11/2026 desde volcados SQL. Respaldos:
  - `C:\xampp\mysql\data-lsn-danada-2026-11-01` (carpeta vieja)
  - `C:\xampp\mysql\data-respaldo-2026-11-01`
  - `C:\xampp\mysql\respaldos-sql-2026-11-01\` (volcados)
  - Se pueden borrar cuando todo esté estable.
- **Respaldos de archivos de cada cambio:** carpeta `respaldos/` en la raíz del proyecto, una subcarpeta por tanda, con `SHA256SUMS.txt`.
- **Pruebas del backend con MySQL:** crear una base aislada con `DB_NAME=forrajeria_test_<número> node scripts/prepararBasePruebas.js` y correr los `tests/test*.js`.
  - Para las pruebas de remitos y pago mixto, copiar a esa base las tablas `remitos_ia`, `remitos_ia_detalle` y `asociaciones_producto_proveedor` con `CREATE TABLE <base>.<tabla> LIKE forrajeria_saas.<tabla>`.
  - `testSuscripciones.js` se corre con Mercado Pago simulado, porque en desarrollo no se crea el link de pago.
  - Rubro, ejemplos, metro y códigos de proveedor: `tests/testRubrosMetroCodigos.js`. Catálogo de 5.000 artículos: `tests/testBusquedaCatalogoGrande.js`. Las dos necesitan la tabla `asociaciones_producto_proveedor` copiada en la base de prueba.
- **Pruebas del frontend (desde la carpeta `frontend`):**
  - `npm run test:logica`: cálculos sin navegador (alta rápida, precios, remitos, ventas fraccionadas).
  - `npm run test:pantallas`: compila, levanta solo los servidores (5187 y 5188), corre todas las `tests/*.spec.cjs` y la de precios por porcentaje, y los apaga. No usa backend ni base. Para una sola: `node tests/correrPantallas.mjs tests/altaRapida.spec.cjs`.
  - De punta a punta con backend real: `npx vite build` y después `node tests/testEscanerCarrito.cjs`, `tests/testPreciosPromosRemitos.cjs`, `tests/testMixtoProveedoresTipos.cjs`, `tests/testProveedoresProductos.cjs` y `tests/testCodigos.cjs`, con `DB_NAME` de prueba.
- **Pruebas de punta a punta actualizadas el 02/11/2026:** todas las `frontend/tests/test*.cjs` pasan (abren la caja antes de vender y usan las pantallas actuales). `testNavegador.cjs` se retiró a `respaldos/pruebas-retiradas/` (lo cubre `testEscanerCarrito.cjs`).
- **Contenido físico** (2,25 L, botella): el formulario de producto ya no lo pide desde el 24/10; lo cargan el remito con IA y la importación. `testContenidoFisico.cjs` verifica que se muestre en el nombre y que editar no lo pierda.
- **Carga por partes:** Productos y Ventas vienen con la app; las demás pantallas, la cámara (ZXing) y el QR se descargan aparte (el archivo principal bajó de 1.000 KB a 335 KB). Apenas abre la app, el resto se descarga en segundo plano para que funcione sin internet; lo verifica `tests/offline48.spec.cjs`.
