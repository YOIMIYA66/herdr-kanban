import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  terminals,
  focused,
  run,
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
  formatElapsedAge,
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
  normalizeHeaderWidth,
  computeBatchBarLayout,
} from "./store.js";
import {
  SCOPE_KEY,
  PRIO_KEY,
  TAG_KEY,
  QUERY_KEY,
  DENSITY_KEY,
  WELCOME_SEEN_KEY,
  STATUS_META,
  dot,
  breathingDot,
  getLang,
  undoActionLabel,
  undoBannerLabel,
  readLayoutOptions,
  isSmoothMotion,
  executorLabel,
  shortExecutorLabel,
  machineChip,
  matchLiveTask,
  closeLinkedTerminal,
  ghostIconBtn,
  cardPillBtn,
  tagPill,
} from "./ui.js";

export function renderCard(
  view,
  t,
  task,
  byId,
  live,
  activeAddr,
  showSpaceTag,
  compact = false,
  spaceById = null,
  { multiActive = false, isChecked = false, colCards = [], activeTagKey = "" } = {},
) {
  const lang = getLang();
  const colIdx = COLUMNS.findIndex((c) => c.key === task.column);
  const prio = PRIORITIES.find((p) => p.key === task.priority) ?? PRIORITIES[1];
  const prioColor = t[prio.token] ?? t.dim;
  const unmet = unmetDepsOf(task, byId);
  const stMeta = live?.status ? STATUS_META[live.status] : null;
  const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.accent;
  const isFocused = Boolean(live && (live.focused || (live.address && live.address === activeAddr)));
  const isSelected = view.selectedTaskId === task.id;
  const isHovered = view.hoveredCardId === task.id;
  const cardHighlighted = isChecked || isSelected || isFocused;
  const smooth = isSmoothMotion();
  const isDoneCol = task.column === "done";
  const tags = Array.isArray(task.tags) ? task.tags : [];
  const maxVisibleTags = compact ? 2 : 3;
  const isDragging =
    view.dragTaskId === task.id &&
    (view.dragOverCol !== task.column || (view.dragOverTaskId && view.dragOverTaskId !== task.id));
  const isInsertBefore = Boolean(view.dragTaskId && view.dragTaskId !== task.id && view.dragOverTaskId === task.id);

  const execName = shortExecutorLabel(task.role, view.executors, lang);
  const fullExecName = executorLabel(task.role, view.executors, lang);

  const statusLabel = live
    ? isDoneCol
      ? tr(lang, "stTerminalOpen")
      : stMeta
        ? tr(lang, stMeta.labelKey)
        : live.isAgent
          ? tr(lang, "stStarting")
          : live.program?.name ?? tr(lang, "shellName")
    : null;

  const statusBadgeColor = isDoneCol ? t.working : stMeta ? stColor : live?.isAgent ? t.accent : t.muted;

  const elapsedSince = resolveLiveElapsedSince(live, isDoneCol);
  const elapsedLabel = elapsedSince === null ? "" : formatElapsedAge(elapsedSince);
  const machineName = spaceById?.get(task.spaceId)?.machine ?? "";
  const canPeek = !isDoneCol && live?.status === "blocked" && Boolean(live.address);
  const whisper = canPeek && readLayoutOptions().blocked_preview !== "off" ? view.readCachedTail(live) : "";
  const pillH = compact ? 20 : 23;
  const ghostSize = { size: compact ? 20 : 22, iconSize: compact ? 10.5 : 11 };
  const pillPx = (base) => (compact ? 7 : base);

  return v_flex()
    .id(`kb-card-wrap-${task.id}`)
    .w_full()
    .flex_none()
    .gap(0)
    .child(
      div()
        .id(`kb-drop-slot-${task.id}`)
        .w_full()
        .flex_none()
        .overflow_hidden()
        .h(isInsertBefore ? 7 : 0)
        .opacity(isInsertBefore ? 1 : 0)
        .when(smooth, (el) =>
          el
            .spring("height", { response: 160, damping: 1 })
            .spring("opacity", { response: 130, damping: 1 }),
        )
        .child(div().w_full().h(3).rounded(2).bg(t.accent)),
    )
    .child(
      v_flex()
        .id(`kb-card-${task.id}`)
        .w_full()
        .rounded(10)
        .px(compact ? 10 : 12)
        .py(compact ? 7 : 10)
        .gap(compact ? 4 : 7)
        .bg(
          isChecked
            ? t.selected
            : isFocused || (isSelected && live?.status !== "blocked")
              ? t.raised
              : t.surface,
        )
        .border(1)
        .border_color(
          live?.status === "blocked"
            ? t.blocked
            : isChecked
              ? t.accent
              : isSelected
                ? multiActive
                  ? t.foreground
                  : t.accent
                : isFocused
                  ? t.accent
                  : t.border,
        )
        .when(multiActive, (el) => el.cursor_pointer())
        .when(!multiActive, (el) => el.cursor_grab())
        .when(smooth, (el) => el.spring("opacity", { response: 160, damping: 1 }))
        .when(view.dragTaskId === task.id, (el) => el.cursor_grabbing())
        .when(isDragging, (el) => el.opacity(0.42))
        .when(cardHighlighted, (el) => el.shadow_xs())
        .when(!cardHighlighted && isHovered, (el) => el.shadow_2xs())
        .hover((s) =>
          s
            .border_color(
              live?.status === "blocked"
                ? t.blocked
                : isChecked || isFocused
                  ? t.accent
                  : isSelected && multiActive
                    ? t.foreground
                    : cardHighlighted
                      ? t.accent
                      : t.muted,
            )
            .bg(isChecked ? t.selected : t.raised),
        )
        .on_hover((hovered, cx) => {
          const next = hovered ? task.id : view.hoveredCardId === task.id ? null : view.hoveredCardId;
          if (next !== view.hoveredCardId) {
            view.hoveredCardId = next;
            cx.notify();
          }
        })
        .on_mouse_down("left", (e, cx) => {
          const mod = Boolean(e.modifiers?.control || e.modifiers?.platform);
          const shift = Boolean(e.modifiers?.shift);
          if (mod || shift) {
            view.clearDragState();
            cx.stop_propagation();
            if (shift && !view.selectionAnchorId && view.selectedTaskId) {
              const anchorTask = byId.get(view.selectedTaskId);
              if (anchorTask && anchorTask.column === task.column) {
                view.selectionAnchorId = anchorTask.id;
                view.selectionAnchorCol = task.column;
              }
            }
            view.toggleCardSelection(cx, task, colCards, shift);
            view.boardHandle?.focus();
            return;
          }
          if (multiActive) {
            view.clearDragState();
            cx.stop_propagation();
            view.toggleCardSelection(cx, task, colCards, false);
            view.boardHandle?.focus();
            return;
          }
          if (e.click_count >= 2) {
            view.clearDragState();
            cx.stop_propagation();
            view.openEditor(task);
            return;
          }
          if (view.selectedTaskId !== task.id) {
            view.selectedTaskId = task.id;
            cx.notify();
          }
          view.boardHandle?.focus();
          view.dragArmedId = task.id;
          view.dragArmedCol = task.column;
          view.dragStartPos = e.position ? { x: e.position.x, y: e.position.y } : null;
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          view.clearDragState();
          view.openCardMenu(task, live, unmet, isChecked);
        })
        .on_mouse_move((e, cx) => {
          view.promoteArmedDrag(e, cx);
          if (!view.dragTaskId || view.dragTaskId === task.id) return;
          if (e.pressed_button !== "left") return;
          if (view.dragOverCol !== task.column || view.dragOverTaskId !== task.id) {
            view.dragOverCol = task.column;
            view.dragOverTaskId = task.id;
            cx.notify();
          }
        })
        .on_mouse_up("left", (_e, cx) => {
          const dragId = view.dragTaskId;
          const moveBefore = Boolean(dragId && dragId !== task.id);
          view.clearDragState(cx);
          if (!moveBefore) return;
          cx.stop_propagation();
          view.moveTask(cx, dragId, task.column, task.id);
        })
        // Row 1: Ultra-clean meta + live runtime status
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .when(multiActive, (el) =>
              el.child(
                h_flex()
                  .id(`kb-check-${task.id}`)
                  .size(15)
                  .rounded(4)
                  .flex_none()
                  .items_center()
                  .justify_center()
                  .bg(isChecked ? t.accent : t.background)
                  .border(1)
                  .border_color(isChecked || isSelected ? t.accent : t.muted)
                  .hover((s) => s.border_color(t.accent))
                  .active((s) => s.opacity(0.75))
                  .when(isChecked, (box) =>
                    box.child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.solid_foreground)),
                  ),
              ),
            )
            .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(task.id))
            .child(
              div()
                .px(6)
                .py(1)
                .rounded(5)
                .bg(t.chrome)
                .text_size(10)
                .text_color(t.muted)
                .flex_none()
                .when(fullExecName !== execName, (el) => el.tooltip(fullExecName))
                .child(execName),
            )
            .when(compact && Boolean(machineName), (el) => el.child(machineChip(t, machineName, 68)))
            .child(div().flex_1().min_w(4))
            .when(Boolean(statusLabel), (el) =>
              el.child(
                h_flex()
                  .gap(4)
                  .min_w(0)
                  .max_w(136)
                  .items_center()
                  .when(!isDoneCol && live?.status === "working", (s) =>
                    s.child(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.working).spin(750).flex_none()),
                  )
                  .when(!isDoneCol && live?.status === "blocked", (s) =>
                    s.child(breathingDot(t.blocked, 6, smooth)),
                  )
                  .when(isDoneCol || (live?.status !== "working" && live?.status !== "blocked"), (s) =>
                    s.child(dot(statusBadgeColor, 6)),
                  )
                  .child(div().min_w(0).text_size(10.5).font_medium().text_color(statusBadgeColor).truncate().tooltip(statusLabel).child(statusLabel))
                  .when(Boolean(elapsedLabel), (s) =>
                    s.child(div().text_size(10).text_color(t.dim).flex_none().child(`· ${elapsedLabel}`)),
                  ),
              ),
            ),
        )
        // Row 2: Refined priority capsule + Title
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(div().w(3).h(compact ? 12 : 14).rounded(2).bg(isDoneCol ? t.ansi2 : prioColor).flex_none())
            .child(
              div()
                .flex_1()
                .min_w(0)
                .text_size(compact ? 12.5 : 13)
                .font_semibold()
                .text_color(isDoneCol ? t.muted : t.foreground)
                .truncate()
                .tooltip(task.title)
                .child(task.title),
            ),
        )
        // Row 2.5: Quiet single-line local tag pills (zero space when untagged)
        .when(tags.length > 0, (el) =>
          el.child(
            h_flex()
              .gap(4)
              .items_center()
              .overflow_hidden()
              .children(
                tags.slice(0, maxVisibleTags).map((tag) => {
                  const tagKey = tag.toLowerCase();
                  const isActiveTag = Boolean(activeTagKey && tagKey === activeTagKey);
                  return tagPill(t, `kb-card-tag-${task.id}-${tagKey}`, tag, {
                    active: isActiveTag,
                    h: compact ? 16 : 18,
                    px: 5,
                    maxW: compact ? 74 : 88,
                    textSize: compact ? 9.5 : 10,
                    radius: 4,
                    tooltip: tr(lang, "tagFilterTip", { tag }),
                    onClick: (_e, cx) => {
                      cx.stop_propagation();
                      setShared(TAG_KEY, isActiveTag ? "" : tag);
                      cx.notify();
                    },
                  });
                }),
              )
              .when(tags.length > maxVisibleTags, (more) =>
                more.child(
                  div()
                    .px(3)
                    .flex_none()
                    .text_size(compact ? 9.5 : 10)
                    .text_color(t.dim)
                    .tooltip(tags.map((tg) => `#${tg}`).join(", "))
                    .child(`+${tags.length - maxVisibleTags}`),
                ),
              ),
          ),
        )
        // Row 3: Blocked dependency warning OR concise notes
        .when(unmet.length > 0 && !isDoneCol, (el) => {
          const blockedText = tr(lang, "blockedBy", { deps: unmet.join(", ") });
          return el.child(
            h_flex()
              .gap(5)
              .items_center()
              .child(dot(t.blocked, 5))
              .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.blocked).truncate().tooltip(blockedText).child(blockedText)),
          );
        })
        .when(
          !compact &&
            (unmet.length === 0 || isDoneCol) &&
            Boolean(task.description || (showSpaceTag && task.spaceName) || machineName),
          (el) =>
            el.child(
              h_flex()
                .gap(6)
                .items_center()
                .when(Boolean(task.description), (s) =>
                  s.child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .text_size(11)
                      .text_color(t.dim)
                      .truncate()
                      .tooltip(task.description)
                      .child(task.description.replace(/\s+/g, " ")),
                  ),
                )
                .when(showSpaceTag && Boolean(task.spaceName), (s) =>
                  s.child(
                    div()
                      .max_w(116)
                      .text_size(10)
                      .text_color(t.dim)
                      .truncate()
                      .tooltip(task.spaceName)
                      .child(task.spaceName),
                  ),
                )
                .when(Boolean(machineName), (s) => s.child(machineChip(t, machineName))),
            ),
        )
        .when(Boolean(whisper), (el) =>
          el.child(
            div()
              .px(7)
              .py(4)
              .rounded(6)
              .bg(t.background)
              .border(1)
              .border_color(t.border)
              .text_size(10.5)
              .text_color(t.muted)
              .truncate()
              .tooltip(whisper)
              .child(whisper),
          ),
        )
        // Row 4: Quiet left icons + focused right action(s)
        .child(
          h_flex()
            .pt(compact ? 0 : 1)
            .gap(4)
            .items_center()
            .child(
              h_flex()
                .id(`kb-card-tools-${task.id}`)
                .gap(1)
                .flex_none()
                .items_center()
                .opacity(isHovered || isSelected ? 1 : 0.68)
                .when(smooth, (el) => el.spring("opacity", { response: 150, damping: 1 }))
                .when(colIdx > 0 && !isDoneCol, (el) =>
                  el.child(
                    ghostIconBtn(
                      t,
                      `kb-left-${task.id}`,
                      "mods/workspace-chrome/chevron-left.svg",
                      tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx - 1].labelKey) }),
                      (_e, cx) => view.stepTask(cx, task, -1),
                      ghostSize,
                    ),
                  ),
                )
                .when(colIdx < COLUMNS.length - 1, (el) =>
                  el.child(
                    ghostIconBtn(
                      t,
                      `kb-right-${task.id}`,
                      "mods/workspace-chrome/chevron-right.svg",
                      tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx + 1].labelKey) }),
                      (_e, cx) => view.stepTask(cx, task, 1),
                      ghostSize,
                    ),
                  ),
                )
                .child(
                  ghostIconBtn(
                    t,
                    `kb-edit-${task.id}`,
                    "mods/workspace-chrome/square-pen.svg",
                    tr(lang, "editTask"),
                    () => view.openEditor(task),
                    ghostSize,
                  ),
                )
                .when(!multiActive, (el) =>
                  el.child(
                    ghostIconBtn(
                      t,
                      `kb-select-${task.id}`,
                      "mods/workspace-chrome/circle-check.svg",
                      tr(lang, "selectCardTip"),
                      (_e, cx) => view.toggleSelectMode(cx, task),
                      ghostSize,
                    ),
                  ),
                ),
            )
            .child(div().flex_1())
            .when(isDoneCol && Boolean(live), (el) =>
              el.child(
                cardPillBtn(
                  t,
                  `kb-close-term-${task.id}`,
                  tr(lang, "closeTermBtn"),
                  tr(lang, "closeTermTip"),
                  () => closeLinkedTerminal(task),
                  { kind: "warn", px: pillPx(8), h: pillH },
                ),
              ),
            )
            .when(isDoneCol, (el) =>
              el.child(
                cardPillBtn(
                  t,
                  `kb-reopen-${task.id}`,
                  tr(lang, "reopenBtn"),
                  tr(lang, "reopenTip"),
                  (_e, cx) => view.moveTask(cx, task.id, "todo"),
                  { kind: "ghost", px: pillPx(8), h: pillH },
                ),
              ),
            )
            .when(task.column === "in_progress" && live?.status === "done", (el) =>
              el.child(
                cardPillBtn(
                  t,
                  `kb-to-review-${task.id}`,
                  tr(lang, "sendToReview"),
                  tr(lang, "sendToReviewTip"),
                  (_e, cx) => view.moveTask(cx, task.id, "in_review"),
                  { kind: "accent", px: pillPx(8), h: pillH },
                ),
              ),
            )
            .when(task.column === "in_review" && live?.status === "done", (el) =>
              el.child(
                cardPillBtn(
                  t,
                  `kb-to-done-${task.id}`,
                  tr(lang, "markDoneBtn"),
                  tr(lang, "markDoneTip"),
                  (_e, cx) => view.moveTask(cx, task.id, "done"),
                  { kind: "done", px: pillPx(8), h: pillH },
                ),
              ),
            )
            .when(canPeek, (el) =>
              el.child(
                cardPillBtn(
                  t,
                  `kb-peek-${task.id}`,
                  tr(lang, "peekBtn"),
                  tr(lang, "peekTip"),
                  () => run("terminal.peek", { terminal: live.address }),
                  { kind: "blocked", px: pillPx(8), h: pillH },
                ),
              ),
            )
            .when(!isDoneCol, (el) =>
              el.child(
                cardPillBtn(
                  t,
                  `kb-run-${task.id}`,
                  live
                    ? tr(lang, "focusBtn")
                    : unmet.length > 0
                      ? tr(lang, "waitBtn")
                      : task.runCount > 0
                        ? tr(lang, "rerunBtn")
                        : tr(lang, "runBtn"),
                  live
                    ? tr(lang, "focusTip")
                    : unmet.length > 0
                      ? tr(lang, "waitTip", { deps: unmet.join(", ") })
                      : tr(lang, task.description ? "runTipPrompt" : "runTip", { executor: fullExecName }),
                  (_e, cx) => view.runOrFocusTask(cx, task, live, unmet),
                  { kind: live || unmet.length === 0 ? "primary" : "dim", px: pillPx(9), h: pillH },
                ),
              ),
            ),
        ),
    );
}

export function renderBoard(view, t, cx) {
  view.syncIfStale(cx);
  const lang = getLang();
  const agentList = agents();
  const paneList = panes();
  const spaceList = spaces();
  const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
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
    const m = matchLiveTask(task, agentList, paneList, termByAddr, spaceList);
    if (m) {
      liveByTaskId.set(task.id, m);
      if (m.address) linkedAddrs.add(m.address);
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

  const compact = resolveEffectiveDensity(shared(DENSITY_KEY), readLayoutOptions().card_density) === "compact";
  const smooth = isSmoothMotion();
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

  const doneCount = allTasks.filter((x) => x.column === "done").length;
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
    .child(
      div()
        .id("kb-tag-bar-shell")
        .w_full()
        .flex_none()
        .overflow_hidden()
        .h(showTagBar ? 30 : 0)
        .opacity(showTagBar ? 1 : 0)
        .when(smooth, (el) =>
          el
            .spring("height", { response: 200, damping: 1 })
            .spring("opacity", { response: 150, damping: 1 }),
        )
        .when(showTagBar, (inner) =>
          inner.child(
            h_flex()
              .id("kb-tag-bar")
              .h(30)
              .flex_none()
              .px(14)
              .gap(6)
              .items_center()
              .bg(t.chrome)
              .border_b(1)
              .border_color(t.border)
              .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(tr(lang, "tagBarLabel")))
              .child(
                h_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(5)
                  .items_center()
                  .overflow_x_scrollbar()
                  .child(
                    h_flex()
                      .id("kb-tag-filter-all")
                      .h(20)
                      .px(7)
                      .flex_none()
                      .items_center()
                      .rounded(5)
                      .bg(!activeTagKey ? t.raised : t.surface)
                      .border(1)
                      .border_color(!activeTagKey ? t.accent : t.border)
                      .text_size(10.5)
                      .font_medium()
                      .text_color(!activeTagKey ? t.foreground : t.muted)
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover).text_color(t.foreground))
                      .active((s) => s.opacity(0.76))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => {
                        setShared(TAG_KEY, "");
                        cx.notify();
                      })
                      .child(tr(lang, "tagAll")),
                  )
                  .when(hasOrphanActiveTag, (el) =>
                    el.child(
                      tagPill(t, `kb-tag-filter-${activeTagKey}`, tagFilter, {
                        active: true,
                        removable: true,
                        count: 0,
                        h: 20,
                        px: 7,
                        maxW: 156,
                        textSize: 10.5,
                        radius: 5,
                        bg: t.raised,
                        tooltip: tr(lang, "tagFilterTip", { tag: tagFilter }),
                        onClick: (_e, cx) => {
                          setShared(TAG_KEY, "");
                          cx.notify();
                        },
                      }),
                    ),
                  )
                  .children(
                    tagCounts.map((entry) => {
                      const active = entry.key === activeTagKey;
                      return tagPill(t, `kb-tag-filter-${entry.key}`, entry.tag, {
                        active,
                        removable: active,
                        count: entry.count,
                        h: 20,
                        px: 7,
                        maxW: 156,
                        textSize: 10.5,
                        radius: 5,
                        bg: active ? t.raised : t.surface,
                        tooltip: tr(lang, "tagFilterTip", { tag: entry.tag }),
                        onClick: (_e, cx) => {
                          setShared(TAG_KEY, active ? "" : entry.tag);
                          cx.notify();
                        },
                      });
                    }),
                  ),
              )
              .when(Boolean(activeTagKey) && !showFilterStrip, (el) =>
                el
                  .child(
                    h_flex()
                      .id("kb-tagbar-summary")
                      .gap(5)
                      .items_center()
                      .flex_none()
                      .child(dot(filtered.length === 0 && allTasks.length > 0 ? t.working : t.accent, 5))
                      .child(
                        div()
                          .text_size(10.5)
                          .font_medium()
                          .text_color(filtered.length === 0 && allTasks.length > 0 ? t.working : t.muted)
                          .child(tr(lang, "tagBarMatches", { shown: filtered.length, total: allTasks.length })),
                      ),
                  )
                  .child(
                    cardPillBtn(
                      t,
                      "kb-tagbar-clear",
                      tr(lang, "batchDeselectAll"),
                      tr(lang, "clearFiltersTip"),
                      (_e, cx) => {
                        setShared(TAG_KEY, "");
                        cx.notify();
                      },
                      { kind: "ghost", h: 20, px: 7, textSize: 10 },
                    ),
                  ),
              )
              .child(
                ghostIconBtn(
                  t,
                  "kb-tagbar-select-mode",
                  "mods/workspace-chrome/circle-check.svg",
                  tr(lang, "selectModeEnterTip"),
                  (_e, cx) => view.toggleSelectMode(cx),
                  { size: 22, iconSize: 12, color: multiActive ? t.accent : t.dim },
                ),
              ),
          ),
        ),
    )
    .child(
      div()
        .id("kb-filter-strip-shell")
        .w_full()
        .flex_none()
        .overflow_hidden()
        .h(showFilterStrip ? 30 : 0)
        .opacity(showFilterStrip ? 1 : 0)
        .when(smooth, (el) =>
          el
            .spring("height", { response: 200, damping: 1 })
            .spring("opacity", { response: 150, damping: 1 }),
        )
        .when(showFilterStrip, (inner) =>
          inner.child(
            h_flex()
              .id("kb-filter-strip")
              .h(30)
              .flex_none()
              .px(14)
              .gap(7)
              .items_center()
              .bg(t.chrome)
              .border_b(1)
              .border_color(t.border)
              .child(dot(filtered.length === 0 && allTasks.length > 0 ? t.working : t.accent, 6))
              .child(
                div()
                  .text_size(11)
                  .font_medium()
                  .text_color(t.muted)
                  .flex_none()
                  .child(trCount(lang, allTasks.length, "filterSummaryOne", "filterSummary", { shown: filtered.length, total: allTasks.length })),
              )
              .when(scope === "space" && Boolean(activeSpace), (el) =>
                el.child(
                  h_flex()
                    .id("kb-filter-chip-space")
                    .h(20)
                    .px(6)
                    .gap(4)
                    .items_center()
                    .rounded(5)
                    .bg(t.surface)
                    .border(1)
                    .border_color(t.border)
                    .max_w(168)
                    .text_size(10.5)
                    .text_color(t.foreground)
                    .cursor_pointer()
                    .flex_none()
                    .tooltip(activeSpace.name)
                    .hover((s) => s.bg(t.hover).border_color(t.muted))
                    .active((s) => s.opacity(0.76))
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => {
                      setShared(SCOPE_KEY, "all");
                      cx.notify();
                    })
                    .child(div().min_w(0).truncate().child(activeSpace.name))
                    .child(svg("mods/workspace-chrome/x.svg").size(9).text_color(t.dim).flex_none()),
                ),
              )
              .when(Boolean(prioMeta), (el) =>
                el.child(
                  h_flex()
                    .id("kb-filter-chip-prio")
                    .h(20)
                    .px(6)
                    .gap(4)
                    .items_center()
                    .rounded(5)
                    .bg(t.surface)
                    .border(1)
                    .border_color(t.border)
                    .text_size(10.5)
                    .text_color(t[prioMeta.token] ?? t.foreground)
                    .cursor_pointer()
                    .flex_none()
                    .hover((s) => s.bg(t.hover).border_color(t.muted))
                    .active((s) => s.opacity(0.76))
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => {
                      setShared(PRIO_KEY, "all");
                      cx.notify();
                    })
                    .child(dot(t[prioMeta.token] ?? t.accent, 5))
                    .child(tr(lang, prioMeta.labelKey))
                    .child(svg("mods/workspace-chrome/x.svg").size(9).text_color(t.dim).flex_none()),
                ),
              )
              .when(Boolean(tagFilter), (el) =>
                el.child(
                  tagPill(t, "kb-filter-chip-tag", tagFilter, {
                    active: true,
                    removable: true,
                    h: 20,
                    px: 6,
                    maxW: 164,
                    textSize: 10.5,
                    radius: 5,
                    bg: t.surface,
                    tooltip: tr(lang, "tagFilterTip", { tag: tagFilter }),
                    onClick: (_e, cx) => {
                      setShared(TAG_KEY, "");
                      cx.notify();
                    },
                  }),
                ),
              )
              .when(Boolean(trimmedQuery), (el) =>
                el.child(
                  h_flex()
                    .id("kb-filter-chip-query")
                    .h(20)
                    .px(6)
                    .gap(4)
                    .items_center()
                    .rounded(5)
                    .bg(t.surface)
                    .border(1)
                    .border_color(t.border)
                    .max_w(188)
                    .text_size(10.5)
                    .text_color(t.foreground)
                    .cursor_pointer()
                    .tooltip(trimmedQuery)
                    .hover((s) => s.bg(t.hover).border_color(t.muted))
                    .active((s) => s.opacity(0.76))
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => {
                      setShared(QUERY_KEY, "");
                      cx.notify();
                    })
                    .child(div().min_w(0).truncate().child(`"${trimmedQuery}"`))
                    .child(svg("mods/workspace-chrome/x.svg").size(9).text_color(t.dim).flex_none()),
                ),
              )
              .child(div().flex_1())
              .child(
                cardPillBtn(
                  t,
                  "kb-clear-filters",
                  tr(lang, "clearFiltersBtn"),
                  tr(lang, "clearFiltersTip"),
                  (_e, cx) => {
                    setShared(SCOPE_KEY, "all");
                    setShared(PRIO_KEY, "all");
                    setShared(TAG_KEY, "");
                    setShared(QUERY_KEY, "");
                    cx.notify();
                  },
                  { kind: "accent", h: 20, px: 8 },
                ),
              ),
          ),
        ),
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
            const cards = filtered.filter((x) => x.column === col.key);
            const colTotalCount = allTasks.filter((x) => x.column === col.key).length;
            const colAlreadySorted = isColumnSortedByPriority(allTasks, col.key);
            const colSel = multiActive ? computeColumnSelectionState(cards, view.selectedIds) : null;
            const colColor = t[col.token] ?? t.dim;
            const colLabel = tr(lang, col.labelKey);
            const isDropTarget = Boolean(
              view.dragTaskId && view.dragOverCol === col.key && view.dragOriginCol !== col.key && !view.dragOverTaskId,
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
              .rounded(14)
              .p(9)
              .gap(8)
              .bg(isDropTarget ? t.raised : t.chrome)
              .border(1)
              .border_color(isBlockedDrop ? t.blocked : isDropTarget ? t.accent : t.border)
              .on_mouse_move((e, cx) => {
                view.promoteArmedDrag(e, cx);
                if (!view.dragTaskId) return;
                if (e.pressed_button !== "left") {
                  clearDrag(cx);
                  return;
                }
                if (view.dragOverCol !== col.key) {
                  view.dragOverCol = col.key;
                  view.dragOverTaskId = null;
                  cx.notify();
                }
              })
              .on_mouse_up("left", (_e, cx) => {
                const id = view.dragTaskId;
                const origin = view.dragOriginCol;
                view.clearDragState(cx);
                if (id && origin !== col.key) {
                  cx.stop_propagation();
                  view.moveTask(cx, id, col.key);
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
                        .rounded(4)
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .bg(colSel?.state === "all" ? t.accent : colSel?.state === "partial" ? t.raised : t.background)
                        .border(1)
                        .border_color(colSel?.state === "none" ? t.muted : t.accent)
                        .cursor_pointer()
                        .tooltip(
                          tr(lang, colSel?.state === "all" ? "colDeselectAllTip" : "colSelectAllTip", {
                            col: colLabel,
                          }),
                        )
                        .hover((s) => s.border_color(t.accent))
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
                      .px(6)
                      .py(1)
                      .gap(1)
                      .rounded(6)
                      .bg(t.surface)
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
                            .rounded(8)
                            .border(1)
                            .border_color(isBlockedDrop ? t.blocked : t.accent)
                            .bg(t.surface)
                            .text_size(11)
                            .font_medium()
                            .text_color(isBlockedDrop ? t.blocked : t.accent)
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
                              .px(8)
                              .py(6)
                              .gap(5)
                              .justify_center()
                              .rounded(10)
                              .bg(t.surface)
                              .border(1)
                              .border_color(view.quickAddFocused ? t.accent : t.border)
                              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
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
                                    .when(Boolean(quickAddPrioMeta), (row) =>
                                      row.child(
                                        h_flex()
                                          .h(17)
                                          .px(5)
                                          .gap(3.5)
                                          .items_center()
                                          .rounded(4)
                                          .bg(t.raised)
                                          .border(1)
                                          .border_color(t[quickAddPrioMeta.token] ?? t.border)
                                          .flex_none()
                                          .child(dot(t[quickAddPrioMeta.token] ?? t.accent, 5))
                                          .child(
                                            div()
                                              .text_size(9.5)
                                              .font_medium()
                                              .text_color(t[quickAddPrioMeta.token] ?? t.foreground)
                                              .child(tr(lang, quickAddPrioMeta.labelKey)),
                                          ),
                                      ),
                                    )
                                    .children(
                                      quickAddParsed.tags.slice(0, 3).map((tag) =>
                                        tagPill(t, `kb-qa-tag-${tag.toLowerCase()}`, tag, {
                                          active: true,
                                          h: 17,
                                          px: 5,
                                          maxW: 78,
                                          textSize: 9.5,
                                          radius: 4,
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
                v_flex()
                  .flex_1()
                  .min_h(0)
                  .overflow_y_scrollbar()
                  .when(Boolean(view.colScrollHandles?.[col.key]), (el) => el.track_scroll(view.colScrollHandles[col.key]))
                  .gap(compact ? 5 : 8)
                  .when(showWelcome, (el) =>
                    el.child(
                      v_flex()
                        .id("kb-welcome-card")
                        .w_full()
                        .rounded(12)
                        .p(14)
                        .gap(10)
                        .bg(t.surface)
                        .border(1)
                        .border_color(t.border)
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
                            .rounded(8)
                            .bg(t.solid)
                            .text_size(11.5)
                            .font_medium()
                            .text_color(t.solid_foreground)
                            .cursor_pointer()
                            .hover((s) => s.opacity(0.88))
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
                            .rounded(8)
                            .bg(t.raised)
                            .border(1)
                            .border_color(t.border)
                            .text_size(11.5)
                            .font_medium()
                            .text_color(t.foreground)
                            .cursor_pointer()
                            .hover((s) => s.bg(t.hover))
                            .active((s) => s.opacity(0.76))
                            .on_click((_e, cx) => view.seedStarterTasks(cx))
                            .child(tr(lang, "welcomeStarterBtn")),
                        ),
                    ),
                  )
                  .when(cards.length === 0 && !showWelcome, (el) =>
                    el.child(
                      v_flex()
                        .px(11)
                        .py(12)
                        .gap(8)
                        .rounded(10)
                        .border(1)
                        .border_color(t.border)
                        .bg(t.surface)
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
                      renderCard(view, 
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
                        },
                      ),
                    ),
                  ),
              );
          }),
        ),
    )
    .when(unlinkedAgents.length > 0, (el) =>
      el.child(
        h_flex()
          .h(32)
          .flex_none()
          .px(14)
          .gap(8)
          .items_center()
          .bg(t.chrome)
          .border_t(1)
          .border_color(t.border)
          .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(tr(lang, "otherAgentsLabel")))
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(6)
              .overflow_x_scrollbar()
              .children(
                unlinkedAgents.map((a) => {
                  const st = STATUS_META[a.status];
                  const stColor = st ? (t[st.token] ?? t.dim) : t.dim;
                  return h_flex()
                    .id(`kb-unlinked-${a.address}`)
                    .h(22)
                    .px(8)
                    .gap(5)
                    .flex_none()
                    .items_center()
                    .rounded(6)
                    .bg(t.surface)
                    .border(1)
                    .border_color(a.status === "blocked" ? t.blocked : t.border)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover).border_color(t.accent))
                    .active((s) => s.bg(t.selected).opacity(0.78))
                    .on_click(() => {
                      view.expandDock();
                      run("agent.focus", { terminal: a.address });
                    })
                    .tooltip(`${a.tab_name} · ${a.space_name}`)
                    .child(dot(stColor, 6))
                    .child(div().max_w(160).text_size(11).text_color(t.foreground).truncate().child(a.tab_name))
                    .child(div().max_w(100).text_size(10).text_color(t.dim).truncate().child(a.space_name));
                }),
              ),
          ),
      ),
    )
    .child(
      div()
        .id("kb-batch-bar-shell")
        .w_full()
        .flex_none()
        .overflow_hidden()
        .h(multiActive ? 36 : 0)
        .opacity(multiActive ? 1 : 0)
        .when(smooth, (el) =>
          el
            .spring("height", { response: 200, damping: 1 })
            .spring("opacity", { response: 150, damping: 1 }),
        )
        .when(multiActive, (inner) =>
          inner.child(
            view.batchTagOpen && selectedCount > 0
              ? h_flex()
                  .id("kb-batch-bar")
                  .h(36)
                  .flex_none()
                  .px(14)
                  .gap(6)
                  .items_center()
                  .bg(t.chrome)
                  .border_t(1)
                  .border_color(t.accent)
                  .child(
                    ghostIconBtn(
                      t,
                      "kb-batch-tag-back",
                      "mods/workspace-chrome/chevron-left.svg",
                      tr(lang, "batchTagBackTip"),
                      (_e, cx) => view.closeBatchTagMode(cx, true),
                      { size: 22, iconSize: 12, color: t.muted },
                    ),
                  )
                  .child(
                    div()
                      .text_size(11.5)
                      .font_semibold()
                      .text_color(t.foreground)
                      .flex_none()
                      .child(trCount(lang, selectedCount, "batchSelectedOne", "batchSelected", { n: selectedCount })),
                  )
                  .child(
                    h_flex()
                      .id("kb-batch-tag-input-box")
                      .w(176)
                      .h(24)
                      .px(7)
                      .gap(4)
                      .flex_none()
                      .items_center()
                      .rounded(6)
                      .bg(t.background)
                      .border(1)
                      .border_color(view.batchTagFocused ? t.accent : t.input)
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_key_down((e, cx) => {
                        if (e.key !== "escape") return;
                        view.closeBatchTagMode(cx, true);
                        cx.stop_propagation();
                      })
                      .child(div().text_size(11).font_medium().text_color(t.dim).flex_none().child("#"))
                      .child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .child(Input.new(view.activeBatchTagInput()).h(20).text_size(11).text_color(t.foreground)),
                      ),
                  )
                  .child(
                    cardPillBtn(
                      t,
                      "kb-batch-tag-apply",
                      tr(lang, "batchTagApplyBtn"),
                      batchTagClean ? tr(lang, "batchTagAddTip", { tag: batchTagClean }) : tr(lang, "batchTagBtnTip"),
                      (_e, cx) => view.submitBatchTagInput(cx),
                      { kind: "accent", disabled: !batchTagClean, h: 22, px: 8 },
                    ),
                  )
                  .when(tagCounts.length > 0, (el) =>
                    el
                      .child(div().w(1).h(14).bg(t.border).flex_none())
                      .child(
                        h_flex()
                          .flex_1()
                          .min_w(0)
                          .gap(4)
                          .items_center()
                          .overflow_x_scrollbar()
                          .children(
                            tagCounts.slice(0, 10).map((entry) => {
                              const allHave =
                                selectedTasks.length > 0 &&
                                selectedTasks.every((task) =>
                                  (task.tags ?? []).some((tg) => String(tg).toLowerCase() === entry.key),
                                );
                              return tagPill(t, `kb-batch-quick-tag-${entry.key}`, entry.tag, {
                                active: allHave,
                                removable: allHave,
                                h: 20,
                                px: 6,
                                maxW: 132,
                                textSize: 10,
                                radius: 5,
                                bg: allHave ? t.raised : t.surface,
                                tooltip: tr(lang, allHave ? "batchTagRemoveTip" : "batchTagAddTip", { tag: entry.tag }),
                                onClick: (_e, cx) => {
                                  if (allHave) view.batchRemoveTagSelected(cx, entry.tag);
                                  else view.batchAddTagSelected(cx, entry.tag);
                                },
                              });
                            }),
                          ),
                      ),
                  )
                  .when(tagCounts.length === 0, (el) => el.child(div().flex_1()))
                  .when(showInlineBatchUndo && view.undoStack.length > 0, (el) =>
                    el.child(
                      cardPillBtn(
                        t,
                        "kb-batch-undo",
                        tr(lang, "undoBtn"),
                        `${extLabel} · ${tr(lang, "undoTip")}`,
                        (_e, cx) => view.undoLastChange(cx),
                        { kind: "ghost", h: 22, px: 7 },
                      ),
                    ),
                  )
                  .when(showInlineBatchUndo && view.redoStack.length > 0, (el) =>
                    el.child(
                      cardPillBtn(
                        t,
                        "kb-batch-redo",
                        tr(lang, "redoBtn"),
                        `${extLabel} · ${tr(lang, "redoTip")}`,
                        (_e, cx) => view.redoLastChange(cx),
                        { kind: "ghost", h: 22, px: 7 },
                      ),
                    ),
                  )
                  .child(
                    ghostIconBtn(
                      t,
                      "kb-batch-exit",
                      "mods/workspace-chrome/x.svg",
                      tr(lang, "batchExitTip"),
                      (_e, cx) => view.clearMultiSelection(cx),
                      { size: 22, iconSize: 11 },
                    ),
                  )
              : h_flex()
                  .id("kb-batch-bar")
                  .h(36)
                  .flex_none()
                  .px(14)
                  .gap(batchLayout.gap)
                  .items_center()
                  .bg(t.chrome)
                  .border_t(1)
                  .border_color(t.accent)
                  .child(svg("mods/workspace-chrome/circle-check.svg").size(13).text_color(t.accent).flex_none())
                  .child(
                    div()
                      .text_size(11.5)
                      .font_semibold()
                      .text_color(t.foreground)
                      .flex_none()
                      .child(trCount(lang, selectedCount, "batchSelectedOne", "batchSelected", { n: selectedCount })),
                  )
                  .when(filtered.length > 0, (el) =>
                    el.child(
                      cardPillBtn(
                        t,
                        "kb-batch-select-all",
                        allVisibleSelected
                          ? tr(lang, "batchDeselectAll")
                          : tr(lang, "batchSelectAll", { n: filtered.length }),
                        allVisibleSelected
                          ? tr(lang, "batchDeselectAll")
                          : tr(lang, "batchSelectAll", { n: filtered.length }),
                        (_e, cx) => view.selectAllVisible(cx, filtered),
                        { kind: "ghost", h: 22, px: batchLayout.compactLabels ? 6 : 7 },
                      ),
                    ),
                  )
                  .child(div().w(1).h(14).bg(t.border).flex_none())
                  .child(
                    h_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(batchLayout.gap)
                      .items_center()
                      .overflow_x_scrollbar()
                      .when(!batchLayout.hideGroupLabels, (el) =>
                        el.child(div().text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "batchMoveLabel"))),
                      )
                      .children(
                        COLUMNS.map((col) => {
                          const canMoveAny =
                            selectedCount > 0 && activeSelectedIds.some((id) => byId.get(id)?.column !== col.key);
                          return cardPillBtn(
                            t,
                            `kb-batch-move-${col.key}`,
                            tr(lang, batchColumnKeys[col.key]),
                            tr(lang, "moveTo", { col: tr(lang, col.labelKey) }),
                            (_e, cx) => view.batchMoveSelected(cx, col.key),
                            { kind: "ghost", disabled: !canMoveAny, h: 22, px: batchLayout.compactLabels ? 6 : 7 },
                          );
                        }),
                      )
                      .child(div().w(1).h(14).bg(t.border).flex_none())
                      .when(!batchLayout.hideGroupLabels, (el) =>
                        el.child(div().text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "batchPriorityLabel"))),
                      )
                      .children(
                        PRIORITIES.map((pr) => {
                          const canSetAny =
                            selectedCount > 0 && activeSelectedIds.some((id) => byId.get(id)?.priority !== pr.key);
                          const kind = pr.key === "high" ? "blocked" : pr.key === "medium" ? "warn" : "ghost";
                          return cardPillBtn(
                            t,
                            `kb-batch-prio-${pr.key}`,
                            tr(lang, pr.shortKey),
                            tr(lang, "batchSetPriorityTip", { prio: tr(lang, pr.labelKey) }),
                            (_e, cx) => view.batchSetPrioritySelected(cx, pr.key),
                            { kind, disabled: !canSetAny, h: 22, px: 7 },
                          );
                        }),
                      )
                      .child(div().w(1).h(14).bg(t.border).flex_none())
                      .child(
                        cardPillBtn(
                          t,
                          "kb-batch-tag-open",
                          h_flex()
                            .gap(3)
                            .items_center()
                            .child(div().text_color(selectedCount > 0 ? t.accent : t.dim).child("#"))
                            .when(!batchLayout.compactLabels, (el) => el.child(tr(lang, "batchTagBtn"))),
                          tr(lang, "batchTagBtnTip"),
                          (_e, cx) => view.openBatchTagMode(cx),
                          { kind: "ghost", disabled: selectedCount === 0, h: 22, px: 7 },
                        ),
                      ),
                  )
                  .child(
                    cardPillBtn(
                      t,
                      "kb-batch-archive",
                      h_flex()
                        .gap(4)
                        .items_center()
                        .child(svg("mods/workspace-chrome/archive.svg").size(11).flex_none())
                        .when(!batchLayout.compactLabels, (el) => el.child(tr(lang, "batchArchiveBtn"))),
                      tr(lang, "batchArchiveTip"),
                      (_e, cx) => view.batchArchiveSelected(cx),
                      { kind: "accent", disabled: selectedCount === 0, h: 22, px: batchLayout.compactLabels ? 7 : 8 },
                    ),
                  )
                  .child(
                    cardPillBtn(
                      t,
                      "kb-batch-delete",
                      view.confirmBatchDelete
                        ? trCount(lang, selectedCount, "batchConfirmDeleteOne", "batchConfirmDelete", { n: selectedCount })
                        : tr(lang, "batchDeleteBtn"),
                      tr(lang, "batchDeleteTip"),
                      (_e, cx) => view.batchDeleteSelected(cx),
                      {
                        kind: view.confirmBatchDelete ? "blocked" : "warn",
                        disabled: selectedCount === 0,
                        h: 22,
                        px: batchLayout.compactLabels ? 7 : 8,
                      },
                    ),
                  )
                  .when(showInlineBatchUndo && view.undoStack.length > 0, (el) =>
                    el.child(
                      cardPillBtn(
                        t,
                        "kb-batch-undo",
                        tr(lang, "undoBtn"),
                        `${extLabel} · ${tr(lang, "undoTip")}`,
                        (_e, cx) => view.undoLastChange(cx),
                        { kind: "ghost", h: 22, px: 7 },
                      ),
                    ),
                  )
                  .when(showInlineBatchUndo && view.redoStack.length > 0, (el) =>
                    el.child(
                      cardPillBtn(
                        t,
                        "kb-batch-redo",
                        tr(lang, "redoBtn"),
                        `${extLabel} · ${tr(lang, "redoTip")}`,
                        (_e, cx) => view.redoLastChange(cx),
                        { kind: "ghost", h: 22, px: 7 },
                      ),
                    ),
                  )
                  .child(
                    ghostIconBtn(
                      t,
                      "kb-batch-exit",
                      "mods/workspace-chrome/x.svg",
                      tr(lang, "batchExitTip"),
                      (_e, cx) => view.clearMultiSelection(cx),
                      { size: 22, iconSize: 11 },
                    ),
                  ),
          ),
        ),
    )
    .child(
      (() => {
        const starterCount = allTasks.filter((task) => task?.starter === true).length;
        const showStarterStrip = starterCount > 0 && !view.starterStripDismissed && !multiActive;
        return div()
          .id("kb-starter-strip-shell")
          .w_full()
          .flex_none()
          .overflow_hidden()
          .h(showStarterStrip ? 32 : 0)
          .opacity(showStarterStrip ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 220, damping: 1 })
              .spring("opacity", { response: 160, damping: 1 }),
          )
          .when(showStarterStrip, (inner) =>
            inner.child(
              h_flex()
                .id("kb-starter-strip")
                .h(32)
                .flex_none()
                .px(14)
                .gap(8)
                .items_center()
                .bg(t.chrome)
                .border_t(1)
                .border_color(t.border)
                .child(dot(t.dim, 6))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_size(11)
                    .text_color(t.muted)
                    .truncate()
                    .child(trCount(lang, starterCount, "starterBannerLabelOne", "starterBannerLabel", { n: starterCount })),
                )
                .child(
                  cardPillBtn(
                    t,
                    "kb-clear-starter",
                    tr(lang, "clearStarterBtn"),
                    tr(lang, "clearStarterTip"),
                    (_e, cx) => view.clearStarterSamples(cx),
                    { h: 20, px: 8 },
                  ),
                )
                .child(
                  ghostIconBtn(
                    t,
                    "kb-starter-strip-dismiss",
                    "mods/workspace-chrome/x.svg",
                    tr(lang, "dismissTip"),
                    (_e, cx) => {
                      view.starterStripDismissed = true;
                      cx.notify();
                    },
                    { size: 22, iconSize: 11 },
                  ),
                ),
            ),
          );
      })(),
    )
    .child(
      div()
        .id("kb-external-notice-shell")
        .w_full()
        .flex_none()
        .overflow_hidden()
        .h(showStandaloneUndoBanner ? 32 : 0)
        .opacity(showStandaloneUndoBanner ? 1 : 0)
        .when(smooth, (el) =>
          el
            .spring("height", { response: 220, damping: 1 })
            .spring("opacity", { response: 160, damping: 1 }),
        )
        .when(showStandaloneUndoBanner, (inner) =>
          inner.child(
            h_flex()
              .id("kb-external-notice")
              .h(32)
              .flex_none()
              .px(14)
              .gap(8)
              .items_center()
              .bg(t.chrome)
              .border_t(1)
              .border_color(t.border)
              .child(dot(t.accent, 6))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(11)
                  .text_color(t.muted)
                  .truncate()
                  .child(extLabel),
              )
              .when(view.undoStack.length > 0, (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    "kb-external-undo",
                    tr(lang, "undoBtn"),
                    tr(lang, "undoTip"),
                    (_e, cx) => view.undoLastChange(cx),
                    { kind: "accent", h: 20, px: 8 },
                  ),
                ),
              )
              .when(view.redoStack.length > 0, (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    "kb-external-redo",
                    tr(lang, "redoBtn"),
                    tr(lang, "redoTip"),
                    (_e, cx) => view.redoLastChange(cx),
                    { h: 20, px: 8 },
                  ),
                ),
              )
              .child(
                ghostIconBtn(
                  t,
                  "kb-external-dismiss",
                  "mods/workspace-chrome/x.svg",
                  tr(lang, "dismissTip"),
                  (_e, cx) => view.dismissUndoBanner(cx),
                  { size: 22, iconSize: 11 },
                ),
              ),
          ),
        ),
    );
}
