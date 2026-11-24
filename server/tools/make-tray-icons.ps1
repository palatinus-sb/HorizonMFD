# Regenerates the tray icons in src/ScDataTunnel.App/Assets: a colored status dot per state,
# packed as multi-size .ico files (16, 20, 24, 32, 48, 256 px; PNG-compressed entries).
# Windows PowerShell 5.1 / System.Drawing.
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\src\ScDataTunnel.App\Assets'
New-Item -ItemType Directory -Force $outDir | Out-Null

$states = @{
    'green' = @('#2ECC71', '#1E8449')
    'amber' = @('#F5B041', '#B9770E')
    'red'   = @('#E74C3C', '#922B21')
}
$sizes = 16, 20, 24, 32, 48, 256

function New-DotPng([int]$size, [string]$fill, [string]$rim) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)
    $pad = [Math]::Max(1, [int]($size * 0.08))
    $d = $size - 2 * $pad - 1
    $rimWidth = [Math]::Max(1, $size / 10)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($fill))), $pad, $pad, $d, $d)
    $g.DrawEllipse((New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml($rim)), $rimWidth), $pad, $pad, $d, $d)
    # Small highlight so the dot reads on both light and dark taskbars.
    $h = [int]($d * 0.35)
    $hl = [System.Drawing.Color]::FromArgb(110, 255, 255, 255)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush $hl), $pad + [int]($d * 0.2), $pad + [int]($d * 0.15), $h, $h)
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    return ,$ms.ToArray()
}

foreach ($name in $states.Keys) {
    $fill, $rim = $states[$name]
    $images = foreach ($s in $sizes) { ,(New-DotPng $s $fill $rim) }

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
    [System.IO.File]::WriteAllBytes((Join-Path $outDir "tray-$name.ico"), $ms.ToArray())
    Write-Output "tray-$name.ico"
}
