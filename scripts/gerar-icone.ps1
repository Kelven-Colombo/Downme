# Gera os PNG, a prévia (claro/escuro) e, se pedido, o .ico e os tamanhos web
# de um ícone desenhado como DrawingImage em XAML (ver exemplo-kbench.xaml).
#   powershell -STA -ExecutionPolicy Bypass -File gerar-icone.ps1 -Xaml icone.xaml -Saida pasta [-Ico app.ico] [-Web]
param(
    [Parameter(Mandatory)][string]$Xaml,
    [Parameter(Mandatory)][string]$Saida,
    [string]$Ico,
    [switch]$Web
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

$texto = Get-Content -LiteralPath $Xaml -Raw -Encoding UTF8
# Aceita o DrawingImage solto ou já com x:Key (copiado de um Window.Resources)
if ($texto -notmatch 'xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"') {
    $texto = $texto -replace '<DrawingImage', '<DrawingImage xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"'
}
$texto = $texto -replace '\s+x:Key="[^"]*"', ''
$img = [Windows.Markup.XamlReader]::Parse($texto)
New-Item -ItemType Directory -Path $Saida -Force | Out-Null

function Get-Png([int]$T) {
    $dv = New-Object Windows.Media.DrawingVisual
    $dc = $dv.RenderOpen(); $dc.DrawImage($img, [Windows.Rect]::new(0, 0, $T, $T)); $dc.Close()
    $rtb = New-Object Windows.Media.Imaging.RenderTargetBitmap $T, $T, 96, 96, 'Pbgra32'
    $rtb.Render($dv)
    $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($rtb))
    $ms = New-Object IO.MemoryStream; $enc.Save($ms)
    , $ms.ToArray()
}

$tamanhos = 16, 20, 24, 32, 40, 48, 64, 128, 256
$pngs = @{}
foreach ($t in $tamanhos) { $pngs[$t] = Get-Png $t; [IO.File]::WriteAllBytes((Join-Path $Saida "icone-$t.png"), $pngs[$t]) }

if ($Web) {
    foreach ($par in @(@(32, 'favicon-32.png'), @(180, 'apple-touch-icon.png'), @(192, 'icone-192.png'), @(512, 'icone-512.png'))) {
        [IO.File]::WriteAllBytes((Join-Path $Saida $par[1]), (Get-Png $par[0]))
    }
}

# Prévia: em cima fundo claro, embaixo escuro; 256 → 16 px
$dv = New-Object Windows.Media.DrawingVisual; $dc = $dv.RenderOpen()
$dc.DrawRectangle((New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromRgb(244, 246, 251))), $null, [Windows.Rect]::new(0, 0, 720, 300))
$dc.DrawRectangle((New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromRgb(10, 16, 29))), $null, [Windows.Rect]::new(0, 300, 720, 300))
foreach ($y in 20, 320) { $x = 20; foreach ($t in 256, 128, 64, 48, 32, 24, 16) { $dc.DrawImage($img, [Windows.Rect]::new($x, $y, $t, $t)); $x += $t + 20 } }
$dc.Close()
$rtb = New-Object Windows.Media.Imaging.RenderTargetBitmap 720, 600, 96, 96, 'Pbgra32'; $rtb.Render($dv)
$enc = New-Object Windows.Media.Imaging.PngBitmapEncoder; $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($rtb))
$fs = [IO.File]::Create((Join-Path $Saida 'previa.png')); $enc.Save($fs); $fs.Close()

if ($Ico) {
    $ms = New-Object IO.MemoryStream
    $w = New-Object IO.BinaryWriter $ms
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$tamanhos.Count)
    $off = 6 + 16 * $tamanhos.Count
    foreach ($t in $tamanhos) {
        $b = [byte]($t % 256)
        $w.Write($b); $w.Write($b); $w.Write([byte]0); $w.Write([byte]0)
        $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$t].Length); $w.Write([uint32]$off)
        $off += $pngs[$t].Length
    }
    foreach ($t in $tamanhos) { $w.Write($pngs[$t]) }
    $w.Flush()
    [IO.File]::WriteAllBytes($Ico, $ms.ToArray())
    "ICO: $Ico"
}
"Prévia: $(Join-Path $Saida 'previa.png')"
