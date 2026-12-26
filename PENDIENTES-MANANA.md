# Pendientes para mañana (12/11/2026)

Todo lo nuevo está hecho y probado **en la PC local**. Lo que falta es subirlo al servidor (VPS) y registrar Cuenta Clara en Mercado Pago.

---

## 1. Registrar Cuenta Clara en Mercado Pago (lo hacés vos, una sola vez, ~10 min)

Es el permiso que le pedís a Mercado Pago para que a cada comercio le aparezca la pantalla de **"Autorizar"** al escanear el QR. Los comercios después no cargan nada: escanean y autorizan.

1. Entrar a **https://www.mercadopago.com.ar/developers** con **tu** cuenta de Mercado Pago.
2. Ir a **"Tus integraciones" → "Crear aplicación"**.
   - Nombre: **Cuenta Clara**
   - Tipo de solución: **pagos presenciales / código QR**
3. En **"URLs de redireccionamiento"** poner (con el dominio real del VPS):
   `https://TU-DOMINIO/api/cobros-mp/oauth/callback`
4. Copiar de las **credenciales de producción**:
   - **Client ID**
   - **Client Secret**
5. Guardarlos para el paso 2.4 (no mandarlos por WhatsApp ni dejarlos en un archivo suelto).

> Los nombres exactos de los menús de Mercado Pago pueden variar un poco.

---

## 2. Subir al VPS (necesito el acceso al servidor)

⚠️ **El orden importa.** Si se sube el código sin correr antes las migraciones, se rompen las ventas, la caja, los productos y hasta el login.

### 2.1 Respaldo de la base del VPS
```
node scripts/respaldarBase.js
```
Verificar que el archivo `.sql` se generó y no está vacío.

### 2.2 Migraciones (desde la carpeta `backend`, en este orden)
En producción todas llevan `--aplicar --produccion-autorizada`:

| # | Comando | Qué agrega |
|---|---|---|
| 1 | `node scripts/aplicarPromocionesCombo.js --aplicar --produccion-autorizada` | Combos de promociones |
| 2 | `node scripts/aplicarPagoMixto.js --aplicar --produccion-autorizada` | Pago mixto (efectivo + transferencia) |
| 3 | `node scripts/aplicarRubro.js --aplicar --produccion-autorizada` | Rubro del negocio |
| 4 | `node scripts/aplicarImagenProducto.js --aplicar --produccion-autorizada` | Fotos de productos |
| 5 | `node scripts/aplicarDatosCobro.js --aplicar --produccion-autorizada` | Alias / CVU para transferencias |
| 6 | `node scripts/aplicarMercadoPagoComercios.js --aplicar --produccion-autorizada` | Mercado Pago de cada comercio |

Cada script verifica que los datos existentes no cambien. Si alguno dice "ya existe", está bien: no hace nada.

### 2.3 Carpeta de fotos
- Crear `backend/imagenes-productos/` (las fotos **no** están en la base).
- **Sumarla a los respaldos del servidor.**
- Verificar que el servidor web (nginx o el que haya) deje pasar `/api/imagenes-productos/`.

### 2.4 Variables del `.env` del VPS
```
# Ya pendientes de antes
HORAS_TOLERANCIA_VENCIMIENTO=48
OFFLINE_TOKEN_DURACION_HORAS=48
# Revisar que el token de la suscripción se llame MERCADOPAGO_ACCESS_TOKEN

# Nuevas: Mercado Pago de los comercios (del paso 1)
MP_CLIENT_ID=...
MP_CLIENT_SECRET=...
MP_URL_PUBLICA=https://TU-DOMINIO
MP_CIFRADO_CLAVE=...
```
Para generar `MP_CIFRADO_CLAVE` (una sola vez):
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
⚠️ Guardar esa clave en un lugar seguro. **Si se pierde o se cambia, todos los comercios tienen que volver a vincular Mercado Pago.**

### 2.5 Subir el código y reiniciar el backend

### 2.6 Probar en el servidor
- [ ] Login de un dueño y de un vendedor.
- [ ] Vender en efectivo, transferencia y pago mixto.
- [ ] Cargar un producto escaneando el código (nombre + foto automáticos).
- [ ] Página **"Cobros y Mercado Pago"**: cargar el alias.
- [ ] Vincular Mercado Pago escaneando el QR con el celular.
- [ ] Cargar la dirección del local y hacer un cobro **real** chico con QR.
- [ ] Hacer una **transferencia real** chica al alias y ver si la caja la detecta sola.
  (Esta detección no está documentada oficialmente por Mercado Pago; si no anda, queda el botón "Me llegó".)

---

## 3. Probar en el local (cuando puedas)
- [ ] El **escáner USB real** en Ventas y en carga de productos (yo lo probé simulando la velocidad).
- [ ] Un **remito real con IA**: que después de confirmar se agreguen las fotos solas.
- [ ] Caja rápida con productos con foto.
- [ ] Si el backend local corre con `npm start`, **reiniciarlo** para que tome todos los cambios.

---

## 4. Mejoras chicas pendientes (esperan tu OK)
- [ ] Cambiar el cartel *"La conexión con Mercado Pago todavía no está habilitada en el sistema"* para que el dueño de un negocio vea algo simple (ej.: *"Muy pronto vas a poder vincular Mercado Pago"*) y el detalle técnico lo vea solo el superadmin.
- [ ] Borrar `frontend/src/components/EscanerUSB.jsx`, que quedó sin uso.

---

## Respaldos de la base local de hoy (por si hay que volver atrás)
En `backend/backups/`:
- `forrajeria_saas-1794362958992.sql`: antes de la migración de fotos
- `forrajeria_saas-1794365249836.sql`: antes de borrar los productos de prueba
- `forrajeria_saas-1794366293002.sql`: antes de la migración de datos de cobro
- `forrajeria_saas-1794366987757.sql`: antes de la tabla de Mercado Pago
