import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  terminals,
  focused,
  window,
  settings,
  setAgentOrder,
  shared,
  setShared,
  checking,
  setBadge,
  setWindowTitle,
} from "herdr";
import { tr, trCount } from "./i18n.js";
import {
  COLUMNS,
  PRIORITIES,
  unmetDepsOf,
  hasActiveFilters,
  filterTasks,
  resolveLiveElapsedSince,
  summarizeBoardActivity,
  formatWindowTitle,
  resolveEffectiveDensity,
  shouldShowWelcomeCard,
  normalizeTags,
  parseQuickAddInput,
  collectTagCounts,
  isColumnSortedByPriority,
  computeColumnSelectionState,
  shouldShowFilterStrip,
} from "./store.js";
import {
  normalizeHeaderWidth,
  computeBatchBarLayout,
} from "./layout-math.js";
import {
  SCOPE_KEY,
  PRIO_KEY,
  TAG_KEY,
  QUERY_KEY,
  DENSITY_KEY,
  WELCOME_SEEN_KEY,
  dot,
  getLang,
  undoActionLabel,
  undoBannerLabel,
  readLayoutOptions,
  isSmoothMotion,
  buildLiveTaskIndex,
  matchLiveTask,
  ghostIconBtn,
  cardPillBtn,
  tagPill,
  scrollableSection,
  surfaceOf,
  withAlpha,
} from "./ui.js";
import { renderCard } from "./card.js";
import { renderBoardTopBars, renderBoardBottomBars } from "./board-bars.js";

export function renderBoard(view, t, cx) {
  view.syncIfStale(cx);
  const lang = getLang();
  const m = surfaceOf(t);
  const agentList = agents();
  const paneList = panes();
  const spaceList = spaces();
  const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
  const liveIndex = buildLiveTaskIndex(agentList, paneList, termByAddr, spaceList);
  const activeSpace = spaceList.find((s) => s.active);
  const activeAddr = focused()?.agent ?? focused()?.terminal ?? null;

  const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
  const prioFilter = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
  const tagFilter = normalizeTags([shared(TAG_KEY)])[0] ?? "";
  const activeTagKey = tagFilter.toLowerCase();
  const query = String(shared(QUERY_KEY) ?? "");
  const activeSpaceId = activeSpace?.id ?? "";
  const hasFilters = hasActiveFilters({ scope, activeSpaceId, priority: prioFilter, tag: tagFilter, query });
  const prioMeta = prioFilter !== "all" ? PRIORITIES.find((p) => p.key === prioFilter) : null;
  const trimmedQuery = query.trim();

  const allTasks = view.store.tasks;
  const byId = new Map(allTasks.map((x) => [x.id, x]));
  const scopedTasks = filterTasks(allTasks, { scope, activeSpaceId, priority: "all", tag: "", query: "" });
  const tagCounts = collectTagCounts(scopedTasks);
  const hasOrphanActiveTag = Boolean(activeTagKey) && !tagCounts.some((entry) => entry.key === activeTagKey);
  const showTagBar = tagCounts.length > 0 || hasOrphanActiveTag;
  const showFilterStrip = shouldShowFilterStrip({
    scope,
    activeSpaceId,
    priority: prioFilter,
    tag: tagFilter,
    query,
    showTagBar,
  });
  const zoom = Number(settings()?.zoom) || 1;
  const logicalBoardWidth = normalizeHeaderWidth(view.boardRawWidth, zoom);
  const batchLayout = computeBatchBarLayout(logicalBoardWidth, { lang });
  const filtered = filterTasks(allTasks, {
    scope,
    activeSpaceId,
    priority: prioFilter,
    tag: tagFilter,
    query,
  });
  const filteredByCol = new Map(COLUMNS.map((col) => [col.key, []]));
  const allByCol = new Map(COLUMNS.map((col) => [col.key, []]));
  for (const task of filtered) filteredByCol.get(task.column)?.push(task);
  for (const task of allTasks) allByCol.get(task.column)?.push(task);
  const activeSelectedIds = [...(view.selectedIds ?? [])].filter((id) => byId.has(id));
  const selectedCount = activeSelectedIds.length;
  const multiActive = Boolean(view.selectMode || selectedCount > 0);
  const selectedTasks = activeSelectedIds.map((id) => byId.get(id)).filter(Boolean);
  const allVisibleSelected =
    filtered.length > 0 && filtered.every((task) => view.selectedIds?.has(task.id));
  const batchColumnKeys = {
    todo: "colTodo",
    in_progress: "colInProgressShort",
    in_review: "colInReviewShort",
    done: "colDone",
  };
  const quickAddDraft = view.quickAddOpen ? String(view.activeQuickAddInput()?.value() ?? "") : "";
  const quickAddParsed = quickAddDraft ? parseQuickAddInput(quickAddDraft) : { title: "", tags: [], priority: null };
  const showQuickAddPreview = Boolean(
    view.quickAddOpen && (quickAddParsed.priority || quickAddParsed.tags.length > 0),
  );
  const quickAddPrioMeta = quickAddParsed.priority
    ? PRIORITIES.find((pr) => pr.key === quickAddParsed.priority) ?? null
    : null;
  const batchTagDraft = view.batchTagOpen ? String(view.activeBatchTagInput()?.value() ?? "") : "";
  const batchTagClean = batchTagDraft ? (normalizeTags([batchTagDraft])[0] ?? "") : "";

  const linkedAddrs = new Set();
  const liveByTaskId = new Map();
  for (const task of allTasks) {
    const live = matchLiveTask(task, agentList, paneList, termByAddr, spaceList, liveIndex);
    if (live) {
      liveByTaskId.set(task.id, live);
      if (live.address) linkedAddrs.add(live.address);
    }
  }
  const unlinkedAgents = agentList.filter((a) => !linkedAddrs.has(a.address));

  if (!checking()) {
    const activity = summarizeBoardActivity(allTasks, liveByTaskId);
    const badgeText = activity.blocked > 0 ? String(activity.blocked) : null;
    if (badgeText !== view.lastBadgeText) {
      view.lastBadgeText = badgeText;
      setBadge(badgeText);
    }
    const winTitle = formatWindowTitle(activity, lang);
    if (winTitle !== view.lastWindowTitle) {
      view.lastWindowTitle = winTitle;
      setWindowTitle(winTitle);
    }
  }

  const layoutOpts = readLayoutOptions();
  const compact = resolveEffectiveDensity(shared(DENSITY_KEY), layoutOpts.card_density) === "compact";
  const smooth = isSmoothMotion();
  const showBlockedPreview = layoutOpts.blocked_preview !== "off";
  const spaceById = new Map(spaceList.map((s) => [s.id, s]));

  let hasActiveElapsed = false;
  for (const task of filtered) {
    const live = liveByTaskId.get(task.id) ?? null;
    if (resolveLiveElapsedSince(live, task.column === "done") !== null) {
      hasActiveElapsed = true;
      break;
    }
  }
  if (hasActiveElapsed && !checking() && window()?.visible !== false && !view.ageTickPending) {
    view.ageTickPending = true;
    view.ageTimer = cx.timer.after(30_000, (cx) => {
      view.ageTickPending = false;
      view.ageTimer = null;
      if (view.disposed) return;
      if (window()?.visible !== false) cx.notify();
    });
  }

  const urgentOrder = ["blocked", "working", "done", "idle"];
  const orderedAddrs = urgentOrder.flatMap((st) => agentList.filter((a) => a.status === st).map((a) => a.address));
  const orderKey = orderedAddrs.join(",");
  if (orderKey !== view.lastAgentOrderKey) {
    view.lastAgentOrderKey = orderKey;
    setAgentOrder(orderedAddrs);
  }

  const clearDrag = (cx) => view.clearDragState(cx);

  const doneCount = allByCol.get("done")?.length ?? 0;
  const archivedCount = view.store.archived?.length ?? 0;

  const ext = view.undoBanner;
  const extLabel = ext
    ? ext.undid
      ? tr(lang, "undoDoneBody", { action: undoActionLabel(lang, ext) })
      : undoBannerLabel(lang, ext, view.undoStack.length)
    : "";
  const showStandaloneUndoBanner = Boolean(ext) && !multiActive;
  const showInlineBatchUndo = Boolean(ext) && multiActive && (view.undoStack.length > 0 || view.redoStack.length > 0);

  return v_flex()
    .id("kb-board-root")
    .track_focus(view.boardHandle)
    .on_size_change((size, cx) => {
      const rawW = Number(size?.width) || 0;
      if (rawW !== view.boardRawWidth) {
        view.boardRawWidth = rawW;
        cx.notify();
      }
    })
    .on_key_down((e, cx) => view.handleBoardKeyDown(e, cx, filtered, liveByTaskId, byId))
    .on_mouse_down("left", () => view.boardHandle?.focus())
    .size_full()
    .bg(t.canvas)
    .on_mouse_up("left", (_e, cx) => clearDrag(cx))
    .on_window_mouse_move((e, cx) => {
      if (!view.dragArmedId && !view.dragTaskId) return;
      view.promoteArmedDrag(e, cx);
      if (e.pressed_button !== "left") clearDrag(cx);
    })
    .on_window_mouse_up("left", (_e, cx) => {
      if (!view.dragArmedId && !view.dragTaskId) return;
      cx.timer.after(0, (cx) => {
        if (!view.disposed) view.clearDragState(cx);
      });
    })
    .children(
      renderBoardTopBars(view, t, {
        lang,
        zoom,
        smooth,
        showTagBar,
        activeTagKey,
        hasOrphanActiveTag,
        tagFilter,
        tagCounts,
        showFilterStrip,
        filtered,
        allTasks,
        multiActive,
        scope,
        activeSpace,
        prioMeta,
        trimmedQuery,
      }),
    )
    .child(
      h_flex()
        .flex_1()
        .min_h(0)
        .px(14)
        .py(10)
        .gap(12)
        .children(
          COLUMNS.map((col) => {
            const cards = filteredByCol.get(col.key) ?? [];
            const colAll = allByCol.get(col.key) ?? [];
            const colTotalCount = colAll.length;
            const colAlreadySorted = isColumnSortedByPriority(allTasks, col.key);
            const colSel = multiActive ? computeColumnSelectionState(cards, view.selectedIds) : null;
            const colColor = t[col.token] ?? t.dim;
            const colLabel = tr(lang, col.labelKey);
            const isDropTarget = Boolean(
              view.dragTaskId && view.dragOverCol === col.key && view.dragOriginCol !== col.key && !view.dragOverTaskId,
            );
            const isAppendEndDrop = Boolean(
              view.dragTaskId &&
                view.dragOriginCol === col.key &&
                view.dragOverCol === col.key &&
                !view.dragOverTaskId &&
                colAll.length > 1 &&
                colAll[colAll.length - 1]?.id !== view.dragTaskId,
            );
            const dragTask = isDropTarget ? byId.get(view.dragTaskId) ?? null : null;
            const dragUnmet =
              isDropTarget && col.key === "in_progress" && dragTask ? unmetDepsOf(dragTask, byId) : [];
            const isBlockedDrop = dragUnmet.length > 0;
            const showWelcome =
              col.key === "todo" &&
              cards.length === 0 &&
              shouldShowWelcomeCard({
                store: view.store,
                welcomeSeen: Boolean(shared(WELCOME_SEEN_KEY)),
                query,
              });

            return v_flex()
              .id(`kb-col-${col.key}`)
              .flex_1()
              .min_w(0)
              .h_full()
              .rounded(16)
              .p(10)
              .gap(8)
              .bg(isBlockedDrop ? m.columnBlockedDropBg : isDropTarget ? m.columnDropBg : m.columnBg)
              .border(1)
              .border_color(isBlockedDrop ? m.dangerRim : isDropTarget ? m.accentRim : m.hairlineFaint)
              .on_mouse_move((e, cx) => {
                view.promoteArmedDrag(e, cx);
                if (!view.dragTaskId) return;
                if (e.pressed_button !== "left") {
                  clearDrag(cx);
                  return;
                }
                if (view.dragOverCol !== col.key || view.dragOverTaskId !== null) {
                  view.dragOverCol = col.key;
                  view.dragOverTaskId = null;
                  cx.notify();
                }
              })
              .on_mouse_up("left", (_e, cx) => {
                const id = view.dragTaskId;
                const origin = view.dragOriginCol;
                view.clearDragState(cx);
                if (!id) return;
                if (origin !== col.key) {
                  cx.stop_propagation();
                  view.moveTask(cx, id, col.key);
                  return;
                }
                if (colAll.length > 1 && colAll[colAll.length - 1]?.id !== id) {
                  cx.stop_propagation();
                  view.moveTask(cx, id, col.key, null, null, { appendToEnd: true });
                }
              })
              .child(
                v_flex()
                  .flex_none()
                  .gap(0)
                  .child(
                    h_flex()
                      .h(26)
                      .mb(isDropTarget || (col.key === "todo" && view.quickAddOpen) ? 8 : 0)
                      .flex_none()
                  .items_center()
                  .gap(7)
                  .px(3)
                  .when(multiActive && cards.length > 0, (el) =>
                    el.child(
                      h_flex()
                        .id(`kb-col-check-${col.key}`)
                        .size(15)
                        .rounded(5)
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .bg(colSel?.state === "all" ? t.accent : colSel?.state === "partial" ? m.accentTint : m.wellBg)
                        .when(colSel?.state !== "all", (box) =>
                          box
                            .border(1)
                            .border_color(colSel?.state === "none" ? m.hairlineStrong : m.accentRim)
                            .hover((s) => s.border_color(m.accentFocusRing)),
                        )
                        .cursor_pointer()
                        .tooltip(
                          tr(lang, colSel?.state === "all" ? "colDeselectAllTip" : "colSelectAllTip", {
                            col: colLabel,
                          }),
                        )
                        .active((s) => s.opacity(0.75))
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          view.toggleColumnSelection(cx, cards);
                        })
                        .when(colSel?.state === "all", (box) =>
                          box.child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.solid_foreground)),
                        )
                        .when(colSel?.state === "partial", (box) =>
                          box.child(div().w(7).h(2).rounded(1).bg(t.accent)),
                        ),
                    ),
                  )
                  .child(dot(colColor, 7))
                  .child(div().text_size(12.5).font_semibold().text_color(t.foreground).truncate().child(colLabel))
                  .child(
                    h_flex()
                      .px(6.5)
                      .py(1)
                      .gap(1)
                      .rounded_full()
                      .bg(m.chipBg)
                      .min_w(20)
                      .items_center()
                      .justify_center()
                      .flex_none()
                      .child(
                        div()
                          .text_size(10.5)
                          .font_medium()
                          .text_color(colColor)
                          .child(String(cards.length)),
                      )
                      .when(hasFilters && cards.length !== colTotalCount, (el) =>
                        el.child(div().text_size(9.5).text_color(t.dim).child(`/${colTotalCount}`)),
                      ),
                  )
                  .child(div().flex_1())
                  .when(cards.length >= 2, (el) =>
                    el.child(
                      ghostIconBtn(
                        t,
                        `kb-sort-${col.key}`,
                        "mods/kanban/arrow-down-wide-narrow.svg",
                        colAlreadySorted ? tr(lang, "alreadySortedTip") : tr(lang, "sortByPriorityTip"),
                        (_e, cx) => view.sortColumnPriority(cx, col.key),
                        { size: 22, iconSize: 12, color: t.dim, hoverColor: t.accent, disabled: colAlreadySorted },
                      ),
                    ),
                  )
                  .when(col.key === "todo", (el) =>
                    el.child(
                      ghostIconBtn(
                        t,
                        "kb-add-todo",
                        "mods/workspace-chrome/plus.svg",
                        tr(lang, "addInTodoTip"),
                        (_e, cx) => view.toggleQuickAdd(cx),
                        { size: 22, iconSize: 12, color: view.quickAddOpen ? t.accent : t.dim },
                      ),
                    ),
                  )
                  .when(col.key === "done" && archivedCount > 0, (el) =>
                    el.child(
                      ghostIconBtn(
                        t,
                        "kb-open-archive",
                        "mods/workspace-chrome/clock.svg",
                        trCount(lang, archivedCount, "openArchiveTipOne", "openArchiveTip", { n: archivedCount }),
                        () => view.openArchive(),
                        { size: 22, iconSize: 12 },
                      ),
                    ),
                  )
                  .when(col.key === "done" && doneCount > 0, (el) =>
                    el.child(
                      view.confirmArchive
                        ? cardPillBtn(
                            t,
                            "kb-archive-confirm",
                            tr(lang, "confirmArchiveDone"),
                            tr(lang, "archiveDoneTip"),
                            (_e, cx) => view.archiveDone(cx),
                            { kind: "warn", px: 7 },
                          )
                        : ghostIconBtn(
                            t,
                            "kb-archive-done",
                            "mods/workspace-chrome/archive.svg",
                            tr(lang, "archiveDoneTip"),
                            (_e, cx) => view.archiveDone(cx),
                            { size: 22, iconSize: 12 },
                          ),
                    ),
                  ),
              )
                  .child(
                    div()
                      .id(`kb-drop-banner-${col.key}`)
                      .w_full()
                      .flex_none()
                      .overflow_hidden()
                      .h(isDropTarget ? 30 : 0)
                      .opacity(isDropTarget ? 1 : 0)
                      .when(smooth, (el) =>
                        el
                          .spring("height", { response: 180, damping: 1 })
                          .spring("opacity", { response: 140, damping: 1 }),
                      )
                      .when(isDropTarget, (inner) =>
                        inner.child(
                          div()
                            .h(30)
                            .px(10)
                            .py(6)
                            .rounded(9)
                            .border(1)
                            .border_color(isBlockedDrop ? m.dangerRim : m.accentRim)
                            .bg(isBlockedDrop ? m.dangerTint : m.accentTint)
                            .text_size(11)
                            .font_medium()
                            .text_color(isBlockedDrop ? m.danger : t.accent)
                            .truncate()
                            .child(
                              isBlockedDrop
                                ? tr(lang, "blockedBy", { deps: dragUnmet.join(", ") })
                                : tr(lang, "dropInto", { col: colLabel }),
                            ),
                        ),
                      ),
                  )
                  .when(col.key === "todo", (el) =>
                    el.child(
                      div()
                        .id("kb-quick-add-shell")
                        .w_full()
                        .flex_none()
                        .overflow_hidden()
                        .h(view.quickAddOpen ? (showQuickAddPreview ? 64 : 38) : 0)
                        .opacity(view.quickAddOpen ? 1 : 0)
                        .when(smooth, (el) =>
                          el
                            .spring("height", { response: 195, damping: 1 })
                            .spring("opacity", { response: 150, damping: 1 }),
                        )
                        .when(view.quickAddOpen, (inner) =>
                          inner.child(
                            v_flex()
                              .id("kb-quick-add")
                              .w_full()
                              .h(showQuickAddPreview ? 64 : 38)
                              .px(9)
                              .py(6)
                              .gap(5)
                              .justify_center()
                              .rounded(11)
                              .bg(m.wellBg)
                              .border(1)
                              .border_color(view.quickAddFocused ? m.accentFocusRing : m.inputBorder)
                              .cursor_text()
                              .on_mouse_down("left", (_e, cx) => {
                                cx.stop_propagation();
                                if (!view.quickAddFocused) view.activeQuickAddInput()?.focus?.();
                              })
                              .on_key_down((e, cx) => {
                                const key = String(e.key ?? "").toLowerCase();
                                if (key === "escape") {
                                  view.closeQuickAdd();
                                  view.boardHandle?.focus();
                                  cx.stop_propagation();
                                  cx.notify();
                                } else if (
                                  key === "enter" &&
                                  (e.modifiers?.shift || e.modifiers?.control || e.modifiers?.platform)
                                ) {
                                  view.openQuickAddEditor(cx);
                                  cx.stop_propagation();
                                }
                              })
                              .child(
                                h_flex()
                                  .gap(5)
                                  .items_center()
                                  .child(
                                    div()
                                      .flex_1()
                                      .min_w(0)
                                      .child(Input.new(view.activeQuickAddInput()).h(24).text_size(12).text_color(t.foreground)),
                                  )
                                  .child(
                                    ghostIconBtn(
                                      t,
                                      "kb-quick-add-expand",
                                      "mods/workspace-chrome/square-pen.svg",
                                      tr(lang, "quickAddOpenEditorTip"),
                                      (_e, cx) => view.openQuickAddEditor(cx),
                                      { size: 22, iconSize: 11 },
                                    ),
                                  )
                                  .child(
                                    ghostIconBtn(
                                      t,
                                      "kb-quick-add-close",
                                      "mods/workspace-chrome/x.svg",
                                      tr(lang, "quickAddCloseTip"),
                                      (_e, cx) => {
                                        view.closeQuickAdd();
                                        cx.notify();
                                      },
                                      { size: 22, iconSize: 10 },
                                    ),
                                  ),
                              )
                              .when(showQuickAddPreview, (box) =>
                                box.child(
                                  h_flex()
                                    .id("kb-quick-add-preview")
                                    .h(18)
                                    .gap(4)
                                    .items_center()
                                    .overflow_hidden()
                                    .when(Boolean(quickAddPrioMeta), (row) => {
                                      const qaColor = t[quickAddPrioMeta.token] ?? t.accent;
                                      return row.child(
                                        h_flex()
                                          .h(17)
                                          .px(5.5)
                                          .gap(3.5)
                                          .items_center()
                                          .rounded(5)
                                          .bg(withAlpha(qaColor, m.isDark ? 0.16 : 0.11, t.raised))
                                          .border(1)
                                          .border_color(withAlpha(qaColor, m.isDark ? 0.28 : 0.24, t.border))
                                          .flex_none()
                                          .child(dot(qaColor, 5))
                                          .child(
                                            div()
                                              .text_size(9.5)
                                              .font_medium()
                                              .text_color(qaColor)
                                              .child(tr(lang, quickAddPrioMeta.labelKey)),
                                          ),
                                      );
                                    })
                                    .children(
                                      quickAddParsed.tags.slice(0, 3).map((tag) =>
                                        tagPill(t, `kb-qa-tag-${tag.toLowerCase()}`, tag, {
                                          active: true,
                                          h: 17,
                                          px: 5,
                                          maxW: 78,
                                          textSize: 9.5,
                                          radius: 5.5,
                                        }),
                                      ),
                                    )
                                    .when(quickAddParsed.tags.length > 3, (row) =>
                                      row.child(
                                        div()
                                          .flex_none()
                                          .text_size(9.5)
                                          .text_color(t.dim)
                                          .child(`+${quickAddParsed.tags.length - 3}`),
                                      ),
                                    ),
                                ),
                              ),
                          ),
                        ),
                    ),
                  )
              )
              .child(
                scrollableSection(
                  `kb-col-scroll-${col.key}`,
                  v_flex()
                    .gap(compact ? 5 : 8)
                    .when(showWelcome, (el) =>
                      el.child(
                        v_flex()
                          .id("kb-welcome-card")
                          .w_full()
                          .rounded(13)
                          .p(14)
                          .gap(10)
                          .bg(m.cardBg)
                          .border(1)
                          .border_color(m.hairline)
                          .shadow_xs()
                          .child(
                            h_flex()
                              .gap(7)
                              .items_center()
                              .child(svg("mods/kanban/sparkle.svg").size(16).text_color(t.accent).flex_none())
                              .child(
                                div()
                                  .flex_1()
                                  .min_w(0)
                                  .text_size(13)
                                  .font_semibold()
                                  .text_color(t.foreground)
                                  .child(tr(lang, "welcomeTitle")),
                              )
                              .child(
                                ghostIconBtn(
                                  t,
                                  "kb-welcome-dismiss",
                                  "mods/workspace-chrome/x.svg",
                                  tr(lang, "welcomeDismissTip"),
                                  (_e, cx) => view.dismissWelcome(cx),
                                  { size: 22, iconSize: 11 },
                                ),
                              ),
                          )
                          .child(div().text_size(11).text_color(t.muted).child(tr(lang, "welcomeBody")))
                          .child(
                            h_flex()
                              .id("kb-welcome-ai-scan")
                              .h(34)
                              .px(11)
                              .gap(7)
                              .items_center()
                              .justify_center()
                              .rounded(9)
                              .bg(t.solid)
                              .shadow_xs()
                              .text_size(11.5)
                              .font_medium()
                              .text_color(t.solid_foreground)
                              .cursor_pointer()
                              .hover((s) => s.opacity(0.90))
                              .active((s) => s.opacity(0.76))
                              .on_click((_e, cx) => {
                                view.dismissWelcome(cx);
                                view.openAiPlanner("repo");
                              })
                              .child(svg("mods/kanban/sparkle.svg").size(13).text_color(t.solid_foreground).flex_none())
                              .child(tr(lang, "welcomeAiScanBtn")),
                          )
                          .child(
                            h_flex()
                              .id("kb-welcome-starter")
                              .h(34)
                              .px(11)
                              .items_center()
                              .justify_center()
                              .rounded(9)
                              .bg(m.controlBg)
                              .border(1)
                              .border_color(m.hairlineFaint)
                              .text_size(11.5)
                              .font_medium()
                              .text_color(t.foreground)
                              .cursor_pointer()
                              .hover((s) => s.bg(m.controlHover))
                              .active((s) => s.opacity(0.76))
                              .on_click((_e, cx) => view.seedStarterTasks(cx))
                              .child(tr(lang, "welcomeStarterBtn")),
                          ),
                      ),
                    )
                    .when(cards.length === 0 && !showWelcome, (el) =>
                      el.child(
                        v_flex()
                          .px(12)
                          .py(13)
                          .gap(8)
                          .rounded(11)
                          .bg(m.emptyWellBg)
                          .child(
                            div()
                              .text_size(11.5)
                              .text_color(t.dim)
                              .child(hasFilters ? tr(lang, "emptySearch") : col.key === "todo" ? tr(lang, "emptyTodo") : tr(lang, "emptyCol")),
                          )
                          .when(hasFilters && filtered.length === 0 && allTasks.length > 0 && col.key === "todo", (box) =>
                            box.child(
                              h_flex().child(
                                cardPillBtn(
                                  t,
                                  "kb-empty-clear-filters",
                                  tr(lang, "clearFiltersBtn"),
                                  tr(lang, "clearFiltersTip"),
                                  (_e, cx) => {
                                    setShared(SCOPE_KEY, "all");
                                    setShared(PRIO_KEY, "all");
                                    setShared(TAG_KEY, "");
                                    setShared(QUERY_KEY, "");
                                    cx.notify();
                                  },
                                  { kind: "accent", h: 22, px: 9 },
                                ),
                              ),
                            ),
                          ),
                      ),
                    )
                    .children(
                      cards.map((task) =>
                        renderCard(
                          view,
                          t,
                          task,
                          byId,
                          liveByTaskId.get(task.id) ?? null,
                          activeAddr,
                          scope === "all" && spaceList.length > 1,
                          compact,
                          spaceById,
                          {
                            multiActive,
                            isChecked: Boolean(view.selectedIds?.has(task.id)),
                            colCards: cards,
                            activeTagKey,
                            lang,
                            smooth,
                            showBlockedPreview,
                          },
                        ),
                      ),
                    )
                    .when(cards.length > 0, (el) =>
                      el.child(
                        div()
                          .id(`kb-drop-slot-end-${col.key}`)
                          .w_full()
                          .flex_none()
                          .overflow_hidden()
                          .h(isAppendEndDrop ? 7 : 0)
                          .opacity(isAppendEndDrop ? 1 : 0)
                          .when(smooth, (slot) =>
                            slot
                              .spring("height", { response: 160, damping: 1 })
                              .spring("opacity", { response: 130, damping: 1 }),
                          )
                          .child(div().w_full().h(2).rounded(2).bg(t.accent)),
                      ),
                    ),
                  { gutter: 10, mode: "hover", top: 4, bottom: 4, right: 0, scrollHandle: view.colScrollHandles?.[col.key] ?? null },
                ),
              );
          }),
        ),
    )
    .children(
      renderBoardBottomBars(view, t, {
        lang,
        zoom,
        smooth,
        allTasks,
        filtered,
        byId,
        unlinkedAgents,
        multiActive,
        selectedCount,
        selectedTasks,
        activeSelectedIds,
        allVisibleSelected,
        batchLayout,
        batchColumnKeys,
        batchTagClean,
        tagCounts,
        showInlineBatchUndo,
        showStandaloneUndoBanner,
        extLabel,
      }),
    );
}
