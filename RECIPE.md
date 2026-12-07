# Kanban

A pure native GPUI Kanban task board and seamless fused terminal dock for Herdr Desktop `0.1.20` (`hc 0.1.23`), with automatic agent discovery, DAG dependency guardrails, full keyboard navigation, Quick-Look / reviewer handoff / Archive, a 10-step undo stack, coupled task-to-terminal lifecycle cleanup, and built-in English / Simplified Chinese switching.

![Kanban](preview.png)

This file is the brief: enough for an agent to build Kanban from an empty folder. The files beside it are one verified build of it. If they do not fit your Herdr version or you want to adapt them, rebuild from here.

## What you see

Three bands stacked vertically across the window (`titlebar: "none"`, `traffic_lights: [12, 16]` on macOS, inheriting the user's dark or light `theme()` and fonts from `settings.json` with solid surfaces and no `window_blur`):

1. **The header** (`kanban-header`, `52px`, `chrome`, `window_drag: true`, `1px` bottom border):
   - Left: a compact three-bar `accent` mark and a Space switcher button (`28px` tall, `rounded(7)`) showing the active space's mark, name, optional machine chip, and a chevron. The mark is a status dot or a letter depending on **Space marks**; a `WSL · <distro>` chip appears when Herdr reports a WSL distro and the active space is local.
   - Middle: an iOS-style solid segmented scope control (`All` / `Space`) and a segmented priority filter (`All` / `H` / `M` / `L`). Both use a sliding ceramic thumb driven by native GPUI springs when **Motion** is `Smooth`.
   - Right: an inline live search box (`156px`, smoothly expanding to `204px` on focus/non-empty query with `Esc` clearing and returning focus to the board) with a clear button, a live `EN / 中` language toggle, a quiet monochrome 4-point star `AI Plan & Organize` button (`mods/kanban/sparkle.svg`), a primary `+ Task` button, a `Main` layout return button, a Settings gear, and native window controls on Windows/Linux (`window()?.buttons`). On macOS with `titlebar: "none"` and not fullscreen, the left edge reserves `(traffic_lights[0] + 66) / zoom` px.
   - Bottom edge: a `2px` completion hairline spanning the header. Its width tracks the share of tasks that reached `Done`, and its color is `accent` until every task is done, then `ansi2` (emerald).
2. **The board** (`kanban-board`, `weight: 58`, `min: 180px`, `canvas`, `focusable: true`):
   - Four equal columns (`rounded(14)`, `chrome` well with `1px` `border` and `12px` gaps): **Todo** (`dim`), **In Progress** (`working`), **In Review** (`accent`), and **Done** (`ansi2`). Each column header shows a status dot, title, layout-shift-free count badge (`min_w(20)`), and scrolls independently.
   - Only **Todo** has a `+` button that toggles an inline single-line quick-add input directly below the header (`Enter` creates and keeps focus; `square-pen` promotes draft text into the full editor; `Esc` collapses). **Done** has an Archive Browser history button (`clock.svg`) when archived items exist and a 2-click Archive button (`archive.svg`) when completed cards exist.
   - On a truly fresh board (`!shared("kanban.welcomeSeen")`, no tasks, nothing archived, `nextSeq <= 1`, no search), the Todo column shows a one-time dismissible (`×`) **welcome card**: *Start your agent workflow* with **Scan this repo with AI** and **Load 4 starter tasks**. Dismissing, acting on it, or creating any task records `kanban.welcomeSeen = true` so it never returns after clearing the board.
   - Task cards (`rounded(10)`, `surface`, hover `raised`, `1px` `border`, concentric with the column well, `cursor_grab` / `cursor_grabbing` during drag, supporting **Comfortable** and **Compact** density):
     - Row 1: task ID (`T-1`), quiet executor chip (`Claude Code`, `Codex`, `Shell`, etc.), optional remote machine chip when Compact, and live runtime status on the right (`Needs you`, `Working` spinner, `Turn done`, `Idle`, `Starting`, `Terminal open`, or active program name) with a quiet live elapsed age (`· <1m`, `· 4m`, `· 2h`) from native `AgentInfo.since` / `TabInfo.working_since` / `changed_at`. Blocked status dots breathe with a slow opacity pulse under `Smooth` motion.
     - Row 2: a `3×14px` (`3×12px` Compact) rounded priority capsule (`blocked` / `working` / `idle`, or `ansi2` in Done) beside the semibold truncated title.
     - Row 3 (conditional): red dependency warning (`Waiting on T-x`) when blocked (always kept visible even in Compact mode); when **Blocked card preview** is `On`, the latest terminal line of a blocked card's attached terminal; otherwise truncated notes (hidden in Compact), optional space name when viewing `All` across multiple spaces, and conditional remote machine chip (`space.machine`).
     - Row 4: quiet hover-revealed ghost icons on the left (`<`, `>`, edit pencil) and focused right action(s): `Run` / `Re-run` / `Focus` / `Blocked`, a native `Peek` (`run("terminal.peek")`) pill strictly on `blocked` cards, `Review` nudge when an In Progress agent finishes a turn; `Done` cards show `Reopen` and, if a terminal is still alive, a warning `Close term` button. Hovered, selected, and focused cards lift with `shadow_2xs` / `shadow_xs`.
   - Bottom edge strips (zero layout shift on columns): a slim `32px` **Unlinked agents** strip when live agents have no matching card; a slim `32px` **Starter samples** strip (`N starter sample(s) on board · Clear samples · ×`) while untouched `starter: true` tasks exist; and a slim `32px` **Undo / Redo** strip after any change (for example `Move task T-3 · 2 undo steps · Undo · Redo · ×`, or `Board updated externally (+N · ~M) · Undo · ×`). The strip auto-dismisses after 8 seconds (15 for external edits, 6 after undo/redo); the stacks stay.
3. **The workspace** (`workspace`, `weight: 42`, `min: 52px`, `padding: [8, 14]`, `gap: 8`):
   - A `38px` dock rail (`workspace-title`, `chrome`, `radius: 10`, `1px` `border`): left live status + active terminal count pill (`N active` or `X here · Y total`) and, when agents are blocked, a `Needs you · N` pill that peeks the next blocked terminal; horizontally scrollable stacked tab pills for every tab in the active Space (each with live status dot/spinner, program icon, title, and inline `×` close); right controls (`+` new-menu, right split, Files drawer, Changes drawer, `Comfortable / Compact` density toggle, and a 3-mode segmented switch: `Board` / `Split` / `Term`).
   - Below the rail, the **Seamless Fused Sheet** (`dock-sheet`, a `row` with `11px` outer corners painted onto `canvas`):
     - `live-terminals`: `content: { tab: "active" }`. Panes are divided by a `1px` line; the focused pane gets a `1px` `accent` outline and unfocused panes take a `0.14` veil unless **Inactive pane fade** is `Off`. Each pane has a `32px` header rendered by the Kanban mod (`role: "pane"`) with `program_background: true`, so the header takes the program's color and computes a WCAG-safe ink color for it.
     - `inspector` (`348px`, hidden until opened): a stack holding Herdr's bare **Files** and **Changes** panels (`{ "mod": "files", "props": { "bare": true } }` and `{ "mod": "changes", "props": { "bare": true } }`), separated from the terminals by a single `1px` divider.
   - Collapsing hides `live-terminals` and resizes `workspace` to `54px`, giving ~90% of the window to the board.

### Settings › Look options

The layout declares six native options, read by the mod through `layoutOptions()`:

| Option | Choices | Default | Effect |
|---|---|---|---|
| Pane gaps | `Seamless` / `4` / `8` / `12` | `Seamless` | `4`–`12` give the sheet, panes, and inspector a `canvas` background with `11px` rounded cards and the chosen gap instead of one fused sheet. |
| Inactive pane fade | `Subtle` / `Off` | `Subtle` | `Off` sets `pane.veil` to `0`. |
| Space marks | `Color` / `Letter` | `Color` | Space mark rendered as a status dot or as a letter. |
| Card density | `Comfortable` / `Compact` | `Comfortable` | Default card density; the dock rail toggle still overrides it live. |
| Motion | `Smooth` / `Reduced` | `Smooth` | `Smooth` enables GPUI springs and pulses; `Reduced` makes transitions instant. |
| Blocked card preview | `On` / `Off` | `On` | Shows the latest terminal line on blocked cards with an attached terminal. |

## How it behaves

- **Local persistence & live external reactivity**: Tasks and archived completed items are saved atomically in `${appHome()}/kanban-tasks.json` (`version: 2`) using compare-and-swap `readTextFile` / `writeTextFile` with 3 retries. Native `watchFolder(appHome())` hot-reloads external edits (ignoring our own CAS writes via FNV-1a fingerprinting), deterministically sanitizes dangling or cyclic `dependsOn` edges via `sanitizeDependencies`, and protects the board from corrupt JSON without overwriting disk.
- **10-step unified undo / redo stack (`Ctrl/⌘ + Z`, `Ctrl/⌘ + Shift + Z` / `Ctrl + Y`, `kanban.undo`, `kanban.redo`)**: Every real board mutation pushes a deep-cloned `{ snapshot, kind, id, count, diff, at }` entry onto an in-memory `undoStack` capped at `MAX_UNDO_STEPS = 10` (`pushUndoEntry`, skipping no-ops via `hasStoreContentChanged`) and clears `redoStack`. Both stacks live on the board view only: just `{ rev, kind, id, count }` metadata travels through `shared()`, so no store snapshot is ever written to `shared.json`. Undoing pushes the pre-undo snapshot onto `redoStack`; redoing moves it back onto `undoStack`. Failed writes preserve both stacks, and neither ever closes a running terminal. Dismissing the strip or letting it auto-dismiss does not drop the stacks.
- **Keyboard navigation**: With the board focused, `↑ ↓ ← →` / `h j k l` move the 2D selection (`moveBoardSelection`) and the target column's `ScrollHandle.scroll_to_item` keeps the card visible. `Shift + ← / →` steps the selected card across lanes, `Enter` runs or focuses it (opens the editor on `Done`), `Space` opens Quick-Look, `p` peeks a blocked terminal, `e` edits, `n` toggles quick-add, `a` opens the AI planner, `/` focuses search, `1 / 2 / 3` set the workspace mode, `c` toggles density, `?` opens the shortcuts dialog, and `Esc` clears the selection. Board keys are suspended while the inline quick-add input has focus.
- **Anchored Space switcher**: Clicking the Space button opens a `kind: "popup"` overlay with `frame: "none"` positioned from the painted `e.bounds` of the button (`computeSpacePickerLayout`), so the card hangs directly below the header with zero occlusion; a zoom- and traffic-light-aware fallback is used when bounds are missing. While open, the trigger takes the `accent` border and shows `mods/kanban/chevron-up.svg`. Clicking the trigger again closes it, rows display per-space open task counts (`countOpenTasksBySpace`), the list scrolls beyond 6 visible rows, and `↑/↓/j/k/Enter/Esc` navigate it. Entries list every Space plus `Open folder…` and `New space`. The dock `+` menu likewise anchors above its trigger button via `computeDockMenuAnchor`.
- **Quick-Look (`role: "quick-look"`)**: A `560×520` dialog showing the task title, status, executor, and priority; prompt notes rendered with `TextView.markdown(...).raw_html(false)`; clickable `Waiting on` / `Unblocks` DAG chips with a `Back` control; and, when a terminal is attached, a 6-line live snapshot (`terminalRows()`, `extractTerminalTailLines`, monospaced `font_family`) with `Send Esc`, `Send Enter` (`run("terminal.send_key", ...)`) and `Peek` on blocked terminals.
- **Reviewer handoff (`role: "handoff"`)**: A `460×370` dialog that pre-selects an installed agent different from the task's builder, offers an optional focus note, and can open the `Changes` drawer. Confirming moves the card to `in_review`, switches its executor, and opens a review tab named by `buildReviewTabName` with the prompt from `buildReviewerPrompt`.
- **Worktree launch**: Available from the card context menu. Copies the task prompt to the clipboard when present, links the tab name on the card, and calls `openOverlay({ mod: "worktree", ... })` with the branch name from `buildWorktreeBranchName`. No `exec`.
- **Archive Browser (`role: "archive"`)**: A `540×470` dialog with live search (`filterArchivedTasks`), 1-click **Restore** to `Todo` (`restoreArchivedTask`), per-item delete (`removeArchivedTask`), and 2-click clear all.
- **Task Editor (`role: "editor"`)**: Title, notes, priority, executor, space, folder, and dependencies. Dropping files on the editor (`.on_drop()`) or clicking **Attach** (`pickFiles({ multiple: true })` inside `cx.spawn`) appends normalized, deduplicated workspace-relative paths to the prompt (`appendDroppedPathsToPrompt`). Saving an edited starter task clears `starter: true` so **Clear samples** keeps it.
- **Pure-native AI Plan & Organize (`role: "ai-planner"`)**: Clicking the monochrome 4-point star button opens a dialog (`Plan` / `Organize` / `From Repo`) that dispatches any locally installed agent via native `tab.new` into the dock with a strict v2 schema + safety prompt pointing to `kanban-tasks.json` (zero network, zero `exec`, zero API keys). As soon as the agent writes the JSON file, the board updates live and the change is undoable.
- **Disciplined workflow & DAG dependencies**:
  - New tasks always start in `todo`.
  - Editing dependencies prevents direct and transitive cycles (`wouldCycle`).
  - Tasks with unfinished dependencies cannot be started or moved/dragged into `in_progress`.
- **Drag-and-drop & card context menu**: A drag only arms after the pointer moves `5px` (`hasExceededDragDeadzone`), and `.on_window_mouse_move` / `.on_window_mouse_up` clear any stuck drag even when the pointer leaves the board. Dragging a card body over another column moves it on release; dragging over another card draws a `2px` `accent` drop line above that card and moves/reorders it right before the target. Double-clicking a card opens the editor; right-clicking opens an elevated `frame: "none"` card context menu (`role: "card-menu"`) with spring reveal and `↑/↓/j/k/Enter/Esc` keyboard navigation synced with pointer hover.
- **Zero-config executor discovery**: Uses `knownAgents()` (seeded immediately from `shared("new-menu.agents")`) to list every installed agent in the user's Herdr setup plus plain `Shell`. Clicking **Run** expands the dock, starts a tab named `<id> <short title>` with the executor's `run` argv, passes the task prompt only if notes are non-empty, moves `todo` cards to `in_progress` (or `in_review` for review-named executors), and saves `tabName`. Editing a linked task offers **Unlink terminal** so the same card can be re-run with another executor.
- **Real-time 3-source status**: Matches each task against `agents()`, `panes()`, and `terminals()` (scoped to `task.spaceId` when set) so status updates immediately without waiting exclusively on OSC 7501. OSC 7501 `done` is shown as **Turn done**, never automatically moving a card to **Done**. The board also calls `setBadge` (number of blocked agents) and `setWindowTitle` (`Herdr Kanban · 2 needs you · 1 working`) and clears both on close.
- **Coupled task ↔ terminal cleanup**:
  - Deleting a task that has a live linked terminal prompts **Delete + close term** on the second click and closes that tab cleanly (opening a fallback tab first if it was the last tab in its Space, so the Space itself is not closed).
  - Archiving `Done` tasks closes any lingering terminals linked to those archived cards.
- **Mod commands (`nextCommand()`)**: all 13 commands declared in `mods/kanban/mod.json`: `kanban.new`, `kanban.ai_plan`, `kanban.search`, `kanban.spaces`, `kanban.toggle_changes`, `kanban.toggle_files`, `kanban.shortcuts`, `kanban.toggle_dock`, `kanban.toggle_density`, `kanban.archive`, `kanban.undo`, `kanban.redo`, `kanban.lang`.

## Built from

- **Layout** (`layouts/kanban.json`): root `column` with `titlebar: "none"`, `traffic_lights: [12, 16]`, `preview: "mods/kanban/preview.svg"`, six `options` (`pane_gaps`, `pane_veil`, `space_marks`, `card_density`, `motion`, `blocked_preview`), and three children: `kanban-header`, `kanban-board`, and `workspace` (`workspace-title` + `dock-sheet` containing `live-terminals` and `inspector`).
- **One mod split cleanly into acyclic ES modules** (`mods/kanban/`):
  - `main.js`: single `View` class managing lifecycle, store mutations, board rendering, and role dispatch across `header`, `space-picker`, `card-menu`, `terminals`, `pane`, `editor`, `ai-planner`, `quick-look`, `handoff`, `archive`, `shortcuts`, and default `board`.
  - `ui.js`: shared state keys, Herdr runtime helpers, and reusable GPUI UI primitives (`segmented`, `headerBtn`, `ghostIconBtn`, `cardPillBtn`, `winBtn`, `sheetSectionLabel`, `sheetPill`, `sheetFooterBtn`).
  - `chrome.js`: `renderHeader`, `renderSpacePicker`, `renderTerminalsBar`, and `renderPaneHeader`.
  - `editor.js`: `renderEditor` and `renderAiPlanner`.
  - `overlays.js`: `renderCardMenu`, `renderArchive`, `renderHandoff`, `renderQuickLook`, and `renderShortcuts`.
  - `store.js`: pure, zero-runtime-import domain logic (`normalizeStore`, `sanitizeDependencies`, `wouldCycle`, `unmetDepsOf`, `canMoveTask`, `moveOrReorderTask`, `moveBoardSelection`, `filterTasks`, `archiveDoneTasks`, `pushUndoEntry`, `popUndoEntry`, `cloneStoreSnapshot`, `hasStoreContentChanged`, `hasExceededDragDeadzone`, `duplicateTaskInStore`, `formatElapsedAge`, `resolveLiveElapsedSince`, `fingerprintText`, `summarizeStoreDiff`, `buildAiPlannerPrompt`, `pickDefaultReviewer`, `buildReviewTabName`, `buildReviewerPrompt`, `buildWorktreeBranchName`, `filterArchivedTasks`, `restoreArchivedTask`, `removeArchivedTask`, `buildStarterTasks`, `shouldShowWelcomeCard`, `clearStarterTasks`, `appendDroppedPathsToPrompt`, `extractTerminalTailLines`, `computeDockMenuAnchor`, `countOpenTasksBySpace`, `computeSpacePickerLayout`, `computeSegmentedThumbGeometry`, `computeCompletionProgress`, `computeProgramInkColors`, `formatSpaceMark`, `formatWindowTitle`, `summarizeBoardActivity`).
  - `i18n.js`: English (`en`) and Simplified Chinese (`zh`) string dictionary (`DICT`, `tr`, `normalizeLang`).
  - `mod.json`: `{ "place": "none", "focusable": true }` plus the 13-command `palette`; assets include `preview.svg` (`Settings › Look` thumbnail) plus monochrome `currentColor` icons `sparkle.svg` and `chevron-up.svg`.
- **Imports**:
  - `gpui-kit`: `View`, `div`, `svg`, `image`.
  - `gpui-base`: `h_flex`, `v_flex`, `InputState`, `Input`, `TextareaState`, `Textarea`, `ScrollHandle`, `TextView`.
  - `herdr`: `agents`, `spaces`, `panes`, `terminals`, `focused`, `props`, `run`, `theme`, `window`, `layout`, `settings`, `knownAgents`, `openOverlay`, `closeOverlay`, `pickFolder`, `pickFiles`, `setAgentOrder`, `appHome`, `readTextFile`, `writeTextFile`, `shared`, `setShared`, `checking`, `notify`, `nextCommand`, `watchFolder`, `setBadge`, `setWindowTitle`, `layoutOptions`, `home`, `terminalRows`.
- **Security invariants**: zero network requests (`fetch`, `WebSocket`), zero external process execution (`exec`, `hc`), zero third-party dependencies, no static `#hex` color literals in `mods/kanban/*.js` or custom monochrome icon SVGs, and no file writes outside `${appHome()}/kanban-tasks.json`.

## Watch out

- **No network or shell execution**: Worktree creation, Git diffs, and PR actions stay in Herdr's native dialogs and panels rather than being re-implemented with `exec()` inside this mod.
- **No external keys overwritten**: Installing this layout does not touch `keys.json`; optional shortcuts (`layout.switch:kanban` and any `kanban:*` command) can be added manually.
- **Name clash**: If you already have a `kanban` layout or mod, rename `layouts/kanban.json`, `mods/kanban/`, and the `mod` / `preview` references before installing. The installer backs up any previous copy to `backups/kanban-<timestamp>/`.
- **Guard side effects during check**: All file reads/writes, `knownAgents()`, and `nextCommand()` loops are guarded with `if (checking()) return;` so `herdr-app check` stays clean.
- **Undo is in memory only**: Reloading the layout or restarting Herdr empties the undo stack. Nothing is persisted beyond `kanban-tasks.json`.

## Done when

- `herdr-app check mods/kanban` exits `0` with no errors or warnings.
- `node scripts/verify.mjs --with-herdr` exits `0` with all 58 unit tests and `herdr-app check` passing.
- Creating a task places it in **Todo**; dragging across and within columns persists across restarts via `kanban-tasks.json`; `Ctrl/⌘ + Z` reverts the move without touching a running terminal.
- Launching a task opens its tab in the seamless dock, reflects live runtime status on the card, and deleting or archiving the task cleanly closes its linked terminal without closing the host Space.
- `Space` opens Quick-Look, `?` opens the shortcuts dialog, and the Space switcher opens directly below its trigger button.
- Switching between `EN / 中`, dark and light themes, all six `Settings › Look` options, collapsing/expanding the terminal dock, and switching to `main` and back all work with zero `.error` files.
