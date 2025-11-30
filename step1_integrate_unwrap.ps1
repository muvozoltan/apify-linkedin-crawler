<# step1_integrate_unwrap.ps1
 - Integrálja az Unwrap-Ddg logikát a crawlerbe és a diagnosztikába
 - Biztonsági mentés *.bak
 - Smoke futtatás a végén
#>

[CmdletBinding()]
param(
  [string]$Query = "site:linkedin.com PMÁP"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Mindig az AKTUÁLIS mappában dolgozunk
$base = Get-Location

function Backup-File($p){
  if(Test-Path $p){
    $bak = "$p.$(Get-Date -Format 'yyyyMMdd_HHmmss').bak"
    Copy-Item $p $bak -Force
    Write-Host "🪪 Backup: $bak"
  } else {
    throw "Nem található: $p"
  }
}

# --- Közös blokk: Url-Decode + Unwrap-Ddg (PS7/.NET9 safe) ---
$unwrapBlock = @'
Add-Type -AssemblyName System.Web | Out-Null
function Url-Decode([string]$u){
  if([string]::IsNullOrWhiteSpace($u)){ return $u }
  $d = [System.Web.HttpUtility]::HtmlDecode($u)
  [System.Web.HttpUtility]::UrlDecode($d)
}
function Unwrap-Ddg([string]$u, [Uri]$Base){
  if([string]::IsNullOrWhiteSpace($u)){ return $null }
  # 0) protocol-relative -> https
  if($u.StartsWith('//')){ $u = 'https:' + $u }
  # 1) relatív /l/? uddg=
  if($u -match '^/l/\?'){
    try{
      $root = [System.UriBuilder]::new($Base.Scheme, $Base.Host)
      $root.Path  = '/l/'
      $root.Query = $u.Split('?')[1]
      $qs = [System.Web.HttpUtility]::ParseQueryString($root.Uri.Query)
      $t  = $qs['uddg']; if($t){ return Url-Decode $t }
    }catch{}
  }
  # 2) abszolút duckduckgo host /l/? uddg=
  try{
    $uri = [Uri]$u
    if($uri.Host -match '(?:^|\.)duckduckgo\.com$' -and $uri.AbsolutePath -eq '/l/'){
      $qs = [System.Web.HttpUtility]::ParseQueryString($uri.Query)
      $t  = $qs['uddg']; if($t){ return Url-Decode $t }
    }
  }catch{}
  # 3) abszolutálás + decode
  try{
    $abs = if($Base){ [Uri]::new($Base, $u) } else { [Uri]$u }
    return Url-Decode $abs.AbsoluteUri
  }catch{ return Url-Decode $u }
}
'@

function Patch-OneFile([string]$path){
  Backup-File $path
  $text = Get-Content $path -Raw -Encoding UTF8

  # 1) ha nincs benne Unwrap-Ddg, szúrjuk be a fájl elejére
  if($text -notmatch 'function\s+Unwrap-Ddg'){
    $text = $unwrapBlock + "`r`n" + $text
  }

  # 2) cseréljük le a Normalize-Url függvényt egy vékony wrapperre, ami Unwrap-Ddg-t hív
  $pattern = '(?s)function\s+Normalize-Url\([^\)]*\)\s*\{.*?\}'
  if([System.Text.RegularExpressions.Regex]::IsMatch($text,$pattern)){
    $text = [System.Text.RegularExpressions.Regex]::Replace($text,$pattern,@'
function Normalize-Url([string]$u, [Uri]$Base){
  return Unwrap-Ddg -u $u -Base $Base
}
'@)
  } else {
    # ha nincs is Normalize-Url, illesszük be az elejére
    $text = @'
function Normalize-Url([string]$u, [Uri]$Base){
  return Unwrap-Ddg -u $u -Base $Base
}
'@ + "`r`n" + $text
  }

  # 3) biztos ami biztos: a href-parse hívások Unwrap-Ddg-n fussanak át
  $text = $text -replace 'Normalize-Url\s+-u\s+\$h\s+-Base\s+\$base','Unwrap-Ddg -u $h -Base $base'
  $text = $text -replace 'Normalize-Url\s+\$m\.Groups\[1\]\.Value\s+\$base','Unwrap-Ddg $m.Groups[1].Value $base'

  Set-Content -LiteralPath $path -Value $text -Encoding UTF8
  Write-Host "✅ Patched: $path"
}

# --- Célfájlok ---
$allInOne = Join-Path $base 'linkedin_serp_allinone.ps1'
$diag     = Join-Path $base 'linkedin_serp_diagnostics.ps1'

if(!(Test-Path $allInOne)){ throw "Hiányzik: $allInOne" }
if(!(Test-Path $diag)){ throw "Hiányzik: $diag" }

Patch-OneFile $allInOne
Patch-OneFile $diag

# --- Smoke: futtasd a crawler-t és írasd ki az összegzést ---
Write-Host "`n🚀 Smoke futás (crawler, DDG-lite, unwrap teszt)..." -ForegroundColor Cyan
pwsh -File $allInOne -Query $Query -SmokeTest -VerboseLog

Write-Host "`n✅ Kész. Ha a smoke Found>0, jöhet a teljes futás:" -ForegroundColor Green
Write-Host "   pwsh -File .\linkedin_serp_allinone.ps1 -Query `"$Query`" -Out .\output\res.jsonl -Csv .\output\res.csv -VerboseLog"
