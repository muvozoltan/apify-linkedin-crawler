<# 
step1_probe_unwrap_and_list.ps1
Cél: a legutóbbi DDG probe HTML-ből minden LinkedIn link kibontása (DDG /l/?uddg= wrapper minden variánsára).
Ez NEM módosítja a crawler fájlokat — csak bizonyít és listáz.

Használat:
  pwsh -File .\step1_probe_unwrap_and_list.ps1
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web | Out-Null

function Url-Decode([string]$u){
  if([string]::IsNullOrWhiteSpace($u)){ return $u }
  $d = [System.Web.HttpUtility]::HtmlDecode($u)
  return [System.Web.HttpUtility]::UrlDecode($d)
}

function Canonicalize-LinkedIn([string]$u){
  try{ $uri = [Uri]$u }catch{ return $u }
  $qb = [System.Web.HttpUtility]::ParseQueryString($uri.Query)
  'utm_source','utm_medium','utm_campaign','utm_term','utm_content','trk','originalSubdomain','refId','trackingId','sid','gi','li' | ForEach-Object {
    if($qb[$_]){ $qb.Remove($_) }
  }
  $ub = [System.UriBuilder]$uri
  $ub.Query = ($qb.Count -gt 0) ? $qb.ToString() : ''
  $ub.Uri.AbsoluteUri
}

function Is-LinkedIn([string]$u){
  return [System.Text.RegularExpressions.Regex]::IsMatch($u,'(?i)^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*linkedin\.com(?:%2[fF]|/).+')
}

# >>>> ÚJ: DDG wrapper minden variánsának feloldása
function Unwrap-Ddg([string]$u, [Uri]$Base){
  if([string]::IsNullOrWhiteSpace($u)){ return $null }

  # 0) protocol-relative -> teljes
  if($u.StartsWith('//')){ $u = 'https:' + $u }

  # 1) relatív /l/? (DDG lite/html hoston)
  if($u -match '^/l/\?'){
    try{
      $root = [System.UriBuilder]::new($Base.Scheme, $Base.Host)
      $root.Path  = '/l/'
      $root.Query = $u.Split('?')[1]
      $qs = [System.Web.HttpUtility]::ParseQueryString($root.Uri.Query)
      $t = $qs['uddg']; if($t){ return Url-Decode($t) }
    }catch{}
  }

  # 2) abszolút DDG /l/? (duckduckgo.com, lite.duckduckgo.com, html.duckduckgo.com)
  try{
    $uri = [Uri]$u
    if($uri.Host -match '(?:^|\.)duckduckgo\.com$' -and $uri.AbsolutePath -eq '/l/'){
      $qs = [System.Web.HttpUtility]::ParseQueryString($uri.Query)
      $t = $qs['uddg']; if($t){ return Url-Decode($t) }
    }
  }catch{}

  # 3) egyéb relatív -> abszolutálás + decode
  try{
    $abs = if($Base){ [Uri]::new($Base, $u) } else { [Uri]$u }
    return Url-Decode($abs.AbsoluteUri)
  }catch{
    return Url-Decode($u)
  }
}

# --- Legutóbbi DDG probe megtalálása
$probeRoot = Get-ChildItem .\output -Directory -ErrorAction SilentlyContinue |
  Where-Object Name -like 'probe_*' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1

if(-not $probeRoot){ Write-Host "Nincs probe_* mappa az output alatt." -ForegroundColor Yellow; exit 2 }

$probeFile = Get-ChildItem $probeRoot.FullName -Filter 'probe_ddg-lite_*.html' -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1

if(-not $probeFile){ Write-Host "Nincs DDG-lite probe HTML a(z) $($probeRoot.FullName) alatt." -ForegroundColor Yellow; exit 2 }

Write-Host "🔎 Probe: $($probeFile.FullName)" -ForegroundColor Cyan

# --- Hivatkozások kinyerése + feloldás
$rxHref = [System.Text.RegularExpressions.Regex]::new('<a\s+[^>]*href\s*=\s*"([^"]+)"',[System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
$html   = Get-Content $probeFile.FullName -Raw -Encoding UTF8
$base   = [Uri]'https://lite.duckduckgo.com/lite/'

$matches = $rxHref.Matches($html)
$hrefs   = @($matches | ForEach-Object { $_.Groups[1].Value })

$urls = foreach($h in $hrefs){ Unwrap-Ddg -u $h -Base $base }

# --- LinkedIn szűrés + kanonizálás
$li = foreach($u in $urls){
  if(Is-LinkedIn $u){ Canonicalize-LinkedIn $u }
}
$uniq = $li | Where-Object { $_ } | Select-Object -Unique

# --- Eredmény
Write-Host "`n=== EREDMÉNY ===" -ForegroundColor Green
"{0,-26} {1}" -f "Talált HREF-ek:", $hrefs.Count
"{0,-26} {1}" -f "LinkedIn URL-ek (uniq):", ($uniq | Measure-Object).Count

if($uniq){
  Write-Host "`n--- LinkedIn URL-ek ---"
  $uniq | ForEach-Object { $_ }
  $outFile = ".\output\step1_unwrap_linkedin_$(Get-Date -Format 'yyyyMMdd_HHmmss').txt"
  $uniq | Set-Content -LiteralPath $outFile -Encoding UTF8
  Write-Host "`n💾 Mentve: $outFile" -ForegroundColor Yellow
}else{
  Write-Host "`n⚠️ Még mindig 0 LinkedIn URL — nézzük meg a következő lépésben a crawler patch-et." -ForegroundColor Yellow
}
