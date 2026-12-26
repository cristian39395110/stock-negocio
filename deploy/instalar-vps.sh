#!/usr/bin/env bash
# =====================================================================================
#  INSTALACIÓN INICIAL de "Control de stock con código de barras" en el VPS.
#  Se usa UNA sola vez. Para las actualizaciones siguientes: actualizar.sh
#
#  Uso (como root):   bash instalar-vps.sh /root/control-stock-AAAAMMDD-HHMM.tar.gz
#
#  Solo crea cosas PROPIAS y nuevas:
#    - carpeta  /var/www/control-stock-codigo-barras
#    - base     control_stock   y usuario de MySQL control_stock (solo ve esa base)
#    - proceso  pm2 "control-stock" en el puerto 3020 (solo dentro del servidor)
#    - sitio    nginx "control-stock" + certificado de stock.informerapido.com.ar
#  No modifica otros sitios, bases ni procesos. Si algo de lo suyo ya existe, se frena antes de cambiar nada.
#  Si falla a mitad de camino, muestra cómo deshacer lo que alcanzó a crear.
# =====================================================================================
set -Eeuo pipefail
shopt -u patsub_replacement 2>/dev/null || true

DOMINIO="stock.informerapido.com.ar"
BASE="/var/www/control-stock-codigo-barras"
APP_PM2="control-stock"
PUERTO=3020
BD="control_stock"
BD_USUARIO="control_stock"
SITIO="control-stock"
TABLAS_ESPERADAS=33

verde()    { printf '\033[32m%s\033[0m\n' "$*"; }
amarillo() { printf '\033[33m%s\033[0m\n' "$*"; }
rojo()     { printf '\033[31m%s\033[0m\n' "$*"; }
paso()     { echo; printf '\033[1;36m== %s ==\033[0m\n' "$*"; }
confirmar() { local r; read -rp "$1 [s/N] " r; [[ "$r" =~ ^[sS]$ ]]; }

# Lo que se va creando, para poder deshacerlo si algo falla.
DESHACER=()
anotar() { DESHACER=("$1" "${DESHACER[@]}"); }
mostrar_deshacer() {
  if ((${#DESHACER[@]})); then
    amarillo "Para deshacer lo que se alcanzó a crear, corré en este orden:"
    for c in "${DESHACER[@]}"; do echo "   $c"; done
  fi
}
frenar() { rojo "✖ $*"; mostrar_deshacer; exit 1; }
trap 'rojo "✖ Falló en la línea $LINENO: $BASH_COMMAND"; mostrar_deshacer' ERR

PAQUETE="${1:-}"

# -------------------------------------------------------------------------------------
paso "1/9 Verificaciones (no cambia nada)"
[[ $EUID -eq 0 ]] || frenar "Correlo como root."
[[ -n "$PAQUETE" && -f "$PAQUETE" ]] || frenar "Indicá el paquete: bash instalar-vps.sh /root/control-stock-AAAAMMDD-HHMM.tar.gz"
PAQUETE="$(readlink -f "$PAQUETE")"
CONTENIDO="$(tar -tzf "$PAQUETE")" || frenar "El paquete está dañado (no se pudo leer)."
for f in backend/server.js backend/package-lock.json frontend/dist/index.html deploy/esquema-base.sql deploy/env.produccion.ejemplo deploy/ecosystem.config.cjs deploy/control-stock.nginx.conf deploy/actualizar.sh; do
  grep -qxF -e "$f" -e "./$f" <<<"$CONTENIDO" || frenar "Al paquete le falta $f. Volvé a armarlo con armar-paquete.ps1."
done
verde "✔ Paquete completo: $(basename "$PAQUETE")"

for c in node npm pm2 mysql mysqldump nginx certbot tar curl openssl ss flock; do
  command -v "$c" >/dev/null || frenar "Falta el programa '$c' en el servidor."
done
NODE_MAYOR="$(node -p 'process.versions.node.split(".")[0]')"
(( NODE_MAYOR >= 18 )) || frenar "Node $NODE_MAYOR es muy viejo (hace falta 18 o más)."
verde "✔ Programas necesarios presentes (Node $(node -v))"

[[ ! -e "$BASE" ]] || frenar "$BASE ya existe. Si ya está instalado, usá $BASE/actualizar.sh"
if ss -Htln "sport = :$PUERTO" | grep -q .; then frenar "El puerto $PUERTO ya está en uso por otro programa."; fi
if pm2 describe "$APP_PM2" >/dev/null 2>&1; then frenar "Ya existe un proceso pm2 llamado $APP_PM2."; fi
[[ -z "$(mysql -Nse "SHOW DATABASES LIKE '$BD'")" ]] || frenar "La base $BD ya existe."
[[ "$(mysql -Nse "SELECT COUNT(*) FROM mysql.user WHERE user='$BD_USUARIO'")" == "0" ]] || frenar "El usuario de MySQL $BD_USUARIO ya existe."
[[ ! -e "/etc/nginx/sites-available/$SITIO" && ! -e "/etc/nginx/sites-enabled/$SITIO" ]] || frenar "El sitio nginx $SITIO ya existe."
if grep -rlsE "server_name[^;]*${DOMINIO}" /etc/nginx/sites-enabled/ >/dev/null; then
  frenar "Otro sitio de nginx ya usa $DOMINIO."
fi
nginx -t >/dev/null 2>&1 || frenar "La configuración actual de nginx ya tiene errores (nginx -t). Conviene revisarla antes de agregar un sitio."
verde "✔ Carpeta, puerto $PUERTO, proceso, base, usuario y sitio libres; nginx sano"

IP_DOMINIO="$(getent hosts "$DOMINIO" | awk '{print $1; exit}')"
if [[ -n "$IP_DOMINIO" ]] && ip -o addr | grep -qw "$IP_DOMINIO"; then
  verde "✔ $DOMINIO apunta a este servidor ($IP_DOMINIO)"
else
  amarillo "⚠ $DOMINIO apunta a '${IP_DOMINIO:-nada}'; el certificado https puede fallar (el resto se instala igual)."
fi

PDFTOPPM=1
if ! command -v pdftoppm >/dev/null; then
  PDFTOPPM=0
  amarillo "⚠ Falta 'pdftoppm' (paquete poppler-utils): sin él no se pueden leer remitos en PDF con IA."
fi

echo
echo "Se va a instalar en $BASE, base $BD, proceso pm2 $APP_PM2 (puerto $PUERTO) y https://$DOMINIO"
confirmar "¿Seguimos?" || { amarillo "Cancelado. No se cambió nada."; exit 0; }

# -------------------------------------------------------------------------------------
paso "2/9 Programa para leer PDF (opcional)"
if (( PDFTOPPM == 0 )); then
  if confirmar "¿Instalo poppler-utils con apt (solo ese paquete, no actualiza nada más)?"; then
    apt-get install -y --no-upgrade poppler-utils
    verde "✔ poppler-utils instalado"
  else
    amarillo "Salteado. Se puede instalar después con: apt-get install -y poppler-utils"
  fi
else
  verde "✔ pdftoppm ya está"
fi

# -------------------------------------------------------------------------------------
paso "3/9 Carpetas y archivos del sistema"
mkdir -p "$BASE"/{app,shared/imagenes-productos,shared/uploads,backups,incoming,logs}
anotar "rm -rf $BASE"
chmod 750 "$BASE"; chmod 700 "$BASE/shared"
tar -xzf "$PAQUETE" -C "$BASE/app"
install -m 755 "$BASE/app/deploy/actualizar.sh" "$BASE/actualizar.sh"
install -m 644 "$BASE/app/deploy/ecosystem.config.cjs" "$BASE/ecosystem.config.cjs"
verde "✔ $BASE armada"

# -------------------------------------------------------------------------------------
paso "4/9 Claves (.env)"
DB_PASS="$(openssl rand -hex 24)"
SUPERADMIN_PASS="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-16)"
declare -A VALORES=(
  [DB_PASS]="$DB_PASS"
  [JWT_SECRET]="$(openssl rand -hex 48)"
  [PREVIEW_SECRET]="$(openssl rand -hex 32)"
  [MP_CIFRADO_CLAVE]="$(openssl rand -base64 32)"
  [SUPERADMIN_PASSWORD]="$SUPERADMIN_PASS"
)
echo "Ahora pegá las claves que te pida. No se ven en pantalla. Enter para dejar una vacía y completarla después."
read -rsp "  Client Secret de Mercado Pago (app Cuenta Clara AR): " v; echo; VALORES[MP_CLIENT_SECRET]="$v"
read -rsp "  Clave de OpenAI para leer remitos (opcional):        " v; echo; VALORES[OPENAI_API_KEY]="$v"
read -rsp "  Access Token de MP para cobrar la suscripción (opc.): " v; echo; VALORES[MERCADOPAGO_ACCESS_TOKEN]="$v"
read -rsp "  Clave secreta del webhook de MP (opcional):           " v; echo; VALORES[MERCADOPAGO_WEBHOOK_SECRET]="$v"
unset v

ENV="$BASE/shared/.env"
umask 077
while IFS= read -r linea || [[ -n "$linea" ]]; do
  if [[ "$linea" =~ ^([A-Z0-9_]+)= ]] && [[ -v "VALORES[${BASH_REMATCH[1]}]" ]]; then
    printf '%s=%s\n' "${BASH_REMATCH[1]}" "${VALORES[${BASH_REMATCH[1]}]}"
  else
    printf '%s\n' "$linea"
  fi
done < "$BASE/app/deploy/env.produccion.ejemplo" > "$ENV"
umask 022
chmod 600 "$ENV"
[[ -n "${VALORES[MP_CLIENT_SECRET]}" ]] || amarillo "⚠ Sin Client Secret: Mercado Pago queda deshabilitado hasta completarlo en $ENV"
verde "✔ $ENV creado (solo lo puede leer root)"

# -------------------------------------------------------------------------------------
paso "5/9 Base de datos $BD"
mysql <<SQL
CREATE DATABASE $BD CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
CREATE USER '$BD_USUARIO'@'localhost' IDENTIFIED BY '$DB_PASS';
CREATE USER '$BD_USUARIO'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
GRANT ALL PRIVILEGES ON $BD.* TO '$BD_USUARIO'@'localhost';
GRANT ALL PRIVILEGES ON $BD.* TO '$BD_USUARIO'@'127.0.0.1';
SQL
anotar "mysql -e \"DROP DATABASE $BD; DROP USER '$BD_USUARIO'@'localhost'; DROP USER '$BD_USUARIO'@'127.0.0.1';\""
mysql "$BD" < "$BASE/app/deploy/esquema-base.sql"
TABLAS="$(mysql -Nse "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$BD'")"
[[ "$TABLAS" == "$TABLAS_ESPERADAS" ]] || frenar "Se crearon $TABLAS tablas y se esperaban $TABLAS_ESPERADAS."
MYSQL_PWD="$DB_PASS" mysql -h 127.0.0.1 -u "$BD_USUARIO" -Nse "SELECT 1" "$BD" >/dev/null || frenar "El usuario $BD_USUARIO no puede entrar a la base."
verde "✔ Base con $TABLAS tablas; el usuario $BD_USUARIO entra y solo ve su base"

# -------------------------------------------------------------------------------------
paso "6/9 Dependencias del backend (puede tardar unos minutos)"
ln -s "$BASE/shared/.env" "$BASE/app/backend/.env"
ln -s "$BASE/shared/imagenes-productos" "$BASE/app/backend/imagenes-productos"
ln -s "$BASE/shared/uploads" "$BASE/app/backend/uploads"
if ! (cd "$BASE/app/backend" && npm ci --omit=dev --no-audit --no-fund); then
  amarillo "npm ci no pudo; probando con npm install..."
  (cd "$BASE/app/backend" && npm install --omit=dev --no-audit --no-fund)
fi
verde "✔ Dependencias instaladas"

# -------------------------------------------------------------------------------------
paso "7/9 Arrancar el proceso $APP_PM2"
pm2 start "$BASE/ecosystem.config.cjs"
anotar "pm2 delete $APP_PM2 && pm2 save"
OK=0
for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:$PUERTO/health" >/dev/null 2>&1; then OK=1; break; fi
  sleep 1
done
if (( OK == 0 )); then
  pm2 logs "$APP_PM2" --lines 40 --nostream || true
  frenar "El sistema no respondió en http://127.0.0.1:$PUERTO/health (arriba están los últimos mensajes)."
fi
pm2 save
verde "✔ $APP_PM2 andando en 127.0.0.1:$PUERTO y guardado para arrancar solo si se reinicia el servidor"

# -------------------------------------------------------------------------------------
paso "8/9 Sitio de nginx"
install -m 644 "$BASE/app/deploy/control-stock.nginx.conf" "/etc/nginx/sites-available/$SITIO"
ln -s "/etc/nginx/sites-available/$SITIO" "/etc/nginx/sites-enabled/$SITIO"
anotar "rm -f /etc/nginx/sites-enabled/$SITIO /etc/nginx/sites-available/$SITIO && nginx -t && systemctl reload nginx"
if ! nginx -t; then
  rm -f "/etc/nginx/sites-enabled/$SITIO" "/etc/nginx/sites-available/$SITIO"
  frenar "nginx -t marcó un error con el sitio nuevo. Se quitó y nginx sigue como estaba (no se recargó)."
fi
systemctl reload nginx
# nginx tarda un instante en tomar la configuración nueva: se reintenta unos segundos.
for _ in $(seq 1 15); do
  CODIGO="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $DOMINIO" "http://127.0.0.1/health" || true)"
  [[ "$CODIGO" == "200" ]] && break
  sleep 1
done
[[ "$CODIGO" == "200" ]] || frenar "nginx no llega al sistema (respondió $CODIGO)."
verde "✔ nginx sirve $DOMINIO (los demás sitios no se tocaron)"

# -------------------------------------------------------------------------------------
paso "9/9 Certificado https"
HTTPS=0
if certbot --nginx -d "$DOMINIO" --non-interactive --redirect --keep-until-expiring; then
  anotar "certbot delete --cert-name $DOMINIO"
  sleep 2
  if curl -fsS "https://$DOMINIO/health" >/dev/null 2>&1; then HTTPS=1; fi
fi
if (( HTTPS == 1 )); then
  verde "✔ https://$DOMINIO funcionando"
else
  amarillo "⚠ No se pudo dejar el https. El sistema funciona por http. Para reintentar:"
  amarillo "   certbot --nginx -d $DOMINIO --redirect"
fi

trap - ERR
# -------------------------------------------------------------------------------------
echo
verde "=========================================================================="
verde " LISTO: Control de stock con código de barras instalado"
verde "=========================================================================="
echo "  Dirección:      https://$DOMINIO"
echo "  Usuario:        superadmin"
echo "  Contraseña:     $SUPERADMIN_PASS"
amarillo "  ↑ Anotala en un lugar seguro AHORA: no se vuelve a mostrar."
echo
echo "  Claves (.env):  $ENV"
echo "  Fotos:          $BASE/shared/imagenes-productos"
echo "  Registros:      $BASE/logs   (o: pm2 logs $APP_PM2)"
echo "  Actualizar:     bash $BASE/actualizar.sh   (con el paquete nuevo en $BASE/incoming/)"
echo
amarillo "  IMPORTANTE: respaldá $ENV en un lugar seguro. Si se pierde MP_CIFRADO_CLAVE,"
amarillo "  todos los comercios tienen que volver a vincular Mercado Pago."
