import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, setShared } from "herdr";
import { tr } from "./i18n.js";
import { COLUMNS, PRIORITIES, unmetDepsOf, formatElapsedAge, resolveLiveElapsedSince, summarizeSubtasks } from "./store.js";
import { truncateGraphemes } from "./layout-math.js";
import {
  TAG_KEY,
  STATUS_META,
  dot,
  breathingDot,
  getLang,
  readLayoutOptions,
  isSmoothMotion,
  executorLabel,
  machineChip,
  closeLinkedTerminal,
  ghostIconBtn,
  cardPillBtn,
  tagPill,
  surfaceOf,
  withAlpha,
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
  {
    multiActive = false,
    isChecked = false,
    colCards = [],
    activeTagKey = "",
    lang = getLang(),
    smooth = isSmoothMotion(),
    showBlockedPreview = readLayoutOptions().blocked_preview !== "off",
  } = {},
) {
  const m = surfaceOf(t);
  const colIdx = COLUMNS.findIndex((c) => c.key === task.column);
  const prio = PRIORITIES.find((p) => p.key === task.priority) ?? PRIORITIES[1];
  const prioColor = t[prio.token] ?? t.dim;
  const unmet = unmetDepsOf(task, byId);
  const stMeta = live?.status ? STATUS_META[live.status] : null;
  const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.accent;
  const isFocused = Boolean(live && (live.focused || (live.address && live.address === activeAddr)));
  const isSelected = view.selectedTaskId === task.id;
  const cardHighlighted = isChecked || isSelected || isFocused;
  const isDoneCol = task.column === "done";
  const tags = Array.isArray(task.tags) ? task.tags : [];
  const subSummary = summarizeSubtasks(task.subtasks);
  const maxVisibleTags = compact ? 2 : 3;
  const isDragging =
    view.dragTaskId === task.id &&
    (view.dragOverCol !== task.column || (view.dragOverTaskId && view.dragOverTaskId !== task.id));
  const isInsertBefore = Boolean(view.dragTaskId && view.dragTaskId !== task.id && view.dragOverTaskId === task.id);

  const fullExecName = executorLabel(task.role, view.executors, lang);
  const execName = truncateGraphemes(fullExecName, 14);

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
  const elapsedLabel = elapsedSince === null ? "" : formatElapsedAge(elapsedSince, Date.now(), lang);
  const machineName = spaceById?.get(task.spaceId)?.machine ?? "";
  const canPeek = !isDoneCol && live?.status === "blocked" && Boolean(live.address);
  const whisper = canPeek && showBlockedPreview ? view.readCachedTail(live) : "";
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
        .rounded(12)
        .px(compact ? 10 : 12)
        .py(compact ? 7.5 : 10.5)
        .gap(compact ? 4 : 7)
        .bg(
          isChecked
            ? m.cardCheckedBg
            : live?.status === "blocked"
              ? m.cardBlockedBg
              : isFocused || isSelected
                ? m.cardSelectedBg
                : m.cardBg,
        )
        .border(1)
        .border_color(
          live?.status === "blocked"
            ? m.dangerFocusRing
            : isChecked || isFocused
              ? m.accentFocusRing
              : isSelected
                ? multiActive
                  ? m.hairlineStrong
                  : m.accentFocusRing
                : m.hairline,
        )
        .when(multiActive, (el) => el.cursor_pointer())
        .when(!multiActive, (el) => el.cursor_grab())
        .when(smooth, (el) => el.spring("opacity", { response: 160, damping: 1 }))
        .when(view.dragTaskId === task.id, (el) => el.cursor_grabbing())
        .when(isDragging, (el) => el.opacity(0.42))
        .when(!cardHighlighted, (el) => el.shadow_2xs())
        .when(cardHighlighted, (el) => el.shadow_sm())
        .hover((s) =>
          s
            .border_color(
              live?.status === "blocked"
                ? m.dangerFocusRing
                : isChecked || isFocused || (isSelected && !multiActive)
                  ? m.accentFocusRing
                  : isSelected && multiActive
                    ? m.hairlineStrong
                    : m.hairlineHover,
            )
            .bg(
              isChecked
                ? m.cardCheckedBg
                : live?.status === "blocked"
                  ? m.cardBlockedHoverBg
                  : isSelected || isFocused
                    ? m.cardSelectedBg
                    : m.cardHoverBg,
            ),
        )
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
          if (view.selectedTaskId !== task.id) {
            view.selectedTaskId = task.id;
            cx.notify();
          }
          view.openCardMenu(task, live, unmet, isChecked);
        })
        .on_mouse_move((e, cx) => {
          view.promoteArmedDrag(e, cx);
          if (!view.dragTaskId) return;
          if (e.pressed_button !== "left") return;
          cx.stop_propagation();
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
                  .rounded(5)
                  .flex_none()
                  .items_center()
                  .justify_center()
                  .bg(isChecked ? t.accent : m.wellBg)
                  .when(!isChecked, (box) =>
                    box
                      .border(1)
                      .border_color(isSelected ? m.accentFocusRing : m.hairlineStrong)
                      .hover((s) => s.border_color(m.accentFocusRing)),
                  )
                  .active((s) => s.opacity(0.75))
                  .when(isChecked, (box) =>
                    box.child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.solid_foreground)),
                  ),
              ),
            )
            .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(task.id))
            .child(
              div()
                .px(6.5)
                .py(1.5)
                .rounded(6)
                .bg(m.chipBg)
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
                  .child(
                    div()
                      .min_w(0)
                      .text_size(10.5)
                      .font_medium()
                      .text_color(statusBadgeColor)
                      .truncate()
                      .when(statusLabel.length > 14, (s) => s.tooltip(statusLabel))
                      .child(statusLabel),
                  )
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
                .when(task.title.length > 22, (el) => el.tooltip(task.title))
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
                    radius: 5.5,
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
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(10.5)
                  .text_color(t.blocked)
                  .truncate()
                  .when(blockedText.length > 26, (tip) => tip.tooltip(blockedText))
                  .child(blockedText),
              ),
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
                      .when(task.description.length > 36, (tip) => tip.tooltip(task.description))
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
              .px(8)
              .py(5)
              .rounded(8)
              .bg(m.wellBg)
              .border(1)
              .border_color(m.hairlineFaint)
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
                .opacity(isSelected ? 1 : 0.78)
                .hover((s) => s.opacity(1))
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
            .when(subSummary.total > 0, (el) =>
              el.child(
                h_flex()
                  .id(`kb-subtasks-${task.id}`)
                  .h(compact ? 18 : 20)
                  .px(6)
                  .gap(3.5)
                  .flex_none()
                  .items_center()
                  .rounded(6)
                  .bg(subSummary.allDone ? withAlpha(t.done, m.isDark ? 0.16 : 0.11, m.chipBg) : m.chipBg)
                  .when(subSummary.allDone, (badge) =>
                    badge.border(1).border_color(withAlpha(t.done, m.isDark ? 0.34 : 0.26, t.done)),
                  )
                  .text_size(compact ? 9.5 : 10)
                  .font_medium()
                  .text_color(subSummary.allDone ? t.done : t.muted)
                  .cursor_pointer()
                  .hover((s) =>
                    s.bg(
                      subSummary.allDone
                        ? withAlpha(t.done, m.isDark ? 0.22 : 0.16, m.chipHover)
                        : m.chipHover,
                    ),
                  )
                  .active((s) => s.opacity(0.76))
                  .tooltip(tr(lang, "cardSubtasksTip", { done: subSummary.done, total: subSummary.total }))
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    view.openQuickLook?.(task);
                  })
                  .child(
                    svg("mods/workspace-chrome/circle-check.svg")
                      .size(compact ? 9.5 : 10.5)
                      .text_color(subSummary.allDone ? t.done : t.dim)
                      .flex_none(),
                  )
                  .child(`${subSummary.done}/${subSummary.total}`),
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
