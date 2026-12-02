// Herdr Kanban — Pure native GPUI task board & stacked terminal dock.
// Invariants: zero network requests, zero exec/hc calls, zero third-party deps, pure local JSON storage.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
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
  setAgentOrder,
  appHome,
  readTextFile,
  writeTextFile,
  shared,
  setShared,
  checking,
  notify,
  nextCommand,
} from "herdr";
import { tr } from "./i18n.js";
import {
  COLUMNS,
  PRIORITIES,
  emptyStore,
  normalizeStore,
  wouldCycle,
  unmetDepsOf,
  moveOrReorderTask,
  filterTasks,
  archiveDoneTasks,
  buildTabName,
} from "./store.js";

const REV_KEY = "kanban.rev";
const LANG_KEY = "kanban.lang";
const SCOPE_KEY = "kanban.scope";
const PRIO_KEY = "kanban.priority";
const QUERY_KEY = "kanban.query";
const FOCUS_SEARCH_KEY = "kanban.focusSearch";
const KNOWN_CACHE_KEY = "new-menu.agents";

const STATUS_META = {
  blocked: { labelKey: "stBlocked", token: "blocked", rank: 4 },
  working: { labelKey: "stWorking", token: "working", rank: 3 },
  done: { labelKey: "stDone", token: "accent", rank: 2 },
  idle: { labelKey: "stIdle", token: "idle", rank: 1 },
};

const dot = (color, size = 7) => div().size(size).rounded(size).bg(color).flex_none();

function normSlash(p) {
  return String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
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

// Combines agents(), panes(), and terminals() for immediate, honest runtime status.
function matchLiveTask(task, agentList, paneList, termByAddr, spaceList) {
  const prefix = `${task.id} `;
  const matchName = (name) => Boolean(name && ((task.tabName && name === task.tabName) || name === task.id || name.startsWith(prefix)));
  const sameSpace = (sid) => !task.spaceId || sid === task.spaceId;

  const ag = agentList.find((a) => sameSpace(a.space) && matchName(a.tab_name));
  if (ag) {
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

async function mutateStore(mutator, lang) {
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
      setShared(REV_KEY, Date.now() + Math.random());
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
    this.lastRev = shared(REV_KEY) ?? 0;
    this.lastSearchFocus = shared(FOCUS_SEARCH_KEY) ?? 0;

    const activeMachine = spaces().find((s) => s.active)?.machine ?? null;
    this.executors = cachedExecutors(activeMachine);

    this.dragTaskId = null;
    this.dragOriginCol = null;
    this.dragOverCol = null;
    this.dragOverTaskId = null;
    this.confirmArchive = false;

    if (this.role === "header") {
      this.searchFocused = false;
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

    if (this.role === "space-picker") {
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
      this.titleText = existing?.title ?? "";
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

    if (!checking() && this.role === "board") {
      this.load(cx);
      this.refreshExecutors(cx, activeMachine);
      cx.spawn(async (cx) => {
        for (;;) {
          const cmd = await nextCommand();
          if (cmd === "new") this.openEditor(null);
          else if (cmd === "search") setShared(FOCUS_SEARCH_KEY, Date.now());
          else if (cmd === "toggle_dock") this.toggleDock();
          else if (cmd === "lang") setShared(LANG_KEY, getLang() === "zh" ? "en" : "zh");
          cx.notify();
        }
      });
    }
  }

  close() {
    if (this.searchInputs) {
      for (const inp of Object.values(this.searchInputs)) {
        try { inp.release(); } catch {}
      }
      this.searchInputs = null;
    }
    for (const ref of ["titleInput", "descInput"]) {
      if (this[ref]) {
        try { this[ref].release(); } catch {}
        this[ref] = null;
      }
    }
  }

  refreshExecutors(cx, machine = null) {
    if (checking()) return;
    const where = machine ?? "";
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: machine });
        if (Array.isArray(list)) {
          this.executors = list;
          setShared(KNOWN_CACHE_KEY, { ...(shared(KNOWN_CACHE_KEY) ?? {}), [where]: list });
          cx.notify();
        }
      } catch {}
    });
  }

  load(cx) {
    if (checking() || this.loading) return;
    this.loading = true;
    const revAtStart = shared(REV_KEY) ?? 0;
    this.lastRev = revAtStart;
    cx.spawn(async (cx) => {
      try {
        const { data } = await readStore();
        this.store = data;
      } finally {
        this.loading = false;
        cx.notify();
        const latestRev = shared(REV_KEY) ?? 0;
        if (latestRev !== revAtStart) this.load(cx);
      }
    });
  }

  syncIfStale(cx) {
    if (checking()) return;
    const rev = shared(REV_KEY) ?? 0;
    if (rev !== this.lastRev && !this.loading) {
      this.lastRev = rev;
      this.load(cx);
    }
  }

  isDockCollapsed() {
    return Boolean(findNode(layout(), "live-terminals")?.hidden);
  }

  expandDock() {
    if (this.isDockCollapsed()) {
      run("layout.show", { id: "live-terminals" });
      run("layout.resize", { id: "workspace", weight: 42 });
      run("layout.resize", { id: "kanban-board", weight: 58 });
    }
  }

  toggleDock() {
    if (this.isDockCollapsed()) {
      this.expandDock();
    } else {
      run("layout.hide", { id: "live-terminals" });
      run("layout.resize", { id: "workspace", px: 54 });
    }
  }

  openEditor(task = null) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 540,
      height: task ? 610 : 560,
      props: {
        role: "editor",
        task,
        allTasks: this.store.tasks,
        executors: this.executors,
      },
    });
  }

  openSpacePicker() {
    const count = spaces().length;
    openOverlay({
      mod: "kanban",
      kind: "popup",
      width: 248,
      height: Math.min(380, 128 + Math.max(1, count) * 32),
      props: { role: "space-picker" },
    });
  }

  openNewMenu() {
    openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
  }

  moveTask(cx, taskId, targetCol, beforeTaskId = null) {
    const lang = getLang();
    cx.spawn(async (cx) => {
      let blocked = [];
      const updated = await mutateStore((data) => {
        const res = moveOrReorderTask(data, taskId, targetCol, beforeTaskId);
        blocked = res.blocked;
        return res.changed;
      }, lang);
      if (blocked.length > 0) {
        notify({
          title: tr(lang, "warnBlockedTitle", { id: taskId }),
          body: tr(lang, "warnBlockedBody", { deps: blocked.join(", ") }),
          level: "warning",
        });
      }
      if (updated) {
        this.store = updated;
        cx.notify();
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
      const updated = await mutateStore((data) => {
        archivedTasks = data.tasks.filter((t) => t.column === "done");
        count = archiveDoneTasks(data);
        return count > 0;
      }, lang);
      if (updated && count > 0) {
        for (const t of archivedTasks) closeLinkedTerminal(t);
        this.store = updated;
        notify({
          title: tr(lang, "archivedNoticeTitle"),
          body: tr(lang, "archivedNoticeBody", { count }),
          level: "info",
        });
        cx.notify();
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

  runOrFocusTask(cx, task, live, unmetDeps) {
    const lang = getLang();
    if (live) {
      this.expandDock();
      if (live.kind === "agent" && live.address) {
        run("agent.focus", { terminal: live.address });
      } else {
        run("space.select", { id: live.spaceId });
        run("tab.select", { id: live.tabId });
      }
      return;
    }

    if (unmetDeps.length > 0) {
      notify({
        title: tr(lang, "warnBlockedTitle", { id: task.id }),
        body: tr(lang, "warnBlockedBody", { deps: unmetDeps.join(", ") }),
        level: "warning",
      });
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
      }, lang);
      if (updated) {
        this.store = updated;
        cx.notify();
      }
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
          item.updatedAt = now;
        } else {
          const id = `T-${data.nextSeq}`;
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
      }, lang);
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
      }, getLang());
      this.saving = false;
      if (updated) {
        closeLinkedTerminal(removedTask);
        if (overlayId) closeOverlay(overlayId);
      } else {
        cx.notify();
      }
    });
  }

  // iOS solid segmented control (no frosted glass, crisp elevated active thumb).
  segmented(t, id, items) {
    const stop = (_e, cx) => cx.stop_propagation();
    return h_flex()
      .id(id)
      .h(28)
      .p(2)
      .gap(2)
      .flex_none()
      .items_center()
      .rounded(8)
      .bg(t.background)
      .border(1)
      .border_color(t.border)
      .children(
        items.map((it) =>
          h_flex()
            .id(it.id)
            .h(22)
            .px(it.px ?? 8)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(6)
            .bg(it.active ? t.raised : t.background)
            .text_size(11)
            .font_medium()
            .text_color(it.active ? (it.color ?? t.foreground) : t.muted)
            .cursor_pointer()
            .when(!it.active, (el) => el.hover((s) => s.text_color(t.foreground)))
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
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(svg(iconPath).size(opts.iconSize ?? 12).flex_none());
  }

  cardPillBtn(t, id, content, tooltipText, onClick, opts = {}) {
    const stop = (_e, cx) => cx.stop_propagation();
    const kind = opts.kind ?? "ghost";
    const bg = kind === "primary" || kind === "accent" || kind === "warn" ? t.raised : t.chrome;
    const border = kind === "primary" || kind === "accent" ? t.accent : kind === "warn" ? t.working : t.border;
    const color =
      kind === "dim"
        ? t.dim
        : kind === "primary" || kind === "accent"
          ? t.accent
          : kind === "warn"
            ? t.working
            : t.muted;
    return h_flex()
      .id(id)
      .h(23)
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
    const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
    const prio = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
    const query = String(shared(QUERY_KEY) ?? "");

    const activeSearch = this.searchInputs?.[lang] ?? this.searchInputs?.en;
    const focusReq = shared(FOCUS_SEARCH_KEY) ?? 0;
    if (focusReq !== this.lastSearchFocus) {
      this.lastSearchFocus = focusReq;
      activeSearch?.focus();
    }

    const root = layout();
    const zoom = Number(settings()?.zoom) || 1;
    const macInset =
      w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && Array.isArray(root?.traffic_lights)
        ? Math.max(14, (root.traffic_lights[0] + 66) / zoom)
        : 14;
    const stop = (_e, cx) => cx.stop_propagation();

    return h_flex()
      .size_full()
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
          .max_w(168)
          .flex_none()
          .items_center()
          .rounded(7)
          .bg(t.surface)
          .border(1)
          .border_color(t.border)
          .cursor_pointer()
          .tooltip(tr(lang, "spaceSwitcherTip"))
          .hover((s) => s.bg(t.hover).border_color(t.muted))
          .on_mouse_down("left", stop)
          .on_click(() => this.openSpacePicker())
          .child(dot(active?.status ? (t[STATUS_META[active.status]?.token] ?? t.accent) : t.accent, 6))
          .child(
            div()
              .min_w(0)
              .text_size(12.5)
              .font_semibold()
              .text_color(t.foreground)
              .truncate()
              .child(active?.name ?? tr(lang, "noSpace")),
          )
          .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).text_color(t.dim).flex_none()),
      )
      .child(
        this.segmented(t, "kb-seg-scope", [
          { id: "kb-scope-all", label: tr(lang, "scopeAll"), active: scope === "all", onClick: () => setShared(SCOPE_KEY, "all") },
          { id: "kb-scope-space", label: tr(lang, "scopeSpace"), active: scope === "space", onClick: () => setShared(SCOPE_KEY, "space") },
        ]),
      )
      .child(
        this.segmented(t, "kb-seg-prio", [
          { id: "kb-prio-all", label: tr(lang, "prioAll"), px: 7, active: prio === "all", onClick: () => setShared(PRIO_KEY, "all") },
          ...PRIORITIES.map((p) => ({
            id: `kb-prio-${p.key}`,
            label: tr(lang, p.shortKey),
            px: 7,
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
          .w(156)
          .h(28)
          .px(8)
          .gap(6)
          .flex_none()
          .items_center()
          .rounded(7)
          .bg(t.background)
          .border(1)
          .border_color(this.searchFocused ? t.accent : t.border)
          .on_mouse_down("left", stop)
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
      );
  }

  renderSpacePicker(t) {
    const lang = getLang();
    const p = props() ?? {};
    const allSpaces = spaces();

    const row = (id, leading, label, trailing, active, onClick) =>
      h_flex()
        .id(id)
        .h(30)
        .px(10)
        .gap(8)
        .rounded(7)
        .items_center()
        .flex_none()
        .bg(active ? t.raised : t.popover)
        .text_size(12)
        .text_color(active ? t.foreground : t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => {
          closeOverlay(p.overlay);
          onClick();
        })
        .child(leading)
        .child(div().flex_1().min_w(0).truncate().child(label))
        .when(Boolean(trailing), (el) => el.child(trailing));

    return v_flex()
      .id("kb-space-popup")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          closeOverlay(p.overlay);
          cx.stop_propagation();
        }
      })
      .size_full()
      .p(6)
      .gap(2)
      .bg(t.popover)
      .child(div().px(10).pt(4).pb(4).text_size(11).font_medium().text_color(t.dim).child(tr(lang, "spacesHeading")))
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .gap(2)
          .when(allSpaces.length === 0, (el) =>
            el.child(div().px(10).py(6).text_size(11.5).text_color(t.dim).child(tr(lang, "noSpace"))),
          )
          .children(
            allSpaces.map((s) => {
              const stToken = STATUS_META[s.status]?.token;
              return row(
                `kb-sp-${s.id}`,
                dot(stToken ? t[stToken] : s.active ? t.accent : t.dim, 6),
                s.name,
                s.active
                  ? svg("mods/workspace-chrome/check.svg").size(12).text_color(t.accent)
                  : div().text_size(10.5).text_color(t.dim).child(String((s.tabs ?? []).length)),
                s.active,
                () => run("space.select", { id: s.id }),
              );
            }),
          ),
      )
      .child(div().h(1).my(4).mx(6).bg(t.border))
      .child(
        row(
          "kb-sp-open-folder",
          svg("mods/workspace-chrome/folder-plus.svg").size(13).text_color(t.muted),
          tr(lang, "openFolder"),
          null,
          false,
          () => {
            pickFolder({ prompt: tr(lang, "pickFolderPrompt") }).then((folder) => {
              if (folder) run("space.new", { folder });
            });
          },
        ),
      )
      .child(
        row(
          "kb-sp-new",
          svg("mods/workspace-chrome/plus.svg").size(13).text_color(t.muted),
          tr(lang, "newSpace"),
          null,
          false,
          () => run("space.new"),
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
              ? svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(900)
              : dot(badgeColor, 6),
          )
          .child(div().text_size(11.5).font_semibold().text_color(t.foreground).child(tr(lang, "dockLabel")))
          .child(div().text_size(11).text_color(t.muted).child(countText)),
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
                .on_click(() => {
                  this.expandDock();
                  run("tab.select", { id: tb.id });
                })
                .when(status === "working", (el) =>
                  el.child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(900)),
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
              () => this.openNewMenu(),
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
              "kb-dock-toggle",
              collapsed ? "mods/workspace-chrome/panel-bottom.svg" : "mods/workspace-chrome/chevron-down.svg",
              tr(lang, collapsed ? "dockExpandTip" : "dockCollapseTip"),
              () => this.toggleDock(),
              { color: collapsed ? t.accent : t.dim },
            ),
          ),
      );
  }

  renderPaneHeader(t) {
    const lang = getLang();
    const p = panes().find((x) => x.pane === props().pane);
    const core = p?.terminal ? terminals().find((tm) => tm.address === p.terminal) : null;
    const rawSt = p?.status ?? (STATUS_META[core?.status] ? core.status : null);
    const stMeta = rawSt ? STATUS_META[rawSt] : null;
    const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.dim;

    return h_flex()
      .size_full()
      .px(10)
      .items_center()
      .gap(7)
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .child(icon(p?.program, 13, t.foreground))
      .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(p?.program?.name ?? tr(lang, "shellName")))
      .when(Boolean(p?.branch), (el) =>
        el.child(
          h_flex()
            .px(6)
            .h(18)
            .gap(4)
            .flex_none()
            .items_center()
            .rounded(5)
            .bg(t.surface)
            .child(svg("mods/workspace-chrome/git-branch.svg").size(10).text_color(t.dim))
            .child(div().text_size(10.5).text_color(t.muted).child(p.branch)),
        ),
      )
      .when(Boolean(p?.cwd), (el) => el.child(div().flex_1().min_w(0).text_size(11).text_color(t.dim).truncate().child(p.cwd)))
      .when(!p?.cwd, (el) => el.child(div().flex_1()))
      .when(Boolean(stMeta), (el) =>
        el.child(
          h_flex()
            .gap(4)
            .items_center()
            .flex_none()
            .when(rawSt === "working", (s) =>
              s.child(svg("mods/workspace-chrome/spinner.svg").size(11).text_color(t.working).spin(900)),
            )
            .when(rawSt !== "working", (s) => s.child(dot(stColor, 6)))
            .child(div().text_size(10.5).font_medium().text_color(stColor).child(tr(lang, stMeta.labelKey))),
        ),
      )
      .when(Boolean(p?.pane), (el) =>
        el
          .child(
            this.ghostIconBtn(
              t,
              `kb-pane-zoom-${p.pane}`,
              "mods/workspace-chrome/square.svg",
              tr(lang, "paneZoomTip"),
              () => run("pane.zoom", { pane: p.pane }),
              { size: 22, iconSize: 11, color: p.zoomed ? t.accent : t.dim },
            ),
          )
          .child(
            this.ghostIconBtn(
              t,
              `kb-pane-close-${p.pane}`,
              "mods/workspace-chrome/x.svg",
              tr(lang, "paneCloseTip"),
              () => run("pane.close", { pane: p.pane }),
              { size: 22, iconSize: 11, hoverColor: t.blocked },
            ),
          ),
      );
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

    const sectionLabel = (text, hint = "") =>
      h_flex()
        .pt(12)
        .pb(5)
        .gap(8)
        .items_center()
        .child(div().text_size(11.5).font_medium().text_color(t.muted).child(text))
        .when(Boolean(hint), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(hint)));

    const pill = (id, label, active, onClick, activeColor = null) =>
      h_flex()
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
        .on_click(onClick)
        .child(label);

    const footerBtn = (id, label, kind, onClick) => {
      const isPrimary = kind === "primary";
      const isDanger = kind === "danger";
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
        .text_color(isPrimary ? t.solid_foreground : isDanger ? t.blocked : t.foreground)
        .cursor_pointer()
        .hover((s) => s.opacity(0.88))
        .on_click(onClick)
        .child(label);
    };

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
          .child(sectionLabel(tr(lang, "fieldPrompt"), tr(lang, "fieldPromptHint")))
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

  renderCard(t, task, byId, agentList, paneList, termByAddr, spaceList, activeAddr, showSpaceTag) {
    const lang = getLang();
    const colIdx = COLUMNS.findIndex((c) => c.key === task.column);
    const prio = PRIORITIES.find((p) => p.key === task.priority) ?? PRIORITIES[1];
    const prioColor = t[prio.token] ?? t.dim;
    const unmet = unmetDepsOf(task, byId);
    const live = matchLiveTask(task, agentList, paneList, termByAddr, spaceList);
    const stMeta = live?.status ? STATUS_META[live.status] : null;
    const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.accent;
    const isFocused = Boolean(live && (live.focused || (live.address && live.address === activeAddr)));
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

    return v_flex()
      .id(`kb-card-wrap-${task.id}`)
      .w_full()
      .flex_none()
      .gap(4)
      .when(isInsertBefore, (el) => el.child(div().w_full().h(2).rounded(2).bg(t.accent)))
      .child(
        v_flex()
          .id(`kb-card-${task.id}`)
          .w_full()
          .rounded(10)
          .px(12)
          .py(10)
          .gap(7)
          .bg(isFocused ? t.raised : t.surface)
          .border(1)
          .border_color(live?.status === "blocked" ? t.blocked : isFocused ? t.accent : t.border)
          .when(isDragging, (el) => el.opacity(0.42))
          .hover((s) => s.border_color(live?.status === "blocked" ? t.blocked : isFocused ? t.accent : t.muted).bg(t.raised))
          .on_mouse_down("left", (e, cx) => {
            if (e.click_count >= 2) {
              this.dragTaskId = null;
              this.dragOriginCol = null;
              this.dragOverCol = null;
              this.dragOverTaskId = null;
              this.openEditor(task);
              return;
            }
            this.dragTaskId = task.id;
            this.dragOriginCol = task.column;
            this.dragOverCol = task.column;
            this.dragOverTaskId = null;
            cx.notify();
          })
          .on_mouse_move((e, cx) => {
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
            if (!dragId || dragId === task.id) return;
            this.dragTaskId = null;
            this.dragOriginCol = null;
            this.dragOverCol = null;
            this.dragOverTaskId = null;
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
              .child(div().flex_1())
              .when(Boolean(statusLabel), (el) =>
                el.child(
                  h_flex()
                    .gap(4)
                    .items_center()
                    .flex_none()
                    .when(!isDoneCol && live?.status === "working", (s) =>
                      s.child(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.working).spin(900)),
                    )
                    .when(isDoneCol || live?.status !== "working", (s) => s.child(dot(statusBadgeColor, 6)))
                    .child(div().text_size(10.5).font_medium().text_color(statusBadgeColor).child(statusLabel)),
                ),
              ),
          )
          // Row 2: Refined priority capsule + Title
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(div().w(3).h(14).rounded(2).bg(isDoneCol ? t.ansi2 : prioColor).flex_none())
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(13)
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
          .when((unmet.length === 0 || isDoneCol) && Boolean(task.description || (showSpaceTag && task.spaceName)), (el) =>
            el.child(
              h_flex()
                .gap(6)
                .items_center()
                .when(Boolean(task.description), (s) =>
                  s.child(div().flex_1().min_w(0).text_size(11).text_color(t.dim).truncate().child(task.description.replace(/\s+/g, " "))),
                )
                .when(showSpaceTag && Boolean(task.spaceName), (s) =>
                  s.child(div().text_size(10).text_color(t.dim).flex_none().child(task.spaceName)),
                ),
            ),
          )
          // Row 4: Quiet left icons + focused right action(s)
          .child(
            h_flex()
              .pt(1)
              .gap(2)
              .items_center()
              .when(colIdx > 0 && !isDoneCol, (el) =>
                el.child(
                  this.ghostIconBtn(
                    t,
                    `kb-left-${task.id}`,
                    "mods/workspace-chrome/chevron-left.svg",
                    tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx - 1].labelKey) }),
                    (_e, cx) => this.stepTask(cx, task, -1),
                    { size: 22, iconSize: 11 },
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
                    { size: 22, iconSize: 11 },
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
                  { size: 22, iconSize: 11 },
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
                    { kind: "warn", px: 8 },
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
                    { kind: "ghost", px: 8 },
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
                    { kind: "accent", px: 8 },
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
                    { kind: live || unmet.length === 0 ? "primary" : "dim", px: 9 },
                  ),
                ),
              ),
          ),
      );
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
    for (const task of allTasks) {
      const m = matchLiveTask(task, agentList, paneList, termByAddr, spaceList);
      if (m?.address) linkedAddrs.add(m.address);
    }
    const unlinkedAgents = agentList.filter((a) => !linkedAddrs.has(a.address));

    const urgentOrder = ["blocked", "working", "done", "idle"];
    setAgentOrder(urgentOrder.flatMap((st) => agentList.filter((a) => a.status === st).map((a) => a.address)));

    const clearDrag = (cx) => {
      if (this.dragTaskId) {
        this.dragTaskId = null;
        this.dragOriginCol = null;
        this.dragOverCol = null;
        this.dragOverTaskId = null;
        cx.notify();
      }
    };

    const doneCount = allTasks.filter((x) => x.column === "done").length;

    return v_flex()
      .size_full()
      .bg(t.canvas)
      .on_mouse_up("left", (_e, cx) => clearDrag(cx))
      .on_mouse_move((e, cx) => {
        if (this.dragTaskId && e.pressed_button !== "left") clearDrag(cx);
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
                  this.dragTaskId = null;
                  this.dragOriginCol = null;
                  this.dragOverCol = null;
                  this.dragOverTaskId = null;
                  if (id && origin !== col.key) {
                    cx.stop_propagation();
                    this.moveTask(cx, id, col.key);
                  }
                  cx.notify();
                })
                .child(
                  h_flex()
                    .h(26)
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
                          () => this.openEditor(null),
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
                .when(isDropTarget, (el) =>
                  el.child(
                    div()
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
                )
                .child(
                  v_flex()
                    .flex_1()
                    .min_h(0)
                    .overflow_y_scrollbar()
                    .gap(8)
                    .when(cards.length === 0, (el) =>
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
                          agentList,
                          paneList,
                          termByAddr,
                          spaceList,
                          activeAddr,
                          scope === "all" && spaceList.length > 1,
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
      );
  }

  render(cx) {
    const t = theme();
    if (this.role === "header") return this.renderHeader(t, cx);
    if (this.role === "space-picker") return this.renderSpacePicker(t);
    if (this.role === "terminals") return this.renderTerminalsBar(t);
    if (this.role === "pane") return this.renderPaneHeader(t);
    if (this.role === "editor") return this.renderEditor(t, cx);
    return this.renderBoard(t, cx);
  }
}
