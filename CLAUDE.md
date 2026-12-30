# Control de stock (sistema-forrajerias-saas)

Programa de control de stock para varios negocios (forrajerías, almacenes, kioscos, carnicerías). Corre en el mismo VPS que el supermercado (supersanluis.com.ar), pero es **otro proyecto**: el súper se maneja desde su propia carpeta y su propia sesión de Claude. Desde acá no se toca el código del súper.

## Stack
- Backend: Express 4 (CommonJS), Sequelize, MySQL/MariaDB. Hay varios negocios en la misma base: cada fila lleva `forrajeriaId`, y nunca se cruzan datos entre negocios.
- Frontend: React + Vite (`frontend/`).
- Roles: `superadmin`, `dueño`, `vendedor`, `promotor`.
- Usa OpenAI (gpt-4.1-mini) solo para "Cargar remito con IA" y para detectar columnas al importar un Excel de proveedor. La carga de productos no usa IA.

## Probar en la nube
- `npm ci` en `backend` y `frontend`, un MariaDB/MySQL vacío (root sin clave) y `DB_HOST=127.0.0.1 DB_PORT=3306 bash scripts/pruebas-nube.sh`. No hay `.env` ni hace falta.
- **Probar según el tamaño del cambio** (al dueño le resultó muy lento). El pull request y el Merge ya corren `pruebas-nube.sh` en GitHub y frenan la subida si algo falla: no repetirla entera antes por las dudas.
  - Solo textos, colores o acomodar una pantalla: instalar solo `frontend`, compilar y mirar una captura en celular y en PC. Sin base de datos ni pruebas del backend.
  - Cambia cómo funciona una pantalla: lo anterior más la prueba de esa pantalla.
  - Toca ventas, stock, caja, fiados, precios, permisos, ingreso de usuarios, datos entre negocios o la base: todas las pruebas de esa parte, siempre, aunque tarde.

## Probar en la PC
- MySQL de XAMPP en el puerto 3306: `C:\xampp\mysql\bin\mysqld.exe --defaults-file=C:\xampp\mysql\bin\my.ini`.
- Las pruebas usan una base cuyo nombre contiene "test":
  ```
  cd backend
  export DB_NAME=forrajeria_test_<algo> NODE_ENV=test
  node scripts/prepararBasePruebas.js
  node tests/testCatalogoReferencia.js
  ```
- Suite completa desde la raíz: `DB_NAME=forrajeria_test node scripts/test.js`. `testImportadorYPrecios` Caso 13 (leer una tabla dentro de un PDF) ya fallaba antes de 2026-12-26 y no tiene que ver con el catálogo.
- Pantalla de Ventas completa (navegador + backend real, 1 minuto): preparar la base y después `cd frontend && node node_modules/vite/bin/vite.js build && DB_NAME=forrajeria_test_<algo> NODE_ENV=test node tests/testVentasMostrador.cjs`. Deja capturas en `frontend/test-results/mostrador`.
- Modo fácil, llegó mercadería, precios, fotos y permisos (navegador + backend real; el súper y la IA son simulados): `node tests/testModoFacil.cjs <parte>` desde `frontend`, con `ventas`, `mercaderia`, `precios`, `permisos`, `pantallas`, `carniceria` o `diseno` (mide tamaños, carrito con 0, 1 y 8 productos, y que entre sin bajar). Se pueden correr a la vez si cada una usa su propia base. No correrlas junto con `correrPantallas.mjs`, que recompila `dist` mientras tanto. Capturas en `frontend/test-results/facil`.
- Pruebas viejas que ya fallaban antes de 2026-12-27 y siguen igual: en `frontend/tests`, testCaja, testCargaFraccionada, testBolsasBidonesPersistencia, testModulosCompletos, testEscanerCarrito, testMixtoProveedoresTipos, testPreciosPromosRemitos y testProveedoresProductos (buscan pantallas o textos que ya cambiaron); en `backend/tests`, testAltaRapida, testRemitosIA y testEliminarNegocio.
- Compilar el frontend: `cd frontend && node node_modules/vite/bin/vite.js build`.

## Subir al VPS
- **Sube solo al hacer Merge en `main`** (el dueño trabaja desde el celular, con la PC apagada): repo privado `cristian39395110/stock-negocio`. Prueba, compila, arma el paquete, respalda (quedan los 2 respaldos más nuevos) y actualiza; si la versión nueva no arranca, vuelve sola a la anterior. Para repetir una subida: Actions → "Subir al VPS" → Run workflow. `.github/workflows/subir-vps.yml`.
  - **Todo lo que entra en `main` llega a los clientes.** Claude nunca hace Merge ni push a `main` sin que el dueño lo pida para ese cambio: trabaja en una rama con pull request, donde solo se prueba (`scripts/pruebas-nube.sh`). Los cambios que son solo de archivos `.md` no suben nada.
  - Si la versión trae una migración nueva o cambiada, se frena, muestra el script con el SQL y no sube nada hasta que el dueño lo repita con la casilla "Ya vi el SQL y autorizo cambios en la base".
  - La llave (secreto `STOCKSECRET`) solo puede llamar a `recibir-github.sh` en el VPS. Se crea o se cambia con `.\deploy\instalar-boton.ps1`. Igual, el programa corre como root: quien pueda cambiar `main` y tocar el botón puede correr código en el VPS.
  - Si cambia `recibir-github.sh`, hay que volver a correr `instalar-boton.ps1`.
- Al terminar un cambio en la nube: dejarlo en una rama con pull request, decirle al dueño en palabras simples qué cambió, y mostrarle el SQL si lo hay. Él hace Merge y se sube solo.
- En la nube, si se agrega una migración, sumar también la tabla o columna a `deploy/esquema-base.sql` a mano (la PC lo genera sola desde su base).
- Desde la PC: primero `git pull`, después `.\deploy\armar-paquete.ps1 -Subir`.
- En el VPS queda en `/var/www/control-stock-codigo-barras`, con el proceso pm2 `control-stock`. Los datos compartidos están en `shared/`: el `.env`, `imagenes-productos` y `uploads`.
- `deploy/actualizar.sh` respalda la base y después corre cada script de `deploy/migraciones.txt` con `--aplicar --produccion-autorizada`. Todos son idempotentes y solo agregan lo que falta.

## Reglas del dueño
- **Al empezar cada sesión en la PC, antes de tocar nada: `git pull --ff-only`.** El dueño trabaja también desde el celular y no se va a acordar. Si no se puede (hay cambios sin guardar o las dos partes avanzaron), explicárselo y resolverlo sin perder nada.
- Mostrar el SQL antes de cualquier cambio en la base del VPS. Nada de migraciones sin su "dale".
- Nunca pedir, mostrar ni guardar contraseñas, claves ni el contenido del `.env`. Los comandos del VPS los corre el dueño y pega la salida.
- Guardar en git solo funciones terminadas y probadas. Los mensajes de commit terminan con la línea Co-Authored-By de Claude.
- Explicar en castellano simple, sin jerga. Cuando el dueño dice "no hagas código", solo se conversa.
- A los negocios nunca les llegan costos ni precios del súper ni del mayorista: cada negocio pone los suyos.

## Cómo se completa un producto nuevo (Alta rápida / Nuevo producto)
Cuando un negocio escanea un código o escribe un nombre (por ejemplo "pure"), se busca en este orden:
1. **Sus propios productos** (avisa si ya lo tiene).
2. **El supermercado**, por un canal privado (`backend/src/services/superService.js`).
3. **El catálogo de productos** (tabla `catalogo_referencia`, `catalogoReferenciaService.js`).
4. **Open Food Facts** (internet, gratis).
5. Si no aparece en ningún lado, lo escribe a mano. Ese producto queda solo en su negocio.

### Canal privado con el súper
- El súper expone `GET /api/v1/interno/catalogo-stock`. Solo contesta si se cumplen tres cosas:
  - la llamada viene de la misma máquina (127.0.0.1);
  - no pasó por nginx (no trae X-Forwarded-For);
  - trae el header `X-Clave-Stock` igual a `STOCK_API_KEY` del súper (32 caracteres o más).

  Si falla cualquiera, responde 404.
- La respuesta tiene la forma `{ productos: [{ nombre, categoria, marca, foto, presentaciones: [{ nombre, contenido, codigos: [] }] }] }`.
  - No trae precios.
  - Incluye categorías ocultas.
  - `foto` es el id de un archivo público: `GET /media/<id>` del súper.
- En el `.env` de este programa:
  - `SUPER_URL=http://127.0.0.1:3003`
  - `SUPER_CLAVE` = la misma clave que `STOCK_API_KEY`.

  Si están vacías, no se consulta el súper.
- Cómo funciona `superService`:
  - Pide la lista entera cada 10 minutos y busca en memoria, así que cada escaneo es instantáneo.
  - Copia las fotos una sola vez a `imagenes-productos/super/`.
  - Si el súper no contesta, sigue con la última lista o con el catálogo.
- Si hace falta cambiar ese canal del lado del súper, se le pide a la sesión del súper. Desde acá no se toca.

### Catálogo de productos (sin precios)
- Lo sube el superadmin en Administración → "Catálogo de productos", con una planilla de columnas Código de barras, Nombre, Marca, Contenido, Categoría y Foto (enlace).
  - Al volver a subir, actualiza y agrega, nunca borra.
  - Las fotos se bajan una vez a `imagenes-productos/referencia/`.
- El archivo correcto es "Catalogo de productos - Control de Stock.xlsx" (5.444 productos, 102 fotos, 242 KB), en Descargas del dueño.
  - El 2026-12-26 se subió por error "precios 10-11.xlsx", la lista cruda del mayorista. Por eso quedaron nombres como "AC. NATURA GIRASOL 900 cc" y sin fotos.
  - Se arregla subiendo el archivo correcto.
- **Sugerencias de los negocios:** los productos con código que cargan los negocios y que no están ni en el súper ni en el catálogo aparecen en esa misma pestaña. El superadmin los aprueba (pasan al catálogo con la foto copiada) o los descarta (tabla `catalogo_referencia_descartes`).
  - Solo se muestra cuántos negocios lo cargaron, nunca cuáles ni sus precios.
  - Se ignoran los códigos de balanza (EAN-13 que empiezan con 2).

## Pantalla de Ventas (mostrador)
- Al agregar un producto nunca usar `scrollIntoView` sobre el carrito: mueve la página entera. Se usa `mostrarDentroDelCarrito`.
- Desde 900 px el carrito va fijo a la derecha; la barra verde es solo para pantallas más chicas.
- "Paga con" y el vuelto son una ayuda en pantalla: no se mandan al servidor. A la caja entra el total de la venta.
- Fotos de productos: `object-fit: scale-down` con fondo blanco (entera y sin agrandar las chicas).
- Productos sueltos (kg o litro, `esSuelto` en `services/ventaFraccionada.js`): "Agregar" abre la ventana de peso/importe y en el carrito la cantidad es un botón con unidad ("350 g"), nunca un campo editable. El stock se sigue guardando en kilos. Metros y unidades siguen como siempre. Prueba: `node tests/correrPantallas.mjs tests/ventaSuelta.spec.cjs` desde `frontend`.
- Escanear un suelto (lector, cámara, celular vinculado o código a mano) abre esa misma ventana; unidad, bolsa con código propio y etiqueta de balanza se agregan directo. Alta rápida guarda el código de la bolsa en la opción suelta: por eso, al escanear, la ventana también ofrece el envase cerrado. Con la ventana abierta no se agrega otro producto ni cobra F12.
- Vender sin stock está bloqueado en la pantalla y en el servidor. Sin internet se permite a propósito: el stock se controla al sincronizar.
- El ticket (`services/ticketVenta.js`) no es factura; la factura electrónica va aparte (`ComprobanteVista`).

## Modo fácil
- Se guarda en `usuarios.modoFacil` (no en el navegador). Lo cambia cada usuario con el interruptor "Modo fácil - letra grande" y el dueño desde Equipo.
- Cambia la pantalla, no las reglas: usa los mismos servicios de ventas, stock, caja y precios. Las pantallas propias están en `components/facil/`, `InicioFacilPage` y `BuscarPrecioPage`; las demás son las normales agrandadas por `styles/modoFacil.css` (letra de 18 px o más, botones de 56 px).
- Los errores se traducen a palabras simples en `services/mensajesFaciles.js`.
- Estilo (aprobado por el dueño el 2026-12-28): tarjetas blancas sin bordes verdes, un solo botón verde lleno por pantalla, letra de 28 (título), 18-20 (normal) y 40 (total), importes "$1.400" sin ",00".
- Colores (pedidos por el dueño el 2026-12-28, "se ve sin estilos"): barra de arriba verde oscuro, cada cosa de Inicio con su color suave (azul, ámbar, lila, rosa), precios sobre verde claro. Están al final de `styles/modoFacil.css`; el verde lleno sigue siendo solo del botón principal.
- Vender: desde 900 px "Lo que lleva" queda fijo a la derecha; en celular es la barra de abajo, que se abre al tocarla. Sin foto se muestra un ícono según el producto (`facil/iconoProducto.js`). "Cambiar precio" está en el menú "...".
- Caja muestra primero cuánto tiene que haber y "Cerrar caja"; el resto va plegado. En Ventas hechas los filtros están en "Filtrar".

## Carnicería
- La ven los negocios con rubro `carniceria` (Administración → "Cambiar rubro") y los de otro rubro a los que el superadmin les dio "También vende carne" (Más ▾; `forrajerias.vendeCarne`). Cada negocio sigue teniendo un solo rubro. El dueño no se lo puede dar solo: lo controla el servidor (403 `SIN_CARNE`). Sacarlo no borra nada. Pantalla "Carne": `CarniceriaPage.jsx`, `carniceriaService.js`, `/api/carniceria`. Prueba: `backend/tests/testCarniceria.js`.
- El carnicero elige cómo trabaja (`carniceria_config.modo`). Pedirle solo kilos, lo pagado y la merma: la tabla de rindes por corte le pareció "un kilombo" al dueño.
  - `junto` (media res, sin pesar cada corte): un solo producto "Carne" (categoría `Carne por cortes`) y cada corte es una presentación con su precio. Entran los kilos menos la merma. En pantalla `separarCortes` los muestra como productos sueltos.
  - `partes` (media res, pesando cada corte): la media res queda colgada y cada corte es un producto propio. Entra al stock al sacarlo y pesarlo, también en medio de una venta. Puede haber varias colgadas a la vez.
  - `directo` (cortes sueltos): usa "Llegó mercadería".
- En `partes` el costo es aproximado (con la merma calculada) hasta "Terminé esta media res"; ahí se reparte lo pagado según el valor de venta de cada corte. Las ventas guardadas no se tocan: la diferencia va a `carniceria_reses.ajusteCosto`. Reportes no la incluye; la cuenta exacta está en Carne → "Cómo va".
- El vendedor puede sacar un corte sin la clave del dueño: solo de una media res que ya cargó el dueño y nunca más kilos que los colgados. Queda anotado y no ve costos.

## Permisos del vendedor
- Nunca recibe costos, ganancias, márgenes ni el valor del stock: `costosVendedorService.js` los saca de toda respuesta de la API. Un dato nuevo de costo tiene que tener costo, ganancia, margen o recargo en el nombre para que se saque solo.
- Cambiar un precio, hacer un descuento, anular (aun una venta propia) o sumar al stock lo que llegó pide la clave del dueño (`autorizacionService.js`). El permiso vale 15 minutos, una sola vez y para esos datos exactos. Queda anotado quién pidió y quién autorizó (Equipo → "Permisos dados con tu clave").
- Los permisos usados se recuerdan en memoria: pm2 tiene que correr una sola instancia. Sin internet no se puede autorizar.

## Llegó mercadería
- "Escanear y contar" (`LlegoMercaderia.jsx`, `POST /productos/ingreso-mercaderia`). El vendedor también cuenta, pero sin costos, precios ni alta de productos, y al terminar el dueño escribe su clave (vale para esa lista exacta). Nada entra al stock hasta "Terminar", que guarda todo o nada y no se duplica si se reintenta.
- Si la IA no está segura de una columna del Excel, pregunta (error 409 `FALTA_COLUMNA`) en vez de adivinar.
- Toda actualización de precios pasa por la lista Antes / Ahora (`ListaPrecios.jsx`), que marca los aumentos de más del 30 %.

## Estado al 2026-12-28
- Commits: d675226 (estado inicial), 2878a57 (catálogo), d9c8b65 (sugerencias), a4d8a65 (primero el súper).
- Ya subido al VPS: el catálogo (2878a57), con la migración `aplicarCatalogoReferencia.js`.
- Ya subido al VPS: 61995ab (mejoras de Ventas), el modo fácil, la venta de sueltos por peso y el rediseño del modo fácil (los dos últimos, solo pantalla, sin cambios en la base), los colores del modo fácil y la carnicería (`aplicarCarniceria.js` crea solo `carniceria_config`, `carniceria_reses` y `carniceria_cortes`). Todo eso se subió el 2026-12-28 (versión 20261228-1147).
- También subido el 2026-12-28 (versión 20261228-1221): "También vende carne" (`aplicarVendeCarne.js` agrega solo `forrajerias.vendeCarne`). La migración `aplicarModoFacil.js` agrega solo `usuarios.modoFacil`. En la PC del dueño hay que correrla también: `node scripts/aplicarModoFacil.js --aplicar` desde `backend`, y lo mismo con `aplicarCarniceria.js` y `aplicarVendeCarne.js` (hechas el 2026-12-28).
- Pedido por el dueño y sin hacer: en Carne, puntos de miles al escribir lo pagado, aviso si el kilo sale demasiado caro, y poder borrar una media res mal cargada si no se vendió nada de ella.
- Pendiente:
  1. (Hecho el 2026-12-28) d9c8b65 y a4d8a65 ya están en el VPS, con `catalogo_referencia_descartes`.
  2. El súper tiene que estar subido con su commit de98be4 (lo hace la sesión del súper).
  3. En el VPS, generar una sola clave y ponerla en los dos `.env`. El dueño corre:
     ```
     K=$(openssl rand -hex 32)
     printf '\nSTOCK_API_KEY=%s\n' "$K" >> /var/www/supero/shared/.env
     printf '\nSUPER_URL=http://127.0.0.1:3003\nSUPER_CLAVE=%s\n' "$K" >> /var/www/control-stock-codigo-barras/shared/.env
     unset K
     pm2 restart supero-backend control-stock --update-env
     ```
     Antes, hacer copia de los dos `.env`.
  4. Comprobar: desde internet `/api/v1/interno/catalogo-stock` tiene que dar 404, y desde el VPS con la clave tiene que dar 200.
  5. Subir el Excel correcto del catálogo.
- Además, en Administración aparece "La copia a Drive no está al día" (falló el 26/12 a las 00:00). Es aparte del catálogo y todavía no se revisó.
