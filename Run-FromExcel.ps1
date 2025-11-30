[CmdletBinding()]
param(
  [string]$InputPath = ".\input\queries.csv",
  [string]$OutputDir = ".\output"
)
$ErrorActionPreference = "Stop"

function Get-QueriesFromCsv([string]$p){
  if (-not (Test-Path $p)) { throw "Nem találom: $p" }
  $rows = Import-Csv -Path $p
  if (-not $rows) { throw "Üres CSV: $p" }
  # vár: oszlop neve: query
  $qs = $rows | ForEach-Object { $_.query } | Where-Object { $_ -and $_.Trim() -ne "" } | Select-Object -Unique
  if (-not $qs) { throw "A CSV-ben nincs 'query' oszlop tartalom." }
  return ,$qs
}

# támogatjuk: ha InputPath egy https://… CSV URL (pl. Google Sheets export)
if ($InputPath -match '^https?://') {
  $tmp = Join-Path $env:TEMP ("queries_" + [guid]::NewGuid().ToString() + ".csv")
  Write-Host "Letöltés: $InputPath → $tmp"
  Invoke-WebRequest -Uri $InputPath -OutFile $tmp -UseBasicParsing
  $queries = Get-QueriesFromCsv $tmp
} else {
  $queries = Get-QueriesFromCsv $InputPath
}

.\tools\Remove-OldOutputs.ps1 -Days 60 -MaxMB 62.5 | Out-Null
.\linkedin_serp_allinone.ps1 -Queries $queries -OutputDir $OutputDir
.\tools\Extract-LinkedInFromOutputs.ps1 -OutputDir $OutputDir -OutBaseName "res_latest_for_sheets"

Write-Host "Kész. Output mappa: $OutputDir"
