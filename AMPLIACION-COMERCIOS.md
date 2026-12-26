# Productos, presentaciones y escáner

Esta ampliación mantiene el proyecto MVC y la base única con `forrajeriaId`. Los nombres internos de forrajería se conservan para no romper los módulos existentes; las unidades y presentaciones no se limitan al rubro.

## Uso

En Productos y stock → Nuevo producto, elegir cómo se compra y vende. Para cajas, packs, bolsas o bidones, indicar contenido por envase, costo del envase, cantidad comprada y los dos precios de venta. El costo mostrado en el catálogo corresponde a la unidad base. Marca, categoría y códigos son opcionales.

Ejemplo: dos cajas de 24 paquetes, costo $12.000 por caja, venta individual $800 y caja $16.000. El inventario será 48 paquetes y el costo base $500; vender dos paquetes y una caja descontará 26 paquetes y cobrará $17.600.

Cada presentación tiene su factor y código; todos los movimientos afectan `productos.stock`. Las presentaciones existentes conservan su factor; se pueden agregar otras y editar nombres, precios y códigos sin alterar ventas anteriores. Los productos anteriores reciben una presentación de factor 1 sin reinterpretar sus cantidades.

Para otros formatos se configura una presentación base de factor 1 y las presentaciones adicionales, como docena, botella, paquete o medio kilo.

## Envases cerrados y abiertos

El control físico está activado inicialmente para bolsas y bidones y es opcional para cajas y packs. La suma del contenido de todos los envases debe coincidir con el stock único del producto. No representa existencias adicionales.

Al vender fraccionado se consume primero contenido abierto y se abren los envases necesarios. Para vender cerrado se exige un envase cerrado del tamaño correspondiente. La pantalla muestra cantidad cerrada, contenido abierto y total.

En Ingreso / ajuste se registran recepciones, pérdidas y conteos físicos con motivo. Para inventario existente abierto se escribe el contenido de cada envase en una línea separada. Las devoluciones de productos con control físico exigen clasificar su estado; devolver una bolsa abierta nunca la convierte automáticamente en cerrada. Las ventas anuladas no se pueden anular nuevamente.

## Precisión y valoración

El servidor calcula con enteros de precisión fija: inventario con 3 decimales, costo unitario con 4 y dinero con 2. Las conversiones que exigirían mayor precisión se rechazan. No se utiliza resta binaria de punto flotante para inventario.

Las recepciones con costo utilizan promedio ponderado:

`nuevoCostoBase = (stockAnterior × costoAnterior + cantidadRecibidaBase × costoRecibidoBase) / nuevoStockBase`

El costo de compra de una presentación se divide por su factor. Los conteos físicos conservan el costo existente. Las listas de precios actualizan el costo de referencia; no son compras y no aplican promedio ni aumentan existencias de productos existentes.

Cada venta conserva presentación, factor, cantidad base, costo y precio históricos. Ganancia bruta = importe neto vendido menos costo vendido; no representa resultado neto del negocio.

## Promociones y caja

En Promociones se elige producto, presentación, cantidad mínima y precio de grupo o descuento porcentual. Puede limitarse a efectivo, transferencia u otro medio. Para grupos, por ejemplo 3 unidades por $5.000, los grupos completos usan ese precio y el sobrante usa precio normal.

Se aplica la mejor promoción de cada línea, sin acumulación. El vendedor no puede enviar descuentos arbitrarios; el dueño puede registrar un descuento adicional. El total se cotiza en el servidor y se vuelve a verificar al confirmar. Si cambió, se pide revisar la cotización.

Los totales de ventas y anulaciones impactan en caja. Una devolución después del cierre conserva el cierre histórico; el reintegro de dinero debe registrarse en la caja que corresponda como movimiento administrativo.

## Escáner USB

El lector debe funcionar como teclado con sufijo Enter. El campo de códigos permite escribir y escanear; fuera de otros campos editables también se reconocen ráfagas rápidas sin enfocarlo. Mientras se edita otro campo, el lector debe apuntar al campo de escáner para evitar interferir con la edición.

Cada Enter confirma una lectura. Volver a escanear incrementa la cantidad de esa presentación. Un código desconocido muestra un error y no agrega mercadería. Los eventos de repetición del teclado se ignoran.

## Cámara y celular vinculado

«Escanear con celular / cámara» abre la cámara del dispositivo que está usando Ventas. El usuario también puede iniciar sesión desde un celular y completar la venta allí.

«Vincular celular como escáner» genera un QR temporal de un solo uso. El teléfono puede enviar códigos al carrito de la computadora, pero no consultar costos ni confirmar ventas. La entrega usa consultas periódicas de 600 ms, con identificadores de evento para evitar duplicaciones. La sesión dura 10 minutos y se invalida al desvincular, confirmar la venta o abandonar la pantalla. Reiniciar el servidor también la invalida. Esta implementación requiere un proceso del backend; varias réplicas necesitan un almacén compartido para sesiones.

La cámara requiere HTTPS en un celular físico, permiso del navegador y una dirección accesible desde ambos dispositivos. `localhost` y `127.0.0.1` en el teléfono apuntan al teléfono. El sistema local no publica automáticamente una dirección HTTPS: configurar el proxy/dominio de despliegue y escribir esa dirección en la vinculación, o definir `VITE_PUBLIC_URL` al compilar. En la computadora la cámara también puede funcionar desde localhost.

La lectura admite EAN-13, EAN-8, UPC-A y Code 128 mediante [ZXing Browser](https://github.com/zxing-js/browser); los QR se generan con [node-qrcode](https://github.com/soldair/node-qrcode). Una misma etiqueta que permanece frente a la cámara se lee una vez. Retirar y volver a presentar el producto, o usar «Leer otro igual», permite repetir la lectura intencionalmente.

## Importación

El mapeo agrega tipo comercial, nombre de presentación, contenido por envase, cantidad comprada, costo por envase, código del envase y precios individual / kilo / litro / envase. Si faltan tipo y contenido, pueden completarse en las opciones del proveedor antes de generar la vista previa. Esta configuración se guarda en las plantillas.

Los nuevos productos pueden registrar el inventario inicial comprado. Para productos existentes, las compras se registran desde Ingreso de mercadería, para conservar el costo promedio y la clasificación de envases. El importador rechaza reinterpretaciones de la unidad base y no asume conversiones a partir del nombre.

La reversión restaura precios de producto y presentación cuando no hay cambios posteriores en conflicto. No revierte stock ni ventas históricas. Cada fila se procesa con un punto de restauración dentro de la transacción para que una fila fallida no deje productos incompletos.

## Migración y respaldo

- `backend/scripts/respaldarBase.js`: respaldo SQL consistente, guardado en `backend/backups/` (fuera del control de versiones).
- `backend/scripts/probarMigracion.js <archivo.sql>`: restaura el respaldo en una base nueva de pruebas, aplica dos veces la migración y verifica cantidades de filas y huellas de los valores originales.
- `backend/scripts/migrarPresentaciones.js`: agrega columnas y tablas faltantes y crea las presentaciones iniciales. No ejecuta DROP ni `sync({alter:true})`.

Las nuevas tablas son `presentaciones_producto`, `codigos_producto` y `envases_inventario`. Se agregan datos de presentación a detalles, movimientos, historial de precios y plantillas. El esquema original y las ventas anteriores se conservan.

## Pruebas

`$env:DB_NAME='comercio_test'; npm test` crea una base nueva y ejecuta las suites originales más escenarios de paquetes, fraccionamiento, promociones, devolución, precisión, concurrencia, caja, aislamiento, QR e importación.

`node frontend/tests/testCodigos.cjs` genera y decodifica imágenes EAN-13, EAN-8, UPC-A y Code 128.

Para la prueba de navegador, con una base de pruebas ya preparada:

```powershell
$env:DB_NAME='nombre_de_la_base_test_preparada'
$env:NODE_ENV='test'
npm run build
node frontend/tests/testNavegador.cjs
```

Usa Edge sin interfaz y datos exclusivos de prueba. Comprueba formulario, teclado USB simulado, venta y conversión, QR entre dos navegadores, cámara simulada, pantalla móvil y ausencia de errores JavaScript. No reemplaza la comprobación con un lector USB y un celular físicos. El código y las pruebas no habilitan por sí solos un despliegue HTTPS público.
