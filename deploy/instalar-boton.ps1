# Prepara el botón "Subir al VPS" de GitHub. Se corre una sola vez:   .\deploy\instalar-boton.ps1
# Pide la contraseña del VPS dos veces. Deja la llave nueva copiada en el portapapeles, sin mostrarla.
param([string]$Servidor = 'root@2.24.100.105')
$ErrorActionPreference = 'Stop'
function Frenar($texto) { Write-Host "X $texto" -ForegroundColor Red; exit 1 }
$temporal = Join-Path $env:TEMP 'boton-control-stock'
New-Item -ItemType Directory -Force -Path $temporal | Out-Null
$utf8SinBom = New-Object System.Text.UTF8Encoding $false
foreach ($f in 'instalar-boton.sh', 'recibir-github.sh') {
  $texto = [IO.File]::ReadAllText((Join-Path $PSScriptRoot $f)) -replace "`r`n", "`n"
  [IO.File]::WriteAllText((Join-Path $temporal $f), $texto, $utf8SinBom)
}
Write-Host '1/2 Copiando al VPS (pide la contraseña)' -ForegroundColor Cyan
scp "$temporal\instalar-boton.sh" "$temporal\recibir-github.sh" "${Servidor}:/root/"
if ($LASTEXITCODE -ne 0) { Frenar 'No se pudo copiar al VPS.' }
Write-Host '2/2 Creando la llave (pide la contraseña otra vez)' -ForegroundColor Cyan
$llave = ssh $Servidor 'bash /root/instalar-boton.sh /root/recibir-github.sh; e=$?; rm -f /root/instalar-boton.sh /root/recibir-github.sh; exit $e'
if ($LASTEXITCODE -ne 0) { Frenar 'No se pudo preparar el VPS: mirá el mensaje de arriba.' }
if (($llave -join "`n") -notmatch '(?s)^-----BEGIN OPENSSH PRIVATE KEY-----.+-----END OPENSSH PRIVATE KEY-----\s*$') { Frenar 'La llave no llegó bien.' }
Set-Clipboard -Value ($llave -join "`n")
Remove-Item -Recurse -Force $temporal
Write-Host "`nListo. La llave quedó COPIADA (no se muestra)." -ForegroundColor Green
Write-Host 'Pegala ahora en GitHub, en el secreto STOCKSECRET. No la pegues en ningún otro lado, tampoco en el chat.'
Start-Process 'https://github.com/cristian39395110/stock-negocio/settings/secrets/actions/new'
Read-Host 'Cuando la hayas guardado en GitHub, apretá Enter para borrarla del portapapeles' | Out-Null
Set-Clipboard -Value ' '
Write-Host 'Portapapeles limpio.'
