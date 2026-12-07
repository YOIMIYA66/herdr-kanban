## Summary

<!-- What does this PR change, and why? Link the issue it closes, if any. -->

Closes #

## What changed

<!-- Bullet the user-visible and internal changes. Keep the PR focused on one change. -->

-

## Verification

- [ ] `node scripts/verify.mjs` passes (unit tests, JSON, invariants, asset parity, docs links)
- [ ] `herdr-app check ./mods/kanban` passes
- [ ] Exercised in Herdr Desktop — golden path plus edge cases (empty board, blocked task)
- [ ] Checked both `EN` and `中文`, in both dark and light themes
- [ ] No new `*.error` file in `~/.config/herdr-app/` or `mods/kanban/`

## Invariants

- [ ] **Zero network / zero shell** — no `fetch(`, `WebSocket`, `exec(`, or `hc(` in `mods/kanban/*.js`
- [ ] **Theme-driven color** — no static `#hex` literals in `mods/kanban/*.js`; custom icon SVGs use `currentColor`
- [ ] **Bilingual parity** — every user-facing string has a key in both the `en` and `zh` dictionaries in `mods/kanban/i18n.js`
- [ ] **Human-owned completion** — an agent's `done` signal shows as **Turn done**; nothing moves a card into **Done** automatically
- [ ] **Screenshot privacy** — attached images show no personal paths, usernames, real names, private repository names, or credentials
- [ ] **Docs in sync** — `README.md` / `README.zh-CN.md`, `RECIPE.md` / `RECIPE.zh-CN.md`, and an **Unreleased** entry in `CHANGELOG.md` where applicable
