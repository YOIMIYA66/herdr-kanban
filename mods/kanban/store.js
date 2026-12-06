// Pure domain logic for Herdr Kanban (zero Herdr/GPUI runtime imports, unit-testable).

export const COLUMNS = [
  { key: "todo", labelKey: "colTodo", token: "dim" },
  { key: "in_progress", labelKey: "colInProgress", token: "working" },
  { key: "in_review", labelKey: "colInReview", token: "accent" },
  { key: "done", labelKey: "colDone", token: "ansi2" },
];

export const PRIORITIES = [
  { key: "high", labelKey: "prioHigh", shortKey: "prioHighShort", token: "blocked" },
  { key: "medium", labelKey: "prioMedium", shortKey: "prioMediumShort", token: "working" },
  { key: "low", labelKey: "prioLow", shortKey: "prioLowShort", token: "idle" },
];

export const VALID_COLUMNS = new Set(COLUMNS.map((c) => c.key));
export const VALID_PRIORITIES = new Set(PRIORITIES.map((p) => p.key));

export function emptyStore() {
  return { version: 2, nextSeq: 1, tasks: [], archived: [] };
}

export function normalizeTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!id || !title) return null;
  const column = VALID_COLUMNS.has(raw.column) ? raw.column : "todo";
  const priority = VALID_PRIORITIES.has(raw.priority) ? raw.priority : "medium";
  const role = typeof raw.role === "string" && raw.role.trim() ? raw.role.trim() : "shell";
  const dependsOn = Array.isArray(raw.dependsOn)
    ? [...new Set(raw.dependsOn.filter((x) => typeof x === "string" && x.trim() && x.trim() !== id))]
    : [];
  return {
    id,
    title,
    description: typeof raw.description === "string" ? raw.description : "",
    column,
    priority,
    role,
    spaceId: typeof raw.spaceId === "string" ? raw.spaceId : "",
    spaceName: typeof raw.spaceName === "string" ? raw.spaceName : "",
    folder: typeof raw.folder === "string" ? raw.folder : "",
    dependsOn,
    tabName: typeof raw.tabName === "string" ? raw.tabName : "",
    runCount: typeof raw.runCount === "number" && raw.runCount >= 0 ? Math.floor(raw.runCount) : raw.tabName ? 1 : 0,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
}

export function normalizeStore(parsed) {
  if (!parsed || typeof parsed !== "object") return emptyStore();
  const tasks = Array.isArray(parsed.tasks) ? parsed.tasks.map(normalizeTask).filter(Boolean) : [];
  const archived = Array.isArray(parsed.archived) ? parsed.archived.map(normalizeTask).filter(Boolean) : [];
  let maxNum = 0;
  for (const t of [...tasks, ...archived]) {
    const m = /^T-(\d+)$/.exec(t.id);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  const nextSeq = Math.max(Number(parsed.nextSeq) || 1, maxNum + 1);
  return { version: 2, nextSeq, tasks, archived };
}

export function wouldCycle(tasks, taskId, candidateDepId) {
  if (!taskId) return false;
  if (taskId === candidateDepId) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const seen = new Set();
  const stack = [candidateDepId];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const node = byId.get(cur);
    if (node) {
      for (const dep of node.dependsOn ?? []) stack.push(dep);
    }
  }
  return false;
}

export function unmetDepsOf(task, byId) {
  return (task.dependsOn ?? []).filter((depId) => {
    const dep = byId.get(depId);
    return dep && dep.column !== "done";
  });
}

export function canMoveTask(tasks, taskId, targetCol) {
  if (!VALID_COLUMNS.has(targetCol)) return { ok: false, unmet: [] };
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const task = byId.get(taskId);
  if (!task) return { ok: false, unmet: [] };
  if (targetCol === "in_progress") {
    const unmet = unmetDepsOf(task, byId);
    if (unmet.length > 0) return { ok: false, unmet };
  }
  return { ok: true, unmet: [] };
}

export function moveOrReorderTask(data, taskId, targetCol, beforeTaskId = null, now = Date.now()) {
  const check = canMoveTask(data.tasks, taskId, targetCol);
  if (!check.ok) return { changed: false, blocked: check.unmet };

  const fromIdx = data.tasks.findIndex((t) => t.id === taskId);
  if (fromIdx === -1) return { changed: false, blocked: [] };
  if (beforeTaskId === taskId) return { changed: false, blocked: [] };

  const item = data.tasks[fromIdx];
  const sameCol = item.column === targetCol;
  if (sameCol && !beforeTaskId) return { changed: false, blocked: [] };

  data.tasks.splice(fromIdx, 1);
  item.column = targetCol;
  item.updatedAt = now;

  if (beforeTaskId) {
    const targetIdx = data.tasks.findIndex((t) => t.id === beforeTaskId);
    if (targetIdx !== -1) {
      data.tasks.splice(targetIdx, 0, item);
      return { changed: true, blocked: [] };
    }
  }
  data.tasks.push(item);
  return { changed: true, blocked: [] };
}

export function filterTasks(tasks, { scope = "all", activeSpaceId = "", priority = "all", query = "" } = {}) {
  const q = String(query ?? "").trim().toLowerCase();
  return tasks.filter((task) => {
    if (priority !== "all" && task.priority !== priority) return false;
    if (scope === "space" && activeSpaceId && task.spaceId && task.spaceId !== activeSpaceId) return false;
    if (q) {
      const haystack = [task.id, task.title, task.description, task.spaceName, task.role].join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function archiveDoneTasks(data, now = Date.now()) {
  const doneList = data.tasks.filter((t) => t.column === "done");
  if (doneList.length === 0) return 0;
  const doneIds = new Set(doneList.map((t) => t.id));
  data.tasks = data.tasks.filter((t) => !doneIds.has(t.id));
  for (const t of doneList) {
    t.updatedAt = now;
    data.archived.unshift(t);
  }
  if (data.archived.length > 200) data.archived = data.archived.slice(0, 200);
  return doneList.length;
}

export function buildTabName(task) {
  const short = task.title.replace(/\s+/g, " ").trim().slice(0, 28);
  return `${task.id} ${short}`;
}

export const WORKSPACE_MODES = ["board", "split", "terminal"];

export function normalizeWorkspaceMode(raw) {
  return WORKSPACE_MODES.includes(raw) ? raw : "split";
}

export function normalizeDensity(raw) {
  return raw === "compact" ? "compact" : "comfortable";
}

export function formatElapsedAge(sinceMs, nowMs = Date.now()) {
  if (typeof sinceMs !== "number" || !Number.isFinite(sinceMs) || sinceMs <= 0 || nowMs < sinceMs) return "";
  const diffSec = Math.floor((nowMs - sinceMs) / 1000);
  if (diffSec < 60) return "<1m";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export function resolveLiveElapsedSince(live, isDoneCol = false) {
  if (!live || isDoneCol || !live.status) return null;
  if (live.status === "working") return live.workingSince ?? live.changedAt ?? null;
  if (live.status === "blocked" || live.status === "done") return live.changedAt ?? null;
  return null;
}
