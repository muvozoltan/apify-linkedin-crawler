[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSCommandPath) | Out-Null
Set-Location ..  # projekt gyökér

# Apify INPUT JSON olvasása (kv store default /INPUT.json)
$inputJsonPath = "$env:APIFY_LOCAL_STORAGE_DIR\key_value_stores\default\INPUT.json"
if (-not (Test-Path $inputJsonPath)) {
  Write-Host "Nincs INPUT.json, futtatás alapértelmezett CSV-vel (input\queries.csv)"
  .\Run-FromExcel.ps1 -InputPath ".\input\queries.csv" -OutputDir ".\output"
} else {
  $inp = Get-Content $inputJsonPath | ConvertFrom-Json
  if ($inp.queriesCsvUrl) {
    .\Run-FromExcel.ps1 -InputPath $inp.queriesCsvUrl -OutputDir ".\output"
  } else {
    .\Run-FromExcel.ps1 -InputPath ".\input\queries.csv" -OutputDir ".\output"
  }
}

# KV store-ba feltöltjük a friss CSV-t
$kv = "$env:APIFY_LOCAL_STORAGE_DIR\key_value_stores\default"
New-Item -ItemType Directory -Force -Path $kv | Out-Null
$src = ".\output\res_latest_for_sheets.csv"
if (Test-Path $src) {
  Copy-Item $src (Join-Path $kv "res_latest_for_sheets.csv") -Force
  Write-Host "KV store: res_latest_for_sheets.csv feltöltve."
} else {
  Write-Host "Figyelem: nincs res_latest_for_sheets.csv"
}
