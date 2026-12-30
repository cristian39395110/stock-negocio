#!/usr/bin/env bash
# "Portero" del VPS: lo único que puede correr la llave de GitHub (ver instalar-boton.sh).
# Recibe el paquete por la entrada estándar y llama a actualizar.sh. No abre una consola ni acepta otras órdenes.
#   subir           actualiza; si hay cambios en la base, muestra el SQL y NO sube nada (código 3)
#   subir-con-base  lo mismo, con los cambios en la base ya autorizados por el dueño
set -Eeuo pipefail
umask 077
BASE="/var/www/control-stock-codigo-barras"
MAXIMO=$((100 * 1024 * 1024))

case "${SSH_ORIGINAL_COMMAND:-}" in
  subir) CON_BASE=0 ;;
  subir-con-base) CON_BASE=1 ;;
  *) echo "Orden no permitida." >&2; exit 1 ;;
esac

find "$BASE/incoming" -maxdepth 1 -name 'control-stock-github-*' -mmin +1440 -delete
PAQUETE="$BASE/incoming/control-stock-github-$(date +%Y%m%d-%H%M%S)-$$.tar.gz"
T="$(mktemp -d)"
limpiar() { rm -rf "$T"; }
trap limpiar EXIT

head -c $((MAXIMO + 1)) > "$PAQUETE"
(( $(stat -c%s "$PAQUETE") <= MAXIMO )) || { rm -f "$PAQUETE"; echo "✖ El paquete es demasiado grande."; exit 1; }
tar -xzf "$PAQUETE" -C "$T" ./deploy/actualizar.sh ./deploy/migraciones.txt ./backend/scripts 2>/dev/null \
  || { rm -f "$PAQUETE"; echo "✖ El paquete llegó dañado o incompleto. No se cambió nada."; exit 1; }

# ¿Trae cambios en la base que todavía no están en la versión instalada?
lista() { sed 's/#.*//' "$1" 2>/dev/null | tr -d ' \t\r' | grep -v '^$' || true; }
NUEVAS=()
while IFS= read -r m; do
  [[ -z "$m" ]] && continue
  if ! grep -qxF -- "$m" <(lista "$BASE/app/deploy/migraciones.txt") \
     || ! cmp -s <(tr -d '\r' < "$T/backend/scripts/$m") <(tr -d '\r' < "$BASE/app/backend/scripts/$m"); then NUEVAS+=("$m"); fi
done < <(lista "$T/deploy/migraciones.txt")
if (( ${#NUEVAS[@]} )); then
  echo "Cambios en la base que trae esta versión:"
  for m in "${NUEVAS[@]}"; do echo; echo "---- $m"; cat "$T/backend/scripts/$m" 2>/dev/null || echo "(falta el archivo)"; done
  echo
  if (( ! CON_BASE )); then
    rm -f "$PAQUETE"
    echo "⏸ No se subió nada: falta autorizar estos cambios en la base."
    exit 3
  fi
fi

# Va aparte de la conexión: si se corta internet a la mitad, la actualización termina igual.
REGISTRO="$BASE/logs/subida-github.log"
: > "$REGISTRO"
setsid bash "$T/deploy/actualizar.sh" "$PAQUETE" >> "$REGISTRO" 2>&1 < /dev/null &
PID=$!
trap - EXIT   # si se corta la conexión, no borrar lo que se está usando
tail -n +1 --pid="$PID" -f "$REGISTRO" || true
CODIGO=0; wait "$PID" || CODIGO=$?
limpiar
if (( CODIGO != 0 )); then rm -f "$PAQUETE"; exit 1; fi
