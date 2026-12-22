// Pure domain logic for Herdr Kanban (zero Herdr/GPUI runtime imports, unit-testable).

import { sliceGraphemes, formatHerdrShortcut } from "./layout-math.js";

export {
  sliceGraphemes,
  truncateGraphemes,
  formatSpaceMark,
  formatHerdrShortcut,
  normalizeNavKey,
  CARD_MENU_ROW_HEIGHT,
  CARD_MENU_ROW_GAP,
  CARD_MENU_HEADER_HEIGHT,
  CARD_MENU_INLINE_ROW_HEIGHT,
  CARD_MENU_INLINE_BLOCK_HEIGHT,
  CARD_MENU_DIVIDER_HEIGHT,
  CARD_MENU_PADDING_Y,
  computeCardMenuWidth,
  computeCardMenuHeight,
  normalizeHeaderWidth,
  computeHeaderLayout,
  computeBatchBarLayout,
  computeSegmentedThumbGeometry,
  computeCompletionProgress,
  NEW_MENU_MAX_UNSCROLLED_AGENTS,
  NEW_MENU_FIXED_CHROME_HEIGHT,
  NEW_MENU_VIEWPORT_CHROME_OFFSET,
  NEW_MENU_ROW_HEIGHT,
  NEW_MENU_ROW_GAP,
  isNewMenuScrollable,
  computeSmoothScrollMetrics,
  applySmoothWheelDelta,
  applyHorizontalWheelDelta,
  computeRowRevealScrollY,
  computeNewMenuLayout,
  SPACE_PICKER_MAX_UNSCROLLED_ROWS,
  SPACE_PICKER_ROW_HEIGHT,
  SPACE_PICKER_ROW_GAP,
  SPACE_PICKER_VIEWPORT_CHROME_OFFSET,
  SPACE_PICKER_FIXED_CHROME_HEIGHT,
  computeSpacePickerLayout,
  computeProgramInkColors,
  withAlpha,
  mixColors,
  computeSurfacePalette,
} from "./layout-math.js";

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
export const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
export const MAX_UNDO_STEPS = 10;
export const MAX_TASK_TAGS = 8;
export const MAX_TAG_LENGTH = 24;
export const MAX_TASK_SUBTASKS = 20;
export const MAX_SUBTASK_LENGTH = 160;
export const MAX_TASK_TEMPLATES = 12;
export const MAX_TEMPLATE_NAME_LENGTH = 36;

export function normalizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of rawTags) {
    if (typeof raw !== "string") continue;
    const cleaned = sliceGraphemes(
      raw.replace(/\s+/g, " ").trim().replace(/^#+/, "").trim(),
      MAX_TAG_LENGTH,
    ).trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_TASK_TAGS) break;
  }
  return result;
}

export function parseTagsInput(text) {
  return normalizeTags(String(text ?? "").split(/[,，、;；\r\n]+/));
}

export function normalizeSubtasks(rawList) {
  if (!Array.isArray(rawList)) return [];
  const reserved = new Set();
  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const rawId = typeof entry.id === "string" ? entry.id.trim() : "";
    if (rawId) reserved.add(rawId);
  }
  const used = new Set();
  const result = [];
  let nextId = 1;
  for (const entry of rawList) {
    if (result.length >= MAX_TASK_SUBTASKS) break;
    const isObject = Boolean(entry) && typeof entry === "object";
    const rawText = typeof entry === "string" ? entry : isObject ? entry.text : "";
    if (typeof rawText !== "string") continue;
    const text = sliceGraphemes(rawText.replace(/\s+/g, " ").trim(), MAX_SUBTASK_LENGTH);
    if (!text) continue;
    let id = isObject && typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id || used.has(id)) {
      do {
        id = `s${nextId}`;
        nextId += 1;
      } while (used.has(id) || reserved.has(id));
    }
    used.add(id);
    result.push({ id, text, done: Boolean(isObject && entry.done) });
  }
  return result;
}

export function summarizeSubtasks(subtasks) {
  const list = Array.isArray(subtasks) ? subtasks : [];
  let done = 0;
  for (const item of list) {
    if (item && item.done) done += 1;
  }
  const total = list.length;
  return { total, done, remaining: total - done, allDone: total > 0 && done === total };
}

export function toggleTaskSubtask(data, taskId, subtaskId, now = Date.now()) {
  const task = (Array.isArray(data?.tasks) ? data.tasks : []).find((item) => item?.id === taskId);
  if (!task) return { changed: false, task: null, subtask: null };
  const subtask = (Array.isArray(task.subtasks) ? task.subtasks : []).find((item) => item?.id === subtaskId);
  if (!subtask) return { changed: false, task: null, subtask: null };
  subtask.done = !subtask.done;
  task.updatedAt = now;
  return { changed: true, task, subtask };
}

export function buildTaskLaunchPrompt(task) {
  const desc = String(task?.description ?? "").trim();
  const unchecked = (Array.isArray(task?.subtasks) ? task.subtasks : []).filter(
    (item) => item && !item.done && String(item.text ?? "").trim(),
  );
  if (!desc && unchecked.length === 0) return "";
  let prompt = `${task.id}: ${task.title}`;
  if (desc) prompt += `\n\n${desc}`;
  if (unchecked.length > 0) {
    prompt += `\n\nChecklist:\n${unchecked.map((item) => `- [ ] ${item.text}`).join("\n")}`;
  }
  return prompt;
}

const MARKDOWN_PRIORITY_LABELS = {
  en: { high: "High", medium: "Medium", low: "Low" },
  zh: { high: "高", medium: "中", low: "低" },
};

const MARKDOWN_COLUMN_LABELS = {
  en: { todo: "Todo", in_progress: "In Progress", in_review: "In Review", done: "Done" },
  zh: { todo: "待办", in_progress: "进行中", in_review: "待评审", done: "已完成" },
};

export function formatTaskMarkdown(task, { lang = "en" } = {}) {
  if (!task || typeof task !== "object") return "";
  const zh = lang === "zh";
  const box = task.column === "done" ? "[x]" : "[ ]";
  const id = String(task.id ?? "").trim();
  const title = String(task.title ?? "").replace(/\s+/g, " ").trim();
  const priorityKey = VALID_PRIORITIES.has(task.priority) ? task.priority : "medium";
  const priorityLabel = MARKDOWN_PRIORITY_LABELS[zh ? "zh" : "en"][priorityKey];
  const tags = normalizeTags(task.tags);
  const deps = (Array.isArray(task.dependsOn) ? task.dependsOn : [])
    .map((dep) => String(dep ?? "").trim())
    .filter(Boolean);
  const meta = [`[${priorityLabel}]`, ...tags.map((tag) => `#${tag}`)];
  if (deps.length > 0) {
    meta.push(zh ? `（前置依赖：${deps.join(", ")}）` : `(depends on: ${deps.join(", ")})`);
  }
  const headerParts = [`- ${box} **${id}**`];
  if (title) headerParts.push(title);
  const lines = [`${headerParts.join(" ")} · ${meta.join(" ")}`];
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  for (const item of subtasks) {
    if (!item || !String(item.text ?? "").trim()) continue;
    lines.push(`  - [${item.done ? "x" : " "}] ${String(item.text).trim()}`);
  }
  return lines.join("\n");
}

export function formatBoardMarkdown(
  tasks,
  { lang = "en", title = "", filterSummary = "", columnKey = null } = {},
) {
  const zh = lang === "zh";
  const list = Array.isArray(tasks) ? tasks : [];
  const columns =
    columnKey && VALID_COLUMNS.has(columnKey) ? COLUMNS.filter((col) => col.key === columnKey) : COLUMNS;
  const labels = MARKDOWN_COLUMN_LABELS[zh ? "zh" : "en"];
  const headingTitle = String(title ?? "").trim() || (zh ? "Herdr 看板" : "Herdr Kanban");
  const blocks = [`# ${headingTitle}`];
  const summary = String(filterSummary ?? "").trim();
  if (summary) blocks.push(`> ${summary}`);
  let matched = 0;
  for (const col of columns) {
    const colTasks = list.filter((task) => task && typeof task === "object" && task.column === col.key);
    if (colTasks.length === 0) continue;
    matched += colTasks.length;
    const columnLines = [
      `## ${labels[col.key]} (${colTasks.length})`,
      ...colTasks.map((task) => formatTaskMarkdown(task, { lang })),
    ];
    blocks.push(columnLines.join("\n"));
  }
  if (matched === 0) {
    blocks.push(zh ? "_当前视图暂无任务。_" : "_No tasks match the current view._");
  }
  return blocks
    .join("\n\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .trim();
}

export function normalizeTemplate(raw, fallbackId = "") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const name = sliceGraphemes(
    typeof raw.name === "string" ? raw.name.replace(/\s+/g, " ").trim() : "",
    MAX_TEMPLATE_NAME_LENGTH,
  );
  if (!name) return null;
  const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
  const fallback = typeof fallbackId === "string" ? fallbackId.trim() : "";
  return {
    id: rawId || fallback,
    name,
    priority: VALID_PRIORITIES.has(raw.priority) ? raw.priority : "medium",
    role: typeof raw.role === "string" ? raw.role.trim() : "",
    tags: normalizeTags(raw.tags),
    description: typeof raw.description === "string" ? raw.description.trim() : "",
    subtasks: normalizeSubtasks(raw.subtasks).map((subtask) => ({ ...subtask, done: false })),
  };
}

export function normalizeTemplates(rawList) {
  if (!Array.isArray(rawList)) return [];
  const reserved = new Set();
  for (const raw of rawList) {
    if (!raw || typeof raw !== "object") continue;
    const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
    if (rawId) reserved.add(rawId);
  }
  const result = [];
  const seenIds = new Set();
  const seenNames = new Set();
  let nextId = 1;
  for (const raw of rawList) {
    if (result.length >= MAX_TASK_TEMPLATES) break;
    const template = normalizeTemplate(raw);
    if (!template) continue;
    const nameKey = template.name.toLowerCase();
    if (seenNames.has(nameKey)) continue;
    if (template.id && seenIds.has(template.id)) continue;
    if (!template.id) {
      do {
        template.id = `tpl-${nextId}`;
        nextId += 1;
      } while (seenIds.has(template.id) || reserved.has(template.id));
    }
    seenIds.add(template.id);
    seenNames.add(nameKey);
    result.push(template);
  }
  return result;
}

export function getBuiltinTemplates(lang = "en") {
  const zh = lang === "zh";
  return [
    {
      id: "builtin-bug",
      name: zh ? "修复缺陷" : "Bug Fix",
      priority: "high",
      role: "",
      tags: ["bug"],
      description: zh
        ? "复现问题并确认触发条件，定位根因，实施最小化安全修复，并补充回归测试防止再次发生。"
        : "Reproduce the issue, isolate the root cause, apply the smallest safe fix, and add a regression test to prevent recurrence.",
      subtasks: [
        { id: "s1", text: zh ? "复现问题并确认触发条件" : "Reproduce the bug and confirm the trigger", done: false },
        { id: "s2", text: zh ? "定位并修复根因" : "Isolate and fix the root cause", done: false },
        { id: "s3", text: zh ? "补充回归测试" : "Add a regression test", done: false },
      ],
      builtin: true,
    },
    {
      id: "builtin-review",
      name: zh ? "代码评审" : "Code Review",
      priority: "medium",
      role: "",
      tags: ["review"],
      description: zh
        ? "检查当前改动的正确性、不变量、边界条件与测试覆盖，给出带文件引用的简洁可执行评审意见。"
        : "Review current changes for correctness, invariants, edge cases, and test coverage. Report concise, actionable findings with file references.",
      subtasks: [
        { id: "s1", text: zh ? "检查不变量与边界条件" : "Check invariants and edge cases", done: false },
        { id: "s2", text: zh ? "验证相关测试" : "Verify relevant tests", done: false },
        { id: "s3", text: zh ? "汇总可执行的评审意见" : "Summarize actionable findings", done: false },
      ],
      builtin: true,
    },
    {
      id: "builtin-refactor",
      name: zh ? "重构整理" : "Refactor",
      priority: "low",
      role: "",
      tags: ["refactor"],
      description: zh
        ? "在不改变行为的前提下重构目标区域，保持改动最小，并提升关键接缝的可读性。"
        : "Refactor the target area without changing behavior, keeping the change minimal and clarifying the right seam.",
      subtasks: [
        { id: "s1", text: zh ? "确认基线测试" : "Capture baseline tests", done: false },
        {
          id: "s2",
          text: zh ? "在不改变行为的前提下简化目标接缝" : "Simplify the target seam without behavior changes",
          done: false,
        },
        { id: "s3", text: zh ? "重新运行完整验证" : "Re-run full verification", done: false },
      ],
      builtin: true,
    },
  ];
}

export function saveTaskTemplate(data, draft) {
  const normalized = normalizeTemplate(draft);
  if (!normalized) return { ok: false, reason: "empty_name", template: null };
  data.templates = Array.isArray(data.templates) ? data.templates : [];
  const allocateId = () => {
    const used = new Set(
      data.templates.map((item) => (item && typeof item.id === "string" ? item.id.trim() : "")).filter(Boolean),
    );
    let n = 1;
    while (used.has(`tpl-${n}`)) n += 1;
    return `tpl-${n}`;
  };
  const nameKey = normalized.name.toLowerCase();
  const matchIndex = data.templates.findIndex((item) => {
    if (!item || typeof item !== "object") return false;
    if (normalized.id && item.id === normalized.id) return true;
    return typeof item.name === "string" && item.name.trim().toLowerCase() === nameKey;
  });
  if (matchIndex !== -1) {
    const existing = data.templates[matchIndex];
    const updated = { ...normalized, id: existing.id || normalized.id || allocateId() };
    data.templates[matchIndex] = updated;
    return { ok: true, updated: true, template: updated };
  }
  if (data.templates.length >= MAX_TASK_TEMPLATES) {
    return { ok: false, reason: "limit", template: null };
  }
  const created = { ...normalized, id: normalized.id || allocateId() };
  data.templates.unshift(created);
  return { ok: true, updated: false, template: created };
}

export function deleteTaskTemplate(data, templateId) {
  if (!data || !Array.isArray(data.templates)) return { changed: false, removed: null };
  const index = data.templates.findIndex((item) => item && item.id === templateId);
  if (index === -1) return { changed: false, removed: null };
  const [removed] = data.templates.splice(index, 1);
  return { changed: true, removed };
}

export function applyTemplateToDraft(template, currentDraft = {}, installedRoles = []) {
  const source = template && typeof template === "object" ? template : {};
  const draft = currentDraft && typeof currentDraft === "object" ? currentDraft : {};
  const fallbackPriority = VALID_PRIORITIES.has(draft.priority) ? draft.priority : "medium";
  const priority = VALID_PRIORITIES.has(source.priority) ? source.priority : fallbackPriority;
  const templateRole = typeof source.role === "string" ? source.role.trim() : "";
  const roles = Array.isArray(installedRoles) ? installedRoles.filter((role) => typeof role === "string") : [];
  const roleAllowed = templateRole === "shell" || (roles.length > 0 && roles.includes(templateRole));
  const fallbackRole = typeof draft.role === "string" && draft.role.trim() ? draft.role.trim() : "shell";
  const role = templateRole && roleAllowed ? templateRole : fallbackRole;
  return {
    priority,
    role,
    tags: normalizeTags(source.tags),
    description: String(source.description ?? ""),
    subtasks: normalizeSubtasks(source.subtasks).map((subtask) => ({ ...subtask, done: false })),
  };
}

const QUICK_ADD_PRIORITY_TOKENS = new Map([
  ["!high", "high"],
  ["!p1", "high"],
  ["!高", "high"],
  ["!medium", "medium"],
  ["!med", "medium"],
  ["!p2", "medium"],
  ["!中", "medium"],
  ["!low", "low"],
  ["!p3", "low"],
  ["!低", "low"],
]);

export function parseQuickAddInput(rawText) {
  const source = String(rawText ?? "");
  const tokens = source.split(/\s+/).filter(Boolean);
  const keptTokens = [];
  const extractedTags = [];
  let priority = null;
  for (const token of tokens) {
    const mapped = QUICK_ADD_PRIORITY_TOKENS.get(token.toLowerCase());
    if (mapped) {
      priority = mapped;
      continue;
    }
    if (token.startsWith("#")) {
      const cleaned = token.replace(/^#+/, "").replace(/[,，、;；]+$/, "");
      if (/\p{L}/u.test(cleaned)) {
        extractedTags.push(cleaned);
        continue;
      }
    }
    keptTokens.push(token);
  }
  const title = keptTokens.join(" ").replace(/\s+/g, " ").trim();
  if (!title) {
    return { title: source.replace(/\s+/g, " ").trim(), tags: [], priority: null };
  }
  return { title, tags: normalizeTags(extractedTags), priority };
}

export function toggleTagInList(tags, tag) {
  const list = normalizeTags(tags);
  const cleanTag = normalizeTags([tag])[0];
  if (!cleanTag) return list;
  const key = cleanTag.toLowerCase();
  const idx = list.findIndex((item) => item.toLowerCase() === key);
  if (idx !== -1) return [...list.slice(0, idx), ...list.slice(idx + 1)];
  if (list.length >= MAX_TASK_TAGS) return list;
  return [...list, cleanTag];
}

export function toggleArchiveTagQuery(currentQuery, tag) {
  const cleanTag = normalizeTags([tag])[0] ?? "";
  if (!cleanTag) return String(currentQuery ?? "");
  const token = `#${cleanTag}`;
  if (String(currentQuery ?? "").trim().toLowerCase() === token.toLowerCase()) return "";
  return token;
}

export function resolveEditorCreateDefaults({
  scope = "all",
  activeSpaceId = "",
  priority = "all",
  tag = "",
  initialPriority = "",
  initialTags = [],
} = {}) {
  const resolvedPriority = VALID_PRIORITIES.has(initialPriority)
    ? initialPriority
    : VALID_PRIORITIES.has(priority)
      ? priority
      : "medium";
  const spaceId =
    scope === "space" && typeof activeSpaceId === "string" && activeSpaceId.trim() ? activeSpaceId.trim() : "";
  const tags = normalizeTags([
    ...(typeof tag === "string" && tag.trim() ? [tag] : []),
    ...(Array.isArray(initialTags) ? initialTags : []),
  ]);
  return { priority: resolvedPriority, spaceId, tags };
}

export function collectTagCounts(tasks) {
  const counts = new Map();
  for (const task of Array.isArray(tasks) ? tasks : []) {
    for (const tag of normalizeTags(task?.tags ?? [])) {
      const key = tag.toLowerCase();
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { key, tag, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function orderTasksByBoardColumns(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  const ordered = [];
  for (const col of COLUMNS) {
    for (const task of list) {
      if (task && typeof task === "object" && task.column === col.key) ordered.push(task);
    }
  }
  return ordered;
}

export function stepQuickLookTask(tasks, currentTaskId, delta = 0) {
  const ordered = orderTasksByBoardColumns(tasks);
  if (ordered.length === 0) return { taskId: null, index: -1, total: 0 };
  const curIdx = ordered.findIndex((task) => task.id === currentTaskId);
  if (curIdx === -1) return { taskId: ordered[0].id, index: 0, total: ordered.length };
  const step = delta > 0 ? 1 : delta < 0 ? -1 : 0;
  const nextIdx = Math.max(0, Math.min(ordered.length - 1, curIdx + step));
  return { taskId: ordered[nextIdx].id, index: nextIdx, total: ordered.length };
}

export function moveBoardSelection(columnsCards, currentTaskId, direction) {
  let current = null;
  for (let colIdx = 0; colIdx < columnsCards.length; colIdx += 1) {
    const rowIdx = columnsCards[colIdx].findIndex((task) => task.id === currentTaskId);
    if (rowIdx !== -1) {
      current = { colIdx, rowIdx };
      break;
    }
  }

  if (!current) {
    const colIdx = columnsCards.findIndex((cards) => cards.length > 0);
    if (colIdx === -1) return null;
    return { taskId: columnsCards[colIdx][0].id, colIdx, rowIdx: 0 };
  }

  let { colIdx, rowIdx } = current;
  if (direction === "down") rowIdx = Math.min(rowIdx + 1, columnsCards[colIdx].length - 1);
  else if (direction === "up") rowIdx = Math.max(rowIdx - 1, 0);
  else if (direction === "left" || direction === "right") {
    const step = direction === "right" ? 1 : -1;
    for (let c = colIdx + step; c >= 0 && c < columnsCards.length; c += step) {
      if (columnsCards[c].length === 0) continue;
      colIdx = c;
      rowIdx = Math.min(rowIdx, columnsCards[c].length - 1);
      break;
    }
  }

  return { taskId: columnsCards[colIdx][rowIdx].id, colIdx, rowIdx };
}

export function emptyStore() {
  return { version: 2, nextSeq: 1, tasks: [], archived: [], templates: [] };
}

export function normalizeTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : null;
  const title = typeof raw.title === "string" ? raw.title.replace(/\s+/g, " ").trim() : "";
  if (!id || !title) return null;
  const column = VALID_COLUMNS.has(raw.column) ? raw.column : "todo";
  const priority = VALID_PRIORITIES.has(raw.priority) ? raw.priority : "medium";
  const role = typeof raw.role === "string" && raw.role.trim() ? raw.role.trim() : "shell";
  const dependsOn = Array.isArray(raw.dependsOn)
    ? [
        ...new Set(
          raw.dependsOn
            .filter((x) => typeof x === "string")
            .map((x) => x.trim())
            .filter((x) => x && x !== id),
        ),
      ]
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
    tags: normalizeTags(raw.tags),
    subtasks: normalizeSubtasks(raw.subtasks),
    tabName: typeof raw.tabName === "string" ? raw.tabName : "",
    runCount: typeof raw.runCount === "number" && raw.runCount >= 0 ? Math.floor(raw.runCount) : raw.tabName ? 1 : 0,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
    ...(raw.starter === true ? { starter: true } : {}),
  };
}

export function normalizeStore(parsed) {
  if (!parsed || typeof parsed !== "object") return emptyStore();
  const seenIds = new Set();
  const normalizeList = (rawList) => {
    const result = [];
    for (const raw of Array.isArray(rawList) ? rawList : []) {
      const task = normalizeTask(raw);
      if (!task || seenIds.has(task.id)) continue;
      seenIds.add(task.id);
      result.push(task);
    }
    return result;
  };
  const tasks = normalizeList(parsed.tasks);
  const archived = normalizeList(parsed.archived);
  let maxNum = 0;
  for (const t of [...tasks, ...archived]) {
    const m = /^T-(\d+)$/.exec(t.id);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  const rawSeq = Number(parsed.nextSeq);
  const parsedSeq = Number.isFinite(rawSeq) && rawSeq >= 1 ? Math.floor(rawSeq) : 1;
  const nextSeq = Math.max(parsedSeq, maxNum + 1);
  sanitizeDependencies(tasks);
  return { version: 2, nextSeq, tasks, archived, templates: normalizeTemplates(parsed.templates) };
}

export function cloneStoreSnapshot(store) {
  return normalizeStore(JSON.parse(JSON.stringify(store ?? emptyStore())));
}

export function hasStoreContentChanged(prevStore, nextStore) {
  const canonical = (store) => {
    const normalized = cloneStoreSnapshot(store);
    return JSON.stringify({
      nextSeq: normalized.nextSeq,
      tasks: normalized.tasks,
      archived: normalized.archived,
      templates: normalized.templates,
    });
  };
  return canonical(prevStore) !== canonical(nextStore);
}

export function pushUndoEntry(stack, entry, limit = MAX_UNDO_STEPS) {
  const current = Array.isArray(stack) ? stack : [];
  if (!entry?.snapshot || typeof entry.snapshot !== "object") return current.slice();
  if (entry.nextSnapshot && !hasStoreContentChanged(entry.snapshot, entry.nextSnapshot)) return current.slice();
  const numericLimit = Number(limit);
  const boundedLimit = Number.isFinite(numericLimit) ? Math.max(1, Math.floor(numericLimit)) : MAX_UNDO_STEPS;
  const nextEntry = {
    snapshot: cloneStoreSnapshot(entry.snapshot),
    kind: String(entry.kind || "change"),
    id: String(entry.id || ""),
    count: Number.isFinite(Number(entry.count)) ? Number(entry.count) : 0,
    diff: entry.diff && typeof entry.diff === "object" ? entry.diff : null,
    at: Number.isFinite(entry.at) ? entry.at : Date.now(),
  };
  return [...current, nextEntry].slice(-boundedLimit);
}

export function popUndoEntry(stack) {
  if (!Array.isArray(stack) || stack.length === 0) return { entry: null, stack: [] };
  return { entry: stack[stack.length - 1], stack: stack.slice(0, -1) };
}

// Drops self, dangling, duplicate, and cycle-forming dependsOn edges in task order.
export function sanitizeDependencies(tasks) {
  if (!Array.isArray(tasks)) return tasks;
  const validIds = new Set(tasks.map((t) => t.id));
  const adj = new Map();
  const reaches = (from, target) => {
    const seen = new Set();
    const stack = [from];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (cur === target) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const next of adj.get(cur) ?? []) stack.push(next);
    }
    return false;
  };
  for (const task of tasks) {
    const kept = [];
    for (const depId of Array.isArray(task.dependsOn) ? task.dependsOn : []) {
      if (typeof depId !== "string" || depId === task.id || !validIds.has(depId) || kept.includes(depId)) continue;
      if (reaches(depId, task.id)) continue;
      kept.push(depId);
    }
    task.dependsOn = kept;
    adj.set(task.id, kept);
  }
  return tasks;
}

export function fingerprintText(text) {
  const str = String(text ?? "");
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${str.length}:${hash.toString(16).padStart(8, "0")}`;
}

export function summarizeStoreDiff(prevStore, nextStore) {
  const prev = new Map((prevStore?.tasks ?? []).map((t) => [t.id, t]));
  const next = new Map((nextStore?.tasks ?? []).map((t) => [t.id, t]));
  let added = 0;
  let removed = 0;
  let updated = 0;
  for (const [id, task] of next) {
    const old = prev.get(id);
    if (!old) {
      added += 1;
      continue;
    }
    if (
      old.title !== task.title ||
      old.description !== task.description ||
      old.column !== task.column ||
      old.priority !== task.priority ||
      old.role !== task.role ||
      old.spaceId !== task.spaceId ||
      JSON.stringify(old.dependsOn ?? []) !== JSON.stringify(task.dependsOn ?? []) ||
      JSON.stringify(old.tags ?? []) !== JSON.stringify(task.tags ?? []) ||
      JSON.stringify(old.subtasks ?? []) !== JSON.stringify(task.subtasks ?? [])
    ) {
      updated += 1;
    }
  }
  for (const id of prev.keys()) {
    if (!next.has(id)) removed += 1;
  }
  const prevOrder = (prevStore?.tasks ?? []).map((t) => t.id).join(",");
  const nextOrder = (nextStore?.tasks ?? []).map((t) => t.id).join(",");
  const reordered = added === 0 && removed === 0 && updated === 0 && prevOrder !== nextOrder;
  return { added, removed, updated, reordered };
}

export const AI_PLAN_MODES = ["plan", "organize", "repo"];

export function normalizeAiPlanMode(raw) {
  return AI_PLAN_MODES.includes(raw) ? raw : "plan";
}

const AI_PLAN_OBJECTIVES = {
  plan: "Decompose the user's goal or notes into concrete, prioritized `todo` tasks: clean titles, actionable prompt notes in `description`, a suitable `role`, and acyclic `dependsOn` links wherever order matters.",
  organize:
    "Review the existing board ({taskCount} tasks): deduplicate overlapping tasks, sharpen vague titles and descriptions, rebalance priorities, reorder tasks within their columns, and clean up `dependsOn` without losing active work.",
  repo: "Inspect the current project workspace using your own native CLI tools (read the code, grep for TODOs, check `git status` and recent commits) and capture concrete, actionable `todo` tasks.",
};

export function buildAiPlannerPrompt({
  mode,
  instruction = "",
  storeFilePath,
  activeSpace = null,
  executors = [],
  taskCount = 0,
} = {}) {
  const m = normalizeAiPlanMode(mode);
  const objective = AI_PLAN_OBJECTIVES[m].replace("{taskCount}", String(taskCount));
  const executorLines = executors
    .filter((e) => e && typeof e.key === "string" && e.key !== "shell")
    .map((e) => `- ${e.key}${e.name ? ` (${e.name})` : ""}`);
  const spaceLines = activeSpace
    ? [
        `Space: id "${activeSpace.id}", name "${activeSpace.name}"${activeSpace.folder ? `, folder "${activeSpace.folder}"` : ""}.`,
        "Set spaceId, spaceName and folder of every new task to these values.",
      ]
    : ["No space is bound. Leave spaceId, spaceName and folder empty for new tasks."];
  const userInstruction = String(instruction ?? "");
  const boardCount = m === "plan" ? `The board currently holds ${taskCount} task(s).` : "";

  return [
    "You are the Herdr Kanban planner. Update the Kanban board file directly, then report back.",
    "",
    "Board file path:",
    storeFilePath,
    "",
    `Mode: ${m}`,
    objective,
    ...(boardCount ? [boardCount] : []),
    ...spaceLines,
    "",
    "User instruction:",
    userInstruction || "(none — work from the mode objective alone)",
    "",
    "JSON contract — rewrite the board file with exactly this shape:",
    '{ "version": 2, "nextSeq": <number>, "tasks": [ <task>, ... ], "archived": [ <task>, ... ] }',
    "",
    "Every task object has these fields:",
    '- id: "T-<n>", unique, for example "T-12"',
    "- title: short, specific, actionable",
    "- description: prompt notes sent to the executor on Run",
    "- column: one of todo | in_progress | in_review | done",
    "- priority: one of high | medium | low",
    "- role: one of the installed executor keys below, or \"shell\" for a plain terminal",
    "- spaceId, spaceName, folder: workspace binding (see Space)",
    "- dependsOn: array of task ids this task waits for; every id must exist in tasks",
    '- tags: optional array of up to 8 short module/area labels (e.g. ["auth", "ui"])',
    '- subtasks: optional checklist array, e.g. ["step 1", "step 2"] or [{ "text": "...", "done": false }]',
    "- tabName: linked terminal tab name; keep unchanged",
    "- runCount: number of runs so far; keep unchanged",
    "- createdAt, updatedAt: epoch milliseconds",
    "",
    "Installed executors (valid `role` values):",
    ...(executorLines.length > 0 ? executorLines : ["- (none installed)"]),
    '- shell (plain interactive terminal)',
    "",
    "Safety rules:",
    `1. Read ${storeFilePath} first, before modifying anything.`,
    '2. Preserve "version": 2 and "archived". Keep every existing task\'s id, tabName, runCount and createdAt unchanged (especially tasks with a live, non-empty tabName), unless the user explicitly asked to remove them.',
    '3. Keep "nextSeq" strictly greater than the highest "T-N" number across both "tasks" and "archived".',
    '4. Never create cycles or dangling references in "dependsOn".',
    `5. Write valid UTF-8 JSON to ${storeFilePath} and reply in the terminal with a brief summary of what changed.`,
  ].join("\n");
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

export function orderEligibleDependencies(tasks, editingId, selectedIds = []) {
  const list = Array.isArray(tasks) ? tasks : [];
  const selected = new Set(Array.isArray(selectedIds) ? selectedIds : []);
  const forbidden = new Set();
  if (editingId) {
    const dependentsByDep = new Map();
    for (const task of list) {
      if (!task) continue;
      for (const depId of task.dependsOn ?? []) {
        let dependents = dependentsByDep.get(depId);
        if (!dependents) {
          dependents = [];
          dependentsByDep.set(depId, dependents);
        }
        dependents.push(task.id);
      }
    }
    forbidden.add(editingId);
    const queue = [editingId];
    for (let i = 0; i < queue.length; i += 1) {
      for (const dependentId of dependentsByDep.get(queue[i]) ?? []) {
        if (forbidden.has(dependentId)) continue;
        forbidden.add(dependentId);
        queue.push(dependentId);
      }
    }
  }
  const candidates = list.filter((other) => other && other.id !== editingId && !forbidden.has(other.id));
  return [
    ...candidates.filter((task) => selected.has(task.id)),
    ...candidates.filter((task) => !selected.has(task.id)),
  ];
}

export function formatTerminalTabLabel(tab, lead) {
  const prog = lead?.program?.name ?? "";
  const base = tab?.named ? String(tab?.name ?? "") : (prog || String(tab?.name ?? ""));
  if (!lead?.program?.agent) return base;
  const rawTitle = String(lead?.title ?? "");
  const pathProbe = rawTitle.replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}~/]+/u, "");
  const isPath = /^[~/]|^[A-Za-z]:\\/.test(pathProbe);
  const stripped = rawTitle.replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "");
  const live = stripped.replace(/^(?:\[\s*[!.]\s*\]\s*)+/, "").trim();
  const telling =
    Boolean(live) &&
    live !== lead.terminal &&
    live !== prog &&
    !isPath &&
    !live.includes("@") &&
    live.toLowerCase() !== String(lead.program.key ?? "").toLowerCase();
  return (!tab?.named || tab?.name === prog) && telling ? live : base;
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

export function hasExceededDragDeadzone(startPos, curPos, threshold = 5) {
  const validPoint = (point) => point && Number.isFinite(point.x) && Number.isFinite(point.y);
  if (!validPoint(startPos) || !validPoint(curPos)) return false;
  return Math.hypot(curPos.x - startPos.x, curPos.y - startPos.y) >= threshold;
}

export function duplicateTaskInStore(data, sourceTaskId, now = Date.now()) {
  const source = data.tasks.find((task) => task.id === sourceTaskId);
  if (!source) return null;
  const copy = {
    id: `T-${data.nextSeq}`,
    title: source.title,
    description: source.description,
    column: "todo",
    priority: source.priority,
    role: source.role,
    spaceId: source.spaceId,
    spaceName: source.spaceName,
    folder: source.folder,
    dependsOn: [...(source.dependsOn ?? [])],
    tags: [...(source.tags ?? [])],
    subtasks: normalizeSubtasks(source.subtasks).map((subtask) => ({ ...subtask, done: false })),
    tabName: "",
    runCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  data.nextSeq += 1;
  data.tasks.unshift(copy);
  return copy;
}

export function planWithinColumnReorder(tasks, taskId, delta, visibleColIds = null) {
  const list = Array.isArray(tasks) ? tasks : [];
  const task = list.find((t) => t?.id === taskId);
  if (!task || !Number.isFinite(delta) || delta === 0) return null;
  const colIds = list.filter((t) => t?.column === task.column).map((t) => t.id);
  const navIds =
    Array.isArray(visibleColIds) && visibleColIds.length > 0
      ? visibleColIds.filter((id) => colIds.includes(id))
      : colIds;
  const idx = navIds.indexOf(taskId);
  if (idx === -1) return null;
  const step = delta < 0 ? -1 : 1;
  const nextIdx = idx + step;
  if (nextIdx < 0 || nextIdx >= navIds.length) return null;
  if (step < 0) {
    return {
      targetCol: task.column,
      beforeTaskId: navIds[nextIdx],
      appendToEnd: false,
      nextRowIdx: nextIdx,
    };
  }
  const afterAnchorStoreIdx = colIds.indexOf(navIds[nextIdx]);
  if (afterAnchorStoreIdx !== -1 && afterAnchorStoreIdx + 1 < colIds.length) {
    return {
      targetCol: task.column,
      beforeTaskId: colIds[afterAnchorStoreIdx + 1],
      appendToEnd: false,
      nextRowIdx: nextIdx,
    };
  }
  return {
    targetCol: task.column,
    beforeTaskId: null,
    appendToEnd: true,
    nextRowIdx: nextIdx,
  };
}

export function moveOrReorderTask(data, taskId, targetCol, beforeTaskId = null, now = Date.now(), options = null) {
  const check = canMoveTask(data.tasks, taskId, targetCol);
  if (!check.ok) return { changed: false, blocked: check.unmet };

  const fromIdx = data.tasks.findIndex((t) => t.id === taskId);
  if (fromIdx === -1) return { changed: false, blocked: [] };
  if (beforeTaskId === taskId) return { changed: false, blocked: [] };

  const item = data.tasks[fromIdx];
  const sameCol = item.column === targetCol;
  if (sameCol) {
    if (beforeTaskId) {
      const colIds = data.tasks.filter((t) => t.column === targetCol).map((t) => t.id);
      const itemIdx = colIds.indexOf(taskId);
      const targetIdx = colIds.indexOf(beforeTaskId);
      if (itemIdx !== -1 && targetIdx !== -1 && itemIdx === targetIdx - 1) {
        return { changed: false, blocked: [] };
      }
    } else {
      if (options?.appendToEnd !== true) return { changed: false, blocked: [] };
      let lastInCol = null;
      for (const t of data.tasks) {
        if (t.column === targetCol) lastInCol = t;
      }
      if (lastInCol === item) return { changed: false, blocked: [] };
      data.tasks.splice(fromIdx, 1);
      item.updatedAt = now;
      data.tasks.push(item);
      return { changed: true, blocked: [] };
    }
  }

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

export function isColumnSortedByPriority(tasks, columnKey) {
  if (!VALID_COLUMNS.has(columnKey)) return true;
  const colTasks = (Array.isArray(tasks) ? tasks : []).filter((task) => task?.column === columnKey);
  if (colTasks.length <= 1) return true;
  for (let i = 1; i < colTasks.length; i += 1) {
    const prev = PRIORITY_RANK[colTasks[i - 1].priority] ?? 1;
    const cur = PRIORITY_RANK[colTasks[i].priority] ?? 1;
    if (prev > cur) return false;
  }
  return true;
}

export function sortColumnByPriority(data, columnKey) {
  if (!data || !Array.isArray(data.tasks) || !VALID_COLUMNS.has(columnKey)) {
    return { changed: false, count: 0 };
  }
  const slots = [];
  const colTasks = [];
  data.tasks.forEach((task, index) => {
    if (task.column === columnKey) {
      slots.push(index);
      colTasks.push(task);
    }
  });
  if (colTasks.length <= 1) return { changed: false, count: 0 };
  const sorted = colTasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => (PRIORITY_RANK[a.task.priority] ?? 1) - (PRIORITY_RANK[b.task.priority] ?? 1) || a.index - b.index)
    .map((entry) => entry.task);
  if (sorted.every((task, index) => task.id === colTasks[index].id)) {
    return { changed: false, count: 0 };
  }
  slots.forEach((slotIndex, index) => {
    data.tasks[slotIndex] = sorted[index];
  });
  return { changed: true, count: colTasks.length };
}

export function computeRangeSelection(columnTasks, anchorId, targetId) {
  const list = Array.isArray(columnTasks) ? columnTasks : [];
  const targetIdx = list.findIndex((task) => task?.id === targetId);
  if (targetIdx === -1) return [];
  const anchorIdx = list.findIndex((task) => task?.id === anchorId);
  if (anchorIdx === -1) return [list[targetIdx].id];
  const start = Math.min(anchorIdx, targetIdx);
  const end = Math.max(anchorIdx, targetIdx);
  return list.slice(start, end + 1).map((task) => task.id);
}

export function computeColumnSelectionState(columnTasks, selectedIds) {
  const list = Array.isArray(columnTasks) ? columnTasks : [];
  const selectedSet =
    selectedIds instanceof Set ? selectedIds : new Set(Array.isArray(selectedIds) ? selectedIds : []);
  const total = list.length;
  let selected = 0;
  for (const task of list) {
    if (selectedSet.has(task?.id)) selected += 1;
  }
  const state = total === 0 || selected === 0 ? "none" : selected === total ? "all" : "partial";
  return { total, selected, state };
}

export function batchMoveTasks(data, taskIds, targetCol, now = Date.now()) {
  if (!data || !Array.isArray(data.tasks) || !VALID_COLUMNS.has(targetCol)) {
    return { movedIds: [], blockedIds: [], skippedIds: [], changed: false };
  }
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  if (idSet.size === 0) return { movedIds: [], blockedIds: [], skippedIds: [], changed: false };
  const byId = new Map(data.tasks.map((task) => [task.id, task]));
  const movedTasks = [];
  const blockedIds = [];
  const skippedIds = [];
  for (const task of data.tasks) {
    if (!idSet.has(task.id)) continue;
    if (task.column === targetCol) skippedIds.push(task.id);
    else if (targetCol === "in_progress" && unmetDepsOf(task, byId).length > 0) blockedIds.push(task.id);
    else movedTasks.push(task);
  }
  if (movedTasks.length === 0) return { movedIds: [], blockedIds, skippedIds, changed: false };
  const movedIds = new Set(movedTasks.map((task) => task.id));
  data.tasks = data.tasks.filter((task) => !movedIds.has(task.id));
  for (const task of movedTasks) {
    task.column = targetCol;
    task.updatedAt = now;
  }
  data.tasks.push(...movedTasks);
  return { movedIds: movedTasks.map((task) => task.id), blockedIds, skippedIds, changed: true };
}

export function resolveBatchSelectionAfterMove(selectedIds, { movedIds = [], blockedIds = [] } = {}) {
  const dedupe = (ids) => {
    const source = ids instanceof Set ? [...ids] : Array.isArray(ids) ? ids : [];
    const seen = new Set();
    const result = [];
    for (const id of source) {
      if (typeof id !== "string" || id.length === 0 || seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
    return result;
  };
  const blocked = dedupe(blockedIds);
  if (blocked.length > 0) return blocked;
  if (dedupe(movedIds).length > 0) return [];
  return dedupe(selectedIds);
}

export function batchStepTasks(data, taskIds, delta, now = Date.now()) {
  const step = delta > 0 ? 1 : delta < 0 ? -1 : 0;
  if (!data || !Array.isArray(data.tasks) || step === 0) {
    return { movedIds: [], blockedIds: [], boundaryIds: [], changed: false };
  }
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  if (idSet.size === 0) {
    return { movedIds: [], blockedIds: [], boundaryIds: [], changed: false };
  }
  const colIndexByKey = new Map(COLUMNS.map((c, idx) => [c.key, idx]));
  const byId = new Map(data.tasks.map((task) => [task.id, task]));
  const moves = [];
  const blockedIds = [];
  const boundaryIds = [];
  for (const task of data.tasks) {
    if (!task || !idSet.has(task.id)) continue;
    const curIdx = colIndexByKey.get(task.column) ?? 0;
    const targetCol = COLUMNS[curIdx + step]?.key ?? null;
    if (!targetCol) boundaryIds.push(task.id);
    else if (targetCol === "in_progress" && unmetDepsOf(task, byId).length > 0) blockedIds.push(task.id);
    else moves.push({ task, targetCol });
  }
  if (moves.length === 0) {
    return { movedIds: [], blockedIds, boundaryIds, changed: false };
  }
  const movedIdSet = new Set(moves.map((m) => m.task.id));
  data.tasks = data.tasks.filter((task) => !movedIdSet.has(task.id));
  for (const { task, targetCol } of moves) {
    task.column = targetCol;
    task.updatedAt = now;
  }
  data.tasks.push(...moves.map((m) => m.task));
  return { movedIds: moves.map((m) => m.task.id), blockedIds, boundaryIds, changed: true };
}

export function batchArchiveTasks(data, taskIds, now = Date.now()) {
  if (!data || !Array.isArray(data.tasks)) {
    return { archivedTasks: [], count: 0, changed: false };
  }
  if (!Array.isArray(data.archived)) data.archived = [];
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  const archivedTasks = [];
  const kept = [];
  for (const task of data.tasks) {
    if (idSet.has(task.id)) archivedTasks.push(task);
    else kept.push(task);
  }
  if (archivedTasks.length === 0) return { archivedTasks: [], count: 0, changed: false };
  const archivedIds = new Set(archivedTasks.map((task) => task.id));
  data.tasks = kept.map((task) => ({
    ...task,
    dependsOn: (task.dependsOn ?? []).filter((depId) => !archivedIds.has(depId)),
  }));
  for (const task of archivedTasks) task.updatedAt = now;
  data.archived.unshift(...archivedTasks);
  if (data.archived.length > 200) data.archived = data.archived.slice(0, 200);
  return { archivedTasks, count: archivedTasks.length, changed: true };
}

export function archiveSingleTask(data, taskId, now = Date.now()) {
  if (!data || !Array.isArray(data.tasks) || typeof taskId !== "string" || !taskId) return null;
  const res = batchArchiveTasks(data, [taskId], now);
  return res.archivedTasks[0] ?? null;
}

export function batchDeleteTasks(data, taskIds) {
  if (!data || !Array.isArray(data.tasks)) {
    return { removedTasks: [], count: 0, changed: false };
  }
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  const removedTasks = [];
  const kept = [];
  for (const task of data.tasks) {
    if (idSet.has(task.id)) removedTasks.push(task);
    else kept.push(task);
  }
  if (removedTasks.length === 0) return { removedTasks: [], count: 0, changed: false };
  const removedIds = new Set(removedTasks.map((task) => task.id));
  data.tasks = kept.map((task) => ({
    ...task,
    dependsOn: (task.dependsOn ?? []).filter((depId) => !removedIds.has(depId)),
  }));
  return { removedTasks, count: removedTasks.length, changed: true };
}

export function batchSetPriority(data, taskIds, priority, now = Date.now()) {
  if (!data || !Array.isArray(data.tasks) || !VALID_PRIORITIES.has(priority)) {
    return { updatedIds: [], skippedIds: [], changed: false };
  }
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  if (idSet.size === 0) return { updatedIds: [], skippedIds: [], changed: false };
  const updatedIds = [];
  const skippedIds = [];
  for (const task of data.tasks) {
    if (!task || !idSet.has(task.id)) continue;
    if (task.priority === priority) skippedIds.push(task.id);
    else {
      task.priority = priority;
      task.updatedAt = now;
      updatedIds.push(task.id);
    }
  }
  return { updatedIds, skippedIds, changed: updatedIds.length > 0 };
}

export function batchAddTag(data, taskIds, rawTag, now = Date.now()) {
  const tag = normalizeTags([rawTag])[0] ?? "";
  if (!data || !Array.isArray(data.tasks) || !tag) {
    return { updatedIds: [], skippedIds: [], limitIds: [], tag: "", changed: false };
  }
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  if (idSet.size === 0) return { updatedIds: [], skippedIds: [], limitIds: [], tag, changed: false };
  const updatedIds = [];
  const skippedIds = [];
  const limitIds = [];
  const tagKey = tag.toLowerCase();
  for (const task of data.tasks) {
    if (!task || !idSet.has(task.id)) continue;
    const current = normalizeTags(task.tags);
    if (current.some((item) => item.toLowerCase() === tagKey)) skippedIds.push(task.id);
    else if (current.length >= MAX_TASK_TAGS) limitIds.push(task.id);
    else {
      task.tags = [...current, tag];
      task.updatedAt = now;
      updatedIds.push(task.id);
    }
  }
  return { updatedIds, skippedIds, limitIds, tag, changed: updatedIds.length > 0 };
}

export function batchRemoveTag(data, taskIds, rawTag, now = Date.now()) {
  const tag = normalizeTags([rawTag])[0] ?? "";
  if (!data || !Array.isArray(data.tasks) || !tag) {
    return { updatedIds: [], skippedIds: [], tag: "", changed: false };
  }
  const idSet = new Set((Array.isArray(taskIds) ? taskIds : []).filter((id) => typeof id === "string"));
  if (idSet.size === 0) return { updatedIds: [], skippedIds: [], tag, changed: false };
  const key = tag.toLowerCase();
  const updatedIds = [];
  const skippedIds = [];
  for (const task of data.tasks) {
    if (!task || !idSet.has(task.id)) continue;
    const current = normalizeTags(task.tags);
    const next = current.filter((item) => item.toLowerCase() !== key);
    if (next.length < current.length) {
      task.tags = next;
      task.updatedAt = now;
      updatedIds.push(task.id);
    } else skippedIds.push(task.id);
  }
  return { updatedIds, skippedIds, tag, changed: updatedIds.length > 0 };
}

export function hasActiveFilters({ scope = "all", activeSpaceId = "", priority = "all", tag = "", query = "" } = {}) {
  return (
    priority !== "all" ||
    Boolean(normalizeTags([tag])[0]) ||
    Boolean(String(query ?? "").trim()) ||
    (scope === "space" && Boolean(activeSpaceId))
  );
}

export function shouldShowFilterStrip({
  scope = "all",
  activeSpaceId = "",
  priority = "all",
  tag = "",
  query = "",
  showTagBar = false,
} = {}) {
  if (!hasActiveFilters({ scope, activeSpaceId, priority, tag, query })) return false;
  const hasNonTagFilter =
    priority !== "all" ||
    Boolean(String(query ?? "").trim()) ||
    (scope === "space" && Boolean(activeSpaceId));
  if (showTagBar && !hasNonTagFilter) return false;
  return true;
}

export function hasPendingHerdrUpdate(updateInfo) {
  const app = updateInfo?.app;
  if (!app || typeof app !== "object") return false;
  return Boolean(app.ready || (app.available && !(updateInfo?.mode === "auto" && app.downloading)));
}

export function tokenizeSearchQuery(query = "") {
  const seen = new Set();
  const tokens = [];
  for (const part of String(query ?? "").trim().toLowerCase().split(/\s+/)) {
    if (!part || seen.has(part)) continue;
    seen.add(part);
    tokens.push(part);
  }
  return tokens;
}

export function matchesTaskSearch(task, query = "") {
  const tokens = Array.isArray(query) ? query : tokenizeSearchQuery(query);
  if (tokens.length === 0) return true;
  if (!task || typeof task !== "object") return false;
  const haystack = [
    task.id,
    task.title,
    task.description,
    task.spaceName,
    task.role,
    ...(task.tags ?? []),
    ...(task.tags ?? []).map((tg) => `#${tg}`),
    ...(Array.isArray(task.subtasks) ? task.subtasks : []).map((subtask) => subtask?.text ?? ""),
  ]
    .map((value) => String(value ?? ""))
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function filterTasks(tasks, { scope = "all", activeSpaceId = "", priority = "all", tag = "", query = "" } = {}) {
  const tokens = tokenizeSearchQuery(query);
  const tagKey = normalizeTags([tag])[0]?.toLowerCase() ?? "";
  return tasks.filter((task) => {
    if (priority !== "all" && task.priority !== priority) return false;
    if (scope === "space" && activeSpaceId && task.spaceId && task.spaceId !== activeSpaceId) return false;
    if (tagKey && !(task.tags ?? []).some((tg) => String(tg).toLowerCase() === tagKey)) return false;
    if (tokens.length > 0 && !matchesTaskSearch(task, tokens)) return false;
    return true;
  });
}

export function isTaskVisibleUnderFilters(task, filters = {}) {
  if (!task || typeof task !== "object") return false;
  return filterTasks([task], filters).length === 1;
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
  const short = sliceGraphemes(task.title.replace(/\s+/g, " ").trim(), 28);
  return `${task.id} ${short}`;
}

export function extractTerminalTailLines(rowsResult, maxLines = 6) {
  if (!rowsResult || !Array.isArray(rowsResult.rows)) return null;
  const lines = [];
  let current = "";
  let hasCurrent = false;
  let continuation = false;
  for (const row of rowsResult.rows) {
    const text = (Array.isArray(row?.cells) ? row.cells : []).map((cell) => cell?.text ?? "").join("");
    if (hasCurrent && continuation) current += text;
    else {
      if (hasCurrent) lines.push(current);
      current = text;
      hasCurrent = true;
    }
    continuation = row?.wrapped === true;
  }
  if (hasCurrent) lines.push(current);
  const limit = Math.max(0, Math.floor(Number(maxLines) || 0));
  const cleaned = lines
    .map((line) => line.replace(/\s+$/g, ""))
    .filter((line) => line.trim().length > 0)
    .map((line) => line.slice(0, 200));
  return limit > 0 ? cleaned.slice(-limit) : [];
}

export function findUnblockedDependents(tasks, taskId) {
  return (Array.isArray(tasks) ? tasks : []).filter(
    (task) => task?.id !== taskId && Array.isArray(task?.dependsOn) && task.dependsOn.includes(taskId),
  );
}

export function pickDefaultReviewer(executors, builderRole) {
  const installed = (Array.isArray(executors) ? executors : []).filter(
    (executor) => executor?.installed && executor.key !== "shell",
  );
  return installed.find((executor) => executor.key !== builderRole) ?? installed[0] ?? null;
}

export function buildReviewTabName(task) {
  const shortTitle = sliceGraphemes(String(task.title ?? "").replace(/\s+/g, " ").trim(), 22);
  return `${task.id} [Review] ${shortTitle}`;
}

export function buildReviewerPrompt(task, focusNote = "") {
  const notes = String(task.description ?? "").trim();
  const focus = String(focusNote ?? "").trim();
  const subtasks = (Array.isArray(task?.subtasks) ? task.subtasks : []).filter(
    (item) => item && String(item.text ?? "").trim(),
  );
  return [
    `Review task ${task.id}: ${task.title}`,
    "",
    "Original task prompt notes:",
    notes || "(none provided)",
    ...(subtasks.length > 0
      ? ["", "Checklist:", ...subtasks.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`)]
      : []),
    ...(focus ? ["", "Review focus:", focus] : []),
    "",
    "Review the uncommitted and branch changes for this task. Verify correctness, edge cases, and relevant tests.",
    "Report concise, actionable findings with file references and severity; do not modify files unless explicitly asked.",
  ].join("\n");
}

export function buildWorktreeBranchName(task) {
  const idLower = String(task.id ?? "").trim().toLowerCase();
  const slug = String(task.title ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const branch = slug ? `task/${idLower}-${slug}` : `task/${idLower}`;
  return branch.slice(0, 48).replace(/-+$/g, "");
}

export function filterArchivedTasks(archived, query = "") {
  const tokens = tokenizeSearchQuery(query);
  return (Array.isArray(archived) ? archived : []).filter((task) => {
    if (tokens.length === 0) return true;
    return matchesTaskSearch(task, tokens);
  });
}

export function restoreArchivedTask(data, taskId, now = Date.now()) {
  const index = data.archived.findIndex((task) => task.id === taskId);
  if (index === -1) return null;
  const [task] = data.archived.splice(index, 1);
  const activeIds = new Set(data.tasks.map((item) => item.id));
  task.column = "todo";
  task.tabName = "";
  task.updatedAt = now;
  task.dependsOn = (task.dependsOn ?? []).filter((depId) => activeIds.has(depId));
  data.tasks.unshift(task);
  return task;
}

export function removeArchivedTask(data, taskId) {
  const index = data.archived.findIndex((task) => task.id === taskId);
  if (index === -1) return false;
  data.archived.splice(index, 1);
  return true;
}

export function buildStarterTasks({ lang = "en", space = null, folder = "", executors = [], now = Date.now() } = {}) {
  const roles = (Array.isArray(executors) ? executors : [])
    .filter((executor) => executor?.installed && executor.key !== "shell")
    .slice(0, 2)
    .map((executor) => executor.key);
  if (roles.length === 0) roles.push("shell");
  const zh = lang === "zh";
  const content = zh
    ? [
        ["梳理当前项目结构", "使用项目工具检查入口、模块边界与现有测试。\n\n- 记录关键目录\n- 标出可复用的模块\n- 用简短 Markdown 总结发现", "high"],
        ["补充核心流程测试", "等待 **T-1** 完成后，为主要流程补充回归测试。\n\n1. 覆盖成功路径\n2. 覆盖一个边界条件\n3. 运行现有测试套件", "medium"],
        ["评审看板交互", "检查当前分支的未提交变更，重点关注键盘导航、空状态和错误处理。\n\n请给出简洁、可执行的评审意见。", "medium"],
        ["整理项目说明", "更新项目中的使用说明与常用命令。\n\n- 保持示例准确\n- 避免引入外部依赖", "low"],
      ]
    : [
        ["Map the project structure", "Inspect entry points, module boundaries, and existing tests with project tools.\n\n- Record key directories\n- Identify reusable modules\n- Summarize findings in concise Markdown", "high"],
        ["Add core flow coverage", "After **T-1** is complete, add regression coverage for the main flow.\n\n1. Cover the golden path\n2. Cover one edge case\n3. Run the existing test suite", "medium"],
        ["Review board interactions", "Review uncommitted branch changes, focusing on keyboard navigation, empty states, and error handling.\n\nReturn concise, actionable findings.", "medium"],
        ["Tidy project guidance", "Refresh usage notes and common commands in the project documentation.\n\n- Keep examples accurate\n- Avoid external dependencies", "low"],
      ];
  return content.map(([title, description, priority], index) => ({
    id: `T-${index + 1}`,
    title,
    description,
    column: ["in_progress", "todo", "in_review", "done"][index],
    priority,
    role: roles[index % roles.length],
    spaceId: space?.id ?? "",
    spaceName: space?.name ?? "",
    folder: String(folder ?? ""),
    dependsOn: index === 1 ? ["T-1"] : [],
    tags: [],
    tabName: "",
    runCount: 0,
    createdAt: now + index,
    updatedAt: now + index,
    starter: true,
  }));
}

export function shouldShowWelcomeCard({ store = null, welcomeSeen = false, query = "" } = {}) {
  if (welcomeSeen) return false;
  if (String(query ?? "").trim().length > 0) return false;
  const tasksLen = Array.isArray(store?.tasks) ? store.tasks.length : 0;
  const archivedLen = Array.isArray(store?.archived) ? store.archived.length : 0;
  const nextSeq = Number(store?.nextSeq) || 1;
  return tasksLen === 0 && archivedLen === 0 && nextSeq <= 1;
}

export function clearStarterTasks(data) {
  if (!data || !Array.isArray(data.tasks)) return { removed: [], count: 0 };
  const removed = [];
  const kept = [];
  for (const task of data.tasks) {
    if (task?.starter === true) removed.push(task);
    else kept.push(task);
  }
  if (removed.length === 0) return { removed: [], count: 0 };
  const removedIds = new Set(removed.map((task) => task.id));
  data.tasks = kept.map((task) => ({
    ...task,
    dependsOn: (task.dependsOn ?? []).filter((depId) => !removedIds.has(depId)),
  }));
  return { removed, count: removed.length };
}

export function appendDroppedPathsToPrompt(currentDesc, paths, baseFolder = "") {
  const original = String(currentDesc ?? "");
  const normalize = (value) => String(value ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const base = normalize(baseFolder);
  const windowsPath = (value) => /^[a-zA-Z]:(?:\/|$)/.test(value);
  const droppedPaths = Array.isArray(paths) ? paths : [];
  const windowsContext = windowsPath(base) || droppedPaths.some((path) => windowsPath(normalize(path)));
  const comparisonKey = (value) => (windowsContext ? value.toLowerCase() : value);
  const baseKey = windowsPath(base) ? base.toLowerCase() : base;
  const seen = new Set();
  const additions = [];
  const normalizedDesc = original.replace(/\\/g, "/");
  const existingPaths = new Set();
  for (const match of normalizedDesc.matchAll(/`([^`\r\n]+)`/g)) {
    existingPaths.add(comparisonKey(normalize(match[1])));
  }
  for (const rawPath of droppedPaths) {
    let path = normalize(rawPath);
    if (!path) continue;
    const pathKey = windowsPath(base) ? path.toLowerCase() : path;
    if (base && (pathKey === baseKey || pathKey.startsWith(`${baseKey}/`))) {
      path = pathKey === baseKey ? "" : path.slice(base.length + 1);
    }
    path = path.replace(/^\.\//, "");
    if (!path) continue;
    const dedupeKey = comparisonKey(path);
    if (seen.has(dedupeKey) || existingPaths.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    additions.push(`- \`${path}\``);
  }
  if (additions.length === 0) return { text: original, addedCount: 0 };
  const prefix = original.trimEnd();
  const hasFilesHeading = /^Files:\s*$/m.test(prefix);
  const separator = prefix ? (hasFilesHeading ? "\n" : "\n\n") : "";
  const heading = hasFilesHeading ? "" : "Files:\n";
  return { text: `${prefix}${separator}${heading}${additions.join("\n")}`, addedCount: additions.length };
}

export const WORKSPACE_MODES = ["board", "split", "terminal"];

export function normalizeWorkspaceMode(raw) {
  return WORKSPACE_MODES.includes(raw) ? raw : "split";
}

export function normalizeDensity(raw) {
  return raw === "compact" ? "compact" : "comfortable";
}

export function normalizeMotionMode(raw) {
  return raw === "reduced" ? "reduced" : "smooth";
}

export function buildNewMenuChoices(executors, failed = false) {
  const list = Array.isArray(executors) ? executors.filter((a) => a && typeof a === "object" && a.key !== "shell") : [];
  const installed = list.filter((a) => Boolean(a.installed));
  const uninstalled = failed ? [] : list.filter((a) => !a.installed).slice(0, 2);
  return { installed, choices: [...installed, ...uninstalled] };
}

export function countOpenTasksBySpace(tasks) {
  const counts = {};
  for (const task of tasks ?? []) {
    if (!task || task.column === "done" || !task.spaceId) continue;
    counts[task.spaceId] = (counts[task.spaceId] ?? 0) + 1;
  }
  return counts;
}

export function formatElapsedAge(sinceMs, nowMs = Date.now(), lang = "en") {
  if (typeof sinceMs !== "number" || !Number.isFinite(sinceMs) || sinceMs <= 0 || nowMs < sinceMs) return "";
  const diffSec = Math.floor((nowMs - sinceMs) / 1000);
  const zh = lang === "zh";
  if (diffSec < 60) return zh ? "<1分" : "<1m";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}${zh ? "分" : "m"}`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}${zh ? "时" : "h"}`;
  return `${Math.floor(diffSec / 86400)}${zh ? "天" : "d"}`;
}

export function planCloseAction({
  kind = "tab",
  space = null,
  tab = null,
  pane = null,
  spaceTabs = [],
  tabPanes = [],
  spacePanes = [],
} = {}) {
  const tabs = Array.isArray(spaceTabs) ? spaceTabs : [];
  const panesInTab = Array.isArray(tabPanes) ? tabPanes : [];
  const panesInSpace = Array.isArray(spacePanes) ? spacePanes : [];

  if (kind === "pane") {
    if (!pane?.pane) return null;
    if (panesInTab.length > 1) {
      return { confirm: null, command: { name: "pane.close", args: { pane: pane.pane } } };
    }
  }

  const tabId = tab?.id ?? pane?.tab ?? null;
  if (!tabId) {
    if (pane?.pane) return { confirm: null, command: { name: "pane.close", args: { pane: pane.pane } } };
    return null;
  }

  if (tabs.length <= 1 && space?.id) {
    const tabCount = Math.max(1, tabs.length);
    const liveTerminals = panesInSpace.filter((item) => Boolean(item?.terminal)).length;
    const termCount = Math.max(1, liveTerminals || panesInTab.length || Number(tab?.panes) || 1);
    return {
      confirm: {
        kind: "close_space",
        name: String(space.name || ""),
        tabCount,
        termCount,
      },
      command: { name: "space.close", args: { id: space.id, confirmed: true } },
    };
  }

  const paneCount = Math.max(1, panesInTab.length || Number(tab?.panes) || 1);
  const hasBusyAgent = Boolean(
    tab?.status === "working" ||
      tab?.status === "blocked" ||
      panesInTab.some((item) => item?.status === "working" || item?.status === "blocked"),
  );
  if (paneCount > 1 || hasBusyAgent) {
    return {
      confirm: {
        kind: "close_tab",
        name: String(tab?.name || ""),
        paneCount,
        hasBusyAgent,
      },
      command: { name: "tab.close", args: { id: tabId, confirmed: true } },
    };
  }

  return { confirm: null, command: { name: "tab.close", args: { id: tabId, confirmed: true } } };
}

export function buildTerminalMenuItems({
  target = null,
  panes = [],
  terminals = [],
  keys = [],
  isMac = false,
} = {}) {
  const tg = target && typeof target === "object" ? target : {};
  const paneList = Array.isArray(panes) ? panes : [];
  const termList = Array.isArray(terminals) ? terminals : [];
  const keyList = Array.isArray(keys) ? keys : [];

  const paneInfo = tg.pane ? paneList.find((pane) => pane?.pane === tg.pane) ?? null : null;
  const inTab = Boolean(paneInfo);
  const term = tg.terminal ? termList.find((item) => item?.address === tg.terminal) ?? null : null;
  const parent = term?.parent ? termList.find((item) => item?.address === term.parent) ?? null : null;
  const toProgram = term?.labels?.["herdr.right-click"] === "program";

  const shortcutFor = (command, args = null) => {
    const firstVal = args && typeof args === "object" ? Object.values(args)[0] : undefined;
    const binding = keyList.find(
      (b) => b?.section === "global" && (b.action === command || (firstVal !== undefined && b.action === `${command}:${firstVal}`)),
    );
    return binding?.keys ? formatHerdrShortcut(binding.keys, isMac) : "";
  };

  const items = [];
  if (inTab) {
    items.push(
      {
        id: "kb-tm-rename",
        kind: "rename",
        labelKey: "termMenuRename",
        iconPath: "mods/workspace-chrome/square-pen.svg",
        command: "pane.rename",
        args: { pane: tg.pane },
        shortcut: shortcutFor("pane.rename"),
      },
      {
        id: "kb-tm-split-right",
        kind: "command",
        labelKey: "termMenuSplitRight",
        iconPath: "mods/workspace-chrome/panel-right.svg",
        command: "pane.split",
        args: { direction: "right", pane: tg.pane },
        shortcut: shortcutFor("pane.split", { direction: "right" }),
      },
      {
        id: "kb-tm-split-down",
        kind: "command",
        labelKey: "termMenuSplitDown",
        iconPath: "mods/workspace-chrome/panel-bottom.svg",
        command: "pane.split",
        args: { direction: "down", pane: tg.pane },
        shortcut: shortcutFor("pane.split", { direction: "down" }),
      },
      {
        id: "kb-tm-zoom",
        kind: "command",
        labelKey: paneInfo.zoomed ? "termMenuUnzoom" : "termMenuZoom",
        iconPath: "mods/workspace-chrome/square.svg",
        command: "pane.zoom",
        args: { pane: tg.pane },
        shortcut: shortcutFor("pane.zoom"),
      },
    );
  }
  if (term) {
    items.push({
      id: "kb-tm-right-click",
      kind: "command",
      labelKey: toProgram ? "termMenuRightClickToMenu" : "termMenuRightClickToPane",
      iconPath: "mods/workspace-chrome/terminal.svg",
      command: "terminal.right_click",
      args: { terminal: term.address, to: toProgram ? "menu" : "program" },
      shortcut: "",
    });
  }
  if (parent) {
    items.push({
      id: "kb-tm-park",
      kind: "command",
      labelKey: "termMenuSendBack",
      labelVars: { parent: parent.name || parent.address },
      iconPath: "mods/workspace-chrome/terminal.svg",
      command: "terminal.park",
      args: { terminal: term.address },
      shortcut: "",
    });
  }
  if (inTab) {
    items.push({
      id: "kb-tm-close",
      kind: "close",
      labelKey: "termMenuClosePane",
      iconPath: "mods/workspace-chrome/x.svg",
      command: "pane.close",
      args: { pane: tg.pane },
      shortcut: shortcutFor("pane.close"),
      danger: true,
      dividerBefore: items.length > 0,
    });
  }
  return items;
}

export function summarizeBoardActivity(tasks, liveByTaskId) {
  const counts = { working: 0, blocked: 0, turnDone: 0 };
  for (const task of tasks ?? []) {
    if (task.column === "done") continue;
    const status = liveByTaskId?.get(task.id)?.status;
    if (status === "working") counts.working += 1;
    else if (status === "blocked") counts.blocked += 1;
    else if (status === "done") counts.turnDone += 1;
  }
  return counts;
}

export function formatWindowTitle(counts, lang) {
  const isZh = lang === "zh";
  const parts = [];
  if (counts?.blocked > 0) parts.push(isZh ? `${counts.blocked} 待确认` : `${counts.blocked} needs you`);
  if (counts?.working > 0) parts.push(isZh ? `${counts.working} 执行中` : `${counts.working} working`);
  if (counts?.turnDone > 0) parts.push(isZh ? `${counts.turnDone} 回合结束` : `${counts.turnDone} turn done`);
  return parts.length > 0 ? `Herdr Kanban · ${parts.join(" · ")}` : "Herdr Kanban";
}

export function resolveLiveElapsedSince(live, isDoneCol = false) {
  if (!live || isDoneCol || !live.status) return null;
  if (typeof live.since === "number" && Number.isFinite(live.since) && live.since > 0) return live.since;
  if (live.status === "working") return live.workingSince ?? live.changedAt ?? null;
  if (live.status === "blocked" || live.status === "done") return live.changedAt ?? null;
  return null;
}

export function resolveEffectiveDensity(sharedRaw, optionDensity = "comfortable") {
  const opt = normalizeDensity(optionDensity);
  if (sharedRaw && typeof sharedRaw === "object" && normalizeDensity(sharedRaw.fromOption) === opt) {
    return normalizeDensity(sharedRaw.density);
  }
  if (typeof sharedRaw === "string" && opt === "comfortable") return normalizeDensity(sharedRaw);
  return opt;
}

