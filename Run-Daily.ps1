[CmdletBinding()]
param(
  [string]$OutputDir = ".\output"
)
$ErrorActionPreference = "Stop"
$queries = @(
  "site:linkedin.com/in ESG advisor Vienna",
  "site:linkedin.com/company sustainability consulting Hungary",
  "site:linkedin.com/in private banker wealth"
)
.\tools\Remove-OldOutputs.ps1 -Days 60 -MaxMB 62.5 | Out-Null
.\linkedin_serp_allinone.ps1 -Queries $queries -OutputDir $OutputDir
.\tools\Extract-LinkedInFromOutputs.ps1 -OutputDir $OutputDir -OutBaseName "res_latest_for_sheets"
