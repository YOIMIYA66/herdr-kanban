import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, spaces, panes, terminals, props, run, window, layout, appHome, readTextFile, writeTextFile, shared, setShared, checking, notify, layoutOptions, terminalRows } from "herdr";
import { tr } from "./i18n.js";
import { emptyStore, normalizeStore, extractTerminalTailLines, normalizeMotionMode, fingerprintText, formatSpaceMark, truncateGraphemes, computeSegmentedThumbGeometry } from "./store.js";

export const REV_KEY = "kanban.rev";
export const SELF_FP_KEY = "kanban.selfFp";
export const LAST_MUTATION_KEY = "kanban.lastMutation";
export const LANG_KEY = "kanban.lang";
export const SCOPE_KEY = "kanban.scope";
export const PRIO_KEY = "kanban.priority";
export const TAG_KEY = "kanban.tag";
export const QUERY_KEY = "kanban.query";
export const FOCUS_SEARCH_KEY = "kanban.focusSearch";
export const FOCUS_BOARD_KEY = "kanban.focusBoard";
export const KNOWN_CACHE_KEY = "new-menu.agents";
export const WORKSPACE_MODE_KEY = "kanban.workspaceMode";
export const LAST_EXPANDED_MODE_KEY = "kanban.lastExpandedMode";
export const DENSITY_KEY = "kanban.density";
export const SPACE_PICKER_OPEN_KEY = "kanban.spacePickerOpen";
export const SPACE_PICKER_CLOSED_AT_KEY = "kanban.spacePickerClosedAt";
export const SPACE_TRIGGER_BOUNDS_KEY = "kanban.spaceTriggerBounds";
export const NEW_MENU_OPEN_KEY = "kanban.newMenuOpen";
export const NEW_MENU_CLOSED_AT_KEY = "kanban.newMenuClosedAt";
export const WELCOME_SEEN_KEY = "kanban.welcomeSeen";
export const OPEN_FOLDER_REQ_KEY = "kanban.openFolderReq";
export const AI_AGENT_KEY = "kanban.aiAgent";
export const SELECT_TASK_KEY = "kanban.selectTask";
export const TOGGLE_SELECT_TASK_KEY = "kanban.toggleSelectTask";

export const STATUS_META = {
  blocked: { labelKey: "stBlocked", token: "blocked", rank: 4 },
  working: { labelKey: "stWorking", token: "working", rank: 3 },
  done: { labelKey: "stDone", token: "accent", rank: 2 },
  idle: { labelKey: "stIdle", token: "idle", rank: 1 },
};

export const dot = (color, size = 7) => div().size(size).rounded(size).bg(color).flex_none();

export function breathingDot(color, size, animated = false) {
  return div()
    .size(size)
    .rounded(size)
    .bg(color)
    .flex_none()
    .when(animated, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1600, easing: "ease-in-out" }));
}

export function normSlash(p) {
  return String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

export function headerMacInset(zoom = 1) {
  const w = window();
  const root = layout();
  const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && Array.isArray(root?.traffic_lights)
    ? Math.max(14, (root.traffic_lights[0] + 66) / safeZoom)
    : 14;
}

export function storePath() {
  return `${normSlash(appHome())}/kanban-tasks.json`;
}

export function getLang() {
  const fromProp = props()?.lang;
  if (fromProp === "en" || fromProp === "zh") return fromProp;
  const fromShared = shared(LANG_KEY);
  if (fromShared === "en" || fromShared === "zh") return fromShared;
  return "en";
}

export function undoActionLabel(lang, entry) {
  if (entry?.kind !== "external") {
    const action = tr(lang, entry?.kind || "change");
    const id = String(entry?.id ?? "").trim();
    const idKinds = ["move", "create", "edit", "delete", "duplicate", "unlink", "archive_task", "restore", "archive_delete", "handoff", "worktree", "run"];
    if (id && idKinds.includes(entry?.kind)) return tr(lang, "undoWithId", { action, id });
    const count = Number(entry?.count) || 0;
    if (
      count > 0 &&
      [
        "archive",
        "archive_clear",
        "starter",
        "clear_starter",
        "sort_priority",
        "batch_move",
        "batch_priority",
        "batch_tag",
        "batch_untag",
        "batch_archive",
        "batch_delete",
      ].includes(entry?.kind)
    ) {
      return tr(lang, "undoWithCount", { action, count });
    }
    return action;
  }
  const diff = entry.diff;
  const summary = diff
    ? [
        diff.added > 0 ? `+${diff.added}` : null,
        diff.updated > 0 ? `~${diff.updated}` : null,
        diff.removed > 0 ? `-${diff.removed}` : null,
      ]
        .filter(Boolean)
        .join(" · ") || tr(lang, "extReordered")
    : "";
  return tr(lang, "extUpdatedSummary", { summary });
}

export function undoBannerLabel(lang, entry, steps) {
  const action = undoActionLabel(lang, entry);
  return steps > 1 ? tr(lang, "undoSteps", { action, n: steps }) : action;
}

export function readLayoutOptions() {
  return typeof layoutOptions === "function" ? (layoutOptions() ?? {}) : {};
}

export function readTerminalTail(address, maxLines = 6) {
  if (!address || checking() || typeof terminalRows !== "function") return null;
  try {
    const probe = terminalRows(address, 0, 1);
    if (!probe || typeof probe.total !== "number") return null;
    if (probe.total <= 0) return [];
    const count = Math.min(32, probe.total);
    const from = Math.max(0, probe.total - count);
    return extractTerminalTailLines(terminalRows(address, from, count), maxLines);
  } catch {
    return null;
  }
}

export function isSmoothMotion() {
  return normalizeMotionMode(readLayoutOptions().motion) === "smooth";
}

export function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function icon(program, size, color) {
  if (!program?.icon) return svg("icons/shell.svg").size(size).text_color(color).flex_none();
  return program.tint
    ? svg(program.icon).size(size).text_color(color).flex_none()
    : image(program.icon).size(size).flex_none();
}

export function spaceFolderOf(space, paneList) {
  if (!space) return "";
  const tabIds = new Set((space.tabs ?? []).map((tb) => tb.id));
  return paneList.find((p) => tabIds.has(p.tab) && p.cwd)?.cwd || space.folder || "";
}

export function cachedExecutors(machine = null) {
  const where = machine ?? "";
  const cached = shared(KNOWN_CACHE_KEY)?.[where];
  return Array.isArray(cached) ? cached : [];
}

export function executorLabel(key, execList, lang) {
  if (!key || key === "shell") return tr(lang, "shellName");
  const hit = execList.find((a) => a.key === key);
  if (hit?.name) return hit.name;
  return key.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function shortExecutorLabel(key, execList, lang) {
  return truncateGraphemes(executorLabel(key, execList, lang), 14);
}

export function isReviewExecutor(key, execList) {
  const k = String(key ?? "").toLowerCase();
  if (k.includes("review")) return true;
  const hit = execList.find((a) => a.key === key);
  return Boolean(hit?.name && hit.name.toLowerCase().includes("review"));
}

// Quiet multi-machine badge; only ever rendered for spaces that report a remote machine.
export function machineChip(t, machineName, maxW = 84) {
  return h_flex()
    .gap(3)
    .px(5)
    .h(16)
    .rounded(4)
    .bg(t.chrome)
    .border(1)
    .border_color(t.border)
    .items_center()
    .max_w(maxW)
    .flex_none()
    .child(svg("mods/workspace-chrome/server.svg").size(9.5).text_color(t.dim).flex_none())
    .child(div().min_w(0).text_size(9.5).text_color(t.dim).truncate().child(machineName));
}

export function spaceMark(t, space, color, mode, animated = false) {
  if (mode !== "letter") return breathingDot(color, 6, animated);
  return h_flex()
    .size(16)
    .rounded(4)
    .bg(t.raised)
    .border(1)
    .border_color(color)
    .items_center()
    .justify_center()
    .flex_none()
    .text_size(10)
    .font_semibold()
    .text_color(color)
    .child(formatSpaceMark(space?.name));
}

// Combines agents(), panes(), and terminals() for immediate, honest runtime status.
export function matchLiveTask(task, agentList, paneList, termByAddr, spaceList) {
  const prefix = `${task.id} `;
  const matchName = (name) => Boolean(name && ((task.tabName && name === task.tabName) || name === task.id || name.startsWith(prefix)));
  const sameSpace = (sid) => !task.spaceId || sid === task.spaceId;

  const ag = agentList.find((a) => sameSpace(a.space) && matchName(a.tab_name));
  if (ag) {
    const hostTab = spaceList.find((s) => s.id === ag.space)?.tabs?.find((tb) => tb.id === ag.tab) ?? null;
    return {
      kind: "agent",
      status: ag.status,
      address: ag.address,
      spaceId: ag.space,
      tabId: ag.tab,
      program: ag.program,
      focused: Boolean(ag.focused),
      tabName: ag.tab_name,
      isAgent: true,
      workingSince: hostTab?.working_since ?? null,
      changedAt: hostTab?.changed_at ?? null,
      since: typeof ag.since === "number" ? ag.since : null,
    };
  }

  for (const s of spaceList) {
    if (!sameSpace(s.id)) continue;
    const tab = (s.tabs ?? []).find((tb) => matchName(tb.name));
    if (!tab) continue;
    const leadPane =
      paneList.find((p) => p.tab === tab.id && p.program?.agent) ??
      paneList.find((p) => p.tab === tab.id) ??
      null;
    const coreTerm = leadPane?.terminal ? termByAddr.get(leadPane.terminal) : null;
    const rawSt = leadPane?.status ?? (STATUS_META[coreTerm?.status] ? coreTerm.status : null) ?? tab.status ?? null;
    return {
      kind: "tab",
      status: STATUS_META[rawSt] ? rawSt : null,
      address: leadPane?.terminal ?? null,
      spaceId: s.id,
      tabId: tab.id,
      program: leadPane?.program ?? null,
      focused: Boolean(leadPane?.focused),
      tabName: tab.name,
      isAgent: Boolean(leadPane?.program?.agent),
      workingSince: tab.working_since ?? null,
      changedAt: tab.changed_at ?? null,
    };
  }
  return null;
}

// Safely closes a task's linked terminal tab without accidentally closing the last tab of a space.
export function closeLinkedTerminal(task) {
  if (!task) return false;
  const spaceList = spaces();
  const paneList = panes();
  const agentList = agents();
  const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
  const live = matchLiveTask(task, agentList, paneList, termByAddr, spaceList);
  if (!live?.tabId) return false;
  const hostSpace = spaceList.find((s) => s.id === live.spaceId);
  if (hostSpace && (hostSpace.tabs?.length ?? 0) <= 1) {
    run("tab.new", { space: hostSpace.id, focus: true });
  }
  run("tab.close", { id: live.tabId, confirmed: true });
  return true;
}

export function tabStatusOf(tab, paneList, termByAddr) {
  const tabPanes = paneList.filter((p) => p.tab === tab.id);
  let best = tab.status && STATUS_META[tab.status] ? tab.status : null;
  let bestRank = best ? STATUS_META[best].rank : 0;
  for (const p of tabPanes) {
    const core = p.terminal ? termByAddr.get(p.terminal) : null;
    const st = p.status ?? (STATUS_META[core?.status] ? core.status : null);
    if (st && STATUS_META[st] && STATUS_META[st].rank > bestRank) {
      best = st;
      bestRank = STATUS_META[st].rank;
    }
  }
  const lead = tabPanes.find((p) => p.program?.agent) ?? tabPanes[0] ?? null;
  return { status: best, lead };
}

export async function readStore() {
  const raw = await readTextFile(storePath());
  if (raw === null) return { raw: null, data: emptyStore(), corrupt: false };
  try {
    return { raw, data: normalizeStore(JSON.parse(raw)), corrupt: false };
  } catch {
    return { raw, data: emptyStore(), corrupt: true };
  }
}

export async function mutateStore(mutator, lang, meta = null) {
  if (checking()) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { raw, data, corrupt } = await readStore();
    if (corrupt) {
      notify({ title: tr(lang, "errCorruptTitle"), body: tr(lang, "errCorruptBody"), level: "error" });
      return null;
    }
    const result = mutator(data);
    if (result === false) return data;
    const text = `${JSON.stringify(data, null, 2)}\n`;
    try {
      await writeTextFile(storePath(), text, raw);
      const rev = Date.now() + Math.random();
      setShared(SELF_FP_KEY, fingerprintText(text));
      setShared(LAST_MUTATION_KEY, {
        rev,
        kind: String(meta?.kind || "change"),
        id: String(meta?.id || ""),
        count: Number(meta?.count) || 0,
      });
      setShared(REV_KEY, rev);
      return data;
    } catch {
      if (attempt === 2) {
        notify({ title: tr(lang, "errSaveTitle"), body: tr(lang, "errSaveBody"), level: "error" });
        return null;
      }
    }
  }
  return null;
}

  // iOS solid segmented control (no frosted glass, crisp elevated active thumb).
export function segmented(t, id, items, opts = {}) {
  const { h = 28, itemH = 22, gap = 2, radius = 8, thumbRadius = 6, textSize = 11 } = opts;
  const stop = (_e, cx) => cx.stop_propagation();
  const smooth = isSmoothMotion();
  const deterministic = items.length > 0 && items.every((it) => Number.isFinite(it.w) && it.w > 0);

  if (deterministic) {
    const activeIdx = items.findIndex((it) => it.active);
    const thumb = computeSegmentedThumbGeometry(items.map((it) => it.w), activeIdx, gap);
    return h_flex()
      .id(id)
      .h(h)
      .p(2)
      .flex_none()
      .items_center()
      .rounded(radius)
      .bg(t.background)
      .border(1)
      .border_color(t.border)
      .child(
        h_flex()
          .relative()
          .gap(gap)
          .items_center()
          .children([
            div()
              .id(`${id}-thumb`)
              .absolute()
              .top(0)
              .left(thumb.left)
              .w(thumb.width)
              .h(itemH)
              .rounded(thumbRadius)
              .bg(t.raised)
              .border(1)
              .border_color(t.border)
              .shadow_2xs()
              .opacity(activeIdx >= 0 ? 1 : 0)
              .when(smooth, (el) =>
                el
                  .spring("left", { response: 185, damping: 0.94 })
                  .spring("width", { response: 185, damping: 0.94 }),
              ),
            ...items.map((it) =>
              h_flex()
                .id(it.id)
                .relative()
                .w(it.w)
                .h(itemH)
                .flex_none()
                .items_center()
                .justify_center()
                .rounded(thumbRadius)
                .text_size(textSize)
                .font_medium()
                .text_color(it.active ? (it.color ?? t.foreground) : t.muted)
                .cursor_pointer()
                .when(!it.active, (el) => el.hover((s) => s.text_color(t.foreground)))
                .active((s) => s.opacity(0.75))
                .on_mouse_down("left", stop)
                .on_click(it.onClick)
                .child(it.label),
            ),
          ]),
      );
  }

  return h_flex()
    .id(id)
    .h(h)
    .p(2)
    .gap(gap)
    .flex_none()
    .items_center()
    .rounded(radius)
    .bg(t.background)
    .border(1)
    .border_color(t.border)
    .children(
      items.map((it) =>
        h_flex()
          .id(it.id)
          .h(itemH)
          .px(it.px ?? 8)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(thumbRadius)
          .bg(it.active ? t.raised : t.background)
          .text_size(textSize)
          .font_medium()
          .text_color(it.active ? (it.color ?? t.foreground) : t.muted)
          .cursor_pointer()
          .when(!it.active, (el) => el.hover((s) => s.text_color(t.foreground)))
          .active((s) => s.bg(t.selected))
          .on_mouse_down("left", stop)
          .on_click(it.onClick)
          .child(it.label),
      ),
    );
}

export function headerBtn(t, id, iconPath, label, tooltipText, onClick, opts = {}) {
  const stop = (_e, cx) => cx.stop_propagation();
  const primary = Boolean(opts.primary);
  const active = Boolean(opts.active);
  return h_flex()
    .id(id)
    .h(28)
    .px(label ? 10 : 7)
    .gap(5)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(7)
    .border(1)
    .border_color(primary ? t.solid : active ? t.accent : t.border)
    .bg(primary ? t.solid : active ? t.raised : t.surface)
    .text_size(11.5)
    .font_medium()
    .text_color(primary ? t.solid_foreground : active ? t.accent : t.muted)
    .cursor_pointer()
    .tooltip(tooltipText)
    .hover((s) => (primary ? s.opacity(0.9) : s.bg(t.hover).text_color(t.foreground)))
    .active((s) => s.opacity(0.76))
    .on_mouse_down("left", stop)
    .on_click(onClick)
    .when(Boolean(iconPath), (el) => el.child(svg(iconPath).size(13).flex_none()))
    .when(Boolean(label), (el) => el.child(label));
}

export function ghostIconBtn(t, id, iconPath, tooltipText, onClick, opts = {}) {
  const stop = (_e, cx) => cx.stop_propagation();
  const disabled = Boolean(opts.disabled);
  return h_flex()
    .id(id)
    .size(opts.size ?? 24)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(6)
    .text_color(opts.color ?? t.dim)
    .tooltip(tooltipText)
    .when(disabled, (el) => el.opacity(opts.disabledOpacity ?? 0.34))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(opts.hoverColor ?? t.foreground))
        .active((s) => s.opacity(0.76))
        .on_click(onClick),
    )
    .on_mouse_down("left", (e, cx) => {
      stop(e, cx);
      if (!disabled) opts.onMouseDown?.(e, cx);
    })
    .child(svg(iconPath).size(opts.iconSize ?? 12).flex_none());
}

export function cardPillBtn(t, id, content, tooltipText, onClick, opts = {}) {
  const stop = (_e, cx) => cx.stop_propagation();
  const disabled = Boolean(opts.disabled);
  const kind = disabled ? "dim" : (opts.kind ?? "ghost");
  const elevated = !disabled && (kind === "primary" || kind === "accent" || kind === "done" || kind === "warn" || kind === "blocked");
  const bg = elevated ? t.raised : t.chrome;
  const border =
    kind === "primary" || kind === "accent"
      ? t.accent
      : kind === "done"
        ? t.ansi2
        : kind === "warn"
          ? t.working
          : kind === "blocked"
            ? t.blocked
            : t.border;
  const color =
    kind === "dim"
      ? t.dim
      : kind === "primary" || kind === "accent"
        ? t.accent
        : kind === "done"
          ? t.ansi2
          : kind === "warn"
            ? t.working
            : kind === "blocked"
              ? t.blocked
              : t.muted;
  return h_flex()
    .id(id)
    .h(opts.h ?? 23)
    .px(opts.px ?? 9)
    .gap(4)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(6)
    .border(1)
    .border_color(border)
    .bg(bg)
    .text_size(opts.textSize ?? 11)
    .font_medium()
    .text_color(color)
    .tooltip(tooltipText)
    .when(disabled, (el) => el.opacity(opts.disabledOpacity ?? 0.52))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .active((s) => s.opacity(0.76))
        .on_click(onClick),
    )
    .on_mouse_down("left", stop)
    .child(content);
}

// Cohesive two-tone local #tag pill used across tag bar, cards, editor, quick look, and archive.
export function tagPill(t, id, tag, opts = {}) {
  const {
    active = false,
    removable = false,
    disabled = false,
    count = null,
    h = 18,
    px = 5,
    maxW = 92,
    textSize = 10,
    radius = 4,
    bg = null,
    tooltip = `#${tag}`,
    onClick = null,
  } = opts;
  const stop = (_e, cx) => cx.stop_propagation();
  const hasTrailing = (count !== null && count !== undefined) || removable;
  return h_flex()
    .id(id)
    .h(h)
    .px(px)
    .gap(hasTrailing ? 3.5 : 0)
    .max_w(maxW)
    .flex_none()
    .items_center()
    .rounded(radius)
    .bg(bg ?? (active ? t.raised : t.chrome))
    .border(1)
    .border_color(active ? t.accent : t.border)
    .tooltip(tooltip)
    .when(disabled, (el) => el.opacity(0.42))
    .when(Boolean(onClick) && !disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).border_color(active ? t.accent : t.muted))
        .active((s) => s.opacity(0.76))
        .on_mouse_down("left", stop)
        .on_click(onClick),
    )
    .when(Boolean(onClick) && disabled, (el) => el.on_mouse_down("left", stop))
    .child(
      h_flex()
        .min_w(0)
        .items_center()
        .child(
          div()
            .flex_none()
            .text_size(textSize)
            .font_medium()
            .text_color(active ? t.accent : t.dim)
            .when(active, (hash) => hash.opacity(0.72))
            .child("#"),
        )
        .child(
          div()
            .min_w(0)
            .truncate()
            .text_size(textSize)
            .font_medium()
            .text_color(active ? t.accent : t.muted)
            .child(tag),
        ),
    )
    .when(count !== null && count !== undefined, (el) =>
      el.child(
        div()
          .flex_none()
          .text_size(Math.max(9, textSize - 1))
          .text_color(active ? t.accent : t.dim)
          .child(String(count)),
      ),
    )
    .when(removable, (el) =>
      el.child(
        svg("mods/workspace-chrome/x.svg")
          .size(Math.max(8.5, textSize - 1.5))
          .text_color(active ? t.accent : t.dim)
          .flex_none(),
      ),
    );
}

export function winBtn(t, id, content, onClick) {
  const stop = (_e, cx) => cx.stop_propagation();
  return div()
    .id(id)
    .size(28)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(6)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .active((s) => s.bg(t.selected))
    .on_mouse_down("left", stop)
    .on_click(onClick)
    .child(content);
}

export function sheetSectionLabel(t, text, hint = "") {
  return h_flex()
    .pt(12)
    .pb(5)
    .gap(8)
    .items_center()
    .child(div().flex_none().text_size(11.5).font_medium().text_color(t.muted).child(text))
    .when(Boolean(hint), (el) => el.child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(hint)));
}

export function sheetEscBtn(t, id, onClick) {
  return div()
    .id(id)
    .px(6)
    .py(2)
    .rounded(5)
    .flex_none()
    .text_size(11)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .active((s) => s.bg(t.selected).opacity(0.76))
    .on_click(onClick)
    .child("Esc");
}

export function sheetPill(t, id, label, active, onClick, activeColor = null, opts = {}) {
  const maxW = Number(opts?.maxW) || 0;
  const tooltipText = opts?.tooltip ? String(opts.tooltip) : "";
  const dotColor = opts?.dotColor ?? null;
  return h_flex()
    .id(id)
    .h(26)
    .px(10)
    .gap(dotColor ? 5 : 0)
    .flex_none()
    .when(maxW > 0, (el) => el.max_w(maxW))
    .items_center()
    .justify_center()
    .rounded(7)
    .border(1)
    .border_color(active ? (activeColor ?? t.accent) : t.border)
    .bg(active ? t.raised : t.background)
    .text_size(11.5)
    .font_medium()
    .text_color(active ? (activeColor ?? t.foreground) : t.muted)
    .cursor_pointer()
    .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .active((s) => s.bg(t.selected))
    .on_click(onClick)
    .when(Boolean(dotColor), (el) => el.child(dot(dotColor, 5)))
    .child(maxW > 0 ? div().min_w(0).truncate().child(label) : label);
}

export function sheetFooterBtn(t, id, label, kind, onClick, tooltipText = "") {
  const isPrimary = kind === "primary";
  const isDanger = kind === "danger";
  const isDisabled = kind === "disabled";
  return h_flex()
    .id(id)
    .h(32)
    .px(15)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(8)
    .border(1)
    .border_color(isPrimary ? t.solid : isDanger ? t.blocked : t.input)
    .bg(isPrimary ? t.solid : t.raised)
    .text_size(12.5)
    .font_medium()
    .text_color(isPrimary ? t.solid_foreground : isDanger ? t.blocked : isDisabled ? t.dim : t.foreground)
    .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
    .when(!isDisabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.opacity(0.88))
        .active((s) => s.opacity(0.76))
        .on_click(onClick),
    )
    .child(label);
}
