<#
Megjegyzés:
Ez a fájl *keretet* ad a futtatáshoz. A tényleges SERP-lekérdezést később
hozzádughatod (pl. Apify Actorral vagy saját scraperrel). Jelenleg minta
kimenetet készít, hogy a pipeline többi része (Extract, takarítás) működjön.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string[]]$Queries,
  [string]$OutputDir = ".\output"
)
$ErrorActionPreference = "Stop"
$ts = Get-Date -Format "yyyyMMdd_HHmmss"
$base = "res_$ts"

$csvPath  = Join-Path $OutputDir "$base.csv"
$jsonlPath= Join-Path $OutputDir "$base.jsonl"

"query,result_url,title" | Set-Content -Encoding UTF8 $csvPath
New-Item -ItemType File -Force -Path $jsonlPath | Out-Null

foreach ($q in $Queries) {
  # --- IDE jön majd a valódi SERP/APIFY hívás ---
  # DEMÓ: gyártunk pár mintasort (köztük LinkedIn linket)
  $fake = @(
    @{ query=$q; url="https://www.linkedin.com/in/example-$($q.Replace(' ','-').ToLower())"; title="LinkedIn profile for $q" },
    @{ query=$q; url="https://www.linkedin.com/company/example-co"; title="Company page $q" },
    @{ query=$q; url="https://example.com/search?q=$([uri]::EscapeDataString($q))"; title="Other result" }
  )
  foreach ($r in $fake) {
    "$($r.query),$($r.url),$($r.title.Replace(',',' '))" | Add-Content -Encoding UTF8 $csvPath
    (@{ query=$r.query; result_url=$r.url; title=$r.title } | ConvertTo-Json -Compress) | Add-Content -Encoding UTF8 $jsonlPath
  }
}
Write-Host "Output:" -ForegroundColor Green
Write-Host "  $csvPath"
Write-Host "  $jsonlPath"
