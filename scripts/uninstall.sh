#!/usr/bin/env sh
set -eu

HERDR_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
REMOVE_DATA=0
if [ "${1:-}" = "--remove-data" ]; then
  REMOVE_DATA=1
fi

rm -f "$HERDR_HOME/layouts/kanban.json"
rm -rf "$HERDR_HOME/mods/kanban"

if [ "$REMOVE_DATA" -eq 1 ]; then
  rm -f "$HERDR_HOME/kanban-tasks.json"
  printf 'Removed Herdr Kanban layout, mod, and local kanban-tasks.json.\n'
else
  printf 'Removed Herdr Kanban layout and mod (kept kanban-tasks.json).\n'
fi
