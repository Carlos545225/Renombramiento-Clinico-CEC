$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot

function ConvertTo-ResizedBitmap {
  param(
    [System.Drawing.Image]$Source,
    [int]$Size
  )
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $gr = [System.Drawing.Graphics]::FromImage($bmp)
  $gr.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $gr.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $gr.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $gr.Clear([System.Drawing.Color]::Transparent)
  $gr.DrawImage($Source, 0, 0, $Size, $Size)
  $gr.Dispose()
  return $bmp
}

function Save-ScaledPngFile {
  param(
    [System.Drawing.Image]$Source,
    [int]$Size,
    [string]$SaveFilePath
  )
  $bmp = ConvertTo-ResizedBitmap -Source $Source -Size $Size
  try {
    $dir = Split-Path -Parent $SaveFilePath
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $bmp.Save($SaveFilePath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $bmp.Dispose()
  }
}

function ConvertTo-DibIconFrameBytes {
  param(
    [System.Drawing.Image]$Source,
    [int]$Size
  )
  $bmp = ConvertTo-ResizedBitmap -Source $Source -Size $Size
  try {
    $andStride = [int]([Math]::Floor(($Size + 31) / 32) * 4)
    $xorSize = $Size * $Size * 4
    $andSize = $andStride * $Size

    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)

    # BITMAPINFOHEADER (40 bytes) para icono 32-bit BGRA + máscara AND
    $bw.Write([uint32]40)                   # biSize
    $bw.Write([int32]$Size)                 # biWidth
    $bw.Write([int32]($Size * 2))           # biHeight (XOR + AND)
    $bw.Write([uint16]1)                    # biPlanes
    $bw.Write([uint16]32)                   # biBitCount
    $bw.Write([uint32]0)                    # biCompression (BI_RGB)
    $bw.Write([uint32]($xorSize + $andSize))# biSizeImage
    $bw.Write([int32]0)                     # biXPelsPerMeter
    $bw.Write([int32]0)                     # biYPelsPerMeter
    $bw.Write([uint32]0)                    # biClrUsed
    $bw.Write([uint32]0)                    # biClrImportant

    # Píxeles XOR 32-bit BGRA (de abajo hacia arriba)
    for ($y = $Size - 1; $y -ge 0; $y--) {
      for ($x = 0; $x -lt $Size; $x++) {
        $c = $bmp.GetPixel($x, $y)
        $bw.Write([byte]$c.B)
        $bw.Write([byte]$c.G)
        $bw.Write([byte]$c.R)
        $bw.Write([byte]$c.A)
      }
    }

    # Máscara AND de 1 bit alineada a 4 bytes (DWORD) por fila
    $rowBytes = New-Object byte[] $andStride
    for ($y = $Size - 1; $y -ge 0; $y--) {
      [Array]::Clear($rowBytes, 0, $andStride)
      for ($x = 0; $x -lt $Size; $x++) {
        if ($bmp.GetPixel($x, $y).A -eq 0) {
          $byteIdx = [int][Math]::Floor($x / 8)
          $bitIdx = 7 - ($x % 8)
          $rowBytes[$byteIdx] = [byte]($rowBytes[$byteIdx] -bor (1 -shl $bitIdx))
        }
      }
      $bw.Write($rowBytes)
    }

    $bw.Flush()
    $bytes = $ms.ToArray()
    $bw.Dispose()
    $ms.Dispose()
    return ,$bytes
  } finally {
    $bmp.Dispose()
  }
}

function ConvertTo-PngIconFrameBytes {
  param(
    [System.Drawing.Image]$Source,
    [int]$Size
  )
  $bmp = ConvertTo-ResizedBitmap -Source $Source -Size $Size
  try {
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
    $ms.Dispose()
    return ,$bytes
  } finally {
    $bmp.Dispose()
  }
}

function Export-MultiSizeIco {
  param(
    [System.Drawing.Image]$Master,
    [string]$OutIcoPath
  )
  # Orden canónico de Visual Studio / Windows Shell: 256 (PNG) primero, seguido de DIB 32-bit
  $sizes = @(256, 64, 48, 32, 24, 16)
  $frames = New-Object System.Collections.Generic.List[byte[]]
  foreach ($sz in $sizes) {
    if ($sz -ge 256) {
      $frameBytes = ConvertTo-PngIconFrameBytes -Source $Master -Size $sz
    } else {
      $frameBytes = ConvertTo-DibIconFrameBytes -Source $Master -Size $sz
    }
    $frames.Add($frameBytes)
  }

  $dir = Split-Path -Parent $OutIcoPath
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }

  $fs = New-Object System.IO.FileStream($OutIcoPath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
  $bw = New-Object System.IO.BinaryWriter($fs)

  $bw.Write([uint16]0)
  $bw.Write([uint16]1)
  $bw.Write([uint16]$sizes.Count)

  $dataOffset = 6 + (16 * $sizes.Count)
  for ($i = 0; $i -lt $sizes.Count; $i++) {
    $sz = $sizes[$i]
    $data = $frames[$i]
    $dimByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $bw.Write($dimByte)
    $bw.Write($dimByte)
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([uint16]1)
    $bw.Write([uint16]32)
    $bw.Write([uint32]$data.Length)
    $bw.Write([uint32]$dataOffset)
    $dataOffset += $data.Length
  }

  for ($i = 0; $i -lt $frames.Count; $i++) {
    $bw.Write($frames[$i])
  }

  $bw.Flush()
  $bw.Dispose()
  $fs.Dispose()
}

$sourceLogoPath = "$projectRoot\app-icon.png"
if (-not (Test-Path $sourceLogoPath)) {
  throw "No se encontro el logo base en $sourceLogoPath"
}

$rawBytes = [System.IO.File]::ReadAllBytes($sourceLogoPath)
$srcStream = New-Object System.IO.MemoryStream(,$rawBytes)
$masterImg = [System.Drawing.Image]::FromStream($srcStream)

try {
  Save-ScaledPngFile -Source $masterImg -Size 256 -SaveFilePath "$projectRoot\public\favicon.png"
  Save-ScaledPngFile -Source $masterImg -Size 512 -SaveFilePath "$projectRoot\src-tauri\icons\icon.png"
  Save-ScaledPngFile -Source $masterImg -Size 256 -SaveFilePath "$projectRoot\src-tauri\icons\128x128@2x.png"
  Save-ScaledPngFile -Source $masterImg -Size 128 -SaveFilePath "$projectRoot\src-tauri\icons\128x128.png"
  Save-ScaledPngFile -Source $masterImg -Size 64  -SaveFilePath "$projectRoot\src-tauri\icons\64x64.png"
  Save-ScaledPngFile -Source $masterImg -Size 32  -SaveFilePath "$projectRoot\src-tauri\icons\32x32.png"
  Save-ScaledPngFile -Source $masterImg -Size 310 -SaveFilePath "$projectRoot\src-tauri\icons\Square310x310Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 284 -SaveFilePath "$projectRoot\src-tauri\icons\Square284x284Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 150 -SaveFilePath "$projectRoot\src-tauri\icons\Square150x150Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 142 -SaveFilePath "$projectRoot\src-tauri\icons\Square142x142Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 107 -SaveFilePath "$projectRoot\src-tauri\icons\Square107x107Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 89  -SaveFilePath "$projectRoot\src-tauri\icons\Square89x89Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 71  -SaveFilePath "$projectRoot\src-tauri\icons\Square71x71Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 44  -SaveFilePath "$projectRoot\src-tauri\icons\Square44x44Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 30  -SaveFilePath "$projectRoot\src-tauri\icons\Square30x30Logo.png"
  Save-ScaledPngFile -Source $masterImg -Size 50  -SaveFilePath "$projectRoot\src-tauri\icons\StoreLogo.png"

  Export-MultiSizeIco -Master $masterImg -OutIcoPath "$projectRoot\src-tauri\icons\icon.ico"
  Write-Host "Icono Windows DIB+PNG sincronizado desde app-icon.png correctamente." -ForegroundColor Green
} finally {
  $masterImg.Dispose()
  $srcStream.Dispose()
}
