#!/usr/bin/env bash
# Arma el mismo paquete que armar-paquete.ps1, pero en Linux (lo usa el botón de GitHub).
# Uso: bash deploy/armar-paquete.sh salida.tar.gz   (antes hay que compilar el frontend)
# Solo toma archivos guardados en git, más la compilación. La estructura de la base es la guardada en git.
set -euo pipefail
salida="$(realpath -m "${1:?Indicá el archivo de salida}")"
cd "$(dirname "$0")/.."
frenar() { echo "X $*" >&2; exit 1; }
[ -f frontend/dist/index.html ] || frenar "Falta compilar el frontend."
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
git ls-files -z backend | grep -zvE '^backend/(node_modules|backups|data|imagenes-productos|uploads|tests)/|(^|/)[^/]*\.backup[^/]*(/|$)|(^|/)\.env[^/]*$|(^|/)[^/]* copy\.[^/]*$|(^|/)(remito\.pdf|prueba-pdf\.js)$' \
  | tar -c --null -T - | tar -x -C "$t"
mkdir -p "$t/frontend" "$t/deploy"
cp -r frontend/dist "$t/frontend/dist"
for f in instalar-vps.sh actualizar.sh esquema-base.sql ecosystem.config.cjs control-stock.nginx.conf env.produccion.ejemplo GUIA-SUBIDA-VPS.md migraciones.txt respaldo-drive.sh instalar-respaldo-drive.sh; do
  tr -d '\r' < "deploy/$f" | sed '1s/^\xEF\xBB\xBF//' > "$t/deploy/$f"
done
version="control-stock-$(TZ=America/Argentina/Buenos_Aires date +%Y%m%d-%H%M)-$(git rev-parse --short HEAD)"
echo "$version" > "$t/VERSION"
[ -z "$(find "$t" -name .env)" ] || frenar "El .env se coló en el paquete."
for f in backend/server.js backend/package-lock.json frontend/dist/index.html deploy/actualizar.sh; do [ -f "$t/$f" ] || frenar "Al paquete le falta $f."; done
tar -czf "$salida" -C "$t" .
echo "Paquete $version: $(find "$t" -type f | wc -l) archivos"
