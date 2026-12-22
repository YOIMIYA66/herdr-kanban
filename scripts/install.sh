#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
HERDR_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

LAYOUTS_DIR="$HERDR_HOME/layouts"
MODS_DIR="$HERDR_HOME/mods"
DST_LAYOUT="$LAYOUTS_DIR/kanban.json"
DST_MOD="$MODS_DIR/kanban"

mkdir -p "$LAYOUTS_DIR" "$MODS_DIR"

if [ -f "$DST_LAYOUT" ] || [ -d "$DST_MOD" ]; then
  STAMP=$(date +%Y%m%d-%H%M%S)
  BACKUP_DIR="$HERDR_HOME/backups/kanban-$STAMP"
  mkdir -p "$BACKUP_DIR"
  if [ -f "$DST_LAYOUT" ]; then cp -f "$DST_LAYOUT" "$BACKUP_DIR/"; fi
  if [ -d "$DST_MOD" ]; then cp -R "$DST_MOD" "$BACKUP_DIR/"; fi
  printf 'Backed up previous kanban files to %s\n' "$BACKUP_DIR"
fi

cp -f "$REPO_ROOT/layouts/kanban.json" "$DST_LAYOUT"
mkdir -p "$DST_MOD"
for f in mod.json main.js actions.js batch.js board.js board-bars.js card.js ui.js chrome.js editor.js overlays.js i18n.js store.js layout-math.js preview.svg sparkle.svg chevron-up.svg arrow-down-wide-narrow.svg; do
  cp -f "$REPO_ROOT/mods/kanban/$f" "$DST_MOD/$f"
done

if command -v herdr-app >/dev/null 2>&1; then
  herdr-app check "$DST_MOD"
fi

printf '\nInstalled Herdr Kanban into %s\n' "$HERDR_HOME"
printf 'Open Herdr Desktop -> Settings -> Look -> select "kanban" (or switch via Command Palette).\n'
