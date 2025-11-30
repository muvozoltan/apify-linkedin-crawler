[CmdletBinding()]
param(
  [string]$InputCsv = ".\output\res_latest_for_sheets.csv",
  [string]$OutXlsx  = ".\output\res_thematic_dedup.xlsx"
)
$ErrorActionPreference = "Stop"

# --- Előkészítés ---
$outDir = Split-Path -Parent $OutXlsx
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
if (-not (Test-Path $InputCsv)) { throw "Hiányzik a bemenet: $InputCsv" }

# Egyedi URL-ek
$rows = Import-Csv $InputCsv
$urls = $rows | Where-Object { $_.url } | ForEach-Object { $_.url.Trim() } | Sort-Object -Unique
if (-not $urls) { throw "Nincs URL a bemenetben." }

# Forrás-összesítés (query+title)
$sourceMap = @{}  # url -> szöveg (lowercase)
Get-ChildItem ".\output" -File -Filter "res_*.csv" | Where-Object {
    $_.Name -notmatch "res_latest_for_sheets" -and $_.Name -notmatch "linkedin_urls"
} | ForEach-Object {
    try {
        $data = Import-Csv $_.FullName
        foreach ($r in $data) {
            $u = $r.result_url
            if ($u -and $u -match '^https?://') {
                $txt = @($r.query, $r.title) -join " "
                $txt = ($txt | Out-String).ToLower()
                if (-not $sourceMap.ContainsKey($u)) { $sourceMap[$u] = $txt } else { $sourceMap[$u] += " " + $txt }
            }
        }
    } catch {}
}

# Kategória-kulcsszavak (HU+EN)
$cats = [ordered]@{
  "ESG" = @("esg","fenntarthat","sustainab","csrd","eu taxonomy","green","carbon","csr","impact invest","non-financial report")
  "Pénzügy" = @("befektet","portfólió","vagyonkezel","investment","portfolio","asset management","wealth","private banking","return","diversif","market","capital")
  "Vállalati" = @("vállalat","corporate","sme","cég","employer","benefit","cafeteria","hr ","business finance","b2b","vállalkoz")
  "Nyugdíj" = @("nyugdíj","pension","retirement")
  "Adó" = @("adó","adózás","adók","tax","allowance","optimiz","kedvezmény")
  "Biztosítás" = @("biztosít","insurance","coverage","risk","kockázat")
  "Edukáció" = @("eduk","oktat","mentor","mentoring","financial literacy","awareness","képzés","tréning","tanácsadás")
}
$bucket = @{}; foreach ($c in $cats.Keys) { $bucket[$c] = New-Object System.Collections.Generic.List[object] }
$bucket["Egyéb"] = New-Object System.Collections.Generic.List[object]

function Get-TextForUrl([string]$u){
    $lu = $u.ToLower()
    $src = if ($sourceMap.ContainsKey($u)) { $sourceMap[$u] } else { "" }
    return ($lu + " " + $src)
}

foreach ($u in $urls) {
    $text = Get-TextForUrl $u
    $matched = @()
    foreach ($c in $cats.Keys) {
        foreach ($kw in $cats[$c]) {
            if ($text -like "*$kw*") { $matched += $c; break }
        }
    }
    if ($matched.Count -gt 0) {
        foreach ($m in ($matched | Select-Object -Unique)) {
            $bucket[$m].Add([pscustomobject]@{ url = $u; context = $text.Substring(0,[Math]::Min($text.Length,200)) })
        }
    } else {
        $bucket["Egyéb"].Add([pscustomobject]@{ url = $u; context = $text.Substring(0,[Math]::Min($text.Length,200)) })
    }
}

# --- Excel COM + SZÉP FORMÁZÁS + HYPERLINK ---
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false

function New-SafeSheetName([string]$name){
    $n = $name
    $n = $n -replace '[:\\/?*\[\]]',' '
    if ($n.Length -gt 28) { $n = $n.Substring(0,28) }
    if ([string]::IsNullOrWhiteSpace($n)) { $n = "Lap" + (Get-Random -Minimum 100 -Maximum 999) }
    return $n
}

try {
    $wb = $excel.Workbooks.Add()

    # Töröljük az üres default lapokat
    foreach ($ws0 in @($wb.Worksheets)) { $ws0.Delete() | Out-Null }

    foreach ($cat in ($bucket.Keys | Sort-Object)) {
        $ws = $wb.Worksheets.Add()
        $ws.Name = New-SafeSheetName $cat

        # Fejléc
        $ws.Cells.Item(1,1).Value2 = "URL (kattintható)"
        $ws.Cells.Item(1,2).Value2 = "Részlet (query/title)"

        # Adatsorok + HYPERLINK
        $row = 2
        foreach ($item in $bucket[$cat]) {
            # URL szöveg
            $ws.Cells.Item($row,1).Value2 = $item.url
            # Hivatkozás létrehozása a cellán
            $null = $ws.Hyperlinks.Add($ws.Cells.Item($row,1), $item.url, $null, "Megnyitás", $item.url)

            # Kontextus (olvasható, nem túl hosszú)
            $ws.Cells.Item($row,2).Value2 = $item.context
            $row++
        }

        # Táblázattá alakítás (ListObject) + stílus + autofilter
        $lastRow = [Math]::Max($row-1,1)
        $range = $ws.Range("A1","B$lastRow")
        $listObj = $ws.ListObjects.Add(1, $range, $null, 1)  # xlSrcRange=1, xlYes=1 (fejléc van)
        $listObj.Name = ("T_" + ($ws.Name -replace '\W',''))
        $listObj.TableStyle = "TableStyleMedium2"  # sávos sorok, jól olvasható

        # Formázás: fejlécek félkövér, középre igazítás
        $ws.Rows.Item(1).Font.Bold = $true
        $ws.Rows.Item(1).HorizontalAlignment = -4108  # xlCenter

        # Görgetés: fejlécsor rögzítése
        $excel.ActiveWindow.SplitRow = 1
        $excel.ActiveWindow.FreezePanes = $true

        # Oszlopszélesség + sortörés
        $ws.Columns.Item("A").ColumnWidth = 60   # URL szélesen, hogy ne tördeljen feleslegesen
        $ws.Columns.Item("B").ColumnWidth = 80   # kontextus szélesen
        $ws.Columns.Item("B").WrapText = $true
        $ws.Rows.RowHeight = 18

        # Általános igazítás: tetejére rendezett cellák, hogy a több sor se „csússzon össze”
        $ws.Range("A:B").VerticalAlignment = -4160  # xlTop

        # Rácsvonalak hagyjuk alapból bekapcsolva (olvasást segíti)
    }

    # Mentés (51 = xlsx)
    $xlOpenXMLWorkbook = 51
    $wb.SaveAs((Join-Path (Get-Location) $OutXlsx), $xlOpenXMLWorkbook)
}
finally {
    if ($wb) { $wb.Close($true) | Out-Null }
    $excel.Quit() | Out-Null
    if ($wb) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) | Out-Null }
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
}

Write-Host "Kész: $OutXlsx"
