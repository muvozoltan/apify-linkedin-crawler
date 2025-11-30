[CmdletBinding()]
param(
  [string]$MasterXlsx = ".\input\master.xlsx",
  [string]$OutputCsv  = ".\input\queries.csv"
)

$ErrorActionPreference = "Stop"

# 1) Excel COM megnyitása
if (-not (Test-Path $MasterXlsx)) { throw "Hiányzik a MASTER Excel: $MasterXlsx" }

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
try {
    $wb = $excel.Workbooks.Open((Join-Path (Get-Location) $MasterXlsx))
    $ws = $wb.Worksheets.Item(1)  # első lap
    $used = $ws.UsedRange
    $values = $used.Value2

    if (-not $values) { throw "Üres a MASTER." }

    # 2) Fejléc-azonosítás
    $headers = @{}
    for ($c=1; $c -le $values.GetLength(1); $c++) {
        $name = [string]$values[1,$c]
        if ($name) { $headers[$name.Trim().ToLower()] = $c }
    }

    function GetCell([int]$r, [string]$col){
        if (-not $headers.ContainsKey($col)) { return $null }
        $ci = $headers[$col]
        $v = $values[$r,$ci]
        if ($null -eq $v) { return $null }
        return ([string]$v).Trim()
    }

    # Kötelező oszlopok ellenőrzése
    $need = @("scope","geography","author_title","keywords")
    foreach ($n in $need) {
        if (-not $headers.ContainsKey($n)) {
            throw "Hiányzó oszlop a MASTER-ben: '$n' (kell: scope, geography, author_title, keywords, include_terms, exclude_terms)"
        }
    }

    # 3) Sorok bejárása → query-k gyártása
    $allQueries = New-Object System.Collections.Generic.HashSet[string]
    $rowCount = $values.GetLength(0)

    for ($r=2; $r -le $rowCount; $r++) {
        $scope         = (GetCell $r "scope")         # profiles | companies | both
        $geo           = (GetCell $r "geography")
        $authorTitle   = (GetCell $r "author_title")
        $keywordsRaw   = (GetCell $r "keywords")
        $includeRaw    = (GetCell $r "include_terms")
        $excludeRaw    = (GetCell $r "exclude_terms")

        if (-not $scope -and -not $geo -and -not $authorTitle -and -not $keywordsRaw) { continue } # üres sor

        # scope normalizálás
        switch ($scope.ToLower()) {
            "profiles"  { $scopes = @("site:linkedin.com/in") }
            "companies" { $scopes = @("site:linkedin.com/company") }
            "both"      { $scopes = @("site:linkedin.com/in","site:linkedin.com/company") }
            default     { $scopes = @("site:linkedin.com/in") }
        }

        # listaszerű mezők felbontása ; szerint
        function SplitList($s) {
            if (-not $s) { return @() }
            return ($s -split ';') | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" }
        }

        $keywords = SplitList $keywordsRaw
        if (-not $keywords -or $keywords.Count -eq 0) { continue }

        $includes = SplitList $includeRaw
        $excludes = SplitList $excludeRaw

        foreach ($s in $scopes) {
            foreach ($k in $keywords) {
                # query építése
                $parts = @()
                $parts += $s
                $parts += $k
                if ($authorTitle) { $parts += $authorTitle }
                if ($geo)         { $parts += $geo }
                foreach ($inc in $includes) { $parts += $inc }
                foreach ($exc in $excludes) { $parts += "-$exc" }

                # dupla szóközök elkerülése
                $q = ($parts -join ' ').Trim() -replace '\s+',' '
                if ($q) { [void]$allQueries.Add($q) }
            }
        }
    }

    if ($allQueries.Count -eq 0) {
        throw "A MASTER alapján nem készült query. Töltsd ki legalább: scope, geography, author_title, keywords."
    }

    # 4) queries.csv kiírása
    "query" | Set-Content -Encoding UTF8 $OutputCsv
    $allQueries | Sort-Object | ForEach-Object { $_ } | Add-Content -Encoding UTF8 $OutputCsv

} finally {
    if ($wb) { $wb.Close($true) | Out-Null }
    $excel.Quit() | Out-Null
    if ($wb) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) | Out-Null }
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
}

Write-Host "Kész: $OutputCsv"
