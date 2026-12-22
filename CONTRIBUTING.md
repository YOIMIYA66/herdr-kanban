# Contributing to Herdr Kanban

Thanks for your interest in improving Herdr Kanban. This guide covers everything needed to set up a development environment, respect the project's invariants, and open a pull request that can be reviewed quickly.

## Development Setup

You need [Herdr Desktop](https://herdr.dev) (`herdr-app 0.1.21` with `hc 0.1.23` is the verified baseline) and Node.js 22 or newer.

```sh
git clone https://github.com/YOIMIYA66/herdr-kanban.git
cd herdr-kanban
```

Install the mod from your working copy with the platform installer:

```sh
# macOS / Linux
sh ./scripts/install.sh

# Windows (PowerShell 7+)
pwsh -NoProfile -File .\scripts\install.ps1
```

Both installers copy `layouts/kanban.json` and `mods/kanban/` into `~/.config/herdr-app/`, back up any previous copy to `~/.config/herdr-app/backups/kanban-<timestamp>/`, and never touch `keys.json` or `kanban-tasks.json`.

To test a change without touching your everyday Herdr setup, point `HERDR_APP_HOME` at an isolated directory and run the installer from there:

```sh
export HERDR_APP_HOME="$HOME/.config/herdr-app-dev"
sh ./scripts/install.sh
```

After installing, switch to the `kanban` layout in Herdr Desktop via **Settings › Look** or the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`). Reload the layout to pick up changes to `mods/kanban/*.js` or `layouts/kanban.json`.

## Engineering & Security Invariants

These rules are what make the board trustworthy. Every change must keep them true.

| Invariant | Rule |
|---|---|
| **Zero network** | No `fetch(` and no `WebSocket` in `mods/kanban/*.js`. |
| **Zero shell execution** | No `exec(` and no `hc(` in `mods/kanban/*.js`. Delegate to Herdr's native dialogs and commands instead (for example `openOverlay({ mod: "worktree" })`). |
| **Zero third-party runtime dependencies** | Use only Herdr's built-in `gpui-kit`, `gpui-base`, and `herdr` modules. |
| **Local storage only** | Read and write only `${appHome()}/kanban-tasks.json`, through the existing compare-and-swap helpers. Never overwrite a file that failed to parse. |
| **QuickJS compatibility** | The mod runs inside Herdr's QuickJS runtime. Do not use unguarded `Intl`; feature-detect it (as `formatSpaceMark` does with `Intl.Segmenter`) and keep a fallback. |
| **Theme-driven color** | No static `#hex` color literals in `mods/kanban/*.js`. Use `theme()` tokens and compute derived inks dynamically (`computeProgramInkColors`). Custom monochrome icon SVGs (`arrow-down-wide-narrow.svg`, `sparkle.svg`, `chevron-up.svg`) use `currentColor` only. |
| **Bilingual parity** | Every user-facing string lives in `mods/kanban/i18n.js` with a key in both the `en` and `zh` dictionaries. Keep the two key sets identical. |
| **Solid, elevated aesthetic** | No `window_blur` or other frosted-glass effects. Layer solid surfaces, concentric radii, and subtle shadows instead. |
| **Human-owned completion** | An agent's `done` signal is shown as **Turn done**. Never move a card into **Done** automatically. |
| **Side-effect-free checks** | Guard file reads/writes, `knownAgents()`, and `nextCommand()` loops with `if (checking()) return;` so `herdr-app check` stays clean. |
| **Safe undo** | The undo stack is in memory only. Only tiny `{ rev, kind, id, count }` metadata may pass through `shared()`; never persist store snapshots. Undo must not close a running terminal. |

Pure domain logic belongs in `mods/kanban/store.js`, and pure geometry/spring/color/grapheme math belongs in zero-import `mods/kanban/layout-math.js`; neither has runtime imports and both are directly unit-testable. Keep `View` lifecycle, persistence/sync, and role dispatch in `mods/kanban/main.js`, action/batch controllers in `mods/kanban/actions.js` and `mods/kanban/batch.js`, shared GPUI primitives in `mods/kanban/ui.js`, and role renderers split cleanly across `mods/kanban/board.js`, `mods/kanban/board-bars.js`, `mods/kanban/card.js`, `mods/kanban/chrome.js`, `mods/kanban/editor.js`, and `mods/kanban/overlays.js`.

## Verification Before Opening a PR

Run all of the following locally and make sure they pass:

```sh
# Run the full zero-dependency gate (mirrors CI: 205 tests across tests/*.test.mjs, JSON, security, #hex, SVG, installer parity & shell LF, doc links)
node scripts/verify.mjs

# Same gate plus native Herdr static/runtime mod check
node scripts/verify.mjs --with-herdr
```

CI runs `node scripts/verify.mjs` on every push and pull request (see [`.github/workflows/test.yml`](.github/workflows/test.yml)).

Also exercise the change in Herdr Desktop: test the golden path and the obvious edge cases (empty board, blocked task, dark and light themes, `EN` and `中文`), and confirm no `*.error` file appears in `~/.config/herdr-app/` or `mods/kanban/`.

When you add or change behavior, add or update tests under `tests/*.test.mjs` and keep the docs in sync:

- `README.md` and `README.zh-CN.md` must stay in complete parity.
- `RECIPE.md` and `RECIPE.zh-CN.md` must describe the shipped layout, roles, commands, and imports exactly.
- Add an entry under **Unreleased** in `CHANGELOG.md`.

## Screenshot Privacy

Screenshots in `docs/` and `preview.png` are public the moment they are committed. Before committing any image, make sure it does not show:

- personal usernames, real names, or email addresses;
- local filesystem paths (for example a home directory in a prompt, terminal title, or `cwd`);
- private repository names, branch names, or project codenames;
- live credentials, API keys, tokens, or environment variables;
- anything else you would not want on the project's front page.

Use generic sample tasks and neutral folder names, and crop or re-capture anything that leaks a detail.

## Pull Requests & Commits

- **Commit style**: [Conventional Commits](https://www.conventionalcommits.org/) — `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`. Use the imperative mood in the subject line.
- **PR scope**: keep each PR small and focused on one change. Describe what changed, why, and how you verified it.
- **PR checklist**: include the output of `node scripts/verify.mjs --with-herdr`, plus a screenshot for visible changes (sanitized per the rule above).

## Questions & Bugs

Open a GitHub issue with your Herdr Desktop version (`herdr-app --version`), the steps to reproduce, and what you expected. Please do not attach your `kanban-tasks.json` if it contains private task content.

Thank you for helping make Herdr Kanban better.
