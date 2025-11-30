param()
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSCommandPath) | Out-Null
Set-Location ..  # project root

$ts = Get-Date -Format "yyyy-MM-dd_HHmmss"
$logDir = Join-Path (Get-Location) "logs"
$null = New-Item -ItemType Directory -Force -Path $logDir
$logFile = Join-Path $logDir "ps_transcript_$ts.txt"
try { Start-Transcript -Path $logFile -ErrorAction Stop | Out-Null } catch {}

Write-Host ""
Write-Host "=== SAFE MODE SHELL ===" -ForegroundColor Green
Write-Host "Projekt: apify-linkedin" -ForegroundColor Green
Write-Host "Könyvtár: $(Get-Location)" -ForegroundColor Green
Write-Host "PS verzió: $($PSVersionTable.PSVersion)" -ForegroundColor Green
Write-Host "Log: $logFile" -ForegroundColor DarkGray
Write-Host ""
Write-Host "Használat:"
Write-Host "  - .\Run-Daily.ps1           → fix napi keresések"
Write-Host "  - .\Run-FromExcel.ps1       → input\queries.csv / Google Sheets CSV"
Write-Host "  - .\tools\Extract-LinkedInFromOutputs.ps1"
Write-Host "  - .\tools\Remove-OldOutputs.ps1"
Write-Host ""
