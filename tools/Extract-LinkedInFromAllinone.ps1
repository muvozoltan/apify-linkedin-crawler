param(
  [string]$OutputDir = ".\output",
  [int]$SinceMinutes = 60,
  [string]$QueryTag = "<from_log>"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not (Test-Path $OutputDir)) { New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null }

$cutoff = (Get-Date).AddMinutes(-1 * $SinceMinutes)

$logs = Get-ChildItem -Path $OutputDir -Filter "allinone_*.log" -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -gt $cutoff } |
        Sort-Object LastWriteTime -Descending

if (-not $logs) {
  Write-Host ("No allinone_*.log in last {0} minutes. Nothing to extract." -f $SinceMinutes)
  exit 0
}

# Regex minták
$rxUrl = 'https?://[^\s"''\)\]]*linkedin\.com/[^\s"''\)\]]*'
$rxTitleLine = 'title\s*[:=]\s*(.+)$'

$rows = @()

foreach ($log in $logs) {
  $content = Get-Content -Path $log.FullName -ErrorAction SilentlyContinue
  if (-not $content) { continue }

  for ($i = 0; $i -lt $content.Count; $i++) {
    $line = $content[$i]

    $urls = ($line -split '\s+') -match $rxUrl
    if (-not $urls) { continue }

    # Cím keresése ugyanabban vagy a következő 2 sorban
    $title = $null
    if ($line -match $rxTitleLine) {
      $title = $Matches[1].Trim()
    } elseif (($i + 1) -lt $content.Count -and $content[$i + 1] -match $rxTitleLine) {
      $title = $Matches[1].Trim()
    } elseif (($i + 2) -lt $content.Count -and $content[$i + 2] -match $rxTitleLine) {
      $title = $Matches[1].Trim()
    }

    foreach ($u in $urls) {
      $trimChars = @('.' , ',' , ';' , ':' , ')' , ']' , '"', "'")
$clean = $u.TrimEnd($trimChars)
      $rows += [PSCustomObject]@{
        query          = $QueryTag
        engine         = $null
        title          = $title
        url            = $clean
        rawUrl         = $clean
        timestamp      = (Get-Date -Format "o")
        sourceHtmlPath = $log.FullName
      }
    }
  }
}

# Egyedisítés URL alapján
if ($rows.Count -gt 0) {
  $rows = $rows | Sort-Object url -Unique
}

$tsOut   = Get-Date -Format "yyyyMMdd_HHmmss"
$outJson = Join-Path $OutputDir ("res_fromlog_{0}.jsonl" -f $tsOut)
$outCsv  = Join-Path $OutputDir ("res_fromlog_{0}.csv"  -f $tsOut)
$outSheet= Join-Path $OutputDir "res_latest_for_sheets.csv"

if ($rows.Count -gt 0) {
  # JSONL
  $rows | ForEach-Object { $_ | ConvertTo-Json -Compress -Depth 6 } | Set-Content -Path $outJson -Encoding UTF8
  # CSV (teljes)
  $rows | Export-Csv -Path $outCsv -NoTypeInformation -Encoding UTF8
  # Sheets-barát minimál CSV
  $rows | Select-Object url, title, query, timestamp | Export-Csv -Path $outSheet -NoTypeInformation -Encoding UTF8

  Write-Host ("WROTE: {0}" -f $outJson)
  Write-Host ("WROTE: {0}" -f $outCsv)
  Write-Host ("WROTE: {0}" -f $outSheet)
} else {
  Write-Host "No LinkedIn URLs found in logs."
}
