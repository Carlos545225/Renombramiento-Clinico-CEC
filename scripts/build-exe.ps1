$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$env:PATH = "C:\Program Files\nodejs;C:\node;$env:PATH"

# 0. Sincronizar version semantica desde package.json hacia el host C# del .exe
$pkgObj = Get-Content -Raw "$projectRoot\package.json" | ConvertFrom-Json
$appVer = if ($pkgObj.version) { $pkgObj.version.Trim() } else { "1.0.0" }
$csHostPath = "$projectRoot\desktop-host\CecDesktopApp.cs"
$csContent = [System.IO.File]::ReadAllText($csHostPath, [System.Text.Encoding]::UTF8)
$csContent = [regex]::Replace($csContent, 'public const string AppVersion = "[^"]+";', "public const string AppVersion = `"$appVer`";")
$csContent = [regex]::Replace($csContent, '\[assembly: AssemblyVersion\("[^"]+"\)\]', "[assembly: AssemblyVersion(`"$appVer.0`")]")
$csContent = [regex]::Replace($csContent, '\[assembly: AssemblyFileVersion\("[^"]+"\)\]', "[assembly: AssemblyFileVersion(`"$appVer.0`")]")
[System.IO.File]::WriteAllText($csHostPath, $csContent, (New-Object System.Text.UTF8Encoding($false)))

# 1. Generar icono institucional CEC multi-resolucion y favicon
if (Test-Path "$PSScriptRoot\generate-icon.ps1") {
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\generate-icon.ps1"
}
New-Item -ItemType Directory -Force -Path "$projectRoot\public" | Out-Null
Copy-Item -Force "$projectRoot\app-icon.png" "$projectRoot\public\favicon.png"

# 2. Compilar frontend optimizado (React + TypeScript + Tailwind + Vite)
Write-Host "[1/3] Compilando interfaz de produccion..." -ForegroundColor Cyan
& npm.cmd run build
if ($LASTEXITCODE -ne 0) {
  throw "Error compilando el frontend con Vite."
}

# 3. Localizar librerias WebView2 y compilador nativo C# de Windows
$cscPath = Get-ChildItem "C:\Windows\Microsoft.NET\Framework64\v4*" -Filter "csc.exe" -Recurse |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $cscPath) {
  throw "No se encontro el compilador nativo csc.exe de .NET Framework."
}

$wv2Candidates = @(
  "$projectRoot\desktop-host\vendor",
  "C:\Program Files\Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin",
  "C:\Program Files (x86)\Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin"
)
$wv2Dir = $wv2Candidates | Where-Object {
  (Test-Path (Join-Path $_ "Microsoft.Web.WebView2.Core.dll")) -and
  (Test-Path (Join-Path $_ "Microsoft.Web.WebView2.WinForms.dll")) -and
  (Test-Path (Join-Path $_ "WebView2Loader.dll"))
} | Select-Object -First 1

if (-not $wv2Dir) {
  throw "No se encontraron las librerias base de Microsoft WebView2."
}

# Copiar en desktop-host/vendor para futuras compilaciones portables
$vendorDir = "$projectRoot\desktop-host\vendor"
New-Item -ItemType Directory -Force -Path $vendorDir | Out-Null
if ([System.IO.Path]::GetFullPath($wv2Dir).TrimEnd('\') -ne [System.IO.Path]::GetFullPath($vendorDir).TrimEnd('\')) {
  Copy-Item -Force "$wv2Dir\Microsoft.Web.WebView2.Core.dll" "$vendorDir\"
  Copy-Item -Force "$wv2Dir\Microsoft.Web.WebView2.WinForms.dll" "$vendorDir\"
  Copy-Item -Force "$wv2Dir\WebView2Loader.dll" "$vendorDir\"
}

$iconPath = "$projectRoot\src-tauri\icons\icon.ico"
if (-not (Test-Path $iconPath)) {
  throw "No se encontro el icono $iconPath"
}

$logoPngPath = "$projectRoot\app-icon.png"
$outExe = "$projectRoot\Renombramiento-Clinico-CEC.exe"
$legacyExe = "$projectRoot\Renombramiento-CEC.exe"

# Si hay una instancia previa abierta, cerrarla suavemente antes de escribir el .exe
Get-Process -Name "Renombramiento-CEC", "Renombramiento-Clinico-CEC" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
if (Test-Path $legacyExe) { Remove-Item -Force $legacyExe -ErrorAction SilentlyContinue }

# 4. Empaquetar todos los recursos web + librerias + icono dentro de un unico .exe autonomo
Write-Host "[2/3] Empaquetando ejecutable unico con icono CEC..." -ForegroundColor Cyan
$cscArgs = @(
  "/nologo",
  "/optimize+",
  "/platform:x64",
  "/target:winexe",
  "/out:$outExe",
  "/win32icon:$iconPath",
  "/r:System.dll",
  "/r:System.Core.dll",
  "/r:System.Drawing.dll",
  "/r:System.Windows.Forms.dll",
  "/r:System.Web.Extensions.dll",
  "/r:$vendorDir\Microsoft.Web.WebView2.Core.dll",
  "/r:$vendorDir\Microsoft.Web.WebView2.WinForms.dll",
  "/resource:$iconPath,app.icon.ico",
  "/resource:$logoPngPath,app.logo.png",
  "/resource:$vendorDir\Microsoft.Web.WebView2.Core.dll,lib.Microsoft.Web.WebView2.Core.dll",
  "/resource:$vendorDir\Microsoft.Web.WebView2.WinForms.dll,lib.Microsoft.Web.WebView2.WinForms.dll",
  "/resource:$vendorDir\WebView2Loader.dll,native.WebView2Loader.dll"
)

$distDir = (Resolve-Path "$projectRoot\dist").Path
$distFiles = Get-ChildItem -Path $distDir -Recurse -File
foreach ($f in $distFiles) {
  $rel = $f.FullName.Substring($distDir.Length + 1).Replace('\', '.').Replace('/', '.')
  $resId = "web.$rel"
  $cscArgs += "/resource:$($f.FullName),$resId"
}

$cscArgs += "$projectRoot\desktop-host\CecDesktopApp.cs"

& $cscPath @cscArgs
if ($LASTEXITCODE -ne 0) {
  throw "Fallo la compilacion del ejecutable C#."
}

# 5. Autoprueba integral de arranque, recursos y endpoints del .exe generado
Write-Host "[3/3] Verificando integridad funcional del ejecutable..." -ForegroundColor Cyan
$reportFile = Join-Path $env:TEMP ("cec_build_verify_" + [Guid]::NewGuid().ToString("N") + ".txt")
try {
  $proc = Start-Process -FilePath $outExe -ArgumentList @("--self-test", $reportFile) -Wait -PassThru -WindowStyle Hidden
  $testOut = if (Test-Path $reportFile) { Get-Content -Raw -Path $reportFile } else { "" }
  if ($proc.ExitCode -ne 0 -or -not ($testOut -match "SELF_TEST_OK")) {
    throw "La autoprueba del ejecutable fallo (ExitCode=$($proc.ExitCode)): $testOut"
  }
  Copy-Item -Force $outExe $legacyExe
  $sha256Hex = (Get-FileHash -Path $outExe -Algorithm SHA256).Hash.ToLowerInvariant()
  $manifestObj = [ordered]@{
    version = $appVer
    fecha   = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    sha256  = $sha256Hex
    archivo = "Renombramiento-Clinico-CEC.exe"
    repo    = "Carlos545225/Renombramiento-Clinico-CEC"
  }
  $manifestJson = $manifestObj | ConvertTo-Json -Depth 4
  [System.IO.File]::WriteAllText("$projectRoot\version.json", $manifestJson, (New-Object System.Text.UTF8Encoding($false)))
  $sizeMb = [Math]::Round((Get-Item $outExe).Length / 1MB, 2)
  # Notificar a Windows Shell (SHChangeNotify) y limpiar cache de iconos para reflejar el nuevo logo de inmediato
  try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellIconRefresh {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, string dwItem1, string dwItem2);
  [DllImport("shell32.dll")]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue
    [ShellIconRefresh]::SHChangeNotify(0x00002000, 0x0005, $outExe, $null)
    [ShellIconRefresh]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
  } catch { }
  Start-Process -FilePath "ie4uinit.exe" -ArgumentList "-ClearIconCache" -WindowStyle Hidden -ErrorAction SilentlyContinue
  Start-Process -FilePath "ie4uinit.exe" -ArgumentList "-show" -WindowStyle Hidden -ErrorAction SilentlyContinue
  Write-Host "LISTO: $outExe ($sizeMb MB) generado y verificado correctamente ($($testOut.Trim()))." -ForegroundColor Green
} finally {
  if (Test-Path $reportFile) { Remove-Item -Force $reportFile -ErrorAction SilentlyContinue }
}
