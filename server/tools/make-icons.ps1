# Regenerates every StarMFD icon from one drawing: a status-colored key with a pointing hand on it.
#   server/src/ScDataTunnel.App/Assets/tray-{green,amber,red}.ico  the tray icon per state (transparent)
#   server/src/ScDataTunnel.App/Assets/app.ico                     the exe, shortcut and installer icon (RSI blue)
#   web/public/icons/icon.svg                                      the browser tab icon (transparent, edge to edge)
#   web/public/icons/icon-192.png, icon-512.png                    installed-app icons (transparent, edge to edge)
# Where nothing crops the icon, the mark fills it; only the maskable and iOS icons, which get cropped, keep a margin.
#   web/public/icons/maskable-512.png                              Android adaptive icon (full bleed, safe zone)
#   web/public/apple-touch-icon.png                                iOS home-screen icon (180 px, full bleed)
# .ico files hold PNG-compressed entries. Windows PowerShell 5.1; draws with WPF, which reads SVG path syntax.
Add-Type -AssemblyName PresentationCore, WindowsBase

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$assets = Join-Path $root 'server\src\ScDataTunnel.App\Assets'
$web = Join-Path $root 'web\public'
New-Item -ItemType Directory -Force $assets, (Join-Path $web 'icons') | Out-Null

# ---- The drawing, in key units: the key is 52 x 52 at the origin. --------------------------------------
# The key's outline is a darker shade of its color; the hand's outline is near-black.
$states = [ordered]@{
    'green' = @('#2ECC71', '#1E8449')
    'amber' = @('#F5B041', '#B9770E')
    'red'   = @('#E74C3C', '#922B21')
}
# The icons that show no status (exe, installer, home screen, browser tab): the blue of the
# robertsspaceindustries.com website, its border 35 % darker as for the status colors.
$appColor = @('#54ADF7', '#3770A1')
$ink = '#0b0e12'
$tile = '#0b0e12'

# The key: a square with 5-unit round corners, except at the bottom-right, where its edge runs along the
# hand's outline so the two outlines meet as one. Outline 2.6 units wide (the hand's 2, at the hand's scale).
$keyPath = 'M5 0 H47 A5 5 0 0 1 52 5 V41.581 L51.996 41.806 L51.987 42.029 L51.974 42.251 L51.956 42.471 L51.933 42.69 L51.906 42.907 L51.874 43.123 L51.838 43.338 L51.797 43.551 L51.752 43.762 L51.702 43.971 L51.648 44.179 L51.59 44.385 L51.527 44.59 L51.459 44.792 L51.388 44.993 L51.312 45.192 L51.231 45.389 L51.147 45.585 L51.058 45.778 L50.964 45.97 L50.867 46.159 L50.765 46.347 L50.659 46.532 L50.549 46.716 L50.434 46.897 L50.316 47.077 L50.193 47.254 L50.066 47.429 L49.935 47.602 L49.8 47.773 L49.661 47.941 L49.518 48.107 L49.37 48.271 L49.219 48.433 L49.064 48.592 L48.905 48.749 L48.742 48.903 L48.574 49.055 L48.403 49.204 L48.228 49.351 L48.05 49.496 L47.867 49.638 L47.68 49.777 L47.49 49.914 L47.296 50.048 L47.098 50.179 L46.896 50.308 L46.691 50.434 L46.481 50.558 L46.287 50.667 L46.091 50.773 L45.895 50.874 L45.698 50.971 L45.5 51.063 L45.301 51.151 L45.102 51.234 L44.901 51.314 L44.7 51.388 L44.499 51.459 L44.296 51.525 L44.093 51.587 L43.89 51.644 L43.685 51.697 L43.48 51.746 L43.275 51.79 L43.068 51.831 L42.862 51.866 L42.654 51.898 L42.446 51.925 L42.238 51.948 L42.029 51.967 L41.82 51.982 L41.61 51.992 L41.399 51.998 L41.189 52 H5 A5 5 0 0 1 0 47 V5 A5 5 0 0 1 5 0 Z'
$keyStroke = 2.6

# The hand, index finger up, in its own units (fingertip at 7.5, 0), with lines between the curled fingers.
$handPath = 'M5.5 2 A2 2 0 0 1 9.5 2 L9.5 11.5 A2 2 0 0 1 13.5 11.5 L13.5 12.2 A2 2 0 0 1 17.5 12.2 L17.5 13.6 A1.9 1.9 0 0 1 21.3 13.6 L21.3 22 C21.3 28 17.8 31.5 12.8 31.5 C8.2 31.5 4.8 28 3.3 22 L1 17.8 A1.8 1.8 0 0 1 3.9 15.8 L5.5 17.5 Z'
$handLines = @(@(9.5, 11.5, 9.5, 15.2), @(13.5, 11.7, 13.5, 16), @(17.5, 12.3, 17.5, 16.5))
$handStroke = 2
# Onto the key: fingertip at (20.039, 18.539), turned 30 degrees left, 1.3 times as large. This puts the
# outline's centre line exactly on the key's right and bottom edges.
$hand = @{ X = 20.0395; Y = 18.5388; Angle = -30; Scale = 1.3; TipX = 7.5; TipY = 0 }

# The mark's box: the key plus its outline (1.5 units round), 55 x 55.
$markMin = -1.5
$markSpan = 55

# ---- SVG ---------------------------------------------------------------------------------------------------
function Get-MarkSvg([string]$fill, [string]$rim, [double]$at, [double]$size) {
    $k = $size / $markSpan
    $o = $at - $markMin * $k
    $lines = ($handLines | ForEach-Object {
        "<line x1=`"$($_[0])`" y1=`"$($_[1])`" x2=`"$($_[2])`" y2=`"$($_[3])`" stroke=`"$ink`" stroke-width=`"$handStroke`" stroke-linecap=`"round`"/>"
    }) -join ''
    $f = [Globalization.CultureInfo]::InvariantCulture
    "<g transform=`"translate($($o.ToString('0.###', $f)) $($o.ToString('0.###', $f))) scale($($k.ToString('0.#####', $f)))`">" +
    "<path d=`"$keyPath`" fill=`"$fill`" stroke=`"$rim`" stroke-width=`"$keyStroke`" stroke-linejoin=`"round`"/>" +
    "<g transform=`"translate($($hand.X) $($hand.Y)) rotate($($hand.Angle)) scale($($hand.Scale)) translate($(-$hand.TipX) $(-$hand.TipY))`">" +
    "<path d=`"$handPath`" fill=`"#ffffff`" stroke=`"$ink`" stroke-width=`"$handStroke`" stroke-linejoin=`"round`"/>$lines</g></g>"
}

# ---- Raster (WPF) ------------------------------------------------------------------------------------------
function New-Brush([string]$hex) {
    $b = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.ColorConverter]::ConvertFromString($hex))
    $b.Freeze(); $b
}
function New-Pen([string]$hex, [double]$width, [bool]$roundCaps) {
    $p = New-Object System.Windows.Media.Pen (New-Brush $hex), $width
    $p.LineJoin = 'Round'
    if ($roundCaps) { $p.StartLineCap = 'Round'; $p.EndLineCap = 'Round' }
    $p.Freeze(); $p
}

# Draws the mark into a box at (at, at) of the given size, in a px x px image; transparent around it,
# or on a 'full' tile (edge to edge, for platforms that mask the icon themselves or show transparency as black).
function New-IconPng([int]$px, [string]$fill, [string]$rim, [double]$at, [double]$size, [string]$tileStyle = '') {
    $visual = New-Object System.Windows.Media.DrawingVisual
    $dc = $visual.RenderOpen()
    $u = $px / 100.0  # the layout is in a 100-unit square
    if ($tileStyle -eq 'full') { $dc.DrawRectangle((New-Brush $tile), $null, (New-Object System.Windows.Rect 0, 0, $px, $px)) }

    $k = $size / $markSpan * $u
    $o = ($at - $markMin * $size / $markSpan) * $u
    $markT = New-Object System.Windows.Media.TransformGroup
    $markT.Children.Add((New-Object System.Windows.Media.ScaleTransform $k, $k))
    $markT.Children.Add((New-Object System.Windows.Media.TranslateTransform $o, $o))
    $dc.PushTransform($markT)
    $dc.DrawGeometry((New-Brush $fill), (New-Pen $rim $keyStroke $false), [System.Windows.Media.Geometry]::Parse("F1 $keyPath"))

    $handT = New-Object System.Windows.Media.TransformGroup
    $handT.Children.Add((New-Object System.Windows.Media.TranslateTransform (-$hand.TipX), (-$hand.TipY)))
    $handT.Children.Add((New-Object System.Windows.Media.ScaleTransform $hand.Scale, $hand.Scale))
    $handT.Children.Add((New-Object System.Windows.Media.RotateTransform $hand.Angle))
    $handT.Children.Add((New-Object System.Windows.Media.TranslateTransform $hand.X, $hand.Y))
    $dc.PushTransform($handT)
    $handPen = New-Pen $ink $handStroke $true
    $dc.DrawGeometry((New-Brush '#ffffff'), (New-Pen $ink $handStroke $false), [System.Windows.Media.Geometry]::Parse("F1 $handPath"))
    foreach ($l in $handLines) {
        $dc.DrawLine($handPen, (New-Object System.Windows.Point $l[0], $l[1]), (New-Object System.Windows.Point $l[2], $l[3]))
    }
    $dc.Pop(); $dc.Pop()
    $dc.Close()

    $bmp = New-Object System.Windows.Media.Imaging.RenderTargetBitmap $px, $px, 96, 96, ([System.Windows.Media.PixelFormats]::Pbgra32)
    $bmp.Render($visual)
    $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($bmp))
    $ms = New-Object System.IO.MemoryStream
    $enc.Save($ms)
    return , $ms.ToArray()
}

function Save-Ico([string]$path, [int[]]$sizes, [string]$fill, [string]$rim) {
    # The mark fills the whole icon: a 100-unit square drawn edge to edge.
    $images = foreach ($s in $sizes) { , (New-IconPng $s $fill $rim 0 100) }
    $ms = New-Object System.IO.MemoryStream
    $w = New-Object System.IO.BinaryWriter $ms
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $s = $sizes[$i]; $len = $images[$i].Length
        $dim = if ($s -ge 256) { 0 } else { $s }
        $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
        $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$len); $w.Write([uint32]$offset)
        $offset += $len
    }
    foreach ($img in $images) { $w.Write($img) }
    $w.Flush()
    [System.IO.File]::WriteAllBytes($path, $ms.ToArray())
    Write-Output (Resolve-Path -Relative $path)
}

Push-Location $root
try {
    foreach ($name in $states.Keys) {
        $fill, $rim = $states[$name]
        Save-Ico (Join-Path $assets "tray-$name.ico") @(16, 20, 24, 32, 48, 256) $fill $rim
    }
    $app, $appRim = $appColor
    Save-Ico (Join-Path $assets 'app.ico') @(16, 20, 24, 32, 40, 48, 64, 128, 256) $app $appRim

    # Browser tab: browsers don't crop it, so the mark fills it edge to edge, as in the tray.
    $svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + (Get-MarkSvg $app $appRim 0 100) + '</svg>'
    [System.IO.File]::WriteAllText((Join-Path $web 'icons\icon.svg'), $svg + "`n")
    Write-Output 'web/public/icons/icon.svg'
    # Installed app ("any" purpose): used where nothing crops it (desktop installs, taskbar), so edge to
    # edge like app.ico. Platforms that crop to a circle or squircle take the maskable icon instead.
    foreach ($s in 192, 512) {
        [System.IO.File]::WriteAllBytes((Join-Path $web "icons\icon-$s.png"), (New-IconPng $s $app $appRim 0 100))
        Write-Output "web/public/icons/icon-$s.png"
    }
    # Maskable: full bleed and opaque (the launcher cuts its own shape out of it); the mark within the
    # central safe circle (80 % across), so 56 % wide.
    [System.IO.File]::WriteAllBytes((Join-Path $web 'icons\maskable-512.png'), (New-IconPng 512 $app $appRim 22 56 'full'))
    Write-Output 'web/public/icons/maskable-512.png'
    # iOS rounds the corners itself and shows transparency as black: a full-bleed tile, the mark in the
    # middle 64 % so the rounding never cuts it.
    [System.IO.File]::WriteAllBytes((Join-Path $web 'apple-touch-icon.png'), (New-IconPng 180 $app $appRim 18 64 'full'))
    Write-Output 'web/public/apple-touch-icon.png'
}
finally { Pop-Location }
