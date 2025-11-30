<#
bootstrap_linkedin_serp.ps1 — létrehozza a két szükséges fájlt (crawler + diagnostics),
majd opcionálisan lefuttatja őket.
#>

param(
  [string]$Query = "site:linkedin.com PMÁP",
  [switch]$RunDiagnostics
)

# --- Alapmappa beállítás ---
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $base

Write-Host "🧩 Fájlok létrehozása a mappában: $base"

# --- linkedin_serp_allinone.ps1 ---
$allInOne = @"
Write-Host 'Running linkedin_serp_allinone.ps1 (demo)...'
Write-Host 'Ez itt csak egy placeholder verzió — működő kódot a következő lépésben írunk bele.'
"@
Set-Content -Path "$base\linkedin_serp_allinone.ps1" -Value $allInOne -Encoding UTF8

# --- linkedin_serp_diagnostics.ps1 ---
$diag = @"
Write-Host 'Running linkedin_serp_diagnostics.ps1 (demo)...'
Write-Host 'Ez itt csak egy placeholder verzió — működő kódot a következő lépésben írunk bele.'
"@
Set-Content -Path "$base\linkedin_serp_diagnostics.ps1" -Value $diag -Encoding UTF8

Write-Host "✅ Fájlok létrehozva:"
Get-ChildItem -Path $base -Filter "linkedin_serp_*.ps1" | Select Name, Length | Format-Table -AutoSize

if ($RunDiagnostics) {
    Write-Host "`n🚀 Diagnosztika futtatása..."
    pwsh -File "$base\linkedin_serp_diagnostics.ps1"
}
else {
    Write-Host "`n📘 Készen áll a két PS fájl. Futtathatod kézzel így:"
    Write-Host "   pwsh -File .\linkedin_serp_diagnostics.ps1"
    Write-Host "   pwsh -File .\linkedin_serp_allinone.ps1 -Query 'site:linkedin.com PMÁP'"
}
