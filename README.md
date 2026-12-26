Ver la ampliacion de productos, presentaciones y escaner en [AMPLIACION-COMERCIOS.md](AMPLIACION-COMERCIOS.md).


para subir al vps=====.\deploy\armar-paquete.ps1 -Subir


cd "C:\Users\Home\OneDrive\Escritorio\Mis Proyectos\sistema-forrajerias-saas"
.\deploy\armar-paquete.ps1 -Subir



# Sistema de forrajerías SaaS

Aplicación React + Express MVC con MySQL compartido y separación por `forrajeriaId`. La interfaz incluye acceso por rol, productos, inventario, ventas, caja, proveedores, vendedores, reportes, exportación, importación Excel/CSV/PDF, actualización de precios y administración de clientes.

## Ejecutar localmente

Requiere Node.js 20 o superior y MySQL/MariaDB. Las dependencias ya están instaladas en este workspace; en otra computadora ejecutar `npm install --prefix backend` y `npm install --prefix frontend`.

1. Revisar `backend/.env`. Para una instalación nueva copiar `backend/.env.example` a `backend/.env` y completar conexión, `JWT_SECRET`, `PREVIEW_SECRET` y `SUPERADMIN_PASSWORD` (mínimo 12 caracteres). No sobrescribir un `.env` existente.
2. Crear la base MySQL indicada por `DB_NAME`. `DB_SYNC=true` crea tablas faltantes al arrancar; no borra datos ni altera tablas existentes.
3. Iniciar MySQL. Esta instalación trae `backend/data/my.ini` para MariaDB local en el puerto 3307; ese directorio contiene los datos del proyecto y debe conservarse.
4. Desde la raíz: `npm run dev`.
5. Abrir http://localhost:5173. El administrador inicial usa `superadmin` y la contraseña configurada. Los usuarios anteriores conservan sus credenciales.

El superadministrador registra la forrajería y su dueño. El dueño carga productos, proveedores y vendedores. El vendedor no recibe costos ni accede a importaciones o reportes de ganancias.

Para servir la versión compilada desde Express: `npm run build`, luego `npm start` y abrir http://localhost:3001. El backend sirve las rutas de React y la API.

## Importaciones y precios

Subir `.xlsx`, `.xls`, `.csv` o un PDF con texto. Elegir hoja, filas de encabezados y datos; volver a leer encabezados si cambiaron. Mapear las columnas, elegir proveedor, acción, regla de precio y redondeo. Se pueden guardar y recuperar plantillas por proveedor. El CSV detecta separadores coma, punto y coma o tabulación.

La vista previa firma las filas durante 15 minutos. La confirmación es de un solo uso en el proceso del servidor. Las actualizaciones masivas verifican además que los costos y precios todavía coincidan con los de la vista previa. Un cambio de parámetros exige simular nuevamente. No se unen productos por similitud sin confirmar la sugerencia.

Los precios importados se guardan exactamente como se revisaron; los movimientos de stock no recalculan precios. La opción de actualizar solamente costos conserva el precio de venta. El indicador de impuestos registra el tratamiento de la lista y no calcula IVA automáticamente.

Los PDF escaneados se detectan y se informa que necesitan OCR. **No hay un motor OCR integrado**: deben convertirse a una tabla revisada antes de importarlos. La extracción de PDF con texto depende del formato de la tabla; verificar siempre la vista previa. Los archivos originales se guardan en una carpeta privada; no existe una URL pública de descargas.

La reversión restaura costos y precios sin tocar ventas históricas ni stock; omite productos con cambios posteriores en conflicto.

## Suscripciones y Mercado Pago

Sin credenciales configuradas se puede trabajar durante la prueba, pero no se crean enlaces falsos ni se aprueban pagos automáticamente. El modo simulado está restringido a pruebas y no sirve para cobrar.

Para validar la integración con cuentas de prueba de Mercado Pago:

- Configurar `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` y la URL pública HTTPS del frontend en `APP_URL`.
- Registrar el correo del titular de cada cliente. Se crea una suscripción individual pendiente con su `external_reference`, importe mensual y moneda ARS.
- Registrar el webhook público `POST /api/mercadopago/webhook` para `payment`, `subscription_preapproval` y `subscription_authorized_payment`.
- El receptor valida HMAC en `x-signature` y consulta el recurso oficial antes de registrar pagos. El recurso, la referencia del cliente, la moneda y el importe deben ser coherentes.
- Los pagos aprobados se registran con una transacción y bloqueo por cliente; un pago duplicado no extiende dos veces el período. Los pendientes y rechazados no renuevan.
- El trabajo periódico revisa vencimientos y recupera pagos de las últimas 100 notificaciones consultables por cliente cada 15 minutos. La API comprueba vigencia en cada operación y bloquea al llegar al límite exacto de tolerancia de dos horas.
- El dueño puede pausar o cancelar. El administrador puede cambiar importes, otorgar días, suspender y registrar pagos excepcionales con referencia única y motivo mediante la API; estas acciones quedan auditadas.

Documentación utilizada: [suscripciones pendientes](https://www.mercadopago.com.ar/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/pending-payments), [validación de webhooks](https://www.mercadopago.com.ar/developers/en/docs/wallet-connect/notifications).

**La integración todavía requiere una prueba de punta a punta con las credenciales y cuentas de prueba del titular.** No se hicieron cobros ni se utilizaron credenciales reales. Una conciliación con más de 100 pagos por cliente requiere paginación.

## Ventas sin conexión

Con conexión, usar «Autorizar ventas offline» en Ventas. En esa misma pestaña se puede seguir trabajando al perder conexión, mientras dure la autorización. Las ventas quedan en el almacenamiento local, separadas por usuario y forrajería. Al reconectar, «Sincronizar ventas pendientes» registra ventas reales y deduplica UUID; las que fallan permanecen pendientes.

La vigencia se emite con el reloj del servidor y se limita al fin de tolerancia. En la pestaña se usa tiempo monotónico, no la fecha de Windows. Recargar o cerrar la aplicación pierde la autorización en memoria; se necesita conexión para emitir otra. Las ventas pendientes se conservan.

Limitación técnica: un navegador bajo control del usuario no permite demostrar de manera absoluta la hora en que se originó una operación offline. El servidor valida firma, usuario, negocio y período declarado. No se promete inmunidad ante manipulación deliberada del cliente ni dos días sin internet con bloqueo remoto exacto. Para ese nivel de garantía hace falta un cliente de confianza o trabajar conectado.

## Verificación

Con MySQL encendido, desde PowerShell en la raíz:

```powershell
$env:DB_NAME='forrajeria_test'
npm test
```

El ejecutor crea una base nueva con sufijo temporal y ejecuta importación/precios, suscripciones, aislamiento y pruebas HTTP de seguridad. No borra ni usa la base del negocio. Las bases de pruebas se conservan para inspección y pueden eliminarse después desde el administrador MySQL.

`npm run build` verifica la compilación del frontend. Las pruebas HTTP cubren permisos, archivos privados, rutas internas, vista previa obligatoria, cambios de parámetros, stock cero, proveedores ajenos, suspensión, webhooks firmados y duplicados, pagos concurrentes, fin de mes, sincronización offline e importación completa.

## Antes de usar en producción

Rotar cualquier contraseña inicial anterior; configurar secretos aleatorios, HTTPS y credenciales del titular. Mantener copias de seguridad de MySQL y archivos privados. No usar `DB_SYNC` para migrar esquemas existentes. Las confirmaciones de importación consumidas se guardan en memoria: esta versión debe correr en un solo proceso; para varias réplicas hace falta persistir ese control compartido. La administración de pagos excepcionales está disponible por API y no tiene formulario propio. No se realizó prueba visual automatizada en un navegador.
