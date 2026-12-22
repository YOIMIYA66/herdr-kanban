import { div, svg } from "gpui-kit";
import { h_flex, Input } from "gpui-base";
import { run, setShared } from "herdr";
import { tr, trCount } from "./i18n.js";
import { COLUMNS, PRIORITIES } from "./store.js";
import {
  SCOPE_KEY,
  PRIO_KEY,
  TAG_KEY,
  QUERY_KEY,
  STATUS_META,
  dot,
  breathingDot,
  ghostIconBtn,
  cardPillBtn,
  tagPill,
  renderHorizontalSpringStrip,
  surfaceOf,
} from "./ui.js";

export function renderBoardTopBars(
  view,
  t,
  {
    lang,
    zoom = 1,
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
  },
) {
  const m = surfaceOf(t);
  const tagBarShell = div()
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
          .border_color(m.divider)
          .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(tr(lang, "tagBarLabel")))
          .child(
            renderHorizontalSpringStrip(view, t, view.tagBarScroll, {
              idPrefix: "kb-tag-bar-list",
              zoom,
              smooth,
              height: 24,
              gap: 5,
              children: [
                h_flex()
                  .id("kb-tag-filter-all")
                  .h(20)
                  .px(7.5)
                  .flex_none()
                  .items_center()
                  .rounded(6)
                  .bg(!activeTagKey ? m.accentTint : m.chipBg)
                  .when(!activeTagKey, (el) => el.border(1).border_color(m.accentRim))
                  .text_size(10.5)
                  .font_medium()
                  .text_color(!activeTagKey ? t.accent : t.muted)
                  .cursor_pointer()
                  .hover((s) => s.bg(!activeTagKey ? m.accentTintHover : m.chipHover).text_color(!activeTagKey ? t.accent : t.foreground))
                  .active((s) => s.opacity(0.76))
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => {
                    setShared(TAG_KEY, "");
                    cx.notify();
                  })
                  .child(tr(lang, "tagAll")),
                ...(hasOrphanActiveTag
                  ? [
                      tagPill(t, `kb-tag-filter-${activeTagKey}`, tagFilter, {
                        active: true,
                        removable: true,
                        count: 0,
                        h: 20,
                        px: 7,
                        maxW: 156,
                        textSize: 10.5,
                        radius: 6,
                        tooltip: tr(lang, "tagFilterTip", { tag: tagFilter }),
                        onClick: (_e, cx) => {
                          setShared(TAG_KEY, "");
                          cx.notify();
                        },
                      }),
                    ]
                  : []),
                ...tagCounts.map((entry) => {
                  const active = entry.key === activeTagKey;
                  return tagPill(t, `kb-tag-filter-${entry.key}`, entry.tag, {
                    active,
                    removable: active,
                    count: entry.count,
                    h: 20,
                    px: 7,
                    maxW: 156,
                    textSize: 10.5,
                    radius: 6,
                    tooltip: tr(lang, "tagFilterTip", { tag: entry.tag }),
                    onClick: (_e, cx) => {
                      setShared(TAG_KEY, active ? "" : entry.tag);
                      cx.notify();
                    },
                  });
                }),
              ],
            }),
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
              "kb-tagbar-export-md",
              "mods/workspace-chrome/file-text.svg",
              tr(lang, "exportMdTip"),
              (_e, cx) => view.exportCurrentBoardMarkdown?.(cx, { tasks: filtered }),
              { size: 22, iconSize: 12, color: t.dim },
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
    );

  const filterStripShell = div()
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
          .border_color(m.divider)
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
                .px(6.5)
                .gap(4)
                .items_center()
                .rounded(6)
                .bg(m.chipBg)
                .max_w(168)
                .text_size(10.5)
                .text_color(t.foreground)
                .cursor_pointer()
                .flex_none()
                .tooltip(activeSpace.name)
                .hover((s) => s.bg(m.chipHover))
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
                .px(6.5)
                .gap(4)
                .items_center()
                .rounded(6)
                .bg(m.chipBg)
                .text_size(10.5)
                .text_color(t[prioMeta.token] ?? t.foreground)
                .cursor_pointer()
                .flex_none()
                .hover((s) => s.bg(m.chipHover))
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
                px: 6.5,
                maxW: 164,
                textSize: 10.5,
                radius: 6,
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
                .px(6.5)
                .gap(4)
                .items_center()
                .rounded(6)
                .bg(m.chipBg)
                .max_w(188)
                .text_size(10.5)
                .text_color(t.foreground)
                .cursor_pointer()
                .tooltip(trimmedQuery)
                .hover((s) => s.bg(m.chipHover))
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
            ghostIconBtn(
              t,
              "kb-filter-export-md",
              "mods/workspace-chrome/file-text.svg",
              tr(lang, "exportMdTip"),
              (_e, cx) => view.exportCurrentBoardMarkdown?.(cx, { tasks: filtered }),
              { size: 22, iconSize: 12, color: t.dim },
            ),
          )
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
    );

  return [tagBarShell, filterStripShell];
}

export function renderBoardBottomBars(
  view,
  t,
  {
    lang,
    zoom = 1,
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
  },
) {
  const m = surfaceOf(t);
  const children = [];

  if (unlinkedAgents.length > 0) {
    children.push(
      h_flex()
        .h(32)
        .flex_none()
        .px(14)
        .gap(8)
        .items_center()
        .bg(t.chrome)
        .border_t(1)
        .border_color(m.divider)
        .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(tr(lang, "otherAgentsLabel")))
        .child(
          renderHorizontalSpringStrip(view, t, view.unlinkedAgentsScroll, {
            idPrefix: "kb-unlinked-agents",
            zoom,
            smooth,
            height: 24,
            gap: 6,
            children: unlinkedAgents.map((a) => {
              const st = STATUS_META[a.status];
              const stColor = st ? (t[st.token] ?? t.dim) : t.dim;
              const isBlocked = a.status === "blocked";
              return h_flex()
                .id(`kb-unlinked-${a.address}`)
                .h(22)
                .px(8.5)
                .gap(5)
                .flex_none()
                .items_center()
                .rounded(7)
                .bg(isBlocked ? m.dangerTint : m.controlBg)
                .when(isBlocked, (el) => el.border(1).border_color(m.dangerRim))
                .cursor_pointer()
                .hover((s) => s.bg(isBlocked ? m.dangerTintHover : m.controlHover))
                .active((s) => s.opacity(0.76))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => {
                  view.expandDock();
                  run("agent.focus", { terminal: a.address });
                })
                .tooltip(`${a.tab_name} · ${a.space_name}`)
                .child(isBlocked ? breathingDot(t.blocked, 6, smooth) : dot(stColor, 6))
                .child(div().max_w(160).text_size(11).text_color(t.foreground).truncate().child(a.tab_name))
                .child(div().max_w(100).text_size(10).text_color(t.dim).truncate().child(a.space_name));
            }),
          }),
        ),
    );
  }

  children.push(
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
                .bg(m.batchBarBg)
                .border_t(1)
                .border_color(m.batchBarBorder)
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
                    .w(184)
                    .h(26)
                    .px(8)
                    .gap(4)
                    .flex_none()
                    .items_center()
                    .rounded(7)
                    .bg(m.wellBg)
                    .border(1)
                    .border_color(view.batchTagFocused ? m.accentFocusRing : m.inputBorder)
                    .cursor_text()
                    .on_mouse_down("left", (_e, cx) => {
                      cx.stop_propagation();
                      if (!view.batchTagFocused) view.activeBatchTagInput()?.focus?.();
                    })
                    .on_key_down((e, cx) => {
                      if (String(e.key ?? "").toLowerCase() !== "escape") return;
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
                    .child(div().w(1).h(14).bg(m.divider).flex_none())
                    .child(
                      renderHorizontalSpringStrip(view, t, view.batchTagScroll, {
                        idPrefix: "kb-batch-quick-tags",
                        zoom,
                        smooth,
                        height: 24,
                        gap: 4,
                        children: tagCounts.slice(0, 10).map((entry) => {
                          const allHave =
                            selectedTasks.length > 0 &&
                            selectedTasks.every((task) =>
                              (task.tags ?? []).some((tg) => String(tg).toLowerCase() === entry.key),
                            );
                          return tagPill(t, `kb-batch-quick-tag-${entry.key}`, entry.tag, {
                            active: allHave,
                            removable: allHave,
                            h: 20,
                            px: 6.5,
                            maxW: 132,
                            textSize: 10,
                            radius: 6,
                            tooltip: tr(lang, allHave ? "batchTagRemoveTip" : "batchTagAddTip", { tag: entry.tag }),
                            onClick: (_e, cx) => {
                              if (allHave) view.batchRemoveTagSelected(cx, entry.tag);
                              else view.batchAddTagSelected(cx, entry.tag);
                            },
                          });
                        }),
                      }),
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
                .bg(m.batchBarBg)
                .border_t(1)
                .border_color(m.batchBarBorder)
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
                      { kind: "ghost", h: 22, px: batchLayout.compactLabels ? 6 : 7.5 },
                    ),
                  ),
                )
                .child(div().w(1).h(14).bg(m.divider).flex_none())
                .child(
                  renderHorizontalSpringStrip(view, t, view.batchActionsScroll, {
                    idPrefix: "kb-batch-actions",
                    zoom,
                    smooth,
                    height: 24,
                    gap: batchLayout.gap,
                    children: [
                      ...(!batchLayout.hideGroupLabels
                        ? [div().text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "batchMoveLabel"))]
                        : []),
                      ...COLUMNS.map((col) => {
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
                      div().w(1).h(14).bg(m.divider).flex_none(),
                      ...(!batchLayout.hideGroupLabels
                        ? [div().text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "batchPriorityLabel"))]
                        : []),
                      ...PRIORITIES.map((pr) => {
                        const canSetAny =
                          selectedCount > 0 && activeSelectedIds.some((id) => byId.get(id)?.priority !== pr.key);
                        const kind = pr.key === "high" ? "danger" : pr.key === "medium" ? "warn" : "ghost";
                        return cardPillBtn(
                          t,
                          `kb-batch-prio-${pr.key}`,
                          tr(lang, pr.shortKey),
                          tr(lang, "batchSetPriorityTip", { prio: tr(lang, pr.labelKey) }),
                          (_e, cx) => view.batchSetPrioritySelected(cx, pr.key),
                          { kind, disabled: !canSetAny, h: 22, px: 7.5 },
                        );
                      }),
                      div().w(1).h(14).bg(m.divider).flex_none(),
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
                        { kind: "ghost", disabled: selectedCount === 0, h: 22, px: 7.5 },
                      ),
                      cardPillBtn(
                        t,
                        "kb-batch-export-md",
                        h_flex()
                          .gap(4)
                          .items_center()
                          .child(svg("mods/workspace-chrome/file-text.svg").size(11).flex_none())
                          .when(!batchLayout.compactLabels, (el) => el.child(tr(lang, "exportMdBtn"))),
                        tr(lang, "exportMdTip"),
                        (_e, cx) => view.exportCurrentBoardMarkdown?.(cx, { tasks: selectedTasks }),
                        { kind: "ghost", disabled: selectedCount === 0, h: 22, px: 7.5 },
                      ),
                    ],
                  }),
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
                    { kind: "accent", disabled: selectedCount === 0, h: 22, px: batchLayout.compactLabels ? 7.5 : 8.5 },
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
                      kind: view.confirmBatchDelete ? "dangerSolid" : "danger",
                      disabled: selectedCount === 0,
                      h: 22,
                      px: batchLayout.compactLabels ? 7.5 : 8.5,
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
  );

  const starterCount = allTasks.filter((task) => task?.starter === true).length;
  const showStarterStrip = starterCount > 0 && !view.starterStripDismissed && !multiActive;
  children.push(
    div()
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
            .border_color(m.divider)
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
      ),
  );

  children.push(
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
            .border_color(m.divider)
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

  return children;
}
