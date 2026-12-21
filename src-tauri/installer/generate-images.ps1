# Generates the NSIS installer bitmaps (sidebar + header) in the app's dark / Kick-green style.
# Run: powershell -ExecutionPolicy Bypass -File generate-images.ps1
Add-Type -AssemblyName System.Drawing

$out = $PSScriptRoot
$ink = [System.Drawing.ColorTranslator]::FromHtml('#0a0c0b')
$graphite = [System.Drawing.ColorTranslator]::FromHtml('#111413')
$seam = [System.Drawing.ColorTranslator]::FromHtml('#222725')
$signal = [System.Drawing.ColorTranslator]::FromHtml('#53fc18')
$paper = [System.Drawing.ColorTranslator]::FromHtml('#eef1ef')
$fog = [System.Drawing.ColorTranslator]::FromHtml('#858c88')

function New-Canvas($w, $h) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.InterpolationMode = 'HighQualityBicubic'
  return @($bmp, $g)
}

function Fill-Glow($g, $cx, $cy, $r, $alpha) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddEllipse($cx - $r, $cy - $r, 2 * $r, 2 * $r)
  $br = New-Object System.Drawing.Drawing2D.PathGradientBrush $path
  $br.CenterColor = [System.Drawing.Color]::FromArgb($alpha, 83, 252, 24)
  $br.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 83, 252, 24))
  $g.FillPath($br, $path)
}

function Rounded($x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# The app icon (icons/icon.png, generated from assets/logo.svg)
$icon = [System.Drawing.Image]::FromFile((Join-Path $out '..\icons\icon.png'))
function Draw-Tile($g, $x, $y, $size) {
  $g.DrawImage($icon, [single]$x, [single]$y, [single]$size, [single]$size)
}

# ---------- Sidebar 164x314 (welcome / finish) ----------
$c = New-Canvas 164 314; $bmp = $c[0]; $g = $c[1]
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Rectangle 0, 0, 164, 314), $graphite, $ink, 90
$g.FillRectangle($bg, 0, 0, 164, 314)
Fill-Glow $g 82 96 130 55
Fill-Glow $g 164 314 120 28
# faint grid lines
$grid = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(14, 255, 255, 255)), 1
for ($i = 0; $i -lt 314; $i += 24) { $g.DrawLine($grid, 0, $i, 164, $i) }
Draw-Tile $g 41 52 82
$f1 = New-Object System.Drawing.Font 'Segoe UI Semibold', 17, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$f2 = New-Object System.Drawing.Font 'Segoe UI', 10, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$sf = New-Object System.Drawing.StringFormat; $sf.Alignment = 'Center'
$g.DrawString('SideKick', $f1, (New-Object System.Drawing.SolidBrush $paper), (New-Object System.Drawing.RectangleF 0, 150, 164, 28), $sf)
$g.DrawString('Kick desktop client', $f2, (New-Object System.Drawing.SolidBrush $fog), (New-Object System.Drawing.RectangleF 0, 176, 164, 18), $sf)
# green accent bar at the bottom edge
$g.FillRectangle((New-Object System.Drawing.SolidBrush $signal), 0, 310, 164, 4)
$bmp.Save((Join-Path $out 'sidebar.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
$g.Dispose(); $bmp.Dispose()

# ---------- Header 150x57 (inner pages) ----------
$c = New-Canvas 150 57; $bmp = $c[0]; $g = $c[1]
$g.FillRectangle((New-Object System.Drawing.SolidBrush $ink), 0, 0, 150, 57)
Fill-Glow $g 120 28 70 70
Draw-Tile $g 96 8 41
$g.FillRectangle((New-Object System.Drawing.SolidBrush $seam), 0, 56, 150, 1)
$bmp.Save((Join-Path $out 'header.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
$g.Dispose(); $bmp.Dispose()
Write-Output 'ok'
