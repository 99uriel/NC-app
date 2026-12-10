# Revisa la PC antes de la prueba (docs/guia-prueba-noche.md). Solo lee; no instala ni cambia nada.
# Uso, en PowerShell dentro de la carpeta de NC-app:
#   powershell -ExecutionPolicy Bypass -File scripts\revisar-pc.ps1

$faltan = 0
function Bien($texto) { Write-Host "  [OK]    $texto" -ForegroundColor Green }
function Falta($texto, $como) {
    Write-Host "  [FALTA] $texto" -ForegroundColor Red
    Write-Host "          $como" -ForegroundColor Yellow
    $script:faltan++
}
function Aviso($texto) { Write-Host "  [OJO]   $texto" -ForegroundColor Yellow }
function Version($comando, $argumento) {
    try { return (& $comando $argumento 2>&1 | Select-Object -First 1).ToString().Trim() } catch { return $null }
}

Write-Host "`nHerramientas" -ForegroundColor Cyan
$git = Version git --version
if ($git) { Bien $git } else { Falta "Git" "Instala Git para Windows (gratis), trae Git Bash y openssl." }

# '-v' va entre comillas: sin ellas PowerShell lo toma como opción de la función, Node arranca
# sin argumento, abre su consola y el revisor se queda esperando.
$node = Version node '-v'
if ($node -and [int]($node.TrimStart('v').Split('.')[0]) -ge 20) { Bien "Node $node" }
elseif ($node) { Falta "Node $node es viejo" "Instala Node 22 LTS (gratis) de nodejs.org." }
else { Falta "Node" "Instala Node 22 LTS (gratis) de nodejs.org." }

$python = Version python --version
if ($python -and $python -match 'Python 3') { Bien $python } else { Falta "Python 3" "Instala Python 3 (gratis) de python.org y marca 'Add to PATH'." }

# Git puede estar en otra unidad o en "Program Files (x86)": se busca junto al git que responde.
$gitExe = (Get-Command git -ErrorAction SilentlyContinue).Source
$gitRaiz = if ($gitExe) { Split-Path (Split-Path $gitExe) } else { "$env:ProgramFiles\Git" }
$openssl = @("$gitRaiz\usr\bin\openssl.exe", "$gitRaiz\mingw64\bin\openssl.exe", "$env:ProgramFiles\Git\usr\bin\openssl.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if ($openssl) { Bien "openssl de Git Bash ($openssl)" } else { Falta "openssl" "Viene con Git para Windows; reinstala Git con las opciones de siempre." }

Write-Host "`nAndroid" -ForegroundColor Cyan
# Java 17 o más nuevo: el de JAVA_HOME o el que trae Android Studio en su carpeta de siempre.
$java = @("$env:JAVA_HOME\bin\java.exe", "$env:ProgramFiles\Android\Android Studio\jbr\bin\java.exe") |
    Where-Object { $_ -notmatch '^\\bin' -and (Test-Path $_) } | Select-Object -First 1
if ($java) { Bien "Java ($java)" } else { Falta "Java de Android Studio" "Abre Android Studio una vez; si lo instalaste en otra carpeta, avisale a Claude." }

$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
if (Test-Path $adb) {
    Bien "Android SDK"
    $celulares = & $adb devices | Select-String "\tdevice$"
    if ($celulares) { Bien "Celular conectado por USB ($($celulares.Count))" }
    else { Falta "Celular" "Conecta el Motorola con cable de datos, activa la depuracion USB y acepta el aviso en el celular." }
} else { Falta "Android SDK" "Abre Android Studio > More Actions > SDK Manager y deja que descargue el SDK." }

Write-Host "`nProyecto" -ForegroundColor Cyan
if (Test-Path "package.json") {
    Bien "Estas en la carpeta de NC-app"
    if (Test-Path "node_modules") { Bien "Dependencias instaladas" } else { Falta "Dependencias" "Corre: npm ci" }
    $rama = (git branch --show-current 2>$null)
    if ($rama -eq "main") { Bien "Rama main" } else { Aviso "Estas en la rama '$rama'; la guia usa main (git checkout main; git pull)." }
    if ((Get-Location).Path -match ' ') { Aviso "La ruta tiene espacios. Si la APK falla al compilar, copia NC-app a D:\nc y repite ahi." }
} else { Falta "Carpeta" "Abre PowerShell dentro de la carpeta de NC-app y vuelve a correr este archivo." }

Write-Host "`nPrueba (se van llenando con la guia)" -ForegroundColor Cyan
if (Test-Path "D:\NC-prueba\office-8-bit\server.py") {
    Bien "Copia de prueba de Office 8-Bit (paso 2)"
} else { Aviso "Aun no existe D:\NC-prueba\office-8-bit (paso 2)." }
if (Test-Path "D:\NC-certificados\nc-ca.pem") { Bien "Autoridad de NC creada (paso 4)" } else { Aviso "Aun no existe la autoridad en D:\NC-certificados (paso 4)." }
if (Test-Path "D:\NC-certificados\servidor.pem") { Bien "Certificado de ROCKET (paso 4)" } else { Aviso "Aun no existe el certificado de ROCKET (paso 4)." }

$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' } |
    ForEach-Object { "$($_.IPAddress) ($($_.InterfaceAlias))" }
if ($ips) { Write-Host "  IP privada de esta PC: $($ips -join ', ')" } else { Aviso "No encontre IP privada; revisa que la PC este en el wifi o cable del taller." }

Write-Host ""
if ($faltan -eq 0) { Write-Host "Todo listo para la guia." -ForegroundColor Green }
else { Write-Host "Faltan $faltan cosa(s). Resuelvelas y vuelve a correr este archivo." -ForegroundColor Red }
