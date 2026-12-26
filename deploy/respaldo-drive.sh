#!/usr/bin/env bash
# =====================================================================================
#  Copia diaria de "Control de stock" a Google Drive.
#
#  La corre cron todas las noches (lo deja programado instalar-respaldo-drive.sh).
#  También se puede correr a mano:   bash /var/www/control-stock-codigo-barras/app/deploy/respaldo-drive.sh
#
#  Qué hace:
#   1. Copia de la base (mysqldump comprimido) y de las fotos de productos.
#   2. Verifica que la copia de la base no esté vacía ni dañada.
#   3. La sube a Google Drive, a una carpeta con la fecha del día, y comprueba que llegó completa.
#   4. Borra de Drive las copias de más de DIAS días.
#
#  No modifica la base, ni el .env, ni las fotos, ni otros sistemas: solo lee.
#  Si algo falla, no borra ninguna copia anterior y deja el motivo en el registro.
# =====================================================================================
set -Eeuo pipefail

BASE="${RESPALDO_BASE:-/var/www/control-stock-codigo-barras}"
BD="${RESPALDO_BD:-control_stock}"
REMOTO="${RESPALDO_REMOTO:-drive-respaldos}"
CARPETA="${RESPALDO_CARPETA:-Respaldos Cuenta Clara}"
DIAS="${RESPALDO_DIAS:-30}"

REGISTRO="$BASE/logs/respaldo-drive.log"
ESTADO="$BASE/logs/respaldo-drive.estado"
LOCAL="$BASE/backups/diario"
HOY="$(date +%Y-%m-%d)"
HORA="$(date +%H%M%S)"

mkdir -p "$BASE/logs" "$LOCAL"
anotar() { printf '%s  %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" | tee -a "$REGISTRO"; }
fallar() {
  anotar "ERROR: $*"
  printf 'ERROR %s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" > "$ESTADO"
  exit 1
}
trap 'fallar "falló en la línea $LINENO: $BASH_COMMAND"' ERR

exec 8>"$BASE/.respaldo-drive.lock"
flock -n 8 || { anotar "Ya hay una copia en curso; no se inicia otra."; exit 0; }

command -v rclone >/dev/null 2>&1 || fallar "rclone no está instalado. Corré instalar-respaldo-drive.sh."
rclone listremotes 2>/dev/null | grep -qx "$REMOTO:" || fallar "Falta autorizar Google Drive. Corré instalar-respaldo-drive.sh."

anotar "Empieza la copia del $HOY"
TRABAJO="$(mktemp -d "$LOCAL/.armando-XXXXXX")"
trap 'rm -rf "$TRABAJO"' EXIT

# 1. Base de datos
ARCHIVO_BD="$TRABAJO/base-$BD-$HOY-$HORA.sql.gz"
mysqldump --single-transaction --routines --triggers "$BD" | gzip > "$ARCHIVO_BD" || fallar "no se pudo copiar la base $BD."
gzip -t "$ARCHIVO_BD" || fallar "la copia de la base salió dañada."
TABLAS="$(zcat "$ARCHIVO_BD" | grep -c 'CREATE TABLE' || true)"
[[ "$TABLAS" -gt 0 ]] || fallar "la copia de la base salió vacía."

# 2. Fotos de productos (si hay)
ARCHIVO_FOTOS=""
if [[ -d "$BASE/shared/imagenes-productos" ]] && [[ -n "$(ls -A "$BASE/shared/imagenes-productos" 2>/dev/null)" ]]; then
  ARCHIVO_FOTOS="$TRABAJO/fotos-$HOY-$HORA.tar.gz"
  tar -czf "$ARCHIVO_FOTOS" -C "$BASE/shared" imagenes-productos || fallar "no se pudieron copiar las fotos."
fi

# 3. Subir y comprobar que llegó igual
DESTINO="$REMOTO:$CARPETA/$HOY"
rclone copy "$TRABAJO" "$DESTINO" --exclude ".*" --retries 3 --low-level-retries 5 || fallar "no se pudo subir a Google Drive."
rclone check "$TRABAJO" "$DESTINO" --one-way --exclude ".*" >/dev/null 2>&1 || fallar "la copia subida a Drive no coincide con la local."

# Se guarda en el VPS solo la última copia (la historia está en Drive).
find "$LOCAL" -maxdepth 1 -type f \( -name 'base-*.sql.gz' -o -name 'fotos-*.tar.gz' \) -delete
mv "$TRABAJO"/*.gz "$LOCAL"/

# 4. Borrar de Drive las copias viejas (carpetas AAAA-MM-DD anteriores al límite)
LIMITE="$(date -d "-$DIAS days" +%Y-%m-%d)"
BORRADAS=0
while IFS= read -r carpeta; do
  carpeta="${carpeta%/}"
  [[ "$carpeta" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || continue
  if [[ "$carpeta" < "$LIMITE" ]]; then
    rclone purge "$REMOTO:$CARPETA/$carpeta" && BORRADAS=$((BORRADAS + 1))
  fi
done < <(rclone lsf --dirs-only "$REMOTO:$CARPETA" 2>/dev/null || true)

PESO="$(du -ch "$LOCAL"/*.gz 2>/dev/null | tail -n 1 | cut -f1)"
anotar "Copia subida a Drive: $CARPETA/$HOY ($TABLAS tablas, $PESO${ARCHIVO_FOTOS:+, con fotos}). Copias viejas borradas: $BORRADAS."
printf 'OK %s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$CARPETA/$HOY" > "$ESTADO"
