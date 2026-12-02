# Herdr Kanban

[English](README.md) · [简体中文](README.zh-CN.md)

A **pure native GPUI Kanban layout and mod** for [Herdr Desktop](https://herdr.dev) with a stacked, closable, collapsible live terminal dock, built-in **English / 简体中文** switching, and automatic discovery of every installed coding agent.

Designed with solid layered dark & light surfaces (no frosted glass, no WebViews, no external servers) and strict security invariants.

![Herdr Kanban — Dark Mode](docs/kanban-dark-en.png)

<details>
<summary>Light theme &amp; Collapsed dock (简体中文) previews</summary>

![Herdr Kanban — Light Mode](docs/kanban-light-en.png)

![Herdr Kanban — Dark Chinese Collapsed Dock](docs/kanban-dark-zh.png)

</details>

---

## Security & Architecture Guarantees

This mod is intentionally constrained to stay auditable and safe on developer workstations:

- **Zero network requests** — no `fetch`, no `WebSocket`, no telemetry, no cloud sync.
- **Zero external command execution** — no `exec()` or `hc()` calls anywhere in `mods/kanban/`.
- **Zero third-party dependencies** — pure ES modules running strictly on Herdr's built-in `gpui-kit`, `gpui-base`, and `herdr` APIs.
- **Pure local JSON storage** — tasks persist atomically to `~/.config/herdr-app/kanban-tasks.json` via `readTextFile` / `writeTextFile` with compare-and-swap protection.
- **Agent-turn honesty** — OSC 7501 `done` is displayed as **Turn done** (with a quick nudge to move to *In Review*), never automatically marking a task **Done** without human review.

---

## Features

- **Disciplined 4-column workflow**: `Todo` → `In Progress` → `In Review` → `Done`
  - New tasks always enter `Todo`; completed tasks switch to a clean archive posture with 2-step **Archive Done** (preserving history inside `kanban-tasks.json`).
  - Drag-and-drop **across columns** and **within the same column** to reorder priorities, plus keyboard/button moves.
- **Dependency guardrails (DAG)**:
  - Automatic cycle prevention when linking upstream tasks.
  - Blocks starting or moving a task into `In Progress` until upstream dependencies reach `Done`.
- **Zero-config multi-agent discovery**:
  - Uses Herdr's native `knownAgents()` API to automatically list every installed agent (Claude Code, Codex, Copilot, Qoder, Kiro, custom `programs.json` roles, etc.) plus plain `Shell`.
  - If a task has notes/prompt filled, clicking **Run** passes it as the agent's initial task message; if left blank, it opens the agent interactively.
  - Supports **Unlink terminal** in Edit so one task can smoothly run across multiple roles (e.g. Plan → Dev → Review).
- **Real-time 3-source status tracking**:
  - Combines `agents()`, `panes()`, and `terminals()` to surface `Needs you`, `Working`, `Turn done`, `Idle`, `Starting`, or the active program name immediately.
- **Clean task ↔ terminal lifecycle**:
  - Deleting a task with a live terminal confirms **Delete + close term** and closes its linked tab safely (without closing the host Space if it was the last tab).
  - Archiving `Done` tasks closes lingering terminals; `Done` cards with an open terminal surface a `Terminal open` warning and 1-click **Close term** button.
- **Stacked, closable, collapsible terminal dock**:
  - Always shows live terminal counts (`N active` / `X here · Y total`) with urgent status indicator.
  - Horizontally stacked terminal tabs with inline `×` close, split right, pane zoom/close, and 1-click collapse to a 38px bar so the board gets ~90% of the window.
- **Cross-platform & bilingual**:
  - Live `EN / 中` toggle persisted in `shared("kanban.lang")`.
  - Adapts automatically to all Herdr dark and light themes (`theme()` tokens) and respects macOS `traffic_lights` safe padding.
  - Quick Space switcher dropdown in the header + instant search, space scope, and priority segmented filters.

---

## Installation

> Requires **Herdr Desktop** (tested on `herdr-app 0.1.18` + `herdr-core 0.1.23`).

### Windows (PowerShell 7+)

```powershell
git clone https://github.com/YOIMIYA66/herdr-kanban.git
cd herdr-kanban
pwsh -NoProfile -File .\scripts\install.ps1
```

### macOS / Linux

```sh
git clone https://github.com/YOIMIYA66/herdr-kanban.git
cd herdr-kanban
sh ./scripts/install.sh
```

### Manual Installation

Copy the following into `~/.config/herdr-app/` (or `$HERDR_APP_HOME`):

- `layouts/kanban.json` → `~/.config/herdr-app/layouts/kanban.json`
- `mods/kanban/` → `~/.config/herdr-app/mods/kanban/`

Then verify with:

```sh
herdr-app check ~/.config/herdr-app/mods/kanban
```

Switch to `kanban` from **Settings → Look** or the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).

---

## Optional Keybindings (`keys.json`)

The installer never modifies your `keys.json`. If you want quick shortcuts, add any of these to `~/.config/herdr-app/keys.json`:

```json
{
  "layout:main": {
    "ctrl-shift-l": "layout.switch:kanban"
  },
  "layout:kanban": {
    "ctrl-shift-l": "layout.switch:main",
    "alt-n": "kanban:new",
    "alt-f": "kanban:search",
    "alt-d": "kanban:toggle_dock"
  }
}
```

Available mod commands: `kanban.new`, `kanban.search`, `kanban.toggle_dock`, `kanban.lang`.

---

## Uninstall

- **Windows**: `pwsh -NoProfile -File .\scripts\uninstall.ps1` (add `-RemoveData` to also delete `kanban-tasks.json`)
- **macOS / Linux**: `sh ./scripts/uninstall.sh` (add `--remove-data` to also delete `kanban-tasks.json`)

---

## Development & Tests

Pure domain logic (`mods/kanban/store.js`) and bilingual dictionary (`mods/kanban/i18n.js`) have zero runtime dependencies and can be tested directly with Node.js:

```sh
node --test tests/store.test.mjs
herdr-app check ./mods/kanban
```

## License

[MIT](LICENSE)
