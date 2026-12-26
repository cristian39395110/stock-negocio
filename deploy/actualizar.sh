#!/usr/bin/env bash
# =====================================================================================
#  ACTUALIZAR "Control de stock con código de barras" (pantallas + backend) en una sola orden.
#
#  Uso (como root):   bash /var/www/control-stock-codigo-barras/actualizar.sh [paquete.tar.gz]
#    Sin paquete, usa el más nuevo de /var/www/control-stock-codigo-barras/incoming/
#
#  Qué hace:
#   1. Prepara la versión nueva al costado (el sistema sigue andando mientras tanto).
#   2. Respaldo en backups/AAAAMMDD-HHMMSS/: el código que estaba andando + copia de la base.
#   3. Cambia a la versión nueva y reinicia SOLO el proceso control-stock (corte de unos segundos).
#   4. Si la versión nueva no arranca, vuelve sola a la anterior.
#   5. Guarda solo los 2 respaldos más nuevos: al hacer el 3.º, borra el más viejo.
#  No toca la base de datos (salvo leerla para el respaldo), ni el .env, ni las fotos, ni otros sistemas.
# =====================================================================================
set -Eeuo pipefail

BASE="/var/www/control-stock-codigo-barras"
APP_PM2="control-stock"
PUERTO=3020
BD="control_stock"
GUARDAR=2

verde()    { printf '\033[32m%s\033[0m\n' "$*"; }
amarillo() { printf '\033[33m%s\033[0m\n' "$*"; }
rojo()     { printf '\033[31m%s\033[0m\n' "$*"; }
paso()     { echo; printf '\033[1;36m== %s ==\033[0m\n' "$*"; }
frenar()   { rojo "✖ $*"; exit 1; }
trap 'rojo "✖ Falló en la línea $LINENO: $BASH_COMMAND"' ERR

anda() {
  local i
  for i in $(seq 1 40); do
    curl -fsS "http://127.0.0.1:$PUERTO/health" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

# -------------------------------------------------------------------------------------
paso "1/5 Verificaciones"
[[ $EUID -eq 0 ]] || frenar "Correlo como root."
[[ -d "$BASE/app/backend" && -f "$BASE/shared/.env" ]] || frenar "No está instalado. Primero usá instalar-vps.sh."
exec 9>"$BASE/.actualizando.lock"
flock -n 9 || frenar "Ya hay otra actualización en curso."
pm2 describe "$APP_PM2" >/dev/null 2>&1 || frenar "No existe el proceso pm2 $APP_PM2."

PAQUETE="${1:-$(ls -1t "$BASE"/incoming/*.tar.gz 2>/dev/null | head -n 1 || true)}"
[[ -n "$PAQUETE" && -f "$PAQUETE" ]] || frenar "No encontré el paquete. Subilo a $BASE/incoming/ o indicá la ruta."
PAQUETE="$(readlink -f "$PAQUETE")"
CONTENIDO="$(tar -tzf "$PAQUETE")" || frenar "El paquete está dañado (no se pudo leer)."
for f in backend/server.js backend/package-lock.json frontend/dist/index.html; do
  grep -qxF -e "$f" -e "./$f" <<<"$CONTENIDO" || frenar "Al paquete le falta $f. Volvé a armarlo."
done
VERSION_ACTUAL="$(cat "$BASE/app/VERSION" 2>/dev/null || echo 'desconocida')"
verde "✔ Paquete: $(basename "$PAQUETE")   (versión instalada ahora: $VERSION_ACTUAL)"

FECHA="$(date +%Y%m%d-%H%M%S)"
NUEVA="$BASE/app.nueva"
RESPALDO="$BASE/backups/$FECHA"

# -------------------------------------------------------------------------------------
paso "2/5 Preparar la versión nueva (el sistema sigue andando)"
rm -rf "$NUEVA"
mkdir -p "$NUEVA"
if ! tar -xzf "$PAQUETE" -C "$NUEVA"; then rm -rf "$NUEVA"; frenar "No se pudo descomprimir. No se cambió nada."; fi
ln -s "$BASE/shared/.env" "$NUEVA/backend/.env"
ln -s "$BASE/shared/imagenes-productos" "$NUEVA/backend/imagenes-productos"
ln -s "$BASE/shared/uploads" "$NUEVA/backend/uploads"
if cmp -s "$BASE/app/backend/package-lock.json" "$NUEVA/backend/package-lock.json" && [[ -d "$BASE/app/backend/node_modules" ]]; then
  cp -a "$BASE/app/backend/node_modules" "$NUEVA/backend/node_modules"
  verde "✔ Mismas dependencias que la versión actual (copiadas, sin descargar)"
else
  echo "Las dependencias cambiaron: instalando (puede tardar unos minutos)..."
  if ! (cd "$NUEVA/backend" && npm ci --omit=dev --no-audit --no-fund) \
     && ! (amarillo "npm ci no pudo; probando con npm install..." && cd "$NUEVA/backend" && npm install --omit=dev --no-audit --no-fund); then
    rm -rf "$NUEVA"; frenar "Falló la instalación de dependencias. El sistema sigue con la versión anterior."
  fi
  verde "✔ Dependencias instaladas"
fi

# -------------------------------------------------------------------------------------
paso "3/5 Respaldo (código actual + base de datos)"
mkdir -p "$RESPALDO"
if ! mysqldump --single-transaction --routines --triggers "$BD" | gzip > "$RESPALDO/base-$BD.sql.gz"; then
  rm -rf "$RESPALDO" "$NUEVA"; frenar "Falló el respaldo de la base. No se cambió nada."
fi
gzip -t "$RESPALDO/base-$BD.sql.gz" && [[ $(zcat "$RESPALDO/base-$BD.sql.gz" | grep -c 'CREATE TABLE') -gt 0 ]] \
  || { rm -rf "$RESPALDO" "$NUEVA"; frenar "El respaldo de la base salió vacío. No se cambió nada."; }
verde "✔ Base respaldada: $RESPALDO/base-$BD.sql.gz ($(du -h "$RESPALDO/base-$BD.sql.gz" | cut -f1))"

# Migraciones que trae el paquete (deploy/migraciones.txt). Cada una solo agrega lo que falta:
# si ya está aplicada, no hace nada. Se corren con la versión nueva, antes de cambiarla.
if [[ -s "$NUEVA/deploy/migraciones.txt" ]]; then
  while IFS= read -r m || [[ -n "$m" ]]; do
    m="${m%%#*}"; m="${m//[[:space:]]/}"
    [[ -z "$m" ]] && continue
    [[ "$m" =~ ^[A-Za-z0-9_-]+\.js$ && -f "$NUEVA/backend/scripts/$m" ]] || { rm -rf "$NUEVA"; frenar "Migración desconocida en el paquete: $m. No se cambió nada."; }
    echo "  Migración $m:"
    if ! (cd "$NUEVA/backend" && node "scripts/$m" --aplicar --produccion-autorizada); then
      rm -rf "$NUEVA"
      frenar "Falló la migración $m. El sistema sigue con la versión anterior. Respaldo de la base: $RESPALDO/base-$BD.sql.gz"
    fi
  done < "$NUEVA/deploy/migraciones.txt"
  verde "✔ Base al día"
fi

# -------------------------------------------------------------------------------------
paso "4/5 Cambiar a la versión nueva"
mv "$BASE/app" "$RESPALDO/app"
mv "$NUEVA" "$BASE/app"
pm2 restart "$APP_PM2" --update-env >/dev/null
if anda; then
  verde "✔ Versión nueva andando: $(cat "$BASE/app/VERSION" 2>/dev/null || basename "$PAQUETE")"
else
  rojo "✖ La versión nueva no arrancó. Volviendo a la anterior..."
  pm2 logs "$APP_PM2" --lines 30 --nostream || true
  rm -rf "$BASE"/app.fallida-*
  mv "$BASE/app" "$BASE/app.fallida-$FECHA"
  mv "$RESPALDO/app" "$BASE/app"
  pm2 restart "$APP_PM2" --update-env >/dev/null
  rm -rf "$RESPALDO"
  if anda; then
    amarillo "↩ Se volvió a la versión anterior ($VERSION_ACTUAL) y está andando."
    amarillo "  La versión que falló quedó en $BASE/app.fallida-$FECHA para revisarla."
  else
    rojo "✖ La versión anterior tampoco responde. Revisá: pm2 logs $APP_PM2"
  fi
  exit 1
fi

# -------------------------------------------------------------------------------------
paso "5/5 Ordenar"
mapfile -t RESPALDOS < <(find "$BASE/backups" -mindepth 1 -maxdepth 1 -type d -name '20*' | sort)
while (( ${#RESPALDOS[@]} > GUARDAR )); do
  rm -rf "${RESPALDOS[0]}"
  amarillo "  Respaldo viejo borrado: $(basename "${RESPALDOS[0]}")"
  RESPALDOS=("${RESPALDOS[@]:1}")
done
rm -rf "$BASE"/app.fallida-*
# Este mismo script se actualiza con la versión que trae el paquete (sin pisar el que está corriendo).
if [[ -f "$BASE/app/deploy/actualizar.sh" ]]; then
  install -m 755 "$BASE/app/deploy/actualizar.sh" "$BASE/actualizar.sh.nuevo"
  mv -f "$BASE/actualizar.sh.nuevo" "$BASE/actualizar.sh"
fi
# Registros: si alguno pasa de 20 MB, se dejan las últimas 5000 líneas.
for f in "$BASE"/logs/*.log; do
  [[ -f "$f" ]] || continue
  if (( $(stat -c%s "$f") > 20971520 )); then tail -n 5000 "$f" > "$f.tmp" && cat "$f.tmp" > "$f" && rm -f "$f.tmp"; fi
done
[[ "$(dirname "$PAQUETE")" == "$BASE/incoming" ]] && rm -f "$PAQUETE"

trap - ERR
echo
verde "=========================================================================="
verde " ACTUALIZADO"
verde "=========================================================================="
echo "  Respaldos guardados (máximo $GUARDAR):"
for r in "${RESPALDOS[@]}"; do echo "    - $(basename "$r")"; done
echo "  Para volver a la versión anterior a mano, ver GUIA-SUBIDA-VPS.md (sección 'Volver atrás')."
