[CmdletBinding()]
param(
  [string]$OutputDir = (Join-Path $PSScriptRoot "..\output"),
  [string]$OutBaseName = "linkedin_urls"
)
$ErrorActionPreference = "Stop"
$re = [regex]"https?://([a-z]+\.)?linkedin\.com/([a-z]+/)?[^\s\""\'\<\>]+"
$urls = New-Object System.Collections.Generic.HashSet[string]

Get-ChildItem $OutputDir -File -Include res_*.jsonl,res_*.csv -ErrorAction SilentlyContinue | ForEach-Object {
  $path = $_.FullName
  if ($_.Extension -eq ".jsonl") {
    Get-Content $path | ForEach-Object {
      $m = $re.Matches($_)
      foreach ($x in $m) { [void]$urls.Add($x.Value) }
    }
  } elseif ($_.Extension -eq ".csv") {
    (Get-Content $path -Raw) -split "`r?`n" | ForEach-Object {
      $m = $re.Matches($_)
      foreach ($x in $m) { [void]$urls.Add($x.Value) }
    }
  }
}

if ($urls.Count -eq 0) { Write-Host "Nem találtam LinkedIn URL-t."; return }

# JSONL kiírás
$jsonl = $urls | ForEach-Object { @{ url = $_ } | ConvertTo-Json -Compress }
$jsonl | Set-Content -Encoding UTF8 (Join-Path $OutputDir "$OutBaseName.jsonl")

# CSV kiírás
"url" | Set-Content -Encoding UTF8 (Join-Path $OutputDir "$OutBaseName.csv")
$urls | ForEach-Object { $_ } | Add-Content -Encoding UTF8 (Join-Path $OutputDir "$OutBaseName.csv")

Write-Host "Kész: $OutBaseName.jsonl + $OutBaseName.csv"
