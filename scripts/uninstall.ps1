param(
  [string]$HerdrHome = $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config\herdr-app' }),
  [switch]$RemoveData
)

$ErrorActionPreference = 'Stop'
Remove-Item -LiteralPath (Join-Path $HerdrHome 'layouts\kanban.json') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $HerdrHome 'mods\kanban') -Recurse -Force -ErrorAction SilentlyContinue

if ($RemoveData) {
  Remove-Item -LiteralPath (Join-Path $HerdrHome 'kanban-tasks.json') -Force -ErrorAction SilentlyContinue
  Write-Host 'Removed Herdr Kanban layout, mod, and local kanban-tasks.json.'
} else {
  Write-Host 'Removed Herdr Kanban layout and mod (kept kanban-tasks.json).'
}
