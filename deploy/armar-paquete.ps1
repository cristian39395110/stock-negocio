# =====================================================================================
#  Arma el paquete de "Control de stock con código de barras" para subir al VPS.
#
#  Uso (en PowerShell, desde la carpeta del proyecto):
#    .\deploy\armar-paquete.ps1           -> solo arma deploy\paquetes\control-stock-AAAAMMDD-HHMM.tar.gz
#    .\deploy\armar-paquete.ps1 -Subir    -> arma, sube y ACTUALIZA el VPS en una sola orden
#                                            (pide la contraseña del VPS dos veces: subir y actualizar)
#
#  El paquete NO lleva: node_modules, .env, respaldos, base local, fotos, planillas subidas, pruebas
#  ni archivos *.backup*. Solo lee la base local (estructura, sin datos).
# =====================================================================================
param(
  [switch]$Subir,
  [string]$Servidor = 'root@2.24.100.105'
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$nombre = 'control-stock-' + (Get-Date -Format 'yyyyMMdd-HHmm')
$temporal = Join-Path $env:TEMP "paquete-$nombre"
$carpetaPaquetes = Join-Path $PSScriptRoot 'paquetes'
$paquete = Join-Path $carpetaPaquetes "$nombre.tar.gz"
$remoto = '/var/www/control-stock-codigo-barras/incoming'

function Paso($texto) { Write-Host "`n== $texto ==" -ForegroundColor Cyan }
function Frenar($texto) { Write-Host "X $texto" -ForegroundColor Red; exit 1 }

if ($Subir) {
  # Lo hecho desde el celular está en GitHub: si a esta PC le falta algo, subir desde acá lo borraría de la página.
  git fetch --quiet origin main
  if ($LASTEXITCODE -ne 0) { Frenar 'No se pudo consultar GitHub para ver si falta traer cambios. No se subió nada.' }
  $faltan = git rev-list --count HEAD..origin/main
  if ($LASTEXITCODE -ne 0 -or [int]$faltan -gt 0) { Frenar "Hay $faltan cambio(s) hechos desde el celular que faltan en esta PC. Corré:  git pull   y volvé a probar. No se subió nada." }
}

Paso '1/5 Estructura de la base (solo lectura)'
node deploy/generar-esquema.js
if ($LASTEXITCODE -ne 0) { Frenar 'No se pudo leer la estructura de la base local. ¿Está prendido MySQL (XAMPP)?' }

Paso '2/5 Compilando las pantallas'
# npm.cmd explícito: en esta PC hay un archivo "npm" suelto en System32 que tapa al npm real.
$inicio = Get-Date
& npm.cmd --prefix frontend run build
if ($LASTEXITCODE -ne 0 -or -not (Test-Path 'frontend/dist/index.html')) { Frenar 'Falló la compilación del frontend.' }
if ((Get-Item 'frontend/dist/index.html').LastWriteTime -lt $inicio) { Frenar 'La compilación no generó pantallas nuevas.' }

Paso '3/5 Copiando archivos'
if (Test-Path $temporal) { Remove-Item -Recurse -Force $temporal }
New-Item -ItemType Directory -Path $temporal | Out-Null
$silencio = @('/NFL', '/NDL', '/NJH', '/NJS', '/NP')
robocopy backend (Join-Path $temporal 'backend') /E `
  /XD node_modules backups data imagenes-productos uploads tests '*.backup*' `
  /XF .env '.env.*' '*.backup*' '* copy.*' remito.pdf prueba-pdf.js @silencio | Out-Null
if ($LASTEXITCODE -ge 8) { Frenar 'Falló la copia del backend.' }
robocopy 'frontend\dist' (Join-Path $temporal 'frontend\dist') /E @silencio | Out-Null
if ($LASTEXITCODE -ge 8) { Frenar 'Falló la copia del frontend.' }
$deploy = Join-Path $temporal 'deploy'
New-Item -ItemType Directory -Path $deploy | Out-Null
foreach ($f in 'instalar-vps.sh', 'actualizar.sh', 'esquema-base.sql', 'ecosystem.config.cjs', 'control-stock.nginx.conf', 'env.produccion.ejemplo', 'GUIA-SUBIDA-VPS.md', 'migraciones.txt', 'respaldo-drive.sh', 'instalar-respaldo-drive.sh') {
  Copy-Item (Join-Path $PSScriptRoot $f) $deploy
}
# Linux necesita fin de línea LF y sin BOM en los scripts.
$utf8SinBom = New-Object System.Text.UTF8Encoding $false
Get-ChildItem $deploy -File | ForEach-Object {
  $texto = [IO.File]::ReadAllText($_.FullName) -replace "`r`n", "`n"
  [IO.File]::WriteAllText($_.FullName, $texto, $utf8SinBom)
}
[IO.File]::WriteAllText((Join-Path $temporal 'VERSION'), "$nombre`n", $utf8SinBom)
$cantidad = (Get-ChildItem $temporal -Recurse -File).Count
if (Test-Path (Join-Path $temporal 'backend\.env')) { Frenar 'El .env se coló en el paquete. No se armó nada.' }
Write-Host "  $cantidad archivos"

Paso '4/5 Comprimiendo'
New-Item -ItemType Directory -Force -Path $carpetaPaquetes | Out-Null
tar -czf $paquete -C $temporal .
if ($LASTEXITCODE -ne 0) { Frenar 'Falló la compresión.' }
Remove-Item -Recurse -Force $temporal
$lista = tar -tzf $paquete
foreach ($f in './backend/server.js', './frontend/dist/index.html', './deploy/actualizar.sh') {
  if ($lista -notcontains $f) { Frenar "Al paquete le falta $f." }
}
# En la PC quedan solo los 3 paquetes más nuevos.
Get-ChildItem $carpetaPaquetes -Filter 'control-stock-*.tar.gz' | Sort-Object Name -Descending | Select-Object -Skip 3 | Remove-Item -Force
$mb = [math]::Round((Get-Item $paquete).Length / 1MB, 1)
Write-Host "  Paquete listo: $paquete ($mb MB)" -ForegroundColor Green

if (-not $Subir) {
  Paso '5/5 Siguiente paso'
  Write-Host 'Para actualizar el VPS en una sola orden la próxima vez:  .\deploy\armar-paquete.ps1 -Subir'
  Write-Host 'Primera instalación: seguí deploy\GUIA-SUBIDA-VPS.md'
  exit 0
}

Paso '5/5 Subiendo y actualizando el VPS'
scp $paquete "${Servidor}:$remoto/"
if ($LASTEXITCODE -ne 0) { Frenar 'No se pudo subir el paquete (¿contraseña? ¿ya está instalado en el VPS?).' }
# Se usa el actualizar.sh que trae el paquete (el más nuevo), no el que quedó instalado.
$enVps = "tar -xzOf $remoto/$nombre.tar.gz ./deploy/actualizar.sh > /tmp/actualizar-control-stock.sh && bash /tmp/actualizar-control-stock.sh $remoto/$nombre.tar.gz; e=`$?; rm -f /tmp/actualizar-control-stock.sh; exit `$e"
ssh -t $Servidor $enVps
if ($LASTEXITCODE -ne 0) { Frenar 'La actualización no terminó bien: mirá los mensajes de arriba.' }
Write-Host "`nListo: https://stock.informerapido.com.ar actualizado." -ForegroundColor Green
