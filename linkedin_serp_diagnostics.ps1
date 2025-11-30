[CmdletBinding()]
param(
  [string]$Query = 'site:linkedin.com PMÁP',
  [string]$QueryFile,
  [string]$OutputDir = './output',
  [string]$Webhook = '',
  [string]$ProbeGlob = '',
  [int]$Retry = 1,
  [int]$DelayMs = 300
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if(!(Test-Path $OutputDir)){ New-Item -ItemType Directory -Path $OutputDir | Out-Null }
$ts = Get-Date -Format 'yyyyMMdd_HHmmss'
$diagDir = Join-Path $OutputDir ("diag_"+$ts)
New-Item -ItemType Directory -Path $diagDir | Out-Null
$logPath = Join-Path $diagDir 'diagnostics.log'
function Log([string]$m,[string]$lvl='INFO'){ $line="[$(Get-Date -Format o)] [$lvl] $m"; Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8; Write-Host $line }

# Helpers
Add-Type -AssemblyName System.Web | Out-Null

function Url-Decode([string]$u){
  if([string]::IsNullOrWhiteSpace($u)){ return $u }
  $d = [System.Web.HttpUtility]::HtmlDecode($u)
  [System.Web.HttpUtility]::UrlDecode($d)
}

function Canonicalize-LinkedIn([string]$u){
  if([string]::IsNullOrWhiteSpace($u)){ return $null }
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
  if([string]::IsNullOrWhiteSpace($u)){ return $false }
  [System.Text.RegularExpressions.Regex]::IsMatch($u,'(?i)^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*linkedin\.com(?:%2[fF]|/).+')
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
    Url-Decode $abs.AbsoluteUri
  }catch{
    Url-Decode $u
  }
}

function Normalize-Url([string]$u, [Uri]$Base){
  Unwrap-Ddg -u $u -Base $Base
}

function Parse-Links-FromHtml([string]$html,[Uri]$base){
  $rx = [System.Text.RegularExpressions.Regex]::new('<a\s+[^>]*href\s*=\s*"([^"]+)"',[System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
  $matches = $rx.Matches($html)
  foreach($m in $matches){ Normalize-Url $m.Groups[1].Value $base }
}

function Save-Artifact([string]$name,[string]$content,[string]$ext){
  $p=Join-Path $diagDir ($name+"."+ $ext)
  Set-Content -LiteralPath $p -Value $content -Encoding UTF8
  Log "Artefakt mentve: $p" 'DBG'
  $p
}

function Http-Get([string]$url,[hashtable]$headers,[int]$retry=0){
  for($i=0;$i -le $retry;$i++){
    try{ return Invoke-WebRequest -Uri $url -Headers $headers -MaximumRedirection 5 -TimeoutSec 30 }
    catch{ if($i -lt $retry){ Start-Sleep -Milliseconds ([Math]::Min(4000,($i+1)*600)) } else { throw } }
  }
}

function Fetch-DDG([string]$q){
  $enc=[System.Web.HttpUtility]::UrlEncode($q)
  $urls=@("https://lite.duckduckgo.com/lite/?q=$enc","https://html.duckduckgo.com/html/?q=$enc")
  foreach($u in $urls){
    Log "GET $u" 'DBG'
    try{
      $r=Http-Get -url $u -headers @{ 'User-Agent'='Mozilla/5.0 (Windows NT 10.0; Win64; x64) Diag/1.3' } -retry $Retry
      if($r.StatusCode -ge 200 -and $r.StatusCode -lt 300){ return [pscustomobject]@{ Url=$u; Html=$r.Content } }
    }catch{ Log "DDG hiba: $($_.Exception.Message)" 'WARN' }
  }
  throw "DDG nem elérhető"
}

function Fetch-Serper([string]$q){
  $key=$env:SERPER_API_KEY; if(-not $key){ throw "SERPER_API_KEY nincs beállítva" }
  $body=@{ q=$q; location='Hungary'; num=10 } | ConvertTo-Json -Depth 3
  Invoke-RestMethod -Method Post -Uri 'https://google.serper.dev/search' -Headers @{ 'X-API-KEY'=$key; 'Content-Type'='application/json' } -Body $body
}

Log "KÖRNYEZET ELLENŐRZÉS"
$envInfo=[ordered]@{
  PwshVersion=$PSVersionTable.PSVersion.ToString()
  ExecutionPolicy_CurrentUser=(Get-ExecutionPolicy -Scope CurrentUser)
  TLS=[System.Net.ServicePointManager]::SecurityProtocol.ToString()
}
Save-Artifact -name 'env_info' -content (($envInfo|ConvertTo-Json -Depth 4)) -ext 'json' | Out-Null

Log "DDG LITE LETÖLTÉS + ELEMZÉS"
$queries=@(); if($Query){$queries+=$Query}; if($QueryFile){ if(Test-Path $QueryFile){ $queries += (Get-Content $QueryFile | Where-Object { $_ -and $_.Trim() -ne '' }) } }
if($queries.Count -eq 0){ $queries=@('site:linkedin.com PMÁP') }
$ddgSummary=@()
foreach($q in $queries){
  try{
    $res=Fetch-DDG $q
    $probe=Save-Artifact -name ("ddg_probe_"+([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($q)) -replace '[^A-Za-z0-9]','')) -content $res.Html -ext 'html'
    $hrefs=Parse-Links-FromHtml $res.Html ([Uri]$res.Url)
    $decoded=$hrefs | ForEach-Object { Url-Decode $_ }
    $li=$decoded | Where-Object { Is-LinkedIn $_ }
    $liCanon=$li | ForEach-Object { Canonicalize-LinkedIn $_ } | Select-Object -Unique
    $ddgSummary += [pscustomobject]@{ Query=$q; HrefCount=$hrefs.Count; LinkedInRaw=$li.Count; LinkedInCanon=$liCanon.Count; Probe=$probe }
    Start-Sleep -Milliseconds $DelayMs
  }catch{ Log "DDG hiba [$q]: $($_.Exception.Message)" 'ERROR' }
}
Save-Artifact -name 'ddg_summary' -content (($ddgSummary|ConvertTo-Json -Depth 5)) -ext 'json' | Out-Null

if($env:SERPER_API_KEY){
  Log "SERPER TESZT"
  $serpSummary=@()
  foreach($q in $queries){
    try{
      $json=Fetch-Serper $q
      $probeJson=($json|ConvertTo-Json -Depth 8)
      $probe=Save-Artifact -name ("serper_probe_"+([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($q)) -replace '[^A-Za-z0-9]','')) -content $probeJson -ext 'json'
      $links=@(); if($json.organic){ $links += ($json.organic|%{$_.link}) }; if($json.news){ $links += ($json.news|%{$_.link}) }; if($json.top_stories){ $links += ($json.top_stories|%{$_.link}) }
      $decoded=$links | ForEach-Object { Url-Decode $_ }
      $li=$decoded | Where-Object { Is-LinkedIn $_ }
      $liCanon=$li | ForEach-Object { Canonicalize-LinkedIn $_ } | Select-Object -Unique
      $serpSummary += [pscustomobject]@{ Query=$q; Links=$links.Count; LinkedInRaw=$li.Count; LinkedInCanon=$liCanon.Count; Probe=$probe }
      Start-Sleep -Milliseconds $DelayMs
    }catch{ Log "Serper hiba [$q]: $($_.Exception.Message)" 'ERROR' }
  }
  Save-Artifact -name 'serper_summary' -content (($serpSummary|ConvertTo-Json -Depth 6)) -ext 'json' | Out-Null
}else{
  Log 'SERPER kihagyva (SERPER_API_KEY nincs beállítva vagy nem érvényes)' 'WARN'
}

Log 'DIAG KÉSZ.' 'INFO'
