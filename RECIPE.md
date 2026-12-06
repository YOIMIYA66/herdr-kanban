# Kanban

A pure native GPUI Kanban task board and stacked live terminal dock for Herdr Desktop, with automatic agent discovery, DAG dependency guardrails, coupled task-to-terminal lifecycle cleanup, and built-in English / Simplified Chinese switching.

![Kanban](preview.png)

This file is the brief: enough for an agent to build Kanban from an empty folder. The files beside it are one verified build of it. If they do not fit your Herdr version or you want to adapt them, rebuild from here.

## What you see

Three bands stacked vertically across the window (`titlebar: "none"`, `traffic_lights: [12, 16]` on macOS, inheriting the user's dark or light `theme()` and fonts from `settings.json` with solid surfaces and no `window_blur`):

1. **The header** (`52px`, `chrome`, `window_drag: true`):
   - Left: a compact three-bar `accent` mark, an interactive Space switcher button (`<space> ▾`, opening a Space picker popup with `Open folder…`, `New space`, and conditional remote-machine badges when remote Spaces exist), an iOS-style solid segmented scope control (`All` / `Space`), and a segmented priority filter (`All` / `H` / `M` / `L`).
   - Right: an inline live search box (`156px`), a live `EN / 中` language toggle, a quiet monochrome 4-point star `AI Plan & Organize` button (`mods/kanban/sparkle.svg`), a primary `+ Task` button (`solid` / `solid_foreground`), a `Main` layout return button, a Settings gear icon, and native window controls on Windows/Linux (`window()?.buttons`). On macOS with `titlebar: "none"` and not fullscreen, the left edge reserves `(traffic_lights[0] + 66) / zoom` px.
2. **The board** (`weight: 58`, `min: 180px`, `canvas`):
   - Four equal columns (`rounded(14)`, `chrome` well with `1px` `border` and `12px` gaps): **Todo** (`dim`), **In Progress** (`working`), **In Review** (`accent`), and **Done** (`ansi2`). Each column header shows a status dot, title, layout-shift-free count badge (`min_w(20)`), and scrolls independently.
   - Only **Todo** has a `+` button that toggles an inline single-line quick-add input directly below the header (`Enter` creates and keeps focus; `square-pen` promotes draft text into the full editor; `Esc` collapses). **Done** has a 2-click Archive button (`archive.svg`) when completed cards exist.
   - Task cards (`rounded(10)`, `surface`, hover `raised`, `1px` `border`, concentric with the column well, `cursor_grab` / `cursor_grabbing` during drag, supporting **Comfortable** and **Compact** density):
     - Row 1: task ID (`T-1`), quiet executor chip (`Claude Code`, `Codex`, `Shell`, etc.), optional remote machine chip when Compact, and live runtime status on the right (`Needs you`, `Working` spinner, `Turn done`, `Idle`, `Starting`, `Terminal open`, or active program name) with a quiet live elapsed age (`· <1m`, `· 4m`, `· 2h`) from native `TabInfo.working_since` / `changed_at`.
     - Row 2: a `3×14px` (`3×12px` Compact) rounded priority capsule (`blocked` / `working` / `idle`, or `ansi2` in Done) beside the semibold truncated title.
     - Row 3 (conditional): red dependency warning (`Waiting on T-x`) when blocked (always kept visible even in Compact mode), otherwise truncated notes (hidden in Compact), optional space name when viewing `All` across multiple spaces, and conditional remote machine chip (`space.machine`).
     - Row 4: quiet ghost icons on the left (`<`, `>`, edit pencil) and focused right action(s): `Run` / `Re-run` / `Focus` / `Blocked`, a native `Peek` (`run("terminal.peek")`) pill strictly on `blocked` cards, `Review` nudge when an In Progress agent finishes a turn; `Done` cards show `Reopen` and, if a terminal is still alive, a warning `Close term` button.
   - Bottom edge strips (zero layout shift on columns): a slim `32px` **Unlinked agents** strip when live agents have no matching card, and a slim `30px` **External update** strip (`Board updated externally (+N · ~M) · Undo · ×`) whenever `watchFolder(appHome())` applies an external/AI edit.
3. **The stacked terminal dock** (`workspace`, `weight: 42`, `min: 52px`, `padding: [8, 14]`):
   - A `38px` rounded dock rail (`chrome`, `rounded(10)`): left live status + active terminal count pill (`N active` or `X here · Y total`), horizontally scrollable stacked tab pills for every tab in the active Space (each with live status dot/spinner, program icon, title, and inline `×` close), and right controls (`+` new-menu, right split, `Comfortable / Compact` density toggle icon, and a 3-mode workspace switch: `Board` / `Split` / `Term` corresponding to `54px` collapsed / `58:42` / `28:72`).
   - Below the rail: `content: { tab: "active" }` with `10px` rounded panes and `30px` headers showing program icon, name, optional Git branch pill, `cwd`, live OSC status, pane zoom, and pane close. Collapsing hides `live-terminals` and resizes `workspace` to `54px`, giving ~90% of the window to the board.

## How it behaves

- **Local persistence & live external reactivity**: Tasks and archived completed items are saved atomically in `${appHome()}/kanban-tasks.json` (`version: 2`) using compare-and-swap `readTextFile` / `writeTextFile` with 3 retries. Native `watchFolder(appHome())` hot-reloads external edits (ignoring our own CAS writes via FNV-1a fingerprinting), deterministically sanitizes dangling or cyclic `dependsOn` edges via `sanitizeDependencies`, protects the board from corrupt JSON without overwriting disk, and keeps a memory-only snapshot for 1-click **Undo**.
- **Pure-native AI Plan & Organize**: Clicking the monochrome 4-point star button opens an iOS-solid dialog (`Plan` / `Organize` / `From Repo`) that dispatches any locally installed agent via native `tab.new` into the dock with a strict v2 schema + safety prompt pointing to `kanban-tasks.json` (zero network, zero `exec`, zero API keys). Watch the agent work transparently in the dock; as soon as it writes the JSON file, the board updates live with a 1-click Undo strip.
- **Disciplined workflow & DAG dependencies**:
  - New tasks always start in `todo`.
  - Editing dependencies prevents direct and transitive cycles (`wouldCycle`).
  - Tasks with unfinished dependencies cannot be started or moved/dragged into `in_progress`.
- **Drag-and-drop**: Dragging a card body over another column moves it on release; dragging over another card draws a `2px` `accent` drop line above that card and moves/reorders it right before the target (works both across columns and within the same column). Double-clicking a card opens the editor.
- **Zero-config executor discovery**: Uses `knownAgents()` (seeded immediately from `shared("new-menu.agents")`) to list every installed agent in the user's Herdr setup plus plain `Shell`. Clicking **Run** expands the dock, starts a tab named `<id> <short title>` with the executor's `run` argv, passes the task prompt only if notes are non-empty, moves `todo` cards to `in_progress` (or `in_review` for review-named executors), and saves `tabName`. Editing a linked task offers **Unlink terminal** so the same card can be re-run with another executor.
- **Real-time 3-source status**: Matches each task against `agents()`, `panes()`, and `terminals()` (scoped to `task.spaceId` when set) so status updates immediately without waiting exclusively on OSC 7501. OSC 7501 `done` is shown as **Turn done**, never automatically moving a card to **Done**.
- **Coupled task ↔ terminal cleanup**:
  - Deleting a task that has a live linked terminal prompts **Delete + close term** on the second click and closes that tab cleanly (opening a fallback tab first if it was the last tab in its Space, so the Space itself is not closed).
  - Archiving `Done` tasks closes any lingering terminals linked to those archived cards.
- **Mod commands (`nextCommand()`)**: `kanban.new`, `kanban.ai_plan`, `kanban.search`, `kanban.toggle_dock`, `kanban.lang`.

## Built from

- **Layout** (`layouts/kanban.json`): root `column` with `titlebar: "none"`, `traffic_lights: [12, 16]`, `preview: "mods/kanban/preview.svg"`, and three children: `kanban-header`, `kanban-board`, and `workspace` (`workspace-title` + `live-terminals`).
- **One mod split cleanly into three ES modules** (`mods/kanban/`):
  - `main.js`: single `View` class dispatched by `props().role` (`header`, `space-picker`, `terminals`, `pane`, `editor`, `ai-planner`, or default board).
  - `store.js`: pure, zero-runtime-import domain logic (`normalizeStore`, `sanitizeDependencies`, `wouldCycle`, `unmetDepsOf`, `canMoveTask`, `moveOrReorderTask`, `filterTasks`, `archiveDoneTasks`, `formatElapsedAge`, `resolveLiveElapsedSince`, `fingerprintText`, `summarizeStoreDiff`, `buildAiPlannerPrompt`).
  - `i18n.js`: English (`en`) and Simplified Chinese (`zh`) string dictionary.
  - `mod.json`: `{ "place": "none" }`, plus `preview.svg` and monochrome `sparkle.svg`.
- **Herdr APIs used**: `agents`, `spaces`, `panes`, `terminals`, `focused`, `props`, `run`, `theme`, `window`, `layout`, `settings`, `knownAgents`, `openOverlay`, `closeOverlay`, `pickFolder`, `setAgentOrder`, `appHome`, `readTextFile`, `writeTextFile`, `watchFolder`, `shared`, `setShared`, `checking`, `notify`, `nextCommand`.
- **Security invariants**: zero network requests (`fetch`, `WebSocket`), zero external process execution (`exec`, `hc`), zero third-party dependencies, and no file writes outside `${appHome()}/kanban-tasks.json`.

## Watch out

- **No network or shell execution**: Worktree creation, Git diffs, and PR actions stay in Herdr's native menus/panels rather than being re-implemented with `exec()` inside this mod.
- **No external keys overwritten**: Installing this layout does not touch `keys.json`; optional shortcuts (`kanban:new`, `kanban:search`, `kanban:toggle_dock`, `kanban:lang`, and `layout.switch:kanban`) can be added manually.
- **Name clash**: If you already have a `kanban` layout or mod, rename `layouts/kanban.json`, `mods/kanban/`, and the `mod` / `preview` references before installing.
- **Guard side effects during check**: All file reads/writes, `knownAgents()`, and `nextCommand()` loops are guarded with `if (checking()) return;` so `herdr-app check` stays clean.

## Done when

- `herdr-app check mods/kanban` exits `0` with no errors or warnings.
- `node --test tests/store.test.mjs` passes all unit tests (i18n key parity, v1→v2 migration, DAG cycle detection, dependency blocking, same-column reorder, search/filter, Done archiving).
- Creating a task places it in **Todo**; dragging across and within columns persists across restarts via `kanban-tasks.json`.
- Launching a task opens its tab in the stacked terminal dock, reflects live runtime status on the card, and deleting or archiving the task cleanly closes its linked terminal without closing the host Space.
- Switching between `EN / 中`, dark and light themes, collapsing/expanding the terminal dock, and switching to `main` and back all work with zero `.error` files.
