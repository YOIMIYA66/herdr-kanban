import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Input, Scrollbar } from "gpui-base";
import { agents, spaces, panes, terminals, props, run, window, layout, appHome, readTextFile, writeTextFile, shared, setShared, checking, notify, layoutOptions, terminalRows } from "herdr";
import { tr } from "./i18n.js";
import { emptyStore, normalizeStore, extractTerminalTailLines, normalizeMotionMode, fingerprintText, planCloseAction } from "./store.js";
import { formatSpaceMark, truncateGraphemes, computeSegmentedThumbGeometry, computeSmoothScrollMetrics, applySmoothWheelDelta, applyHorizontalWheelDelta, withAlpha, mixColors, computeSurfacePalette } from "./layout-math.js";

const SURFACE_THEME_FIELDS = [
  "canvas",
  "background",
  "chrome",
  "surface",
  "raised",
  "popover",
  "border",
  "input",
  "foreground",
  "accent",
  "blocked",
  "working",
  "ansi1",
  "ansi2",
  "solid_foreground",
  "done",
  "muted",
  "hover",
  "selected",
];
const cachedSurfaceTheme = {};
let cachedSurfaceValue = null;

export function surfaceOf(t) {
  const safe = t ?? {};
  if (cachedSurfaceValue) {
    let same = true;
    for (let i = 0; i < SURFACE_THEME_FIELDS.length; i++) {
      const field = SURFACE_THEME_FIELDS[i];
      if (cachedSurfaceTheme[field] !== safe[field]) {
        same = false;
        break;
      }
    }
    if (same) return cachedSurfaceValue;
  }
  cachedSurfaceValue = computeSurfacePalette(safe);
  for (let i = 0; i < SURFACE_THEME_FIELDS.length; i++) {
    const field = SURFACE_THEME_FIELDS[i];
    cachedSurfaceTheme[field] = safe[field];
  }
  return cachedSurfaceValue;
}

export { withAlpha, mixColors };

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
  const m = surfaceOf(t);
  return h_flex()
    .gap(3)
    .px(5.5)
    .h(17)
    .rounded(5)
    .bg(m.chipBg)
    .items_center()
    .max_w(maxW)
    .flex_none()
    .child(svg("mods/workspace-chrome/server.svg").size(9.5).text_color(t.dim).flex_none())
    .child(div().min_w(0).text_size(9.5).text_color(t.dim).truncate().child(machineName));
}

export function spaceMark(t, space, color, mode, animated = false) {
  if (mode !== "letter") return breathingDot(color, 6, animated);
  const m = surfaceOf(t);
  return h_flex()
    .size(16)
    .rounded(5)
    .bg(withAlpha(color, m.isDark ? 0.16 : 0.12, t.raised))
    .border(1)
    .border_color(withAlpha(color, m.isDark ? 0.30 : 0.25, color))
    .items_center()
    .justify_center()
    .flex_none()
    .text_size(10)
    .font_semibold()
    .text_color(color)
    .child(formatSpaceMark(space?.name));
}

function livePrefixToken(name) {
  const cut = name.indexOf(" ");
  return cut === -1 ? name : name.slice(0, cut);
}

function pushLiveIndex(map, key, entry) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(entry);
}

function firstEarliestMatch(pools, sameSpace) {
  let best = null;
  for (const pool of pools) {
    if (!pool) continue;
    for (const entry of pool) {
      if (best && entry.index >= best.index) break;
      if (!sameSpace(entry)) continue;
      best = entry;
      break;
    }
  }
  return best;
}

export function buildLiveTaskIndex(agentList, paneList, termByAddr, spaceList) {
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
  const leadPaneByTabId = new Map();
  for (const [tabId, list] of panesByTabId) {
    leadPaneByTabId.set(tabId, list.find((p) => p.program?.agent) ?? list[0] ?? null);
  }

  const tabBySpaceAndId = new Map();
  const tabsByExact = new Map();
  const tabsByPrefix = new Map();
  let tabOrder = 0;
  for (const space of spaceList ?? []) {
    if (!space) continue;
    let spaceTabs = tabBySpaceAndId.get(space.id);
    if (!spaceTabs) {
      spaceTabs = new Map();
      tabBySpaceAndId.set(space.id, spaceTabs);
    }
    for (const tab of space.tabs ?? []) {
      if (!tab) continue;
      if (tab.id !== undefined && !spaceTabs.has(tab.id)) spaceTabs.set(tab.id, tab);
      const entry = { tab, spaceId: space.id, index: tabOrder++ };
      const name = tab.name;
      if (typeof name === "string" && name.length > 0) {
        pushLiveIndex(tabsByExact, name, entry);
        const token = livePrefixToken(name);
        if (token !== name) pushLiveIndex(tabsByPrefix, token, entry);
      }
    }
  }

  const agentsByExact = new Map();
  const agentsByPrefix = new Map();
  let agentOrder = 0;
  for (const agent of agentList ?? []) {
    const entry = { agent, index: agentOrder++ };
    const name = agent?.tab_name;
    if (typeof name === "string" && name.length > 0) {
      pushLiveIndex(agentsByExact, name, entry);
      const token = livePrefixToken(name);
      if (token !== name) pushLiveIndex(agentsByPrefix, token, entry);
    }
  }

  return {
    panesByTabId,
    leadPaneByTabId,
    tabBySpaceAndId,
    tabsByExact,
    tabsByPrefix,
    agentsByExact,
    agentsByPrefix,
    termByAddr: termByAddr ?? null,
  };
}

export function matchLiveTaskIndexed(task, liveIndex) {
  if (!task || !liveIndex) return null;
  const sameSpaceId = (sid) => !task.spaceId || sid === task.spaceId;
  const taskId = typeof task.id === "string" ? task.id : "";
  const taskTabName = typeof task.tabName === "string" ? task.tabName : "";

  const agentPools = [];
  if (taskTabName) agentPools.push(liveIndex.agentsByExact.get(taskTabName));
  if (taskId) {
    agentPools.push(liveIndex.agentsByExact.get(taskId));
    agentPools.push(liveIndex.agentsByPrefix.get(taskId));
  }
  const agentHit = firstEarliestMatch(agentPools, (entry) => sameSpaceId(entry.agent.space));
  if (agentHit) {
    const ag = agentHit.agent;
    const hostTab = liveIndex.tabBySpaceAndId.get(ag.space)?.get(ag.tab) ?? null;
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

  const tabPools = [];
  if (taskTabName) tabPools.push(liveIndex.tabsByExact.get(taskTabName));
  if (taskId) {
    tabPools.push(liveIndex.tabsByExact.get(taskId));
    tabPools.push(liveIndex.tabsByPrefix.get(taskId));
  }
  const tabHit = firstEarliestMatch(tabPools, (entry) => sameSpaceId(entry.spaceId));
  if (!tabHit) return null;
  const tab = tabHit.tab;
  const leadPane = liveIndex.leadPaneByTabId.get(tab.id) ?? null;
  const coreTerm = leadPane?.terminal ? liveIndex.termByAddr?.get(leadPane.terminal) : null;
  const rawSt = leadPane?.status ?? (STATUS_META[coreTerm?.status] ? coreTerm.status : null) ?? tab.status ?? null;
  return {
    kind: "tab",
    status: STATUS_META[rawSt] ? rawSt : null,
    address: leadPane?.terminal ?? null,
    spaceId: tabHit.spaceId,
    tabId: tab.id,
    program: leadPane?.program ?? null,
    focused: Boolean(leadPane?.focused),
    tabName: tab.name,
    isAgent: Boolean(leadPane?.program?.agent),
    workingSince: tab.working_since ?? null,
    changedAt: tab.changed_at ?? null,
  };
}

function matchLiveTaskLinear(task, agentList, paneList, termByAddr, spaceList) {
  if (!task) return null;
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

// Combines agents(), panes(), and terminals() for immediate, honest runtime status.
export function matchLiveTask(task, agentList, paneList, termByAddr, spaceList, liveIndex = null) {
  if (liveIndex && task && typeof task.id === "string" && task.id.length > 0 && !task.id.includes(" ")) {
    return matchLiveTaskIndexed(task, liveIndex);
  }
  return matchLiveTaskLinear(task, agentList, paneList, termByAddr, spaceList);
}

// Safely closes linked terminal tabs without accidentally closing the last tab of a space.
export function closeLinkedTerminals(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return 0;
  const spaceList = spaces();
  const paneList = panes();
  const agentList = agents();
  const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
  const liveIndex = buildLiveTaskIndex(agentList, paneList, termByAddr, spaceList);
  const tabsBySpace = new Map();
  for (const task of tasks) {
    const live = matchLiveTask(task, agentList, paneList, termByAddr, spaceList, liveIndex);
    if (!live?.tabId) continue;
    let tabIds = tabsBySpace.get(live.spaceId);
    if (!tabIds) {
      tabIds = new Set();
      tabsBySpace.set(live.spaceId, tabIds);
    }
    tabIds.add(live.tabId);
  }
  let closed = 0;
  for (const [spaceId, tabIds] of tabsBySpace) {
    const hostSpace = spaceList.find((s) => s.id === spaceId);
    if (hostSpace && tabIds.size >= (hostSpace.tabs?.length ?? 0)) {
      try { run("tab.new", { space: hostSpace.id, focus: true }); } catch {}
    }
    for (const tabId of tabIds) {
      try {
        run("tab.close", { id: tabId, confirmed: true });
        closed += 1;
      } catch {}
    }
  }
  return closed;
}

export function closeLinkedTerminal(task) {
  return closeLinkedTerminals(task ? [task] : []) > 0;
}

export function planPaneClose(paneOrId, fallbackTitle = "") {
  const allSpaces = spaces();
  const allPanes = panes();
  const paneInfo =
    paneOrId && typeof paneOrId === "object"
      ? allPanes.find((entry) => entry?.pane === paneOrId.pane) ?? paneOrId
      : allPanes.find((entry) => entry?.pane === paneOrId) ?? null;
  const tabId = paneInfo?.tab ?? (typeof paneOrId === "object" ? paneOrId?.tab : null) ?? null;
  const hostSpace = tabId ? (allSpaces.find((s) => (s.tabs ?? []).some((tb) => tb.id === tabId)) ?? null) : null;
  const hostTabs = hostSpace?.tabs ?? [];
  const hostTab = tabId ? (hostTabs.find((tb) => tb.id === tabId) ?? null) : null;
  const tabIds = new Set(hostTabs.map((tb) => tb.id));
  const tabPanes = tabId ? allPanes.filter((entry) => entry.tab === tabId) : [];
  const spacePanes = allPanes.filter((entry) => tabIds.has(entry.tab));
  const paneTitle = fallbackTitle || paneInfo?.name || paneInfo?.program?.name || paneInfo?.title || "";
  return planCloseAction({
    kind: "pane",
    space: hostSpace,
    tab: hostTab ? { ...hostTab, name: hostTab.named ? hostTab.name : paneTitle } : null,
    pane: paneInfo ?? (typeof paneOrId === "string" ? { pane: paneOrId } : paneOrId),
    spaceTabs: hostTabs,
    tabPanes,
    spacePanes,
  });
}

export function tabStatusOf(tab, paneList, termByAddr, panesByTabId = null) {
  const tabPanes = panesByTabId ? (panesByTabId.get(tab.id) ?? []) : paneList.filter((p) => p.tab === tab.id);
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

  // iOS solid segmented control (recessed well + satin elevated sliding thumb, zero double-border aliasing).
export function segmented(t, id, items, opts = {}) {
  const { h = 28, itemH = 22, gap = 2, radius = 9, thumbRadius = 7, textSize = 11 } = opts;
  const m = surfaceOf(t);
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
      .bg(m.wellBg)
      .border(1)
      .border_color(m.hairlineFaint)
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
              .bg(m.thumbBg)
              .border(1)
              .border_color(m.thumbRim)
              .shadow_xs()
              .opacity(activeIdx >= 0 ? 1 : 0)
              .when(smooth, (el) =>
                el
                  .spring("left", { response: 150, damping: 1 })
                  .spring("width", { response: 150, damping: 1 }),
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
    .bg(m.wellBg)
    .border(1)
    .border_color(m.hairlineFaint)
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
          .when(it.active, (el) => el.bg(m.thumbBg).border(1).border_color(m.thumbRim).shadow_xs())
          .text_size(textSize)
          .font_medium()
          .text_color(it.active ? (it.color ?? t.foreground) : t.muted)
          .cursor_pointer()
          .when(!it.active, (el) => el.hover((s) => s.text_color(t.foreground)))
          .active((s) => s.opacity(0.76))
          .on_mouse_down("left", stop)
          .on_click(it.onClick)
          .child(it.label),
      ),
    );
}

export function headerBtn(t, id, iconPath, label, tooltipText, onClick, opts = {}) {
  const m = surfaceOf(t);
  const stop = (_e, cx) => cx.stop_propagation();
  const primary = Boolean(opts.primary);
  const active = Boolean(opts.active);
  return h_flex()
    .id(id)
    .h(28)
    .px(label ? 10.5 : 7.5)
    .gap(5)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(8)
    .when(primary, (el) => el.bg(t.solid).shadow_xs())
    .when(!primary && active, (el) => el.bg(m.accentTint).border(1).border_color(m.accentRim))
    .when(!primary && !active, (el) => el.bg(m.controlBg).border(1).border_color(m.hairlineFaint))
    .text_size(11.5)
    .font_medium()
    .text_color(primary ? t.solid_foreground : active ? t.accent : t.muted)
    .cursor_pointer()
    .tooltip(tooltipText)
    .hover((s) =>
      primary
        ? s.opacity(0.90)
        : active
          ? s.bg(m.accentTintHover).text_color(t.accent)
          : s.bg(m.controlHover).text_color(t.foreground),
    )
    .active((s) => s.opacity(0.76))
    .on_mouse_down("left", stop)
    .on_click(onClick)
    .when(Boolean(iconPath), (el) => el.child(svg(iconPath).size(13).flex_none()))
    .when(Boolean(label), (el) => el.child(label));
}

export function ghostIconBtn(t, id, iconPath, tooltipText, onClick, opts = {}) {
  const m = surfaceOf(t);
  const stop = (_e, cx) => cx.stop_propagation();
  const disabled = Boolean(opts.disabled);
  const active = Boolean(opts.active);
  return h_flex()
    .id(id)
    .size(opts.size ?? 24)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(7)
    .when(active && !disabled, (el) => el.bg(m.accentTint))
    .text_color(active && !disabled ? (opts.color ?? t.accent) : (opts.color ?? t.dim))
    .tooltip(tooltipText)
    .when(disabled, (el) => el.opacity(opts.disabledOpacity ?? 0.34))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) =>
          s
            .bg(opts.hoverBg ?? (active ? m.accentTintHover : m.controlHover))
            .text_color(opts.hoverColor ?? (active ? t.accent : t.foreground)),
        )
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
  const m = surfaceOf(t);
  const stop = (_e, cx) => cx.stop_propagation();
  const disabled = Boolean(opts.disabled);
  const kind = disabled ? "dim" : (opts.kind ?? "ghost");
  const isDangerSolid = kind === "dangerSolid";
  const isAccent = kind === "primary" || kind === "accent";
  const isDanger = kind === "danger" || kind === "blocked";
  const isWarn = kind === "warn";
  const isDone = kind === "done";

  const bg = isDangerSolid
    ? m.danger
    : isAccent
      ? m.accentTint
      : isDanger
        ? m.dangerTint
        : isWarn
          ? m.warnTint
          : isDone
            ? m.doneTint
            : kind === "dim"
              ? m.chipBg
              : m.pillBg;
  const hoverBg = isDangerSolid
    ? m.danger
    : isAccent
      ? m.accentTintHover
      : isDanger
        ? m.dangerTintHover
        : isWarn
          ? m.warnTintHover
          : isDone
            ? m.doneTintHover
            : m.pillHover;
  const rim = isAccent
    ? m.accentRim
    : isDanger
      ? m.dangerRim
      : isWarn
        ? m.warnRim
        : isDone
          ? m.doneRim
          : null;
  const color = isDangerSolid
    ? m.dangerSolidInk
    : kind === "dim"
      ? t.dim
      : isAccent
        ? t.accent
        : isDanger
          ? m.danger
          : isWarn
            ? t.working
            : isDone
              ? t.ansi2
              : t.muted;
  const hoverColor = isDangerSolid
    ? m.dangerSolidInk
    : isAccent
      ? t.accent
      : isDanger
        ? m.danger
        : isWarn
          ? t.working
          : isDone
            ? t.ansi2
            : t.foreground;

  return h_flex()
    .id(id)
    .h(opts.h ?? 23)
    .px(opts.px ?? 9.5)
    .gap(4)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(opts.radius ?? 7)
    .bg(bg)
    .when(Boolean(rim), (el) => el.border(1).border_color(rim))
    .when(isDangerSolid, (el) => el.shadow_xs())
    .text_size(opts.textSize ?? 11)
    .font_medium()
    .text_color(color)
    .tooltip(tooltipText)
    .when(disabled, (el) => el.opacity(opts.disabledOpacity ?? 0.46))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => (isDangerSolid ? s.opacity(0.90) : s.bg(hoverBg).text_color(hoverColor)))
        .active((s) => s.opacity(0.76))
        .on_click(onClick),
    )
    .on_mouse_down("left", stop)
    .child(content);
}

// Cohesive two-tone local #tag pill used across tag bar, cards, editor, quick look, and archive.
export function tagPill(t, id, tag, opts = {}) {
  const m = surfaceOf(t);
  const {
    active = false,
    removable = false,
    disabled = false,
    count = null,
    h = 18,
    px = 6,
    maxW = 92,
    textSize = 10,
    radius = 5.5,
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
    .bg(active ? m.accentTint : (bg ?? m.chipBg))
    .when(active, (el) => el.border(1).border_color(m.accentRim))
    .tooltip(tooltip)
    .when(disabled, (el) => el.opacity(0.42))
    .when(Boolean(onClick) && !disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(active ? m.accentTintHover : m.chipHover))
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
  const m = surfaceOf(t);
  const isClose = id === "kb-close";
  const stop = (_e, cx) => cx.stop_propagation();
  return div()
    .id(id)
    .size(28)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(7)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => (isClose ? s.bg(m.dangerTint).text_color(m.danger) : s.bg(m.controlHover).text_color(t.foreground)))
    .active((s) => s.opacity(0.76))
    .on_mouse_down("left", stop)
    .on_click(onClick)
    .child(content);
}

export function sheetSectionLabel(t, text, hint = "", opts = {}) {
  return h_flex()
    .flex_none()
    .pt(opts?.first ? 4 : 14)
    .pb(6)
    .gap(8)
    .items_center()
    .child(div().flex_none().text_size(11.5).font_medium().text_color(t.muted).child(text))
    .when(Boolean(hint), (el) => el.child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(hint)));
}

export function sheetTextField(t, id, inputState, opts = {}) {
  const m = surfaceOf(t);
  const { focused = false, h = 38, px = 12, radius = 10, textSize = 12.5 } = opts;
  return h_flex()
    .id(id)
    .flex_none()
    .w_full()
    .h(h)
    .px(px)
    .items_center()
    .rounded(radius)
    .bg(m.wellBg)
    .border(1)
    .border_color(focused ? m.accentFocusRing : m.inputBorder)
    .cursor_text()
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      if (!focused) inputState?.focus?.();
    })
    .child(
      div()
        .flex_1()
        .min_w(0)
        .child(Input.new(inputState).h(24).text_size(textSize).text_color(t.foreground)),
    );
}

export function sheetEscBtn(t, id, onClick) {
  const m = surfaceOf(t);
  return div()
    .id(id)
    .px(7)
    .py(2.5)
    .rounded(6)
    .flex_none()
    .text_size(11)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.bg(m.controlHover).text_color(t.foreground))
    .active((s) => s.opacity(0.76))
    .on_click(onClick)
    .child("Esc");
}

export function sheetPill(t, id, label, active, onClick, activeColor = null, opts = {}) {
  const m = surfaceOf(t);
  const maxW = Number(opts?.maxW) || 0;
  const tooltipText = opts?.tooltip ? String(opts.tooltip) : "";
  const dotColor = opts?.dotColor ?? null;
  const activeHue = activeColor ?? t.accent;
  const activeBg = active ? withAlpha(activeHue, m.isDark ? 0.16 : 0.11, t.raised) : null;
  const activeHoverBg = active ? withAlpha(activeHue, m.isDark ? 0.23 : 0.16, t.hover) : null;
  const activeRim = active ? withAlpha(activeHue, m.isDark ? 0.34 : 0.28, activeHue) : null;
  return h_flex()
    .id(id)
    .h(27)
    .px(10.5)
    .gap(dotColor ? 5 : 0)
    .flex_none()
    .when(maxW > 0, (el) => el.max_w(maxW))
    .items_center()
    .justify_center()
    .rounded(8)
    .bg(active ? activeBg : m.controlBg)
    .when(active, (el) => el.border(1).border_color(activeRim))
    .text_size(11.5)
    .font_medium()
    .text_color(active ? (activeColor ?? t.foreground) : t.muted)
    .cursor_pointer()
    .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
    .hover((s) => s.bg(active ? activeHoverBg : m.controlHover).text_color(active ? (activeColor ?? t.foreground) : t.foreground))
    .active((s) => s.opacity(0.76))
    .on_click(onClick)
    .when(Boolean(dotColor), (el) => el.child(dot(dotColor, 5)))
    .child(maxW > 0 ? div().min_w(0).truncate().child(label) : label);
}

export function sheetFooterBtn(t, id, label, kind, onClick, tooltipText = "") {
  const m = surfaceOf(t);
  const isPrimary = kind === "primary";
  const isDanger = kind === "danger";
  const isDangerSolid = kind === "dangerSolid";
  const isDisabled = kind === "disabled";
  return h_flex()
    .id(id)
    .h(32)
    .px(16)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(9)
    .when(isPrimary, (el) => el.bg(t.solid).shadow_xs())
    .when(isDangerSolid, (el) => el.bg(m.danger).shadow_xs())
    .when(isDanger, (el) => el.bg(m.dangerTint).border(1).border_color(m.dangerRim))
    .when(isDisabled, (el) => el.bg(m.chipBg).opacity(0.58))
    .when(!isPrimary && !isDanger && !isDangerSolid && !isDisabled, (el) =>
      el.bg(m.controlBg).border(1).border_color(m.hairlineFaint),
    )
    .text_size(12.5)
    .font_medium()
    .text_color(
      isPrimary
        ? t.solid_foreground
        : isDangerSolid
          ? m.dangerSolidInk
          : isDanger
            ? m.danger
            : isDisabled
              ? t.dim
              : t.foreground,
    )
    .when(Boolean(tooltipText), (el) => el.tooltip(tooltipText))
    .when(!isDisabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) =>
          isPrimary || isDangerSolid
            ? s.opacity(0.90)
            : isDanger
              ? s.bg(m.dangerTintHover)
              : s.bg(m.controlHover),
        )
        .active((s) => s.opacity(0.76))
        .on_click(onClick),
    )
    .child(label);
}

// Decoupled hover-mode vertical scrollbar with breathing-room gutter for dialogs and board columns.
export function scrollableSection(
  id,
  contentEl,
  { gutter = 12, mode = "hover", top = 4, bottom = 4, right = 0, scrollHandle = null } = {},
) {
  return div()
    .relative()
    .flex_1()
    .min_h(0)
    .child(
      contentEl
        .id(id)
        .size_full()
        .overflow_y_scroll()
        .pr(gutter)
        .when(Boolean(scrollHandle), (el) => el.track_scroll(scrollHandle)),
    )
    .child(
      Scrollbar.vertical(id)
        .mode(mode)
        .absolute()
        .top(top)
        .bottom(bottom)
        .left(0)
        .right(right),
    );
}

export function createSpringScrollState() {
  return {
    y: 0,
    viewportH: 0,
    kind: "wheel",
    active: false,
    railHovered: false,
    drag: null,
    lastWheelAt: 0,
    lastWheelDir: 0,
    streak: 0,
    idleTimer: null,
  };
}

export function createHorizontalScrollState() {
  return {
    x: 0,
    viewportW: 0,
    contentW: 0,
    kind: "wheel",
    active: false,
    lastWheelAt: 0,
    lastWheelDir: 0,
    streak: 0,
    idleTimer: null,
  };
}

export function disposeSpringScrollState(state) {
  if (!state) return;
  try { state.idleTimer?.cancel?.(); } catch {}
  state.idleTimer = null;
  if ("drag" in state) state.drag = null;
}

export function pulseSpringScrollActivity(view, state, cx, delayMs = 560) {
  if (!state) return;
  state.active = true;
  try { state.idleTimer?.cancel?.(); } catch {}
  state.idleTimer =
    cx?.timer?.after?.(delayMs, (cx) => {
      if (!view?.disposed) {
        state.active = false;
        state.idleTimer = null;
        cx.notify();
      }
    }) ?? null;
}

export function handleSpringThumbMove(e, cx, state, zoom = 1) {
  const drag = state?.drag;
  if (!drag) return false;
  if (e.pressed_button !== "left") {
    state.drag = null;
    cx.notify();
    return true;
  }
  if (drag.thumbTravel <= 0 || drag.maxScroll <= 0) return true;
  const safeZoom = zoom > 0 ? zoom : 1;
  const deltaLogical = (Number(e.position?.y ?? drag.startY) - drag.startY) / safeZoom;
  const nextY = Math.max(0, Math.min(drag.maxScroll, drag.startScrollY + (deltaLogical / drag.thumbTravel) * drag.maxScroll));
  if (Math.abs(nextY - (state.y ?? 0)) >= 0.5) {
    state.y = Math.round(nextY);
    state.kind = "drag";
    cx.notify();
  }
  return true;
}

export function handleSpringThumbUp(view, cx, state) {
  if (!state?.drag) return false;
  state.drag = null;
  pulseSpringScrollActivity(view, state, cx);
  cx.notify();
  return true;
}

// Native GPUI GPU-spring vertical smooth scroll with slim floating pill scrollbar and breathing gutter.
export function renderSpringScrollViewport(
  view,
  t,
  state,
  { idPrefix, zoom = 1, smooth = true, contentHeight = 0, fallbackViewportHeight = 120, rowGap = 2, children = [], extraChild = null },
) {
  const safeZoom = zoom > 0 ? zoom : 1;
  const viewportHeight = state?.viewportH > 0 ? state.viewportH : fallbackViewportHeight;
  const metrics = computeSmoothScrollMetrics({
    contentHeight,
    viewportHeight,
    scrollY: state?.y ?? 0,
    trackPadding: 6,
    minThumbHeight: 30,
  });
  const isScrollable = metrics.scrollable;
  const scrollY = metrics.scrollY;
  const scrollInputKind = state?.kind ?? "wheel";
  const scrollSpringResponse =
    scrollInputKind === "touch" ? 60 : scrollInputKind === "key" ? 145 : 175;
  const useScrollSpring = smooth && isScrollable && scrollInputKind !== "drag";
  const thumbHot = Boolean(state?.active || state?.railHovered || state?.drag);

  const track = v_flex()
    .id(`${idPrefix}-track`)
    .absolute()
    .left(0)
    .right(0)
    .top(-scrollY)
    .py(2)
    .when(isScrollable, (el) => el.pr(18))
    .when(useScrollSpring, (el) =>
      el.spring("top", { response: scrollSpringResponse, damping: 1, epsilon: 0.25 }),
    )
    .gap(rowGap)
    .children(children)
    .when(Boolean(extraChild), (el) => el.child(extraChild));

  return {
    metrics,
    viewportHeight,
    element: div()
      .id(`${idPrefix}-viewport`)
      .relative()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .on_size_change((size, cx) => {
        if (!state) return;
        const logicalH = Math.round((Number(size?.height) || 0) / safeZoom);
        if (logicalH > 0 && Math.abs(logicalH - (state.viewportH ?? 0)) >= 1) {
          state.viewportH = logicalH;
          const nextMax = Math.max(0, Math.round(contentHeight - logicalH));
          if ((state.y ?? 0) > nextMax) state.y = nextMax;
          cx.notify();
        }
      })
      .when(isScrollable, (el) =>
        el.on_scroll_wheel((e, cx) => {
          if (!state) return;
          const res = applySmoothWheelDelta({
            scrollY,
            maxScroll: metrics.maxScroll,
            deltaY: e?.delta?.y ?? 0,
            deltaLinesY: e?.delta_lines?.y ?? null,
            now: Date.now(),
            lastWheelAt: state.lastWheelAt ?? 0,
            lastWheelDir: state.lastWheelDir ?? 0,
            streak: state.streak ?? 0,
          });
          state.lastWheelAt = res.lastWheelAt;
          state.lastWheelDir = res.lastWheelDir;
          state.streak = res.streak;
          state.kind = res.inputKind;
          if (res.changed) {
            state.y = res.scrollY;
            pulseSpringScrollActivity(view, state, cx);
            cx.notify();
          }
          cx.stop_propagation();
        }),
      )
      .child(track)
      .when(isScrollable, (el) =>
        el
          .child(
            div()
              .id(`${idPrefix}-top-hairline`)
              .absolute()
              .top(0)
              .left(6)
              .right(18)
              .h(1)
              .bg(surfaceOf(t).divider)
              .opacity(metrics.canScrollUp ? 0.9 : 0)
              .when(smooth, (bar) => bar.transition("opacity", { duration: 120, easing: "ease-out" })),
          )
          .child(
            div()
              .id(`${idPrefix}-scroll-rail`)
              .absolute()
              .top(6)
              .bottom(6)
              .right(1)
              .w(12)
              .cursor_pointer()
              .on_hover((hovered, cx) => {
                if (!state) return;
                if (Boolean(state.railHovered) !== hovered) {
                  state.railHovered = hovered;
                  cx.notify();
                }
              })
              .on_mouse_down("left", (e, cx) => {
                cx.stop_propagation();
                if (!state) return;
                const localY = Number(e?.local_position?.y ?? 0) / safeZoom;
                const inThumb =
                  localY >= metrics.thumbTop - 4 &&
                  localY <= metrics.thumbTop + metrics.thumbHeight + 4;
                let nextScrollY = scrollY;
                if (!inThumb && metrics.thumbTravel > 0) {
                  const targetThumbTop = Math.max(
                    0,
                    Math.min(metrics.thumbTravel, localY - metrics.thumbHeight / 2),
                  );
                  nextScrollY = Math.round((targetThumbTop / metrics.thumbTravel) * metrics.maxScroll);
                  state.y = nextScrollY;
                  state.kind = "key";
                }
                state.drag = {
                  startY: Number(e?.position?.y ?? 0),
                  startScrollY: nextScrollY,
                  thumbTravel: metrics.thumbTravel,
                  maxScroll: metrics.maxScroll,
                };
                cx.notify();
              })
              .child(
                div()
                  .id(`${idPrefix}-scroll-thumb`)
                  .absolute()
                  .left(thumbHot ? 3 : 4)
                  .top(metrics.thumbTop)
                  .w(thumbHot ? 5 : 4)
                  .h(metrics.thumbHeight)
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
  };
}

// Native GPUI horizontal spring strip accepting vertical Windows mouse wheel for tabs and tag bars.
export function renderHorizontalSpringStrip(
  view,
  t,
  state,
  { idPrefix, zoom = 1, smooth = true, height = 28, gap = 5, children = [] },
) {
  const safeZoom = zoom > 0 ? zoom : 1;
  const metrics = computeSmoothScrollMetrics({
    contentHeight: state?.contentW ?? 0,
    viewportHeight: state?.viewportW ?? 0,
    scrollY: state?.x ?? 0,
    trackPadding: 4,
    minThumbHeight: 24,
  });
  const isScrollable = metrics.scrollable;
  const scrollX = metrics.scrollY;
  const springResponse = state?.kind === "touch" ? 60 : 165;
  const hot = Boolean(state?.active);

  return div()
    .id(`${idPrefix}-vp`)
    .relative()
    .flex_1()
    .min_w(0)
    .h(height)
    .overflow_hidden()
    .on_size_change((size, cx) => {
      if (!state) return;
      const logicalW = Math.round((Number(size?.width) || 0) / safeZoom);
      if (logicalW > 0 && Math.abs(logicalW - (state.viewportW ?? 0)) >= 1) {
        state.viewportW = logicalW;
        const nextMax = Math.max(0, Math.round((state.contentW ?? 0) - logicalW));
        if ((state.x ?? 0) > nextMax) state.x = nextMax;
        cx.notify();
      }
    })
    .when(isScrollable, (el) =>
      el.on_scroll_wheel((e, cx) => {
        if (!state) return;
        const res = applyHorizontalWheelDelta({
          scrollX,
          maxScroll: metrics.maxScroll,
          deltaX: e?.delta?.x ?? 0,
          deltaY: e?.delta?.y ?? 0,
          deltaLinesX: e?.delta_lines?.x ?? null,
          deltaLinesY: e?.delta_lines?.y ?? null,
          now: Date.now(),
          lastWheelAt: state.lastWheelAt ?? 0,
          lastWheelDir: state.lastWheelDir ?? 0,
          streak: state.streak ?? 0,
        });
        state.lastWheelAt = res.lastWheelAt;
        state.lastWheelDir = res.lastWheelDir;
        state.streak = res.streak;
        state.kind = res.inputKind;
        if (res.changed) {
          state.x = res.scrollX;
          pulseSpringScrollActivity(view, state, cx, 520);
          cx.notify();
        }
        cx.stop_propagation();
      }),
    )
    .child(
      h_flex()
        .id(`${idPrefix}-track`)
        .absolute()
        .top(0)
        .bottom(0)
        .left(-scrollX)
        .items_center()
        .gap(gap)
        .on_size_change((size, cx) => {
          if (!state) return;
          const logicalW = Math.round((Number(size?.width) || 0) / safeZoom);
          if (Math.abs(logicalW - (state.contentW ?? 0)) >= 1) {
            state.contentW = logicalW;
            const nextMax = Math.max(0, Math.round(logicalW - (state.viewportW ?? 0)));
            if ((state.x ?? 0) > nextMax) state.x = nextMax;
            cx.notify();
          }
        })
        .when(smooth && isScrollable, (el) =>
          el.spring("left", { response: springResponse, damping: 1, epsilon: 0.25 }),
        )
        .children(children),
    )
    .when(isScrollable, (el) =>
      el
        .child(
          div()
            .id(`${idPrefix}-left-edge`)
            .absolute()
            .left(0)
            .top(3)
            .bottom(3)
            .w(1)
            .bg(surfaceOf(t).divider)
            .opacity(metrics.canScrollUp ? 0.9 : 0)
            .when(smooth, (edge) => edge.transition("opacity", { duration: 120, easing: "ease-out" })),
        )
        .child(
          div()
            .id(`${idPrefix}-right-edge`)
            .absolute()
            .right(0)
            .top(3)
            .bottom(3)
            .w(1)
            .bg(surfaceOf(t).divider)
            .opacity(metrics.canScrollDown ? 0.9 : 0)
            .when(smooth, (edge) => edge.transition("opacity", { duration: 120, easing: "ease-out" })),
        )
        .child(
          div()
            .id(`${idPrefix}-h-thumb`)
            .absolute()
            .bottom(0)
            .left(4 + metrics.thumbTop)
            .w(metrics.thumbHeight)
            .h(2)
            .rounded(2)
            .bg(hot ? t.muted : t.dim)
            .opacity(hot ? 0.72 : 0.26)
            .when(smooth, (bar) =>
              bar
                .spring("left", { response: springResponse, damping: 1, epsilon: 0.25 })
                .transition("opacity", { duration: 180, easing: "ease-out" }),
            ),
        ),
    );
}
