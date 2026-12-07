// Herdr Kanban — Pure native GPUI task board & stacked terminal dock.
// Invariants: zero network requests, zero exec/hc calls, zero third-party deps, pure local JSON storage.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, ScrollHandle, TextView } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  terminals,
  focused,
  props,
  run,
  theme,
  window,
  layout,
  settings,
  knownAgents,
  openOverlay,
  closeOverlay,
  pickFolder,
  pickFiles,
  setAgentOrder,
  appHome,
  readTextFile,
  writeTextFile,
  shared,
  setShared,
  checking,
  notify,
  nextCommand,
  watchFolder,
  setBadge,
  setWindowTitle,
  layoutOptions,
  home,
  terminalRows,
} from "herdr";
import { tr } from "./i18n.js";
import {
  COLUMNS,
  PRIORITIES,
  emptyStore,
  normalizeStore,
  cloneStoreSnapshot,
  hasStoreContentChanged,
  pushUndoEntry,
  popUndoEntry,
  wouldCycle,
  unmetDepsOf,
  moveOrReorderTask,
  filterTasks,
  archiveDoneTasks,
  buildTabName,
  formatElapsedAge,
  resolveLiveElapsedSince,
  normalizeWorkspaceMode,
  fingerprintText,
  summarizeStoreDiff,
  AI_PLAN_MODES,
  normalizeAiPlanMode,
  buildAiPlannerPrompt,
  hasExceededDragDeadzone,
  duplicateTaskInStore,
  summarizeBoardActivity,
  formatWindowTitle,
  moveBoardSelection,
  resolveEffectiveDensity,
  formatSpaceMark,
  computeProgramInkColors,
  normalizeMotionMode,
  computeSegmentedThumbGeometry,
  normalizeHeaderWidth,
  computeDockMenuAnchor,
  countOpenTasksBySpace,
  computeSpacePickerLayout,
  computeCompletionProgress,
  extractTerminalTailLines,
  findUnblockedDependents,
  pickDefaultReviewer,
  buildReviewTabName,
  buildReviewerPrompt,
  buildWorktreeBranchName,
  filterArchivedTasks,
  restoreArchivedTask,
  removeArchivedTask,
  buildStarterTasks,
  shouldShowWelcomeCard,
  clearStarterTasks,
  appendDroppedPathsToPrompt,
} from "./store.js";

const REV_KEY = "kanban.rev";
const SELF_FP_KEY = "kanban.selfFp";
const LAST_MUTATION_KEY = "kanban.lastMutation";
const LANG_KEY = "kanban.lang";
const SCOPE_KEY = "kanban.scope";
const PRIO_KEY = "kanban.priority";
const QUERY_KEY = "kanban.query";
const FOCUS_SEARCH_KEY = "kanban.focusSearch";
const FOCUS_BOARD_KEY = "kanban.focusBoard";
const KNOWN_CACHE_KEY = "new-menu.agents";
const WORKSPACE_MODE_KEY = "kanban.workspaceMode";
const LAST_EXPANDED_MODE_KEY = "kanban.lastExpandedMode";
const DENSITY_KEY = "kanban.density";
const SPACE_PICKER_OPEN_KEY = "kanban.spacePickerOpen";
const SPACE_PICKER_CLOSED_AT_KEY = "kanban.spacePickerClosedAt";
const SPACE_TRIGGER_BOUNDS_KEY = "kanban.spaceTriggerBounds";
const WELCOME_SEEN_KEY = "kanban.welcomeSeen";

const STATUS_META = {
  blocked: { labelKey: "stBlocked", token: "blocked", rank: 4 },
  working: { labelKey: "stWorking", token: "working", rank: 3 },
  done: { labelKey: "stDone", token: "accent", rank: 2 },
  idle: { labelKey: "stIdle", token: "idle", rank: 1 },
};

const dot = (color, size = 7) => div().size(size).rounded(size).bg(color).flex_none();

function breathingDot(color, size, animated = false) {
  return div()
    .size(size)
    .rounded(size)
    .bg(color)
    .flex_none()
    .when(animated, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1600, easing: "ease-in-out" }));
}

function normSlash(p) {
  return String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function headerMacInset(zoom = 1) {
  const w = window();
  const root = layout();
  const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && Array.isArray(root?.traffic_lights)
    ? Math.max(14, (root.traffic_lights[0] + 66) / safeZoom)
    : 14;
}

function storePath() {
  return `${normSlash(appHome())}/kanban-tasks.json`;
}

function getLang() {
  const fromProp = props()?.lang;
  if (fromProp === "en" || fromProp === "zh") return fromProp;
  const fromShared = shared(LANG_KEY);
  if (fromShared === "en" || fromShared === "zh") return fromShared;
  return "en";
}

function undoActionLabel(lang, entry) {
  if (entry?.kind !== "external") {
    const action = tr(lang, entry?.kind || "change");
    const id = String(entry?.id ?? "").trim();
    const idKinds = ["move", "create", "edit", "delete", "duplicate", "unlink", "restore", "archive_delete", "handoff", "worktree", "run"];
    if (id && idKinds.includes(entry?.kind)) return tr(lang, "undoWithId", { action, id });
    const count = Number(entry?.count) || 0;
    if (count > 0 && ["archive", "archive_clear", "starter", "clear_starter"].includes(entry?.kind)) {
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

function undoBannerLabel(lang, entry, steps) {
  const action = undoActionLabel(lang, entry);
  return steps > 1 ? tr(lang, "undoSteps", { action, n: steps }) : action;
}

function readLayoutOptions() {
  return typeof layoutOptions === "function" ? (layoutOptions() ?? {}) : {};
}

function readTerminalTail(address, maxLines = 6) {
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

function isSmoothMotion() {
  return normalizeMotionMode(readLayoutOptions().motion) === "smooth";
}

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function icon(program, size, color) {
  if (!program?.icon) return svg("icons/shell.svg").size(size).text_color(color).flex_none();
  return program.tint
    ? svg(program.icon).size(size).text_color(color).flex_none()
    : image(program.icon).size(size).flex_none();
}

function spaceFolderOf(space, paneList) {
  if (!space) return "";
  const tabIds = new Set((space.tabs ?? []).map((tb) => tb.id));
  return paneList.find((p) => tabIds.has(p.tab) && p.cwd)?.cwd || space.folder || "";
}

function cachedExecutors(machine = null) {
  const where = machine ?? "";
  const cached = shared(KNOWN_CACHE_KEY)?.[where];
  return Array.isArray(cached) ? cached : [];
}

function executorLabel(key, execList, lang) {
  if (!key || key === "shell") return tr(lang, "shellName");
  const hit = execList.find((a) => a.key === key);
  if (hit?.name) return hit.name;
  return key.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function shortExecutorLabel(key, execList, lang) {
  const full = executorLabel(key, execList, lang);
  if (full.length <= 14) return full;
  return `${full.slice(0, 13)}…`;
}

function isReviewExecutor(key, execList) {
  const k = String(key ?? "").toLowerCase();
  if (k.includes("review")) return true;
  const hit = execList.find((a) => a.key === key);
  return Boolean(hit?.name && hit.name.toLowerCase().includes("review"));
}

// Quiet multi-machine badge; only ever rendered for spaces that report a remote machine.
function machineChip(t, machineName, maxW = 84) {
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

function spaceMark(t, space, color, mode, animated = false) {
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
function matchLiveTask(task, agentList, paneList, termByAddr, spaceList) {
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
function closeLinkedTerminal(task) {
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

function tabStatusOf(tab, paneList, termByAddr) {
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

async function readStore() {
  const raw = await readTextFile(storePath());
  if (raw === null) return { raw: null, data: emptyStore(), corrupt: false };
  try {
    return { raw, data: normalizeStore(JSON.parse(raw)), corrupt: false };
  } catch {
    return { raw, data: emptyStore(), corrupt: true };
  }
}

async function mutateStore(mutator, lang, meta = null) {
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

export default class Kanban extends View {
  init(_p, cx) {
    this.role = props()?.role ?? "board";
    this.store = emptyStore();
    this.loading = false;
    this.disposed = false;
    this.lastRev = shared(REV_KEY) ?? 0;
    this.lastSearchFocus = shared(FOCUS_SEARCH_KEY) ?? 0;
    this.lastBoardFocus = shared(FOCUS_BOARD_KEY) ?? 0;

    const activeMachine = spaces().find((s) => s.active)?.machine ?? null;
    this.executors = cachedExecutors(activeMachine);

    this.dragTaskId = null;
    this.dragOriginCol = null;
    this.dragOverCol = null;
    this.dragOverTaskId = null;
    this.dragArmedId = null;
    this.dragArmedCol = null;
    this.dragStartPos = null;
    this.blockedCursor = -1;
    this.confirmArchive = false;
    if (this.role === "pane") this.paneHovered = false;

    if (this.role === "header") {
      this.headerRawWidth = 0;
      this.searchFocused = false;
      if (!checking()) setShared(SPACE_PICKER_OPEN_KEY, null);
      const initQuery = String(shared(QUERY_KEY) ?? "");
      this.searchInputs = {
        en: InputState.new({ value: initQuery, placeholder: tr("en", "searchPlaceholder") }),
        zh: InputState.new({ value: initQuery, placeholder: tr("zh", "searchPlaceholder") }),
      };
      for (const k of ["en", "zh"]) {
        const inp = this.searchInputs[k];
        inp.on("change", (_e, cx) => {
          const val = inp.value();
          const other = this.searchInputs[k === "en" ? "zh" : "en"];
          if (other && other.value() !== val) other.set_value(val);
          setShared(QUERY_KEY, val);
          cx.notify();
        });
        inp.on("focus", (_e, cx) => { this.searchFocused = true; cx.notify(); });
        inp.on("blur", (_e, cx) => { this.searchFocused = false; cx.notify(); });
      }
      if (!checking()) this.load(cx);
      return;
    }

    if (this.role === "card-menu") {
      const p = props() ?? {};
      this.allTasks = Array.isArray(p.allTasks) ? p.allTasks : [];
      if (Array.isArray(p.executors)) this.executors = p.executors;
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.confirmDelete = false;
      this.menuBusy = false;
      this.cardMenuCursor = 0;
      this.popupRevealed = checking() || !isSmoothMotion();
      if (!this.popupRevealed) {
        cx.timer.after(16, (cx) => {
          if (!this.disposed) {
            this.popupRevealed = true;
            cx.notify();
          }
        });
      }
      return;
    }

    if (this.role === "quick-look") {
      const p = props() ?? {};
      this.qlTaskId = p.taskId;
      this.qlHistory = [];
      this.allTasks = Array.isArray(p.allTasks) ? p.allTasks : [];
      this.executors = Array.isArray(p.executors) ? p.executors : cachedExecutors(activeMachine);
      this.handle = cx.focus_handle();
      this.handle.focus();
      if (!checking()) this.load(cx);
      return;
    }

    if (this.role === "handoff") {
      const p = props() ?? {};
      const lang = getLang();
      this.handoffTask = p.task ?? null;
      this.executors = Array.isArray(p.executors) ? p.executors : cachedExecutors(activeMachine);
      this.handoffRole = pickDefaultReviewer(this.executors, this.handoffTask?.role)?.key ?? "";
      this.handoffOpenChanges = true;
      this.handoffNote = "";
      this.handoffBusy = false;
      this.handoffInput = InputState.new({ value: "", placeholder: tr(lang, "handoffNotePlaceholder") });
      this.handoffInput.on("change", (_e, cx) => {
        this.handoffNote = this.handoffInput.value();
        cx.notify();
      });
      this.handoffInput.on("submit", (_e, cx) => this.startHandoff(cx));
      this.handle = cx.focus_handle();
      cx.timer.after(80, () => this.handoffInput?.focus());
      if (!checking() && this.executors.filter((a) => a.installed && a.key !== "shell").length === 0) {
        this.refreshExecutors(cx, activeMachine);
      }
      return;
    }

    if (this.role === "archive") {
      const lang = getLang();
      this.archiveQuery = "";
      this.archiveBusy = false;
      this.confirmClearArchive = false;
      this.archiveSearchInput = InputState.new({ value: "", placeholder: tr(lang, "archiveSearchPlaceholder") });
      this.archiveSearchInput.on("change", (_e, cx) => {
        this.archiveQuery = this.archiveSearchInput.value();
        cx.notify();
      });
      this.handle = cx.focus_handle();
      this.handle.focus();
      if (!checking()) this.load(cx);
      return;
    }

    if (this.role === "space-picker") {
      const activeIdx = spaces().findIndex((s) => s.active);
      this.spaceCursor = activeIdx >= 0 ? activeIdx : 0;
      this.popupRevealed = checking() || !isSmoothMotion();
      if (!this.popupRevealed) {
        cx.timer.after(16, (cx) => {
          if (!this.disposed) {
            this.popupRevealed = true;
            cx.notify();
          }
        });
      }
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }

    if (this.role === "editor") {
      const p = props() ?? {};
      const existing = p.task ?? null;
      const lang = getLang();
      this.editingId = existing?.id ?? null;
      this.editingTask = existing;
      this.allTasks = Array.isArray(p.allTasks) ? p.allTasks : [];
      this.executors = Array.isArray(p.executors) && p.executors.length > 0 ? p.executors : cachedExecutors(activeMachine);

      const installedDefault = this.executors.find((a) => a.installed)?.key ?? "shell";
      this.titleText = existing?.title ?? String(p.initialTitle ?? "");
      this.descText = existing?.description ?? "";
      this.colValue = existing?.column ?? "todo";
      this.prioValue = existing?.priority ?? "medium";
      this.roleValue = existing?.role ?? installedDefault;
      this.spaceIdValue = existing?.spaceId ?? "";
      this.dependsOn = Array.isArray(existing?.dependsOn) ? [...existing.dependsOn] : [];
      this.hadLinkedTab = Boolean(existing?.tabName);
      this.unlinkRequested = false;
      this.error = "";
      this.confirmDelete = false;
      this.saving = false;

      this.titleFocused = true;
      this.descFocused = false;

      this.titleInput = InputState.new({ value: this.titleText, placeholder: tr(lang, "titlePlaceholder") });
      this.titleInput.on("change", (_e, cx) => {
        this.titleText = this.titleInput.value();
        this.error = "";
        cx.notify();
      });
      this.titleInput.on("submit", (_e, cx) => this.saveEditor(cx));
      this.titleInput.on("focus", (_e, cx) => { this.titleFocused = true; cx.notify(); });
      this.titleInput.on("blur", (_e, cx) => { this.titleFocused = false; cx.notify(); });

      this.descInput = TextareaState.new({
        value: this.descText,
        placeholder: tr(lang, "promptPlaceholder"),
        rows: 3,
      });
      this.descInput.on("change", (_e, cx) => {
        this.descText = this.descInput.value();
        cx.notify();
      });
      this.descInput.on("focus", (_e, cx) => { this.descFocused = true; cx.notify(); });
      this.descInput.on("blur", (_e, cx) => { this.descFocused = false; cx.notify(); });

      this.handle = cx.focus_handle();
      this.titleInput.focus();
      cx.timer.after(100, () => this.titleInput?.focus());
      if (!checking()) this.refreshExecutors(cx, activeMachine);
      return;
    }

    if (this.role === "shortcuts") {
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }

    if (this.role === "ai-planner") {
      const p = props() ?? {};
      const lang = getLang();
      this.aiMode = normalizeAiPlanMode(p.initialMode);
      this.aiText = "";
      this.aiError = "";
      this.aiFocused = true;
      this.aiLaunching = false;
      const localCached = cachedExecutors(null);
      this.executors =
        localCached.length > 0
          ? localCached
          : Array.isArray(p.executors) && p.executors.length > 0
            ? p.executors
            : [];
      this.aiExecutor = this.executors.find((a) => a.installed && a.key !== "shell")?.key ?? "";
      this.executorsLoading = this.executors.length === 0 && !checking();

      this.aiInput = TextareaState.new({ value: "", placeholder: tr(lang, "aiPlanPlaceholder"), rows: 5 });
      this.aiInput.on("change", (_e, cx) => {
        this.aiText = this.aiInput.value();
        this.aiError = "";
        cx.notify();
      });
      this.aiInput.on("focus", (_e, cx) => { this.aiFocused = true; cx.notify(); });
      this.aiInput.on("blur", (_e, cx) => { this.aiFocused = false; cx.notify(); });

      this.handle = cx.focus_handle();
      cx.timer.after(100, () => this.aiInput?.focus());
      if (!checking()) this.refreshExecutors(cx, null);
      return;
    }

    if (this.role === "board") {
      this.lastKnownRaw = null;
      this.folderWatch = null;
      this.undoStack = [];
      this.redoStack = [];
      this.undoBanner = null;
      this.undoBannerTimer = null;
      this.undoing = false;
      this.starterStripDismissed = false;
      this.lastRecordedRev = shared(REV_KEY) ?? 0;
      this.hasLoadedStore = false;
      this.watchingChange = false;
      this.lastWindowTitle = null;
      this.lastBadgeText = undefined;
      this.boardHandle = cx.focus_handle();
      this.selectedTaskId = null;
      this.hoveredCardId = null;
      this.colScrollHandles = checking()
        ? null
        : Object.fromEntries(COLUMNS.map((c) => [c.key, ScrollHandle.new()]));
    }

    if (!checking() && this.role === "board") {
      this.quickAddOpen = false;
      this.quickAddFocused = false;
      this.quickAddSaving = false;
      this.ageTickPending = false;
      this.ageTimer = null;
      this.quickAddInputs = {
        en: InputState.new({ value: "", placeholder: tr("en", "quickAddPlaceholder") }),
        zh: InputState.new({ value: "", placeholder: tr("zh", "quickAddPlaceholder") }),
      };
      for (const k of ["en", "zh"]) {
        const inp = this.quickAddInputs[k];
        inp.on("change", (_e, cx) => {
          const val = inp.value();
          const other = this.quickAddInputs?.[k === "en" ? "zh" : "en"];
          if (other && other.value() !== val) other.set_value(val);
          cx.notify();
        });
        inp.on("submit", (_e, cx) => this.submitQuickAdd(cx));
        inp.on("focus", (_e, cx) => { this.quickAddFocused = true; cx.notify(); });
        inp.on("blur", (_e, cx) => { this.quickAddFocused = false; cx.notify(); });
      }

      this.load(cx);
      this.refreshExecutors(cx, activeMachine);
      this.startFolderWatch(cx);
      cx.spawn(async (cx) => {
        for (;;) {
          const cmd = await nextCommand();
          if (cmd === "new") this.openEditor(null);
          else if (cmd === "ai_plan") this.openAiPlanner();
          else if (cmd === "search") setShared(FOCUS_SEARCH_KEY, Date.now());
          else if (cmd === "spaces") this.toggleSpacePicker();
          else if (cmd === "focus") this.boardHandle?.focus();
          else if (cmd === "shortcuts") this.openShortcutsOverlay();
          else if (cmd === "archive") this.openArchive();
          else if (cmd === "undo") {
            if (this.undoStack.length > 0) this.undoLastChange(cx);
            else notify({ title: tr(getLang(), "undoEmptyTitle"), body: tr(getLang(), "undoEmptyBody"), level: "info" });
          }
          else if (cmd === "redo") {
            if (this.redoStack.length > 0) this.redoLastChange(cx);
            else notify({ title: tr(getLang(), "redoEmptyTitle"), body: tr(getLang(), "redoEmptyBody"), level: "info" });
          }
          else if (cmd === "toggle_changes") this.toggleInspector("changes");
          else if (cmd === "toggle_files") this.toggleInspector("files");
          else if (cmd === "toggle_dock") this.toggleDock();
          else if (cmd === "toggle_density") this.toggleDensity();
          else if (cmd === "lang") setShared(LANG_KEY, getLang() === "zh" ? "en" : "zh");
          cx.notify();
        }
      });
    }
  }

  close() {
    this.disposed = true;
    if (this.role === "space-picker" && !checking()) {
      const overlayId = props()?.overlay;
      const openId = shared(SPACE_PICKER_OPEN_KEY);
      if (!openId || !overlayId || openId === overlayId || openId === "open") {
        setShared(SPACE_PICKER_OPEN_KEY, null);
      }
      setShared(SPACE_PICKER_CLOSED_AT_KEY, Date.now());
    }
    if (this.role === "board" && !checking()) {
      setBadge(null);
      setWindowTitle(null);
    }
    this.ageTickPending = false;
    try { this.ageTimer?.cancel?.(); } catch {}
    this.ageTimer = null;
    try { this.folderWatch?.cancel?.(); } catch {}
    this.folderWatch = null;
    try { this.undoBannerTimer?.cancel?.(); } catch {}
    this.undoBannerTimer = null;
    this.undoBanner = null;
    this.undoStack = [];
    this.redoStack = [];
    for (const h of Object.values(this.colScrollHandles ?? {})) {
      try { h.release(); } catch {}
    }
    this.colScrollHandles = null;
    this.quickAddOpen = false;
    this.quickAddFocused = false;
    this.quickAddSaving = false;
    for (const ref of ["quickAddInputs", "searchInputs", "titleInput", "descInput", "aiInput", "handoffInput", "archiveSearchInput"]) {
      const holder = this[ref];
      if (!holder) continue;
      const list = ref === "quickAddInputs" || ref === "searchInputs" ? Object.values(holder) : [holder];
      for (const inp of list) {
        try { inp.release(); } catch {}
      }
      this[ref] = null;
    }
  }

  refreshExecutors(cx, machine = null) {
    if (checking()) return;
    const where = machine ?? "";
    if (this.executors.length === 0) this.executorsLoading = true;
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: machine });
        if (Array.isArray(list)) {
          this.executors = list;
          if (this.role === "ai-planner") {
            const selected = list.find((a) => a.installed && a.key !== "shell" && a.key === this.aiExecutor);
            if (!selected) this.aiExecutor = list.find((a) => a.installed && a.key !== "shell")?.key ?? "";
          } else if (this.role === "handoff") {
            const selected = list.find((a) => a.installed && a.key !== "shell" && a.key === this.handoffRole);
            if (!selected) this.handoffRole = pickDefaultReviewer(list, this.handoffTask?.role)?.key ?? "";
          }
          setShared(KNOWN_CACHE_KEY, { ...(shared(KNOWN_CACHE_KEY) ?? {}), [where]: list });
        }
      } catch {
      } finally {
        this.executorsLoading = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  load(cx) {
    if (checking() || this.loading) return;
    this.loading = true;
    const revAtStart = shared(REV_KEY) ?? 0;
    this.lastRev = revAtStart;
    cx.spawn(async (cx) => {
      try {
        const { raw, data, corrupt } = await readStore();
        const mutation = shared(LAST_MUTATION_KEY);
        this.applyLoadedStore(data, corrupt ? this.lastKnownRaw : raw, cx, {
          rev: revAtStart,
          meta: mutation?.rev === revAtStart ? mutation : null,
        });
      } finally {
        this.loading = false;
        cx.notify();
        const latestRev = shared(REV_KEY) ?? 0;
        if (latestRev !== revAtStart) this.load(cx);
      }
    });
  }

  applyLoadedStore(nextStore, raw, cx, { rev = null, meta = null, isExternal = false, diff = null } = {}) {
    if (this.role !== "board") {
      this.store = nextStore;
      return;
    }
    if (
      !checking() &&
      !shared(WELCOME_SEEN_KEY) &&
      (nextStore.tasks.length > 0 || nextStore.archived.length > 0 || (Number(nextStore.nextSeq) || 1) > 1)
    ) {
      setShared(WELCOME_SEEN_KEY, true);
    }
    if (!this.hasLoadedStore) {
      this.store = nextStore;
      this.lastKnownRaw = raw;
      this.hasLoadedStore = true;
      this.lastRecordedRev = rev ?? (shared(REV_KEY) ?? 0);
      this.lastRev = this.lastRecordedRev;
      return;
    }

    const duplicateRev = !isExternal && rev !== null && rev === this.lastRecordedRev;
    if (!duplicateRev && hasStoreContentChanged(this.store, nextStore)) {
      if (isExternal) {
        this.undoStack = pushUndoEntry(this.undoStack, {
          snapshot: this.store,
          nextSnapshot: nextStore,
          kind: "external",
          diff,
          at: Date.now(),
        });
        this.redoStack = [];
        this.showUndoBanner(cx, 15_000);
      } else if (meta?.kind !== "undo" && meta?.kind !== "redo") {
        this.undoStack = pushUndoEntry(this.undoStack, {
          snapshot: this.store,
          nextSnapshot: nextStore,
          kind: meta?.kind || "change",
          id: meta?.id || "",
          count: meta?.count || 0,
          at: Date.now(),
        });
        this.redoStack = [];
        this.showUndoBanner(cx, 8_000);
      }
    }
    this.store = nextStore;
    if (raw !== undefined) this.lastKnownRaw = raw;
    if (rev !== null) {
      this.lastRecordedRev = rev;
      this.lastRev = rev;
    }
  }

  showUndoBanner(cx, duration, fallbackEntry = null) {
    const entry = this.undoStack[this.undoStack.length - 1] ?? fallbackEntry;
    if (this.disposed || !entry) return;
    this.undoBanner = {
      kind: entry.kind,
      id: entry.id,
      count: entry.count,
      diff: entry.diff,
      undid: this.undoStack.length === 0 && Boolean(fallbackEntry),
    };
    try { this.undoBannerTimer?.cancel?.(); } catch {}
    this.undoBannerTimer = cx.timer.after(duration, (cx) => {
      this.undoBannerTimer = null;
      this.undoBanner = null;
      if (!this.disposed) cx.notify();
    });
  }

  dismissUndoBanner(cx) {
    try { this.undoBannerTimer?.cancel?.(); } catch {}
    this.undoBannerTimer = null;
    this.undoBanner = null;
    cx.notify();
  }

  syncIfStale(cx) {
    if (checking()) return;
    const focusReq = shared(FOCUS_BOARD_KEY) ?? 0;
    if (focusReq !== this.lastBoardFocus) {
      this.lastBoardFocus = focusReq;
      this.boardHandle?.focus();
    }
    const rev = shared(REV_KEY) ?? 0;
    if (rev !== this.lastRev && !this.loading) {
      this.lastRev = rev;
      this.load(cx);
    }
  }

  startFolderWatch(cx) {
    if (checking() || this.disposed) return;
    cx.spawn(async (cx) => {
      const dir = normSlash(appHome());
      const dirKey = dir.toLowerCase();
      while (!this.disposed) {
        try {
          this.folderWatch = watchFolder(dir);
          const changed = await this.folderWatch;
          this.folderWatch = null;
          if (this.disposed) return;
          const paths = Array.isArray(changed) ? changed : [changed];
          const hit = paths.some((rawPath) => {
            const p = normSlash(rawPath).toLowerCase();
            return p === dirKey || p.endsWith("/kanban-tasks.json");
          });
          if (hit) await this.handleExternalChange(cx);
        } catch {
          this.folderWatch = null;
          if (this.disposed) return;
          await cx.sleep(3000);
        }
      }
    });
  }

  async handleExternalChange(cx) {
    if (this.watchingChange || this.disposed) return;
    this.watchingChange = true;
    const lang = getLang();
    try {
      await cx.sleep(120);
      if (this.disposed) return;
      const { raw, data, corrupt } = await readStore();
      if (raw === null || raw === this.lastKnownRaw) return;

      if (corrupt) {
        this.lastKnownRaw = raw;
        notify({ title: tr(lang, "errExternalCorruptTitle"), body: tr(lang, "errExternalCorruptBody"), level: "error" });
        cx.notify();
        return;
      }

      if (fingerprintText(raw) === shared(SELF_FP_KEY)) {
        const rev = shared(REV_KEY) ?? null;
        const mutation = shared(LAST_MUTATION_KEY);
        this.applyLoadedStore(data, raw, cx, {
          rev,
          meta: mutation?.rev === rev ? mutation : null,
        });
        cx.notify();
        return;
      }

      const diff = summarizeStoreDiff(this.store, data);
      const nextRev = Date.now() + Math.random();
      setShared(REV_KEY, nextRev);
      this.applyLoadedStore(data, raw, cx, { rev: nextRev, isExternal: true, diff });
      cx.notify();
    } finally {
      this.watchingChange = false;
    }
  }

  undoLastChange(cx) {
    if (this.undoing || this.undoStack.length === 0) return;
    const popped = popUndoEntry(this.undoStack);
    const entry = popped.entry;
    const beforeUndo = cloneStoreSnapshot(this.store);
    const snap = cloneStoreSnapshot(entry.snapshot);
    this.undoing = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        const updated = await mutateStore((data) => {
          data.version = 2;
          data.nextSeq = snap.nextSeq;
          data.tasks = snap.tasks;
          data.archived = snap.archived;
        }, lang, { kind: "undo" });
        if (updated !== null) {
          this.undoStack = popped.stack;
          this.redoStack = pushUndoEntry(this.redoStack, {
            snapshot: beforeUndo,
            kind: entry.kind,
            id: entry.id,
            count: entry.count,
            diff: entry.diff,
            at: Date.now(),
          });
          const rev = shared(REV_KEY) ?? this.lastRecordedRev;
          this.applyLoadedStore(updated, undefined, cx, { rev, meta: { kind: "undo" } });
          this.lastRecordedRev = rev;
          this.lastRev = rev;
          this.showUndoBanner(cx, 6_000, entry);
          notify({
            title: tr(lang, "undoDoneTitle"),
            body: tr(lang, "undoDoneBody", { action: undoActionLabel(lang, entry) }),
            level: "info",
          });
        }
      } finally {
        this.undoing = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  redoLastChange(cx) {
    if (this.undoing || this.redoStack.length === 0) return;
    const popped = popUndoEntry(this.redoStack);
    const entry = popped.entry;
    const beforeRedo = cloneStoreSnapshot(this.store);
    const snap = cloneStoreSnapshot(entry.snapshot);
    this.undoing = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        const updated = await mutateStore((data) => {
          data.version = 2;
          data.nextSeq = snap.nextSeq;
          data.tasks = snap.tasks;
          data.archived = snap.archived;
        }, lang, { kind: "redo" });
        if (updated !== null) {
          this.redoStack = popped.stack;
          this.undoStack = pushUndoEntry(this.undoStack, {
            snapshot: beforeRedo,
            kind: entry.kind,
            id: entry.id,
            count: entry.count,
            diff: entry.diff,
            at: Date.now(),
          });
          const rev = shared(REV_KEY) ?? this.lastRecordedRev;
          this.applyLoadedStore(updated, undefined, cx, { rev, meta: { kind: "redo" } });
          this.lastRecordedRev = rev;
          this.lastRev = rev;
          this.showUndoBanner(cx, 6_000);
          notify({
            title: tr(lang, "redoDoneTitle"),
            body: tr(lang, "redoDoneBody", { action: undoActionLabel(lang, entry) }),
            level: "info",
          });
        }
      } finally {
        this.undoing = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  isDockCollapsed() {
    const root = layout();
    return Boolean(findNode(root, "dock-sheet")?.hidden ?? findNode(root, "live-terminals")?.hidden);
  }

  currentWorkspaceMode() {
    if (this.isDockCollapsed()) return "board";
    return shared(WORKSPACE_MODE_KEY) === "terminal" ? "terminal" : "split";
  }

  setWorkspaceMode(mode) {
    const m = normalizeWorkspaceMode(mode);
    const dockId = findNode(layout(), "dock-sheet") ? "dock-sheet" : "live-terminals";
    setShared(WORKSPACE_MODE_KEY, m);
    if (m === "board") {
      run("layout.hide", { id: dockId });
      run("layout.resize", { id: "workspace", px: 54 });
    } else if (m === "split") {
      setShared(LAST_EXPANDED_MODE_KEY, "split");
      run("layout.show", { id: dockId });
      run("layout.resize", { id: "kanban-board", weight: 58 });
      run("layout.resize", { id: "workspace", weight: 42 });
    } else {
      setShared(LAST_EXPANDED_MODE_KEY, "terminal");
      run("layout.show", { id: dockId });
      run("layout.resize", { id: "kanban-board", weight: 28 });
      run("layout.resize", { id: "workspace", weight: 72 });
    }
  }

  activeInspectorTab() {
    if (this.isDockCollapsed()) return null;
    const root = layout();
    const inspector = findNode(root, "inspector");
    if (!inspector || inspector.hidden) return null;
    const body = findNode(root, "inspector-body");
    return body?.active === "inspector-files" ? "files" : "changes";
  }

  toggleInspector(tab) {
    if (!findNode(layout(), "inspector")) return;
    const child = tab === "files" ? "inspector-files" : "inspector-changes";
    if (this.isDockCollapsed()) {
      this.expandDock();
    } else if (this.activeInspectorTab() === tab) {
      run("layout.hide", { id: "inspector" });
      return;
    }
    run("layout.select", { stack: "inspector-body", child });
    run("layout.show", { id: "inspector" });
  }

  toggleDensity() {
    const optDensity = readLayoutOptions().card_density;
    const isCompact = resolveEffectiveDensity(shared(DENSITY_KEY), optDensity) === "compact";
    setShared(DENSITY_KEY, { density: isCompact ? "comfortable" : "compact", fromOption: optDensity });
  }

  expandDock() {
    if (this.isDockCollapsed()) {
      this.setWorkspaceMode(shared(LAST_EXPANDED_MODE_KEY) === "terminal" ? "terminal" : "split");
    }
  }

  toggleDock() {
    if (this.isDockCollapsed()) this.expandDock();
    else this.setWorkspaceMode("board");
  }

  activeQuickAddInput() {
    return this.quickAddInputs?.[getLang()] ?? this.quickAddInputs?.en ?? null;
  }

  focusQuickAdd() {
    if (!this.quickAddOpen || this.disposed) return;
    this.activeQuickAddInput()?.focus();
  }

  closeQuickAdd() {
    this.quickAddOpen = false;
    this.quickAddFocused = false;
  }

  toggleQuickAdd(cx) {
    if (this.quickAddOpen) {
      this.closeQuickAdd();
      cx.notify();
      return;
    }
    this.quickAddOpen = true;
    this.focusQuickAdd();
    cx.notify();
    if (!checking()) {
      cx.timer.after(40, () => this.focusQuickAdd());
    }
  }

  clearQuickAddDraft() {
    for (const inp of Object.values(this.quickAddInputs ?? {})) {
      try { inp.set_value(""); } catch {}
    }
  }

  submitQuickAdd(cx) {
    if (this.quickAddSaving) return;
    const lang = getLang();
    const title = String(this.activeQuickAddInput()?.value() ?? "").trim();
    if (!title) return;

    const scopeIsSpace = shared(SCOPE_KEY) === "space";
    const activeSpace = scopeIsSpace ? (spaces().find((s) => s.active) ?? null) : null;
    const role = this.executors.find((a) => a.installed)?.key ?? "shell";
    const boundFolder = activeSpace ? spaceFolderOf(activeSpace, panes()) : "";

    this.quickAddSaving = true;
    cx.spawn(async (cx) => {
      try {
        const meta = { kind: "create", id: "" };
        const updated = await mutateStore((data) => {
          const now = Date.now();
          const id = `T-${data.nextSeq}`;
          meta.id = id;
          data.nextSeq += 1;
          data.tasks.unshift({
            id,
            title,
            description: "",
            column: "todo",
            priority: "medium",
            role,
            spaceId: activeSpace ? activeSpace.id : "",
            spaceName: activeSpace ? activeSpace.name : "",
            folder: boundFolder,
            dependsOn: [],
            tabName: "",
            runCount: 0,
            createdAt: now,
            updatedAt: now,
          });
        }, lang, meta);
        if (updated) {
          this.clearQuickAddDraft();
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          cx.notify();
        }
      } finally {
        this.quickAddSaving = false;
        this.focusQuickAdd();
      }
    });
  }

  openQuickAddEditor(cx) {
    const draft = String(this.activeQuickAddInput()?.value() ?? "").trim();
    this.closeQuickAdd();
    this.openEditor(null, draft);
    cx.notify();
  }

  clearDragState(cx = null) {
    const hadVisibleDrag = Boolean(this.dragTaskId);
    this.dragArmedId = null;
    this.dragArmedCol = null;
    this.dragStartPos = null;
    this.dragTaskId = null;
    this.dragOriginCol = null;
    this.dragOverCol = null;
    this.dragOverTaskId = null;
    if (hadVisibleDrag && cx) cx.notify();
  }

  promoteArmedDrag(e, cx) {
    if (!this.dragArmedId || this.dragTaskId) return;
    if (e.pressed_button !== "left") {
      this.clearDragState(cx);
      return;
    }
    if (!hasExceededDragDeadzone(this.dragStartPos, e.position, 5)) return;
    this.dragTaskId = this.dragArmedId;
    this.dragOriginCol = this.dragArmedCol;
    this.dragOverCol = this.dragArmedCol;
    this.dragOverTaskId = null;
    cx.notify();
  }

  openCardMenu(task, live, unmet) {
    const isDoneCol = task.column === "done";
    const runtimeRows =
      Number(!isDoneCol) +
      Number(!isDoneCol && live?.status === "blocked" && Boolean(live.address)) +
      Number(task.column === "in_progress" && live?.status === "done") +
      Number(isDoneCol && Boolean(live)) +
      Number(isDoneCol);
    const operationRows =
      4 +
      Number(task.column === "in_progress" || task.column === "in_review") +
      Number(!isDoneCol) +
      Number(Boolean(task.tabName));
    const cardWidth = 256;
    const padX = 8;
    const padTop = 2;
    const padBottom = 16;
    const cardHeight = 164 + (runtimeRows + operationRows) * 32;
    openOverlay({
      mod: "kanban",
      kind: "popup",
      frame: "none",
      at: "pointer",
      width: cardWidth + padX * 2,
      height: cardHeight + padTop + padBottom,
      props: {
        role: "card-menu",
        cardWidth,
        cardHeight,
        padX,
        padTop,
        padBottom,
        task,
        live,
        unmet,
        allTasks: this.store.tasks,
        executors: this.executors,
      },
    });
  }

  openQuickLook(task) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 560,
      height: 520,
      props: { role: "quick-look", taskId: task.id, allTasks: this.store.tasks.length > 0 ? this.store.tasks : (this.allTasks ?? []), executors: this.executors },
    });
  }

  openHandoff(task) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 460,
      height: 370,
      props: { role: "handoff", task, executors: this.executors },
    });
  }

  openArchive() {
    openOverlay({ mod: "kanban", kind: "dialog", width: 540, height: 470, props: { role: "archive" } });
  }

  openEditor(task = null, initialTitle = "", allTasks = null) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 540,
      height: task ? 610 : 560,
      props: {
        role: "editor",
        task,
        initialTitle,
        allTasks: Array.isArray(allTasks) ? allTasks : this.store.tasks,
        executors: this.executors,
      },
    });
  }

  openAiPlanner(initialMode = "plan") {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 540,
      height: 470,
      props: { role: "ai-planner", initialMode, executors: this.executors, taskCount: this.store.tasks.length },
    });
  }

  openShortcutsOverlay() {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 460,
      height: 616,
      props: { role: "shortcuts" },
    });
  }

  launchAiPlanner(cx) {
    if (this.aiLaunching) return;
    const lang = getLang();
    const mode = normalizeAiPlanMode(this.aiMode);
    const instruction = String(this.aiText ?? "").trim();
    const installedAgents = this.executors.filter((a) => a.installed && a.key !== "shell");
    const agent = installedAgents.find((a) => a.key === this.aiExecutor) ?? null;

    if (mode === "plan" && !instruction) {
      this.aiError = tr(lang, "aiErrEmptyInstruction");
      cx.notify();
      return;
    }
    if (!agent || !Array.isArray(agent.run) || agent.run.length === 0) {
      this.aiError = tr(lang, "aiErrNoAgent");
      cx.notify();
      return;
    }

    const allSpaces = spaces();
    const activeSpace = allSpaces.find((s) => s.active) ?? null;
    const localSpace =
      activeSpace && !activeSpace.machine ? activeSpace : (allSpaces.find((s) => !s.machine) ?? null);
    const folder = spaceFolderOf(localSpace, panes());
    const prompt = buildAiPlannerPrompt({
      mode,
      instruction,
      storeFilePath: storePath(),
      activeSpace: localSpace ? { id: localSpace.id, name: localSpace.name, folder } : null,
      executors: installedAgents,
      taskCount: props()?.taskCount ?? 0,
    });

    this.aiLaunching = true;
    this.expandDock();
    const extra = { argv: agent.run, task: prompt, ...(folder ? { folder } : {}) };
    if (localSpace) {
      run("tab.new", { name: tr(lang, "aiTabName"), space: localSpace.id, ...extra });
    } else {
      run("space.new", { tab: tr(lang, "aiTabName"), ...extra });
    }
    closeOverlay(props()?.overlay);
  }

  toggleSpacePicker(bounds = null, macInset = null, zoom = null) {
    const openId = shared(SPACE_PICKER_OPEN_KEY);
    if (openId) {
      if (typeof openId === "string" && openId !== "open") closeOverlay(openId);
      if (!checking()) {
        setShared(SPACE_PICKER_OPEN_KEY, null);
        setShared(SPACE_PICKER_CLOSED_AT_KEY, Date.now());
      }
      return;
    }
    const closedAt = Number(shared(SPACE_PICKER_CLOSED_AT_KEY) ?? 0);
    if (bounds && closedAt > 0 && Date.now() - closedAt < 180) return;

    const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : (Number(settings()?.zoom) || 1);
    const safeInset = typeof macInset === "number" && Number.isFinite(macInset) ? macInset : headerMacInset(safeZoom);
    const cached = shared(SPACE_TRIGGER_BOUNDS_KEY);
    const cachedMatchesZoom =
      cached &&
      typeof cached === "object" &&
      Math.abs((Number(cached.zoom) || 0) - safeZoom) < 0.001 &&
      Math.abs((Number(cached.macInset) || 14) - safeInset) < 0.001;
    const effectiveBounds = bounds ?? (cachedMatchesZoom ? cached : null);
    if (bounds && !checking()) {
      setShared(SPACE_TRIGGER_BOUNDS_KEY, {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        zoom: safeZoom,
        macInset: safeInset,
      });
    }

    const spec = computeSpacePickerLayout({
      spaceCount: spaces().length,
      bounds: effectiveBounds,
      macInset: safeInset,
      zoom: safeZoom,
    });
    const id = openOverlay({
      mod: "kanban",
      kind: "popup",
      frame: "none",
      at: spec.at,
      width: spec.overlayWidth,
      height: spec.overlayHeight,
      props: {
        role: "space-picker",
        cardWidth: spec.cardWidth,
        cardHeight: spec.cardHeight,
        padLeft: spec.padLeft,
        padRight: spec.padRight,
        padTop: spec.padTop,
        padBottom: spec.padBottom,
        spaceTaskCounts: countOpenTasksBySpace(this.store?.tasks ?? []),
      },
    });
    if (!checking()) setShared(SPACE_PICKER_OPEN_KEY, id || "open");
  }

  activateSpaceEntry(entry, overlayId, lang) {
    closeOverlay(overlayId);
    if (!entry) return;
    if (entry.kind === "space") {
      run("space.select", { id: entry.space.id });
    } else if (entry.kind === "open_folder") {
      pickFolder({ prompt: tr(lang, "pickFolderPrompt") }).then((folder) => {
        if (folder) run("space.new", { folder });
      });
    } else if (entry.kind === "new_space") {
      run("space.new");
    }
  }

  openNewMenu(bounds = null) {
    const at = computeDockMenuAnchor(bounds, { zoom: Number(settings()?.zoom) || 1 });
    openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512, ...(at ? { at } : {}) });
  }

  moveTask(cx, taskId, targetCol, beforeTaskId = null) {
    const lang = getLang();
    cx.spawn(async (cx) => {
      let blocked = [];
      const updated = await mutateStore((data) => {
        const res = moveOrReorderTask(data, taskId, targetCol, beforeTaskId);
        blocked = res.blocked;
        return res.changed;
      }, lang, { kind: "move", id: taskId });
      if (blocked.length > 0) {
        notify({
          title: tr(lang, "warnBlockedTitle", { id: taskId }),
          body: tr(lang, "warnBlockedBody", { deps: blocked.join(", ") }),
          level: "warning",
        });
      }
      if (updated) {
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "move", id: taskId },
        });
        if (!this.disposed) cx.notify();
      }
    });
  }

  stepTask(cx, task, delta) {
    const idx = COLUMNS.findIndex((c) => c.key === task.column);
    const next = COLUMNS[idx + delta];
    if (next) this.moveTask(cx, task.id, next.key);
  }

  archiveDone(cx) {
    const lang = getLang();
    if (!this.confirmArchive) {
      this.confirmArchive = true;
      cx.notify();
      cx.timer.after(3500, (cx) => {
        if (this.confirmArchive) {
          this.confirmArchive = false;
          cx.notify();
        }
      });
      return;
    }
    this.confirmArchive = false;
    cx.spawn(async (cx) => {
      let count = 0;
      let archivedTasks = [];
      const meta = { kind: "archive", count: 0 };
      const updated = await mutateStore((data) => {
        archivedTasks = data.tasks.filter((t) => t.column === "done");
        count = archiveDoneTasks(data);
        meta.count = count;
        return count > 0;
      }, lang, meta);
      if (updated && count > 0) {
        for (const t of archivedTasks) closeLinkedTerminal(t);
        this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
        notify({
          title: tr(lang, "archivedNoticeTitle"),
          body: tr(lang, "archivedNoticeBody", { count }),
          level: "info",
        });
        cx.notify();
      }
    });
  }

  restoreArchiveTask(cx, taskId) {
    if (this.archiveBusy) return;
    this.archiveBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      let restored = null;
      const updated = await mutateStore((data) => {
        restored = restoreArchivedTask(data, taskId);
        return Boolean(restored);
      }, lang, { kind: "restore", id: taskId });
      this.archiveBusy = false;
      if (updated && restored) {
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "restore", id: taskId },
        });
        notify({ title: tr(lang, "archiveRestored", { id: taskId }), level: "info" });
      }
      if (!this.disposed) cx.notify();
    });
  }

  deleteArchiveTask(cx, taskId) {
    if (this.archiveBusy) return;
    this.archiveBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      let removed = false;
      const updated = await mutateStore((data) => {
        removed = removeArchivedTask(data, taskId);
        return removed;
      }, lang, { kind: "archive_delete", id: taskId });
      this.archiveBusy = false;
      if (updated && removed) {
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "archive_delete", id: taskId },
        });
        notify({ title: tr(lang, "archiveDeleted", { id: taskId }), level: "info" });
      }
      if (!this.disposed) cx.notify();
    });
  }

  clearArchive(cx) {
    if (this.archiveBusy) return;
    if (!this.confirmClearArchive) {
      this.confirmClearArchive = true;
      cx.notify();
      cx.timer.after(3500, (cx) => {
        if (this.confirmClearArchive) {
          this.confirmClearArchive = false;
          if (!this.disposed) cx.notify();
        }
      });
      return;
    }
    this.archiveBusy = true;
    this.confirmClearArchive = false;
    const lang = getLang();
    cx.spawn(async (cx) => {
      const meta = { kind: "archive_clear", count: 0 };
      const updated = await mutateStore((data) => {
        if (data.archived.length === 0) return false;
        meta.count = data.archived.length;
        data.archived = [];
      }, lang, meta);
      this.archiveBusy = false;
      if (updated) {
        this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
        notify({ title: tr(lang, "archiveCleared"), level: "info" });
      }
      if (!this.disposed) cx.notify();
    });
  }

  dismissWelcome(cx) {
    if (!checking()) setShared(WELCOME_SEEN_KEY, true);
    cx?.notify?.();
  }

  seedStarterTasks(cx) {
    const lang = getLang();
    const activeSpace = spaces().find((s) => s.active) ?? null;
    const boundFolder = activeSpace ? spaceFolderOf(activeSpace, panes()) : "";
    if (!checking()) setShared(WELCOME_SEEN_KEY, true);
    this.starterStripDismissed = false;
    cx.spawn(async (cx) => {
      let seeded = false;
      const updated = await mutateStore((data) => {
        if (data.tasks.length > 0 || data.archived.length > 0) return false;
        const starter = buildStarterTasks({ lang, space: activeSpace, folder: boundFolder, executors: this.executors });
        data.tasks.push(...starter);
        data.nextSeq = Math.max(data.nextSeq, 5);
        seeded = true;
      }, lang, { kind: "starter", count: 4 });
      if (updated && seeded) {
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "starter", count: 4 },
        });
        notify({ title: tr(lang, "starterNotice"), level: "info" });
        if (!this.disposed) cx.notify();
      }
    });
  }

  clearStarterSamples(cx) {
    const lang = getLang();
    cx.spawn(async (cx) => {
      let removed = [];
      const meta = { kind: "clear_starter", count: 0 };
      const updated = await mutateStore((data) => {
        const res = clearStarterTasks(data);
        removed = res.removed;
        meta.count = res.count;
        return res.count > 0;
      }, lang, meta);
      if (updated && removed.length > 0) {
        for (const task of removed) closeLinkedTerminal(task);
        this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
        notify({ title: tr(lang, "starterClearedNotice", { count: removed.length }), level: "info" });
        if (!this.disposed) cx.notify();
      }
    });
  }

  resolveArgvForTask(task, machine) {
    if (!task.role || task.role === "shell") return { ok: true, argv: null, name: tr(getLang(), "shellName") };
    const list = this.executors.length > 0 ? this.executors : cachedExecutors(machine);
    const hit = list.find((a) => a.key === task.role);
    if (hit && hit.installed && Array.isArray(hit.run) && hit.run.length > 0) {
      return { ok: true, argv: hit.run, name: hit.name };
    }
    return { ok: false, argv: null, name: executorLabel(task.role, list, getLang()) };
  }

  runOrFocusTask(cx, task, live, unmetDeps, overlayId = null) {
    const lang = getLang();
    if (live) {
      this.expandDock();
      if (live.kind === "agent" && live.address) {
        run("agent.focus", { terminal: live.address });
      } else {
        run("space.select", { id: live.spaceId });
        run("tab.select", { id: live.tabId });
      }
      if (overlayId) closeOverlay(overlayId);
      return;
    }

    if (unmetDeps.length > 0) {
      notify({
        title: tr(lang, "warnBlockedTitle", { id: task.id }),
        body: tr(lang, "warnBlockedBody", { deps: unmetDeps.join(", ") }),
        level: "warning",
      });
      if (overlayId) closeOverlay(overlayId);
      return;
    }

    cx.spawn(async (cx) => {
      const allSpaces = spaces();
      const allPanes = panes();
      const targetSpace =
        (task.spaceId ? allSpaces.find((s) => s.id === task.spaceId) : null) ||
        allSpaces.find((s) => s.active) ||
        allSpaces[0] ||
        null;

      const machine = targetSpace?.machine ?? null;
      if (this.executors.length === 0) {
        try {
          const fresh = await knownAgents({ on: machine });
          if (Array.isArray(fresh)) this.executors = fresh;
        } catch {}
      }

      const resolved = this.resolveArgvForTask(task, machine);
      if (!resolved.ok) {
        notify({
          title: tr(lang, "warnMissingAgentTitle"),
          body: tr(lang, "warnMissingAgentBody", { name: resolved.name }),
          level: "warning",
        });
        return;
      }

      let chosenFolder = targetSpace ? spaceFolderOf(targetSpace, allPanes) : task.folder;
      if (!targetSpace && !chosenFolder) {
        const picked = await pickFolder({ prompt: tr(lang, "pickTaskFolderPrompt", { id: task.id }) });
        if (!picked) return;
        chosenFolder = picked;
      }

      this.expandDock();
      const tabName = buildTabName(task);
      const desc = (task.description ?? "").trim();
      const promptMsg = resolved.argv && desc ? `${task.id}: ${task.title}\n\n${desc}` : "";

      if (targetSpace) {
        const args = { name: tabName, space: targetSpace.id };
        if (resolved.argv) args.argv = resolved.argv;
        if (chosenFolder) args.folder = chosenFolder;
        if (promptMsg) args.task = promptMsg;
        run("tab.new", args);
      } else {
        const args = { folder: chosenFolder, tab: tabName };
        if (resolved.argv) args.argv = resolved.argv;
        if (promptMsg) args.task = promptMsg;
        run("space.new", args);
      }

      const nextCol =
        task.column === "todo"
          ? isReviewExecutor(task.role, this.executors)
            ? "in_review"
            : "in_progress"
          : task.column;

      const updated = await mutateStore((data) => {
        const item = data.tasks.find((t) => t.id === task.id);
        if (!item) return false;
        item.tabName = tabName;
        item.column = nextCol;
        item.runCount = (item.runCount ?? 0) + 1;
        if (targetSpace) {
          item.spaceId = targetSpace.id;
          item.spaceName = targetSpace.name;
        }
        if (chosenFolder) item.folder = chosenFolder;
        item.updatedAt = Date.now();
      }, lang, { kind: "run", id: task.id });
      if (updated) {
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "run", id: task.id },
        });
        if (!this.disposed) cx.notify();
      }
      if (overlayId) closeOverlay(overlayId);
    });
  }

  startHandoff(cx) {
    if (this.handoffBusy) return;
    const task = this.handoffTask;
    const lang = getLang();
    const reviewer = this.executors.find(
      (agent) => agent.key === this.handoffRole && agent.installed && agent.key !== "shell" && Array.isArray(agent.run),
    );
    if (!task || !reviewer) {
      notify({ title: tr(lang, "handoffNoReviewer"), level: "warning" });
      cx.notify();
      return;
    }
    const targetSpace = spaces().find((space) => space.id === task.spaceId) ?? spaces().find((space) => space.active);
    if (!targetSpace) {
      notify({ title: tr(lang, "noSpace"), level: "warning" });
      return;
    }
    const targetFolder = spaceFolderOf(targetSpace, panes()) || task.folder || "";
    const reviewTab = buildReviewTabName(task);
    const reviewPrompt = buildReviewerPrompt(task, this.handoffNote);
    const overlayId = props()?.overlay;
    this.handoffBusy = true;
    cx.spawn(async (cx) => {
      let handedOff = false;
      const updated = await mutateStore((data) => {
        const item = data.tasks.find((candidate) => candidate.id === task.id);
        if (!item) return false;
        handedOff = true;
        item.column = "in_review";
        item.role = reviewer.key;
        item.tabName = reviewTab;
        item.runCount = (item.runCount ?? 0) + 1;
        item.updatedAt = Date.now();
      }, lang, { kind: "handoff", id: task.id });
      this.handoffBusy = false;
      if (!updated || !handedOff) {
        if (!this.disposed) cx.notify();
        return;
      }
      this.applyLoadedStore(updated, undefined, cx, {
        rev: shared(REV_KEY) ?? null,
        meta: { kind: "handoff", id: task.id },
      });
      this.expandDock();
      if (this.handoffOpenChanges && findNode(layout(), "inspector")) {
        run("layout.select", { stack: "inspector-body", child: "inspector-changes" });
        run("layout.show", { id: "inspector" });
      }
      run("tab.new", {
        name: reviewTab,
        space: targetSpace.id,
        ...(targetFolder ? { folder: targetFolder } : {}),
        argv: reviewer.run,
        task: reviewPrompt,
        focus: true,
      });
      notify({ title: tr(lang, "handoffStarted", { id: task.id, name: reviewer.name ?? reviewer.key }), level: "info" });
      if (overlayId) closeOverlay(overlayId);
    });
  }

  launchInWorktree(cx, task, overlayId = null) {
    if (this.worktreeBusy) return;
    const lang = getLang();
    const targetSpace = spaces().find((space) => space.id === task.spaceId) ?? spaces().find((space) => space.active);
    if (!targetSpace) {
      notify({ title: tr(lang, "worktreeNoSpace"), level: "warning" });
      if (overlayId) closeOverlay(overlayId);
      return;
    }
    const branch = buildWorktreeBranchName(task);
    const tabName = buildTabName(task);
    const agent = this.executors.find((candidate) => candidate.key === task.role && candidate.installed && Array.isArray(candidate.run));
    if (task.description?.trim()) {
      cx.write_to_clipboard(task.description);
      notify({ title: tr(lang, "worktreePromptCopied"), level: "info" });
    }
    this.worktreeBusy = true;
    cx.spawn(async (cx) => {
      let linked = false;
      const updated = await mutateStore((data) => {
        const item = data.tasks.find((candidate) => candidate.id === task.id);
        if (!item) return false;
        linked = true;
        item.tabName = tabName;
        item.updatedAt = Date.now();
      }, lang, { kind: "worktree", id: task.id });
      this.worktreeBusy = false;
      if (!updated || !linked) return;
      this.applyLoadedStore(updated, undefined, cx, {
        rev: shared(REV_KEY) ?? null,
        meta: { kind: "worktree", id: task.id },
      });
      if (overlayId) closeOverlay(overlayId);
      openOverlay({
        mod: "worktree",
        kind: "dialog",
        props: {
          space: targetSpace.id,
          action: "new",
          branch,
          tab: tabName,
          ...(agent ? { argv: agent.run } : {}),
        },
      });
    });
  }

  saveEditor(cx) {
    if (this.saving) return;
    const lang = getLang();
    const title = this.titleText.trim();
    if (!title) {
      this.error = tr(lang, "errEmptyTitle");
      cx.notify();
      return;
    }
    this.saving = true;
    this.error = "";
    cx.notify();

    const allSpaces = spaces();
    const allPanes = panes();
    const chosenSpace = this.spaceIdValue ? allSpaces.find((s) => s.id === this.spaceIdValue) : null;
    const spaceId = chosenSpace ? chosenSpace.id : "";
    const spaceName = chosenSpace ? chosenSpace.name : "";
    const folder = chosenSpace ? spaceFolderOf(chosenSpace, allPanes) : "";
    const overlayId = props()?.overlay;

    cx.spawn(async (cx) => {
      const meta = {
        kind: this.editingId ? (this.unlinkRequested ? "unlink" : "edit") : "create",
        id: this.editingId ?? "",
      };
      const updated = await mutateStore((data) => {
        const now = Date.now();
        if (this.editingId) {
          const item = data.tasks.find((t) => t.id === this.editingId);
          if (!item) return false;
          const validDeps = this.dependsOn.filter(
            (d) => d !== item.id && data.tasks.some((x) => x.id === d) && !wouldCycle(data.tasks, item.id, d),
          );
          item.title = title;
          item.description = this.descText.trim();
          item.column = this.colValue;
          item.priority = this.prioValue;
          item.role = this.roleValue || "shell";
          item.spaceId = spaceId;
          item.spaceName = spaceName;
          if (folder) item.folder = folder;
          item.dependsOn = validDeps;
          if (this.unlinkRequested) item.tabName = "";
          delete item.starter;
          item.updatedAt = now;
        } else {
          const id = `T-${data.nextSeq}`;
          meta.id = id;
          data.nextSeq += 1;
          const validDeps = this.dependsOn.filter((d) => data.tasks.some((x) => x.id === d));
          data.tasks.unshift({
            id,
            title,
            description: this.descText.trim(),
            column: "todo",
            priority: this.prioValue,
            role: this.roleValue || "shell",
            spaceId,
            spaceName,
            folder,
            dependsOn: validDeps,
            tabName: "",
            runCount: 0,
            createdAt: now,
            updatedAt: now,
          });
        }
      }, lang, meta);
      this.saving = false;
      if (updated && overlayId) closeOverlay(overlayId);
      else cx.notify();
    });
  }

  deleteEditorTask(cx) {
    if (!this.editingId || this.saving) return;
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      cx.notify();
      return;
    }
    this.saving = true;
    const targetId = this.editingId;
    const targetTask = this.editingTask;
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let removedTask = targetTask;
      const updated = await mutateStore((data) => {
        const found = data.tasks.find((t) => t.id === targetId);
        if (!found) return false;
        removedTask = found;
        data.tasks = data.tasks
          .filter((t) => t.id !== targetId)
          .map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).filter((d) => d !== targetId) }));
      }, getLang(), { kind: "delete", id: targetId });
      this.saving = false;
      if (updated) {
        closeLinkedTerminal(removedTask);
        if (overlayId) closeOverlay(overlayId);
      } else {
        cx.notify();
      }
    });
  }

  setCardMenuPriority(cx, task, priority) {
    if (this.menuBusy) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let changed = false;
      const updated = await mutateStore((data) => {
        const item = data.tasks.find((t) => t.id === task.id);
        if (!item) return false;
        item.priority = priority;
        item.updatedAt = Date.now();
        changed = true;
      }, lang, { kind: "edit", id: task.id });
      if (updated && changed) {
        if (!this.disposed && overlayId) closeOverlay(overlayId);
      } else {
        this.menuBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  duplicateCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let copy = null;
      const updated = await mutateStore((data) => {
        copy = duplicateTaskInStore(data, task.id);
        return Boolean(copy);
      }, lang, { kind: "duplicate", id: task.id });
      if (updated && copy) {
        if (!this.disposed && overlayId) closeOverlay(overlayId);
      } else {
        this.menuBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  unlinkCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let changed = false;
      const updated = await mutateStore((data) => {
        const item = data.tasks.find((t) => t.id === task.id);
        if (!item) return false;
        item.tabName = "";
        item.updatedAt = Date.now();
        changed = true;
      }, lang, { kind: "unlink", id: task.id });
      if (updated && changed) {
        if (!this.disposed && overlayId) closeOverlay(overlayId);
      } else {
        this.menuBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  deleteCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      cx.notify();
      return;
    }
    this.menuBusy = true;
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let removed = null;
      const updated = await mutateStore((data) => {
        removed = data.tasks.find((t) => t.id === task.id) ?? null;
        if (!removed) return false;
        data.tasks = data.tasks
          .filter((t) => t.id !== task.id)
          .map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).filter((depId) => depId !== task.id) }));
      }, getLang(), { kind: "delete", id: task.id });
      if (updated && removed) {
        closeLinkedTerminal(removed);
        if (!this.disposed && overlayId) closeOverlay(overlayId);
      } else {
        this.menuBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  // iOS solid segmented control (no frosted glass, crisp elevated active thumb).
  segmented(t, id, items, opts = {}) {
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

  headerBtn(t, id, iconPath, label, tooltipText, onClick, opts = {}) {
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

  ghostIconBtn(t, id, iconPath, tooltipText, onClick, opts = {}) {
    const stop = (_e, cx) => cx.stop_propagation();
    return h_flex()
      .id(id)
      .size(opts.size ?? 24)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_color(opts.color ?? t.dim)
      .cursor_pointer()
      .tooltip(tooltipText)
      .hover((s) => s.bg(t.hover).text_color(opts.hoverColor ?? t.foreground))
      .active((s) => s.opacity(0.76))
      .on_mouse_down("left", (e, cx) => {
        stop(e, cx);
        opts.onMouseDown?.(e, cx);
      })
      .on_click(onClick)
      .child(svg(iconPath).size(opts.iconSize ?? 12).flex_none());
  }

  cardPillBtn(t, id, content, tooltipText, onClick, opts = {}) {
    const stop = (_e, cx) => cx.stop_propagation();
    const kind = opts.kind ?? "ghost";
    const elevated = kind === "primary" || kind === "accent" || kind === "warn" || kind === "blocked";
    const bg = elevated ? t.raised : t.chrome;
    const border =
      kind === "primary" || kind === "accent"
        ? t.accent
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
      .text_size(11)
      .font_medium()
      .text_color(color)
      .cursor_pointer()
      .tooltip(tooltipText)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .active((s) => s.opacity(0.76))
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(content);
  }

  winBtn(t, id, content, onClick) {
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

  renderHeader(t, cx) {
    this.syncIfStale(cx);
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
    const progress = computeCompletionProgress(this.store.tasks, normalizeHeaderWidth(this.headerRawWidth, zoom));
    const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
    const prio = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
    const query = String(shared(QUERY_KEY) ?? "");

    const activeSearch = this.searchInputs?.[lang] ?? this.searchInputs?.en;
    const focusReq = shared(FOCUS_SEARCH_KEY) ?? 0;
    if (focusReq !== this.lastSearchFocus) {
      this.lastSearchFocus = focusReq;
      activeSearch?.focus();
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
        if (rawW !== this.headerRawWidth) {
          this.headerRawWidth = rawW;
          cx.notify();
        }
      })
      .bg(t.chrome)
      .pl(macInset)
      .pr(14)
      .gap(8)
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
          .max_w(hasSpaceBadge ? 230 : 168)
          .flex_none()
          .items_center()
          .rounded(7)
          .bg(spacePickerOpen ? t.raised : t.surface)
          .border(1)
          .border_color(spacePickerOpen ? t.accent : t.border)
          .when(spacePickerOpen, (el) => el.shadow_2xs())
          .cursor_pointer()
          .tooltip(tr(lang, "spaceSwitcherTip"))
          .hover((s) =>
            s.bg(spacePickerOpen ? t.raised : t.hover).border_color(spacePickerOpen ? t.accent : t.muted),
          )
          .active((s) => s.bg(t.selected))
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            this.toggleSpacePicker(e?.bounds ?? null, macInset, zoom);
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
      .child(
        this.segmented(t, "kb-seg-scope", [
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
      )
      .child(
        this.segmented(t, "kb-seg-prio", [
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
          .w(this.searchFocused || Boolean(query) ? 204 : 156)
          .h(28)
          .px(8)
          .gap(6)
          .flex_none()
          .items_center()
          .rounded(7)
          .bg(t.background)
          .border(1)
          .border_color(this.searchFocused ? t.accent : t.border)
          .when(smooth, (el) => el.spring("width", { response: 210, damping: 0.94 }))
          .on_mouse_down("left", stop)
          .on_key_down((e, cx) => {
            if (e.key !== "escape") return;
            if (query) {
              this.searchInputs?.en?.set_value("");
              this.searchInputs?.zh?.set_value("");
              setShared(QUERY_KEY, "");
            }
            setShared(FOCUS_BOARD_KEY, Date.now());
            cx.stop_propagation();
            cx.notify();
          })
          .child(svg("mods/workspace-chrome/search.svg").size(12).text_color(t.dim).flex_none())
          .child(
            div()
              .flex_1()
              .min_w(0)
              .child(Input.new(activeSearch).h(22).text_size(11.5).text_color(t.foreground)),
          )
          .when(Boolean(query), (el) =>
            el.child(
              this.ghostIconBtn(
                t,
                "kb-search-clear",
                "mods/workspace-chrome/x.svg",
                tr(lang, "clearSearch"),
                (_e, cx) => {
                  this.searchInputs?.en?.set_value("");
                  this.searchInputs?.zh?.set_value("");
                  setShared(QUERY_KEY, "");
                  cx.notify();
                },
                { size: 18, iconSize: 10 },
              ),
            ),
          ),
      )
      .child(
        this.headerBtn(
          t,
          "kb-lang",
          null,
          lang === "zh" ? "EN" : "中",
          tr(lang, "langTip"),
          () => setShared(LANG_KEY, lang === "zh" ? "en" : "zh"),
        ),
      )
      .child(
        this.headerBtn(
          t,
          "kb-ai-plan",
          "mods/kanban/sparkle.svg",
          "",
          tr(lang, "aiPlanTip"),
          () => this.openAiPlanner(),
        ),
      )
      .child(
        this.headerBtn(
          t,
          "kb-new-task",
          "mods/workspace-chrome/plus.svg",
          tr(lang, "newTask"),
          tr(lang, "newTaskTip"),
          () => this.openEditor(null),
          { primary: true },
        ),
      )
      .child(
        this.headerBtn(
          t,
          "kb-main",
          "mods/workspace-chrome/sidebar.svg",
          tr(lang, "mainLayout"),
          tr(lang, "mainLayoutTip"),
          () => run("layout.switch", { name: "main" }),
        ),
      )
      .child(
        this.headerBtn(
          t,
          "kb-settings",
          "mods/workspace-chrome/settings.svg",
          "",
          tr(lang, "settingsTip"),
          () => run("app.settings"),
        ),
      )
      .when(Boolean(w?.buttons), (el) =>
        el
          .child(div().w(1).h(16).mx(1).bg(t.border).flex_none())
          .child(
            this.winBtn(
              t,
              "kb-min",
              w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(15) : "−",
              () => run("window.minimize"),
            ),
          )
          .child(
            this.winBtn(
              t,
              "kb-max",
              w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(15) : "□",
              () => run("window.maximize"),
            ),
          )
          .child(
            this.winBtn(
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
              .spring("width", { response: 280, damping: 1 })
              .spring("opacity", { response: 200, damping: 1 }),
          ),
      );
  }

  renderSpacePicker(t) {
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
    const revealed = Boolean(this.popupRevealed) || !smooth;
    const collapsedHeight = Math.min(cardHeight, 44);

    const entries = [
      ...allSpaces.map((s) => ({ kind: "space", space: s })),
      { kind: "open_folder" },
      { kind: "new_space" },
    ];
    const cursor = entries.length > 0 ? Math.max(0, Math.min(entries.length - 1, this.spaceCursor ?? 0)) : -1;

    const row = (id, leading, label, trailing, { active = false, focused = false, height = 30, entry }) =>
      h_flex()
        .id(id)
        .h(height)
        .px(9)
        .gap(8)
        .rounded(7)
        .items_center()
        .flex_none()
        .bg(active && focused ? t.selected : active ? t.raised : focused ? t.hover : t.popover)
        .text_size(12.25)
        .when(active, (el) => el.font_medium())
        .text_color(active || focused ? t.foreground : t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(active ? t.selected : t.hover).text_color(t.foreground))
        .active((s) => s.bg(t.selected))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => this.activateSpaceEntry(entry, p.overlay, lang))
        .child(leading)
        .child(div().flex_1().min_w(0).truncate().child(label))
        .when(Boolean(trailing), (el) => el.child(trailing));

    return v_flex()
      .id("kb-space-popup")
      .track_focus(this.handle)
      .on_mouse_down("left", () => closeOverlay(p.overlay))
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
          return;
        }
        if (entries.length === 0) return;
        if (e.key === "down" || e.key === "j") {
          this.spaceCursor = (cursor + 1) % entries.length;
          cx.notify();
          cx.stop_propagation();
        } else if (e.key === "up" || e.key === "k") {
          this.spaceCursor = (cursor - 1 + entries.length) % entries.length;
          cx.notify();
          cx.stop_propagation();
        } else if (e.key === "enter") {
          this.activateSpaceEntry(entries[cursor], p.overlay, lang);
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
          .h(revealed ? cardHeight : collapsedHeight)
          .top(revealed ? 0 : -6)
          .opacity(revealed ? 1 : 0.01)
          .rounded(10)
          .bg(t.popover)
          .border(1)
          .border_color(t.border)
          .shadow_lg()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .when(smooth, (el) =>
            el
              .spring("height", { response: 210, damping: 0.9 })
              .spring("top", { response: 175, damping: 0.92 })
              .spring("opacity", { response: 130, damping: 1 }),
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
                v_flex()
                  .flex_1()
                  .min_h(0)
                  .overflow_y_scrollbar()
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
                        { active: s.active, focused: cursor === idx, height: 32, entry: entries[idx] },
                      );
                    }),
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
                      },
                    ),
                  ),
              ),
          ),
      );
  }

  renderCardMenu(t) {
    const lang = getLang();
    const p = props() ?? {};
    const task = p.task;
    const live = p.live ?? null;
    const unmet = Array.isArray(p.unmet) ? p.unmet : [];
    const isDoneCol = task.column === "done";
    const smooth = isSmoothMotion();
    const revealed = Boolean(this.popupRevealed) || !smooth;
    const cardWidth = Number(p.cardWidth) || 256;
    const cardHeight = Number(p.cardHeight) || 162;
    const padX = Number(p.padX ?? 8);
    const padTop = Number(p.padTop ?? 2);
    const padBottom = Number(p.padBottom ?? 16);
    const divider = () => div().h(1).my(3).mx(6).bg(t.border);
    const rows = [];
    const addRow = (id, iconPath, label, onClick, color = t.muted) => rows.push({ id, iconPath, label, onClick, color });
    const pill = (id, label, active, onClick, color = null) =>
      h_flex()
        .id(id)
        .h(22)
        .px(5)
        .flex_none()
        .items_center()
        .justify_center()
        .rounded(5)
        .border(1)
        .border_color(active ? (color ?? t.accent) : t.border)
        .bg(active ? t.raised : t.popover)
        .text_size(10)
        .font_medium()
        .text_color(active ? (color ?? t.foreground) : t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .active((s) => s.bg(t.selected))
        .on_mouse_down("left", stop)
        .on_click(onClick)
        .child(label);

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
    const shortTitle = task.title.length > 24 ? `${task.title.slice(0, 24)}…` : task.title;

    const row = (idx) => {
      const r = rows[idx];
      const focused = idx === cursor;
      return h_flex()
        .id(r.id)
        .h(30)
        .px(10)
        .gap(8)
        .rounded(7)
        .items_center()
        .flex_none()
        .bg(focused ? t.hover : t.popover)
        .text_size(12)
        .text_color(focused && r.color === t.muted ? t.foreground : r.color)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(r.color === t.muted ? t.foreground : r.color))
        .active((s) => s.bg(t.selected))
        .on_hover((hovered, cx) => {
          if (hovered && this.cardMenuCursor !== idx) {
            this.cardMenuCursor = idx;
            cx.notify();
          }
        })
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((e, cx) => r.onClick(e, cx))
        .when(Boolean(r.iconPath), (el) => el.child(svg(r.iconPath).size(13).text_color(r.color).flex_none()))
        .child(div().flex_1().min_w(0).truncate().child(r.label));
    };

    if (!isDoneCol) {
      addRow(
        `kb-menu-primary-${task.id}`,
        null,
        primaryLabel,
        (_e, cx) => {
          this.runOrFocusTask(cx, task, live, unmet, p.overlay);
        },
        unmet.length > 0 && !live ? t.blocked : t.accent,
      );
    }
    if (!isDoneCol && live?.status === "blocked" && Boolean(live.address)) {
      addRow(`kb-menu-peek-${task.id}`, null, tr(lang, "peekTerminal"), () => {
        run("terminal.peek", { terminal: live.address });
        closeOverlay(p.overlay);
      }, t.blocked);
    }
    if (task.column === "in_progress" && live?.status === "done") {
      addRow(`kb-menu-review-${task.id}`, null, tr(lang, "moveToReview"), (_e, cx) => {
        this.moveTask(cx, task.id, "in_review");
        closeOverlay(p.overlay);
      }, t.accent);
    }
    if (isDoneCol && Boolean(live)) {
      addRow(`kb-menu-close-term-${task.id}`, null, tr(lang, "closeLinkedTerm"), () => {
        closeLinkedTerminal(task);
        closeOverlay(p.overlay);
      }, t.working);
    }
    if (isDoneCol) {
      addRow(`kb-menu-reopen-${task.id}`, null, tr(lang, "reopenTodo"), (_e, cx) => {
        this.moveTask(cx, task.id, "todo");
        closeOverlay(p.overlay);
      });
    }
    const runtimeCount = rows.length;
    addRow("kb-menu-quick-look", "mods/workspace-chrome/search.svg", tr(lang, "quickLook"), () => {
      closeOverlay(p.overlay);
      this.openQuickLook(task);
    });
    if (task.column === "in_progress" || task.column === "in_review") {
      addRow("kb-menu-handoff", "mods/workspace-chrome/git-compare.svg", tr(lang, "handoffMenu"), () => {
        closeOverlay(p.overlay);
        this.openHandoff(task);
      });
    }
    if (!isDoneCol) {
      addRow("kb-menu-worktree", "mods/workspace-chrome/git-branch.svg", tr(lang, "worktreeMenu"), (_e, cx) => {
        this.launchInWorktree(cx, task, p.overlay);
      });
    }
    addRow("kb-menu-edit", "mods/workspace-chrome/square-pen.svg", tr(lang, "editTaskMenu"), () => {
      closeOverlay(p.overlay);
      this.openEditor(task, "", this.allTasks);
    });
    addRow("kb-menu-duplicate", "mods/workspace-chrome/plus.svg", tr(lang, "duplicateTask"), (_e, cx) =>
      this.duplicateCardMenuTask(cx, task),
    );
    addRow("kb-menu-copy", "mods/workspace-chrome/file-text.svg", tr(lang, "copyPrompt"), (_e, cx) => {
      const description = task.description?.trim();
      cx.write_to_clipboard(description ? `${task.title}\n\n${description}` : task.title);
      notify({ title: tr(lang, "copiedClipboard"), level: "info" });
      closeOverlay(p.overlay);
    });
    if (Boolean(task.tabName)) {
      addRow("kb-menu-unlink", "mods/workspace-chrome/x.svg", tr(lang, "unlinkBtn"), (_e, cx) =>
        this.unlinkCardMenuTask(cx, task),
      );
    }
    addRow(
      "kb-menu-delete",
      "mods/workspace-chrome/x.svg",
      this.confirmDelete
        ? tr(lang, live ? "confirmDeleteCloseBtn" : "confirmDeleteBtn")
        : tr(lang, "deleteBtn"),
      (_e, cx) => this.deleteCardMenuTask(cx, task),
      t.blocked,
    );

    const cursor = rows.length > 0 ? Math.max(0, Math.min(rows.length - 1, this.cardMenuCursor ?? 0)) : -1;
    const invokeRow = (idx, cx) => {
      const r = rows[idx];
      if (!r) return;
      r.onClick(undefined, cx);
    };

    return v_flex()
      .id("kb-card-menu")
      .track_focus(this.handle)
      .on_mouse_down("left", () => closeOverlay(p.overlay))
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
          return;
        }
        if (rows.length === 0) return;
        if (e.key === "down" || e.key === "j") {
          this.cardMenuCursor = (cursor + 1) % rows.length;
          cx.notify();
          cx.stop_propagation();
        } else if (e.key === "up" || e.key === "k") {
          this.cardMenuCursor = (cursor - 1 + rows.length) % rows.length;
          cx.notify();
          cx.stop_propagation();
        } else if (e.key === "enter") {
          invokeRow(cursor, cx);
          cx.stop_propagation();
        }
      })
      .size_full()
      .pl(padX)
      .pr(padX)
      .pt(padTop)
      .pb(padBottom)
      .child(
        v_flex()
          .id("kb-card-menu-card")
          .relative()
          .w(cardWidth)
          .h(cardHeight)
          .top(revealed ? 0 : -6)
          .opacity(revealed ? 1 : 0.01)
          .rounded(10)
          .bg(t.popover)
          .border(1)
          .border_color(t.border)
          .shadow_lg()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .when(smooth, (el) =>
            el
              .spring("top", { response: 165, damping: 0.92 })
              .spring("opacity", { response: 120, damping: 1 }),
          )
          .child(
            v_flex()
              .size_full()
              .rounded(9)
              .overflow_hidden()
              .p(6)
              .gap(2)
              .child(
                div()
                  .px(10)
                  .pt(3)
                  .pb(4)
                  .text_size(10.5)
                  .text_color(t.dim)
                  .truncate()
                  .flex_none()
                  .child(`${task.id} · ${shortTitle}`),
              )
              .children(rows.slice(0, runtimeCount).map((_r, idx) => row(idx)))
              .child(divider())
              .child(
                h_flex()
                  .h(24)
                  .px(10)
                  .gap(3)
                  .items_center()
                  .flex_none()
                  .child(div().pr(3).text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "moveToMenu")))
                  .children(
                    COLUMNS.map((col) =>
                      pill(
                        `kb-menu-move-${task.id}-${col.key}`,
                        tr(lang, menuColumnKeys[col.key]),
                        task.column === col.key,
                        (_e, cx) => {
                          if (task.column === col.key) return;
                          this.moveTask(cx, task.id, col.key);
                          closeOverlay(p.overlay);
                        },
                        col.key === "todo" ? null : t[col.token],
                      ),
                    ),
                  ),
              )
              .child(
                h_flex()
                  .h(24)
                  .px(10)
                  .gap(3)
                  .items_center()
                  .flex_none()
                  .child(div().pr(3).text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "fieldPriority")))
                  .children(
                    PRIORITIES.map((prio) =>
                      pill(
                        `kb-menu-prio-${task.id}-${prio.key}`,
                        tr(lang, priorityLabelKeys[prio.key]),
                        task.priority === prio.key,
                        (_e, cx) => this.setCardMenuPriority(cx, task, prio.key),
                        t[prio.token],
                      ),
                    ),
                  ),
              )
              .child(divider())
              .children(rows.slice(runtimeCount, -1).map((_r, i) => row(runtimeCount + i)))
              .when(rows.length > runtimeCount, (el) => el.child(divider()).child(row(rows.length - 1))),
          ),
      );
  }

  // Stacked, closable, collapsible terminal dock bar.
  renderTerminalsBar(t) {
    const lang = getLang();
    const allSpaces = spaces();
    const active = allSpaces.find((s) => s.active);
    const spaceTabs = active?.tabs ?? [];
    const totalTabs = allSpaces.reduce((acc, s) => acc + (s.tabs?.length ?? 0), 0);
    const paneList = panes();
    const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
    const collapsed = this.isDockCollapsed();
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
    const activeInspector = this.activeInspectorTab();
    const mode = this.currentWorkspaceMode();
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
              this.blockedCursor = (this.blockedCursor + 1) % blockedAgents.length;
              const target = blockedAgents[this.blockedCursor];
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
              const label = tb.named ? tb.name : lead?.program?.name ?? tb.name;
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
                .hover((s) => s.bg(t.hover))
                .active((s) => s.bg(t.selected))
                .on_click(() => {
                  this.expandDock();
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
            this.ghostIconBtn(
              t,
              "kb-dock-add",
              "mods/workspace-chrome/plus.svg",
              tr(lang, "dockNewTip"),
              () => {},
              { onMouseDown: (e) => this.openNewMenu(e?.bounds ?? null) },
            ),
          )
          .when(!collapsed && spaceTabs.length > 0, (el) =>
            el.child(
              this.ghostIconBtn(
                t,
                "kb-dock-split",
                "mods/workspace-chrome/panel-right.svg",
                tr(lang, "dockSplitTip"),
                () => run("pane.split", { direction: "right" }),
              ),
            ),
          )
          .child(
            this.ghostIconBtn(
              t,
              "kb-dock-files",
              "mods/workspace-chrome/files.svg",
              tr(lang, "dockFilesTip"),
              (_e, cx) => {
                this.toggleInspector("files");
                cx.notify();
              },
              { size: 24, iconSize: 12, color: activeInspector === "files" ? t.accent : t.dim },
            ),
          )
          .child(
            this.ghostIconBtn(
              t,
              "kb-dock-changes",
              "mods/workspace-chrome/git-compare.svg",
              tr(lang, "dockChangesTip"),
              (_e, cx) => {
                this.toggleInspector("changes");
                cx.notify();
              },
              { size: 24, iconSize: 12, color: activeInspector === "changes" ? t.accent : t.dim },
            ),
          )
          .child(
            this.ghostIconBtn(
              t,
              "kb-density-toggle",
              "mods/workspace-chrome/layers.svg",
              tr(lang, isCompact ? "densityToComfortableTip" : "densityToCompactTip"),
              (_e, cx) => {
                this.toggleDensity();
                cx.notify();
              },
              { size: 24, iconSize: 12, color: isCompact ? t.accent : t.dim },
            ),
          )
          .child(div().w(1).h(14).mx(2).bg(t.border).flex_none())
          .child(
            this.segmented(
              t,
              "kb-workspace-mode",
              [
                {
                  id: "kb-mode-board",
                  label: tr(lang, "modeBoard"),
                  w: lang === "zh" ? 38 : 44,
                  active: mode === "board",
                  onClick: (_e, cx) => {
                    this.setWorkspaceMode("board");
                    cx.notify();
                  },
                },
                {
                  id: "kb-mode-split",
                  label: tr(lang, "modeSplit"),
                  w: lang === "zh" ? 38 : 38,
                  active: mode === "split",
                  onClick: (_e, cx) => {
                    this.setWorkspaceMode("split");
                    cx.notify();
                  },
                },
                {
                  id: "kb-mode-term",
                  label: tr(lang, "modeTerm"),
                  w: lang === "zh" ? 38 : 40,
                  active: mode === "terminal",
                  onClick: (_e, cx) => {
                    this.setWorkspaceMode("terminal");
                    cx.notify();
                  },
                },
              ],
              { h: 24, itemH: 18, radius: 7, thumbRadius: 5, textSize: 10.5 },
            ).tooltip(tr(lang, "workspaceModeTip")),
          ),
      );
  }

  renderPaneHeader(t) {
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
        this.paneHovered = hovered;
        cx.notify();
      })
      .on_click(() => p?.pane && run("pane.focus", { pane: p.pane }))
      .child(icon(p?.program, 13, p?.focused || bg ? pt.foreground : pt.dim))
      .child(div().max_w(220).text_size(11.5).font_medium().text_color(pt.foreground).truncate().child(paneTitle))
      .child(div().flex_1().min_w(0).text_size(10.5).text_color(pt.dim).truncate().child(pathBranch))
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
      .when(Boolean(p?.pane) && (this.paneHovered || p?.zoomed), (el) =>
        el
          .when(this.paneHovered, (actions) =>
            actions
              .child(
                this.ghostIconBtn(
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
                this.ghostIconBtn(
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
            this.ghostIconBtn(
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
          .when(this.paneHovered, (actions) =>
            actions.child(
              this.ghostIconBtn(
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

  sheetSectionLabel(t, text, hint = "") {
    return h_flex()
      .pt(12)
      .pb(5)
      .gap(8)
      .items_center()
      .child(div().flex_none().text_size(11.5).font_medium().text_color(t.muted).child(text))
      .when(Boolean(hint), (el) => el.child(div().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(hint)));
  }

  sheetPill(t, id, label, active, onClick, activeColor = null) {
    return h_flex()
      .id(id)
      .h(26)
      .px(10)
      .flex_none()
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
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .active((s) => s.bg(t.selected))
      .on_click(onClick)
      .child(label);
  }

  sheetFooterBtn(t, id, label, kind, onClick) {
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
      .when(!isDisabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.opacity(0.88))
          .active((s) => s.opacity(0.76))
          .on_click(onClick),
      )
      .child(label);
  }

  renderArchive(t, cx) {
    const lang = getLang();
    const p = props() ?? {};
    const archived = Array.isArray(this.store.archived) ? this.store.archived : [];
    const filtered = filterArchivedTasks(archived, this.archiveQuery);
    return v_flex()
      .id("kanban-archive")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .gap(7)
          .child(div().text_size(15.5).font_semibold().child(tr(lang, "archiveTitle")))
          .child(div().px(6).py(1).rounded(5).bg(t.raised).text_size(10.5).text_color(t.muted).child(String(archived.length)))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).cursor_pointer().on_click(() => closeOverlay(p.overlay)).child("Esc")),
      )
      .child(
        Input.new(this.archiveSearchInput)
          .h(34)
          .px(10)
          .rounded(8)
          .border_1()
          .border_color(t.input)
          .bg(t.background)
          .text_size(12)
          .text_color(t.foreground),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .pr(3)
          .gap(7)
          .when(filtered.length === 0, (el) =>
            el.child(div().p(18).rounded(9).bg(t.background).border(1).border_color(t.border).text_size(11.5).text_color(t.dim).child(tr(lang, archived.length === 0 ? "archiveEmpty" : "archiveNoMatches"))),
          )
          .children(filtered.map((task) =>
            v_flex()
              .id(`kb-archive-item-${task.id}`)
              .flex_none()
              .p(10)
              .gap(6)
              .rounded(9)
              .bg(t.surface)
              .border(1)
              .border_color(t.border)
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(div().w(3).h(14).rounded(2).bg(t[PRIORITIES.find((prio) => prio.key === task.priority)?.token] ?? t.dim).flex_none())
                  .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(task.id))
                  .child(div().px(5).py(1).rounded(4).bg(t.chrome).text_size(9.5).text_color(t.muted).flex_none().child(shortExecutorLabel(task.role, this.executors, lang)))
                  .child(div().flex_1().min_w(0).text_size(12).font_semibold().truncate().child(task.title)),
              )
              .when(Boolean(task.description), (el) => el.child(div().text_size(10.5).text_color(t.dim).truncate().child(task.description.replace(/\s+/g, " "))))
              .child(
                h_flex()
                  .gap(6)
                  .child(div().flex_1())
                  .child(this.cardPillBtn(t, `kb-archive-restore-${task.id}`, tr(lang, "archiveRestore"), tr(lang, "archiveRestore"), (_e, cx) => this.restoreArchiveTask(cx, task.id), { kind: "accent", h: 23, px: 9 }))
                  .child(this.cardPillBtn(t, `kb-archive-delete-${task.id}`, "×", tr(lang, "archiveDeleteTip", { id: task.id }), (_e, cx) => this.deleteArchiveTask(cx, task.id), { kind: "blocked", h: 23, px: 8 })),
              ),
          )),
      )
      .when(archived.length > 0, (el) =>
        el.child(
          h_flex()
            .flex_none()
            .child(div().flex_1())
            .child(this.sheetFooterBtn(t, "kb-archive-clear", tr(lang, this.confirmClearArchive ? "archiveClearConfirm" : "archiveClearAll"), "danger", (_e, cx) => this.clearArchive(cx))),
        ),
      );
  }

  renderHandoff(t, cx) {
    const lang = getLang();
    const p = props() ?? {};
    const task = this.handoffTask;
    const installed = this.executors.filter((agent) => agent.installed && agent.key !== "shell");
    const canStart = installed.some((agent) => agent.key === this.handoffRole && Array.isArray(agent.run));
    return v_flex()
      .id("kanban-handoff")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(20)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .pb(6)
          .child(div().flex_1().text_size(15.5).font_semibold().child(tr(lang, "handoffTitle")))
          .child(div().text_size(11).text_color(t.dim).cursor_pointer().on_click(() => closeOverlay(p.overlay)).child("Esc")),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .pr(3)
          .child(div().text_size(12).font_semibold().child(task ? `${task.id} · ${task.title}` : ""))
          .child(div().pt(5).text_size(11).text_color(t.dim).child(tr(lang, "handoffBody", { id: task?.id ?? "" })))
          .child(this.sheetSectionLabel(t, tr(lang, "handoffReviewer")))
          .child(
            h_flex()
              .gap(6)
              .flex_wrap()
              .children(installed.map((agent) =>
                this.sheetPill(t, `kb-handoff-agent-${agent.key}`, agent.name ?? agent.key, this.handoffRole === agent.key, (_e, cx) => {
                  this.handoffRole = agent.key;
                  cx.notify();
                }),
              )),
          )
          .when(installed.length === 0, (el) => el.child(div().pt(5).text_size(11).text_color(t.working).child(tr(lang, "handoffNoReviewer"))))
          .child(
            h_flex()
              .pt(10)
              .child(this.sheetPill(t, "kb-handoff-changes", tr(lang, "handoffOpenChanges"), this.handoffOpenChanges, (_e, cx) => {
                this.handoffOpenChanges = !this.handoffOpenChanges;
                cx.notify();
              })),
          )
          .child(this.sheetSectionLabel(t, tr(lang, "handoffNoteLabel")))
          .child(
            Input.new(this.handoffInput)
              .h(34)
              .px(10)
              .rounded(8)
              .border_1()
              .border_color(t.input)
              .bg(t.background)
              .text_size(12)
              .text_color(t.foreground),
          ),
      )
      .child(
        h_flex()
          .pt(14)
          .gap(8)
          .child(div().flex_1())
          .child(this.sheetFooterBtn(t, "kb-handoff-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
          .child(this.sheetFooterBtn(t, "kb-handoff-start", tr(lang, "handoffStart"), canStart ? "primary" : "disabled", (_e, cx) => this.startHandoff(cx))),
      );
  }

  renderQuickLook(t, cx) {
    const lang = getLang();
    const p = props() ?? {};
    const tasks = this.store.tasks.length > 0 ? this.store.tasks : this.allTasks;
    const task = tasks.find((candidate) => candidate.id === this.qlTaskId) ?? null;
    const byId = new Map(tasks.map((candidate) => [candidate.id, candidate]));
    const live = task
      ? matchLiveTask(task, agents(), panes(), new Map(terminals().map((terminal) => [terminal.address, terminal])), spaces())
      : null;
    const tail = live ? readTerminalTail(live.address, 6) : null;
    const isDoneCol = task?.column === "done";
    const stMeta = live?.status ? STATUS_META[live.status] : null;
    const close = () => closeOverlay(p.overlay);
    const action = (id, label, onClick, kind = "ghost") =>
      this.cardPillBtn(t, id, label, label, onClick, { kind, h: 25, px: 9 });
    const depChip = (dep) =>
      this.sheetPill(t, `kb-ql-dep-${this.qlTaskId}-${dep.id}`, `${dep.id} ${dep.title}`, false, (_e, cx) => {
        this.qlHistory.push(this.qlTaskId);
        this.qlTaskId = dep.id;
        cx.notify();
      }, t.accent);

    return v_flex()
      .id("kanban-quick-look")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const key = String(e.key ?? "").toLowerCase();
        const ch = String(e.key_char ?? "");
        if (key === "escape" || key === "space" || key === " " || ch === " ") {
          close();
          cx.stop_propagation();
        } else if (key === "e" && task) {
          close();
          this.openEditor(task, "", tasks);
          cx.stop_propagation();
        } else if (key === "p" && live?.status === "blocked" && live.address) {
          run("terminal.peek", { terminal: live.address });
          cx.stop_propagation();
        } else if (key === "r") {
          cx.notify();
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .flex_none()
          .when(this.qlHistory.length > 0, (el) =>
            el.child(action("kb-ql-back", `← ${tr(lang, "qlBack")}`, (_e, cx) => {
              this.qlTaskId = this.qlHistory.pop() ?? this.qlTaskId;
              cx.notify();
            })),
          )
          .when(Boolean(task), (el) =>
            el
              .child(div().text_size(11).font_semibold().text_color(t.dim).flex_none().child(task.id))
              .child(div().px(6).py(2).rounded(5).bg(t.raised).text_size(10).text_color(t[COLUMNS.find((col) => col.key === task.column)?.token] ?? t.muted).flex_none().child(tr(lang, COLUMNS.find((col) => col.key === task.column)?.labelKey ?? "colTodo")))
              .child(dot(t[PRIORITIES.find((prio) => prio.key === task.priority)?.token] ?? t.dim, 6))
              .child(div().px(6).py(2).rounded(5).bg(t.chrome).text_size(10).text_color(t.muted).flex_none().child(shortExecutorLabel(task.role, this.executors, lang))),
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
          .child(div().id("kb-ql-close").px(5).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(close).child("Esc")),
      )
      .when(!task, (el) => el.child(div().flex_1().items_center().justify_center().text_size(12).text_color(t.dim).child(tr(lang, "qlTaskMissing"))))
      .when(Boolean(task), (el) =>
        el
          .child(div().flex_none().text_size(16).font_semibold().text_color(t.foreground).child(task.title))
          .child(
            v_flex()
              .flex_1()
              .min_h(0)
              .overflow_y_scrollbar()
              .pr(3)
              .gap(8)
              .child(this.sheetSectionLabel(t, tr(lang, "qlPrompt")))
              .when(Boolean(task.description.trim()), (section) =>
                section.child(
                  div()
                    .p(12)
                    .rounded(8)
                    .bg(t.background)
                    .border(1)
                    .border_color(t.border)
                    .child(TextView.markdown(`kb-ql-md-${task.id}`, task.description).raw_html(false).selectable(true)),
                ),
              )
              .when(!task.description.trim(), (section) => section.child(div().text_size(11.5).text_color(t.dim).child(tr(lang, "qlNoPrompt"))))
              .when(task.dependsOn.length > 0 || findUnblockedDependents(tasks, task.id).length > 0, (section) =>
                section
                  .child(this.sheetSectionLabel(t, tr(lang, "qlDependencies")))
                  .when(task.dependsOn.length > 0, (deps) =>
                    deps.child(
                      v_flex()
                        .gap(5)
                        .child(div().text_size(10.5).text_color(t.dim).child(tr(lang, "qlWaitingOn")))
                        .child(h_flex().gap(5).flex_wrap().children(task.dependsOn.map((id) => byId.get(id)).filter(Boolean).map(depChip))),
                    ),
                  )
                  .when(findUnblockedDependents(tasks, task.id).length > 0, (deps) =>
                    deps.child(
                      v_flex()
                        .gap(5)
                        .child(div().text_size(10.5).text_color(t.dim).child(tr(lang, "qlUnblocks")))
                        .child(h_flex().gap(5).flex_wrap().children(findUnblockedDependents(tasks, task.id).map(depChip))),
                    ),
                  ),
              )
              .when(Boolean(live), (section) =>
                section
                  .child(
                    h_flex()
                      .items_center()
                      .child(div().flex_1().child(this.sheetSectionLabel(t, tr(lang, "qlLiveTerminal"))))
                      .child(action("kb-ql-refresh", "↻", (_e, cx) => cx.notify())),
                  )
                  .when(tail === null, (terminal) => terminal.child(div().text_size(11).text_color(t.dim).child(tr(lang, "qlTerminalDetached"))))
                  .when(Array.isArray(tail) && tail.length === 0, (terminal) => terminal.child(div().text_size(11).text_color(t.dim).child(tr(lang, "qlTerminalEmpty"))))
                  .when(Array.isArray(tail) && tail.length > 0, (terminal) =>
                    terminal.child(
                      v_flex()
                        .p(10)
                        .gap(3)
                        .rounded(8)
                        .bg(t.background)
                        .border(1)
                        .border_color(t.border)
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
          )
          .child(
            h_flex()
              .flex_none()
              .gap(5)
              .flex_wrap()
              .items_center()
              .child(action("kb-ql-edit", tr(lang, "editTask"), () => { close(); this.openEditor(task, "", tasks); }))
              .child(action("kb-ql-copy", tr(lang, "copyPrompt"), (_e, cx) => {
                cx.write_to_clipboard(task.description?.trim() ? `${task.title}\n\n${task.description}` : task.title);
                notify({ title: tr(lang, "copiedClipboard"), level: "info" });
              }))
              .when(task.column === "in_progress" || task.column === "in_review", (footer) =>
                footer.child(action("kb-ql-handoff", tr(lang, "handoffMenu"), () => { close(); this.openHandoff(task); }, "accent")),
              )
              .when(!isDoneCol, (footer) => footer.child(action("kb-ql-worktree", tr(lang, "worktreeMenu"), (_e, cx) => this.launchInWorktree(cx, task, p.overlay))))
              .child(div().flex_1())
              .when(live?.status === "blocked" && live.address && tail !== null, (footer) =>
                footer
                  .child(action("kb-ql-send-esc", tr(lang, "qlSendEsc"), () => run("terminal.send_key", { keys: "escape", terminal: live.address }), "blocked"))
                  .child(action("kb-ql-send-enter", tr(lang, "qlSendEnter"), () => run("terminal.send_key", { keys: "enter", terminal: live.address }), "blocked"))
                  .child(action("kb-ql-peek", tr(lang, "peekBtn"), () => run("terminal.peek", { terminal: live.address }), "blocked")),
              )
              .when(!isDoneCol, (footer) =>
                footer.child(action("kb-ql-run", live ? tr(lang, "focusBtn") : tr(lang, "runBtn"), (_e, cx) => {
                  this.runOrFocusTask(cx, task, live, unmetDepsOf(task, byId), p.overlay);
                }, "primary")),
              ),
          ),
      );
  }

  attachPathsToEditor(paths, cx) {
    if (this.disposed || !Array.isArray(paths) || paths.length === 0) return;
    const allSpaces = spaces();
    const boundSpace = this.spaceIdValue
      ? allSpaces.find((space) => space.id === this.spaceIdValue)
      : allSpaces.find((space) => space.active);
    const boundFolder = boundSpace ? spaceFolderOf(boundSpace, panes()) : (this.editingTask?.folder ?? "");
    const { text, addedCount } = appendDroppedPathsToPrompt(this.descText, paths, boundFolder);
    if (addedCount === 0) return;
    this.descText = text;
    this.descInput?.set_value(text);
    notify({ title: tr(getLang(), "editorFilesAttached", { n: addedCount }), level: "info" });
    cx.notify();
  }

  renderEditor(t, cx) {
    const lang = getLang();
    const p = props() ?? {};
    const allSpaces = spaces();
    const installedAgents = this.executors.filter((a) => a.installed);
    const selectedAgent = this.executors.find((a) => a.key === this.roleValue);
    const eligibleDeps = this.allTasks.filter(
      (other) => other.id !== this.editingId && !wouldCycle(this.allTasks, this.editingId, other.id),
    );

    const sectionLabel = (text, hint = "") => this.sheetSectionLabel(t, text, hint);
    const pill = (id, label, active, onClick, activeColor = null) =>
      this.sheetPill(t, id, label, active, onClick, activeColor);
    const footerBtn = (id, label, kind, onClick) => this.sheetFooterBtn(t, id, label, kind, onClick);

    const executorHint =
      this.roleValue === "shell"
        ? tr(lang, "shellHint")
        : selectedAgent?.installed
          ? tr(lang, "agentHint")
          : tr(lang, "agentMissingHint");

    return v_flex()
      .id("kanban-editor")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .on_drop((e, cx) => this.attachPathsToEditor(e?.paths ?? [], cx))
      .size_full()
      .p(20)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .pb(4)
          .child(
            div()
              .flex_1()
              .text_size(15.5)
              .font_semibold()
              .child(this.editingId ? tr(lang, "editorEditTitle", { id: this.editingId }) : tr(lang, "editorNewTitle")),
          )
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .pr(4)
          .child(sectionLabel(tr(lang, "fieldTitle")))
          .child(
            Input.new(this.titleInput)
              .h(34)
              .px(10)
              .rounded(8)
              .border_1()
              .border_color(this.titleFocused ? t.accent : t.input)
              .bg(t.background)
              .text_size(12.5)
              .text_color(t.foreground),
          )
          .child(
            h_flex()
              .pt(12)
              .pb(5)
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
                this.cardPillBtn(
                  t,
                  "ed-attach-files",
                  h_flex()
                    .gap(4)
                    .items_center()
                    .child(svg("mods/workspace-chrome/file-text.svg").size(11).flex_none())
                    .child(tr(lang, "attachFilesBtn")),
                  `${tr(lang, "attachFilesPrompt")} · ${tr(lang, "editorDropHint")}`,
                  (_e, cx) => {
                    const prompt = tr(lang, "attachFilesPrompt");
                    cx.spawn(async (cx) => {
                      const paths = await pickFiles({ prompt, multiple: true });
                      this.attachPathsToEditor(paths, cx);
                    });
                  },
                  { h: 20, px: 7 },
                ),
              ),
          )
          .child(
            Textarea.new(this.descInput)
              .h(72)
              .p(8)
              .rounded(8)
              .border_1()
              .border_color(this.descFocused ? t.accent : t.input)
              .bg(t.background)
              .text_size(12)
              .text_color(t.foreground),
          )
          .when(Boolean(this.editingId), (el) =>
            el
              .child(sectionLabel(tr(lang, "fieldColumn")))
              .child(
                this.segmented(
                  t,
                  "ed-seg-col",
                  COLUMNS.map((c) => ({
                    id: `ed-col-${c.key}`,
                    label: tr(lang, c.labelKey),
                    px: 10,
                    active: this.colValue === c.key,
                    color: c.key === "todo" ? t.foreground : t[c.token],
                    onClick: (_e, cx) => {
                      this.colValue = c.key;
                      cx.notify();
                    },
                  })),
                ),
              ),
          )
          .child(sectionLabel(tr(lang, "fieldPriority")))
          .child(
            this.segmented(
              t,
              "ed-seg-prio",
              PRIORITIES.map((pr) => ({
                id: `ed-prio-${pr.key}`,
                label: tr(lang, pr.labelKey),
                px: 12,
                active: this.prioValue === pr.key,
                color: t[pr.token],
                onClick: (_e, cx) => {
                  this.prioValue = pr.key;
                  cx.notify();
                },
              })),
            ),
          )
          .child(sectionLabel(tr(lang, "fieldExecutor"), executorHint))
          .child(
            h_flex()
              .gap(6)
              .flex_wrap()
              .children(
                installedAgents.map((a) =>
                  pill(`ed-exec-${a.key}`, a.name, this.roleValue === a.key, (_e, cx) => {
                    this.roleValue = a.key;
                    cx.notify();
                  }),
                ),
              )
              .child(
                pill("ed-exec-shell", tr(lang, "shellName"), this.roleValue === "shell", (_e, cx) => {
                  this.roleValue = "shell";
                  cx.notify();
                }),
              )
              .when(
                Boolean(this.roleValue && this.roleValue !== "shell" && !installedAgents.some((a) => a.key === this.roleValue)),
                (el) =>
                  el.child(
                    pill(
                      `ed-exec-missing-${this.roleValue}`,
                      executorLabel(this.roleValue, this.executors, lang),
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
              .gap(6)
              .flex_wrap()
              .child(
                pill("ed-space-auto", tr(lang, "activeSpace"), !this.spaceIdValue, (_e, cx) => {
                  this.spaceIdValue = "";
                  cx.notify();
                }),
              )
              .children(
                allSpaces.map((s) =>
                  pill(`ed-space-${s.id}`, s.name, this.spaceIdValue === s.id, (_e, cx) => {
                    this.spaceIdValue = s.id;
                    cx.notify();
                  }),
                ),
              ),
          )
          .when(eligibleDeps.length > 0, (el) =>
            el
              .child(sectionLabel(tr(lang, "fieldDependsOn"), tr(lang, "fieldDependsHint")))
              .child(
                h_flex()
                  .gap(6)
                  .flex_wrap()
                  .children(
                    eligibleDeps.slice(0, 12).map((dep) => {
                      const active = this.dependsOn.includes(dep.id);
                      const short = dep.title.length > 18 ? `${dep.title.slice(0, 18)}…` : dep.title;
                      return pill(
                        `ed-dep-${dep.id}`,
                        `${dep.id} ${short}`,
                        active,
                        (_e, cx) => {
                          if (active) this.dependsOn = this.dependsOn.filter((x) => x !== dep.id);
                          else this.dependsOn = [...this.dependsOn, dep.id];
                          cx.notify();
                        },
                        t.working,
                      );
                    }),
                  ),
              ),
          )
          .when(this.hadLinkedTab && !this.unlinkRequested, (el) =>
            el.child(
              h_flex()
                .pt(12)
                .items_center()
                .gap(8)
                .child(
                  pill("ed-unlink", tr(lang, "unlinkBtn"), false, (_e, cx) => {
                    this.unlinkRequested = true;
                    cx.notify();
                  }),
                )
                .child(div().text_size(10.5).text_color(t.dim).child(tr(lang, "unlinkTip"))),
            ),
          )
          .when(this.unlinkRequested, (el) =>
            el.child(div().pt(10).text_size(11).text_color(t.accent).child(tr(lang, "unlinkedNote"))),
          )
          .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error))),
      )
      .child(
        h_flex()
          .pt(14)
          .gap(8)
          .items_center()
          .when(Boolean(this.editingId), (el) => {
            const hasLiveTerm = Boolean(
              this.editingTask &&
                matchLiveTask(
                  this.editingTask,
                  agents(),
                  panes(),
                  new Map(terminals().map((tm) => [tm.address, tm])),
                  spaces(),
                ),
            );
            return el.child(
              footerBtn(
                "ed-delete",
                this.confirmDelete
                  ? tr(lang, hasLiveTerm ? "confirmDeleteCloseBtn" : "confirmDeleteBtn")
                  : tr(lang, "deleteBtn"),
                "danger",
                (_e, cx) => this.deleteEditorTask(cx),
              ),
            );
          })
          .child(div().flex_1())
          .child(footerBtn("ed-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
          .child(
            footerBtn(
              "ed-save",
              this.saving ? tr(lang, "savingBtn") : this.editingId ? tr(lang, "saveBtn") : tr(lang, "createBtn"),
              "primary",
              (_e, cx) => this.saveEditor(cx),
            ),
          ),
      );
  }

  renderAiPlanner(t, cx) {
    const lang = getLang();
    const p = props() ?? {};
    const activeSpace = spaces().find((s) => s.active) ?? null;
    const installedAgents = this.executors.filter((a) => a.installed && a.key !== "shell");
    const canLaunch = installedAgents.length > 0;
    const mode = normalizeAiPlanMode(this.aiMode);
    const labelKeys = { plan: "aiModePlan", organize: "aiModeOrganize", repo: "aiModeRepo" };
    const descKeys = { plan: "aiModePlanDesc", organize: "aiModeOrganizeDesc", repo: "aiModeRepoDesc" };

    return v_flex()
      .id("kanban-ai-planner")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(20)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .pb(4)
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(8)
              .items_center()
              .child(svg("mods/kanban/sparkle.svg").size(15).text_color(t.accent).flex_none())
              .child(div().text_size(15.5).font_semibold().child(tr(lang, "aiPlannerTitle"))),
          )
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .pr(4)
          .child(this.sheetSectionLabel(t, tr(lang, "aiFieldMode")))
          .child(
            h_flex().child(
              this.segmented(
                t,
                "kb-ai-mode-seg",
                AI_PLAN_MODES.map((m) => ({
                  id: `ai-mode-${m}`,
                  label: tr(lang, labelKeys[m]),
                  w: lang === "zh" ? (m === "repo" ? 84 : 64) : m === "plan" ? 64 : m === "organize" ? 84 : 92,
                  active: mode === m,
                  onClick: (_e, cx) => {
                    this.aiMode = m;
                    this.aiError = "";
                    cx.notify();
                  },
                })),
              ),
            ),
          )
          .child(div().pt(6).text_size(11).text_color(t.dim).child(tr(lang, descKeys[mode])))
          .child(
            this.sheetSectionLabel(
              t,
              tr(lang, "aiFieldInstruction"),
              tr(lang, mode === "plan" ? "aiInstructionRequired" : "aiInstructionOptional"),
            ),
          )
          .child(
            Textarea.new(this.aiInput)
              .h(108)
              .p(8)
              .rounded(8)
              .border_1()
              .border_color(this.aiFocused ? t.accent : t.input)
              .bg(t.background)
              .text_size(12)
              .text_color(t.foreground),
          )
          .child(this.sheetSectionLabel(t, tr(lang, "aiFieldAgent")))
          .when(!canLaunch && this.executorsLoading, (el) =>
            el.child(
              h_flex()
                .gap(6)
                .items_center()
                .child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.dim).spin(750))
                .child(div().text_size(11.5).text_color(t.dim).child(tr(lang, "aiDetectingAgents"))),
            ),
          )
          .when(!canLaunch && !this.executorsLoading, (el) =>
            el.child(div().text_size(11.5).text_color(t.working).child(tr(lang, "aiNoAgentInstalled"))),
          )
          .child(
            h_flex()
              .gap(6)
              .flex_wrap()
              .children(
                installedAgents.map((a) =>
                  this.sheetPill(t, `ai-exec-${a.key}`, a.name, this.aiExecutor === a.key, (_e, cx) => {
                    this.aiExecutor = a.key;
                    this.aiError = "";
                    cx.notify();
                  }),
                ),
              ),
          )
          .when(Boolean(activeSpace?.machine), (el) =>
            el.child(div().pt(10).text_size(11).text_color(t.dim).child(tr(lang, "aiRemoteNotice"))),
          )
          .when(Boolean(this.aiError), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.aiError))),
      )
      .child(
        h_flex()
          .pt(14)
          .gap(8)
          .items_center()
          .child(div().flex_1())
          .child(this.sheetFooterBtn(t, "ai-cancel", tr(lang, "cancelBtn"), "secondary", () => closeOverlay(p.overlay)))
          .child(
            this.sheetFooterBtn(
              t,
              "ai-launch",
              tr(lang, "aiLaunchBtn"),
              canLaunch ? "primary" : "disabled",
              (_e, cx) => this.launchAiPlanner(cx),
            ),
          ),
      );
  }

  renderShortcuts(t) {
    const lang = getLang();
    const p = props() ?? {};
    const keycap = (label) =>
      h_flex()
        .px(6)
        .h(20)
        .rounded(5)
        .bg(t.background)
        .border(1)
        .border_color(t.border)
        .items_center()
        .justify_center()
        .flex_none()
        .text_size(10.5)
        .font_medium()
        .text_color(t.foreground)
        .child(label);
    const row = (keys, labelKey) =>
      h_flex()
        .min_h(24)
        .gap(8)
        .items_center()
        .child(h_flex().w(132).flex_none().gap(4).flex_wrap().children(keys.map((key) => keycap(key))))
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(tr(lang, labelKey)));
    const group = (titleKey, rows) =>
      v_flex()
        .flex_none()
        .gap(3)
        .child(div().h(18).text_size(10.5).font_semibold().text_color(t.dim).child(tr(lang, titleKey)))
        .children(rows.map((item) => row(item.keys, item.labelKey)));

    const groups = [
      {
        titleKey: "shortcutGroupNavigation",
        rows: [
          { keys: ["↑ ↓ ← →", "h j k l"], labelKey: "shortcutSelectCard" },
          { keys: ["Shift + ← / →"], labelKey: "shortcutMoveCard" },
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
          { keys: ["?"], labelKey: "shortcutOpenShortcuts" },
        ],
      },
    ];

    return v_flex()
      .id("kanban-shortcuts")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const key = String(e.key ?? "").toLowerCase();
        if (key === "escape" || key === "?" || String(e.key_char ?? "") === "?" || (e.modifiers?.shift && key === "/")) {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(20)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .pb(10)
          .child(div().flex_1().text_size(15.5).font_semibold().child(tr(lang, "shortcutsTitle")))
          .child(
            div()
              .text_size(11)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.text_color(t.foreground))
              .on_mouse_down("left", () => closeOverlay(p.overlay))
              .child("Esc"),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .pr(4)
          .gap(10)
          .children(groups.map((item) => group(item.titleKey, item.rows))),
      );
  }

  renderCard(t, task, byId, live, activeAddr, showSpaceTag, compact = false, spaceById = null) {
    const lang = getLang();
    const colIdx = COLUMNS.findIndex((c) => c.key === task.column);
    const prio = PRIORITIES.find((p) => p.key === task.priority) ?? PRIORITIES[1];
    const prioColor = t[prio.token] ?? t.dim;
    const unmet = unmetDepsOf(task, byId);
    const stMeta = live?.status ? STATUS_META[live.status] : null;
    const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.accent;
    const isFocused = Boolean(live && (live.focused || (live.address && live.address === activeAddr)));
    const isSelected = this.selectedTaskId === task.id;
    const isHovered = this.hoveredCardId === task.id;
    const smooth = isSmoothMotion();
    const isDoneCol = task.column === "done";
    const isDragging =
      this.dragTaskId === task.id &&
      (this.dragOverCol !== task.column || (this.dragOverTaskId && this.dragOverTaskId !== task.id));
    const isInsertBefore = Boolean(this.dragTaskId && this.dragTaskId !== task.id && this.dragOverTaskId === task.id);

    const execName = shortExecutorLabel(task.role, this.executors, lang);
    const fullExecName = executorLabel(task.role, this.executors, lang);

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
    const whisper = canPeek && readLayoutOptions().blocked_preview !== "off" ? (readTerminalTail(live.address, 1)?.[0] ?? "") : "";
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
          .bg(isFocused || (isSelected && live?.status !== "blocked") ? t.raised : t.surface)
          .border(1)
          .border_color(live?.status === "blocked" ? t.blocked : isSelected || isFocused ? t.accent : t.border)
          .cursor_grab()
          .when(smooth, (el) => el.spring("opacity", { response: 160, damping: 1 }))
          .when(this.dragTaskId === task.id, (el) => el.cursor_grabbing())
          .when(isDragging, (el) => el.opacity(0.42))
          .when(isSelected || isFocused, (el) => el.shadow_xs())
          .when(!isSelected && !isFocused && isHovered, (el) => el.shadow_2xs())
          .hover((s) =>
            s.border_color(live?.status === "blocked" ? t.blocked : isSelected || isFocused ? t.accent : t.muted).bg(t.raised),
          )
          .on_hover((hovered, cx) => {
            const next = hovered ? task.id : this.hoveredCardId === task.id ? null : this.hoveredCardId;
            if (next !== this.hoveredCardId) {
              this.hoveredCardId = next;
              cx.notify();
            }
          })
          .on_mouse_down("left", (e, cx) => {
            if (e.click_count >= 2) {
              this.clearDragState();
              cx.stop_propagation();
              this.openEditor(task);
              return;
            }
            if (this.selectedTaskId !== task.id) {
              this.selectedTaskId = task.id;
              cx.notify();
            }
            this.boardHandle?.focus();
            this.dragArmedId = task.id;
            this.dragArmedCol = task.column;
            this.dragStartPos = e.position ? { x: e.position.x, y: e.position.y } : null;
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            this.clearDragState();
            this.openCardMenu(task, live, unmet);
          })
          .on_mouse_move((e, cx) => {
            this.promoteArmedDrag(e, cx);
            if (!this.dragTaskId || this.dragTaskId === task.id) return;
            if (e.pressed_button !== "left") return;
            if (this.dragOverCol !== task.column || this.dragOverTaskId !== task.id) {
              this.dragOverCol = task.column;
              this.dragOverTaskId = task.id;
              cx.notify();
            }
          })
          .on_mouse_up("left", (_e, cx) => {
            const dragId = this.dragTaskId;
            const moveBefore = Boolean(dragId && dragId !== task.id);
            this.clearDragState(cx);
            if (!moveBefore) return;
            cx.stop_propagation();
            this.moveTask(cx, dragId, task.column, task.id);
          })
          // Row 1: Ultra-clean meta + live runtime status
          .child(
            h_flex()
              .gap(6)
              .items_center()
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
                  .child(execName),
              )
              .when(compact && Boolean(machineName), (el) => el.child(machineChip(t, machineName, 68)))
              .child(div().flex_1())
              .when(Boolean(statusLabel), (el) =>
                el.child(
                  h_flex()
                    .gap(4)
                    .items_center()
                    .flex_none()
                    .when(!isDoneCol && live?.status === "working", (s) =>
                      s.child(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.working).spin(750)),
                    )
                    .when(!isDoneCol && live?.status === "blocked", (s) =>
                      s.child(breathingDot(t.blocked, 6, smooth)),
                    )
                    .when(isDoneCol || (live?.status !== "working" && live?.status !== "blocked"), (s) =>
                      s.child(dot(statusBadgeColor, 6)),
                    )
                    .child(div().text_size(10.5).font_medium().text_color(statusBadgeColor).child(statusLabel))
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
                  .child(task.title),
              ),
          )
          // Row 3: Blocked dependency warning OR concise notes
          .when(unmet.length > 0 && !isDoneCol, (el) =>
            el.child(
              h_flex()
                .gap(5)
                .items_center()
                .child(dot(t.blocked, 5))
                .child(div().text_size(10.5).text_color(t.blocked).truncate().child(tr(lang, "blockedBy", { deps: unmet.join(", ") }))),
            ),
          )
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
                    s.child(div().flex_1().min_w(0).text_size(11).text_color(t.dim).truncate().child(task.description.replace(/\s+/g, " "))),
                  )
                  .when(showSpaceTag && Boolean(task.spaceName), (s) =>
                    s.child(div().text_size(10).text_color(t.dim).flex_none().child(task.spaceName)),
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
                .child(whisper),
            ),
          )
          // Row 4: Quiet left icons + focused right action(s)
          .child(
            h_flex()
              .pt(compact ? 0 : 1)
              .gap(2)
              .items_center()
              .child(
                h_flex()
                  .id(`kb-card-tools-${task.id}`)
                  .gap(2)
                  .flex_none()
                  .items_center()
                  .opacity(isHovered || isSelected ? 1 : 0.44)
                  .when(smooth, (el) => el.spring("opacity", { response: 150, damping: 1 }))
                  .when(colIdx > 0 && !isDoneCol, (el) =>
                    el.child(
                      this.ghostIconBtn(
                        t,
                        `kb-left-${task.id}`,
                        "mods/workspace-chrome/chevron-left.svg",
                        tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx - 1].labelKey) }),
                        (_e, cx) => this.stepTask(cx, task, -1),
                        ghostSize,
                      ),
                    ),
                  )
                  .when(colIdx < COLUMNS.length - 1, (el) =>
                    el.child(
                      this.ghostIconBtn(
                        t,
                        `kb-right-${task.id}`,
                        "mods/workspace-chrome/chevron-right.svg",
                        tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx + 1].labelKey) }),
                        (_e, cx) => this.stepTask(cx, task, 1),
                        ghostSize,
                      ),
                    ),
                  )
                  .child(
                    this.ghostIconBtn(
                      t,
                      `kb-edit-${task.id}`,
                      "mods/workspace-chrome/square-pen.svg",
                      tr(lang, "editTask"),
                      () => this.openEditor(task),
                      ghostSize,
                    ),
                  ),
              )
              .child(div().flex_1())
              .when(isDoneCol && Boolean(live), (el) =>
                el.child(
                  this.cardPillBtn(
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
                  this.cardPillBtn(
                    t,
                    `kb-reopen-${task.id}`,
                    tr(lang, "reopenBtn"),
                    tr(lang, "reopenTip"),
                    (_e, cx) => this.moveTask(cx, task.id, "todo"),
                    { kind: "ghost", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(task.column === "in_progress" && live?.status === "done", (el) =>
                el.child(
                  this.cardPillBtn(
                    t,
                    `kb-to-review-${task.id}`,
                    tr(lang, "sendToReview"),
                    tr(lang, "sendToReviewTip"),
                    (_e, cx) => this.moveTask(cx, task.id, "in_review"),
                    { kind: "accent", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(canPeek, (el) =>
                el.child(
                  this.cardPillBtn(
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
                  this.cardPillBtn(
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
                    (_e, cx) => this.runOrFocusTask(cx, task, live, unmet),
                    { kind: live || unmet.length === 0 ? "primary" : "dim", px: pillPx(9), h: pillH },
                  ),
                ),
              ),
          ),
      );
  }

  handleBoardKeyDown(e, cx, filtered, liveByTaskId, byId) {
    if (this.quickAddOpen && this.quickAddFocused) return;

    const mod = Boolean(e.modifiers?.control || e.modifiers?.platform);
    const shift = Boolean(e.modifiers?.shift);
    const alt = Boolean(e.modifiers?.alt);
    const key = String(e.key ?? "").toLowerCase();
    const ch = String(e.key_char ?? "");

    if (
      ((mod && shift && key === "z") || (e.modifiers?.control && !shift && key === "y")) &&
      this.redoStack.length > 0
    ) {
      this.redoLastChange(cx);
      cx.stop_propagation();
      return;
    }
    if (mod && !shift && key === "z" && this.undoStack.length > 0) {
      this.undoLastChange(cx);
      cx.stop_propagation();
      return;
    }
    if (mod || alt) return;

    const selectedTask = filtered.find((task) => task.id === this.selectedTaskId) ?? null;
    const selectedLive = selectedTask ? liveByTaskId.get(selectedTask.id) ?? null : null;
    const selectedUnmet = selectedTask ? unmetDepsOf(selectedTask, byId) : [];

    if (shift && (key === "arrowleft" || key === "h" || key === "arrowright" || key === "l")) {
      if (selectedTask) this.stepTask(cx, selectedTask, key === "arrowleft" || key === "h" ? -1 : 1);
      cx.stop_propagation();
      return;
    }

    const direction =
      key === "arrowdown" || key === "j"
        ? "down"
        : key === "arrowup" || key === "k"
          ? "up"
          : !shift && (key === "arrowleft" || key === "h")
            ? "left"
            : !shift && (key === "arrowright" || key === "l")
              ? "right"
              : null;
    if (direction) {
      const columnsCards = COLUMNS.map((col) => filtered.filter((task) => task.column === col.key));
      const target = moveBoardSelection(columnsCards, this.selectedTaskId, direction);
      if (target) {
        this.selectedTaskId = target.taskId;
        this.colScrollHandles?.[COLUMNS[target.colIdx].key]?.scroll_to_item(target.rowIdx);
        cx.notify();
      }
      cx.stop_propagation();
      return;
    }

    if ((key === "space" || key === " " || ch === " ") && selectedTask) {
      this.openQuickLook(selectedTask);
      cx.stop_propagation();
      return;
    }
    if (key === "enter" && selectedTask) {
      if (selectedTask.column === "done") this.openEditor(selectedTask);
      else this.runOrFocusTask(cx, selectedTask, selectedLive, selectedUnmet);
      cx.stop_propagation();
      return;
    }
    if (key === "p" && selectedTask && selectedLive?.status === "blocked" && selectedLive.address) {
      run("terminal.peek", { terminal: selectedLive.address });
      cx.stop_propagation();
      return;
    }
    if (key === "e" && selectedTask) {
      this.openEditor(selectedTask);
      cx.stop_propagation();
      return;
    }
    if (key === "n") {
      this.toggleQuickAdd(cx);
      cx.stop_propagation();
      return;
    }
    if (key === "a") {
      this.openAiPlanner();
      cx.stop_propagation();
      return;
    }
    if (key === "?" || ch === "?" || (shift && key === "/")) {
      this.openShortcutsOverlay();
      cx.stop_propagation();
      return;
    }
    if (key === "/" && !shift && ch !== "?") {
      setShared(FOCUS_SEARCH_KEY, Date.now());
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "1" || key === "2" || key === "3") {
      this.setWorkspaceMode(key === "1" ? "board" : key === "2" ? "split" : "terminal");
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "c") {
      this.toggleDensity();
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "escape" && this.selectedTaskId) {
      this.selectedTaskId = null;
      cx.stop_propagation();
      cx.notify();
    }
  }

  renderBoard(t, cx) {
    this.syncIfStale(cx);
    const lang = getLang();
    const agentList = agents();
    const paneList = panes();
    const spaceList = spaces();
    const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
    const activeSpace = spaceList.find((s) => s.active);
    const activeAddr = focused()?.agent ?? focused()?.terminal ?? null;

    const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
    const prioFilter = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
    const query = String(shared(QUERY_KEY) ?? "");

    const allTasks = this.store.tasks;
    const byId = new Map(allTasks.map((x) => [x.id, x]));
    const filtered = filterTasks(allTasks, {
      scope,
      activeSpaceId: activeSpace?.id ?? "",
      priority: prioFilter,
      query,
    });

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
      if (badgeText !== this.lastBadgeText) {
        this.lastBadgeText = badgeText;
        setBadge(badgeText);
      }
      const winTitle = formatWindowTitle(activity, lang);
      if (winTitle !== this.lastWindowTitle) {
        this.lastWindowTitle = winTitle;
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
    if (hasActiveElapsed && !checking() && window()?.visible !== false && !this.ageTickPending) {
      this.ageTickPending = true;
      this.ageTimer = cx.timer.after(30_000, (cx) => {
        this.ageTickPending = false;
        this.ageTimer = null;
        if (this.disposed) return;
        if (window()?.visible !== false) cx.notify();
      });
    }

    const urgentOrder = ["blocked", "working", "done", "idle"];
    setAgentOrder(urgentOrder.flatMap((st) => agentList.filter((a) => a.status === st).map((a) => a.address)));

    const clearDrag = (cx) => this.clearDragState(cx);

    const doneCount = allTasks.filter((x) => x.column === "done").length;
    const archivedCount = this.store.archived?.length ?? 0;

    const ext = this.undoBanner;
    const extLabel = ext
      ? ext.undid
        ? tr(lang, "undoDoneBody", { action: undoActionLabel(lang, ext) })
        : undoBannerLabel(lang, ext, this.undoStack.length)
      : "";

    return v_flex()
      .id("kb-board-root")
      .track_focus(this.boardHandle)
      .on_key_down((e, cx) => this.handleBoardKeyDown(e, cx, filtered, liveByTaskId, byId))
      .on_mouse_down("left", () => this.boardHandle?.focus())
      .size_full()
      .bg(t.canvas)
      .on_mouse_up("left", (_e, cx) => clearDrag(cx))
      .on_window_mouse_move((e, cx) => {
        if (!this.dragArmedId && !this.dragTaskId) return;
        this.promoteArmedDrag(e, cx);
        if (e.pressed_button !== "left") clearDrag(cx);
      })
      .on_window_mouse_up("left", (_e, cx) => {
        if (!this.dragArmedId && !this.dragTaskId) return;
        cx.timer.after(0, (cx) => {
          if (!this.disposed) this.clearDragState(cx);
        });
      })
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
              const colColor = t[col.token] ?? t.dim;
              const colLabel = tr(lang, col.labelKey);
              const isDropTarget = Boolean(
                this.dragTaskId && this.dragOverCol === col.key && this.dragOriginCol !== col.key && !this.dragOverTaskId,
              );
              const showWelcome =
                col.key === "todo" &&
                cards.length === 0 &&
                shouldShowWelcomeCard({
                  store: this.store,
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
                .border_color(isDropTarget ? t.accent : t.border)
                .on_mouse_move((e, cx) => {
                  this.promoteArmedDrag(e, cx);
                  if (!this.dragTaskId) return;
                  if (e.pressed_button !== "left") {
                    clearDrag(cx);
                    return;
                  }
                  if (this.dragOverCol !== col.key) {
                    this.dragOverCol = col.key;
                    this.dragOverTaskId = null;
                    cx.notify();
                  }
                })
                .on_mouse_up("left", (_e, cx) => {
                  const id = this.dragTaskId;
                  const origin = this.dragOriginCol;
                  this.clearDragState(cx);
                  if (id && origin !== col.key) {
                    cx.stop_propagation();
                    this.moveTask(cx, id, col.key);
                  }
                })
                .child(
                  v_flex()
                    .flex_none()
                    .gap(0)
                    .child(
                      h_flex()
                        .h(26)
                        .mb(isDropTarget || (col.key === "todo" && this.quickAddOpen) ? 8 : 0)
                        .flex_none()
                    .items_center()
                    .gap(7)
                    .px(3)
                    .child(dot(colColor, 7))
                    .child(div().text_size(12.5).font_semibold().text_color(t.foreground).truncate().child(colLabel))
                    .child(
                      div()
                        .px(6)
                        .py(1)
                        .rounded(6)
                        .bg(t.surface)
                        .text_size(10.5)
                        .font_medium()
                        .text_color(colColor)
                        .min_w(20)
                        .flex()
                        .items_center()
                        .justify_center()
                        .flex_none()
                        .child(String(cards.length)),
                    )
                    .child(div().flex_1())
                    .when(col.key === "todo", (el) =>
                      el.child(
                        this.ghostIconBtn(
                          t,
                          "kb-add-todo",
                          "mods/workspace-chrome/plus.svg",
                          tr(lang, "addInTodoTip"),
                          (_e, cx) => this.toggleQuickAdd(cx),
                          { size: 22, iconSize: 12, color: this.quickAddOpen ? t.accent : t.dim },
                        ),
                      ),
                    )
                    .when(col.key === "done" && archivedCount > 0, (el) =>
                      el.child(
                        this.ghostIconBtn(
                          t,
                          "kb-open-archive",
                          "mods/workspace-chrome/clock.svg",
                          tr(lang, "openArchiveTip", { n: archivedCount }),
                          () => this.openArchive(),
                          { size: 22, iconSize: 12 },
                        ),
                      ),
                    )
                    .when(col.key === "done" && doneCount > 0, (el) =>
                      el.child(
                        this.confirmArchive
                          ? this.cardPillBtn(
                              t,
                              "kb-archive-confirm",
                              tr(lang, "confirmArchiveDone"),
                              tr(lang, "archiveDoneTip"),
                              (_e, cx) => this.archiveDone(cx),
                              { kind: "warn", px: 7 },
                            )
                          : this.ghostIconBtn(
                              t,
                              "kb-archive-done",
                              "mods/workspace-chrome/archive.svg",
                              tr(lang, "archiveDoneTip"),
                              (_e, cx) => this.archiveDone(cx),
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
                              .border_color(t.accent)
                              .bg(t.surface)
                              .text_size(11)
                              .font_medium()
                              .text_color(t.accent)
                              .child(tr(lang, "dropInto", { col: colLabel })),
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
                          .h(this.quickAddOpen ? 38 : 0)
                          .opacity(this.quickAddOpen ? 1 : 0)
                          .when(smooth, (el) =>
                            el
                              .spring("height", { response: 210, damping: 1 })
                              .spring("opacity", { response: 150, damping: 1 }),
                          )
                          .when(this.quickAddOpen, (inner) =>
                            inner.child(
                              h_flex()
                                .id("kb-quick-add")
                                .w_full()
                                .h(38)
                                .px(8)
                                .py(6)
                                .gap(5)
                                .items_center()
                                .rounded(10)
                                .bg(t.surface)
                                .border(1)
                                .border_color(this.quickAddFocused ? t.accent : t.border)
                                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                                .on_key_down((e, cx) => {
                                  if (e.key !== "escape") return;
                                  this.closeQuickAdd();
                                  this.boardHandle?.focus();
                                  cx.stop_propagation();
                                  cx.notify();
                                })
                                .child(
                                  div()
                                    .flex_1()
                                    .min_w(0)
                                    .child(Input.new(this.activeQuickAddInput()).h(24).text_size(12).text_color(t.foreground)),
                                )
                                .child(
                                  this.ghostIconBtn(
                                    t,
                                    "kb-quick-add-expand",
                                    "mods/workspace-chrome/square-pen.svg",
                                    tr(lang, "quickAddOpenEditorTip"),
                                    (_e, cx) => this.openQuickAddEditor(cx),
                                    { size: 22, iconSize: 11 },
                                  ),
                                )
                                .child(
                                  this.ghostIconBtn(
                                    t,
                                    "kb-quick-add-close",
                                    "mods/workspace-chrome/x.svg",
                                    tr(lang, "quickAddCloseTip"),
                                    (_e, cx) => {
                                      this.closeQuickAdd();
                                      cx.notify();
                                    },
                                    { size: 22, iconSize: 10 },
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
                    .when(Boolean(this.colScrollHandles?.[col.key]), (el) => el.track_scroll(this.colScrollHandles[col.key]))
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
                                this.ghostIconBtn(
                                  t,
                                  "kb-welcome-dismiss",
                                  "mods/workspace-chrome/x.svg",
                                  tr(lang, "welcomeDismissTip"),
                                  (_e, cx) => this.dismissWelcome(cx),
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
                                this.dismissWelcome(cx);
                                this.openAiPlanner("repo");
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
                              .on_click((_e, cx) => this.seedStarterTasks(cx))
                              .child(tr(lang, "welcomeStarterBtn")),
                          ),
                      ),
                    )
                    .when(cards.length === 0 && !showWelcome, (el) =>
                      el.child(
                        div()
                          .px(11)
                          .py(12)
                          .rounded(10)
                          .border(1)
                          .border_color(t.border)
                          .bg(t.surface)
                          .text_size(11.5)
                          .text_color(t.dim)
                          .child(query ? tr(lang, "emptySearch") : col.key === "todo" ? tr(lang, "emptyTodo") : tr(lang, "emptyCol")),
                      ),
                    )
                    .children(
                      cards.map((task) =>
                        this.renderCard(
                          t,
                          task,
                          byId,
                          liveByTaskId.get(task.id) ?? null,
                          activeAddr,
                          scope === "all" && spaceList.length > 1,
                          compact,
                          spaceById,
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
                      .on_click(() => {
                        this.expandDock();
                        run("agent.focus", { terminal: a.address });
                      })
                      .child(dot(stColor, 6))
                      .child(div().text_size(11).text_color(t.foreground).child(a.tab_name))
                      .child(div().text_size(10).text_color(t.dim).child(a.space_name));
                  }),
                ),
            ),
        ),
      )
      .child(
        (() => {
          const starterCount = allTasks.filter((task) => task?.starter === true).length;
          const showStarterStrip = starterCount > 0 && !this.starterStripDismissed;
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
                      .child(tr(lang, "starterBannerLabel", { n: starterCount })),
                  )
                  .child(
                    this.cardPillBtn(
                      t,
                      "kb-clear-starter",
                      tr(lang, "clearStarterBtn"),
                      tr(lang, "clearStarterTip"),
                      (_e, cx) => this.clearStarterSamples(cx),
                      { h: 20, px: 8 },
                    ),
                  )
                  .child(
                    this.ghostIconBtn(
                      t,
                      "kb-starter-strip-dismiss",
                      "mods/workspace-chrome/x.svg",
                      tr(lang, "dismissTip"),
                      (_e, cx) => {
                        this.starterStripDismissed = true;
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
          .h(ext ? 32 : 0)
          .opacity(ext ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 220, damping: 1 })
              .spring("opacity", { response: 160, damping: 1 }),
          )
          .when(Boolean(ext), (inner) =>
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
                .when(this.undoStack.length > 0, (el) =>
                  el.child(
                    this.cardPillBtn(
                      t,
                      "kb-external-undo",
                      tr(lang, "undoBtn"),
                      tr(lang, "undoTip"),
                      (_e, cx) => this.undoLastChange(cx),
                      { kind: "accent", h: 20, px: 8 },
                    ),
                  ),
                )
                .when(this.redoStack.length > 0, (el) =>
                  el.child(
                    this.cardPillBtn(
                      t,
                      "kb-external-redo",
                      tr(lang, "redoBtn"),
                      tr(lang, "redoTip"),
                      (_e, cx) => this.redoLastChange(cx),
                      { h: 20, px: 8 },
                    ),
                  ),
                )
                .child(
                  this.ghostIconBtn(
                    t,
                    "kb-external-dismiss",
                    "mods/workspace-chrome/x.svg",
                    tr(lang, "dismissTip"),
                    (_e, cx) => this.dismissUndoBanner(cx),
                    { size: 22, iconSize: 11 },
                  ),
                ),
            ),
          ),
      );
  }

  render(cx) {
    const t = theme();
    if (this.role === "header") return this.renderHeader(t, cx);
    if (this.role === "space-picker") return this.renderSpacePicker(t);
    if (this.role === "card-menu") return this.renderCardMenu(t);
    if (this.role === "terminals") return this.renderTerminalsBar(t);
    if (this.role === "pane") return this.renderPaneHeader(t);
    if (this.role === "editor") return this.renderEditor(t, cx);
    if (this.role === "ai-planner") return this.renderAiPlanner(t, cx);
    if (this.role === "quick-look") return this.renderQuickLook(t, cx);
    if (this.role === "handoff") return this.renderHandoff(t, cx);
    if (this.role === "archive") return this.renderArchive(t, cx);
    if (this.role === "shortcuts") return this.renderShortcuts(t);
    return this.renderBoard(t, cx);
  }
}
