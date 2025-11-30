[CmdletBinding()]
param(
  [int]$Days = 60,
  [double]$MaxMB = 62.5
)
$ErrorActionPreference = "Stop"
$OutDir = Join-Path $PSScriptRoot "..\output"
$files = Get-ChildItem $OutDir -File -ErrorAction SilentlyContinue
if (-not $files) { Write-Host "Nincs mit törölni."; return }

# 1) Időalapú takarítás
$cut = (Get-Date).AddDays(-$Days)
$old = $files | Where-Object { $_.LastWriteTime -lt $cut }
$old | Remove-Item -Force -ErrorAction SilentlyContinue

# 2) Méretkorlát
function Get-DirMB([string]$p){ ((Get-ChildItem $p -File -Recurse -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum / 1MB) }
$size = Get-DirMB $OutDir
if ($size -gt $MaxMB) {
  $toFree = [math]::Ceiling($size - $MaxMB)
  Write-Host ("Output mappa túl nagy ({0:N1} MB). Törlés cél: -{1:N1} MB" -f $size, $toFree)
  Get-ChildItem $OutDir -File | Sort-Object LastWriteTime | ForEach-Object {
    if (Get-DirMB $OutDir -le $MaxMB) { break }
    Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
  }
} else {
  Write-Host ("Output méret ok: {0:N1} MB (limit {1} MB)" -f $size, $MaxMB)
}
