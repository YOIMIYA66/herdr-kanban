import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, TextView } from "gpui-base";
import { agents, spaces, panes, terminals, props, run, settings, keys, window, notify, closeOverlay, shared, setShared } from "herdr";
import { tr, trCount } from "./i18n.js";
import { COLUMNS, PRIORITIES, unmetDepsOf, findUnblockedDependents, filterArchivedTasks, normalizeTags, toggleArchiveTagQuery, stepQuickLookTask, buildTerminalMenuItems, summarizeSubtasks } from "./store.js";
import { CARD_MENU_ROW_HEIGHT, CARD_MENU_HEADER_HEIGHT, CARD_MENU_INLINE_ROW_HEIGHT, CARD_MENU_PADDING_Y, normalizeNavKey, truncateGraphemes } from "./layout-math.js";
import { STATUS_META, TAG_KEY, TOGGLE_SELECT_TASK_KEY, dot, breathingDot, getLang, readTerminalTail, isSmoothMotion, executorLabel, shortExecutorLabel, matchLiveTask, closeLinkedTerminal, ghostIconBtn, cardPillBtn, tagPill, sheetSectionLabel, sheetTextField, sheetEscBtn, sheetPill, sheetFooterBtn, scrollableSection, surfaceOf, withAlpha } from "./ui.js";

export function renderCardMenu(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const stop = (_e, cx) => cx.stop_propagation();
  const p = props() ?? {};
  const task = p.task;
  const live = p.live ?? null;
  const unmet = Array.isArray(p.unmet) ? p.unmet : [];
  const isDoneCol = task.column === "done";
  const labelColW = lang === "zh" ? 42 : 48;
  const divider = () => div().h(1).mx(7).my(4).bg(m.divider).flex_none();
  const rows = [];
  const addRow = (id, iconPath, label, onClick, opts = {}) =>
    rows.push({
      id,
      iconPath,
      label,
      onClick,
      color: opts.color ?? t.foreground,
      iconColor: opts.iconColor ?? (opts.color ?? t.muted),
      shortcut: opts.shortcut ?? "",
      hotkey: opts.hotkey ?? "",
      medium: Boolean(opts.medium),
      danger: Boolean(opts.danger),
      dangerSolid: Boolean(opts.dangerSolid),
      tooltipText: opts.tooltipText ?? "",
    });
  const pill = (id, label, active, onClick, color = null) => {
    const activeHue = color ?? t.accent;
    const activeBg = withAlpha(activeHue, m.isDark ? 0.16 : 0.11, t.raised);
    const activeRim = withAlpha(activeHue, m.isDark ? 0.30 : 0.25, activeHue);
    return h_flex()
      .id(id)
      .flex_1()
      .min_w(0)
      .h(24)
      .px(3)
      .items_center()
      .justify_center()
      .rounded(6.5)
      .bg(active ? activeBg : m.chipBg)
      .when(active, (el) => el.border(1).border_color(activeRim))
      .text_size(10.5)
      .font_medium()
      .text_color(active ? (color ?? t.foreground) : t.muted)
      .cursor_pointer()
      .hover((s) =>
        s
          .bg(active ? withAlpha(activeHue, m.isDark ? 0.23 : 0.16, t.hover) : m.chipHover)
          .text_color(active ? (color ?? t.foreground) : t.foreground),
      )
      .active((s) => s.opacity(0.76))
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(div().min_w(0).truncate().child(label));
  };

  const primaryLabel = live
    ? tr(lang, "focusBtn")
    : unmet.length > 0
      ? tr(lang, "waitBtn")
      : task.runCount > 0
        ? tr(lang, "rerunBtn")
        : tr(lang, "runBtn");
  const menuColumnKeys = {
    todo: "colTodo",
    in_progress: "colInProgressShort",
    in_review: "colInReviewShort",
    done: "colDone",
  };
  const priorityLabelKeys = { high: "prioHigh", medium: "prioMediumMenu", low: "prioLow" };
  const shortTitle = truncateGraphemes(task.title, 22);
  const execText = shortExecutorLabel(task.role, Array.isArray(view.executors) ? view.executors : [], lang);

  const row = (idx) => {
    const r = rows[idx];
    const focused = idx === cursor;
    return h_flex()
      .id(r.id)
      .h(CARD_MENU_ROW_HEIGHT)
      .px(8)
      .gap(9)
      .rounded(7)
      .items_center()
      .flex_none()
      .when(r.dangerSolid, (el) => el.bg(m.danger).shadow_xs())
      .when(!r.dangerSolid && focused, (el) => el.bg(r.danger ? m.dangerTint : m.rowActive))
      .text_size(12.8)
      .when(r.medium, (el) => el.font_medium())
      .text_color(r.dangerSolid ? m.dangerSolidInk : r.color)
      .cursor_pointer()
      .when(Boolean(r.tooltipText), (el) => el.tooltip(r.tooltipText))
      .hover((s) =>
        r.dangerSolid
          ? s.opacity(0.90)
          : s.bg(r.danger ? m.dangerTint : m.rowHover).text_color(r.danger ? m.danger : r.color),
      )
      .active((s) =>
        r.dangerSolid
          ? s.opacity(0.76)
          : s.bg(r.danger ? m.dangerTintHover : m.rowActive).opacity(0.85),
      )
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((e, cx) => r.onClick(e, cx))
      .when(Boolean(r.iconPath), (el) =>
        el.child(svg(r.iconPath).size(14).text_color(r.dangerSolid ? m.dangerSolidInk : r.iconColor).flex_none()),
      )
      .child(div().flex_1().min_w(0).truncate().child(r.label))
      .when(Boolean(r.shortcut), (el) =>
        el.child(div().flex_none().text_size(11).text_color(t.dim).child(r.shortcut)),
      );
  };

  if (!isDoneCol) {
    const isBlockedPrimary = unmet.length > 0 && !live;
    const primaryColor = isBlockedPrimary ? t.blocked : t.accent;
    addRow(
      `kb-menu-primary-${task.id}`,
      isBlockedPrimary ? "mods/workspace-chrome/clock.svg" : "mods/workspace-chrome/terminal.svg",
      primaryLabel,
      (_e, cx) => {
        view.runOrFocusTask(cx, task, live, unmet, p.overlay);
      },
      { color: primaryColor, iconColor: primaryColor, medium: true, shortcut: isBlockedPrimary ? "" : "Enter" },
    );
  }
  if (!isDoneCol && live?.status === "blocked" && Boolean(live.address)) {
    addRow(
      `kb-menu-peek-${task.id}`,
      "mods/workspace-chrome/monitor.svg",
      tr(lang, "peekTerminal"),
      () => {
        view.skipBoardRefocusOnClose = true;
        run("terminal.peek", { terminal: live.address });
        closeOverlay(p.overlay);
      },
      { color: t.blocked, iconColor: t.blocked, shortcut: "p", hotkey: "p", tooltipText: tr(lang, "peekTip") },
    );
  }
  if (task.column === "in_progress" && live?.status === "done") {
    addRow(
      `kb-menu-review-${task.id}`,
      "mods/workspace-chrome/chevron-right.svg",
      tr(lang, "moveToReview"),
      (_e, cx) => {
        view.moveTask(cx, task.id, "in_review", null, p.overlay);
      },
      { color: t.accent, iconColor: t.accent },
    );
  }
  if (task.column === "in_review" && live?.status === "done") {
    addRow(
      `kb-menu-done-${task.id}`,
      "mods/workspace-chrome/check.svg",
      tr(lang, "moveToDone"),
      (_e, cx) => {
        view.moveTask(cx, task.id, "done", null, p.overlay);
      },
      { color: t.ansi2, iconColor: t.ansi2 },
    );
  }
  if (isDoneCol && Boolean(live)) {
    addRow(
      `kb-menu-close-term-${task.id}`,
      "mods/workspace-chrome/x.svg",
      tr(lang, "closeLinkedTerm"),
      () => {
        closeLinkedTerminal(task);
        closeOverlay(p.overlay);
      },
      { color: t.working, iconColor: t.working },
    );
  }
  if (isDoneCol) {
    addRow(
      `kb-menu-reopen-${task.id}`,
      "mods/workspace-chrome/chevron-left.svg",
      tr(lang, "reopenTodo"),
      (_e, cx) => {
        view.moveTask(cx, task.id, "todo", null, p.overlay);
      },
    );
    addRow(
      `kb-menu-archive-${task.id}`,
      "mods/workspace-chrome/archive.svg",
      tr(lang, "archiveTaskMenu"),
      (_e, cx) => {
        view.archiveCardMenuTask(cx, task);
      },
      { color: t.accent, iconColor: t.accent },
    );
  }
  const runtimeCount = rows.length;
  addRow(
    "kb-menu-quick-look",
    "mods/workspace-chrome/search.svg",
    tr(lang, "quickLook"),
    () => {
      view.skipBoardRefocusOnClose = true;
      closeOverlay(p.overlay);
      view.openQuickLook(task);
    },
    { shortcut: "Space", hotkey: "space", tooltipText: tr(lang, "quickLookTip") },
  );
  addRow(
    "kb-menu-select",
    "mods/workspace-chrome/circle-check.svg",
    tr(lang, p.isChecked ? "deselectCardMenu" : "selectCardMenu"),
    () => {
      setShared(TOGGLE_SELECT_TASK_KEY, { rev: Date.now() + Math.random(), taskId: task.id });
      closeOverlay(p.overlay);
    },
    { color: p.isChecked ? t.accent : t.foreground, iconColor: p.isChecked ? t.accent : t.muted, shortcut: "x", hotkey: "x" },
  );
  if (task.column === "in_progress" || task.column === "in_review") {
    addRow("kb-menu-handoff", "mods/workspace-chrome/git-compare.svg", tr(lang, "handoffMenu"), () => {
      view.skipBoardRefocusOnClose = true;
      closeOverlay(p.overlay);
      view.openHandoff(task);
    });
  }
  if (!isDoneCol) {
    addRow("kb-menu-worktree", "mods/workspace-chrome/git-branch.svg", tr(lang, "worktreeMenu"), (_e, cx) => {
      view.launchInWorktree(cx, task, p.overlay);
    });
  }
  addRow(
    "kb-menu-edit",
    "mods/workspace-chrome/square-pen.svg",
    tr(lang, "editTaskMenu"),
    () => {
      view.skipBoardRefocusOnClose = true;
      closeOverlay(p.overlay);
      view.openEditor(task, "", view.allTasks);
    },
    { shortcut: "e", hotkey: "e" },
  );
  addRow("kb-menu-duplicate", "mods/workspace-chrome/plus.svg", tr(lang, "duplicateTask"), (_e, cx) =>
    view.duplicateCardMenuTask(cx, task),
  );
  addRow("kb-menu-copy", "mods/workspace-chrome/file-text.svg", tr(lang, "copyPrompt"), (_e, cx) => {
    const description = task.description?.trim();
    cx.write_to_clipboard(description ? `${task.title}\n\n${description}` : task.title);
    notify({ title: tr(lang, "copiedClipboard"), level: "info" });
    closeOverlay(p.overlay);
  });
  if (Boolean(task.tabName)) {
    addRow("kb-menu-unlink", "mods/workspace-chrome/x.svg", tr(lang, "unlinkBtn"), (_e, cx) =>
      view.unlinkCardMenuTask(cx, task),
    );
  }
  addRow(
    "kb-menu-delete",
    "mods/workspace-chrome/x.svg",
    view.confirmDelete
      ? tr(lang, live ? "confirmDeleteCloseBtn" : "confirmDeleteBtn")
      : tr(lang, "deleteBtn"),
    (_e, cx) => view.deleteCardMenuTask(cx, task),
    {
      color: m.danger,
      iconColor: m.danger,
      danger: true,
      dangerSolid: Boolean(view.confirmDelete),
      medium: Boolean(view.confirmDelete),
      shortcut: view.confirmDelete ? "" : "Del",
      hotkey: "delete",
    },
  );

  const storedCursor = typeof view.cardMenuCursor === "number" ? view.cardMenuCursor : -1;
  const cursor = rows.length > 0 && storedCursor >= 0 && storedCursor < rows.length ? storedCursor : -1;
  const invokeRow = (idx, cx) => {
    const r = rows[idx];
    if (!r) return;
    r.onClick(undefined, cx);
  };

  return v_flex()
    .id("kb-card-menu")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = normalizeNavKey(e.key);
      const ch = String(e.key_char ?? "");
      const mod = Boolean(e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt);
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
        return;
      }
      if (rows.length === 0) return;
      if (key === "down" || key === "j") {
        view.cardMenuCursor = cursor >= 0 ? (cursor + 1) % rows.length : 0;
        cx.notify();
        cx.stop_propagation();
      } else if (key === "up" || key === "k") {
        view.cardMenuCursor = cursor >= 0 ? (cursor - 1 + rows.length) % rows.length : rows.length - 1;
        cx.notify();
        cx.stop_propagation();
      } else if (key === "enter") {
        invokeRow(cursor >= 0 ? cursor : 0, cx);
        cx.stop_propagation();
      } else if (!mod) {
        const hotkey =
          key === "space" || key === " " || ch === " "
            ? "space"
            : key === "delete" || key === "backspace"
              ? "delete"
              : key;
        const matchIdx = rows.findIndex((item) => item.hotkey && item.hotkey === hotkey);
        if (matchIdx >= 0) {
          invokeRow(matchIdx, cx);
          cx.stop_propagation();
        }
      }
    })
    .w_full()
    .min_h(0)
    .p(CARD_MENU_PADDING_Y)
    .bg(m.popoverBg)
    .text_size(12.8)
    .child(
      h_flex()
        .h(CARD_MENU_HEADER_HEIGHT)
        .px(8)
        .gap(8)
        .items_center()
        .flex_none()
        .tooltip(`${task.id} · ${task.title}`)
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(5)
            .items_center()
            .child(div().text_size(11).font_semibold().text_color(t.dim).flex_none().child(task.id))
            .child(div().text_size(11).text_color(t.dim).opacity(0.6).flex_none().child("·"))
            .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(shortTitle)),
        )
        .when(Boolean(execText), (el) =>
          el.child(div().flex_none().text_size(10.5).text_color(t.dim).opacity(0.85).child(execText)),
        ),
    )
    .children(rows.slice(0, runtimeCount).map((_r, idx) => row(idx)))
    .child(divider())
    .child(
      v_flex()
        .flex_none()
        .py(1)
        .gap(4)
        .child(
          h_flex()
            .h(CARD_MENU_INLINE_ROW_HEIGHT)
            .px(8)
            .gap(6)
            .items_center()
            .flex_none()
            .child(div().w(labelColW).flex_none().text_size(11).font_medium().text_color(t.dim).child(tr(lang, "moveToMenu")))
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .gap(4)
                .items_center()
                .children(
                  COLUMNS.map((col) =>
                    pill(
                      `kb-menu-move-${task.id}-${col.key}`,
                      tr(lang, menuColumnKeys[col.key]),
                      task.column === col.key,
                      (_e, cx) => {
                        if (task.column === col.key) return;
                        view.moveTask(cx, task.id, col.key, null, p.overlay);
                      },
                      col.key === "todo" ? null : t[col.token],
                    ),
                  ),
                ),
            ),
        )
        .child(
          h_flex()
            .h(CARD_MENU_INLINE_ROW_HEIGHT)
            .px(8)
            .gap(6)
            .items_center()
            .flex_none()
            .child(div().w(labelColW).flex_none().text_size(11).font_medium().text_color(t.dim).child(tr(lang, "fieldPriority")))
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .gap(4)
                .items_center()
                .children(
                  PRIORITIES.map((prio) =>
                    pill(
                      `kb-menu-prio-${task.id}-${prio.key}`,
                      tr(lang, priorityLabelKeys[prio.key]),
                      task.priority === prio.key,
                      (_e, cx) => {
                        if (task.priority === prio.key) return;
                        view.setCardMenuPriority(cx, task, prio.key);
                      },
                      t[prio.token],
                    ),
                  ),
                ),
            ),
        ),
    )
    .child(divider())
    .children(rows.slice(runtimeCount, -1).map((_r, i) => row(runtimeCount + i)))
    .when(rows.length > runtimeCount, (el) => el.child(divider()).child(row(rows.length - 1)));
}

export function renderArchive(view, t, cx) {
  view.syncIfStale(cx);
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const archived = Array.isArray(view.store.archived) ? view.store.archived : [];
  const filtered = filterArchivedTasks(archived, view.archiveQuery);
  const archiveQueryLower = String(view.archiveQuery ?? "").trim().toLowerCase();
  return v_flex()
    .id("kanban-archive")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      const ch = String(e.key_char ?? "");
      if (key === "escape") {
        if (view.archiveSearchFocused && view.archiveQuery) {
          view.archiveQuery = "";
          view.archiveSearchInput?.set_value("");
          view.handle?.focus();
          cx.notify();
          cx.stop_propagation();
          return;
        }
        closeOverlay(p.overlay);
        cx.stop_propagation();
      } else if (
        !view.archiveSearchFocused &&
        !e.modifiers?.shift &&
        !e.modifiers?.control &&
        !e.modifiers?.platform &&
        !e.modifiers?.alt &&
        (key === "/" || ch === "/")
      ) {
        view.archiveSearchInput?.focus();
        cx.stop_propagation();
        cx.notify();
      }
    })
    .size_full()
    .p(20)
    .gap(10)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .gap(7)
        .child(div().text_size(15.5).font_semibold().child(tr(lang, "archiveTitle")))
        .child(div().px(7).py(1).rounded_full().bg(m.chipBg).text_size(10.5).text_color(t.muted).child(String(archived.length)))
        .child(div().flex_1())
        .child(sheetEscBtn(t, "kb-archive-esc", () => closeOverlay(p.overlay))),
    )
    .child(
      h_flex()
        .flex_none()
        .h(38)
        .px(12)
        .gap(7)
        .items_center()
        .rounded(10)
        .border(1)
        .border_color(view.archiveSearchFocused ? m.accentFocusRing : m.inputBorder)
        .bg(m.wellBg)
        .cursor_text()
        .on_mouse_down("left", (_e, cx) => {
          cx.stop_propagation();
          if (!view.archiveSearchFocused) view.archiveSearchInput?.focus?.();
        })
        .child(
          svg("mods/workspace-chrome/search.svg")
            .size(12.5)
            .text_color(view.archiveSearchFocused || Boolean(view.archiveQuery.trim()) ? t.accent : t.dim)
            .flex_none(),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .child(Input.new(view.archiveSearchInput).h(24).text_size(12.5).text_color(t.foreground)),
        )
        .when(Boolean(view.archiveQuery.trim()) && archived.length > 0, (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(10)
              .font_medium()
              .text_color(filtered.length === 0 ? t.working : t.dim)
              .child(`${filtered.length}/${archived.length}`),
          ),
        )
        .when(Boolean(view.archiveQuery), (el) =>
          el.child(
            ghostIconBtn(
              t,
              "kb-archive-search-clear",
              "mods/workspace-chrome/x.svg",
              tr(lang, "clearSearch"),
              (_e, cx) => {
                view.archiveQuery = "";
                view.archiveSearchInput?.set_value("");
                cx.notify();
              },
              { size: 18, iconSize: 10 },
            ),
          ),
        ),
    )
    .child(
      scrollableSection(
        "kb-archive-scroll",
        v_flex()
          .gap(7)
          .when(filtered.length === 0, (el) =>
          el.child(div().flex_none().p(18).rounded(11).bg(m.emptyWellBg).text_size(11.5).text_color(t.dim).child(tr(lang, archived.length === 0 ? "archiveEmpty" : "archiveNoMatches"))),
        )
        .children(filtered.map((task) =>
          v_flex()
            .id(`kb-archive-item-${task.id}`)
            .flex_none()
            .p(10.5)
            .gap(6)
            .rounded(11)
            .bg(m.cardBg)
            .border(1)
            .border_color(m.hairline)
            .shadow_2xs()
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .child(div().w(3).h(14).rounded(2).bg(t[PRIORITIES.find((prio) => prio.key === task.priority)?.token] ?? t.dim).flex_none())
                .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(task.id))
                .child(div().px(6).py(1).rounded(5.5).bg(m.chipBg).text_size(9.5).text_color(t.muted).flex_none().child(shortExecutorLabel(task.role, view.executors, lang)))
                .child(div().flex_1().min_w(0).text_size(12).font_semibold().truncate().tooltip(task.title).child(task.title)),
            )
            .when(Boolean(task.description), (el) =>
              el.child(
                div()
                  .text_size(10.5)
                  .text_color(t.dim)
                  .truncate()
                  .tooltip(task.description)
                  .child(task.description.replace(/\s+/g, " ")),
              ),
            )
            .child(
              h_flex()
                .gap(5)
                .items_center()
                .when(Array.isArray(task.tags) && task.tags.length > 0, (row) =>
                  row
                    .children(
                      task.tags.slice(0, 3).map((tag) => {
                        const isActiveArchiveTag = archiveQueryLower === `#${tag.toLowerCase()}`;
                        return tagPill(t, `kb-archive-tag-${task.id}-${tag.toLowerCase()}`, tag, {
                          active: isActiveArchiveTag,
                          removable: isActiveArchiveTag,
                          h: 18,
                          px: 5,
                          maxW: 96,
                          textSize: 9.5,
                          radius: 5.5,
                          tooltip: tr(lang, "archiveTagFilterTip", { tag }),
                          onClick: (_e, cx) => {
                            const next = toggleArchiveTagQuery(view.archiveQuery, tag);
                            view.archiveQuery = next;
                            view.archiveSearchInput?.set_value(next);
                            cx.notify();
                          },
                        });
                      }),
                    )
                    .when(task.tags.length > 3, (more) =>
                      more.child(
                        div()
                          .text_size(9.5)
                          .text_color(t.dim)
                          .tooltip(task.tags.map((tg) => `#${tg}`).join(", "))
                          .child(`+${task.tags.length - 3}`),
                      ),
                    ),
                )
                .child(div().flex_1())
                .child(cardPillBtn(t, `kb-archive-restore-${task.id}`, tr(lang, "archiveRestore"), tr(lang, "archiveRestore"), (_e, cx) => view.restoreArchiveTask(cx, task.id), { kind: "accent", h: 23, px: 9.5 }))
                .child(cardPillBtn(t, `kb-archive-delete-${task.id}`, "×", tr(lang, "archiveDeleteTip", { id: task.id }), (_e, cx) => view.deleteArchiveTask(cx, task.id), { kind: "danger", h: 23, px: 8 })),
            ),
        )),
        { gutter: 12 },
      ),
    )
    .when(archived.length > 0, (el) =>
      el.child(
        h_flex()
          .flex_none()
          .pt(10)
          .border_t(1)
          .border_color(m.divider)
          .child(div().flex_1())
          .child(sheetFooterBtn(t, "kb-archive-clear", tr(lang, view.confirmClearArchive ? "archiveClearConfirm" : "archiveClearAll"), view.confirmClearArchive ? "dangerSolid" : "danger", (_e, cx) => view.clearArchive(cx))),
      ),
    );
}

export function renderHandoff(view, t, cx) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const task = view.handoffTask;
  const installed = view.executors.filter((agent) => agent.installed && agent.key !== "shell");
  const canStart = installed.some((agent) => agent.key === view.handoffRole && Array.isArray(agent.run));
  return v_flex()
    .id("kanban-handoff")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
      } else if ((e.modifiers?.control || e.modifiers?.platform) && key === "enter" && canStart) {
        view.startHandoff(cx);
        cx.stop_propagation();
      }
    })
    .size_full()
    .p(20)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .pb(8)
        .child(div().flex_1().text_size(15.5).font_semibold().child(tr(lang, "handoffTitle")))
        .child(sheetEscBtn(t, "kb-handoff-esc", () => closeOverlay(p.overlay))),
    )
    .child(
      scrollableSection(
        "kb-handoff-scroll",
        v_flex()
          .pb(6)
          .child(div().flex_none().text_size(12).font_semibold().child(task ? `${task.id} · ${task.title}` : ""))
        .child(div().flex_none().pt(5).text_size(11).text_color(t.dim).child(tr(lang, "handoffBody", { id: task?.id ?? "" })))
        .child(sheetSectionLabel(t, tr(lang, "handoffReviewer")))
        .child(
          h_flex()
            .flex_none()
            .gap(6)
            .flex_wrap()
            .children(installed.map((agent) =>
              sheetPill(t, `kb-handoff-agent-${agent.key}`, agent.name ?? agent.key, view.handoffRole === agent.key, (_e, cx) => {
                view.handoffRole = agent.key;
                cx.notify();
              }),
            )),
        )
        .when(installed.length === 0, (el) => el.child(div().flex_none().pt(5).text_size(11).text_color(t.working).child(tr(lang, "handoffNoReviewer"))))
        .child(
          h_flex()
            .flex_none()
            .pt(10)
            .child(sheetPill(t, "kb-handoff-changes", tr(lang, "handoffOpenChanges"), view.handoffOpenChanges, (_e, cx) => {
              view.handoffOpenChanges = !view.handoffOpenChanges;
              cx.notify();
            })),
        )
        .child(sheetSectionLabel(t, tr(lang, "handoffNoteLabel")))
        .child(
          sheetTextField(t, "kb-handoff-note", view.handoffInput, {
            focused: view.handoffFocused,
            h: 38,
            textSize: 12.5,
          }),
        ),
        { gutter: 12 },
      ),
    )
    .child(
      h_flex()
        .flex_none()
        .mt(6)
        .pt(14)
        .border_t(1)
        .border_color(m.divider)
        .gap(8)
        .child(div().flex_1())
        .child(sheetFooterBtn(t, "kb-handoff-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
        .child(sheetFooterBtn(t, "kb-handoff-start", tr(lang, "handoffStart"), canStart ? "primary" : "disabled", (_e, cx) => view.startHandoff(cx))),
    );
}

export function renderQuickLook(view, t, cx) {
  view.syncIfStale(cx);
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const tasks = view.store.tasks.length > 0 ? view.store.tasks : view.allTasks;
  const task = tasks.find((candidate) => candidate.id === view.qlTaskId) ?? null;
  const byId = new Map(tasks.map((candidate) => [candidate.id, candidate]));
  const unmet = task ? unmetDepsOf(task, byId) : [];
  const live = task
    ? matchLiveTask(task, agents(), panes(), new Map(terminals().map((terminal) => [terminal.address, terminal])), spaces())
    : null;
  const unblocks = task ? findUnblockedDependents(tasks, task.id) : [];
  const tail = live
    ? typeof view.readCachedTailLines === "function"
      ? view.readCachedTailLines(live, 6)
      : readTerminalTail(live.address, 6)
    : null;
  const isDoneCol = task?.column === "done";
  const stMeta = live?.status ? STATUS_META[live.status] : null;
  const qlPos = stepQuickLookTask(tasks, view.qlTaskId, 0);
  const stepQuickLook = (delta, cx) => {
    const next = stepQuickLookTask(tasks, view.qlTaskId, delta);
    if (next.taskId && next.taskId !== view.qlTaskId) {
      view.qlTaskId = next.taskId;
      view.qlHistory = [];
      cx.notify();
    }
  };
  const close = () => closeOverlay(p.overlay);
  const action = (id, label, onClick, kind = "ghost", tooltip = label) =>
    cardPillBtn(t, id, label, tooltip, onClick, { kind, h: 25, px: 9 });
  const depChip = (dep) =>
    sheetPill(
      t,
      `kb-ql-dep-${view.qlTaskId}-${dep.id}`,
      `${dep.id} ${dep.title}`,
      false,
      (_e, cx) => {
        view.qlHistory.push(view.qlTaskId);
        view.qlTaskId = dep.id;
        cx.notify();
      },
      t.accent,
      { maxW: 240, tooltip: `${dep.id} · ${dep.title}` },
    );

  return v_flex()
    .id("kanban-quick-look")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = normalizeNavKey(e.key);
      const ch = String(e.key_char ?? "");
      const mod = Boolean(e.modifiers?.control || e.modifiers?.platform);
      const alt = Boolean(e.modifiers?.alt);
      const plain = !mod && !alt;
      if (key === "escape" || (plain && (key === "space" || key === " " || ch === " "))) {
        close();
        cx.stop_propagation();
      } else if ((key === "backspace" || (alt && key === "left")) && view.qlHistory.length > 0) {
        view.qlTaskId = view.qlHistory.pop() ?? view.qlTaskId;
        cx.notify();
        cx.stop_propagation();
      } else if (plain && (key === "left" || key === "[" || ch === "[")) {
        stepQuickLook(-1, cx);
        cx.stop_propagation();
      } else if (plain && (key === "right" || key === "]" || ch === "]")) {
        stepQuickLook(1, cx);
        cx.stop_propagation();
      } else if (plain && key === "enter" && task && !isDoneCol) {
        view.runOrFocusTask?.(cx, task, live, unmet, p.overlay);
        cx.stop_propagation();
      } else if (plain && key === "e" && task) {
        view.skipBoardRefocusOnClose = true;
        close();
        view.openEditor(task, "", tasks);
        cx.stop_propagation();
      } else if (plain && key === "p" && live?.status === "blocked" && live.address) {
        run("terminal.peek", { terminal: live.address });
        cx.stop_propagation();
      } else if (plain && key === "r") {
        view.load?.(cx);
        cx.notify();
        cx.stop_propagation();
      }
    })
    .size_full()
    .p(20)
    .gap(10)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .flex_none()
        .when(view.qlHistory.length > 0, (el) =>
          el.child(
            action(
              "kb-ql-back",
              `← ${tr(lang, "qlBack")}`,
              (_e, cx) => {
                view.qlTaskId = view.qlHistory.pop() ?? view.qlTaskId;
                cx.notify();
              },
              "ghost",
              tr(lang, "qlBackTip"),
            ),
          ),
        )
        .when(Boolean(task), (el) =>
          el
            .child(div().text_size(11).font_semibold().text_color(t.dim).flex_none().child(task.id))
            .child(div().px(6.5).py(2).rounded(6).bg(m.chipBg).text_size(10).font_medium().text_color(t[COLUMNS.find((col) => col.key === task.column)?.token] ?? t.muted).flex_none().child(tr(lang, COLUMNS.find((col) => col.key === task.column)?.labelKey ?? "colTodo")))
            .child(dot(t[PRIORITIES.find((prio) => prio.key === task.priority)?.token] ?? t.dim, 6))
            .child(div().px(6.5).py(2).rounded(6).bg(m.chipBg).text_size(10).text_color(t.muted).flex_none().child(shortExecutorLabel(task.role, view.executors, lang))),
        )
        .child(div().flex_1())
        .when(Boolean(stMeta), (el) =>
          el.child(
            h_flex()
              .gap(4)
              .items_center()
              .flex_none()
              .when(live.status === "blocked", (row) => row.child(breathingDot(t.blocked, 6, isSmoothMotion())))
              .child(div().text_size(10.5).font_medium().text_color(t[stMeta.token] ?? t.muted).child(tr(lang, stMeta.labelKey))),
          ),
        )
        .when(qlPos.total > 1 && qlPos.index >= 0, (el) =>
          el.child(
            h_flex()
              .id("kb-ql-stepper")
              .gap(2)
              .items_center()
              .flex_none()
              .child(
                ghostIconBtn(
                  t,
                  "kb-ql-prev",
                  "mods/workspace-chrome/chevron-left.svg",
                  tr(lang, "qlPrevTip"),
                  (_e, cx) => stepQuickLook(-1, cx),
                  { size: 20, iconSize: 11, disabled: qlPos.index <= 0 },
                ),
              )
              .child(
                div()
                  .px(3)
                  .text_size(10)
                  .font_medium()
                  .text_color(t.dim)
                  .child(`${qlPos.index + 1}/${qlPos.total}`),
              )
              .child(
                ghostIconBtn(
                  t,
                  "kb-ql-next",
                  "mods/workspace-chrome/chevron-right.svg",
                  tr(lang, "qlNextTip"),
                  (_e, cx) => stepQuickLook(1, cx),
                  { size: 20, iconSize: 11, disabled: qlPos.index >= qlPos.total - 1 },
                ),
              ),
          ),
        )
        .child(sheetEscBtn(t, "kb-ql-close", close)),
    )
    .when(!task, (el) => el.child(div().flex().flex_1().items_center().justify_center().text_size(12).text_color(t.dim).child(tr(lang, "qlTaskMissing"))))
    .when(Boolean(task), (el) =>
      el
        .child(div().flex_none().text_size(16).font_semibold().text_color(t.foreground).child(task.title))
        .when(Array.isArray(task.tags) && task.tags.length > 0, (section) => {
          const activeTagKey = (normalizeTags([shared(TAG_KEY)])[0] ?? "").toLowerCase();
          return section.child(
            h_flex()
              .flex_none()
              .gap(5)
              .flex_wrap()
              .children(
                task.tags.map((tag) => {
                  const isActive = Boolean(activeTagKey && tag.toLowerCase() === activeTagKey);
                  return tagPill(t, `kb-ql-tag-${task.id}-${tag.toLowerCase()}`, tag, {
                    active: isActive,
                    removable: isActive,
                    h: 22,
                    px: 7,
                    maxW: 164,
                    textSize: 11,
                    radius: 6,
                    tooltip: tr(lang, "tagFilterTip", { tag }),
                    onClick: () => {
                      setShared(TAG_KEY, isActive ? "" : tag);
                      close();
                    },
                  });
                }),
              ),
          );
        })
        .child(
          scrollableSection(
            "kb-ql-scroll",
            v_flex()
              .gap(8)
              .child(sheetSectionLabel(t, tr(lang, "qlPrompt"), "", { first: true }))
            .when(Boolean(task.description.trim()), (section) =>
              section.child(
                div()
                  .flex_none()
                  .p(12)
                  .rounded(10)
                  .bg(m.wellBg)
                  .border(1)
                  .border_color(m.hairlineFaint)
                  .child(TextView.markdown(`kb-ql-md-${task.id}`, task.description).raw_html(false).selectable(true)),
              ),
            )
            .when(!task.description.trim(), (section) => section.child(div().flex_none().text_size(11.5).text_color(t.dim).child(tr(lang, "qlNoPrompt"))))
            .when(Array.isArray(task.subtasks) && task.subtasks.length > 0, (section) => {
              const qlSubSummary = summarizeSubtasks(task.subtasks);
              return section
                .child(
                  h_flex()
                    .flex_none()
                    .pt(12)
                    .pb(4)
                    .gap(8)
                    .items_center()
                    .justify_between()
                    .child(
                      h_flex()
                        .flex_1()
                        .min_w(0)
                        .gap(8)
                        .items_center()
                        .child(div().flex_none().text_size(11.5).font_medium().text_color(t.muted).child(tr(lang, "qlSubtasks")))
                        .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(tr(lang, "qlSubtasksHint"))),
                    )
                    .child(
                      div()
                        .px(6)
                        .py(2)
                        .rounded(5)
                        .bg(qlSubSummary.allDone ? withAlpha(t.done, m.isDark ? 0.16 : 0.11, m.chipBg) : m.chipBg)
                        .text_size(10)
                        .font_medium()
                        .text_color(qlSubSummary.allDone ? t.done : t.muted)
                        .flex_none()
                        .child(`${qlSubSummary.done}/${qlSubSummary.total}`),
                    ),
                )
                .child(
                  v_flex()
                    .id(`kb-ql-subtasks-${task.id}`)
                    .flex_none()
                    .gap(4)
                    .children(
                      task.subtasks.map((sub) =>
                        h_flex()
                          .id(`kb-ql-sub-${sub.id}`)
                          .flex_none()
                          .px(10)
                          .py(6)
                          .gap(8)
                          .items_center()
                          .rounded(8)
                          .bg(m.wellBg)
                          .border(1)
                          .border_color(m.hairlineFaint)
                          .cursor_pointer()
                          .hover((s) => s.bg(m.chipBg).border_color(m.hairline))
                          .active((s) => s.opacity(0.76))
                          .on_click((_e, cx) => view.toggleQuickLookSubtask?.(cx, task.id, sub.id))
                          .child(
                            h_flex()
                              .size(15)
                              .rounded(5)
                              .flex_none()
                              .items_center()
                              .justify_center()
                              .bg(sub.done ? t.done : m.controlBg)
                              .when(!sub.done, (box) => box.border(1).border_color(m.hairlineStrong))
                              .when(sub.done, (box) =>
                                box.child(svg("mods/workspace-chrome/check.svg").size(9.5).text_color(t.solid_foreground)),
                              ),
                          )
                          .child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .text_size(12)
                              .text_color(sub.done ? t.dim : t.foreground)
                              .child(sub.text),
                          ),
                      ),
                    ),
                );
            })
            .when(task.dependsOn.length > 0 || unblocks.length > 0, (section) =>
              section
                .child(sheetSectionLabel(t, tr(lang, "qlDependencies")))
                .when(task.dependsOn.length > 0, (deps) =>
                  deps.child(
                    v_flex()
                      .flex_none()
                      .gap(5)
                      .child(div().text_size(10.5).text_color(t.dim).child(tr(lang, "qlWaitingOn")))
                      .child(h_flex().gap(5).flex_wrap().children(task.dependsOn.map((id) => byId.get(id)).filter(Boolean).map(depChip))),
                  ),
                )
                .when(unblocks.length > 0, (deps) =>
                  deps.child(
                    v_flex()
                      .flex_none()
                      .gap(5)
                      .child(div().text_size(10.5).text_color(t.dim).child(tr(lang, "qlUnblocks")))
                      .child(h_flex().gap(5).flex_wrap().children(unblocks.map(depChip))),
                  ),
                ),
            )
            .when(Boolean(live), (section) =>
              section
                .child(
                  h_flex()
                    .flex_none()
                    .pt(12)
                    .pb(4)
                    .gap(8)
                    .items_center()
                    .child(div().flex_1().text_size(11.5).font_medium().text_color(t.muted).child(tr(lang, "qlLiveTerminal")))
                    .child(action("kb-ql-refresh", "↻", (_e, cx) => { view.load?.(cx); cx.notify(); }, "ghost", tr(lang, "qlRefreshTerminal"))),
                )
                .when(tail === null, (terminal) => terminal.child(div().flex_none().text_size(11).text_color(t.dim).child(tr(lang, "qlTerminalDetached"))))
                .when(Array.isArray(tail) && tail.length === 0, (terminal) => terminal.child(div().flex_none().text_size(11).text_color(t.dim).child(tr(lang, "qlTerminalEmpty"))))
                .when(Array.isArray(tail) && tail.length > 0, (terminal) =>
                  terminal.child(
                    v_flex()
                      .flex_none()
                      .p(10)
                      .gap(3)
                      .rounded(10)
                      .bg(m.wellBg)
                      .border(1)
                      .border_color(m.hairlineFaint)
                      .children(
                        tail.map((line, index) =>
                          div()
                            .id(`kb-ql-tail-${index}`)
                            .text_size(10.5)
                            .font_family(String(settings()?.font || "JetBrains Mono"))
                            .text_color(t.muted)
                            .truncate()
                            .child(line),
                        ),
                      ),
                  ),
                ),
            ),
            { gutter: 12 },
          ),
        )
        .child(
          h_flex()
            .flex_none()
            .pt(10)
            .border_t(1)
            .border_color(m.divider)
            .gap(5)
            .flex_wrap()
            .items_center()
            .child(action("kb-ql-edit", tr(lang, "editTask"), () => { view.skipBoardRefocusOnClose = true; close(); view.openEditor(task, "", tasks); }))
            .child(action("kb-ql-copy", tr(lang, "copyPrompt"), (_e, cx) => {
              cx.write_to_clipboard(task.description?.trim() ? `${task.title}\n\n${task.description}` : task.title);
              notify({ title: tr(lang, "copiedClipboard"), level: "info" });
            }))
            .child(action("kb-ql-copy-md", tr(lang, "qlCopyMd"), (_e, cx) => view.copyTaskMarkdown?.(cx, task), "ghost", tr(lang, "qlCopyMdTip")))
            .when(task.column === "in_progress" || task.column === "in_review", (footer) =>
              footer.child(action("kb-ql-handoff", tr(lang, "handoffMenu"), () => { view.skipBoardRefocusOnClose = true; close(); view.openHandoff(task); }, "accent")),
            )
            .when(!isDoneCol, (footer) => footer.child(action("kb-ql-worktree", tr(lang, "worktreeMenu"), (_e, cx) => view.launchInWorktree(cx, task, p.overlay))))
            .child(div().flex_1())
            .when(live?.status === "blocked" && live.address && tail !== null, (footer) =>
              footer
                .child(action("kb-ql-send-esc", tr(lang, "qlSendEsc"), () => run("terminal.send_key", { keys: "escape", terminal: live.address }), "blocked"))
                .child(action("kb-ql-send-enter", tr(lang, "qlSendEnter"), () => run("terminal.send_key", { keys: "enter", terminal: live.address }), "blocked"))
                .child(action("kb-ql-peek", tr(lang, "peekBtn"), () => run("terminal.peek", { terminal: live.address }), "blocked", tr(lang, "peekTip"))),
            )
            .when(!isDoneCol, (footer) =>
              footer.child(action(
                "kb-ql-run",
                live ? tr(lang, "focusBtn") : unmet.length > 0 ? tr(lang, "waitBtn") : task.runCount > 0 ? tr(lang, "rerunBtn") : tr(lang, "runBtn"),
                (_e, cx) => {
                  view.runOrFocusTask(cx, task, live, unmet, p.overlay);
                },
                live || unmet.length === 0 ? "primary" : "dim",
                live
                  ? tr(lang, "focusTip")
                  : unmet.length > 0
                    ? tr(lang, "waitTip", { deps: unmet.join(", ") })
                    : tr(lang, task.description ? "runTipPrompt" : "runTip", { executor: executorLabel(task.role, view.executors, lang) }),
              )),
            ),
        ),
    );
}

export function renderShortcuts(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const keycap = (label) =>
    h_flex()
      .px(6.5)
      .h(20)
      .rounded(6)
      .bg(m.controlBg)
      .border(1)
      .border_color(m.hairlineFaint)
      .items_center()
      .justify_center()
      .flex_none()
      .text_size(10.5)
      .font_medium()
      .text_color(t.foreground)
      .child(label);
  const row = (keys, labelKey) =>
    h_flex()
      .min_h(22)
      .gap(8)
      .items_center()
      .child(h_flex().w(132).flex_none().gap(4).flex_wrap().children(keys.map((key) => keycap(key))))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(tr(lang, labelKey)));
  const group = (titleKey, rows) =>
    v_flex()
      .flex_none()
      .gap(2.5)
      .child(div().h(17).text_size(10.5).font_semibold().text_color(t.dim).child(tr(lang, titleKey)))
      .children(rows.map((item) => row(item.keys, item.labelKey)));

  const groups = [
    {
      titleKey: "shortcutGroupNavigation",
      rows: [
        { keys: ["↑ ↓ ← →", "h j k l"], labelKey: "shortcutSelectCard" },
        { keys: ["Shift + ← / →"], labelKey: "shortcutMoveCard" },
        { keys: ["Alt + ↑ / ↓"], labelKey: "shortcutReorderCard" },
        { keys: ["Shift + ↑ / ↓"], labelKey: "shortcutRangeMulti" },
        { keys: ["x"], labelKey: "shortcutToggleMulti" },
        { keys: ["Ctrl/⌘ + A"], labelKey: "shortcutSelectAllVisible" },
        { keys: ["Del / ⌫"], labelKey: "shortcutBatchDelete" },
        { keys: ["Esc"], labelKey: "shortcutClearSelection" },
      ],
    },
    {
      titleKey: "shortcutGroupCardActions",
      rows: [
        { keys: ["Enter"], labelKey: "shortcutRunFocus" },
        { keys: ["Space"], labelKey: "shortcutQuickLook" },
        { keys: ["p"], labelKey: "shortcutPeekBlocked" },
        { keys: ["e"], labelKey: "shortcutEditCard" },
        { keys: [tr(lang, "shortcutRightClick")], labelKey: "shortcutCardMenu" },
      ],
    },
    {
      titleKey: "shortcutGroupBoardViews",
      rows: [
        { keys: ["n"], labelKey: "shortcutQuickAdd" },
        { keys: ["a"], labelKey: "shortcutAiPlanner" },
        { keys: ["/"], labelKey: "shortcutSearch" },
        { keys: ["1 / 2 / 3"], labelKey: "shortcutWorkspaceModes" },
        { keys: ["c"], labelKey: "shortcutDensity" },
        { keys: ["Ctrl/⌘ + Z"], labelKey: "shortcutUndo" },
        { keys: ["Ctrl/⌘ + Shift + Z"], labelKey: "shortcutRedo" },
        { keys: ["Ctrl/⌘ + Shift + C"], labelKey: "shortcutExportMd" },
        { keys: ["Ctrl/⌘ + Enter"], labelKey: "shortcutSubmitDialog" },
        { keys: ["?"], labelKey: "shortcutOpenShortcuts" },
      ],
    },
  ];

  return v_flex()
    .id("kanban-shortcuts")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      if (key === "escape" || key === "?" || String(e.key_char ?? "") === "?" || (e.modifiers?.shift && key === "/")) {
        closeOverlay(p.overlay);
        cx.stop_propagation();
      }
    })
    .size_full()
    .p(20)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .items_center()
        .pb(10)
        .child(div().flex_1().text_size(15.5).font_semibold().child(tr(lang, "shortcutsTitle")))
        .child(sheetEscBtn(t, "kb-shortcuts-esc", () => closeOverlay(p.overlay))),
    )
    .child(
      scrollableSection(
        "kb-shortcuts-scroll",
        v_flex()
          .gap(8)
          .children(groups.map((item) => group(item.titleKey, item.rows))),
        { gutter: 12 },
      ),
    );
}

export function renderConfirm(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const spec = p.confirm ?? {};
  const command = p.command ?? null;

  let title = tr(lang, "confirmDefaultTitle");
  let detail = "";
  let confirmLabel = tr(lang, "confirmActionBtn");

  if (spec.kind === "close_space") {
    const spaceName = spec.name || tr(lang, "noSpace");
    const tabsText = trCount(lang, spec.tabCount, "unitTabOne", "unitTabMany", { n: spec.tabCount });
    const termsText = trCount(lang, spec.termCount, "unitTermOne", "unitTermMany", { n: spec.termCount });
    title = tr(lang, "confirmCloseSpaceTitle");
    detail = tr(lang, "confirmCloseSpaceDetail", { name: spaceName, tabs: tabsText, terms: termsText });
    confirmLabel = tr(lang, "confirmCloseSpaceBtn");
  } else if (spec.kind === "close_tab") {
    const tabName = spec.name || tr(lang, "shellName");
    title = tr(lang, "confirmCloseTabTitle");
    detail = spec.hasBusyAgent
      ? tr(lang, "confirmCloseTabDetailBusy", { name: tabName })
      : tr(lang, "confirmCloseTabDetailPanes", {
          name: tabName,
          panes: trCount(lang, spec.paneCount, "unitPaneOne", "unitPaneMany", { n: spec.paneCount }),
        });
    confirmLabel = tr(lang, "confirmCloseTabBtn");
  }

  const accept = () => {
    closeOverlay(p.overlay);
    if (command?.name) run(command.name, command.args ?? {});
  };

  return v_flex()
    .id("kanban-confirm")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      if (key === "enter") {
        accept();
        cx.stop_propagation();
      } else if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
      }
    })
    .size_full()
    .p(20)
    .gap(12)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .child(div().flex_1().text_size(15.5).font_semibold().child(title))
        .child(sheetEscBtn(t, "kb-confirm-esc", () => closeOverlay(p.overlay))),
    )
    .child(div().flex_1().min_h(0).pt(2).text_size(12.5).text_color(t.muted).child(detail))
    .child(
      h_flex()
        .flex_none()
        .justify_end()
        .gap(8)
        .items_center()
        .child(sheetFooterBtn(t, "kb-confirm-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
        .child(sheetFooterBtn(t, "kb-confirm-accept", confirmLabel, "dangerSolid", accept)),
    );
}

export function renderTerminalMenu(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const list = buildTerminalMenuItems({
    target: p.target,
    panes: panes(),
    terminals: terminals(),
    keys: typeof keys === "function" ? keys() : [],
    isMac: window()?.platform === "macos",
  });
  const cursor = list.length > 0 ? Math.max(0, Math.min(list.length - 1, Number(view.termMenuCursor) || 0)) : -1;

  return v_flex()
    .id("kb-terminal-menu")
    .track_focus(view.handle)
    .w_full()
    .min_h(0)
    .p(5)
    .bg(m.popoverBg)
    .text_size(12.8)
    .text_color(t.foreground)
    .on_key_down((e, cx) => {
      const key = normalizeNavKey(e.key);
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
        return;
      }
      if (list.length === 0) return;
      if (key === "down" || key === "j") {
        view.termMenuCursor = (cursor + 1) % list.length;
        cx.notify();
        cx.stop_propagation();
      } else if (key === "up" || key === "k") {
        view.termMenuCursor = (cursor + list.length - 1) % list.length;
        cx.notify();
        cx.stop_propagation();
      } else if (key === "enter") {
        const active = list[cursor];
        if (active) view.activateTerminalMenuItem?.(active, p);
        cx.stop_propagation();
      }
    })
    .children(
      list.map((item, idx) => {
        const focused = idx === cursor;
        const label = tr(lang, item.labelKey, item.labelVars ?? null);
        return v_flex()
          .flex_none()
          .when(Boolean(item.dividerBefore), (el) => el.child(div().h(1).mx(7).my(4).bg(m.divider).flex_none()))
          .child(
            h_flex()
              .id(item.id)
              .h(CARD_MENU_ROW_HEIGHT)
              .px(8)
              .gap(9)
              .rounded(7)
              .items_center()
              .justify_between()
              .flex_none()
              .cursor_pointer()
              .text_color(item.danger ? m.danger : t.foreground)
              .when(focused, (el) => el.bg(item.danger ? m.dangerTint : m.rowActive))
              .hover((s) =>
                s
                  .bg(item.danger ? m.dangerTint : m.rowHover)
                  .text_color(item.danger ? m.danger : t.foreground),
              )
              .active((s) =>
                s
                  .bg(item.danger ? m.dangerTintHover : m.rowActive)
                  .opacity(0.85),
              )
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                cx.stop_propagation();
                view.activateTerminalMenuItem?.(item, p);
              })
              .child(svg(item.iconPath).size(14).flex_none().text_color(item.danger ? m.danger : t.muted))
              .child(div().flex_1().min_w(0).truncate().child(label))
              .when(Boolean(item.shortcut), (el) =>
                el.child(div().flex_none().text_size(11).text_color(t.dim).child(item.shortcut)),
              ),
          );
      }),
    );
}

export function renderRenamePane(view, t) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const close = () => closeOverlay(p.overlay);

  return v_flex()
    .id("kanban-rename-pane")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      if (key === "escape") {
        close();
        cx.stop_propagation();
      } else if ((e.modifiers?.control || e.modifiers?.platform) && key === "enter") {
        view.submitRenamePane?.();
        cx.stop_propagation();
      }
    })
    .size_full()
    .p(20)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .pb(8)
        .child(div().flex_1().text_size(15.5).font_semibold().child(tr(lang, "renamePaneTitle")))
        .child(sheetEscBtn(t, "kb-rename-pane-esc", close)),
    )
    .child(sheetSectionLabel(t, tr(lang, "renamePaneLabel"), "", { first: true }))
    .child(
      sheetTextField(t, "kb-rename-pane-field", view.renameInput, {
        focused: view.renameFocused,
        h: 40,
        textSize: 13,
      }),
    )
    .child(div().flex_none().pt(7).text_size(11).text_color(t.dim).child(tr(lang, "renamePaneHint")))
    .child(div().flex_1().min_h(0))
    .child(
      h_flex()
        .flex_none()
        .pt(14)
        .justify_end()
        .gap(8)
        .items_center()
        .child(sheetFooterBtn(t, "kb-rename-pane-cancel", tr(lang, "cancelBtn"), "secondary", close))
        .child(sheetFooterBtn(t, "kb-rename-pane-save", tr(lang, "saveBtn"), "primary", () => view.submitRenamePane?.())),
    );
}
