import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { spaces, panes, terminals, agents, props, run, window, settings, keys, closeOverlay, shared, setShared, home, updates } from "herdr";
import { tr } from "./i18n.js";
import { PRIORITIES, resolveEffectiveDensity, computeProgramInkColors, normalizeHeaderWidth, computeCompletionProgress, computeSpacePickerLayout, SPACE_PICKER_VIEWPORT_CHROME_OFFSET, SPACE_PICKER_ROW_HEIGHT, SPACE_PICKER_ROW_GAP, computeNewMenuLayout, buildNewMenuChoices, formatHerdrShortcut, normalizeNavKey, NEW_MENU_VIEWPORT_CHROME_OFFSET, NEW_MENU_ROW_HEIGHT, NEW_MENU_ROW_GAP, computeRowRevealScrollY, computeHeaderLayout, hasPendingHerdrUpdate, filterTasks, normalizeTags, formatTerminalTabLabel, planCloseAction } from "./store.js";
import { STATUS_META, SCOPE_KEY, PRIO_KEY, TAG_KEY, QUERY_KEY, FOCUS_SEARCH_KEY, FOCUS_BOARD_KEY, LANG_KEY, DENSITY_KEY, SPACE_PICKER_OPEN_KEY, NEW_MENU_OPEN_KEY, dot, breathingDot, normSlash, headerMacInset, getLang, readLayoutOptions, isSmoothMotion, icon, machineChip, spaceMark, tabStatusOf, segmented, headerBtn, ghostIconBtn, winBtn, pulseSpringScrollActivity, handleSpringThumbMove, handleSpringThumbUp, renderSpringScrollViewport, renderHorizontalSpringStrip, surfaceOf, withAlpha } from "./ui.js";

export function renderHeader(view, t, cx) {
  view.syncIfStale(cx);
  const lang = getLang();
  const m = surfaceOf(t);
  const w = window();
  const allSpaces = spaces();
  const active = allSpaces.find((s) => s.active);
  const hasRemoteSpaces = allSpaces.some((s) => Boolean(s.machine));
  const wslDistro = typeof settings === "function" ? String(settings()?.wsl ?? "").trim() : "";
  const showMachineBadge = hasRemoteSpaces && Boolean(active?.machine);
  const showWslBadge = !active?.machine && Boolean(wslDistro);
  const hasSpaceBadge = showMachineBadge || showWslBadge;
  const spaceMarkMode = readLayoutOptions().space_marks === "letter" ? "letter" : "color";
  const smooth = isSmoothMotion();
  const zoom = Number(settings()?.zoom) || 1;
  const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
  const prio = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
  const tagFilter = normalizeTags([shared(TAG_KEY)])[0] ?? "";
  const query = String(shared(QUERY_KEY) ?? "");
  const trimmedQuery = query.trim();
  const logicalWidth = normalizeHeaderWidth(view.headerRawWidth, zoom);
  const progress = computeCompletionProgress(
    filterTasks(view.store.tasks, { scope, activeSpaceId: active?.id ?? "", priority: "all", query: "" }),
    logicalWidth,
  );
  const headerLayout = computeHeaderLayout(logicalWidth, {
    lang,
    hasSpaceBadge,
    searchActive: view.searchFocused || Boolean(query),
  });
  const totalTasksCount = view.store.tasks.length;
  const showSearchCount = Boolean(trimmedQuery) && headerLayout.searchWidth >= 140 && totalTasksCount > 0;
  const searchMatchCount = showSearchCount
    ? filterTasks(view.store.tasks, {
        scope,
        activeSpaceId: active?.id ?? "",
        priority: prio,
        tag: tagFilter,
        query,
      }).length
    : totalTasksCount;
  let showUpdateDot = false;
  if (typeof updates === "function") {
    try {
      showUpdateDot = hasPendingHerdrUpdate(updates());
    } catch {}
  }

  if (!query) {
    const hasDirtySearch = Object.values(view.searchInputs ?? {}).some(
      (inp) => typeof inp?.value === "function" && inp.value(),
    );
    if (hasDirtySearch && !view.clearingSearchInputs) {
      view.clearingSearchInputs = true;
      try { view.clearSearchTimer?.cancel?.(); } catch {}
      view.clearSearchTimer =
        cx?.timer?.after?.(0, () => {
          view.clearSearchTimer = null;
          view.clearingSearchInputs = false;
          if (view.disposed || String(shared(QUERY_KEY) ?? "")) return;
          for (const inp of Object.values(view.searchInputs ?? {})) {
            if (typeof inp?.value === "function" && inp.value()) inp.set_value("");
          }
        }) ?? null;
    }
  }
  const activeSearch = view.searchInputs?.[lang] ?? view.searchInputs?.en;
  const focusReq = shared(FOCUS_SEARCH_KEY) ?? 0;
  if (focusReq !== view.lastSearchFocus) {
    view.lastSearchFocus = focusReq;
    try { view.focusSearchTimer?.cancel?.(); } catch {}
    view.focusSearchTimer =
      cx?.timer?.after?.(0, () => {
        view.focusSearchTimer = null;
        if (!view.disposed) activeSearch?.focus();
      }) ?? null;
  }

  const macInset = headerMacInset(zoom);
  const spacePickerOpen = Boolean(shared(SPACE_PICKER_OPEN_KEY));
  const stop = (_e, cx) => cx.stop_propagation();

  return h_flex()
    .id("kb-header-root")
    .relative()
    .size_full()
    .on_size_change((size, cx) => {
      const rawW = Number(size?.width) || 0;
      if (rawW !== view.headerRawWidth) {
        view.headerRawWidth = rawW;
        cx.notify();
      }
    })
    .bg(t.chrome)
    .pl(macInset)
    .pr(14)
    .gap(headerLayout.gap)
    .items_center()
    .border_b(1)
    .border_color(m.divider)
    .child(
      h_flex()
        .gap(2.5)
        .items_center()
        .flex_none()
        .children([12, 9, 15].map((h) => div().w(3.5).h(h).rounded(2).bg(t.accent))),
    )
    .child(
      h_flex()
        .id("kb-space-switcher")
        .h(28)
        .px(9.5)
        .gap(6)
        .max_w(headerLayout.spaceMaxWidth)
        .flex_none()
        .items_center()
        .rounded(8)
        .bg(spacePickerOpen ? m.controlActive : m.controlBg)
        .border(1)
        .border_color(spacePickerOpen ? m.accentRim : m.hairlineFaint)
        .when(spacePickerOpen, (el) => el.shadow_xs())
        .cursor_pointer()
        .tooltip(active?.name ? `${active.name} — ${tr(lang, "spaceSwitcherTip")}` : tr(lang, "spaceSwitcherTip"))
        .hover((s) =>
          s.bg(spacePickerOpen ? m.controlActive : m.controlHover).border_color(spacePickerOpen ? m.accentRim : m.hairlineHover),
        )
        .active((s) => s.opacity(0.78))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          view.toggleSpacePicker(e?.bounds ?? null, macInset, zoom);
          cx.notify();
        })
        .child(
          spaceMark(
            t,
            active,
            active?.status ? (t[STATUS_META[active.status]?.token] ?? t.accent) : t.accent,
            spaceMarkMode,
            active?.status === "blocked" && smooth,
          ),
        )
        .child(
          div()
            .min_w(0)
            .text_size(12.5)
            .font_semibold()
            .text_color(t.foreground)
            .truncate()
            .child(active?.name ?? tr(lang, "noSpace")),
        )
        .when(showMachineBadge, (el) => el.child(machineChip(t, active.machine)))
        .when(showWslBadge, (el) => el.child(machineChip(t, `WSL · ${wslDistro}`)))
        .child(
          div()
            .id("kb-space-chevron")
            .relative()
            .top(spacePickerOpen ? -1 : 0)
            .flex()
            .items_center()
            .justify_center()
            .flex_none()
            .when(smooth, (el) => el.spring("top", { response: 140, damping: 1 }))
            .child(
              svg(spacePickerOpen ? "mods/kanban/chevron-up.svg" : "mods/workspace-chrome/chevron-down.svg")
                .size(11)
                .text_color(spacePickerOpen ? t.accent : t.dim),
            ),
        ),
    )
    .when(!headerLayout.hideScope, (el) =>
      el.child(
        segmented(t, "kb-seg-scope", [
          {
            id: "kb-scope-all",
            label: tr(lang, "scopeAll"),
            w: lang === "zh" ? 62 : 36,
            active: scope === "all",
            onClick: () => setShared(SCOPE_KEY, "all"),
          },
          {
            id: "kb-scope-space",
            label: tr(lang, "scopeSpace"),
            w: lang === "zh" ? 62 : 52,
            active: scope === "space",
            onClick: () => setShared(SCOPE_KEY, "space"),
          },
        ]),
      ),
    )
    .child(
      segmented(t, "kb-seg-prio", [
        {
          id: "kb-prio-all",
          label: tr(lang, "prioAll"),
          w: lang === "zh" ? 38 : 34,
          active: prio === "all",
          onClick: () => setShared(PRIO_KEY, "all"),
        },
        ...PRIORITIES.map((p) => ({
          id: `kb-prio-${p.key}`,
          label: tr(lang, p.shortKey),
          w: lang === "zh" ? 24 : p.key === "medium" ? 26 : 24,
          active: prio === p.key,
          color: t[p.token],
          onClick: () => setShared(PRIO_KEY, p.key),
        })),
      ]),
    )
    .child(div().flex_1())
    .child(
      h_flex()
        .id("kb-search-box")
        .w(headerLayout.searchWidth)
        .h(28)
        .px(8.5)
        .gap(6)
        .flex_none()
        .items_center()
        .rounded(8)
        .bg(m.wellBg)
        .border(1)
        .border_color(view.searchFocused ? m.accentFocusRing : m.inputBorder)
        .cursor_text()
        .when(smooth, (el) => el.spring("width", { response: 155, damping: 1 }))
        .on_mouse_down("left", (_e, cx) => {
          cx.stop_propagation();
          if (!view.searchFocused) activeSearch?.focus?.();
        })
        .on_key_down((e, cx) => {
          if (String(e.key ?? "").toLowerCase() !== "escape") return;
          if (query) {
            view.searchInputs?.en?.set_value("");
            view.searchInputs?.zh?.set_value("");
            setShared(QUERY_KEY, "");
          }
          setShared(FOCUS_BOARD_KEY, Date.now() + Math.random());
          cx.stop_propagation();
          cx.notify();
        })
        .child(
          svg("mods/workspace-chrome/search.svg")
            .size(12)
            .text_color(view.searchFocused || Boolean(trimmedQuery) ? t.accent : t.dim)
            .flex_none(),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .child(Input.new(activeSearch).h(22).text_size(11.5).text_color(t.foreground)),
        )
        .when(showSearchCount, (el) =>
          el.child(
            div()
              .id("kb-search-count")
              .flex_none()
              .text_size(10)
              .font_medium()
              .text_color(searchMatchCount === 0 ? t.working : t.dim)
              .tooltip(tr(lang, "searchMatchTip", { shown: searchMatchCount, total: totalTasksCount }))
              .child(headerLayout.searchWidth >= 165 ? `${searchMatchCount}/${totalTasksCount}` : String(searchMatchCount)),
          ),
        )
        .when(Boolean(query), (el) =>
          el.child(
            ghostIconBtn(
              t,
              "kb-search-clear",
              "mods/workspace-chrome/x.svg",
              tr(lang, "clearSearch"),
              (_e, cx) => {
                view.searchInputs?.en?.set_value("");
                view.searchInputs?.zh?.set_value("");
                setShared(QUERY_KEY, "");
                cx.notify();
              },
              { size: 18, iconSize: 10 },
            ),
          ),
        ),
    )
    .child(
      headerBtn(
        t,
        "kb-lang",
        null,
        lang === "zh" ? "EN" : "中",
        tr(lang, "langTip"),
        () => setShared(LANG_KEY, lang === "zh" ? "en" : "zh"),
      ),
    )
    .child(
      headerBtn(
        t,
        "kb-ai-plan",
        "mods/kanban/sparkle.svg",
        "",
        tr(lang, "aiPlanTip"),
        () => view.openAiPlanner(),
      ),
    )
    .child(
      headerBtn(
        t,
        "kb-new-task",
        "mods/workspace-chrome/plus.svg",
        headerLayout.compactNewTask ? "" : tr(lang, "newTask"),
        tr(lang, "newTaskTip"),
        () => view.openEditor(null),
        { primary: true },
      ),
    )
    .child(
      headerBtn(
        t,
        "kb-main",
        "mods/workspace-chrome/sidebar.svg",
        headerLayout.compactMain ? "" : tr(lang, "mainLayout"),
        tr(lang, "mainLayoutTip"),
        () => run("layout.switch", { name: "main" }),
      ),
    )
    .child(
      headerBtn(
        t,
        "kb-settings",
        "mods/workspace-chrome/settings.svg",
        "",
        showUpdateDot ? tr(lang, "settingsUpdateTip") : tr(lang, "settingsTip"),
        () => run("app.settings"),
      )
        .relative()
        .when(showUpdateDot, (el) =>
          el.child(div().id("kb-settings-update-dot").absolute().top(3).right(3).size(5).rounded_full().bg(t.accent)),
        ),
    )
    .when(Boolean(w?.buttons), (el) =>
      el
        .child(div().w(1).h(16).mx(1).bg(m.divider).flex_none())
        .child(
          winBtn(
            t,
            "kb-min",
            w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(15) : "−",
            () => run("window.minimize"),
          ),
        )
        .child(
          winBtn(
            t,
            "kb-max",
            w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(15) : "□",
            () => run("window.maximize"),
          ),
        )
        .child(
          winBtn(
            t,
            "kb-close",
            w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(15) : svg("mods/pane/close.svg").size(13),
            () => run("window.close"),
          ),
        ),
    )
    .child(
      div()
        .id("kb-header-progress")
        .absolute()
        .left(0)
        .top(50)
        .h(2)
        .w(progress.fillWidth)
        .opacity(progress.done > 0 ? 1 : 0)
        .bg(progress.allDone ? t.ansi2 : t.accent)
        .when(smooth, (el) =>
          el
            .spring("width", { response: 220, damping: 1 })
            .spring("opacity", { response: 160, damping: 1 }),
        ),
    );
}

export function renderSpacePicker(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const allSpaces = spaces();
  const hasRemoteSpaces = allSpaces.some((s) => Boolean(s.machine));
  const spaceMarkMode = readLayoutOptions().space_marks === "letter" ? "letter" : "color";
  const smooth = isSmoothMotion();
  const zoom = Number(settings()?.zoom) || 1;
  const fallbackSpec = computeSpacePickerLayout({ spaceCount: allSpaces.length });
  const cardWidth = Number(p.cardWidth) || fallbackSpec.cardWidth;
  const cardHeight = Number(p.cardHeight) || fallbackSpec.cardHeight;
  const padLeft = Number(p.padLeft ?? fallbackSpec.padLeft);
  const padRight = Number(p.padRight ?? fallbackSpec.padRight);
  const padTop = Number(p.padTop ?? fallbackSpec.padTop);
  const padBottom = Number(p.padBottom ?? fallbackSpec.padBottom);
  const revealed = Boolean(view.popupRevealed) || !smooth;

  const entries = [
    ...allSpaces.map((s) => ({ kind: "space", space: s })),
    { kind: "open_folder" },
    { kind: "new_space" },
  ];
  const cursor = entries.length > 0 ? Math.max(0, Math.min(entries.length - 1, view.spaceCursor ?? 0)) : -1;
  const showSpaceFocus = Boolean(view.spaceKeyNav);

  const row = (id, leading, label, trailing, { active = false, focused = false, height = 30, entry, tooltipText = "" }) => {
    const keyFocused = showSpaceFocus && focused;
    return h_flex()
      .id(id)
      .h(height)
      .px(9)
      .gap(8)
      .rounded(7)
      .items_center()
      .flex_none()
      .when(active && keyFocused, (el) => el.bg(m.rowActive))
      .when(active && !keyFocused, (el) => el.bg(m.controlBg))
      .when(!active && keyFocused, (el) => el.bg(m.rowActive))
      .text_size(12.8)
      .when(active, (el) => el.font_medium())
      .text_color(t.foreground)
      .cursor_pointer()
      .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
      .hover((s) => s.bg(active ? m.rowActive : m.rowHover).text_color(t.foreground))
      .active((s) => s.bg(m.rowActive).opacity(0.85))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => view.activateSpaceEntry(entry, p.overlay, lang))
      .child(leading)
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(trailing), (el) => el.child(trailing));
  };

  const spaceRowCount = Math.max(1, allSpaces.length);
  const fullContentHeight =
    spaceRowCount * SPACE_PICKER_ROW_HEIGHT + Math.max(0, spaceRowCount - 1) * SPACE_PICKER_ROW_GAP + 4;
  const fallbackViewportHeight = Math.max(SPACE_PICKER_ROW_HEIGHT, cardHeight - SPACE_PICKER_VIEWPORT_CHROME_OFFSET);

  const spaceRows =
    allSpaces.length === 0
      ? [
          h_flex()
            .h(SPACE_PICKER_ROW_HEIGHT)
            .px(9)
            .items_center()
            .text_size(11.5)
            .text_color(t.dim)
            .child(tr(lang, "noSpace")),
        ]
      : allSpaces.map((s, idx) => {
          const stToken = STATUS_META[s.status]?.token;
          const openCount = Number(p.spaceTaskCounts?.[s.id]) || 0;
          const trailing = h_flex()
            .gap(6)
            .items_center()
            .flex_none()
            .when(hasRemoteSpaces && Boolean(s.machine), (el) => el.child(machineChip(t, s.machine)))
            .when(openCount > 0, (el) =>
              el.child(
                div()
                  .px(5.5)
                  .py(1)
                  .rounded(5.5)
                  .bg(m.chipBg)
                  .text_size(10)
                  .text_color(t.dim)
                  .flex_none()
                  .child(tr(lang, "spaceOpenTasks", { n: openCount })),
              ),
            )
            .child(
              s.active
                ? svg("mods/workspace-chrome/check.svg").size(13).text_color(t.accent)
                : div().text_size(10.5).text_color(t.dim).child(String((s.tabs ?? []).length)),
            );
          return row(
            `kb-sp-${s.id}`,
            spaceMark(
              t,
              s,
              stToken ? t[stToken] : s.active ? t.accent : t.dim,
              spaceMarkMode,
              s.status === "blocked" && smooth,
            ),
            s.name,
            trailing,
            { active: s.active, focused: cursor === idx, height: SPACE_PICKER_ROW_HEIGHT, entry: entries[idx], tooltipText: s.name.length > 22 ? s.name : "" },
          );
        });

  const scrollArea = renderSpringScrollViewport(view, t, view.spaceScroll, {
    idPrefix: "kb-sp-list",
    zoom,
    smooth,
    contentHeight: fullContentHeight,
    fallbackViewportHeight,
    rowGap: SPACE_PICKER_ROW_GAP,
    children: spaceRows,
  });

  const revealSpaceCursor = (nextIdx, cx) => {
    if (!view.spaceScroll || !scrollArea.metrics.scrollable) return;
    if (nextIdx < 0 || nextIdx >= allSpaces.length) return;
    const nextY = computeRowRevealScrollY({
      scrollY: scrollArea.metrics.scrollY,
      maxScroll: scrollArea.metrics.maxScroll,
      rowIndex: nextIdx,
      rowHeight: SPACE_PICKER_ROW_HEIGHT,
      rowGap: SPACE_PICKER_ROW_GAP,
      topPad: 2,
      viewportHeight: scrollArea.viewportHeight,
      edgeMargin: 6,
    });
    if (nextY !== scrollArea.metrics.scrollY) {
      view.spaceScroll.y = nextY;
      view.spaceScroll.kind = "key";
      pulseSpringScrollActivity(view, view.spaceScroll, cx);
    }
  };

  return v_flex()
    .id("kb-space-popup")
    .track_focus(view.handle)
    .on_mouse_down("left", () => closeOverlay(p.overlay))
    .on_window_mouse_move((e, cx) => handleSpringThumbMove(e, cx, view.spaceScroll, zoom))
    .on_window_mouse_up("left", (_e, cx) => handleSpringThumbUp(view, cx, view.spaceScroll))
    .on_key_down((e, cx) => {
      const key = normalizeNavKey(e.key);
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
        return;
      }
      if (entries.length === 0) return;
      if (key === "down" || key === "j") {
        view.spaceKeyNav = true;
        const next = (cursor + 1) % entries.length;
        view.spaceCursor = next;
        revealSpaceCursor(next, cx);
        cx.notify();
        cx.stop_propagation();
      } else if (key === "up" || key === "k") {
        view.spaceKeyNav = true;
        const next = (cursor - 1 + entries.length) % entries.length;
        view.spaceCursor = next;
        revealSpaceCursor(next, cx);
        cx.notify();
        cx.stop_propagation();
      } else if (key === "enter") {
        view.activateSpaceEntry(entries[cursor], p.overlay, lang);
        cx.stop_propagation();
      }
    })
    .size_full()
    .pl(padLeft)
    .pr(padRight)
    .pt(padTop)
    .pb(padBottom)
    .child(
      v_flex()
        .id("kb-space-card")
        .relative()
        .w(cardWidth)
        .h(cardHeight)
        .top(revealed ? 0 : -5)
        .opacity(revealed ? 1 : 0.15)
        .rounded(12)
        .bg(m.popoverBg)
        .border(1)
        .border_color(m.popoverBorder)
        .shadow_xl()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .when(smooth, (el) =>
          el
            .spring("top", { response: 135, damping: 1 })
            .transition("opacity", { duration: 130, easing: "ease-out" }),
        )
        .child(
          v_flex()
            .size_full()
            .rounded(11)
            .overflow_hidden()
            .p(8)
            .gap(2)
            .child(
              h_flex()
                .h(22)
                .px(9)
                .items_center()
                .justify_between()
                .flex_none()
                .child(div().text_size(11).font_medium().text_color(t.dim).child(tr(lang, "spacesHeading")))
                .when(allSpaces.length > 0, (el) =>
                  el.child(div().text_size(10.5).text_color(t.dim).child(String(allSpaces.length))),
                ),
            )
            .child(scrollArea.element)
            .child(div().h(1).my(4).mx(6).bg(m.divider).flex_none())
            .child(
              v_flex()
                .gap(2)
                .flex_none()
                .child(
                  row(
                    "kb-sp-open-folder",
                    svg("mods/workspace-chrome/folder-plus.svg").size(14).text_color(t.muted).flex_none(),
                    tr(lang, "openFolder"),
                    null,
                    {
                      focused: cursor === allSpaces.length,
                      height: 30,
                      entry: entries[allSpaces.length],
                    },
                  ),
                )
                .child(
                  row(
                    "kb-sp-new",
                    svg("mods/workspace-chrome/plus.svg").size(14).text_color(t.muted).flex_none(),
                    tr(lang, "newSpace"),
                    null,
                    {
                      focused: cursor === allSpaces.length + 1,
                      height: 30,
                      entry: entries[allSpaces.length + 1],
                    },
                  ),
                ),
            ),
        ),
    );
}

export function renderNewMenu(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const activeSpace = spaces().find((s) => s.active) ?? null;
  const smooth = isSmoothMotion();
  const revealed = Boolean(view.popupRevealed) || !smooth;
  const failed = Boolean(view.executorsFailed);
  const { installed, choices } = buildNewMenuChoices(view.executors, failed);
  const fallbackSpec = computeNewMenuLayout({ choiceCount: choices.length, failed });
  const cardWidth = Number(p.cardWidth) || fallbackSpec.cardWidth;
  const cardHeight = Number(p.cardHeight) || fallbackSpec.cardHeight;
  const padLeft = Number(p.padLeft ?? fallbackSpec.padLeft);
  const padRight = Number(p.padRight ?? fallbackSpec.padRight);
  const padTop = Number(p.padTop ?? fallbackSpec.padTop);
  const padBottom = Number(p.padBottom ?? fallbackSpec.padBottom);
  const placement = p.placement === "below" ? "below" : "above";

  const isMac = window()?.platform === "macos";
  const keyBindings = typeof keys === "function" ? (keys() ?? []) : [];
  const shortcutOf = (action) => {
    const binding = keyBindings.find((b) => b.section === "global" && b.action === action);
    return formatHerdrShortcut(binding?.keys, isMac);
  };

  const entries = [
    { kind: "terminal", enabled: true },
    ...choices.map((agent, agentIndex) => ({
      kind: "agent",
      agent,
      agentIndex,
      enabled: Boolean(agent.installed && Array.isArray(agent.run) && agent.run.length > 0),
    })),
    { kind: "new_space", enabled: true },
    { kind: "new_worktree", enabled: Boolean(activeSpace) },
    { kind: "open_worktree", enabled: Boolean(activeSpace) },
  ];

  const firstEnabled = entries.findIndex((entry) => entry.enabled);
  const storedCursor = typeof view.newMenuCursor === "number" ? view.newMenuCursor : -1;
  const cursor =
    storedCursor >= 0 && storedCursor < entries.length && entries[storedCursor]?.enabled ? storedCursor : -1;

  const zoom = Number(settings()?.zoom) || 1;
  const totalAgentRows = Math.max(1, choices.length + (failed ? 1 : 0));
  const fullContentHeight = totalAgentRows * NEW_MENU_ROW_HEIGHT + Math.max(0, totalAgentRows - 1) * NEW_MENU_ROW_GAP + 4;
  const fallbackViewportHeight = Math.max(NEW_MENU_ROW_HEIGHT, cardHeight - NEW_MENU_VIEWPORT_CHROME_OFFSET);

  const row = (id, leading, label, hint, { entry, index, enabled = true, height = 30, tooltipText = "" }) => {
    const focused = enabled && cursor === index;
    return h_flex()
      .id(id)
      .h(height)
      .px(9)
      .gap(9)
      .rounded(7)
      .items_center()
      .flex_none()
      .when(focused, (el) => el.bg(m.rowActive))
      .text_size(12.8)
      .text_color(!enabled ? t.dim : t.foreground)
      .when(!enabled, (el) => el.opacity(0.55))
      .when(enabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(m.rowHover).text_color(t.foreground))
          .active((s) => s.bg(m.rowActive).opacity(0.85)),
      )
      .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => {
        if (enabled) view.activateNewMenuEntry(entry, p.overlay);
      })
      .child(leading)
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(hint), (el) =>
        el.child(div().flex_none().text_size(11).text_color(t.dim).child(hint)),
      );
  };

  let installedCounter = 0;
  const agentRows = choices.map((agent, idx) => {
    const entryIndex = 1 + idx;
    const enabled = entries[entryIndex]?.enabled ?? false;
    let hint = "";
    if (agent.installed) {
      installedCounter += 1;
      hint = installedCounter <= 9 ? String(installedCounter) : "";
    } else {
      hint = tr(lang, "newMenuNotInstalled");
    }
    const iconColor = !enabled ? t.dim : cursor === entryIndex ? t.foreground : t.muted;
    const label = agent.name ?? agent.key;
    return row(
      `kb-nm-agent-${agent.key}`,
      icon(agent, 14, iconColor),
      label,
      hint,
      { entry: entries[entryIndex], index: entryIndex, enabled, height: NEW_MENU_ROW_HEIGHT, tooltipText: label.length > 22 ? label : "" },
    );
  });

  const statusNoticeRow =
    failed || choices.length === 0
      ? h_flex()
          .h(NEW_MENU_ROW_HEIGHT)
          .px(9)
          .gap(6)
          .items_center()
          .flex_none()
          .when(!failed && Boolean(view.executorsLoading), (rowEl) =>
            rowEl.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.dim).spin(750).flex_none()),
          )
          .child(
            div()
              .min_w(0)
              .truncate()
              .text_size(11.5)
              .text_color(t.dim)
              .child(
                failed
                  ? tr(lang, "newMenuCheckFailed")
                  : view.executorsLoading
                    ? tr(lang, "newMenuCheckingAgents")
                    : tr(lang, "aiNoAgentInstalled"),
              ),
          )
      : null;

  const scrollArea = renderSpringScrollViewport(view, t, view.newMenuScrollState, {
    idPrefix: "kb-nm-agents",
    zoom,
    smooth,
    contentHeight: fullContentHeight,
    fallbackViewportHeight,
    rowGap: NEW_MENU_ROW_GAP,
    children: agentRows,
    extraChild: statusNoticeRow,
  });

  const stepCursor = (delta, cx) => {
    if (entries.length === 0 || firstEnabled < 0) return;
    let next = cursor >= 0 ? cursor : delta > 0 ? -1 : entries.length;
    for (let step = 0; step < entries.length; step += 1) {
      next = (next + delta + entries.length) % entries.length;
      if (entries[next]?.enabled) {
        view.newMenuCursor = next;
        if (entries[next].kind === "agent" && view.newMenuScrollState && scrollArea.metrics.scrollable) {
          const nextY = computeRowRevealScrollY({
            scrollY: scrollArea.metrics.scrollY,
            maxScroll: scrollArea.metrics.maxScroll,
            rowIndex: entries[next].agentIndex,
            rowHeight: NEW_MENU_ROW_HEIGHT,
            rowGap: NEW_MENU_ROW_GAP,
            topPad: 2,
            viewportHeight: scrollArea.viewportHeight,
            edgeMargin: 6,
          });
          if (nextY !== scrollArea.metrics.scrollY) {
            view.newMenuScrollState.y = nextY;
            view.newMenuScrollState.kind = "key";
            pulseSpringScrollActivity(view, view.newMenuScrollState, cx);
          }
        }
        return;
      }
    }
  };

  const footerStartIndex = 1 + choices.length;

  return v_flex()
    .id("kb-new-menu-popup")
    .track_focus(view.handle)
    .on_mouse_down("left", () => closeOverlay(p.overlay))
    .on_window_mouse_move((e, cx) => handleSpringThumbMove(e, cx, view.newMenuScrollState, zoom))
    .on_window_mouse_up("left", (_e, cx) => handleSpringThumbUp(view, cx, view.newMenuScrollState))
    .on_key_down((e, cx) => {
      const key = normalizeNavKey(e.key);
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
        return;
      }
      if (!e.modifiers?.control && !e.modifiers?.platform && !e.modifiers?.alt && /^[1-9]$/.test(key)) {
        const target = installed[Number(key) - 1];
        if (target && Array.isArray(target.run) && target.run.length > 0) {
          view.activateNewMenuEntry({ kind: "agent", agent: target, enabled: true }, p.overlay);
          cx.stop_propagation();
        }
        return;
      }
      if (key === "down" || key === "j") {
        stepCursor(1, cx);
        cx.notify();
        cx.stop_propagation();
      } else if (key === "up" || key === "k") {
        stepCursor(-1, cx);
        cx.notify();
        cx.stop_propagation();
      } else if (key === "enter") {
        const activeEntry = cursor >= 0 ? entries[cursor] : firstEnabled >= 0 ? entries[firstEnabled] : null;
        if (activeEntry?.enabled) {
          view.activateNewMenuEntry(activeEntry, p.overlay);
          cx.stop_propagation();
        }
      }
    })
    .size_full()
    .pl(padLeft)
    .pr(padRight)
    .pt(padTop)
    .pb(padBottom)
    .child(
      v_flex()
        .id("kb-new-menu-card")
        .relative()
        .w(cardWidth)
        .h(cardHeight)
        .top(revealed ? 0 : placement === "above" ? 5 : -5)
        .opacity(revealed ? 1 : 0.15)
        .rounded(12)
        .bg(m.popoverBg)
        .border(1)
        .border_color(m.popoverBorder)
        .shadow_xl()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .when(smooth, (el) =>
          el
            .spring("top", { response: 135, damping: 1 })
            .transition("opacity", { duration: 130, easing: "ease-out" }),
        )
        .child(
          v_flex()
            .size_full()
            .rounded(11)
            .overflow_hidden()
            .p(8)
            .gap(2)
            .child(
              row(
                "kb-nm-terminal",
                svg("icons/shell.svg").size(14).text_color(cursor === 0 ? t.foreground : t.muted).flex_none(),
                tr(lang, "newMenuTerminal"),
                shortcutOf("tab.new"),
                { entry: entries[0], index: 0, enabled: true, height: 32 },
              ),
            )
            .child(
              h_flex()
                .h(24)
                .px(9)
                .pt(3)
                .items_center()
                .justify_between()
                .flex_none()
                .child(div().text_size(11).font_medium().text_color(t.dim).child(tr(lang, "newMenuStartAgent")))
                .when(installed.length > 0, (el) =>
                  el.child(div().text_size(10.5).text_color(t.dim).child(String(installed.length))),
                ),
            )
            .child(scrollArea.element)
            .child(div().h(1).my(5).mx(6).bg(m.divider).flex_none())
            .child(
              v_flex()
                .gap(2)
                .flex_none()
                .child(
                  row(
                    "kb-nm-space",
                    svg("mods/workspace-chrome/plus.svg")
                      .size(14)
                      .text_color(cursor === footerStartIndex ? t.foreground : t.muted)
                      .flex_none(),
                    tr(lang, "newMenuNewSpace"),
                    shortcutOf("space.new"),
                    { entry: entries[footerStartIndex], index: footerStartIndex, enabled: true },
                  ),
                )
                .child(
                  row(
                    "kb-nm-worktree-new",
                    svg("mods/workspace-chrome/branch.svg")
                      .size(14)
                      .text_color(!activeSpace ? t.dim : cursor === footerStartIndex + 1 ? t.foreground : t.muted)
                      .flex_none(),
                    tr(lang, "newMenuNewWorktree"),
                    "",
                    { entry: entries[footerStartIndex + 1], index: footerStartIndex + 1, enabled: Boolean(activeSpace) },
                  ),
                )
                .child(
                  row(
                    "kb-nm-worktree-open",
                    svg("mods/workspace-chrome/branch.svg")
                      .size(14)
                      .text_color(!activeSpace ? t.dim : cursor === footerStartIndex + 2 ? t.foreground : t.muted)
                      .flex_none(),
                    tr(lang, "newMenuOpenWorktree"),
                    "",
                    { entry: entries[footerStartIndex + 2], index: footerStartIndex + 2, enabled: Boolean(activeSpace) },
                  ),
                ),
            ),
        ),
    );
}

  // Stacked, closable, collapsible terminal dock bar.
export function renderTerminalsBar(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const allSpaces = spaces();
  const active = allSpaces.find((s) => s.active);
  const spaceTabs = active?.tabs ?? [];
  const totalTabs = allSpaces.reduce((acc, s) => acc + (s.tabs?.length ?? 0), 0);
  const paneList = panes();
  const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
  const panesByTabId = new Map();
  for (const pane of paneList ?? []) {
    if (!pane?.tab) continue;
    let list = panesByTabId.get(pane.tab);
    if (!list) {
      list = [];
      panesByTabId.set(pane.tab, list);
    }
    list.push(pane);
  }
  const collapsed = view.isDockCollapsed();
  const blockedAgents = agents().filter((a) => a.status === "blocked");

  let urgentStatus = null;
  let urgentRank = 0;
  const activeTabStatus = new Map();
  for (const s of allSpaces) {
    for (const tb of s.tabs ?? []) {
      const info = tabStatusOf(tb, paneList, termByAddr, panesByTabId);
      if (s === active) activeTabStatus.set(tb.id, info);
      const { status } = info;
      if (status && STATUS_META[status].rank > urgentRank) {
        urgentStatus = status;
        urgentRank = STATUS_META[status].rank;
      }
    }
  }
  const badgeColor = urgentStatus ? (t[STATUS_META[urgentStatus].token] ?? t.accent) : totalTabs > 0 ? t.ansi2 : t.dim;
  const countText =
    totalTabs > spaceTabs.length
      ? tr(lang, "dockRunningTotal", { space: spaceTabs.length, total: totalTabs })
      : tr(lang, "dockRunning", { n: spaceTabs.length });
  const stop = (_e, cx) => cx.stop_propagation();
  const optDensity = readLayoutOptions().card_density;
  const isCompact = resolveEffectiveDensity(shared(DENSITY_KEY), optDensity) === "compact";
  const activeInspector = view.activeInspectorTab();
  const mode = view.currentWorkspaceMode();
  const newMenuOpen = Boolean(shared(NEW_MENU_OPEN_KEY));
  const zoom = Number(settings()?.zoom) || 1;
  const smooth = isSmoothMotion();

  return h_flex()
    .size_full()
    .px(10)
    .gap(8)
    .items_center()
    .bg(t.chrome)
    .child(
      h_flex()
        .h(24)
        .px(8.5)
        .gap(6)
        .flex_none()
        .items_center()
        .rounded(7)
        .bg(urgentStatus === "blocked" ? m.dangerTint : m.controlBg)
        .border(1)
        .border_color(urgentStatus === "blocked" ? m.dangerRim : m.hairlineFaint)
        .child(
          urgentStatus === "working"
            ? svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(750)
            : dot(badgeColor, 6),
        )
        .child(div().text_size(11.5).font_semibold().text_color(t.foreground).child(tr(lang, "dockLabel")))
        .child(div().text_size(11).text_color(t.muted).child(countText)),
    )
    .when(blockedAgents.length > 0, (el) =>
      el.child(
        h_flex()
          .id("kb-dock-needs-you")
          .h(24)
          .px(8.5)
          .gap(5)
          .flex_none()
          .items_center()
          .rounded(7)
          .bg(m.dangerTint)
          .border(1)
          .border_color(m.dangerRim)
          .text_size(11)
          .font_medium()
          .text_color(m.danger)
          .cursor_pointer()
          .hover((s) => s.bg(m.dangerTintHover))
          .active((s) => s.opacity(0.76))
          .tooltip(tr(lang, "needsYouJumpTip"))
          .on_mouse_down("left", stop)
          .on_click(() => {
            view.blockedCursor = (view.blockedCursor + 1) % blockedAgents.length;
            const target = blockedAgents[view.blockedCursor];
            run("terminal.peek", { terminal: target.address });
          })
          .child(breathingDot(t.blocked, 6, smooth))
          .child(tr(lang, "needsYouJump", { n: blockedAgents.length })),
      ),
    )
    .child(
      renderHorizontalSpringStrip(view, t, view.dockTabsScroll, {
        idPrefix: "kb-dock-tabs",
        zoom,
        smooth,
        height: 28,
        gap: 5,
        children:
          spaceTabs.length === 0
            ? [div().px(4).text_size(11.5).text_color(t.dim).flex_none().child(tr(lang, "dockEmpty"))]
            : spaceTabs.map((tb) => {
                const { status, lead } = activeTabStatus.get(tb.id) ?? tabStatusOf(tb, paneList, termByAddr, panesByTabId);
                const stMeta = status ? STATUS_META[status] : null;
                const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.dim;
                const label = formatTerminalTabLabel(tb, lead);
                const isSelected = Boolean(tb.active);
                const closeThisTab = () => {
                  const tabIds = new Set(spaceTabs.map((item) => item.id));
                  const tabPanes = paneList.filter((item) => item.tab === tb.id);
                  const spacePanes = paneList.filter((item) => tabIds.has(item.tab));
                  const plan = planCloseAction({
                    kind: "tab",
                    space: active,
                    tab: { ...tb, name: label },
                    spaceTabs,
                    tabPanes,
                    spacePanes,
                  });
                  if (typeof view.requestCloseAction === "function") view.requestCloseAction(plan, { skipBoardRefocus: true });
                  else if (plan?.command?.name) run(plan.command.name, plan.command.args ?? {});
                };

                return h_flex()
                  .id(`kb-dock-tab-${tb.id}`)
                  .h(26)
                  .pl(8.5)
                  .pr(4.5)
                  .gap(6)
                  .max_w(220)
                  .flex_none()
                  .items_center()
                  .rounded(8)
                  .bg(status === "blocked" ? m.dangerTint : isSelected ? m.thumbBg : m.chipBg)
                  .when(status === "blocked" || isSelected, (el) =>
                    el.border(1).border_color(status === "blocked" ? m.dangerRim : m.accentRim),
                  )
                  .when(isSelected, (el) => el.shadow_xs())
                  .cursor_pointer()
                  .when(label.length > 20, (el) => el.tooltip(label))
                  .hover((s) =>
                    s.bg(status === "blocked" ? m.dangerTintHover : isSelected ? m.thumbBg : m.controlHover),
                  )
                  .active((s) => s.opacity(0.80))
                  .on_mouse_down("middle", (_e, cx) => {
                    cx.stop_propagation();
                    closeThisTab();
                  })
                  .on_click(() => {
                    view.expandDock();
                    run("tab.select", { id: tb.id });
                  })
                  .when(status === "working", (el) =>
                    el.child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(750)),
                  )
                  .when(status === "blocked", (el) => el.child(breathingDot(t.blocked, 6, smooth)))
                  .when(status !== "working" && status !== "blocked", (el) => el.child(dot(stColor, 6)))
                  .child(icon(lead?.program, 12, isSelected ? t.foreground : t.muted))
                  .child(
                    div()
                      .min_w(0)
                      .text_size(11.5)
                      .font_medium()
                      .text_color(isSelected ? t.foreground : t.muted)
                      .truncate()
                      .child(label),
                  )
                  .child(
                    div()
                      .id(`kb-dock-close-${tb.id}`)
                      .size(18)
                      .flex_none()
                      .flex()
                      .items_center()
                      .justify_center()
                      .rounded(6)
                      .text_color(t.dim)
                      .tooltip(tr(lang, "dockCloseTabTip"))
                      .hover((s) => s.bg(m.dangerTint).text_color(m.danger))
                      .on_mouse_down("left", stop)
                      .on_click(closeThisTab)
                      .child(svg("mods/workspace-chrome/x.svg").size(10)),
                  );
              }),
      }),
    )
    .child(
      h_flex()
        .gap(4)
        .items_center()
        .flex_none()
        .child(
          ghostIconBtn(
            t,
            "kb-dock-add",
            "mods/workspace-chrome/plus.svg",
            tr(lang, "dockNewTip"),
            () => {},
            { active: newMenuOpen, color: newMenuOpen ? t.accent : t.dim, onMouseDown: (e) => view.openNewMenu(e?.bounds ?? null) },
          ),
        )
        .when(!collapsed && spaceTabs.length > 0, (el) =>
          el.child(
            ghostIconBtn(
              t,
              "kb-dock-split",
              "mods/workspace-chrome/panel-right.svg",
              tr(lang, "dockSplitTip"),
              () => run("pane.split", { direction: "right" }),
            ),
          ),
        )
        .child(
          ghostIconBtn(
            t,
            "kb-dock-files",
            "mods/workspace-chrome/files.svg",
            tr(lang, "dockFilesTip"),
            (_e, cx) => {
              view.toggleInspector("files");
              cx.notify();
            },
            { size: 24, iconSize: 12, active: activeInspector === "files", color: activeInspector === "files" ? t.accent : t.dim },
          ),
        )
        .child(
          ghostIconBtn(
            t,
            "kb-dock-changes",
            "mods/workspace-chrome/git-compare.svg",
            tr(lang, "dockChangesTip"),
            (_e, cx) => {
              view.toggleInspector("changes");
              cx.notify();
            },
            { size: 24, iconSize: 12, active: activeInspector === "changes", color: activeInspector === "changes" ? t.accent : t.dim },
          ),
        )
        .child(
          ghostIconBtn(
            t,
            "kb-density-toggle",
            "mods/workspace-chrome/layers.svg",
            tr(lang, isCompact ? "densityToComfortableTip" : "densityToCompactTip"),
            (_e, cx) => {
              view.toggleDensity();
              cx.notify();
            },
            { size: 24, iconSize: 12, active: isCompact, color: isCompact ? t.accent : t.dim },
          ),
        )
        .child(div().w(1).h(14).mx(2).bg(m.divider).flex_none())
        .child(
          segmented(
            t,
            "kb-workspace-mode",
            [
              {
                id: "kb-mode-board",
                label: tr(lang, "modeBoard"),
                w: lang === "zh" ? 38 : 44,
                active: mode === "board",
                onClick: (_e, cx) => {
                  view.setWorkspaceMode("board");
                  cx.notify();
                },
              },
              {
                id: "kb-mode-split",
                label: tr(lang, "modeSplit"),
                w: lang === "zh" ? 38 : 38,
                active: mode === "split",
                onClick: (_e, cx) => {
                  view.setWorkspaceMode("split");
                  cx.notify();
                },
              },
              {
                id: "kb-mode-term",
                label: tr(lang, "modeTerm"),
                w: lang === "zh" ? 38 : 40,
                active: mode === "terminal",
                onClick: (_e, cx) => {
                  view.setWorkspaceMode("terminal");
                  cx.notify();
                },
              },
            ],
            { h: 24, itemH: 18, radius: 8, thumbRadius: 6, textSize: 10.5 },
          ).tooltip(tr(lang, "workspaceModeTip")),
        ),
    );
}

export function renderPaneHeader(view, t) {
  const lang = getLang();
  const p = panes().find((x) => x.pane === props().pane);
  const core = p?.terminal ? terminals().find((tm) => tm.address === p.terminal) : null;
  const rawSt = p?.status ?? (STATUS_META[core?.status] ? core.status : null);
  const bg = p?.program_background ?? null;
  const pt = bg ? (computeProgramInkColors(t, bg) ?? t) : t;
  const smooth = isSmoothMotion();
  const cleanText = (value) => {
    const text = String(value ?? "").trim();
    return text && !/^t\d+$/i.test(text) ? text : "";
  };
  const cleanTitle = cleanText(core?.title) || cleanText(core?.name) || cleanText(p?.title);
  const paneTitle =
    cleanText(p?.name) ||
    ((p?.program?.agent || p?.program?.shell) && p?.program?.name) ||
    cleanTitle ||
    p?.program?.name ||
    tr(lang, "shellName");
  const homePrefix = (typeof home === "function" ? normSlash(home()) : "").replace(/\/+$/, "");
  const cwd = normSlash(p?.cwd).replace(/\/+$/, "");
  const homeLower = homePrefix.toLowerCase();
  const cwdLower = cwd.toLowerCase();
  const displayCwd =
    homePrefix && (cwdLower === homeLower || cwdLower.startsWith(`${homeLower}/`))
      ? `~${cwd.slice(homePrefix.length)}`
      : cwd;
  const pathBranch = [displayCwd, cleanText(p?.branch)].filter(Boolean).join(" · ");

  return h_flex()
    .id(`kb-pane-head-${p?.pane ?? "x"}`)
    .size_full()
    .px(12)
    .gap(8)
    .items_center()
    .when(!bg, (el) => el.bg(pt.background))
    .on_hover((hovered, cx) => {
      view.paneHovered = hovered;
      cx.notify();
    })
    .on_mouse_down("left", (e, cx) => {
      if (e.click_count >= 2 && p?.pane) {
        cx.stop_propagation();
        view.openRenamePane?.(p.pane, p.name ?? "");
      }
    })
    .on_mouse_down("right", (_e, cx) => {
      if (!p?.pane) return;
      cx.stop_propagation();
      view.openTerminalMenu?.(p.pane, p.terminal ?? null);
    })
    .on_click(() => p?.pane && run("pane.focus", { pane: p.pane }))
    .child(icon(p?.program, 13, p?.focused || bg ? pt.foreground : pt.dim))
    .child(
      div()
        .max_w(220)
        .text_size(11.5)
        .font_medium()
        .text_color(pt.foreground)
        .truncate()
        .when(paneTitle.length > 18, (el) => el.tooltip(paneTitle))
        .child(paneTitle),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .text_size(10.5)
        .text_color(pt.dim)
        .truncate()
        .when(Boolean(pathBranch), (el) => el.tooltip(pathBranch))
        .child(pathBranch),
    )
    .when(Boolean(p?.scroll && p.scroll.from_bottom > 0 && p.terminal), (el) =>
      el.child(
        h_flex()
          .id(`kb-pane-jump-${p.pane}`)
          .h(18)
          .px(6)
          .gap(3)
          .flex_none()
          .items_center()
          .rounded(5)
          .text_size(10)
          .font_medium()
          .text_color(pt.muted)
          .cursor_pointer()
          .tooltip(tr(lang, "paneJumpBottomTip"))
          .hover((s) => s.bg(pt.hover).text_color(pt.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            run("terminal.scroll", { to: "bottom", terminal: p.terminal });
          })
          .child("↓")
          .child(tr(lang, "paneJumpBottom")),
      ),
    )
    .when(rawSt === "working", (el) =>
      el.child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(pt.working).spin(750).flex_none()),
    )
    .when(rawSt === "blocked", (el) =>
      el.child(
        h_flex()
          .h(18)
          .px(6.5)
          .gap(5)
          .flex_none()
          .items_center()
          .rounded(6)
          .bg(withAlpha(pt.blocked, 0.16, pt.raised))
          .text_size(10)
          .font_medium()
          .text_color(pt.blocked)
          .child(breathingDot(pt.blocked, 5, smooth))
          .child(tr(lang, "stBlocked")),
      ),
    )
    .when(rawSt === "done", (el) => el.child(dot(pt.done, 6)))
    .when(Boolean(p?.pane) && (view.paneHovered || p?.zoomed), (el) =>
      el
        .when(view.paneHovered, (actions) =>
          actions
            .child(
              ghostIconBtn(
                pt,
                `kb-pane-split-right-${p.pane}`,
                "mods/pane/split-right.svg",
                tr(lang, "paneSplitRightTip"),
                (_e, cx) => {
                  cx.stop_propagation();
                  run("pane.split", { direction: "right", pane: p.pane });
                },
                { size: 22, iconSize: 11, color: pt.dim },
              ),
            )
            .child(
              ghostIconBtn(
                pt,
                `kb-pane-split-down-${p.pane}`,
                "mods/pane/split-down.svg",
                tr(lang, "paneSplitDownTip"),
                (_e, cx) => {
                  cx.stop_propagation();
                  run("pane.split", { direction: "down", pane: p.pane });
                },
                { size: 22, iconSize: 11, color: pt.dim },
              ),
            ),
        )
        .child(
          ghostIconBtn(
            pt,
            `kb-pane-zoom-${p.pane}`,
            p.zoomed ? "mods/pane/unzoom.svg" : "mods/pane/zoom.svg",
            tr(lang, p.zoomed ? "paneUnzoomTip" : "paneZoomTip"),
            (_e, cx) => {
              cx.stop_propagation();
              run("pane.zoom", { pane: p.pane });
            },
            { size: 22, iconSize: 11, color: p.zoomed ? pt.accent : pt.dim },
          ),
        )
        .when(view.paneHovered, (actions) =>
          actions.child(
            ghostIconBtn(
              pt,
              `kb-pane-close-${p.pane}`,
              "mods/pane/close.svg",
              tr(lang, "paneCloseTip"),
              (_e, cx) => {
                cx.stop_propagation();
                const allSpaces = spaces();
                const allPanes = panes();
                const hostSpace = allSpaces.find((s) => (s.tabs ?? []).some((tb) => tb.id === p.tab)) ?? null;
                const hostTabs = hostSpace?.tabs ?? [];
                const hostTab = hostTabs.find((tb) => tb.id === p.tab) ?? null;
                const tabIds = new Set(hostTabs.map((tb) => tb.id));
                const tabPanes = allPanes.filter((item) => item.tab === p.tab);
                const spacePanes = allPanes.filter((item) => tabIds.has(item.tab));
                const plan = planCloseAction({
                  kind: "pane",
                  space: hostSpace,
                  tab: hostTab ? { ...hostTab, name: hostTab.named ? hostTab.name : paneTitle } : null,
                  pane: p,
                  spaceTabs: hostTabs,
                  tabPanes,
                  spacePanes,
                });
                if (typeof view.requestCloseAction === "function") view.requestCloseAction(plan, { skipBoardRefocus: true });
                else if (plan?.command?.name) run(plan.command.name, plan.command.args ?? {});
              },
              { size: 22, iconSize: 11, color: pt.dim, hoverColor: pt.blocked, hoverBg: withAlpha(pt.blocked, 0.16, pt.hover) },
            ),
          ),
        ),
    );
}
