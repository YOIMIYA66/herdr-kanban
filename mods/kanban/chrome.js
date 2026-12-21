import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, Scrollbar } from "gpui-base";
import { spaces, panes, terminals, agents, props, run, window, settings, keys, closeOverlay, shared, setShared, home, updates } from "herdr";
import { tr } from "./i18n.js";
import { PRIORITIES, resolveEffectiveDensity, computeProgramInkColors, normalizeHeaderWidth, computeCompletionProgress, computeSpacePickerLayout, computeNewMenuLayout, buildNewMenuChoices, formatHerdrShortcut, NEW_MENU_VIEWPORT_CHROME_OFFSET, NEW_MENU_ROW_HEIGHT, NEW_MENU_ROW_GAP, computeSmoothScrollMetrics, applySmoothWheelDelta, computeRowRevealScrollY, computeHeaderLayout, hasPendingHerdrUpdate, filterTasks, normalizeTags, formatTerminalTabLabel } from "./store.js";
import { STATUS_META, SCOPE_KEY, PRIO_KEY, TAG_KEY, QUERY_KEY, FOCUS_SEARCH_KEY, FOCUS_BOARD_KEY, LANG_KEY, DENSITY_KEY, SPACE_PICKER_OPEN_KEY, NEW_MENU_OPEN_KEY, dot, breathingDot, normSlash, headerMacInset, getLang, readLayoutOptions, isSmoothMotion, icon, machineChip, spaceMark, tabStatusOf, segmented, headerBtn, ghostIconBtn, winBtn } from "./ui.js";

export function renderHeader(view, t, cx) {
  view.syncIfStale(cx);
  const lang = getLang();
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
  const totalTasksCount = view.store.tasks.length;
  const searchMatchCount = trimmedQuery
    ? filterTasks(view.store.tasks, {
        scope,
        activeSpaceId: active?.id ?? "",
        priority: prio,
        tag: tagFilter,
        query,
      }).length
    : totalTasksCount;
  const headerLayout = computeHeaderLayout(logicalWidth, {
    lang,
    hasSpaceBadge,
    searchActive: view.searchFocused || Boolean(query),
  });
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
    .border_color(t.border)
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
        .px(9)
        .gap(6)
        .max_w(headerLayout.spaceMaxWidth)
        .flex_none()
        .items_center()
        .rounded(7)
        .bg(spacePickerOpen ? t.raised : t.surface)
        .border(1)
        .border_color(spacePickerOpen ? t.accent : t.border)
        .when(spacePickerOpen, (el) => el.shadow_2xs())
        .cursor_pointer()
        .tooltip(active?.name ? `${active.name} — ${tr(lang, "spaceSwitcherTip")}` : tr(lang, "spaceSwitcherTip"))
        .hover((s) =>
          s.bg(spacePickerOpen ? t.raised : t.hover).border_color(spacePickerOpen ? t.accent : t.muted),
        )
        .active((s) => s.bg(t.selected))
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
            .when(smooth, (el) => el.spring("top", { response: 170, damping: 0.9 }))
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
        .px(8)
        .gap(6)
        .flex_none()
        .items_center()
        .rounded(7)
        .bg(t.background)
        .border(1)
        .border_color(view.searchFocused ? t.accent : t.border)
        .when(smooth, (el) => el.spring("width", { response: 175, damping: 0.96 }))
        .on_mouse_down("left", stop)
        .on_key_down((e, cx) => {
          if (e.key !== "escape") return;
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
        .when(Boolean(trimmedQuery) && headerLayout.searchWidth >= 140 && totalTasksCount > 0, (el) =>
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
        .child(div().w(1).h(16).mx(1).bg(t.border).flex_none())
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
  const p = props() ?? {};
  const allSpaces = spaces();
  const hasRemoteSpaces = allSpaces.some((s) => Boolean(s.machine));
  const spaceMarkMode = readLayoutOptions().space_marks === "letter" ? "letter" : "color";
  const smooth = isSmoothMotion();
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
      .bg(active && keyFocused ? t.selected : active ? t.raised : keyFocused ? t.hover : t.popover)
      .text_size(12.25)
      .when(active, (el) => el.font_medium())
      .text_color(active || keyFocused ? t.foreground : t.muted)
      .cursor_pointer()
      .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
      .hover((s) => s.bg(active ? t.selected : t.hover).text_color(t.foreground))
      .active((s) => s.bg(t.selected).opacity(0.85))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => view.activateSpaceEntry(entry, p.overlay, lang))
      .child(leading)
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(trailing), (el) => el.child(trailing));
  };

  return v_flex()
    .id("kb-space-popup")
    .track_focus(view.handle)
    .on_mouse_down("left", () => closeOverlay(p.overlay))
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
        return;
      }
      if (entries.length === 0) return;
      if (e.key === "down" || e.key === "j") {
        view.spaceKeyNav = true;
        view.spaceCursor = (cursor + 1) % entries.length;
        cx.notify();
        cx.stop_propagation();
      } else if (e.key === "up" || e.key === "k") {
        view.spaceKeyNav = true;
        view.spaceCursor = (cursor - 1 + entries.length) % entries.length;
        cx.notify();
        cx.stop_propagation();
      } else if (e.key === "enter") {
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
        .rounded(10)
        .bg(t.popover)
        .border(1)
        .border_color(t.border)
        .shadow_lg()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .when(smooth, (el) =>
          el
            .spring("top", { response: 135, damping: 1 })
            .transition("opacity", { duration: 130, easing: "ease-out" }),
        )
        .child(
          v_flex()
            .size_full()
            .rounded(9)
            .overflow_hidden()
            .p(6)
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
            .child(
              div()
                .relative()
                .flex_1()
                .min_h(0)
                .child(
                  v_flex()
                    .id("kb-sp-list-scroll")
                    .size_full()
                    .overflow_y_scroll()
                    .when(allSpaces.length > 6, (el) => el.pr(16))
                    .gap(2)
                    .when(allSpaces.length === 0, (el) =>
                      el.child(
                        h_flex()
                          .h(32)
                          .px(9)
                          .items_center()
                          .text_size(11.5)
                          .text_color(t.dim)
                          .child(tr(lang, "noSpace")),
                      ),
                    )
                    .children(
                      allSpaces.map((s, idx) => {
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
                                .px(5)
                                .py(1)
                                .rounded(5)
                                .bg(t.chrome)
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
                          { active: s.active, focused: cursor === idx, height: 32, entry: entries[idx], tooltipText: s.name.length > 22 ? s.name : "" },
                        );
                      }),
                    ),
                )
                .when(allSpaces.length > 6, (el) =>
                  el.child(
                    Scrollbar.vertical("kb-sp-list-scroll")
                      .mode("hover")
                      .absolute()
                      .top(4)
                      .bottom(4)
                      .left(0)
                      .right(2),
                  ),
                ),
            )
            .child(div().h(1).my(4).mx(6).bg(t.border).flex_none())
            .child(
              v_flex()
                .gap(2)
                .flex_none()
                .child(
                  row(
                    "kb-sp-open-folder",
                    svg("mods/workspace-chrome/folder-plus.svg").size(13).text_color(t.muted).flex_none(),
                    tr(lang, "openFolder"),
                    null,
                    {
                      focused: cursor === allSpaces.length,
                      height: 30,
                      entry: entries[allSpaces.length],
                      index: allSpaces.length,
                    },
                  ),
                )
                .child(
                  row(
                    "kb-sp-new",
                    svg("mods/workspace-chrome/plus.svg").size(13).text_color(t.muted).flex_none(),
                    tr(lang, "newSpace"),
                    null,
                    {
                      focused: cursor === allSpaces.length + 1,
                      height: 30,
                      entry: entries[allSpaces.length + 1],
                      index: allSpaces.length + 1,
                    },
                  ),
                ),
            ),
        ),
    );
}

export function renderNewMenu(view, t) {
  const lang = getLang();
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
  const fallbackViewportH = Math.max(NEW_MENU_ROW_HEIGHT, cardHeight - NEW_MENU_VIEWPORT_CHROME_OFFSET);
  const viewportHeight = view.newMenuViewportH > 0 ? view.newMenuViewportH : fallbackViewportH;
  const scrollMetrics = computeSmoothScrollMetrics({
    contentHeight: fullContentHeight,
    viewportHeight,
    scrollY: view.newMenuScrollY ?? 0,
    trackPadding: 6,
    minThumbHeight: 30,
  });
  const isScrollable = scrollMetrics.scrollable;
  const scrollY = scrollMetrics.scrollY;
  const scrollInputKind = view.newMenuScrollKind ?? "wheel";
  const scrollSpringResponse =
    scrollInputKind === "touch" ? 60 : scrollInputKind === "key" ? 145 : 175;
  const useScrollSpring = smooth && isScrollable && scrollInputKind !== "drag";
  const thumbHot = Boolean(view.newMenuScrollActive || view.newMenuRailHovered || view.newMenuThumbDrag);

  const pulseScrollActivity = (cx) => {
    view.newMenuScrollActive = true;
    try { view.newMenuScrollIdleTimer?.cancel?.(); } catch {}
    view.newMenuScrollIdleTimer = cx?.timer?.after?.(560, (cx) => {
      if (!view.disposed) {
        view.newMenuScrollActive = false;
        view.newMenuScrollIdleTimer = null;
        cx.notify();
      }
    }) ?? null;
  };

  const stepCursor = (delta, cx) => {
    if (entries.length === 0 || firstEnabled < 0) return;
    let next = cursor >= 0 ? cursor : delta > 0 ? -1 : entries.length;
    for (let step = 0; step < entries.length; step += 1) {
      next = (next + delta + entries.length) % entries.length;
      if (entries[next]?.enabled) {
        view.newMenuCursor = next;
        if (entries[next].kind === "agent" && isScrollable) {
          const nextY = computeRowRevealScrollY({
            scrollY,
            maxScroll: scrollMetrics.maxScroll,
            rowIndex: entries[next].agentIndex,
            rowHeight: NEW_MENU_ROW_HEIGHT,
            rowGap: NEW_MENU_ROW_GAP,
            topPad: 2,
            viewportHeight,
            edgeMargin: 6,
          });
          if (nextY !== scrollY) {
            view.newMenuScrollY = nextY;
            view.newMenuScrollKind = "key";
            pulseScrollActivity(cx);
          }
        }
        return;
      }
    }
  };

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
      .bg(focused ? t.hover : t.popover)
      .text_size(12.25)
      .text_color(!enabled ? t.dim : focused ? t.foreground : t.muted)
      .when(!enabled, (el) => el.opacity(0.55))
      .when(enabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .active((s) => s.bg(t.selected).opacity(0.85)),
      )
      .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => {
        if (enabled) view.activateNewMenuEntry(entry, p.overlay);
      })
      .child(leading)
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(hint), (el) =>
        el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(hint)),
      );
  };

  const footerStartIndex = 1 + choices.length;
  let installedCounter = 0;

  return v_flex()
    .id("kb-new-menu-popup")
    .track_focus(view.handle)
    .on_mouse_down("left", () => closeOverlay(p.overlay))
    .on_window_mouse_move((e, cx) => {
      const drag = view.newMenuThumbDrag;
      if (!drag) return;
      if (e.pressed_button !== "left") {
        view.newMenuThumbDrag = null;
        cx.notify();
        return;
      }
      if (drag.thumbTravel <= 0 || drag.maxScroll <= 0) return;
      const deltaLogical = (Number(e.position?.y ?? drag.startY) - drag.startY) / zoom;
      const nextY = Math.max(0, Math.min(drag.maxScroll, drag.startScrollY + (deltaLogical / drag.thumbTravel) * drag.maxScroll));
      if (Math.abs(nextY - (view.newMenuScrollY ?? 0)) >= 0.5) {
        view.newMenuScrollY = Math.round(nextY);
        view.newMenuScrollKind = "drag";
        cx.notify();
      }
    })
    .on_window_mouse_up("left", (_e, cx) => {
      if (!view.newMenuThumbDrag) return;
      view.newMenuThumbDrag = null;
      pulseScrollActivity(cx);
      cx.notify();
    })
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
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
      if (key === "down" || key === "arrowdown" || key === "j") {
        stepCursor(1, cx);
        cx.notify();
        cx.stop_propagation();
      } else if (key === "up" || key === "arrowup" || key === "k") {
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
        .rounded(10)
        .bg(t.popover)
        .border(1)
        .border_color(t.border)
        .shadow_lg()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .when(smooth, (el) =>
          el
            .spring("top", { response: 135, damping: 1 })
            .transition("opacity", { duration: 130, easing: "ease-out" }),
        )
        .child(
          v_flex()
            .size_full()
            .rounded(9)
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
            .child(
              div()
                .id("kb-nm-agents-viewport")
                .relative()
                .flex_1()
                .min_h(0)
                .overflow_hidden()
                .on_size_change((size, cx) => {
                  const logicalH = Math.round((Number(size?.height) || 0) / zoom);
                  if (logicalH > 0 && Math.abs(logicalH - (view.newMenuViewportH ?? 0)) >= 1) {
                    view.newMenuViewportH = logicalH;
                    cx.notify();
                  }
                })
                .when(isScrollable, (el) =>
                  el.on_scroll_wheel((e, cx) => {
                    const res = applySmoothWheelDelta({
                      scrollY,
                      maxScroll: scrollMetrics.maxScroll,
                      deltaY: e?.delta?.y ?? 0,
                      deltaLinesY: e?.delta_lines?.y ?? null,
                      now: Date.now(),
                      lastWheelAt: view.newMenuLastWheelAt ?? 0,
                      lastWheelDir: view.newMenuLastWheelDir ?? 0,
                      streak: view.newMenuWheelStreak ?? 0,
                    });
                    view.newMenuLastWheelAt = res.lastWheelAt;
                    view.newMenuLastWheelDir = res.lastWheelDir;
                    view.newMenuWheelStreak = res.streak;
                    view.newMenuScrollKind = res.inputKind;
                    if (res.changed) {
                      view.newMenuScrollY = res.scrollY;
                      pulseScrollActivity(cx);
                      cx.notify();
                    }
                    cx.stop_propagation();
                  }),
                )
                .child(
                  v_flex()
                    .id("kb-nm-agents-track")
                    .absolute()
                    .left(0)
                    .right(0)
                    .top(-scrollY)
                    .py(2)
                    .when(isScrollable, (el) => el.pr(18))
                    .when(useScrollSpring, (el) =>
                      el.spring("top", { response: scrollSpringResponse, damping: 1, epsilon: 0.25 }),
                    )
                    .gap(NEW_MENU_ROW_GAP)
                    .children(
                      choices.map((agent, idx) => {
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
                      }),
                    )
                    .when(failed || choices.length === 0, (el) =>
                      el.child(
                        h_flex()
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
                          ),
                      ),
                    ),
                )
                .when(isScrollable, (el) =>
                  el
                    .child(
                      div()
                        .id("kb-nm-top-hairline")
                        .absolute()
                        .top(0)
                        .left(6)
                        .right(18)
                        .h(1)
                        .bg(t.border)
                        .opacity(scrollMetrics.canScrollUp ? 0.65 : 0)
                        .when(smooth, (bar) => bar.transition("opacity", { duration: 120, easing: "ease-out" })),
                    )
                    .child(
                      div()
                        .id("kb-nm-scroll-rail")
                        .absolute()
                        .top(6)
                        .bottom(6)
                        .right(1)
                        .w(12)
                        .cursor_pointer()
                        .on_hover((hovered, cx) => {
                          if (Boolean(view.newMenuRailHovered) !== hovered) {
                            view.newMenuRailHovered = hovered;
                            cx.notify();
                          }
                        })
                        .on_mouse_down("left", (e, cx) => {
                          cx.stop_propagation();
                          const localY = (Number(e?.local_position?.y ?? 0)) / zoom;
                          const inThumb =
                            localY >= scrollMetrics.thumbTop - 4 &&
                            localY <= scrollMetrics.thumbTop + scrollMetrics.thumbHeight + 4;
                          let nextScrollY = scrollY;
                          if (!inThumb && scrollMetrics.thumbTravel > 0) {
                            const targetThumbTop = Math.max(
                              0,
                              Math.min(scrollMetrics.thumbTravel, localY - scrollMetrics.thumbHeight / 2),
                            );
                            nextScrollY = Math.round((targetThumbTop / scrollMetrics.thumbTravel) * scrollMetrics.maxScroll);
                            view.newMenuScrollY = nextScrollY;
                            view.newMenuScrollKind = "key";
                          }
                          view.newMenuThumbDrag = {
                            startY: Number(e?.position?.y ?? 0),
                            startScrollY: nextScrollY,
                            thumbTravel: scrollMetrics.thumbTravel,
                            maxScroll: scrollMetrics.maxScroll,
                          };
                          cx.notify();
                        })
                        .child(
                          div()
                            .id("kb-nm-scroll-thumb")
                            .absolute()
                            .left(thumbHot ? 3 : 4)
                            .top(scrollMetrics.thumbTop)
                            .w(thumbHot ? 5 : 4)
                            .h(scrollMetrics.thumbHeight)
                            .rounded(4)
                            .bg(thumbHot ? t.muted : t.dim)
                            .opacity(thumbHot ? 0.78 : 0.34)
                            .when(useScrollSpring, (thumb) =>
                              thumb.spring("top", { response: scrollSpringResponse, damping: 1, epsilon: 0.25 }),
                            )
                            .when(smooth, (thumb) =>
                              thumb
                                .transition("opacity", { duration: 180, easing: "ease-out" })
                                .transition("left", { duration: 120, easing: "ease-out" })
                                .transition("width", { duration: 120, easing: "ease-out" }),
                            ),
                        ),
                    ),
                ),
            )
            .child(div().h(1).my(5).mx(6).bg(t.border).flex_none())
            .child(
              v_flex()
                .gap(2)
                .flex_none()
                .child(
                  row(
                    "kb-nm-space",
                    svg("mods/workspace-chrome/plus.svg")
                      .size(13)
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
                      .size(13)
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
                      .size(13)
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
  const allSpaces = spaces();
  const active = allSpaces.find((s) => s.active);
  const spaceTabs = active?.tabs ?? [];
  const totalTabs = allSpaces.reduce((acc, s) => acc + (s.tabs?.length ?? 0), 0);
  const paneList = panes();
  const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
  const collapsed = view.isDockCollapsed();
  const blockedAgents = agents().filter((a) => a.status === "blocked");

  let urgentStatus = null;
  let urgentRank = 0;
  for (const s of allSpaces) {
    for (const tb of s.tabs ?? []) {
      const { status } = tabStatusOf(tb, paneList, termByAddr);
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
        .px(8)
        .gap(6)
        .flex_none()
        .items_center()
        .rounded(6)
        .bg(t.surface)
        .border(1)
        .border_color(urgentStatus === "blocked" ? t.blocked : t.border)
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
          .px(8)
          .gap(5)
          .flex_none()
          .items_center()
          .rounded(6)
          .bg(t.raised)
          .border(1)
          .border_color(t.blocked)
          .text_size(11)
          .font_medium()
          .text_color(t.blocked)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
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
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(5)
        .items_center()
        .overflow_x_scrollbar()
        .when(spaceTabs.length === 0, (el) =>
          el.child(div().px(4).text_size(11.5).text_color(t.dim).child(tr(lang, "dockEmpty"))),
        )
        .children(
          spaceTabs.map((tb) => {
            const { status, lead } = tabStatusOf(tb, paneList, termByAddr);
            const stMeta = status ? STATUS_META[status] : null;
            const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.dim;
            const label = formatTerminalTabLabel(tb, lead);
            const isSelected = Boolean(tb.active);

            return h_flex()
              .id(`kb-dock-tab-${tb.id}`)
              .h(26)
              .pl(8)
              .pr(4)
              .gap(6)
              .max_w(220)
              .flex_none()
              .items_center()
              .rounded(7)
              .border(1)
              .border_color(status === "blocked" ? t.blocked : isSelected ? t.accent : t.border)
              .bg(isSelected ? t.raised : t.surface)
              .cursor_pointer()
              .tooltip(label)
              .hover((s) => s.bg(t.hover))
              .active((s) => s.bg(t.selected))
              .on_click(() => {
                view.expandDock();
                run("tab.select", { id: tb.id });
              })
              .when(status === "working", (el) =>
                el.child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(750)),
              )
              .when(status !== "working", (el) => el.child(dot(stColor, 6)))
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
                  .rounded(5)
                  .text_color(t.dim)
                  .tooltip(tr(lang, "dockCloseTabTip"))
                  .hover((s) => s.bg(t.surface).text_color(t.blocked))
                  .on_mouse_down("left", stop)
                  .on_click(() => run("tab.close", { id: tb.id }))
                  .child(svg("mods/workspace-chrome/x.svg").size(10)),
              );
          }),
        ),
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
            { color: newMenuOpen ? t.accent : t.dim, onMouseDown: (e) => view.openNewMenu(e?.bounds ?? null) },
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
            { size: 24, iconSize: 12, color: activeInspector === "files" ? t.accent : t.dim },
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
            { size: 24, iconSize: 12, color: activeInspector === "changes" ? t.accent : t.dim },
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
            { size: 24, iconSize: 12, color: isCompact ? t.accent : t.dim },
          ),
        )
        .child(div().w(1).h(14).mx(2).bg(t.border).flex_none())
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
            { h: 24, itemH: 18, radius: 7, thumbRadius: 5, textSize: 10.5 },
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
    .on_click(() => p?.pane && run("pane.focus", { pane: p.pane }))
    .child(icon(p?.program, 13, p?.focused || bg ? pt.foreground : pt.dim))
    .child(div().max_w(220).text_size(11.5).font_medium().text_color(pt.foreground).truncate().tooltip(paneTitle).child(paneTitle))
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
          .px(6)
          .gap(5)
          .flex_none()
          .items_center()
          .rounded(5)
          .bg(pt.raised)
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
                run("pane.close", { pane: p.pane });
              },
              { size: 22, iconSize: 11, color: pt.dim, hoverColor: pt.blocked },
            ),
          ),
        ),
    );
}
