param(
  [string]$HerdrHome = $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config\herdr-app' })
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$layoutsDir = Join-Path $HerdrHome 'layouts'
$modsDir = Join-Path $HerdrHome 'mods'
$dstLayout = Join-Path $layoutsDir 'kanban.json'
$dstMod = Join-Path $modsDir 'kanban'

New-Item -ItemType Directory -Force -Path $layoutsDir, $modsDir | Out-Null

# Back up existing kanban layout/mod if present
if ((Test-Path -LiteralPath $dstLayout) -or (Test-Path -LiteralPath $dstMod)) {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $backupDir = Join-Path $HerdrHome "backups\kanban-$stamp"
  New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
  if (Test-Path -LiteralPath $dstLayout) { Copy-Item -LiteralPath $dstLayout -Destination $backupDir -Force }
  if (Test-Path -LiteralPath $dstMod) { Copy-Item -LiteralPath $dstMod -Destination $backupDir -Recurse -Force }
  Write-Host "Backed up previous kanban files to $backupDir"
}

Copy-Item -LiteralPath (Join-Path $repoRoot 'layouts\kanban.json') -Destination $dstLayout -Force
New-Item -ItemType Directory -Force -Path $dstMod | Out-Null
foreach ($file in @('mod.json', 'main.js', 'actions.js', 'batch.js', 'board.js', 'board-bars.js', 'card.js', 'ui.js', 'chrome.js', 'editor.js', 'overlays.js', 'i18n.js', 'store.js', 'layout-math.js', 'preview.svg', 'sparkle.svg', 'chevron-up.svg', 'arrow-down-wide-narrow.svg')) {
  Copy-Item -LiteralPath (Join-Path $repoRoot "mods\kanban\$file") -Destination (Join-Path $dstMod $file) -Force
}

$herdrCmd = Get-Command 'herdr-app' -ErrorAction SilentlyContinue
if ($herdrCmd) {
  & $herdrCmd.Source check $dstMod
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host ''
Write-Host "Installed Herdr Kanban into $HerdrHome"
Write-Host 'Open Herdr Desktop -> Settings -> Look -> select "kanban" (or switch via Command Palette).'
