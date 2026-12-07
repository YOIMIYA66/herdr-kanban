# Changelog

All notable changes to **Herdr Kanban** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
