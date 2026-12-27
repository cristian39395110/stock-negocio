# Control de stock (sistema-forrajerias-saas)

Programa de control de stock para varios negocios (forrajerías, almacenes, kioscos). Corre en el mismo VPS que el supermercado (supersanluis.com.ar), pero es **otro proyecto**: el súper se maneja desde su propia carpeta y su propia sesión de Claude. Desde acá no se toca el código del súper.

## Stack
- Backend: Express 4 (CommonJS), Sequelize, MySQL/MariaDB. Hay varios negocios en la misma base: cada fila lleva `forrajeriaId`, y nunca se cruzan datos entre negocios.
- Frontend: React + Vite (`frontend/`).
- Roles: `superadmin`, `dueño`, `vendedor`, `promotor`.
- Usa OpenAI (gpt-4.1-mini) solo para "Cargar remito con IA" y para detectar columnas al importar un Excel de proveedor. La carga de productos no usa IA.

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
- Compilar el frontend: `cd frontend && node node_modules/vite/bin/vite.js build`.

## Subir al VPS
- Desde la PC: `.\deploy\armar-paquete.ps1 -Subir`.
- En el VPS queda en `/var/www/control-stock-codigo-barras`, con el proceso pm2 `control-stock`. Los datos compartidos están en `shared/`: el `.env`, `imagenes-productos` y `uploads`.
- `deploy/actualizar.sh` respalda la base y después corre cada script de `deploy/migraciones.txt` con `--aplicar --produccion-autorizada`. Todos son idempotentes y solo agregan lo que falta.

## Reglas del dueño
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
- El ticket (`services/ticketVenta.js`) no es factura; la factura electrónica va aparte (`ComprobanteVista`).

## Estado al 2026-12-26
- Commits: d675226 (estado inicial), 2878a57 (catálogo), d9c8b65 (sugerencias), a4d8a65 (primero el súper).
- Ya subido al VPS: el catálogo (2878a57), con la migración `aplicarCatalogoReferencia.js`.
- Pendiente:
  1. Subir d9c8b65 y a4d8a65 con `.\deploy\armar-paquete.ps1 -Subir`. La migración `aplicarCatalogoSugerencias.js` crea solo `catalogo_referencia_descartes`.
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
