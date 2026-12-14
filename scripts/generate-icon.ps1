$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$Root = Split-Path -Parent $PSScriptRoot
$AssetsDir = Join-Path $Root "assets"
if (-not (Test-Path $AssetsDir)) {
    New-Item -ItemType Directory -Path $AssetsDir -Force | Out-Null
}

function New-BumbleBeeBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    $cx = $size / 2.0
    $cy = $size / 2.0
    $r = $size * 0.45

    # Outer dark obsidian hexagon
    $hexPts = New-Object System.Drawing.PointF[] 6
    for ($i = 0; $i -lt 6; $i++) {
        $angle = ($i * 60 - 90) * [Math]::PI / 180.0
        $hexPts[$i] = New-Object System.Drawing.PointF(([float]($cx + $r * [Math]::Cos($angle))), ([float]($cy + $r * [Math]::Sin($angle))))
    }
    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 11, 15, 24))
    $g.FillPolygon($bgBrush, $hexPts)

    $goldPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 245, 183, 0), [float]([Math]::Max(2.0, $size * 0.045)))
    $g.DrawPolygon($goldPen, $hexPts)

    # Inner cyan arc reactor ring
    $rInner = $size * 0.27
    $cyanPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(230, 0, 229, 255), [float]([Math]::Max(1.5, $size * 0.032)))
    $g.DrawEllipse($cyanPen, [float]($cx - $rInner), [float]($cy - $rInner), [float](2 * $rInner), [float](2 * $rInner))

    # Central glowing core
    $rCore = $size * 0.13
    $coreBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 245, 183, 0))
    $g.FillEllipse($coreBrush, [float]($cx - $rCore), [float]($cy - $rCore), [float](2 * $rCore), [float](2 * $rCore))

    $dotR = $size * 0.055
    $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0, 229, 255))
    $g.FillEllipse($dotBrush, [float]($cx - $dotR), [float]($cy - $dotR), [float](2 * $dotR), [float](2 * $dotR))

    $g.Dispose()
    return $bmp
}

$pngBmp = New-BumbleBeeBitmap 256
$pngPath = Join-Path $AssetsDir "icon.png"
$pngBmp.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)

# Write valid 256x256 PNG-backed Windows .ico
$msPng = New-Object System.IO.MemoryStream
$pngBmp.Save($msPng, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $msPng.ToArray()
$msPng.Dispose()
$pngBmp.Dispose()

$icoPath = Join-Path $AssetsDir "icon.ico"
$fs = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)
# ICONDIR header
$bw.Write([uint16]0)      # Reserved
$bw.Write([uint16]1)      # Type: 1 = ICO
$bw.Write([uint16]1)      # Count: 1 image
# ICONDIRENTRY (256 -> 0 byte)
$bw.Write([byte]0)        # Width (256)
$bw.Write([byte]0)        # Height (256)
$bw.Write([byte]0)        # ColorCount
$bw.Write([byte]0)        # Reserved
$bw.Write([uint16]1)      # Planes
$bw.Write([uint16]32)     # BitCount
$bw.Write([uint32]$pngBytes.Length)
$bw.Write([uint32]22)     # Offset (6 + 16)
$bw.Write($pngBytes)
$bw.Close()
$fs.Close()

Write-Host "Generated $pngPath and $icoPath"

