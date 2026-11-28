param(
  [string]$Version = "",
  [string]$Notas = "",
  [switch]$InitialRelease
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$env:PATH = "C:\Program Files\nodejs;C:\node;C:\Users\facturacion\AppData\Local\Programs\Git\cmd;C:\Program Files\Git\cmd;$env:PATH"

$repoSlug = "Carlos545225/Renombramiento-Clinico-CEC"
$pkgPath = "$projectRoot\package.json"
$tauriPath = "$projectRoot\src-tauri\tauri.conf.json"

# 1. Determinar nueva version semantica
$pkgRaw = [System.IO.File]::ReadAllText($pkgPath, [System.Text.Encoding]::UTF8)
$pkgObj = $pkgRaw | ConvertFrom-Json
$currentVer = ($pkgObj.version).Trim()

if ($InitialRelease) {
  $targetVer = if ($Version.Trim()) { $Version.Trim().TrimStart('v', 'V') } else { $currentVer }
} elseif ($Version.Trim()) {
  $targetVer = $Version.Trim().TrimStart('v', 'V')
} else {
  $parts = $currentVer.Split('.')
  $maj = [int]$parts[0]
  $min = if ($parts.Length -gt 1) { [int]$parts[1] } else { 0 }
  $pat = if ($parts.Length -gt 2) { [int]$parts[2] } else { 0 }
  $targetVer = "$maj.$min.$($pat + 1)"
}

if (-not $Notas.Trim()) {
  $Notas = "Actualizacion v$targetVer de Renombramiento Clinico CEC."
}

Write-Host "============================================================================" -ForegroundColor Cyan
Write-Host "  PUBLICANDO VERSION v$targetVer -> GitHub ($repoSlug)" -ForegroundColor Cyan
Write-Host "============================================================================" -ForegroundColor Cyan

# 2. Actualizar version en package.json y tauri.conf.json
$pkgRawUpdated = [regex]::Replace($pkgRaw, '"version"\s*:\s*"[^"]+"', "`"version`": `"$targetVer`"", 1)
[System.IO.File]::WriteAllText($pkgPath, $pkgRawUpdated, (New-Object System.Text.UTF8Encoding($false)))

if (Test-Path $tauriPath) {
  $tauriRaw = [System.IO.File]::ReadAllText($tauriPath, [System.Text.Encoding]::UTF8)
  $tauriUpdated = [regex]::Replace($tauriRaw, '"version"\s*:\s*"[^"]+"', "`"version`": `"$targetVer`"", 1)
  [System.IO.File]::WriteAllText($tauriPath, $tauriUpdated, (New-Object System.Text.UTF8Encoding($false)))
}

# 3. Compilar y verificar el .exe autonomo (sincroniza tambien CecDesktopApp.cs y genera version.json)
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\build-exe.ps1"
if ($LASTEXITCODE -ne 0) {
  throw "Fallo la generacion o autoprueba del ejecutable .exe."
}

$exePath = "$projectRoot\Renombramiento-Clinico-CEC.exe"
$manifestPath = "$projectRoot\version.json"
$sha256Hex = (Get-FileHash -Path $exePath -Algorithm SHA256).Hash.ToLowerInvariant()

$manifestObj = [ordered]@{
  version = $targetVer
  fecha   = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
  notas   = $Notas
  sha256  = $sha256Hex
  archivo = "Renombramiento-Clinico-CEC.exe"
  repo    = $repoSlug
}
[System.IO.File]::WriteAllText(
  $manifestPath,
  ($manifestObj | ConvertTo-Json -Depth 4),
  (New-Object System.Text.UTF8Encoding($false))
)

# 4. Subir cambios de codigo fuente al repositorio GitHub
if (Test-Path "$projectRoot\.git") {
  Write-Host "[Git] Guardando y enviando codigo fuente a GitHub..." -ForegroundColor Cyan
  & git add -A
  $statusPorcelain = & git status --porcelain
  if ($statusPorcelain) {
    & git commit -m "chore(release): v$targetVer - $Notas"
  }
  & git push origin main
}

# 5. Obtener token autenticado desde GITHUB_TOKEN o Git Credential Manager de Windows (sin BOM)
$ghToken = $env:GITHUB_TOKEN

if ([string]::IsNullOrWhiteSpace($ghToken)) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "git"
  $psi.Arguments = "credential fill"
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true

  $proc = New-Object System.Diagnostics.Process
  $proc.StartInfo = $psi
  [void]$proc.Start()

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $writer = New-Object System.IO.StreamWriter($proc.StandardInput.BaseStream, $utf8NoBom)
  $writer.NewLine = "`n"
  $writer.WriteLine("protocol=https")
  $writer.WriteLine("host=github.com")
  $writer.WriteLine("")
  $writer.Flush()
  $writer.Close()

  $credOutput = $proc.StandardOutput.ReadToEnd()
  $proc.WaitForExit()

  $passLine = ($credOutput -split "`r?`n") | Where-Object { $_ -like "password=*" } | Select-Object -First 1
  if ($passLine) {
    $ghToken = ($passLine -replace "^password=", "").Trim()
  }
}

if ([string]::IsNullOrWhiteSpace($ghToken)) {
  throw "No se encontraron credenciales de GitHub en Git Credential Manager ni en la variable GITHUB_TOKEN."
}

$apiHeaders = @{
  Authorization          = "Bearer $ghToken"
  Accept                 = "application/vnd.github+json"
  "User-Agent"           = "Renombramiento-Clinico-CEC/$targetVer"
  "X-GitHub-Api-Version" = "2022-11-28"
}

$acentoI = [char]0x00ED
$acentoO = [char]0x00F3
$tagName = "v$targetVer"
$releaseTitle = "Renombramiento Cl${acentoI}nico CEC v$targetVer"
$releaseBody = "$Notas`n`n---`n**Archivo ejecutable aut${acentoO}nomo:** ``Renombramiento-Clinico-CEC.exe`` (``SHA-256: $sha256Hex``)"

# 6. Crear o actualizar el Release en GitHub
$releaseObj = $null
try {
  $releaseObj = Invoke-RestMethod -Method Get -Uri "https://api.github.com/repos/$repoSlug/releases/tags/$tagName" -Headers $apiHeaders
} catch {
  $releaseObj = $null
}

$payloadBytes = [System.Text.Encoding]::UTF8.GetBytes((@{
  tag_name               = $tagName
  target_commitish       = "main"
  name                   = $releaseTitle
  body                   = $releaseBody
  draft                  = $false
  prerelease             = $false
  generate_release_notes = $false
} | ConvertTo-Json -Depth 4))

if ($releaseObj -and $releaseObj.id) {
  Write-Host "[GitHub] Actualizando Release existente $tagName..." -ForegroundColor Cyan
  $releaseObj = Invoke-RestMethod -Method Patch -Uri "https://api.github.com/repos/$repoSlug/releases/$($releaseObj.id)" -Headers $apiHeaders -ContentType "application/json; charset=utf-8" -Body $payloadBytes
} else {
  Write-Host "[GitHub] Creando nuevo Release $tagName..." -ForegroundColor Cyan
  $releaseObj = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$repoSlug/releases" -Headers $apiHeaders -ContentType "application/json; charset=utf-8" -Body $payloadBytes
}

$uploadBaseUrl = ($releaseObj.upload_url -replace "\{\?name,label\}$", "")

function Publish-ReleaseAsset([string]$filePath, [string]$assetName, [string]$contentType) {
  if ($releaseObj.assets) {
    foreach ($existing in $releaseObj.assets) {
      if ($existing.name -eq $assetName) {
        Invoke-RestMethod -Method Delete -Uri "https://api.github.com/repos/$repoSlug/releases/assets/$($existing.id)" -Headers $apiHeaders | Out-Null
      }
    }
  }
  $uploadUri = "${uploadBaseUrl}?name=$([Uri]::EscapeDataString($assetName))"
  Write-Host "[GitHub] Subiendo $assetName..." -ForegroundColor Cyan
  Invoke-RestMethod -Method Post -Uri $uploadUri -Headers $apiHeaders -ContentType $contentType -InFile $filePath | Out-Null
}

Publish-ReleaseAsset -filePath $exePath -assetName "Renombramiento-Clinico-CEC.exe" -contentType "application/vnd.microsoft.portable-executable"
Publish-ReleaseAsset -filePath $manifestPath -assetName "version.json" -contentType "application/json"

Write-Host ""
Write-Host "============================================================================" -ForegroundColor Green
Write-Host "  PUBLICACION EXITOSA: v$targetVer DISPONIBLE PARA TODOS LOS .EXE" -ForegroundColor Green
Write-Host "  Release: $($releaseObj.html_url)" -ForegroundColor Green
Write-Host "============================================================================" -ForegroundColor Green