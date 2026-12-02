<div align="center">

<img src="docs/icon.svg" alt="Herdr Kanban" width="56" height="56" />

# Herdr Kanban

**A pure native GPUI task board and stacked terminal dock for [Herdr Desktop](https://herdr.dev).**

Built for multi-agent coding workflows — solid dark &amp; light surfaces, zero frosted glass, zero network requests, zero `exec`, and zero external dependencies.

[![CI](https://img.shields.io/github/actions/workflow/status/YOIMIYA66/herdr-kanban/test.yml?branch=main&style=flat-square&label=CI&color=2ea043)](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-3b82f6?style=flat-square)](LICENSE)
[![Herdr Mod](https://img.shields.io/badge/Herdr-Native%20GPUI-1f232b?style=flat-square)](https://herdr.dev)
[![Zero Network & Exec](https://img.shields.io/badge/Security-Zero%20Network%20%C2%B7%20Zero%20Exec-1f232b?style=flat-square)](#security-invariants)

**English** · [简体中文](README.zh-CN.md)

[Why Herdr Kanban](#why-herdr-kanban) · [Features](#features) · [Screenshots](#screenshots) · [Security](#security-invariants) · [Install](#installation) · [Shortcuts](#optional-keybindings)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/kanban-dark-en.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/kanban-light-en.png" />
  <img src="docs/kanban-dark-en.png" alt="Herdr Kanban workspace with four task columns and stacked live terminal dock" width="100%" />
</picture>

<sub>Automatically switches between Dark (<code>graphite</code>) and Light (<code>paper</code>) previews to match your GitHub theme.</sub>

</div>

---

## Why Herdr Kanban?

Herdr Desktop's official `board` layout tracks live running agents, while full web-based agent orchestrators typically require extra local servers, WebViews, or background daemons. **Herdr Kanban** bridges the gap as a single auditable native layout:

| Capability | Official `board` | Heavy Web Orchestrators | **Herdr Kanban** |
|---|:---:|:---:|:---:|
| Native GPUI rendering (no WebView / Electron) | Yes | No | **Yes** |
| Persistent 4-column task backlog &amp; DAG dependencies | No | Yes | **Yes** |
| Drag-and-drop across &amp; within columns | No | Yes | **Yes** |
| Stacked, closable, collapsible live terminal dock | No | Varies | **Yes** |
| Zero network, zero `exec`/`hc`, zero extra ports | Yes | No | **Yes** |
| Built-in English &amp; 简体中文 toggle | No | Varies | **Yes** |

---

## Features

### Workflow &amp; Dependencies
- **Disciplined 4-column board**: `Todo` → `In Progress` → `In Review` → `Done`. New tasks enter `Todo`; completed cards switch to an uncluttered archive state with 2-step **Archive Done** (preserving history inside `kanban-tasks.json`).
- **Cross-column &amp; same-column drag-and-drop**: Drag cards across lanes or drop above another card in the same lane to reprioritize, with quiet ghost buttons as a click fallback.
- **DAG dependency guardrails**: Prevents direct or transitive cycles when linking upstream tasks, and blocks starting or moving a task into `In Progress` until dependencies reach `Done`.

### Zero-Config Multi-Agent &amp; Live Status
- **Automatic agent discovery**: Uses Herdr's native `knownAgents()` API to list every installed agent (`Claude Code`, `Codex`, `Copilot`, `Qoder`, `Kiro`, plus any custom roles in `programs.json`) alongside plain `Shell`.
- **Prompt or interactive launch**: Fill **Prompt / Notes** to pass an initial task message on **Run**, or leave it empty to open the agent interactively without spending tokens automatically.
- **Multi-stage re-runs**: Use **Unlink terminal** in the task editor to switch executors on the same card across stages (for example, Plan → Dev → Review).
- **Real-time 3-source status**: Combines `agents()`, `panes()`, and `terminals()` to display `Needs you`, `Working`, `Turn done`, `Idle`, `Starting`, or the live program name immediately — scoped by `spaceId` to avoid cross-project collisions.

### Stacked Terminal Dock &amp; Clean Lifecycle
- **Stacked, closable, collapsible dock**: Displays live terminal counts (`N active` / `X here · Y total`) with urgent status color, horizontally stacked terminal tabs with inline `×` close, right split, per-pane zoom/close, and 1-click collapse into a `38px` bottom bar (~90% vertical space for the board).
- **Coupled task ↔ terminal cleanup**:
  - Deleting a task with a running terminal prompts **Delete + close term** and closes its linked tab safely (automatically keeping the Space alive if it was the last tab).
  - Archiving `Done` tasks closes lingering terminals; `Done` cards with an open terminal show a `Terminal open` warning and 1-click **Close term**.

### Native Cross-Platform Polish
- **Solid layered design**: Concentric radii (`14px` column wells, `10px` elevated cards), iOS-style solid segmented controls, zero frosted glass, and automatic adaptation to every Herdr dark &amp; light theme via `theme()`.
- **Instant bilingual switching**: Live `EN / 中` header toggle persisted via `shared("kanban.lang")`.
- **Space switcher &amp; instant search**: Switch Spaces or open folders directly from the header dropdown; filter live by keyword, space scope, and priority.
- **macOS ready**: Honors `traffic_lights` safe inset automatically when `titlebar: "none"` is active.

---

## Screenshots

| Dark Mode (`graphite` · English) | Light Mode (`paper` · English) |
|---|---|
| ![Dark Mode](docs/kanban-dark-en.png) | ![Light Mode](docs/kanban-light-en.png) |

<details>
<summary><strong>Collapsed Terminal Dock · 简体中文 (Full-Height Board View)</strong></summary>

<br />

![Dark Chinese Collapsed Dock](docs/kanban-dark-zh.png)

</details>

---

## Security Invariants

Every PR and push is checked automatically by [`.github/workflows/test.yml`](.github/workflows/test.yml):

| Invariant | How it is enforced |
|---|---|
| **Zero network requests** | CI static check forbids `fetch(` and `WebSocket` in `mods/kanban/*.js`; zero telemetry. |
| **Zero external command execution** | CI static check forbids `exec(` and `hc(` in `mods/kanban/*.js`. |
| **Zero third-party dependencies** | Pure ES modules using only Herdr's built-in `gpui-kit`, `gpui-base`, and `herdr`. |
| **Atomic local JSON storage** | Stored in `~/.config/herdr-app/kanban-tasks.json` via CAS `readTextFile` / `writeTextFile`; skips writes on corrupt JSON to protect existing data. |
| **Human-owned completion** | Agent OSC 7501 `done` is shown as **Turn done** (with a one-click **Review** nudge), never auto-moving a card into **Done**. |

---

## Installation

> Requires **Herdr Desktop** (verified on `herdr-app 0.1.18` + `herdr-core 0.1.23`).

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

<details>
<summary><strong>Manual installation</strong></summary>

Copy into `~/.config/herdr-app/` (or `$HERDR_APP_HOME`):

- `layouts/kanban.json` → `~/.config/herdr-app/layouts/kanban.json`
- `mods/kanban/` → `~/.config/herdr-app/mods/kanban/`

Verify with:

```sh
herdr-app check ~/.config/herdr-app/mods/kanban
```

</details>

Switch to `kanban` from **Settings → Look** or the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).

---

## Optional Keybindings

Install scripts never overwrite your `keys.json`. Add any of these bindings to `~/.config/herdr-app/keys.json` if desired:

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

| Mod command | Action |
|---|---|
| `kanban.new` | Open the New Task dialog |
| `kanban.search` | Focus the header search input |
| `kanban.toggle_dock` | Collapse or expand the bottom terminal dock |
| `kanban.lang` | Toggle between English and 简体中文 |

---

## Repository Structure

```text
herdr-kanban/
├── RECIPE.md                    # Official Herdr gallery recipe (English)
├── RECIPE.zh-CN.md              # Herdr gallery recipe (简体中文)
├── preview.png                  # Official Herdr gallery cover image
├── layouts/kanban.json          # Native 3-part layout (header + board + terminal dock)
├── mods/kanban/
│   ├── main.js                  # GPUI views (header, board, editor, space-picker, dock, pane)
│   ├── store.js                 # Pure domain logic (schema, DAG cycle checks, moves, filters)
│   ├── i18n.js                  # English & Simplified Chinese dictionary
│   ├── mod.json                 # Mod manifest
│   └── preview.svg              # Settings -> Look preview thumbnail
├── scripts/                     # Safe install & uninstall scripts (Windows / POSIX)
├── tests/store.test.mjs         # Zero-dependency Node.js unit tests
└── .github/workflows/test.yml   # Unit tests + security invariant gate
```

---

## Uninstall &amp; Development

### Uninstall

By default, uninstalling keeps your `kanban-tasks.json` safe:

```powershell
# Windows (add -RemoveData to also remove kanban-tasks.json)
pwsh -NoProfile -File .\scripts\uninstall.ps1
```

```sh
# macOS / Linux (add --remove-data to also remove kanban-tasks.json)
sh ./scripts/uninstall.sh
```

### Local Verification

```sh
node --test tests/store.test.mjs
herdr-app check ./mods/kanban
```

---

## License

[MIT](LICENSE)
