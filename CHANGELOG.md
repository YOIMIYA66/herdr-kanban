# Changelog

All notable changes to **Herdr Kanban** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-12-22

Multi-agent workflow upgrade adding pure-local task checklists (`subtasks`), one-click Markdown export, local task templates (`templates`), keyboard same-column reordering (`Alt + ↑ / ↓`), a restrained `2px` end-of-column drop line, and pure leaf extraction of `layout-math.js`. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 172 to 205 checks across 18 tracked mod files.

### Added

- **Local Checklists / Subtasks (`subtasks`)** — added bounded local checklist items (up to 20 steps per task, 160 graphemes each) stored in `kanban-tasks.json` with search matching, store-diff tracking, unchecked reset on task duplication, clickable `✓ done/total` progress pills on task cards opening Quick Look directly, an inline checklist editor with `Enter` quick-add in the Task Editor, interactive checkboxes right inside Quick Look, and automatic inclusion of unchecked steps in agent launch prompts (`buildTaskLaunchPrompt`) and reviewer handoff prompts (#36).
- **One-click Markdown Export (`kanban.export_markdown`)** — added `formatBoardMarkdown` and `formatTaskMarkdown` (bilingual EN/ZH columns, priorities, `#tags`, dependencies, and nested `- [x]`/`- [ ]` subtasks) accessible via `Ctrl/⌘ + Shift + C`, the 15th Command Palette entry (`Kanban: Export Board as Markdown`), Tag/Filter/Batch bar export buttons, and Quick Look `Copy MD` (#36).
- **Local Task Templates (`templates`)** — added 3 localized built-in starter presets (`Bug Fix` / `修复缺陷`, `Code Review` / `代码评审`, `Refactor` / `重构整理`) plus up to 12 user-saved local templates in `kanban-tasks.json`, surfaced in a native GPU-spring horizontal Templates strip at the top of the Task Editor with 1-click prefill (preserving user-typed titles and falling back cleanly for uninstalled agents), inline `Save template` input, and hover `×` deletion for custom templates (#36).
- **Keyboard same-column reorder (`Alt + ↑ / ↓` / `Alt + j / k`) & `2px` end-drop indicator** — added `planWithinColumnReorder` (supporting both unfiltered and filtered columns) bound to `Alt + ↑ / ↓` and `Alt + j / k` with scroll reveal, updated the Shortcuts dialog (`736px`), and added a restrained `2px` accent drop indicator (`kb-drop-slot-end-<col>`) below the last card for same-column drag-to-end with clean hover propagation/clearing (#35, #36).

### Changed

- **Extracted zero-import `mods/kanban/layout-math.js` & internal deduplication** — extracted all 42 pure grapheme/shortcut, popup/header/batch geometry, spring-scroll physics, and color/satin-surface math exports (~765 lines) out of `mods/kanban/store.js` into a zero-import pure leaf module `mods/kanban/layout-math.js` (shrinking `store.js` from 2,550 to 1,832 lines while preserving compatibility re-exports), rewired internal UI/renderer modules to import directly from `./layout-math.js`, updated both installers (`18` tracked mod files), extracted shared `planPaneClose`, routed single-task deletes through `batchDeleteTasks`, and locked pure-leaf/acyclicity invariants in `tests/renderers.test.mjs` (#35, #36).

## [1.3.4] - 2026-12-22

Runtime safety hardening, multi-machine executor isolation, large-board hot-path performance optimizations, same-column drag-to-end reordering, unified batch-bar spring scrolling, and cross-platform installer/verifier fixes. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 152 to 172 checks.

### Fixed

- **Corrupt JSON reload & post-dispose async safety (`mods/kanban/main.js`)** — prevented corrupt `kanban-tasks.json` reads in `load()` from overwriting in-memory tasks with an empty store, showing a deduplicated corruption error toast on the board view instead; added `this.disposed` guards to `load()` `finally` and the `nextCommand()` loop (#34).
- **Space-safe bulk terminal cleanup (`mods/kanban/ui.js`, `mods/kanban/actions.js`, `mods/kanban/batch.js`)** — added `closeLinkedTerminals(tasks)` to snapshot spaces/panes/agents/terminals once, spawn a replacement tab whenever a batch archive/delete/clear would close every tab in a space, and isolate per-tab `tab.close` failures (#34).
- **Multi-machine executor resolution (`mods/kanban/main.js`, `mods/kanban/actions.js`)** — tracked `this.executorsMachine` and resolved cached/live agents per target Space machine in `resolveArgvForTask`, `runOrFocusTask`, and `launchInWorktree`; required non-empty `agent.run` and deferred worktree prompt clipboard copy + toast until store persistence succeeds (#34).
- **POSIX installer partial-backup abort & script checks (`scripts/install.sh`, `scripts/install.ps1`, `scripts/verify.mjs`)** — converted `[ -f ... ] && cp` / `[ -d ... ] && cp` in `install.sh` to `if ...; then ...; fi` blocks so `set -eu` no longer aborts when only one of layout or mod exists; propagated non-zero `herdr-app check` exit codes in `install.ps1`; auto-discovered monochrome icon SVGs in `verify.mjs` (#34).
- **Store, editor, overlay & multi-select edge cases (`mods/kanban/store.js`, `mods/kanban/editor.js`, `mods/kanban/overlays.js`, `mods/kanban/batch.js`, `mods/kanban/board-bars.js`, `mods/kanban/chrome.js`)** — deduplicated colliding task IDs in `normalizeStore` (active task wins); skipped no-op disk writes and undo entries when dropping a card immediately before its same-column successor; guarded `pickFiles()` rejections and double-click re-entry in the Task Editor; guarded Quick Look single-key hotkeys (`Space`/`Enter`/`e`/`p`/`r`) against `Ctrl/⌘` and `Alt`; normalized `Escape` checks case-insensitively; and closed `batchTagOpen` automatically when multi-selection empties (#34).

### Changed

- **Large-board hot-path performance (`mods/kanban/store.js`, `mods/kanban/ui.js`, `mods/kanban/board.js`, `mods/kanban/card.js`, `mods/kanban/chrome.js`, `mods/kanban/overlays.js`)** — cached a module-level `Intl.Segmenter` singleton with a UTF-16 length fast path in `sliceGraphemes`, `truncateGraphemes`, and `formatSpaceMark`; reduced `orderEligibleDependencies` from O(N²) to O(N + E) via single-pass reverse-dependency BFS; fixed `surfaceOf(t)` missing `hover`/`selected`/`muted`/`done` theme keys while switching to zero-allocation scalar equality; made `sheetPill` active alpha derivation lazy; introduced `buildLiveTaskIndex` + indexed `matchLiveTask` and pre-grouped `panesByTabId` in `tabStatusOf`; pre-grouped board columns once per render; hoisted `lang`/`smooth`/`showBlockedPreview` and single `executorLabel` lookup into `renderCard`; skipped hidden header `searchMatchCount` scans; hoisted `findUnblockedDependents` and routed Quick Look terminal tails through 500 ms `readCachedTailLines` (#34).
- **Same-column drag-to-end & batch-bar smooth scrolling (`mods/kanban/store.js`, `mods/kanban/main.js`, `mods/kanban/board.js`, `mods/kanban/board-bars.js`)** — added opt-in `appendToEnd` support to `moveOrReorderTask` so dropping a non-last card onto its own column background moves it to the end of the column; upgraded the Batch Action Toolbar's quick-tags and narrow-viewport action rows to native GPU-spring `renderHorizontalSpringStrip` scrolling (`batchTagScroll` / `batchActionsScroll`) (#34).

## [1.3.3] - 2026-12-22

Complete EN/ZH localization (including native terminal right-click menus, pane rename, and close confirmation), luminance-adaptive satin surface materials, unified GPU-spring scrolling, GPUI native arrow-key fixes, and dialog/menu micro-craft polish. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 137 to 152 checks.

### Added

- **Bilingual Terminal Context Menu & Rename Pane dialog (`terminal_menu: "kanban"`)** — wired Herdr's native `"terminal_menu": "kanban"` layout hook in `layouts/kanban.json` with pure `buildTerminalMenuItems` (`mods/kanban/store.js`), `renderTerminalMenu`, and `renderRenamePane` (`mods/kanban/overlays.js`), matching Herdr's native obsidian menu metrics (`t.popover`, `12.8px`, `h(31)`, `14px` icons, native right-aligned shortcuts, `↑/↓/j/k/Enter/Esc`) with full EN/ZH parity (`重命名` / `向右分屏` / `向下分屏` / `放大窗格`·`还原窗格` / `右键交给终端程序`·`恢复 Herdr 右键菜单` / `放回 {parent}` / `关闭窗格`) and zero board-focus stealing on close (#33).
- **Kanban-owned bilingual close confirmation (`planCloseAction` + `renderConfirm`)** — routed space/tab/pane close actions from the Dock tab bar (including middle-click close), Pane Header, and Terminal Context Menu through Kanban's own localized confirmation modal with Chinese quick-add priority shorthands (`!高`/`!中`/`!低`), localized elapsed-age units (`<1分`/`5分`/`2时`/`1天`), and EN/ZH dictionary key + placeholder parity tests (#33).
- **Theme-adaptive satin surface palette (`computeSurfacePalette`)** — derived dark & light satin elevation steps, translucent `#rrggbbaa` glass hairlines, borderless tonal controls, crimson destructive tint/solid confirmation states (with contrast-checked ink), and native `t.popover` / `t.hover` / `t.selected` popup materials with zero static `#hex` literals (#33).

### Changed

- **GPUI arrow keys, unified GPU-spring scrolling & hover gutters** — normalized GPUI native `up`/`down`/`left`/`right` arrow keys across board navigation, Quick Look, Space Picker, New Menu, Card Menu, and Terminal Context Menu; unified native GPU-spring smooth scrolling across Space Picker, New Menu, Dock Tabs, Tag Filter Bar, and Unlinked Agents Bar; replaced overlapping scrollbars with hover-mode `scrollableSection` gutters; unified `breathingDot` blocked indicators across cards, dock tabs, pane headers, and unlinked agents (#33).
- **Native popup frame, pane/card gestures, live hotkeys & dialog ergonomics** — switched `openCardMenu` to Herdr's native popup frame with language-aware width (`260px` ZH / `284px` EN), exact fitted height, `flex_1()` aligned `Move to`/`Priority` pills, and live hotkeys (`Space`, `x`, `e`, `p`, `Del`); added card selection on right-click, pane-header right-click menu & double-click rename, Quick Look `Enter` to Run/Focus, `Ctrl/⌘ + Enter` submit across every dialog, unified `p(20)` outer dialog padding, taller `40px`/`38px` vertically-centered `sheetTextField` inputs, click-anywhere input focus across Header/Quick-Add/Archive/Batch-Tag, and short-tooltip gating (#33).

## [1.3.2] - 2026-12-21

Native scrollable dock launcher with GPU-spring smooth scrolling, multi-token AND search, modular codebase split, and cross-platform script/test hardening. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 130 to 137 checks.

### Added

- **Kanban-owned dock `+` launcher (`role: "new-menu"`) with native GPU-spring smooth scrolling** — replaced the fixed-height (`491px`) built-in `new-menu` delegation with a bilingual (`EN` / `简体中文`) native GPUI popup that fits up to 6 agents snugly and switches to a bounded (`276×414`) internal scrollable list beyond 6 agents while keeping `Terminal` and `New space / Worktree` actions pinned; dynamically clamps upward height to clear the `52px` header bar in Split mode and flips downward into the terminal area in Term mode; converts discrete Windows mouse-wheel notches into fluid critically-damped native GPUI spring scrolling (`spring("top", ...)`) with rapid-flick acceleration, finger-glued touchpad tracking, a slim `4px → 5px` floating pill scrollbar in a dedicated `18px` right breathing gutter (with click/drag and top scroll hairline), keyboard `↑/↓/j/k/Enter/Esc` + `1–9` quick-launch, toggle-on-reclick, and automatic dock expansion from Board mode (#32).
- **Multi-token AND search** — added `tokenizeSearchQuery` and `matchesTaskSearch` across both Board and Archive search so space-separated queries such as `auth #bug codex` match all terms in any order (#31).

### Changed

- **Popup motion & hover-scroll polish** — unified origin-aware critically-damped entrance springs (`±5px`, `response: 135, damping: 1`) + `130ms ease-out` opacity (`0.15 → 1`) + press feedback across `new-menu`, `space-picker`, and `card-menu`; removed per-row `.on_hover(... cx.notify())` JS rebuilds and noisy short-label tooltips from `renderNewMenu` and `renderSpacePicker`, and added a decoupled `Scrollbar.vertical` breathing gutter to `renderSpacePicker` (#32).
- **Modular architecture & cross-platform verification hardening** — split `board.js` into `board.js`, `card.js`, and `board-bars.js`; split `main.js` into `main.js`, `batch.js`, and `actions.js`; split the monolithic test file into `tests/store.test.mjs`, `tests/batch-tags.test.mjs`, `tests/renderers.test.mjs`, `tests/controller.test.mjs`, and `tests/helpers.mjs` with auto-discovery in `scripts/verify.mjs`; enforced LF line endings on `scripts/*.sh` via `.gitattributes` and automated installer/untracked-file parity checks across all 17 tracked mod files (#30, #31).

## [1.3.1] - 2026-12-21

Micro-interaction polish, full keyboard-flow continuity, modular board renderer extraction, and refreshed sanitized `v1.3` showcase screenshots. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 117 to 130 checks.

### Added

- **Keyboard-flow continuity & quick actions** — added `Shift + Enter` / `Ctrl/⌘ + Enter` in inline Quick-Add to promote parsed title, `#tags`, and `!priority` straight to the full Task Editor without double-creating tasks; added `Shift + ← / →` multi-select batch stepping (evaluating DAG guardrails on a pre-step snapshot and keeping DAG-blocked cards selected for visibility); added `Backspace` / `Alt + ←` history-back and `← / →` (`[` / `]`) board-order card stepping with an `index/total` stepper in Quick-Look; added `/` search focus, smart `Esc` clear-then-close, and clickable `#tag` filtering in the Archive Browser; and added **Select for batch** plus single-card **Archive task** (on `Done` cards, closing any linked terminal and integrating with Undo/Redo) to the card context menu (#29).
- **Filter consistency, memory & visual clarity** — made `+ New Task` inherit active priority, active Space (`Space` scope), and active `#tag` while letting Quick-Add overrides win (`resolveEditorCreateDefaults`); surfaced a gentle notice whenever a newly created task is hidden by active filters (`isTaskVisibleUnderFilters`); auto-selected newly created, duplicated, or restored cards on the board; persisted the last chosen AI Planner agent via `shared("kanban.aiAgent")` alongside mode-specific placeholders (`Plan` / `Organize` / `From Repo`) that sync draft text across modes; added `5px` column-status micro-dots to Task Editor dependency pills; standardized all three Chinese AI Planner mode tabs (`拆解需求` / `整理看板` / `扫描项目`) to uniform `72px` widths; and folded compact `Undo` / `Redo` pills inside the Batch Action Toolbar while multi-select is active to avoid bottom-bar stacking (#29).

### Changed

- **Modular board renderer (`mods/kanban/board.js`) & refreshed gallery assets** — extracted `renderCard` and `renderBoard` (~2,000 lines) from `mods/kanban/main.js` into a strictly acyclic `mods/kanban/board.js` module (shrinking `main.js` from 4,974 to 2,945 lines with zero behavior changes), updated `scripts/install.ps1` and `scripts/install.sh` (13 tracked mod files), expanded acyclicity and smoke-render coverage in `tests/store.test.mjs`, and regenerated all sanitized dark/light EN/中文 `docs/kanban-*.png` screenshots and `preview.png` on Herdr `0.1.21` (#29).

## [1.3.0] - 2026-12-21

Large-scale board triage, pure-local tags, per-column priority sorting, batch operations, smart quick-add capture, and visual craft polish. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 82 to 117 checks.

### Added

- **Local tags & unified tag filtering** — added optional `tags` (up to 8 normalized, grapheme-safe labels per task, max 24 graphemes each) stored strictly in local `kanban-tasks.json`; surfaced a zero-overhead Tag Filter Bar (hidden when no tags exist) that unifies single-tag filtering with inline `shown / total` counts, 1-click clear, and orphaned `#tag 0 ×` recovery without stacking a redundant filter strip; added clickable two-tone `#tag` chips across cards, Quick Look, and Archive, `#tag` search matching across board and archive, and Task Editor tag management with a live `N / 8` counter, removable active `#tag ×` pills, deduplicated `Quick add` board-tag suggestions, and `Enter` in-place normalization (#28).
- **1-click per-column priority sorting** — added a monochrome `arrow-down-wide-narrow.svg` column header sort button (`High → Medium → Low`) that stably preserves manual tie order without disturbing other columns, enters an honest non-interactive disabled state when already sorted, and integrates with the 10-step Undo/Redo stack (#28).
- **Multi-select & responsive batch triage toolbar** — added `Ctrl/⌘ + Click`, `Shift + Click` inclusive column range selection, `Shift + ↑ / ↓` (and `Shift + j / k`) keyboard range multi-select, hover `Select` card checkboxes, tri-state per-column Select-All checkboxes (`none` / `partial` / `all`), `x`, `Ctrl/⌘ + A`, `Del / ⌫` 2-step batch delete, 4-layer `Esc` unwinding, and the `kanban.select_mode` Command Palette command (14 commands total). The spring-animated bottom Batch Action Toolbar supports atomic batch **Move** (with DAG dependency guardrails), batch **Priority (`H` / `M` / `L`)**, inline **Batch Tag** add/remove mode (with live tag-limit warnings and selection preservation), batch **Archive**, and 2-step `3.5s` confirmed **Delete** (closing linked terminals, stripping dangling `dependsOn`, and integrating with Undo/Redo), with responsive narrow/zoomed compaction (`computeBatchBarLayout`) and automatic hiding of the non-urgent Starter Strip while batch actions are active (#28).
- **Smart Quick-Add inline capture** — `n` / `+` Quick-Add now parses inline `#tag` labels and priority shorthands (`!high`, `!med`/`!medium`, `!low`, `!p1`/`!p2`/`!p3`) with live preview chips, preserves pure numeric references like `#123`, merges active tag and priority filters, and forwards parsed title, tags, and priority cleanly when expanding to the full Task Editor (#28).

### Changed

- **Visual craft, contrast & empty-state polish** — introduced unified two-tone `tagPill` chips (`#` muted, label crisp) with single-line card tag discipline under long/CJK tags; raised resting card footer icon contrast (`0.52 → 0.68`) for Light theme (`paper`) legibility; established 3 distinct visual states for checked, keyboard-focused, and live-selected cards; added live `shown/total` match counts inside Header and Archive search bars, per-chip `×` dismissal in the multi-filter strip, and a direct 1-click **Clear filters** CTA on empty filtered boards; aligned focus rings across all overlays, added honest disabled button styling in `ghostIconBtn` / `cardPillBtn`, guarded startup focus timers against disposal, and calibrated the 21-row Shortcuts dialog (`684px`) so every row fits cleanly without clipping (#28).

## [1.2.2] - 2026-12-21

Hotfix release resolving a GPUI render-phase focus error introduced in `v1.2.1`. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 81 to 82 checks.

### Fixed

- **Deferred focus & search-input mutations out of `render()`** — deferred `boardHandle.focus()` in `syncIfStale()` (`main.js`) and `activeSearch.focus()` / `searchInputs.set_value("")` in `renderHeader()` (`chrome.js`) into `cx.timer.after(0, ...)` tasks guarded by `this.disposed` and cancelled on `close()`, resolving Herdr GPUI's `FocusHandle.focus() cannot run during render or layout` re-render error banner when dismissing overlays (#26).

## [1.2.1] - 2026-12-21

Design-engineering visual polish, worst-case UI resilience, and execution/dialog lifecycle hardening. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`), with unit tests expanded from 68 to 81 checks.

### Fixed

- **Execution, editor, and lifecycle hardening** — guarded `runOrFocusTask` with `runBusy` and auto-repeat `Enter` filtering to prevent duplicate agent launches; re-validated fresh store state before launching so stale card menus cannot revert `Done` cards or bypass newly added dependencies; enforced the DAG dependency guardrail inside `saveEditor` and cleared stale `folder` bindings when switching back to `Active space`; fixed `deleteEditorTask` closing a linked terminal when a task was already removed externally; auto-reset destructive `confirmDelete` prompts after 3.5 s across Editor and Card Menu; wrapped async dialog/archive mutations in `try/finally` with disposal guards; skipped no-op priority writes in the card context menu; trimmed `dependsOn` IDs, floored non-integer `nextSeq` values, and made tab-name slicing grapheme-safe in `store.js` (#24).

### Changed

- **Dialog, contrast, focus & ultra-narrow polish** — pinned Editor and AI Planner validation errors above the footer divider so errors never hide below the scroll fold; added crisp `1px` borders to sliding segmented-control thumbs for Light theme (`paper`) legibility; restored keyboard focus to the board when dialogs and popups close (without stealing focus on chained dialogs or terminal launches); synced Quick Look and Archive live via `syncIfStale`, aligned Quick Look's primary button with Blocked/Re-run states, and wired missing tooltips (`qlRefreshTerminal`, `peekTip`, `quickLookTip`); styled blocked drag-and-drop targets over `In Progress` honestly with `t.blocked`; capped Editor Space pills and bottom `Unlinked agents` chips; added an ultra-narrow 4th header tier (`hideScope` below `850px` ZH / `780px` EN); inherited the active priority filter in Quick-Add; documented `Ctrl/⌘ + Enter` in the Shortcuts dialog (`620px`); and deduplicated `setAgentOrder` calls with a 500 ms blocked-tail cache (#24).
- **Design-engineering & worst-case UI resilience pass** — fixed stretched `Priority` / `Status` segmented bars in the Task Editor (now content-hugging with native sliding thumbs), collapsed embedded newlines in task titles (`normalizeTask`), added grapheme-safe truncation (`truncateGraphemes` via `Intl.Segmenter`) for ZWJ emoji and diacritic labels, added tooltips across truncated cards/dock tabs/pane headers/dependency chips/archive rows, bounded card Row 1 status & Row 3 space chips against overflow, widened `card-menu` (`256px → 276px`), unified origin-aware popover springs (`kb-space-card` without height-layout jitter, snappier `175ms` search & `220ms` completion springs), added consistent `sheetEscBtn` hover/press feedback and subtle dialog footer dividers across all 6 dialogs, and replaced robotic `task(s)` / `sample(s)` / `reference(s)` English strings with proper singular/plural formatting via `trCount` (#23).

## [1.2.0] - 2026-12-21

Lifecycle bugfixes, responsive header polish, active filter bar, symmetrical `In Review` completion nudge, and Herdr Desktop `0.1.21` alignment. Verified on Herdr Desktop `herdr-app 0.1.21` with `herdr-core` (`hc 0.1.23`).

### Added

- **Responsive header breakpoints & Herdr `0.1.21` `updates()` indicator** — added `computeHeaderLayout` so narrow or zoomed windows (`125%–135%+`) gracefully tighten the search box, spacing, and collapse secondary button labels (`Main`, `+ Task`) without clipping window controls in EN or 简体中文; surfaced Herdr `0.1.21`'s `5px` accent update dot on the Settings button via `hasPendingHerdrUpdate(updates())` (#21).
- **Active filter status strip & 1-click reset** — displays a slim `30px` summary bar (`Showing X of Y tasks` + active Space / Priority / Search chips + **Clear filters**) whenever filters are active, syncing header search inputs and showing filter-aware empty-column copy (#21).
- **Symmetrical human-owned `Done` nudge in `In Review`** — cards in `In Review` whose reviewer agent reports `Turn done` now surface a 1-click green `Done` pill (and `Mark as Done` row in the card context menu) while preserving *Turn done ≠ Done* (#21).
- **Editor & AI Planner `Ctrl/⌘ + Enter` submit & clickable `Esc` badges** — submit directly from multiline textareas via `Ctrl/⌘ + Enter`, click `Esc` headers consistently across every dialog, and sync Space switcher keyboard focus with pointer hover (#21).

### Fixed

- **Space switcher "Open folder…" overlay teardown race** — delegated `open_folder` from the closing `space-picker` popup to the persistent `board` view via `OPEN_FOLDER_REQ_KEY` inside `cx.spawn`, explicitly targeting this machine (`machine: ""`) and catching picker errors cleanly (#19).
- **Card context menu `moveTask` overlay race & exact sizing** — guarded menu moves with `menuBusy`, deferred `closeOverlay` until `mutateStore` finishes, and extracted `computeCardMenuHeight` fixing the off-by-one base row count (#19).
- **Task Editor dependency picker truncation** — replaced `.slice(0, 12)` with `orderEligibleDependencies`, keeping selected dependencies pinned first and rendering the full scrollable candidate list (#19).
- **Scope-aware header completion ribbon & live unnamed agent tab titles** — aligned the 2px header hairline with `Space` scope via `filterTasks`, and adopted Herdr `0.1.21`-style `formatTerminalTabLabel` for unnamed agent tabs without clobbering Kanban task names (#19).

### Changed

- Verified Herdr baseline updated to `herdr-app 0.1.21` (`hc 0.1.23`), with unit tests expanded from 60 to 68 checks (#19, #21).

## [1.1.0] - 2026-12-07

Quality-of-life, workflow polish, CI hardening, and modular architecture release. Verified on Herdr Desktop `herdr-app 0.1.20` with `herdr-core` (`hc 0.1.23`).

### Added

- **Unified verification script, CI hardening & community templates** — zero-dependency `scripts/verify.mjs` wired into `.github/workflows/test.yml` checking unit tests, strict UTF-8 JSON, zero network/`exec`, zero static `#hex` literals, monochrome icon SVG hygiene, `install.ps1`/`install.sh` asset parity, Markdown/HTML relative links, and optional `--with-herdr`; added GitHub Bug/Feature Issue forms, PR template, and sanitized `1280×640` `docs/social-preview.png` (#14).
- **10-step in-memory Redo stack & specific action labels** — added `Ctrl/⌘ + Shift + Z`, `Ctrl + Y`, Command Palette `kanban.redo` (13 commands total), a `Redo` pill on the bottom strip, specific task ID / batch count labels in undo/redo messages, and a 16-row `?` shortcuts dialog (`616px`) (#15).
- **Card context menu keyboard nav & dock `+` anchoring** — upgraded `role: "card-menu"` to `frame: "none"` with `shadow_lg()`, spring reveal, and `↑/↓/j/k/Enter/Esc` navigation synced with mouse hover; anchored dock `+` `new-menu` above its trigger via `computeDockMenuAnchor` (#15).
- **Search box polish, native `pickFiles()`, & space task badges** — smooth `156px → 204px` search box focus expansion with `Esc` clear + focus return to the board; **Attach** button in the Task Editor via native `pickFiles({ multiple: true })` inside `cx.spawn`; quiet per-space open-task badges in the Space switcher (#15).
- **One-time Welcome Card & 1-click sample cleanup** — gated the onboarding card behind `shared("kanban.welcomeSeen")` and `nextSeq <= 1` with an `×` dismiss button so it never reappears after clearing tasks; tagged starter tasks with optional `starter: true` (cleared when edited) and added a slim bottom **Clear samples** strip integrated with Undo/Redo (#15).
- **Bilingual docs & shortcuts screenshot sync** — refreshed `README.md`, `README.zh-CN.md`, `RECIPE.md`, `RECIPE.zh-CN.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and sanitized 16-row `docs/kanban-shortcuts-zh.png` (#16).

### Changed

- **Modularized view architecture** — split the monolithic `mods/kanban/main.js` (5,624 lines) into strictly acyclic zero-dependency ES modules (`ui.js`, `chrome.js`, `editor.js`, `overlays.js`, and `main.js`), shrinking `main.js` to 2,942 lines with zero behavior or visual changes; updated `scripts/install.ps1` and `scripts/install.sh` and expanded unit tests to 60 checks covering acyclicity and all 11 extracted renderers (#17).

## [1.0.0] - 2026-12-07

First stable release. Verified on Herdr Desktop `herdr-app 0.1.20` with `herdr-core` (`hc 0.1.23`).

### Added

- **Native Kanban board and stacked terminal dock** — a pure GPUI 4-column task board (`Todo` → `In Progress` → `In Review` → `Done`), DAG dependency guardrails, cross- and same-column drag-and-drop, automatic agent discovery through `knownAgents()`, atomic local JSON storage in `kanban-tasks.json`, and EN / 简体中文 switching. (`bfa5feb`, 2026-12-02; README polish in #1)
- **v1.1 — daily-flow polish** — inline quick-add in `Todo`, live elapsed age on cards, blocked-terminal `Peek`, 3-mode workspace layout (`Board` / `Split` / `Term`), and Comfortable / Compact card density (#4).
- **v1.1 — AI Plan &amp; Organize and live file sync** — a native `Plan` / `Organize` / `From Repo` dialog that launches an installed agent in the dock, `watchFolder` hot-reload of external edits to `kanban-tasks.json`, and the first memory-only undo strip (#6).
- **v1.2 — silky interactions** — a `5px` drag deadzone, a right-click card context menu, a dock `Needs you · N` jump pill, and OS dock badge / dynamic window title awareness (#7).
- **v1.2 — keyboard navigation** — 2D selection with `↑↓←→` / `hjkl`, per-column `ScrollHandle` auto-scroll, `Shift + ← / →` lane stepping, and the `?` shortcuts dialog (#8).
- **v1.3 — Herdr `0.1.20` seamless sheet** — the terminal dock became a Seamless Fused Sheet with four initial native `Settings › Look` options (`Pane gaps`, `Inactive pane fade`, `Space marks`, `Card density`), embedded bare `Files` / `Changes` inspector drawers, window-wide drag safety, dynamic WCAG pane-header ink colors, `AgentInfo.since` elapsed age, and conditional `WSL · <distro>` badges (#9).
- **v1.3 — native GPUI motion** — the `Motion` (`Smooth` / `Reduced`) Look option, spring-animated sliding thumbs on all four segmented controls, a zoom-accurate `2px` header completion hairline, spring shells for Quick-Add / drop slots / the Undo strip, breathing dots on blocked indicators, and hover-revealed card footer icons (#10).
- **v1.3 — Multi-Agent Flow & anchored Space switcher** — the `Blocked card preview` Look option, `Space` Quick-Look with clickable DAG chips and a live terminal snapshot, 1-click Reviewer handoff, native Git Worktree launch through Herdr's `worktree` dialog, the Archive Browser with restore, the first-run welcome card, Task Editor file drag-and-drop, and the anchored downward Space switcher with `chevron-up.svg` (#11).
- **v1.4 — 10-step unified undo stack** — `Ctrl/⌘ + Z` and `kanban.undo` now cover moves, drags, reorders, create, edit, delete, duplicate, unlink, archive / restore / delete / clear, starter tasks, handoff, worktree launch, run, and external `watchFolder` updates. The stack is kept in memory on the board view only; just `{ rev, kind, id, count }` metadata passes through `shared()`, and no store snapshot is persisted to `shared.json` (#12).
- **Command Palette** — all 12 commands are declared in `mods/kanban/mod.json`: `kanban.new`, `kanban.ai_plan`, `kanban.search`, `kanban.spaces`, `kanban.toggle_changes`, `kanban.toggle_files`, `kanban.shortcuts`, `kanban.toggle_dock`, `kanban.toggle_density`, `kanban.archive`, `kanban.undo`, `kanban.lang`.
- **Release documentation** — sanitized `0.1.20` screenshots (dark / light, English / 简体中文) in `docs/` and an updated `preview.png`, refreshed bilingual READMEs and gallery recipes, this changelog, and `CONTRIBUTING.md` (#12).

### Changed

- The verified Herdr baseline moved from `herdr-app 0.1.18` to `herdr-app 0.1.20` (`hc 0.1.23`).
- The undo strip introduced in v1.1 (external edits only) was replaced by the unified 10-step undo stack.
