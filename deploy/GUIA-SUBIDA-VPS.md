# Control de stock con código de barras: subida al VPS

- **Dirección:** https://stock.informerapido.com.ar
- **Servidor:** 2.24.100.105
- **Carpeta:** `/var/www/control-stock-codigo-barras`

## Cómo queda en el servidor

```
/var/www/control-stock-codigo-barras/
├── app/                    ← el sistema (se reemplaza en cada actualización)
├── shared/
│   ├── .env                ← claves (nunca se pisa)
│   ├── imagenes-productos/ ← fotos de productos (nunca se pisa)
│   └── uploads/            ← planillas importadas (nunca se pisa)
├── backups/                ← los 2 últimos respaldos (código + base)
├── incoming/               ← acá se suben los paquetes nuevos
├── logs/                   ← registros del sistema
├── actualizar.sh           ← actualiza en una sola orden
└── ecosystem.config.cjs    ← configuración de pm2
```

Lo propio de este sistema:

| Recurso | Nombre |
|---|---|
| Proceso pm2 | `control-stock` |
| Puerto | 3020, solo dentro del servidor |
| Base de datos | `control_stock` |
| Usuario de MySQL | `control_stock` (solo ve su propia base) |
| Sitio de nginx | `control-stock` |

No usa ni toca nada de los otros sistemas del VPS.

---

## A. Primera instalación (una sola vez)

**En tu PC**, abrí PowerShell en la carpeta del proyecto:

```powershell
.\deploy\armar-paquete.ps1
scp .\deploy\paquetes\control-stock-AAAAMMDD-HHMM.tar.gz .\deploy\instalar-vps.sh root@2.24.100.105:/root/
```

Reemplazá `AAAAMMDD-HHMM` por el nombre que muestra el primer comando.

**En el VPS:**

```bash
bash /root/instalar-vps.sh /root/control-stock-AAAAMMDD-HHMM.tar.gz
```

Antes de empezar, el script te va a pedir, en este orden:

1. Confirmación para seguir. Primero verifica todo **sin cambiar nada**.
2. Si querés instalar `poppler-utils`. Hace falta para leer remitos en PDF. Respondé **s**.
3. Las claves: **Client Secret** de Mercado Pago (de la app *Cuenta Clara AR*, en *Credenciales de producción*), **clave de OpenAI**, y **Access Token** y **webhook** de la suscripción. No se ven mientras las pegás. Con Enter dejás una vacía y la completás después.

Al final muestra la **contraseña del usuario `superadmin`**. **Anotala**, porque no se vuelve a mostrar.

Después:

- Borrá los archivos subidos: `rm /root/control-stock-*.tar.gz /root/instalar-vps.sh`
- **Guardá una copia del `.env`** (`/var/www/control-stock-codigo-barras/shared/.env`) en un lugar seguro. Si se pierde `MP_CIFRADO_CLAVE`, todos los comercios tienen que volver a vincular Mercado Pago.

Si algo falla a mitad de camino, el script muestra los comandos para deshacer lo que alcanzó a crear.

---

## B. Actualizar (cada vez que haya cambios)

**Una sola orden en tu PC:**

```powershell
.\deploy\armar-paquete.ps1 -Subir
```

Arma el paquete, lo sube y actualiza. Te pide la contraseña del VPS dos veces.

Si preferís hacerlo en dos partes: subí el paquete a `/var/www/control-stock-codigo-barras/incoming/` y en el VPS corré:

```bash
bash /var/www/control-stock-codigo-barras/actualizar.sh
```

Esto es lo que hace `actualizar.sh`:

1. Prepara la versión nueva al costado. El sistema sigue andando mientras tanto.
2. **Respalda** el código que estaba andando y una copia de la base en `backups/AAAAMMDD-HHMMSS/`.
3. Cambia de versión y reinicia **solo** `control-stock`. El corte dura unos segundos.
4. Si la versión nueva no arranca, **vuelve sola a la anterior**.
5. Guarda **solo los 2 últimos respaldos**. Con la 3.ª actualización se borra el más viejo.

No toca la base (solo la lee para el respaldo), ni el `.env`, ni las fotos.

> **Cambios en la base:** si una versión nueva agrega columnas o tablas, el paquete trae la lista en `deploy/migraciones.txt`. `actualizar.sh` las corre **después del respaldo de la base y antes de cambiar de versión**. Cada una solo agrega lo que falta: si ya está aplicada, no hace nada. Si una falla, el sistema sigue con la versión anterior. Con `armar-paquete.ps1 -Subir` siempre se usa el `actualizar.sh` más nuevo, el que viene en el paquete.

---

## Volver atrás a mano

```bash
cd /var/www/control-stock-codigo-barras
ls backups/                                   # elegir la fecha
pm2 stop control-stock
mv app app.descartada
mv backups/AAAAMMDD-HHMMSS/app app
pm2 restart control-stock
```

Si también hace falta volver la base al estado de ese respaldo (**se pierden las ventas hechas después**):

```bash
zcat backups/AAAAMMDD-HHMMSS/base-control_stock.sql.gz | mysql control_stock
```

---

## Comandos útiles

| Para | Comando |
|---|---|
| Ver si anda | `pm2 ls` y `curl http://127.0.0.1:3020/health` |
| Ver errores | `pm2 logs control-stock --lines 50` |
| Reiniciar solo este sistema | `pm2 restart control-stock` |
| Cambiar una clave | `nano /var/www/control-stock-codigo-barras/shared/.env` y después `pm2 restart control-stock` |

**Nunca** uses `pm2 restart all` ni `pm2 delete all`, porque afectan a todos los sistemas del VPS.
