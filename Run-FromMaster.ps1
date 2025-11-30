[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
.\tools\Build-QueriesFromMaster.ps1
.\Run-FromExcel.ps1 -InputPath ".\input\queries.csv"
