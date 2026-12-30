#!/usr/bin/env bash
# Pruebas que corren en GitHub antes de armar el paquete (y sirven en cualquier Linux con MySQL/MariaDB).
# Cada una usa su propia base, recién creada. Uso: DB_HOST=127.0.0.1 DB_PORT=3306 bash scripts/pruebas-nube.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export NODE_ENV=test
npm --prefix frontend run test:logica
cd backend
for t in testMultiempresaAislamiento testApiSeguridad testComercio testCaja testFiados testVentasFraccionadas testModoFacilPermisos testCarniceria; do
  echo "== $t"
  export DB_NAME="forrajeria_test_nube_$(echo "$t" | tr 'A-Z' 'a-z')" MERCADOPAGO_MOCK=true
  if [ "$t" = testApiSeguridad ]; then export MERCADOPAGO_MOCK=false; fi
  node scripts/prepararBasePruebas.js
  node "tests/$t.js"
done
echo "Pruebas bien."
