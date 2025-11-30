<#
fix_ps7_regex_and_serper.ps1
- PS7/.NET9 kompatibilis regex: minden .Matches hívás explicit Regex osztállyal
- Serper 403: nem állítjuk, csak jelzünk; DDG Lite marad az alap
Használat:
  pwsh -File .\fix_ps7_regex_and_serper.ps1 -RunDiagnostics -RunCrawler -Query "site:linkedin.com PMÁP"
#>

[CmdletBinding()]
param(
  [switch]$RunDiagnostics,
  [switch]$RunCrawler,
  [string]$Query = "site:linkedin.com PMÁP",
  [string]$QueryFile = "",
  [ValidateSet('ddg-lite','serper')][string[]]$Engines = @('ddg-lite'),
  [string]$Out = "",
  [string]$Csv = "",
  [string]$Webhook = "",
  [switch]$VerboseLog,
  [switch]$SmokeTest
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $base

# --------- Írjuk felül a crawler szkriptet (PS7-safe regex) ---------
$allInOnePath = Join-Path $base 'linkedin_serp_allinone.ps1'
$allInOne = @'
[CmdletBinding()]
param(
  [string]$Query,
  [string]$QueryFile,
  [ValidateSet('ddg-lite','serper')][string[]]$Engines = @('ddg-lite'),
  [string]$UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) PowerShell-LinkedIn-SERP/2.1',
  [string]$Out = '',
  [string]$Csv = '',
  [string]$Webhook = '',
  [string]$OutputDir = './output',
  [int]$Retry = 2,
  [int]$DelayMs = 500,
  [switch]$VerboseLog,
  [switch]$SmokeTest
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
if(!(Test-Path $OutputDir)){ New-Item -ItemType Directory -Path $OutputDir | Out-Null }
$ts = Get-Date -Format 'yyyyMMdd_HHmmss'
$logPath  = Join-Path $OutputDir "allinone_$ts.log"
$probeDir = Join-Path $OutputDir "probe_$ts"
New-Item -ItemType Directory -Path $probeDir | Out-Null
function Log([string]$m,[string]$lvl='INFO'){ $line="[$(Get-Date -Format o)] [$lvl] $m"; Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8; if($VerboseLog){Write-Host $line} }
Add-Type -AssemblyName System.Web | Out-Null
function Ensure-Dir([string]$p){ $d=Split-Path -Parent $p; if($d -and -not (Test-Path $d)){ New-Item -ItemType Directory -Path $d | Out-Null } }
function Url-Decode([string]$u){ if([string]::IsNullOrWhiteSpace($u)){ return $u }; $d=[System.Web.HttpUtility]::HtmlDecode($u); [System.Web.HttpUtility]::UrlDecode($d) }
function Canonicalize-LinkedIn([string]$u){ if([string]::IsNullOrWhiteSpace($u)){ return $null }; try{$uri=[Uri]$u}catch{return $u}; $qb=[System.Web.HttpUtility]::ParseQueryString($uri.Query); 'utm_source','utm_medium','utm_campaign','utm_term','utm_content','trk','originalSubdomain','refId','trackingId','sid','gi','li' | ForEach-Object { if($qb[$_]){ $qb.Remove($_) } }; $ub=[System.UriBuilder]$uri; $ub.Query=($qb.Count -gt 0)?$qb.ToString():''; $ub.Uri.AbsoluteUri }
function Is-LinkedIn([string]$u){ if([string]::IsNullOrWhiteSpace($u)){ return $false }; [bool]([System.Text.RegularExpressions.Regex]::IsMatch($u,'(?i)^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*linkedin\.com(?:%2[fF]|/).+')) }
function Normalize-Url([string]$u,[Uri]$Base){
  if([string]::IsNullOrWhiteSpace($u)){ return $null }
  if($u -match '^/l/\?'){
    try{
      $root=[System.UriBuilder]::new($Base.Scheme,$Base.Host); $root.Path='/l/'; $root.Query=$u.Split('?')[1]
      $qs=[System.Web.HttpUtility]::ParseQueryString($root.Uri.Query)
      $t=$qs['uddg']; if($t){ return Url-Decode $t }
    }catch{}
  }
  try{$abs=[System.Uri]::new($Base,$u)}catch{$abs=$null}
  $v=if($abs){$abs.AbsoluteUri}else{$u}
  Url-Decode $v
}
function Parse-Links-FromHtml([string]$html,[Uri]$base){
  $rx = [System.Text.RegularExpressions.Regex]::new('<a\s+[^>]*href\s*=\s*"([^"]+)"',[System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
  $matches = $rx.Matches($html)
  foreach($m in $matches){ Normalize-Url $m.Groups[1].Value $base }
}
function Http-Get([string]$url,[hashtable]$headers,[int]$retry=0){
  for($i=0;$i -le $retry;$i++){
    try{ return Invoke-WebRequest -Uri $url -Headers $headers -MaximumRedirection 5 -TimeoutSec 30 }
    catch{ if($i -lt $retry){ Start-Sleep -Milliseconds ([Math]::Min(5000,($i+1)*800)) } else { throw } }
  }
}
function Fetch-DDGLite([string]$q){
  $enc=[System.Web.HttpUtility]::UrlEncode($q)
  $urls=@("https://lite.duckduckgo.com/lite/?q=$enc","https://html.duckduckgo.com/html/?q=$enc")
  foreach($u in $urls){
    Log "GET $u" 'DBG'
    try{
      $r=Http-Get -url $u -headers @{ 'User-Agent'=$UserAgent } -retry $Retry
      if($r.StatusCode -ge 200 -and $r.StatusCode -lt 300){ return [pscustomobject]@{ Source=$u; Base=[Uri]$u; Html=$r.Content } }
    }catch{ Log "DDG hiba: $($_.Exception.Message)" 'WARN' }
  }
  throw "DDG Lite/HTML nem elérhető."
}
function Fetch-Serper([string]$q){
  $key=$env:SERPER_API_KEY; if(-not $key){ throw "SERPER_API_KEY nincs beállítva." }
  $body=@{ q=$q; location='Hungary'; num=10 } | ConvertTo-Json -Depth 3
  $r=Invoke-RestMethod -Method Post -Uri 'https://google.serper.dev/search' -Headers @{ 'X-API-KEY'=$key; 'Content-Type'='application/json'; 'User-Agent'=$UserAgent } -Body $body
  $links=@(); if($r.organic){ $links += ($r.organic | ForEach-Object { $_.link }) }; if($r.news){ $links += ($r.news | ForEach-Object { $_.link }) }; if($r.top_stories){ $links += ($r.top_stories | ForEach-Object { $_.link }) }
  [pscustomobject]@{ Json=$r; Links=$links }
}
function Save-Probe([string]$engine,[string]$q,[string]$content){
  $safe=($q -replace '[^\p{L}0-9_-]+','_').Trim('_')
  $name="${engine}_${safe}_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
  $ext=($engine -eq 'serper')?'json':'html'
  $p=Join-Path $probeDir ("probe_${name}."+$ext)
  Set-Content -LiteralPath $p -Value $content -Encoding UTF8
  Log "Probe mentve: $p" 'DBG'
}
function Emit-Result([string]$engine,[string]$q,[string]$url){
  $obj=[ordered]@{ engine=$engine; query=$q; url=$url; ts=(Get-Date).ToString('o') }
  if(-not $SmokeTest){ $url }
  if($Out){ Ensure-Dir $Out; ($obj|ConvertTo-Json -Compress)|Add-Content -LiteralPath $Out -Encoding UTF8 }
  if($Csv){ Ensure-Dir $Csv; [pscustomobject]$obj | Export-Csv -Path $Csv -Append:(Test-Path $Csv) -NoTypeInformation -Encoding UTF8 }
  if($Webhook){ try{ Invoke-RestMethod -Method Post -Uri $Webhook -Headers @{ 'Content-Type'='application/json' } -Body (($obj|ConvertTo-Json -Compress)) | Out-Null }catch{ Log "Webhook hiba: $($_.Exception.Message)" 'WARN' } }
}
function Engine-Run([string]$engine,[string]$q){
  Log "Engine=$engine Query='$q'" 'INFO'
  $urls=@()
  if($engine -eq 'ddg-lite'){
    $res=Fetch-DDGLite -q $q
    Save-Probe -engine $engine -q $q -content $res.Html
    $all=Parse-Links-FromHtml -html $res.Html -base $res.Base
    $urls = $all | Where-Object { $_ }
  } elseif($engine -eq 'serper'){
    $res=Fetch-Serper -q $q
    Save-Probe -engine $engine -q $q -content (($res.Json|ConvertTo-Json -Depth 8))
    $urls = $res.Links | Where-Object { $_ }
  } else { throw "Ismeretlen engine: $engine" }
  $li = foreach($u in $urls){ $u2=Url-Decode $u; if(Is-LinkedIn $u2){ Canonicalize-LinkedIn $u2 } }
  $uniq = $li | Where-Object { $_ } | Select-Object -Unique
  if(!$uniq -or $uniq.Count -eq 0){ Log "NINCS LinkedIn találat" 'WARN' }
  foreach($u in $uniq){ Emit-Result -engine $engine -q $q -url $u }
  Start-Sleep -Milliseconds $DelayMs
  [pscustomobject]@{ Count = ($uniq | Measure-Object).Count }
}
$queries=@(); if($Query){ $queries += $Query }; if($QueryFile){ if(Test-Path $QueryFile){ $queries += (Get-Content $QueryFile | Where-Object { $_ -and $_.Trim() -ne '' }) } else { throw "QueryFile nem található: $QueryFile" } }
if($queries.Count -eq 0){ throw "Nincs Query megadva. Használd a -Query vagy -QueryFile paramétert." }
if($Out){ Ensure-Dir $Out; if(Test-Path $Out){ Remove-Item $Out -Force } }
if($Csv){ Ensure-Dir $Csv; if(Test-Path $Csv){ Remove-Item $Csv -Force } }
Log "Futás indul. Engines=[$($Engines -join ',')] Queries=$($queries.Count) SmokeTest=$SmokeTest" 'INFO'
$summary=@()
foreach($q in $queries){
  foreach($e in $Engines){
    try{ $res=Engine-Run -engine $e -q $q; $summary += [pscustomobject]@{ Engine=$e; Query=$q; Found=$res.Count } }
    catch{ Log "Engine hiba ($e): $($_.Exception.Message)" 'ERROR'; $summary += [pscustomobject]@{ Engine=$e; Query=$q; Found=0 } }
  }
}
Log 'Kész.' 'INFO'
if($SmokeTest){ Write-Host "`n=== SMOKE TEST ÖSSZEFOGLALÓ ==="; $summary | Sort-Object Engine, Query | Format-Table -AutoSize }
'@
Set-Content -LiteralPath $allInOnePath -Value $allInOne -Encoding UTF8
Write-Host "✅ Crawler frissítve: $allInOnePath"

# --------- Írjuk felül a diagnosztikai szkriptet (PS7-safe regex) ---------
$diagPath = Join-Path $base 'linkedin_serp_diagnostics.ps1'
$diag = @'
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
$diagDir = Join-Path $OutputDir "diag_$ts"
New-Item -ItemType Directory -Path $diagDir | Out-Null
$logPath = Join-Path $diagDir 'diagnostics.log'
function Log([string]$m,[string]$lvl='INFO'){ $line="[$(Get-Date -Format o)] [$lvl] $m"; Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8; Write-Host $line }
Add-Type -AssemblyName System.Web | Out-Null
function Url-Decode([string]$u){ if([string]::IsNullOrWhiteSpace($u)){ return $u }; $d=[System.Web.HttpUtility]::HtmlDecode($u); [System.Web.HttpUtility]::UrlDecode($d) }
function Canonicalize-LinkedIn([string]$u){ if([string]::IsNullOrWhiteSpace($u)){ return $null }; try{$uri=[Uri]$u}catch{return $u}; $qb=[System.Web.HttpUtility]::ParseQueryString($uri.Query); 'utm_source','utm_medium','utm_campaign','utm_term','utm_content','trk','originalSubdomain','refId','trackingId','sid','gi','li' | ForEach-Object { if($qb[$_]){ $qb.Remove($_) } }; $ub=[System.UriBuilder]$uri; $ub.Query=($qb.Count -gt 0)?$qb.ToString():''; $ub.Uri.AbsoluteUri }
function Is-LinkedIn([string]$u){ if([string]::IsNullOrWhiteSpace($u)){ return $false }; [bool]([System.Text.RegularExpressions.Regex]::IsMatch($u,'(?i)^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*linkedin\.com(?:%2[fF]|/).+')) }
function Parse-Links-FromHtml([string]$html){
  $rx=[System.Text.RegularExpressions.Regex]::new('<a\s+[^>]*href\s*=\s*"([^"]+)"',[System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
  $matches = $rx.Matches($html)
  @($matches | ForEach-Object { $_.Groups[1].Value })
}
function Save-Artifact([string]$name,[string]$content,[string]$ext){ $p=Join-Path $diagDir ("${name}."+$ext); Set-Content -LiteralPath $p -Value $content -Encoding UTF8; Log "Artefakt mentve: $p" 'DBG'; $p }
function Test-Connectivity([string]$host){
  $r=[ordered]@{ Host=$host; DnsResolved=$false; Tcp443=$false; Error='' }
  try{ $ips=[System.Net.Dns]::GetHostAddresses($host); if($ips.Count -gt 0){ $r.DnsResolved=$true } }catch{ $r.Error=$_.Exception.Message }
  try{ Test-NetConnection -ComputerName $host -Port 443 -WarningAction SilentlyContinue | Out-Null; $r.Tcp443=$true }catch{ $r.Error=$_.Exception.Message }
  [pscustomobject]$r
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
      $r=Http-Get -url $u -headers @{ 'User-Agent'='Mozilla/5.0 (Windows NT 10.0; Win64; x64) Diag/1.1' } -retry $Retry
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
$envInfo=[ordered]@{ PwshVersion=$PSVersionTable.PSVersion.ToString(); DotNet=[System.Environment]::Version.ToString(); Os=[System.Environment]::OSVersion.VersionString; ExecutionPolicy_CurrentUser=(Get-ExecutionPolicy -Scope CurrentUser); ExecutionPolicy_Process=(Get-ExecutionPolicy -Scope Process); TLS=[System.Net.ServicePointManager]::SecurityProtocol.ToString(); HTTP_PROXY=$env:HTTP_PROXY; HTTPS_PROXY=$env:HTTPS_PROXY }
$envInfo.GetEnumerator() | ForEach-Object { Log ("{0} = {1}" -f $_.Key,$_.Value) 'DBG' }
Save-Artifact -name 'env_info' -content (($envInfo|ConvertTo-Json -Depth 4)) -ext 'json' | Out-Null
Log "I/O TESZTEK"; try{ Save-Artifact -name 'write_test' -content 'ok' -ext 'txt' | Out-Null; Log 'I/O írás OK' }catch{ Log "I/O hiba: $($_.Exception.Message)" 'ERROR' }
Log "HÁLÓZATI TESZTEK"
$hosts=@('lite.duckduckgo.com','html.duckduckgo.com','google.serper.dev')
$net=@(); foreach($h in $hosts){ $net += (Test-Connectivity $h) }
$null = Save-Artifact -name 'net_summary' -content (($net|ConvertTo-Json -Depth 4)) -ext 'json'
Log "REGEX/NORMALIZÁLÁS TESZTEK"
$cases=@('https://www.linkedin.com/posts/valaki_123','http://linkedin.com/in/teszt','https://www.linkedin.com/feed/update/urn:li:activity:123','https%3A%2F%2Fwww.linkedin.com%2Fposts%2Fencoded','https://example.com/not-linkedin','https://www.linkedin.com/company/xyz/?utm_source=test&trk=abc')
$unit=@(); foreach($c in $cases){ $dec=Url-Decode $c; $is=Is-LinkedIn $dec; $canon=if($is){ Canonicalize-LinkedIn $dec } else { '' }; $unit += [pscustomobject]@{ Input=$c; Decoded=$dec; IsLinkedIn=$is; Canon=$canon } }
$null = Save-Artifact -name 'unit_regex' -content (($unit|ConvertTo-Json -Depth 5)) -ext 'json'
Log "DDG LITE LETÖLTÉS + ELEMZÉS"
$queries=@(); if($Query){$queries+=$Query}; if($QueryFile){ if(Test-Path $QueryFile){ $queries += (Get-Content $QueryFile | Where-Object { $_ -and $_.Trim() -ne '' }) } }
if($queries.Count -eq 0){ $queries=@('site:linkedin.com PMÁP') }
$ddgSummary=@()
foreach($q in $queries){
  try{
    $res=Fetch-DDG $q
    $probe=Save-Artifact -name ("ddg_probe_"+([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($q)) -replace '[^A-Za-z0-9]','')) -content $res.Html -ext 'html'
    $rx = [System.Text.RegularExpressions.Regex]::new('<a\s+[^>]*href\s*=\s*"([^"]+)"',[System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    $hrefMatches = $rx.Matches($res.Html)
    $hrefs = @($hrefMatches | ForEach-Object { $_.Groups[1].Value })
    $decoded=$hrefs | ForEach-Object { Url-Decode $_ }
    $li=$decoded | Where-Object { Is-LinkedIn $_ }
    $liCanon=$li | ForEach-Object { Canonicalize-LinkedIn $_ } | Select-Object -Unique
    $ddgSummary += [pscustomobject]@{ Query=$q; HrefCount=$hrefs.Count; LinkedInRaw=$li.Count; LinkedInCanon=$liCanon.Count; Probe=$probe }
    if($liCanon){ $null = Save-Artifact -name ("ddg_li_top_"+([Guid]::NewGuid().ToString('N'))) -content (($liCanon | Select-Object -First 5) -join "`n") -ext 'txt' }
    Start-Sleep -Milliseconds $DelayMs
  }catch{ Log "DDG hiba [$q]: $($_.Exception.Message)" 'ERROR' }
}
$null = Save-Artifact -name 'ddg_summary' -content (($ddgSummary|ConvertTo-Json -Depth 5)) -ext 'json'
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
  $null = Save-Artifact -name 'serper_summary' -content (($serpSummary|ConvertTo-Json -Depth 6)) -ext 'json'
}else{
  Log 'SERPER kihagyva (SERPER_API_KEY nincs beállítva vagy nem érvényes)' 'WARN'
}
Log 'DIAG KÉSZ.' 'INFO'
'@
Set-Content -LiteralPath $diagPath -Value $diag -Encoding UTF8
Write-Host "✅ Diagnostics frissítve: $diagPath"

# --------- Opcionális futtatás ---------
if($RunDiagnostics){ Write-Host "🔎 Diagnosztika fut..."; pwsh -File $diagPath -Query $Query }
if($RunCrawler){
  Write-Host "🚀 Crawler fut..."
  $args=@('-File', $allInOnePath, '-Query', $Query)
  if($QueryFile){ $args += @('-QueryFile', $QueryFile) }
  if($Out){ $args += @('-Out', $Out) }
  if($Csv){ $args += @('-Csv', $Csv) }
  if($Webhook){ $args += @('-Webhook', $Webhook) }
  if($VerboseLog){ $args += '-VerboseLog' }
  if($SmokeTest){ $args += '-SmokeTest' }
  if($Engines -and $Engines.Count -gt 0){ $args += @('-Engines', ($Engines -join ',')) }
  pwsh @args
}
Write-Host "🎉 Fix kész. Nézd meg az output mappát."
