#!/usr/bin/env bash
# Prepara el VPS para el botón de GitHub. Lo corre el dueño una vez, con deploy\instalar-boton.ps1.
# Crea una llave nueva que SOLO puede llamar a recibir-github.sh y la entrega por la salida estándar
# (los mensajes van por la de errores). La llave privada no queda guardada en el VPS.
# Correrlo de nuevo reemplaza la llave anterior del botón. No toca las otras llaves ni otros sistemas.
set -Eeuo pipefail
umask 077
BASE="/var/www/control-stock-codigo-barras"
PORTERO="$BASE/recibir-github.sh"
MARCA="boton-github-control-stock"
LLAVES="/root/.ssh/authorized_keys"
aviso() { echo "$*" >&2; }
[[ $EUID -eq 0 && -d "$BASE/app/backend" ]] || { aviso "✖ No es root o el programa no está instalado."; exit 1; }
[[ -s "$1" ]] && bash -n "$1" || { aviso "✖ Falta recibir-github.sh."; exit 1; }

install -o root -g root -m 700 "$1" "$PORTERO"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
ssh-keygen -q -t ed25519 -N '' -C "$MARCA" -f "$T/llave"
mkdir -p /root/.ssh; touch "$LLAVES"
cp -p "$LLAVES" "$LLAVES.antes-del-boton"
antes="$(grep -vc " $MARCA\$" "$LLAVES" || true)"
{ grep -v " $MARCA\$" "$LLAVES" || true; } > "$T/lista"
if [[ -s "$T/lista" && -n "$(tail -c1 "$T/lista")" ]]; then echo >> "$T/lista"; fi
echo "restrict,command=\"$PORTERO\" $(cat "$T/llave.pub")" >> "$T/lista"
[[ "$(grep -vc " $MARCA\$" "$T/lista" || true)" == "$antes" ]] || { aviso "✖ Algo no cierra con las otras llaves. No se cambió nada."; exit 1; }
cat "$T/lista" > "$LLAVES"
chmod 600 "$LLAVES"
aviso "✔ VPS listo. Otras llaves que ya había: $antes (sin tocar)."
cat "$T/llave"
