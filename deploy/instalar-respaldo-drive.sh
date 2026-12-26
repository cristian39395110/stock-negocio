#!/usr/bin/env bash
# =====================================================================================
#  Deja programada la copia diaria de "Control de stock" a Google Drive. Se corre UNA vez.
#
#  Antes de correrlo, conectate al VPS desde tu PC con este comando (en PowerShell), que
#  deja pasar la autorización de Google hasta tu navegador:
#
#      ssh -L 53682:127.0.0.1:53682 root@IP-DEL-VPS
#
#  Y ya adentro del VPS:
#
#      bash /var/www/control-stock-codigo-barras/app/deploy/instalar-respaldo-drive.sh
#
#  Qué hace:
#   1. Instala rclone (el programa que sube a Drive) si no está.
#   2. Te pide autorizar tu cuenta de Google: muestra un enlace, lo abrís en el navegador
#      de tu PC, elegís tu cuenta y aceptás. Solo puede ver los archivos que él mismo sube,
#      no el resto de tu Drive.
#   3. Programa la copia todas las noches a las 3:00.
#   4. Hace una primera copia de prueba y te muestra si llegó a Drive.
#
#  No toca la base, ni el .env, ni nginx, ni otros sistemas. Se puede volver a correr.
# =====================================================================================
set -Eeuo pipefail

BASE="/var/www/control-stock-codigo-barras"
REMOTO="drive-respaldos"
GUION="$BASE/app/deploy/respaldo-drive.sh"
CRON="/etc/cron.d/control-stock-respaldo-drive"

verde()    { printf '\033[32m%s\033[0m\n' "$*"; }
amarillo() { printf '\033[33m%s\033[0m\n' "$*"; }
rojo()     { printf '\033[31m%s\033[0m\n' "$*"; }
paso()     { echo; printf '\033[1;36m== %s ==\033[0m\n' "$*"; }
frenar()   { rojo "✖ $*"; exit 1; }
trap 'rojo "✖ Falló en la línea $LINENO: $BASH_COMMAND"' ERR

paso "1/4 Verificaciones"
[[ $EUID -eq 0 ]] || frenar "Correlo como root."
[[ -f "$BASE/shared/.env" ]] || frenar "El sistema no está instalado en $BASE."
[[ -f "$GUION" ]] || frenar "No está $GUION. Subí primero la última versión del sistema (armar-paquete.ps1 -Subir)."
verde "✔ Sistema encontrado"

paso "2/4 Programa para subir a Drive (rclone)"
if command -v rclone >/dev/null 2>&1; then
  verde "✔ rclone ya está instalado"
else
  apt-get update -qq && apt-get install -y -qq rclone || frenar "No se pudo instalar rclone."
  verde "✔ rclone instalado"
fi

paso "3/4 Autorizar tu Google Drive"
if rclone listremotes 2>/dev/null | grep -qx "$REMOTO:"; then
  verde "✔ Google Drive ya estaba autorizado"
else
  amarillo "Ahora va a aparecer un enlace que empieza con http://127.0.0.1:53682/"
  amarillo "Abrilo en el navegador de TU PC, elegí tu cuenta de Google y tocá Permitir."
  amarillo "(Si el enlace no abre, es porque no entraste al VPS con:  ssh -L 53682:127.0.0.1:53682 root@IP )"
  echo
  # drive.file: rclone solo ve los archivos que él mismo crea, no el resto del Drive.
  rclone config create "$REMOTO" drive scope=drive.file || frenar "No se completó la autorización de Google."
  rclone listremotes | grep -qx "$REMOTO:" || frenar "La autorización no quedó guardada."
  chmod 600 /root/.config/rclone/rclone.conf 2>/dev/null || true
  verde "✔ Google Drive autorizado"
fi

paso "4/4 Programar la copia de cada noche y hacer la primera"
cat > "$CRON" <<EOF
# Copia diaria de Control de stock a Google Drive (3:00 de la mañana).
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 3 * * * root bash $GUION >/dev/null 2>&1
EOF
chmod 644 "$CRON"
verde "✔ Programada todas las noches a las 3:00"

echo
amarillo "Haciendo la primera copia (puede tardar un poco)..."
if bash "$GUION"; then
  echo
  verde "✔ LISTO. Entrá a tu Google Drive: tiene que estar la carpeta \"Respaldos Cuenta Clara\" con la copia de hoy."
  echo "  Registro de cada copia:  $BASE/logs/respaldo-drive.log"
  echo "  Estado de la última:     cat $BASE/logs/respaldo-drive.estado"
else
  frenar "La primera copia falló. Mirá el motivo en $BASE/logs/respaldo-drive.log"
fi
