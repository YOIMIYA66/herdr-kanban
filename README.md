<div align="center">

<img src="docs/icon.svg" alt="Herdr Kanban" width="80" height="80" />

# Herdr Kanban

**A pure native GPUI task board and stacked terminal dock for [Herdr Desktop](https://herdr.dev).**

Built for multi-agent coding workflows — solid dark &amp; light surfaces, zero frosted glass, zero network requests, zero `exec`, and zero external dependencies.

[![CI](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/YOIMIYA66/herdr-kanban/actions/workflows/test.yml)
[![License: MIT](docs/badges/license-mit.svg)](LICENSE)
[![Herdr Mod](docs/badges/herdr-0-1-21-native-gpui.svg)](https://herdr.dev)
[![Zero Network & Exec](docs/badges/security-zero-network-zero-exec.svg)](#security-invariants)

**English** · [简体中文](README.zh-CN.md)

[Why Herdr Kanban](#why-herdr-kanban) · [Features](#features) · [Screenshots](#screenshots) · [Security](#security-invariants) · [Install](#installation) · [Commands](#command-palette) · [Shortcuts](#keyboard-shortcuts) · [Look Options](#settings--look-options) · [Recipe](RECIPE.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/kanban-dark-en.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/kanban-light-en.png" />
  <img src="docs/kanban-dark-en.png" alt="Herdr Kanban workspace with four task columns and a seamless fused terminal sheet below" width="100%" />
</picture>

<sub>Automatically switches between Dark (<code>graphite</code>) and Light (<code>paper</code>) previews to match your GitHub theme.</sub>

</div>

<br />

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Persistent Task Flow + Large-Scale Triage</strong><br />
      Tasks outlive agent sessions across <code>Todo → In Progress → In Review → Done</code>, with cycle-safe DAG dependencies, local <code>#tags</code>, per-column priority sorting, batch multi-select triage, drag reorder, and a 10-step undo/redo stack.
    </td>
    <td width="50%" valign="top">
      <strong>CI-Enforced Zero Network &amp; Zero <code>exec</code></strong><br />
      No <code>fetch</code>, no <code>WebSocket</code>, no <code>exec</code>/<code>hc</code>, no third-party deps, and atomic local JSON only — statically enforced on every PR by GitHub Actions CI.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Seamless Fused Sheet Dock + Clean Terminal Lifecycle</strong><br />
      A fused stack of live terminals with embedded <code>Files</code> / <code>Changes</code> drawers, inline <code>×</code> close, split, and collapse — plus safe terminal cleanup and an honest <em>Turn done ≠ Done</em>.
    </td>
    <td width="50%" valign="top">
      <strong>Keyboard-First Multi-Agent Flow</strong><br />
      Drive the whole board without the mouse, inspect any task with <code>Space</code> Quick-Look, hand work to a reviewer in one click, and use every installed agent out of the box in <code>EN</code> or <code>简体中文</code>.
    </td>
  </tr>
</table>

---

## Why Herdr Kanban?

In the Herdr ecosystem, boards naturally fall into three archetypes — **live agent status boards**, **GitHub PR/CI orchestrators**, and **persistent native task boards**. **Herdr Kanban** is purpose-built for the third:

| Dimension | Agent Status Boards<br /><sub>Live process monitors</sub> | PR / CI Orchestrators<br /><sub>GitHub pipeline suites</sub> | **Herdr Kanban**<br /><sub>Pure native task board</sub> |
|---|---|---|---|
| **Core Model** | Tracks running agents; cards disappear when sessions exit | Centers on PRs, CI checks, and fixed repo workflows | **Persistent 4-column backlog** (`Todo → In Progress → In Review → Done`) + **DAG dependency blocking** + **cross/same-column drag** + **10-step undo** |
| **Trust &amp; Footprint** | Lightweight, sometimes tied to larger multi-mod suites | Typically invokes `exec("gh")`, network APIs, or external tools | **CI-guarded boundary**: zero network, zero `exec`/`hc`, zero 3rd-party deps, pure local JSON |
| **Terminal Lifecycle** | Usually one-way focus switching | Tied to worktree / PR automation | **Stacked, closable, collapsible dock** + **safe auto-cleanup on delete/archive** (keeps single-tab Spaces intact) + **Turn done ≠ Done** |
| **Setup &amp; Craft** | Often single-language | Higher configuration overhead | **Zero-config `knownAgents()` discovery** + **single-codebase `EN / 简体中文`** + **native GPUI springs across every dark &amp; light theme** + **unit tests** |

> [!TIP]
> If you want a **persistent, zero-network, zero-exec task board** where tasks outlive agent runs, terminals never pile up as zombies, and every installed agent works out of the box — **Herdr Kanban** is built for you.

---

## Features

### Workflow &amp; Dependencies
- **Disciplined 4-column board + smart inline quick-add**: `Todo` → `In Progress` → `In Review` → `Done`. Click `+` in `Todo` (or press `n`) for rapid single-line capture supporting inline `#tag` labels and priority shorthands (`!high`, `!med`, `!low`, `!p1`–`!p3`) with live preview chips (preserving numeric refs like `#123`; `Enter` creates and keeps focus; `Shift + Enter` / `Ctrl/⌘ + Enter` or `square-pen` forwards parsed fields cleanly to the full editor). `+ Task` also inherits active Space, priority, and `#tag` filters and gently notifies if a newly created task is hidden by active filters; archive completed items individually from the `Done` card context menu or in bulk with 2-step **Archive Done**.
- **Local tags &amp; unified tag filter bar**: Attach up to 8 normalized local tags per task in `kanban-tasks.json`. A zero-overhead Tag Bar appears only when tags exist — unifying single-tag filtering with inline `shown / total` counts and 1-click clear without stacking a redundant filter strip — alongside clickable two-tone `#tag` chips across cards, Quick-Look, and Archive, `#tag` search matching, and Task Editor `N / 8` tag controls with live removable pills and `Quick add` suggestions.
- **1-click per-column priority sorting**: Sort any column `High → Medium → Low` in place via the column header sort icon while stably preserving manual tie order and leaving other columns untouched; already-sorted columns show an honest disabled state, and every sort is undoable.
- **Multi-select &amp; batch triage toolbar**: Select multiple cards via `Ctrl/⌘ + Click`, `Shift + Click` column range, `Shift + ↑ / ↓`, `x`, `Ctrl/⌘ + A`, card context menu, hover card checkboxes, or tri-state per-column Select-All checkboxes. A responsive bottom Batch Action Toolbar runs atomic batch **Move** (respecting DAG guardrails and keeping blocked cards selected for visibility), batch **Priority (`H` / `M` / `L`)**, inline **Batch Tag** add/remove, batch **Archive**, and 2-step confirmed **Delete** (closing linked terminals and stripping dangling `dependsOn`), folding compact `Undo` / `Redo` buttons inline to prevent bottom-bar stacking.
- **Cross-column &amp; same-column drag-and-drop**: Drag cards across lanes or drop above another card in the same lane to reprioritize, with a `5px` drag deadzone so clicks never turn into accidental drags, window-wide mouse-up safety, and tactile `.cursor_grab` / `.active` press feedback.
- **DAG dependency guardrails**: Prevents direct or transitive cycles when linking upstream tasks, automatically sanitizes external/AI dependency edits on reload, and blocks starting or moving a task into `In Progress` until dependencies reach `Done`.
- **10-step unified Undo / Redo (`Ctrl/⌘ + Z` · `Ctrl/⌘ + Shift + Z` / `Ctrl + Y`)**: One in-memory stack covers moves, drags, reorders, priority sorts, create, edit, delete, duplicate, unlink, archive, restore, batch moves/priorities/tags/archives/deletes, starter tasks, clearing samples, reviewer handoffs, worktree launches, runs, and external `watchFolder` updates — naming the exact task ID or batch count in the strip. Dismissing the strip does not clear the stack, failed writes keep entries intact, and undo/redo never closes a running terminal.

### Keyboard-First Control
- **Full 2D keyboard navigation &amp; batch keys**: Move between cards with `↑ ↓ ← →` or `h j k l` (columns auto-scroll to the selection; newly created, duplicated, or restored tasks auto-select), step a card — or all selected cards — across lanes with `Shift + ← / →`, extend multi-selection vertically with `Shift + ↑ / ↓` (or `Shift + j / k`), toggle selection with `x`, select all visible cards with `Ctrl/⌘ + A`, trigger 2-step batch delete with `Del / ⌫`, and press `Enter` to run or focus, `Space` for Quick-Look, `p` to peek a blocked terminal, and `e` to edit.
- **Board-level keys &amp; context menu**: `n` quick-add, `a` AI Plan &amp; Organize, `/` search (`Esc` clears query and returns focus to the board; expands smoothly while focused), `1 / 2 / 3` workspace mode, `c` card density, `Ctrl/⌘ + Enter` dialog submit, `?` for the built-in 21-row shortcuts dialog, and layered `Esc` to unwind batch tag mode, delete confirmation, multi-selection, or card selection cleanly. Right-click any card for an elevated spring-unfolding context menu supporting `↑/↓/j/k/Enter/Esc`.
- **Anchored Space switcher**: The dropdown opens directly below the header Space button with a smooth downward spring, never covering the header, displays quiet open-task counts per Space, supports `↑/↓/j/k/Enter/Esc` synced with pointer hover, scrolls past 6 visible rows, and hands **Open folder…** cleanly to the persistent board view inside `cx.spawn`.

### Multi-Agent Flow
- **Quick-Look (`Space`)**: A Finder-style preview of any card with rendered prompt notes, clickable `Waiting on` / `Unblocks` dependency chips (`Backspace` / `Alt + ←` history-back), `← / →` (`[` / `]`) board-order card stepping with an `index/total` stepper, a 6-line live terminal snapshot, and safe `Send Esc` / `Send Enter` plus `Peek` for blocked terminals.
- **1-click Reviewer handoff**: Pre-selects a different installed agent, optionally opens the `Changes` diff drawer, and launches a structured review tab for the task.
- **Native Git Worktree launch**: Opens Herdr's own `worktree` dialog (zero `exec`), copies the task prompt to the clipboard, and links the new tab name to the card.
- **Archive Browser &amp; Restore**: Press `/` to focus archive search, click any `#tag` chip to filter archived tasks by module, restore any card to `Todo` in one click, delete single items, or clear all with a 2-click confirmation.
- **One-time first-run welcome &amp; 1-click sample cleanup**: A truly fresh board (`nextSeq === 1`) shows a dismissible welcome card (`×`) once with **Scan this repo with AI** or **Load 4 starter tasks** (localized EN/ZH with live DAG dependencies). It never reappears after you use or dismiss the board. Untouched starter tasks surface a slim bottom **Clear samples** bar that removes them in one undoable click while preserving any task you edited or created.
- **Editor file drop, native `pickFiles()`, status dots &amp; keyboard submit**: Drop files onto the Task Editor or click **Attach** beside *Prompt / Notes* to append normalized, deduplicated workspace-relative file references to the prompt; dependency candidates stay pinned when selected and carry `5px` column-status micro-dots, and `Ctrl/⌘ + Enter` submits directly from the Editor or AI Planner.

### Pure-Native AI Plan &amp; Organize + Live File Sync
- **AI Plan &amp; Organize (`✦` button / `kanban.ai_plan`)**: Launch any locally installed agent in the dock in three modes — **Plan** (turn notes into prioritized `Todo` tasks with DAG dependencies), **Organize** (deduplicate, tighten titles, rebalance priorities &amp; order), or **From Repo** (scan the active workspace for actionable work) — with mode-specific placeholders (preserving draft text across switches), remembered last-used agent, zero network calls, zero `exec`, and zero API keys.
- **Native `watchFolder` hot-reload**: Editing `kanban-tasks.json` from any agent or external editor refreshes the board live without layout shift, protects against corrupt JSON without overwriting disk, and is covered by the same unified Undo stack.

### Zero-Config Multi-Agent &amp; Live Status
- **Automatic agent discovery**: Uses Herdr's native `knownAgents()` API to list every installed agent (`Claude Code`, `Codex`, `Copilot`, `Qoder`, `Kiro`, plus any custom roles in `programs.json`) alongside plain `Shell`.
- **Prompt or interactive launch**: Fill **Prompt / Notes** to pass an initial task message on **Run**, or leave it empty to open the agent interactively without spending tokens automatically.
- **Multi-stage re-runs**: Use **Unlink terminal** in the task editor to switch executors on the same card across stages (for example, Plan → Dev → Review).
- **Real-time 3-source status + elapsed age + native `Peek`**: Combines `agents()`, `panes()`, and `terminals()` to display `Needs you`, `Working`, `Turn done`, `Idle`, `Starting`, or the live program name alongside live elapsed age (`<1m`, `4m`, `2h`) from `TabInfo.working_since` / `changed_at` (paused automatically when the window is hidden). Blocked cards surface a native **Peek** pill (`run("terminal.peek")`) to answer agents without leaving the board.
- **OS-level awareness**: The dock badge and window title follow board activity (`Needs you · N`), and a `Needs you · N` pill in the dock rail jumps straight to the agents waiting on you. A `WSL · <distro>` badge and remote `space.machine` chips appear only when relevant.

### Seamless Terminal Dock &amp; Clean Lifecycle
- **Seamless Fused Sheet**: The terminal dock is one fused sheet (`11px` outer radii) where the live-terminal stack and the embedded bare **Files** / **Changes** inspector drawers sit side by side, separated only by a `1px` divider. Pick **Seamless** or `4 / 8 / 12` pane gaps in `Settings › Look`.
- **3-mode workspace layout + card density**: Switch cleanly on the dock rail between **Board** (`54px` dock / ~90% board), **Split** (`58:42`), and **Term** (`28:72`), plus a **Comfortable / Compact** card density toggle for 15+ card backlogs — keeping the top header uncluttered.
- **Stacked, closable dock &amp; coupled cleanup**:
  - Live terminal counts (`N active` / `X here · Y total`), horizontally stacked tabs with inline `×` close, right split, and per-pane zoom/close.
  - Deleting a task with a running terminal prompts **Delete + close term** and closes its linked tab safely (automatically keeping the Space alive if it was the last tab).
  - Archiving `Done` tasks closes lingering terminals; `Done` cards with an open terminal show a `Terminal open` warning and 1-click **Close term**.

### Native Motion &amp; Cross-Platform Polish
- **Native GPUI spring motion (`Smooth` / `Reduced`)**: Sliding ceramic thumbs on all four segmented controls (`Scope`, `Priority`, `Board / Split / Term`, `AI Planner`), spring-animated shells for inline Quick-Add, drop slots, and the Undo strip, breathing pulse dots on `blocked` indicators, and quiet hover-revealed card footer icons.
- **Zoom-accurate completion hairline &amp; responsive header**: A `2px` line under the header tracks completion (scoped to the active Space when `Space` scope is selected) from the accent color to emerald at 100%, while responsive header breakpoints gracefully collapse secondary labels on narrow or zoomed windows and the Settings gear surfaces Herdr `0.1.21`'s `updates()` dot when an app update is waiting.
- **Solid layered design**: Concentric radii (`14px` column wells, `10px` elevated cards), iOS-style solid segmented controls, pointer-down press feedback, zero frosted glass, and automatic adaptation to every Herdr dark &amp; light theme via `theme()`. Pane headers with `program_background` compute WCAG-safe ink colors dynamically.
- **Instant bilingual switching**: Live `EN / 中` header toggle persisted via `shared("kanban.lang")`.
- **Instant search, active filter bar, &amp; remote machine badges**: Filter live by whitespace-separated multi-token AND keywords (e.g. `#auth login`, with live `shown/total` match counts inside Header and Archive search bars), space scope, priority, and tag — with per-chip `×` dismissal, unified zero-redundancy tag-only filtering, and a direct 1-click **Clear filters** CTA on empty filtered boards; remote `space.machine` chips appear only when remote Spaces are present.
- **macOS ready**: Honors `traffic_lights` safe inset automatically when `titlebar: "none"` is active.

---

## Screenshots

| Dark Mode (`graphite` · English · Split View) | Light Mode (`paper` · English · Split View) |
|---|---|
| ![Dark Mode](docs/kanban-dark-en.png) | ![Light Mode](docs/kanban-light-en.png) |

<details>
<summary><strong>More views: Full-Height Chinese Board · Archive · Settings › Look · Shortcuts</strong></summary>

<br />

**Full-Height Board View (Dark `graphite` · 简体中文)**

![Dark Chinese full-height board](docs/kanban-dark-zh.png)

**Archive Browser &amp; Restore (Dark `graphite` · English)**

![Archive browser](docs/kanban-archive-dark.png)

**6 native `Settings › Look` options (Dark `graphite` · English · Herdr `0.1.21`)**

![Settings Look options](docs/kanban-settings-look.png)

**Keyboard Shortcuts dialog (Light `paper` · 简体中文)**

![Keyboard shortcuts](docs/kanban-shortcuts-zh.png)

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
| **Human-owned completion** | Agent OSC 7501 `done` is shown as **Turn done** (with a one-click **Review** nudge in `In Progress` and a one-click **Done** nudge in `In Review`), never auto-moving a card into **Done**. |

---

## Installation

> Requires **Herdr Desktop** (verified on `herdr-app 0.1.21` + `herdr-core` with `hc 0.1.23`).

### One-Click AI Install Prompt

Copy and paste into **Claude Code / Codex CLI / Antigravity / Cursor / Qoder CLI** to install, validate, and keep your existing Herdr config untouched:

```text
Please install and verify YOIMIYA66/herdr-kanban into my Herdr Desktop setup:

1. Check that Herdr Desktop is installed (`herdr-app --version`, expected herdr-app 0.1.21 with hc 0.1.23, or verify `~/.config/herdr-app/` / `$HERDR_APP_HOME`).
2. Clone `https://github.com/YOIMIYA66/herdr-kanban.git` to a local workspace (or temp directory if I only want the installed mod).
3. Run the platform installer:
   - Windows: `pwsh -NoProfile -File .\scripts\install.ps1`
   - macOS / Linux: `sh ./scripts/install.sh`
4. Verify the installation with `herdr-app check ~/.config/herdr-app/mods/kanban` (and optionally `node scripts/verify.mjs`).
5. Guardrails: do NOT overwrite `~/.config/herdr-app/keys.json` or existing `kanban-tasks.json`. Ask me before adding optional keybindings (`ctrl-shift-l`, `alt-n`, `alt-f`, `alt-d`) to `keys.json`.
6. Once verified, remind me to switch to the `kanban` layout in Herdr Desktop via Settings -> Look or the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
```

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

Both installers back up any existing `kanban` layout/mod to `~/.config/herdr-app/backups/` before copying, never touch `keys.json`, and run `herdr-app check` when the CLI is on your `PATH`.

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

## Command Palette

The mod registers 15 commands, all listed in Herdr's Command Palette under **Kanban** and declared in [`mods/kanban/mod.json`](mods/kanban/mod.json):

| Mod command | Palette title | Action |
|---|---|---|
| `kanban.new` | Kanban: New Task | Open the New Task dialog |
| `kanban.ai_plan` | Kanban: AI Plan &amp; Organize | Open the AI Plan &amp; Organize dialog |
| `kanban.search` | Kanban: Search Tasks | Focus the header search input |
| `kanban.spaces` | Kanban: Switch Space | Open the anchored Space switcher |
| `kanban.toggle_changes` | Kanban: Toggle Changes Diff | Show or hide the `Changes` diff drawer in the dock |
| `kanban.toggle_files` | Kanban: Toggle Files Panel | Show or hide the `Files` drawer in the dock |
| `kanban.shortcuts` | Kanban: Keyboard Shortcuts | Open the `?` shortcuts dialog |
| `kanban.toggle_dock` | Kanban: Board / Split / Terminal | Toggle between Board focus and the last expanded dock mode |
| `kanban.toggle_density` | Kanban: Toggle Card Density | Switch between Comfortable and Compact cards |
| `kanban.select_mode` | Kanban: Toggle Multi-Select | Toggle batch multi-select mode on the board |
| `kanban.archive` | Kanban: Browse Archived Tasks | Open the Archive Browser |
| `kanban.undo` | Kanban: Undo Last Change | Undo the last board change (up to 10 steps) |
| `kanban.redo` | Kanban: Redo Last Change | Redo the last undone board change (up to 10 steps) |
| `kanban.lang` | Kanban: Switch Language (EN/中文) | Toggle between English and 简体中文 |
| `kanban.export_markdown` | Kanban: Export Board as Markdown | Copy the current board view as Markdown |

### Optional Keybindings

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

Any other `kanban:*` command from the table above can be bound the same way.

---

## Keyboard Shortcuts

Press `?` on the board to open the built-in dialog. The full reference lives in [`RECIPE.md`](RECIPE.md).

| Keys | Action |
|---|---|
| `↑ ↓ ← →` / `h j k l` | Select card (2D) |
| `Shift + ← / →` | Move card(s) across lanes |
| `Alt + ↑ / ↓` | Reorder card within column (also `Alt + j / k`) |
| `Shift + ↑ / ↓` | Extend multi-select up / down (also `Shift + j / k`) |
| `x` | Toggle multi-select on card |
| `Ctrl/⌘ + A` | Select all visible cards |
| `Del / ⌫` | Delete selected cards (2-step) |
| `Enter` | Run / Focus selected card |
| `Space` | Quick-Look selected card |
| `p` | Peek blocked terminal |
| `e` | Edit card |
| Right-click | Card context menu |
| `n` | Quick add in Todo (supports `#tag`, `!high`/`!med`/`!low`) |
| `a` | AI Plan &amp; Organize |
| `/` | Search (supports `#tag`) |
| `1 / 2 / 3` | Board / Split / Term workspace mode |
| `c` | Comfortable / Compact density |
| `Ctrl/⌘ + Z` | Undo last change (up to 10) |
| `Ctrl/⌘ + Shift + Z` | Redo last change (also `Ctrl + Y`) |
| `Ctrl/⌘ + Shift + C` | Export current board as Markdown |
| `Ctrl/⌘ + Enter` | Save / launch active dialog |
| `?` | Open this shortcuts dialog |
| `Esc` | Clear selection / close |

---

## Settings › Look Options

The layout ships 6 native options, edited live in **Settings › Look** with no JSON required:

| Option | Choices (default first) | What it does |
|---|---|---|
| **Pane gaps** | `Seamless` · `4` · `8` · `12` | Switch between a seamless fused terminal sheet and floating rounded cards. |
| **Inactive pane fade** | `Subtle` · `Off` | Softly dim unfocused split panes so the active agent stands out. |
| **Space marks** | `Color` · `Letter` | Show spaces with a status dot or a letter / emoji mark. |
| **Card density** | `Comfortable` · `Compact` | Default vertical density of Kanban cards. |
| **Motion** | `Smooth` · `Reduced` | Use smooth native GPUI springs and subtle attention pulses, or instant transitions. |
| **Blocked card preview** | `On` · `Off` | Show the latest terminal line directly on blocked cards when attached. |

---

## Repository Structure

```text
herdr-kanban/
├── README.md                    # English README
├── README.zh-CN.md              # Simplified Chinese README
├── RECIPE.md                    # Herdr gallery recipe (English)
├── RECIPE.zh-CN.md              # Herdr gallery recipe (简体中文)
├── CHANGELOG.md                 # Release history (Keep a Changelog)
├── CONTRIBUTING.md              # Setup, invariants, and PR checklist
├── preview.png                  # Herdr gallery cover image
├── docs/                        # Sanitized screenshots (dark / light, EN / 中文)
├── layouts/kanban.json          # Native layout (header + board + fused terminal dock) and 6 Look options
├── mods/kanban/
│   ├── main.js                  # Kanban View lifecycle, persistence/sync, undo stack, quick-add, and role dispatcher
│   ├── actions.js               # Archive, starter tasks, task/terminal launch, handoff, worktree, editor, and card-menu actions
│   ├── batch.js                 # Multi-select state, column priority sort, batch actions, and board keyboard controller
│   ├── board.js                 # 4-column board canvas, column headers, inline Quick-Add, and welcome/empty states
│   ├── board-bars.js            # Unified Tag Bar, Active Filter Strip, unlinked agents, starter strip, Batch Action Toolbar, and Undo strip
│   ├── card.js                  # Task card renderer (priority, tags, live status, elapsed age, whisper preview, drag hooks)
│   ├── ui.js                    # Shared state keys, Herdr runtime helpers, and solid GPUI UI primitives
│   ├── chrome.js                # Header bar, Space switcher, scrollable dock new-menu, stacked terminal dock, and pane header
│   ├── editor.js                # Task editor modal and AI Plan & Organize launcher
│   ├── overlays.js              # Card context menu, Archive browser, Reviewer handoff, Quick-Look, and Shortcuts
│   ├── store.js                 # Pure domain logic (schema, subtasks, templates, Markdown export, tags, search, batch ops, DAG, undo stack, AI prompts)
│   ├── layout-math.js           # Zero-import pure geometry, spring-scroll physics, color/satin-surface math, and grapheme utilities
│   ├── i18n.js                  # English & Simplified Chinese dictionary
│   ├── mod.json                 # Mod manifest with 15 Command Palette commands
│   ├── arrow-down-wide-narrow.svg # Monochrome sort icon for per-column priority sorting
│   ├── sparkle.svg              # Monochrome 4-point star icon for AI Plan & Organize
│   ├── chevron-up.svg           # Monochrome upward chevron for the open Space switcher
│   └── preview.svg              # Settings -> Look preview thumbnail
├── scripts/                     # Safe install/uninstall scripts + unified verify.mjs gate
├── tests/                       # 205 zero-dependency Node.js tests (store, batch-tags, renderers, controller, helpers)
└── .github/                     # CI workflow, Issue forms, and PR template
```

---

## Uninstall &amp; Local Verification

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
node scripts/verify.mjs              # Mirrors CI (tests, JSON, security, #hex, SVG, installer parity, doc links)
node scripts/verify.mjs --with-herdr # Also runs: herdr-app check ./mods/kanban
```

---

## License

[MIT](LICENSE)
