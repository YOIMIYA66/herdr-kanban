import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea } from "gpui-base";
import { agents, spaces, panes, terminals, props, closeOverlay, pickFiles } from "herdr";
import { tr } from "./i18n.js";
import { COLUMNS, PRIORITIES, MAX_TASK_TAGS, orderEligibleDependencies, truncateGraphemes, AI_PLAN_MODES, normalizeAiPlanMode, collectTagCounts, toggleTagInList } from "./store.js";
import { getLang, executorLabel, matchLiveTask, segmented, cardPillBtn, tagPill, sheetSectionLabel, sheetTextField, sheetEscBtn, sheetPill, sheetFooterBtn, scrollableSection, surfaceOf } from "./ui.js";

export function renderEditor(view, t, cx) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const allSpaces = spaces();
  const installedAgents = view.executors.filter((a) => a.installed);
  const selectedAgent = view.executors.find((a) => a.key === view.roleValue);
  const eligibleDeps = orderEligibleDependencies(view.allTasks, view.editingId, view.dependsOn);
  const activeTags = Array.isArray(view.tagsList) ? view.tagsList : [];
  const selectedTagKeys = new Set(activeTags.map((tag) => String(tag).toLowerCase()));
  const suggestedTags = collectTagCounts(view.allTasks)
    .filter((entry) => !selectedTagKeys.has(entry.key))
    .slice(0, 10);
  const atTagLimit = activeTags.length >= MAX_TASK_TAGS;

  const sectionLabel = (text, hint = "", opts = {}) => sheetSectionLabel(t, text, hint, opts);
  const pill = (id, label, active, onClick, activeColor = null, opts = {}) =>
    sheetPill(t, id, label, active, onClick, activeColor, opts);
  const footerBtn = (id, label, kind, onClick, tooltipText = "") =>
    sheetFooterBtn(t, id, label, kind, onClick, tooltipText);
  const colSegW = {
    en: { todo: 52, in_progress: 82, in_review: 74, done: 52 },
    zh: { todo: 50, in_progress: 60, in_review: 60, done: 60 },
  }[lang === "zh" ? "zh" : "en"];
  const prioSegW = lang === "zh" ? { high: 48, medium: 48, low: 48 } : { high: 56, medium: 70, low: 52 };

  const executorHint =
    view.roleValue === "shell"
      ? tr(lang, "shellHint")
      : selectedAgent?.installed
        ? tr(lang, "agentHint")
        : tr(lang, "agentMissingHint");

  return v_flex()
    .id("kanban-editor")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
      } else if ((e.modifiers?.control || e.modifiers?.platform) && key === "enter") {
        view.saveEditor(cx);
        cx.stop_propagation();
      }
    })
    .on_drop((e, cx) => view.attachPathsToEditor(e?.paths ?? [], cx))
    .size_full()
    .p(20)
    .bg(m.popoverBg)
    .text_color(t.foreground)
    .child(
      h_flex()
        .flex_none()
        .items_center()
        .pb(8)
        .child(
          div()
            .flex_1()
            .text_size(15.5)
            .font_semibold()
            .child(view.editingId ? tr(lang, "editorEditTitle", { id: view.editingId }) : tr(lang, "editorNewTitle")),
        )
        .child(sheetEscBtn(t, "ed-esc", () => closeOverlay(p.overlay))),
    )
    .child(
      scrollableSection(
        "kb-editor-scroll",
        v_flex()
          .pb(10)
          .child(sectionLabel(tr(lang, "fieldTitle"), "", { first: true }))
        .child(
          sheetTextField(t, "ed-title-field", view.titleInput, {
            focused: view.titleFocused,
            h: 40,
            textSize: 13,
          }),
        )
        .child(
          h_flex()
            .flex_none()
            .pt(14)
            .pb(6)
            .gap(8)
            .items_center()
            .justify_between()
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .gap(8)
                .items_center()
                .child(div().flex_none().text_size(11.5).font_medium().text_color(t.muted).child(tr(lang, "fieldPrompt")))
                .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(tr(lang, "fieldPromptHint"))),
            )
            .child(
              cardPillBtn(
                t,
                "ed-attach-files",
                h_flex()
                  .gap(4)
                  .items_center()
                  .child(svg("mods/workspace-chrome/file-text.svg").size(11).flex_none())
                  .child(tr(lang, "attachFilesBtn")),
                `${tr(lang, "attachFilesPrompt")} · ${tr(lang, "editorDropHint")}`,
                (_e, cx) => {
                  if (view.pickingFiles) return;
                  view.pickingFiles = true;
                  const prompt = tr(lang, "attachFilesPrompt");
                  cx.spawn(async (cx) => {
                    try {
                      const paths = await pickFiles({ prompt, multiple: true });
                      if (!view.disposed) view.attachPathsToEditor(paths, cx);
                    } catch {
                    } finally {
                      view.pickingFiles = false;
                    }
                  });
                },
                { h: 22, px: 8 },
              ),
            ),
        )
        .child(
          Textarea.new(view.descInput)
            .flex_none()
            .w_full()
            .h(84)
            .px(12)
            .py(10)
            .rounded(10)
            .border(1)
            .border_color(view.descFocused ? m.accentFocusRing : m.inputBorder)
            .bg(m.wellBg)
            .text_size(12.5)
            .text_color(t.foreground),
        )
        .when(Boolean(view.editingId), (el) =>
          el
            .child(sectionLabel(tr(lang, "fieldColumn")))
            .child(
              h_flex()
                .flex_none()
                .child(
                  segmented(
                    t,
                    "ed-seg-col",
                    COLUMNS.map((c) => ({
                      id: `ed-col-${c.key}`,
                      label: tr(lang, c.labelKey),
                      w: colSegW[c.key] ?? 64,
                      active: view.colValue === c.key,
                      color: c.key === "todo" ? t.foreground : t[c.token],
                      onClick: (_e, cx) => {
                        view.colValue = c.key;
                        view.error = "";
                        cx.notify();
                      },
                    })),
                  ),
                ),
            ),
        )
        .child(sectionLabel(tr(lang, "fieldPriority")))
        .child(
          h_flex()
            .flex_none()
            .child(
              segmented(
                t,
                "ed-seg-prio",
                PRIORITIES.map((pr) => ({
                  id: `ed-prio-${pr.key}`,
                  label: tr(lang, pr.labelKey),
                  w: prioSegW[pr.key] ?? 56,
                  active: view.prioValue === pr.key,
                  color: t[pr.token],
                  onClick: (_e, cx) => {
                    view.prioValue = pr.key;
                    cx.notify();
                  },
                })),
              ),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .pt(14)
            .pb(6)
            .gap(8)
            .items_center()
            .justify_between()
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .gap(8)
                .items_center()
                .child(div().flex_none().text_size(11.5).font_medium().text_color(t.muted).child(tr(lang, "fieldTags")))
                .child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(tr(lang, "fieldTagsHint"))),
            )
            .child(
              div()
                .id("ed-tags-count")
                .px(6.5)
                .py(1)
                .rounded(6)
                .bg(atTagLimit ? m.warnTint : activeTags.length > 0 ? m.accentTint : m.chipBg)
                .when(atTagLimit || activeTags.length > 0, (el) =>
                  el.border(1).border_color(atTagLimit ? m.warnRim : m.accentRim),
                )
                .text_size(10)
                .font_medium()
                .text_color(atTagLimit ? t.working : activeTags.length > 0 ? t.accent : t.dim)
                .flex_none()
                .child(tr(lang, "tagCountBadge", { n: activeTags.length, max: MAX_TASK_TAGS })),
            ),
        )
        .child(
          sheetTextField(t, "ed-tags-field", view.tagsInput, {
            focused: view.tagsFocused,
            h: 38,
            textSize: 12.5,
          }),
        )
        .when(activeTags.length > 0, (el) =>
          el.child(
            h_flex()
              .id("ed-active-tags")
              .flex_none()
              .pt(7)
              .gap(5)
              .flex_wrap()
              .children(
                activeTags.map((tag) =>
                  tagPill(t, `ed-active-tag-${tag.toLowerCase()}`, tag, {
                    active: true,
                    removable: true,
                    h: 22,
                    px: 7,
                    maxW: 164,
                    textSize: 11,
                    radius: 6,
                    tooltip: tr(lang, "editorTagRemoveTip", { tag }),
                    onClick: (_e, cx) => {
                      view.tagsList = toggleTagInList(view.tagsList ?? [], tag);
                      view.tagsText = view.tagsList.join(", ");
                      view.tagsInput?.set_value(view.tagsText);
                      cx.notify();
                    },
                  }),
                ),
              ),
          ),
        )
        .when(suggestedTags.length > 0, (el) =>
          el.child(
            h_flex()
              .flex_none()
              .pt(7)
              .gap(5)
              .items_center()
              .flex_wrap()
              .child(
                div()
                  .text_size(10)
                  .text_color(t.dim)
                  .pr(2)
                  .flex_none()
                  .child(tr(lang, "editorTagSuggestLabel")),
              )
              .children(
                suggestedTags.map((entry) =>
                  tagPill(t, `ed-tag-${entry.key}`, entry.tag, {
                    active: false,
                    disabled: atTagLimit,
                    count: entry.count,
                    h: 22,
                    px: 7,
                    maxW: 156,
                    textSize: 10.5,
                    radius: 6,
                    tooltip: `#${entry.tag} (${entry.count})`,
                    onClick: (_e, cx) => {
                      if (atTagLimit) return;
                      view.tagsList = toggleTagInList(view.tagsList ?? [], entry.tag);
                      view.tagsText = view.tagsList.join(", ");
                      view.tagsInput?.set_value(view.tagsText);
                      cx.notify();
                    },
                  }),
                ),
              ),
          ),
        )
        .child(sectionLabel(tr(lang, "fieldExecutor"), executorHint))
        .child(
          h_flex()
            .flex_none()
            .gap(6)
            .flex_wrap()
            .children(
              installedAgents.map((a) =>
                pill(`ed-exec-${a.key}`, a.name, view.roleValue === a.key, (_e, cx) => {
                  view.roleValue = a.key;
                  cx.notify();
                }),
              ),
            )
            .child(
              pill("ed-exec-shell", tr(lang, "shellName"), view.roleValue === "shell", (_e, cx) => {
                view.roleValue = "shell";
                cx.notify();
              }),
            )
            .when(
              Boolean(view.roleValue && view.roleValue !== "shell" && !installedAgents.some((a) => a.key === view.roleValue)),
              (el) =>
                el.child(
                  pill(
                    `ed-exec-missing-${view.roleValue}`,
                    executorLabel(view.roleValue, view.executors, lang),
                    true,
                    () => {},
                    t.working,
                  ),
                ),
            ),
        )
        .child(sectionLabel(tr(lang, "fieldSpace")))
        .child(
          h_flex()
            .flex_none()
            .gap(6)
            .flex_wrap()
            .child(
              pill("ed-space-auto", tr(lang, "activeSpace"), !view.spaceIdValue, (_e, cx) => {
                view.spaceIdValue = "";
                cx.notify();
              }),
            )
            .children(
              allSpaces.map((s) =>
                pill(`ed-space-${s.id}`, s.name, view.spaceIdValue === s.id, (_e, cx) => {
                  view.spaceIdValue = s.id;
                  cx.notify();
                }, null, { maxW: 220, tooltip: s.name }),
              ),
            ),
        )
        .when(eligibleDeps.length > 0, (el) =>
          el
            .child(sectionLabel(tr(lang, "fieldDependsOn"), tr(lang, "fieldDependsHint")))
            .child(
              h_flex()
                .flex_none()
                .gap(6)
                .flex_wrap()
                .children(
                  eligibleDeps.map((dep) => {
                    const active = view.dependsOn.includes(dep.id);
                    const short = truncateGraphemes(dep.title, 18);
                    const depCol = COLUMNS.find((c) => c.key === dep.column);
                    const depDotColor = depCol ? (t[depCol.token] ?? t.dim) : t.dim;
                    const depColLabel = tr(lang, depCol?.labelKey ?? "colTodo");
                    return pill(
                      `ed-dep-${dep.id}`,
                      `${dep.id} ${short}`,
                      active,
                      (_e, cx) => {
                        if (active) view.dependsOn = view.dependsOn.filter((x) => x !== dep.id);
                        else view.dependsOn = [...view.dependsOn, dep.id];
                        view.error = "";
                        cx.notify();
                      },
                      t.working,
                      { maxW: 230, dotColor: depDotColor, tooltip: `${dep.id} · ${dep.title} (${depColLabel})` },
                    );
                  }),
                ),
            ),
        )
        .when(view.hadLinkedTab && !view.unlinkRequested, (el) =>
          el.child(
            h_flex()
              .flex_none()
              .pt(12)
              .items_center()
              .gap(8)
              .child(
                pill("ed-unlink", tr(lang, "unlinkBtn"), false, (_e, cx) => {
                  view.unlinkRequested = true;
                  cx.notify();
                }),
              )
              .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.dim).child(tr(lang, "unlinkTip"))),
          ),
        )
        .when(view.unlinkRequested, (el) =>
          el.child(div().flex_none().pt(10).text_size(11).text_color(t.accent).child(tr(lang, "unlinkedNote"))),
        ),
        { gutter: 12 },
      ),
    )
    .when(Boolean(view.error), (el) =>
      el.child(div().flex_none().pt(6).pb(2).text_size(11.5).font_medium().text_color(t.blocked).child(view.error)),
    )
    .child(
      h_flex()
        .flex_none()
        .mt(6)
        .pt(14)
        .border_t(1)
        .border_color(m.divider)
        .gap(8)
        .items_center()
        .when(Boolean(view.editingId), (el) => {
          const hasLiveTerm = Boolean(
            view.editingTask &&
              matchLiveTask(
                view.editingTask,
                agents(),
                panes(),
                new Map(terminals().map((tm) => [tm.address, tm])),
                spaces(),
              ),
          );
          return el.child(
            footerBtn(
              "ed-delete",
              view.confirmDelete
                ? tr(lang, hasLiveTerm ? "confirmDeleteCloseBtn" : "confirmDeleteBtn")
                : tr(lang, "deleteBtn"),
              view.confirmDelete ? "dangerSolid" : "danger",
              (_e, cx) => view.deleteEditorTask(cx),
            ),
          );
        })
        .child(div().flex_1())
        .child(footerBtn("ed-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
        .child(
          footerBtn(
            "ed-save",
            view.saving ? tr(lang, "savingBtn") : view.editingId ? tr(lang, "saveBtn") : tr(lang, "createBtn"),
            "primary",
            (_e, cx) => view.saveEditor(cx),
            tr(lang, view.editingId ? "saveBtnTip" : "createBtnTip"),
          ),
        ),
    );
}

export function renderAiPlanner(view, t, cx) {
  const lang = getLang();
  const m = surfaceOf(t);
  const p = props() ?? {};
  const activeSpace = spaces().find((s) => s.active) ?? null;
  const installedAgents = view.executors.filter((a) => a.installed && a.key !== "shell");
  const canLaunch = installedAgents.length > 0;
  const mode = normalizeAiPlanMode(view.aiMode);
  const labelKeys = { plan: "aiModePlan", organize: "aiModeOrganize", repo: "aiModeRepo" };
  const descKeys = { plan: "aiModePlanDesc", organize: "aiModeOrganizeDesc", repo: "aiModeRepoDesc" };

  return v_flex()
    .id("kanban-ai-planner")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      const key = String(e.key ?? "").toLowerCase();
      if (key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
      } else if ((e.modifiers?.control || e.modifiers?.platform) && key === "enter" && canLaunch) {
        view.launchAiPlanner(cx);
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
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(8)
            .items_center()
            .child(svg("mods/kanban/sparkle.svg").size(15).text_color(t.accent).flex_none())
            .child(div().text_size(15.5).font_semibold().child(tr(lang, "aiPlannerTitle"))),
        )
        .child(sheetEscBtn(t, "ai-esc", () => closeOverlay(p.overlay))),
    )
    .child(
      scrollableSection(
        "kb-ai-planner-scroll",
        v_flex()
          .pb(10)
          .child(sheetSectionLabel(t, tr(lang, "aiFieldMode"), "", { first: true }))
        .child(
          h_flex()
            .flex_none()
            .child(
              segmented(
                t,
                "kb-ai-mode-seg",
                AI_PLAN_MODES.map((planMode) => ({
                  id: `ai-mode-${planMode}`,
                  label: tr(lang, labelKeys[planMode]),
                  w: lang === "zh" ? 72 : planMode === "plan" ? 64 : planMode === "organize" ? 84 : 92,
                  active: mode === planMode,
                  onClick: (_e, cx) => {
                    view.aiMode = planMode;
                    view.aiError = "";
                    cx.notify();
                  },
                })),
              ),
            ),
        )
        .child(div().flex_none().pt(6).text_size(11).text_color(t.dim).child(tr(lang, descKeys[mode])))
        .child(
          sheetSectionLabel(
            t,
            tr(lang, "aiFieldInstruction"),
            tr(lang, mode === "plan" ? "aiInstructionRequired" : "aiInstructionOptional"),
          ),
        )
        .child(
          Textarea.new(typeof view.activeAiInput === "function" ? view.activeAiInput() : view.aiInput)
            .flex_none()
            .w_full()
            .h(112)
            .px(12)
            .py(10)
            .rounded(10)
            .border(1)
            .border_color(view.aiFocused ? m.accentFocusRing : m.inputBorder)
            .bg(m.wellBg)
            .text_size(12.5)
            .text_color(t.foreground),
        )
        .child(sheetSectionLabel(t, tr(lang, "aiFieldAgent")))
        .when(!canLaunch && view.executorsLoading, (el) =>
          el.child(
            h_flex()
              .flex_none()
              .gap(6)
              .items_center()
              .child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.dim).spin(750))
              .child(div().text_size(11.5).text_color(t.dim).child(tr(lang, "aiDetectingAgents"))),
          ),
        )
        .when(!canLaunch && !view.executorsLoading, (el) =>
          el.child(div().flex_none().text_size(11.5).text_color(t.working).child(tr(lang, "aiNoAgentInstalled"))),
        )
        .child(
          h_flex()
            .flex_none()
            .gap(6)
            .flex_wrap()
            .children(
              installedAgents.map((a) =>
                sheetPill(t, `ai-exec-${a.key}`, a.name, view.aiExecutor === a.key, (_e, cx) => {
                  if (typeof view.selectAiExecutor === "function") view.selectAiExecutor(a.key, cx);
                  else {
                    view.aiExecutor = a.key;
                    view.aiError = "";
                    cx.notify();
                  }
                }),
              ),
            ),
        )
        .when(Boolean(activeSpace?.machine), (el) =>
          el.child(div().flex_none().pt(10).text_size(11).text_color(t.dim).child(tr(lang, "aiRemoteNotice"))),
        ),
        { gutter: 12 },
      ),
    )
    .when(Boolean(view.aiError), (el) =>
      el.child(div().flex_none().pt(6).pb(2).text_size(11.5).font_medium().text_color(t.blocked).child(view.aiError)),
    )
    .child(
      h_flex()
        .flex_none()
        .mt(6)
        .pt(14)
        .border_t(1)
        .border_color(m.divider)
        .gap(8)
        .items_center()
        .child(div().flex_1())
        .child(sheetFooterBtn(t, "ai-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
        .child(
          sheetFooterBtn(
            t,
            "ai-launch",
            tr(lang, "aiLaunchBtn"),
            canLaunch ? "primary" : "disabled",
            (_e, cx) => view.launchAiPlanner(cx),
            canLaunch ? tr(lang, "aiLaunchTip") : "",
          ),
        ),
    );
}
