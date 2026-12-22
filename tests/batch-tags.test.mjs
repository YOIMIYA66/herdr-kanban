import test from "node:test";
import assert from "node:assert/strict";
import {
  PRIORITY_RANK,
  MAX_TASK_TAGS,
  MAX_TAG_LENGTH,
  normalizeTags,
  parseTagsInput,
  parseQuickAddInput,
  toggleTagInList,
  toggleArchiveTagQuery,
  resolveEditorCreateDefaults,
  collectTagCounts,
  orderTasksByBoardColumns,
  stepQuickLookTask,
  normalizeTask,
  normalizeStore,
  summarizeStoreDiff,
  buildAiPlannerPrompt,
  duplicateTaskInStore,
  isColumnSortedByPriority,
  sortColumnByPriority,
  computeRangeSelection,
  computeColumnSelectionState,
  batchMoveTasks,
  resolveBatchSelectionAfterMove,
  batchStepTasks,
  batchArchiveTasks,
  batchDeleteTasks,
  batchSetPriority,
  batchAddTag,
  batchRemoveTag,
  hasActiveFilters,
  shouldShowFilterStrip,
  computeBatchBarLayout,
  filterTasks,
  isTaskVisibleUnderFilters,
  filterArchivedTasks,
} from "../mods/kanban/store.js";
import { loadKanbanModule } from "./helpers.mjs";

test("normalizeTags normalizes, strips hashes, collapses whitespace, dedupes case-insensitively, and caps limits", () => {
  assert.equal(MAX_TASK_TAGS, 8);
  assert.equal(MAX_TAG_LENGTH, 24);
  assert.deepEqual(normalizeTags(null), []);
  assert.deepEqual(normalizeTags("auth"), []);
  assert.deepEqual(normalizeTags([42, null, "", "   ", "###"]), []);
  assert.deepEqual(normalizeTags(["  #Auth  ", "auth", "AUTH", "ui    kit", "auth", "\t#Frontend\t"]), [
    "Auth",
    "ui kit",
    "Frontend",
  ]);

  const family = "\u{1F469}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}";
  const longTag = `${"a".repeat(23)}${family}tail`;
  const capped = normalizeTags([longTag]);
  assert.deepEqual(capped, [`${"a".repeat(23)}${family}`]);
  assert.equal(/[\uD800-\uDFFF]/u.test(Array.from(capped[0]).join("")), false);
  assert.equal(normalizeTags(["权限审查任务标题测试".repeat(4)])[0], "权限审查任务标题测试权限审查任务标题测试权限审查");
  assert.deepEqual(normalizeTags([`${"a".repeat(23)} b`]), ["a".repeat(23)]);

  const many = Array.from({ length: 12 }, (_, index) => `tag-${index}`);
  assert.deepEqual(normalizeTags(many), many.slice(0, MAX_TASK_TAGS));
});

test("parseTagsInput splits on Chinese and ASCII separators and delegates to normalizeTags", () => {
  const parsed = parseTagsInput(" auth, ui，api、docs;ops；中文\r\nfrontend,,#Auth ");
  assert.deepEqual(parsed, ["auth", "ui", "api", "docs", "ops", "中文", "frontend"]);
  assert.deepEqual(parseTagsInput(null), []);
  assert.deepEqual(parseTagsInput(undefined), []);
  assert.deepEqual(parseTagsInput("###"), []);
});

test("toggleTagInList adds, removes case-insensitively, ignores blanks, and respects the max cap", () => {
  assert.deepEqual(toggleTagInList(["Auth"], "UI"), ["Auth", "UI"]);
  assert.deepEqual(toggleTagInList(["Auth", "UI"], "auth"), ["UI"]);
  assert.deepEqual(toggleTagInList(["Auth"], "  #  "), ["Auth"]);
  assert.deepEqual(toggleTagInList(["  #Auth ", "AUTH"], ""), ["Auth"]);

  const full = Array.from({ length: MAX_TASK_TAGS }, (_, index) => `t${index}`);
  assert.deepEqual(toggleTagInList(full, "extra"), full);
  assert.deepEqual(toggleTagInList(full, "T0"), full.slice(1));
});

test("collectTagCounts aggregates case-insensitively, keeps first casing, and sorts by count then key", () => {
  const tasks = [
    { id: "T-1", tags: ["Auth"] },
    { id: "T-2", tags: ["auth", "UI"] },
    { id: "T-3", tags: ["ui", "AUTH", "docs"] },
    { id: "T-4", tags: null },
    null,
  ];
  assert.deepEqual(collectTagCounts(tasks), [
    { key: "auth", tag: "Auth", count: 3 },
    { key: "ui", tag: "UI", count: 2 },
    { key: "docs", tag: "docs", count: 1 },
  ]);
  assert.deepEqual(collectTagCounts(null), []);
  assert.deepEqual(collectTagCounts([]), []);
});

test("task tags default cleanly, survive duplication, and are detected by store diffs", () => {
  assert.deepEqual(normalizeTask({ id: "T-1", title: "Legacy" }).tags, []);
  const store = normalizeStore({
    version: 1,
    tasks: [{ id: "T-1", title: "Legacy" }],
    archived: [{ id: "T-2", title: "Old", column: "done" }],
  });
  assert.deepEqual(store.tasks[0].tags, []);
  assert.deepEqual(store.archived[0].tags, []);

  const tagged = normalizeStore({
    nextSeq: 3,
    tasks: [{ id: "T-1", title: "Tagged", tags: [" #Auth ", "auth", "ui"] }],
  });
  assert.deepEqual(tagged.tasks[0].tags, ["Auth", "ui"]);
  const copy = duplicateTaskInStore(tagged, "T-1", 1234);
  const original = tagged.tasks.find((task) => task.id === "T-1");
  assert.deepEqual(copy.tags, ["Auth", "ui"]);
  assert.notEqual(copy.tags, original.tags);
  copy.tags.push("extra");
  assert.deepEqual(original.tags, ["Auth", "ui"]);

  const base = { id: "T-1", title: "One", description: "", column: "todo", priority: "medium", role: "shell", spaceId: "", dependsOn: [], tags: [] };
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, tags: ["auth"] }] }),
    { added: 0, removed: 0, updated: 1, reordered: false },
  );
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base }] }),
    { added: 0, removed: 0, updated: 0, reordered: false },
  );
});

test("tag filtering works across active tasks, active filter detection, and archived search", () => {
  const tasks = normalizeStore({
    tasks: [
      { id: "T-1", title: "Fix auth token", description: "rotation", tags: ["Auth", "Backend"] },
      { id: "T-2", title: "Polish docs", description: "readme", tags: ["docs"] },
    ],
  }).tasks;
  assert.deepEqual(filterTasks(tasks, { tag: "#AUTH" }).map((t) => t.id), ["T-1"]);
  assert.deepEqual(filterTasks(tasks, { tag: "  " }).map((t) => t.id), ["T-1", "T-2"]);
  assert.deepEqual(filterTasks(tasks, { query: "#backend" }).map((t) => t.id), ["T-1"]);
  assert.deepEqual(filterTasks(tasks, { query: "backend" }).map((t) => t.id), ["T-1"]);
  assert.deepEqual(filterTasks(tasks, { query: "#docs" }).map((t) => t.id), ["T-2"]);
  assert.deepEqual(filterTasks(tasks, { tag: "docs", query: "auth" }), []);

  assert.equal(hasActiveFilters({ tag: "auth" }), true);
  assert.equal(hasActiveFilters({ tag: "#" }), false);
  assert.equal(hasActiveFilters({ tag: "   " }), false);

  const archived = [
    { id: "T-3", title: "Old", description: "", spaceName: "", role: "shell", tags: ["Legacy"] },
    { id: "T-4", title: "Other", description: "", spaceName: "", role: "shell", tags: [] },
  ];
  assert.deepEqual(filterArchivedTasks(archived, "legacy").map((t) => t.id), ["T-3"]);
  assert.deepEqual(filterArchivedTasks(archived, "#legacy").map((t) => t.id), ["T-3"]);
});

test("buildAiPlannerPrompt documents the optional tags field", () => {
  const prompt = buildAiPlannerPrompt({ mode: "organize", storeFilePath: "/tmp/board.json" });
  assert.ok(prompt.includes("- tags: optional array of up to 8 short module/area labels"));
  assert.ok(prompt.includes('["auth", "ui"]'));
});

test("sortColumnByPriority sorts a column stably in place without disturbing other columns", () => {
  assert.deepEqual(PRIORITY_RANK, { high: 0, medium: 1, low: 2 });
  const data = {
    tasks: [
      { id: "T-1", title: "A", column: "todo", priority: "medium", updatedAt: 1 },
      { id: "T-2", title: "B", column: "in_review", priority: "high", updatedAt: 2 },
      { id: "T-3", title: "C", column: "todo", priority: "low", updatedAt: 3 },
      { id: "T-4", title: "D", column: "todo", priority: "high", updatedAt: 4 },
      { id: "T-5", title: "E", column: "todo", priority: "low", updatedAt: 5 },
      { id: "T-6", title: "F", column: "todo", priority: "medium", updatedAt: 6 },
      { id: "T-7", title: "G", column: "done", priority: "low", updatedAt: 7 },
    ],
  };
  assert.equal(isColumnSortedByPriority(data.tasks, "todo"), false);
  const res = sortColumnByPriority(data, "todo");
  assert.deepEqual(res, { changed: true, count: 5 });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-4", "T-2", "T-1", "T-6", "T-3", "T-5", "T-7"]);
  assert.deepEqual(data.tasks.map((t) => t.updatedAt), [4, 2, 1,6, 3, 5, 7].map((v) => v));
  assert.equal(data.tasks[1].id, "T-2");
  assert.equal(data.tasks[6].id, "T-7");
  assert.equal(isColumnSortedByPriority(data.tasks, "todo"), true);

  assert.deepEqual(sortColumnByPriority(data, "todo"), { changed: false, count: 0 });
  assert.deepEqual(sortColumnByPriority(data, "bogus"), { changed: false, count: 0 });
  assert.deepEqual(sortColumnByPriority(null, "todo"), { changed: false, count: 0 });
  assert.deepEqual(sortColumnByPriority({ tasks: "nope" }, "todo"), { changed: false, count: 0 });

  const single = { tasks: [{ id: "T-1", column: "todo", priority: "low" }, { id: "T-2", column: "done", priority: "high" }] };
  assert.deepEqual(sortColumnByPriority(single, "in_review"), { changed: false, count: 0 });
  assert.deepEqual(sortColumnByPriority(single, "todo"), { changed: false, count: 0 });
  assert.equal(isColumnSortedByPriority(single.tasks, "bogus"), true);
  assert.equal(isColumnSortedByPriority(single.tasks, "todo"), true);
  assert.equal(isColumnSortedByPriority([], "todo"), true);
});

test("computeRangeSelection returns inclusive ranges in either direction with missing-id fallbacks", () => {
  const tasks = [{ id: "T-1" }, { id: "T-2" }, { id: "T-3" }, { id: "T-4" }];
  assert.deepEqual(computeRangeSelection(tasks, "T-1", "T-3"), ["T-1", "T-2", "T-3"]);
  assert.deepEqual(computeRangeSelection(tasks, "T-4", "T-2"), ["T-2", "T-3", "T-4"]);
  assert.deepEqual(computeRangeSelection(tasks, "T-2", "T-2"), ["T-2"]);
  assert.deepEqual(computeRangeSelection(tasks, "T-404", "T-3"), ["T-3"]);
  assert.deepEqual(computeRangeSelection(tasks, "T-1", "T-404"), []);
  assert.deepEqual(computeRangeSelection(null, "T-1", "T-2"), []);
});

test("batchMoveTasks moves eligible tasks atomically, skips same-column, and blocks unmet in_progress deps", () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "Ready", column: "todo", priority: "high", updatedAt: 1 },
      { id: "T-2", title: "Already active", column: "in_progress", updatedAt: 2 },
      { id: "T-3", title: "Blocked", column: "todo", dependsOn: ["T-1"], updatedAt: 3 },
      { id: "T-4", title: "Met dep", column: "todo", dependsOn: ["T-5"], updatedAt: 4 },
      { id: "T-5", title: "Done dep", column: "done", updatedAt: 5 },
    ],
  });
  const res = batchMoveTasks(data, ["T-1", "T-2", "T-3", "T-4", "T-1", "T-404"], "in_progress", 999);
  assert.deepEqual(res, { movedIds: ["T-1", "T-4"], blockedIds: ["T-3"], skippedIds: ["T-2"], changed: true });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2", "T-3", "T-5", "T-1", "T-4"]);
  assert.deepEqual(data.tasks.map((t) => t.column), ["in_progress", "todo", "done", "in_progress", "in_progress"]);
  assert.equal(data.tasks[0].updatedAt, 2);
  assert.equal(data.tasks[1].updatedAt, 3);
  assert.equal(data.tasks[3].updatedAt, 999);
  assert.equal(data.tasks[4].updatedAt, 999);

  assert.deepEqual(batchMoveTasks(data, ["T-3"], "in_progress", 1000), {
    movedIds: [],
    blockedIds: ["T-3"],
    skippedIds: [],
    changed: false,
  });
  assert.deepEqual(batchMoveTasks(data, [], "done"), { movedIds: [], blockedIds: [], skippedIds: [], changed: false });
  assert.deepEqual(batchMoveTasks(data, ["T-1"], "bogus"), { movedIds: [], blockedIds: [], skippedIds: [], changed: false });
  assert.deepEqual(batchMoveTasks(null, ["T-1"], "done"), { movedIds: [], blockedIds: [], skippedIds: [], changed: false });

  const multi = batchMoveTasks(data, ["T-1", "T-3"], "done", 2000);
  assert.deepEqual(multi, { movedIds: ["T-3", "T-1"], blockedIds: [], skippedIds: [], changed: true });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2", "T-5", "T-4", "T-3", "T-1"]);
  assert.ok(data.tasks.slice(-2).every((t) => t.column === "done" && t.updatedAt === 2000));
});

test("batchArchiveTasks archives selected tasks at the head, strips dangling deps, and enforces the 200 cap", () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "One", column: "todo" },
      { id: "T-2", title: "Two", column: "todo", dependsOn: ["T-1"] },
      { id: "T-3", title: "Three", column: "done", dependsOn: ["T-1", "T-2"] },
    ],
    archived: [{ id: "T-9", title: "Old archived", column: "done", updatedAt: 100 }],
  });
  const res = batchArchiveTasks(data, ["T-1", "T-3", "T-1", "T-404"], 777);
  assert.equal(res.changed, true);
  assert.equal(res.count, 2);
  assert.deepEqual(res.archivedTasks.map((t) => t.id), ["T-1", "T-3"]);
  assert.deepEqual(data.archived.map((t) => t.id), ["T-1", "T-3", "T-9"]);
  assert.deepEqual(data.archived.map((t) => t.updatedAt), [777, 777, 100]);
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2"]);
  assert.deepEqual(data.tasks[0].dependsOn, []);
  assert.deepEqual(data.archived[0].dependsOn, []);
  assert.deepEqual(data.archived[1].dependsOn, ["T-1", "T-2"]);

  const capped = {
    tasks: [{ id: "T-1", title: "A", column: "todo" }, { id: "T-2", title: "B", column: "todo" }],
    archived: Array.from({ length: 200 }, (_, index) => ({ id: `T-${index + 100}`, title: "Old" })),
  };
  const cappedRes = batchArchiveTasks(capped, ["T-1", "T-2"], 50);
  assert.equal(cappedRes.count, 2);
  assert.equal(capped.archived.length, 200);
  assert.deepEqual(capped.archived.slice(0, 2).map((t) => t.id), ["T-1", "T-2"]);
  assert.deepEqual(capped.tasks, []);

  const empty = { tasks: [{ id: "T-1", title: "A" }] };
  assert.deepEqual(batchArchiveTasks(empty, ["T-404"]), { archivedTasks: [], count: 0, changed: false });
  assert.deepEqual(empty.archived, []);
  assert.equal(empty.tasks.length, 1);
  assert.deepEqual(batchArchiveTasks(empty, []), { archivedTasks: [], count: 0, changed: false });
  assert.deepEqual(batchArchiveTasks(null, ["T-1"]), { archivedTasks: [], count: 0, changed: false });
});

test("batchDeleteTasks removes selected tasks and strips dangling dependsOn", () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "One", column: "todo" },
      { id: "T-2", title: "Two", column: "todo", dependsOn: ["T-1"] },
      { id: "T-3", title: "Three", column: "todo", dependsOn: ["T-1", "T-2"] },
      { id: "T-4", title: "Four", column: "todo", dependsOn: ["T-3"] },
    ],
  });
  const res = batchDeleteTasks(data, ["T-1", "T-3", "T-1", "T-404"]);
  assert.equal(res.changed, true);
  assert.equal(res.count, 2);
  assert.deepEqual(res.removedTasks.map((t) => t.id), ["T-1", "T-3"]);
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2", "T-4"]);
  assert.deepEqual(data.tasks[0].dependsOn, []);
  assert.deepEqual(data.tasks[1].dependsOn, []);

  assert.deepEqual(batchDeleteTasks(data, []), { removedTasks: [], count: 0, changed: false });
  assert.deepEqual(batchDeleteTasks(data, ["T-404"]), { removedTasks: [], count: 0, changed: false });
  assert.deepEqual(batchDeleteTasks(null, ["T-2"]), { removedTasks: [], count: 0, changed: false });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2", "T-4"]);
});

test("parseQuickAddInput handles plain text, empty, and invalid inputs", () => {
  assert.deepEqual(parseQuickAddInput("  Fix   login   bug  "), {
    title: "Fix login bug",
    tags: [],
    priority: null,
  });
  assert.deepEqual(parseQuickAddInput("Ship !urgent release"), {
    title: "Ship !urgent release",
    tags: [],
    priority: null,
  });
  assert.deepEqual(parseQuickAddInput(""), { title: "", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput("   \t\n "), { title: "", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput(null), { title: "", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput(undefined), { title: "", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput("#"), { title: "#", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput("foo#bar"), { title: "foo#bar", tags: [], priority: null });
});

test("parseQuickAddInput extracts inline tags with punctuation, CJK, and dedupe/cap", () => {
  assert.deepEqual(parseQuickAddInput("Fix #Auth #backend, login"), {
    title: "Fix login",
    tags: ["Auth", "backend"],
    priority: null,
  });
  assert.deepEqual(parseQuickAddInput("Plan #设计、 #a11y; #v1.3,"), {
    title: "Plan",
    tags: ["设计", "a11y", "v1.3"],
    priority: null,
  });
  assert.deepEqual(parseQuickAddInput("Task #Auth #auth #AUTH"), {
    title: "Task",
    tags: ["Auth"],
    priority: null,
  });
  const capped = parseQuickAddInput("Task #t1 #t2 #t3 #t4 #t5 #t6 #t7 #t8 #t9");
  assert.equal(capped.title, "Task");
  assert.deepEqual(capped.tags, ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"]);
  const longTag = parseQuickAddInput(`Task #${"a".repeat(MAX_TAG_LENGTH + 5)}`);
  assert.equal(longTag.title, "Task");
  assert.equal(longTag.tags[0].length, MAX_TAG_LENGTH);
});

test("parseQuickAddInput preserves pure numeric issue references in title", () => {
  assert.deepEqual(parseQuickAddInput("Fix #123 and #42 bug"), {
    title: "Fix #123 and #42 bug",
    tags: [],
    priority: null,
  });
  assert.deepEqual(parseQuickAddInput("Close #42"), {
    title: "Close #42",
    tags: [],
    priority: null,
  });
  assert.deepEqual(parseQuickAddInput("#123"), {
    title: "#123",
    tags: [],
    priority: null,
  });
});

test("parseQuickAddInput parses priority shorthands case-insensitively with last valid winning", () => {
  const cases = [
    ["!high", "high"],
    ["!HIGH", "high"],
    ["!p1", "high"],
    ["!P1", "high"],
    ["!medium", "medium"],
    ["!med", "medium"],
    ["!MED", "medium"],
    ["!p2", "medium"],
    ["!low", "low"],
    ["!LOW", "low"],
    ["!p3", "low"],
  ];
  for (const [token, expected] of cases) {
    assert.deepEqual(parseQuickAddInput(`Ship ${token}`), {
      title: "Ship",
      tags: [],
      priority: expected,
    });
  }
  assert.deepEqual(parseQuickAddInput("Ship !low !high !med"), {
    title: "Ship",
    tags: [],
    priority: "medium",
  });
  assert.deepEqual(parseQuickAddInput("Ship !p1 !p3"), {
    title: "Ship",
    tags: [],
    priority: "low",
  });
  assert.deepEqual(parseQuickAddInput("Ship !high !bogus"), {
    title: "Ship !bogus",
    tags: [],
    priority: "high",
  });
  assert.deepEqual(parseQuickAddInput("Ship #auth !high"), {
    title: "Ship",
    tags: ["auth"],
    priority: "high",
  });
});

test("parseQuickAddInput falls back to literal title when stripping leaves title empty", () => {
  assert.deepEqual(parseQuickAddInput("#auth"), { title: "#auth", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput("  #auth   #ui "), { title: "#auth #ui", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput("!high"), { title: "!high", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput(" !high  !low "), { title: "!high !low", tags: [], priority: null });
  assert.deepEqual(parseQuickAddInput("!high #auth"), { title: "!high #auth", tags: [], priority: null });
});

test("batchSetPriority updates eligible tasks in place preserving task order", () => {
  const data = {
    tasks: [
      { id: "T-1", priority: "low", updatedAt: 1 },
      { id: "T-2", priority: "high", updatedAt: 2 },
      { id: "T-3", priority: "medium", updatedAt: 3 },
      { id: "T-4", priority: "low", updatedAt: 4 },
    ],
  };
  const result = batchSetPriority(data, ["T-4", "T-2", "T-1", "T-4", "T-404", 42], "high", 500);
  assert.deepEqual(result, { updatedIds: ["T-1", "T-4"], skippedIds: ["T-2"], changed: true });
  assert.deepEqual(data.tasks.map((task) => task.id), ["T-1", "T-2", "T-3", "T-4"]);
  assert.equal(data.tasks[0].priority, "high");
  assert.equal(data.tasks[0].updatedAt, 500);
  assert.equal(data.tasks[1].priority, "high");
  assert.equal(data.tasks[1].updatedAt, 2);
  assert.equal(data.tasks[2].priority, "medium");
  assert.equal(data.tasks[2].updatedAt, 3);
  assert.equal(data.tasks[3].priority, "high");
  assert.equal(data.tasks[3].updatedAt, 500);
});

test("batchSetPriority skips already-matching tasks and handles invalid calls", () => {
  const data = {
    tasks: [
      { id: "T-1", priority: "high", updatedAt: 1 },
      { id: "T-2", priority: "high", updatedAt: 2 },
    ],
  };
  assert.deepEqual(batchSetPriority(data, ["T-1", "T-2"], "high", 99), {
    updatedIds: [],
    skippedIds: ["T-1", "T-2"],
    changed: false,
  });
  assert.equal(data.tasks[0].updatedAt, 1);
  assert.equal(data.tasks[1].updatedAt, 2);

  const untouched = {
    tasks: [
      { id: "T-1", priority: "low", updatedAt: 1 },
      { id: "T-2", priority: "high", updatedAt: 2 },
    ],
  };
  for (const priority of ["urgent", "HIGH", null, undefined, ""]) {
    assert.deepEqual(batchSetPriority(untouched, ["T-1"], priority, 99), {
      updatedIds: [],
      skippedIds: [],
      changed: false,
    });
  }
  assert.equal(untouched.tasks[0].priority, "low");
  assert.equal(untouched.tasks[0].updatedAt, 1);

  assert.deepEqual(batchSetPriority(untouched, [], "low", 99), {
    updatedIds: [],
    skippedIds: [],
    changed: false,
  });
  assert.deepEqual(batchSetPriority(untouched, null, "low", 99), {
    updatedIds: [],
    skippedIds: [],
    changed: false,
  });
  assert.deepEqual(batchSetPriority(untouched, ["T-404"], "low", 99), {
    updatedIds: [],
    skippedIds: [],
    changed: false,
  });
  assert.deepEqual(batchSetPriority(null, ["T-1"], "low", 99), {
    updatedIds: [],
    skippedIds: [],
    changed: false,
  });
  assert.deepEqual(batchSetPriority({ tasks: [] }, ["T-1"], "low", 99), {
    updatedIds: [],
    skippedIds: [],
    changed: false,
  });
  assert.deepEqual(batchSetPriority({ tasks: "nope" }, ["T-1"], "low", 99), {
    updatedIds: [],
    skippedIds: [],
    changed: false,
  });
});

test("batchAddTag adds normalized tags, skips duplicates, and respects MAX_TASK_TAGS", () => {
  const fullTags = Array.from({ length: MAX_TASK_TAGS }, (_, i) => `tag${i + 1}`);
  const data = {
    tasks: [
      { id: "T-1", tags: ["ui"], updatedAt: 1 },
      { id: "T-2", tags: ["Auth"], updatedAt: 2 },
      { id: "T-3", tags: [], updatedAt: 3 },
      { id: "T-4", tags: fullTags, updatedAt: 4 },
      { id: "T-5", tags: ["other"], updatedAt: 5 },
    ],
  };
  const result = batchAddTag(data, ["T-1", "T-2", "T-3", "T-4", "T-3", "T-404", 7], " #Auth ", 900);
  assert.deepEqual(result, {
    updatedIds: ["T-1", "T-3"],
    skippedIds: ["T-2"],
    limitIds: ["T-4"],
    tag: "Auth",
    changed: true,
  });
  assert.deepEqual(data.tasks[0].tags, ["ui", "Auth"]);
  assert.equal(data.tasks[0].updatedAt, 900);
  assert.deepEqual(data.tasks[1].tags, ["Auth"]);
  assert.equal(data.tasks[1].updatedAt, 2);
  assert.deepEqual(data.tasks[2].tags, ["Auth"]);
  assert.equal(data.tasks[2].updatedAt, 900);
  assert.deepEqual(data.tasks[3].tags, fullTags);
  assert.equal(data.tasks[3].updatedAt, 4);
  assert.deepEqual(data.tasks[4].tags, ["other"]);
  assert.equal(data.tasks[4].updatedAt, 5);
});

test("batchAddTag tolerates missing tags, normalizes existing tags, and rejects invalid input", () => {
  const data = {
    tasks: [
      { id: "T-1", updatedAt: 1 },
      { id: "T-2", tags: ["  Ui  ", "ui"], updatedAt: 2 },
    ],
  };
  const result = batchAddTag(data, ["T-1", "T-2"], "backend", 50);
  assert.deepEqual(result, {
    updatedIds: ["T-1", "T-2"],
    skippedIds: [],
    limitIds: [],
    tag: "backend",
    changed: true,
  });
  assert.deepEqual(data.tasks[0].tags, ["backend"]);
  assert.deepEqual(data.tasks[1].tags, ["Ui", "backend"]);
  assert.equal(data.tasks[1].updatedAt, 50);

  const unchanged = { tasks: [{ id: "T-1", tags: ["ui"], updatedAt: 1 }] };
  for (const rawTag of ["", "   ", "#", "###", null, undefined, 123]) {
    assert.deepEqual(batchAddTag(unchanged, ["T-1"], rawTag, 99), {
      updatedIds: [],
      skippedIds: [],
      limitIds: [],
      tag: "",
      changed: false,
    });
  }
  assert.deepEqual(unchanged.tasks[0].tags, ["ui"]);
  assert.equal(unchanged.tasks[0].updatedAt, 1);

  assert.deepEqual(batchAddTag(unchanged, [], "Auth", 99), {
    updatedIds: [],
    skippedIds: [],
    limitIds: [],
    tag: "Auth",
    changed: false,
  });
  assert.deepEqual(batchAddTag(unchanged, null, "Auth", 99), {
    updatedIds: [],
    skippedIds: [],
    limitIds: [],
    tag: "Auth",
    changed: false,
  });
  assert.deepEqual(batchAddTag(null, ["T-1"], "Auth", 99), {
    updatedIds: [],
    skippedIds: [],
    limitIds: [],
    tag: "",
    changed: false,
  });
  assert.deepEqual(batchAddTag({ tasks: "nope" }, ["T-1"], "Auth", 99), {
    updatedIds: [],
    skippedIds: [],
    limitIds: [],
    tag: "",
    changed: false,
  });
});

test("batchRemoveTag removes tags case-insensitively and reports skipped tasks", () => {
  const data = {
    tasks: [
      { id: "T-1", tags: ["Auth", "ui"], updatedAt: 1 },
      { id: "T-2", tags: ["ui"], updatedAt: 2 },
      { id: "T-3", tags: ["auth"], updatedAt: 3 },
      { id: "T-4", updatedAt: 4 },
      { id: "T-5", tags: ["Auth", "ui"], updatedAt: 5 },
    ],
  };
  const result = batchRemoveTag(data, ["T-1", "T-2", "T-3", "T-4", "T-3", "T-404"], "#AUTH", 777);
  assert.deepEqual(result, {
    updatedIds: ["T-1", "T-3"],
    skippedIds: ["T-2", "T-4"],
    tag: "AUTH",
    changed: true,
  });
  assert.deepEqual(data.tasks[0].tags, ["ui"]);
  assert.equal(data.tasks[0].updatedAt, 777);
  assert.deepEqual(data.tasks[1].tags, ["ui"]);
  assert.equal(data.tasks[1].updatedAt, 2);
  assert.deepEqual(data.tasks[2].tags, []);
  assert.equal(data.tasks[2].updatedAt, 777);
  assert.equal(data.tasks[3].updatedAt, 4);
  assert.deepEqual(data.tasks[4].tags, ["Auth", "ui"]);
  assert.equal(data.tasks[4].updatedAt, 5);
});

test("batchRemoveTag handles duplicates in stored tags and invalid input", () => {
  const data = {
    tasks: [{ id: "T-1", tags: ["ui", "auth", "Auth", "work"], updatedAt: 1 }],
  };
  assert.deepEqual(batchRemoveTag(data, ["T-1"], "auth", 20), {
    updatedIds: ["T-1"],
    skippedIds: [],
    tag: "auth",
    changed: true,
  });
  assert.deepEqual(data.tasks[0].tags, ["ui", "work"]);
  assert.equal(data.tasks[0].updatedAt, 20);

  const unchanged = { tasks: [{ id: "T-1", tags: ["ui"], updatedAt: 1 }] };
  for (const rawTag of ["", "   ", "#", "###", null, undefined, 123]) {
    assert.deepEqual(batchRemoveTag(unchanged, ["T-1"], rawTag, 99), {
      updatedIds: [],
      skippedIds: [],
      tag: "",
      changed: false,
    });
  }
  assert.deepEqual(unchanged.tasks[0].tags, ["ui"]);
  assert.equal(unchanged.tasks[0].updatedAt, 1);

  assert.deepEqual(batchRemoveTag(unchanged, [], "auth", 99), {
    updatedIds: [],
    skippedIds: [],
    tag: "auth",
    changed: false,
  });
  assert.deepEqual(batchRemoveTag(unchanged, null, "auth", 99), {
    updatedIds: [],
    skippedIds: [],
    tag: "auth",
    changed: false,
  });
  assert.deepEqual(batchRemoveTag(unchanged, ["T-404"], "auth", 99), {
    updatedIds: [],
    skippedIds: [],
    tag: "auth",
    changed: false,
  });
  assert.deepEqual(batchRemoveTag(null, ["T-1"], "auth", 99), {
    updatedIds: [],
    skippedIds: [],
    tag: "",
    changed: false,
  });
  assert.deepEqual(batchRemoveTag({ tasks: "nope" }, ["T-1"], "auth", 99), {
    updatedIds: [],
    skippedIds: [],
    tag: "",
    changed: false,
  });
});

test("shouldShowFilterStrip hides tag-only strip when tag bar is visible and keeps other filters", () => {
  assert.equal(shouldShowFilterStrip(), false);
  assert.equal(shouldShowFilterStrip({}), false);
  assert.equal(shouldShowFilterStrip({ showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ tag: "auth" }), true);
  assert.equal(shouldShowFilterStrip({ tag: "auth", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ tag: "#auth", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ tag: "auth", priority: "high", showTagBar: true }), true);
  assert.equal(shouldShowFilterStrip({ tag: "auth", query: "foo", showTagBar: true }), true);
  assert.equal(
    shouldShowFilterStrip({ tag: "auth", scope: "space", activeSpaceId: "s-1", showTagBar: true }),
    true,
  );
  assert.equal(
    shouldShowFilterStrip({ tag: "auth", scope: "space", activeSpaceId: "", showTagBar: true }),
    false,
  );
});

test("shouldShowFilterStrip ignores empty filters and inactive space scope", () => {
  assert.equal(shouldShowFilterStrip({ scope: "space", activeSpaceId: "", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ scope: "space", activeSpaceId: "s-1", showTagBar: true }), true);
  assert.equal(shouldShowFilterStrip({ priority: "high", showTagBar: true }), true);
  assert.equal(shouldShowFilterStrip({ query: "foo", showTagBar: true }), true);
  assert.equal(shouldShowFilterStrip({ query: "   ", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ tag: "auth", query: "   ", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ tag: "#", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ tag: "   ", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ scope: "all", activeSpaceId: "s-1", showTagBar: true }), false);
  assert.equal(shouldShowFilterStrip({ priority: "all", tag: "auth", showTagBar: false }), true);
});

test("computeColumnSelectionState reports none, partial, and all for sets and arrays", () => {
  const columnTasks = [{ id: "T-1" }, { id: "T-2" }, { id: "T-3" }];
  assert.deepEqual(computeColumnSelectionState([], new Set(["T-1"])), {
    total: 0,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState([], ["T-1"]), {
    total: 0,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState(null, ["T-1"]), {
    total: 0,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, new Set()), {
    total: 3,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, ["T-99"]), {
    total: 3,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, null), {
    total: 3,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, undefined), {
    total: 3,
    selected: 0,
    state: "none",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, new Set(["T-2"])), {
    total: 3,
    selected: 1,
    state: "partial",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, ["T-1", "T-3"]), {
    total: 3,
    selected: 2,
    state: "partial",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, ["T-1", "T-1", "T-99"]), {
    total: 3,
    selected: 1,
    state: "partial",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, new Set(["T-1", "T-2", "T-3", "T-99"])), {
    total: 3,
    selected: 3,
    state: "all",
  });
  assert.deepEqual(computeColumnSelectionState(columnTasks, ["T-1", "T-2", "T-3"]), {
    total: 3,
    selected: 3,
    state: "all",
  });
});

test("computeBatchBarLayout returns defaults for invalid widths", () => {
  const fallback = { compactLabels: false, hideGroupLabels: false, gap: 7 };
  for (const width of [0, -10, NaN, Infinity, -Infinity, "1000", null, undefined, {}]) {
    assert.deepEqual(computeBatchBarLayout(width), fallback);
    assert.deepEqual(computeBatchBarLayout(width, { lang: "zh" }), fallback);
  }
  assert.deepEqual(computeBatchBarLayout(), fallback);
});

test("computeBatchBarLayout applies en breakpoints", () => {
  assert.deepEqual(computeBatchBarLayout(500), { compactLabels: true, hideGroupLabels: true, gap: 4 });
  assert.deepEqual(computeBatchBarLayout(939), { compactLabels: true, hideGroupLabels: true, gap: 4 });
  assert.deepEqual(computeBatchBarLayout(940), { compactLabels: false, hideGroupLabels: true, gap: 5 });
  assert.deepEqual(computeBatchBarLayout(1079), { compactLabels: false, hideGroupLabels: true, gap: 5 });
  assert.deepEqual(computeBatchBarLayout(1080), { compactLabels: false, hideGroupLabels: false, gap: 7 });
  assert.deepEqual(computeBatchBarLayout(2000, { lang: "en" }), {
    compactLabels: false,
    hideGroupLabels: false,
    gap: 7,
  });
});

test("computeBatchBarLayout applies zh breakpoints", () => {
  assert.deepEqual(computeBatchBarLayout(500, { lang: "zh" }), {
    compactLabels: true,
    hideGroupLabels: true,
    gap: 4,
  });
  assert.deepEqual(computeBatchBarLayout(959, { lang: "zh" }), {
    compactLabels: true,
    hideGroupLabels: true,
    gap: 4,
  });
  assert.deepEqual(computeBatchBarLayout(960, { lang: "zh" }), {
    compactLabels: false,
    hideGroupLabels: true,
    gap: 5,
  });
  assert.deepEqual(computeBatchBarLayout(1119, { lang: "zh" }), {
    compactLabels: false,
    hideGroupLabels: true,
    gap: 5,
  });
  assert.deepEqual(computeBatchBarLayout(1120, { lang: "zh" }), {
    compactLabels: false,
    hideGroupLabels: false,
    gap: 7,
  });
  // Thresholds differ between en and zh at the same logical width.
  assert.deepEqual(computeBatchBarLayout(950), { compactLabels: false, hideGroupLabels: true, gap: 5 });
  assert.deepEqual(computeBatchBarLayout(950, { lang: "zh" }), {
    compactLabels: true,
    hideGroupLabels: true,
    gap: 4,
  });
  assert.deepEqual(computeBatchBarLayout(1100), {
    compactLabels: false,
    hideGroupLabels: false,
    gap: 7,
  });
  assert.deepEqual(computeBatchBarLayout(1100, { lang: "zh" }), {
    compactLabels: false,
    hideGroupLabels: true,
    gap: 5,
  });
});

test("isTaskVisibleUnderFilters stays consistent with filterTasks across every filter", () => {
  const task = {
    id: "T-1",
    title: "Fix auth token",
    description: "rotation bug",
    priority: "high",
    spaceId: "sp1",
    tags: ["Auth", "UI"],
  };
  assert.equal(isTaskVisibleUnderFilters(task), true);
  assert.equal(isTaskVisibleUnderFilters(task, { scope: "space", activeSpaceId: "sp1" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { scope: "space", activeSpaceId: "sp2" }), false);
  assert.equal(isTaskVisibleUnderFilters(task, { priority: "high" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { priority: "low" }), false);
  assert.equal(isTaskVisibleUnderFilters(task, { priority: "all" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { tag: "auth" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { tag: "#UI" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { tag: "docs" }), false);
  assert.equal(isTaskVisibleUnderFilters(task, { query: "#auth" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { query: "token" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { query: "missing" }), false);
  assert.equal(isTaskVisibleUnderFilters(task, { priority: "high", tag: "auth", query: "token" }), true);
  assert.equal(isTaskVisibleUnderFilters(task, { priority: "low", tag: "auth", query: "token" }), false);
  assert.equal(isTaskVisibleUnderFilters(null), false);
  assert.equal(isTaskVisibleUnderFilters(undefined), false);
  assert.equal(isTaskVisibleUnderFilters("T-1"), false);
});

test("resolveEditorCreateDefaults inherits active filters and merges quick-add overrides", () => {
  assert.deepEqual(resolveEditorCreateDefaults(), { priority: "medium", spaceId: "", tags: [] });
  assert.deepEqual(
    resolveEditorCreateDefaults({ scope: "space", activeSpaceId: " sp1 ", priority: "high", tag: " Auth " }),
    { priority: "high", spaceId: "sp1", tags: ["Auth"] },
  );
  assert.deepEqual(
    resolveEditorCreateDefaults({ priority: "low", initialPriority: "high" }),
    { priority: "high", spaceId: "", tags: [] },
  );
  assert.deepEqual(
    resolveEditorCreateDefaults({ priority: "high", initialPriority: "urgent" }),
    { priority: "high", spaceId: "", tags: [] },
  );
  assert.deepEqual(
    resolveEditorCreateDefaults({ priority: "all", initialPriority: "urgent", scope: "space", activeSpaceId: "sp2" }),
    { priority: "medium", spaceId: "sp2", tags: [] },
  );
  assert.deepEqual(
    resolveEditorCreateDefaults({ tag: "Auth", initialTags: ["ui", "auth", "##UI", ""] }),
    { priority: "medium", spaceId: "", tags: ["Auth", "ui"] },
  );
  assert.deepEqual(resolveEditorCreateDefaults({ scope: "all", activeSpaceId: "sp1" }), {
    priority: "medium",
    spaceId: "",
    tags: [],
  });
  assert.deepEqual(resolveEditorCreateDefaults({ scope: "space", activeSpaceId: "   " }), {
    priority: "medium",
    spaceId: "",
    tags: [],
  });
  assert.deepEqual(
    resolveEditorCreateDefaults({ tag: "   ", initialTags: "not-an-array", initialPriority: "low" }),
    { priority: "low", spaceId: "", tags: [] },
  );
});

test("orderTasksByBoardColumns flattens columns in board order and ignores invalid items", () => {
  const tasks = [
    { id: "T-done-1", column: "done" },
    null,
    { id: "T-review-1", column: "in_review" },
    { id: "T-todo-1", column: "todo" },
    { id: "T-bogus", column: "bogus" },
    { id: "T-progress-1", column: "in_progress" },
    { id: "T-todo-2", column: "todo" },
    undefined,
    { id: "T-done-2", column: "done" },
    { id: "T-nocol" },
    { id: "T-progress-2", column: "in_progress" },
    { id: "T-review-2", column: "in_review" },
  ];
  assert.deepEqual(
    orderTasksByBoardColumns(tasks).map((task) => task.id),
    [
      "T-todo-1", "T-todo-2",
      "T-progress-1", "T-progress-2",
      "T-review-1", "T-review-2",
      "T-done-1", "T-done-2",
    ],
  );
  assert.deepEqual(orderTasksByBoardColumns(null), []);
  assert.deepEqual(orderTasksByBoardColumns([]), []);
  const flattened = orderTasksByBoardColumns(tasks);
  assert.notEqual(flattened, tasks);
  assert.equal(tasks[0].id, "T-done-1");
});

test("stepQuickLookTask walks board-ordered tasks with clamping and fallbacks", () => {
  const tasks = [
    { id: "T-5", column: "done" },
    { id: "T-2", column: "todo" },
    { id: "T-3", column: "in_progress" },
    { id: "T-1", column: "todo" },
    { id: "T-4", column: "in_review" },
  ];
  assert.deepEqual(stepQuickLookTask(tasks, "T-2", 1), { taskId: "T-1", index: 1, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-3", 1), { taskId: "T-4", index: 3, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-4", -1), { taskId: "T-3", index: 2, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-2", -1), { taskId: "T-2", index: 0, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-5", 1), { taskId: "T-5", index: 4, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-4", 99), { taskId: "T-5", index: 4, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-1", -99), { taskId: "T-2", index: 0, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-3", 0), { taskId: "T-3", index: 2, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-3"), { taskId: "T-3", index: 2, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, "T-404", 1), { taskId: "T-2", index: 0, total: 5 });
  assert.deepEqual(stepQuickLookTask(tasks, null, 1), { taskId: "T-2", index: 0, total: 5 });
  assert.deepEqual(stepQuickLookTask([], "T-1", 1), { taskId: null, index: -1, total: 0 });
  assert.deepEqual(stepQuickLookTask(null, "T-1", 1), { taskId: null, index: -1, total: 0 });
});

test("batchStepTasks steps selected tasks across columns and skips boundaries", () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "Todo 1", column: "todo", updatedAt: 1 },
      { id: "T-2", title: "Todo 2", column: "todo", updatedAt: 2 },
      { id: "T-3", title: "Active", column: "in_progress", updatedAt: 3 },
      { id: "T-4", title: "Review", column: "in_review", updatedAt: 4 },
      { id: "T-5", title: "Done", column: "done", updatedAt: 5 },
      { id: "T-6", title: "Untouched", column: "todo", updatedAt: 6 },
    ],
  });

  const leftBoundary = batchStepTasks(data, ["T-1", "T-2"], -1, 1001);
  assert.deepEqual(leftBoundary, {
    movedIds: [],
    blockedIds: [],
    boundaryIds: ["T-1", "T-2"],
    changed: false,
  });
  assert.equal(data.tasks.find((t) => t.id === "T-1").updatedAt, 1);
  assert.equal(data.tasks.find((t) => t.id === "T-2").updatedAt, 2);

  const res = batchStepTasks(data, ["T-1", "T-2", "T-3", "T-4", "T-5", "T-404", "T-1"], 1, 999);
  assert.deepEqual(res, {
    movedIds: ["T-1", "T-2", "T-3", "T-4"],
    blockedIds: [],
    boundaryIds: ["T-5"],
    changed: true,
  });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-5", "T-6", "T-1", "T-2", "T-3", "T-4"]);
  assert.deepEqual(data.tasks.map((t) => t.column), [
    "done",
    "todo",
    "in_progress",
    "in_progress",
    "in_review",
    "done",
  ]);
  assert.equal(data.tasks[0].updatedAt, 5);
  assert.equal(data.tasks[1].updatedAt, 6);
  assert.ok(data.tasks.slice(2).every((t) => t.updatedAt === 999));

  const left = batchStepTasks(data, ["T-1", "T-3"], -1, 1500);
  assert.deepEqual(left, {
    movedIds: ["T-1", "T-3"],
    blockedIds: [],
    boundaryIds: [],
    changed: true,
  });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-5", "T-6", "T-2", "T-4", "T-1", "T-3"]);
  assert.deepEqual(data.tasks.map((t) => t.column), [
    "done",
    "todo",
    "in_progress",
    "done",
    "todo",
    "in_progress",
  ]);
  assert.equal(data.tasks[4].updatedAt, 1500);
  assert.equal(data.tasks[5].updatedAt, 1500);
  assert.equal(data.tasks[2].updatedAt, 999);
  assert.equal(data.tasks[3].updatedAt, 999);
  assert.equal(data.tasks[1].updatedAt, 6);
});

test("batchStepTasks evaluates DAG guardrails against the pre-step snapshot", () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "Upstream review", column: "in_review", updatedAt: 1 },
      { id: "T-2", title: "Dependent todo", column: "todo", dependsOn: ["T-1"], updatedAt: 2 },
      { id: "T-3", title: "Done upstream", column: "done", updatedAt: 3 },
      { id: "T-4", title: "Unblocked todo", column: "todo", dependsOn: ["T-3"], updatedAt: 4 },
      { id: "T-5", title: "Bystander", column: "todo", updatedAt: 5 },
    ],
  });
  const res = batchStepTasks(data, ["T-1", "T-2", "T-4"], 1, 555);
  assert.deepEqual(res, {
    movedIds: ["T-1", "T-4"],
    blockedIds: ["T-2"],
    boundaryIds: [],
    changed: true,
  });
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2", "T-3", "T-5", "T-1", "T-4"]);
  assert.equal(data.tasks.find((t) => t.id === "T-1").column, "done");
  assert.equal(data.tasks.find((t) => t.id === "T-1").updatedAt, 555);
  assert.equal(data.tasks.find((t) => t.id === "T-2").column, "todo");
  assert.equal(data.tasks.find((t) => t.id === "T-2").updatedAt, 2);
  assert.equal(data.tasks.find((t) => t.id === "T-4").column, "in_progress");
  assert.equal(data.tasks.find((t) => t.id === "T-4").updatedAt, 555);
  assert.equal(data.tasks.find((t) => t.id === "T-5").column, "todo");
  assert.equal(data.tasks.find((t) => t.id === "T-5").updatedAt, 5);

  const blockedOnly = normalizeStore({
    tasks: [
      { id: "T-1", title: "Upstream todo", column: "todo", updatedAt: 1 },
      { id: "T-2", title: "Blocked todo", column: "todo", dependsOn: ["T-1"], updatedAt: 2 },
    ],
  });
  const blockedRes = batchStepTasks(blockedOnly, ["T-2"], 1, 777);
  assert.deepEqual(blockedRes, {
    movedIds: [],
    blockedIds: ["T-2"],
    boundaryIds: [],
    changed: false,
  });
  assert.equal(blockedOnly.tasks.find((t) => t.id === "T-2").column, "todo");
  assert.equal(blockedOnly.tasks.find((t) => t.id === "T-2").updatedAt, 2);
});

test("batchStepTasks rejects invalid deltas and empty input without mutation", () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "Todo", column: "todo", updatedAt: 1 },
      { id: "T-2", title: "Done", column: "done", updatedAt: 2 },
    ],
  });
  const snapshot = JSON.stringify(data);
  const empty = { movedIds: [], blockedIds: [], boundaryIds: [], changed: false };
  assert.deepEqual(batchStepTasks(data, ["T-1"], 0), empty);
  assert.deepEqual(batchStepTasks(data, ["T-1"], NaN), empty);
  assert.deepEqual(batchStepTasks(data, [], 1), empty);
  assert.deepEqual(batchStepTasks(data, ["T-404", 7, null], 1), empty);
  assert.deepEqual(batchStepTasks(null, ["T-1"], 1), empty);
  assert.deepEqual(batchStepTasks({ tasks: "nope" }, ["T-1"], 1), empty);
  assert.equal(JSON.stringify(data), snapshot);
});

test("resolveBatchSelectionAfterMove keeps blocked ids, clears clean moves, and preserves no-ops", () => {
  assert.deepEqual(
    resolveBatchSelectionAfterMove(new Set(["T-1", "T-2", "T-3"]), {
      movedIds: ["T-1", "T-3"],
      blockedIds: ["T-2", "T-2", ""],
    }),
    ["T-2"],
  );
  assert.deepEqual(
    resolveBatchSelectionAfterMove(["T-1", "T-2"], {
      movedIds: [],
      blockedIds: ["T-2", "T-1", "T-2", null],
    }),
    ["T-2", "T-1"],
  );
  assert.deepEqual(
    resolveBatchSelectionAfterMove(new Set(["T-1", "T-2"]), { movedIds: ["T-1", "T-2"], blockedIds: [] }),
    [],
  );
  assert.deepEqual(resolveBatchSelectionAfterMove(["T-1", "T-2"], { movedIds: ["T-1"], blockedIds: [] }), []);
  assert.deepEqual(
    resolveBatchSelectionAfterMove(["T-1", "T-1", "T-2", "", null, "T-2"], { movedIds: [], blockedIds: [] }),
    ["T-1", "T-2"],
  );
  assert.deepEqual(
    resolveBatchSelectionAfterMove(new Set(["T-2", "T-1"]), { movedIds: [], blockedIds: [] }),
    ["T-2", "T-1"],
  );
  assert.deepEqual(resolveBatchSelectionAfterMove(["T-1", "T-2"]), ["T-1", "T-2"]);
  assert.deepEqual(
    resolveBatchSelectionAfterMove(["T-1", "T-2"], { movedIds: ["", null], blockedIds: [null] }),
    ["T-1", "T-2"],
  );
  assert.deepEqual(resolveBatchSelectionAfterMove(null), []);
  assert.deepEqual(resolveBatchSelectionAfterMove(undefined, { blockedIds: ["T-9"] }), ["T-9"]);
});

test("toggleArchiveTagQuery sets, toggles, switches, and ignores invalid tags", () => {
  assert.equal(toggleArchiveTagQuery("", "Auth"), "#Auth");
  assert.equal(toggleArchiveTagQuery("", "  ## auth "), "#auth");
  assert.equal(toggleArchiveTagQuery("#Auth", "auth"), "");
  assert.equal(toggleArchiveTagQuery("  #AUTH  ", "auth"), "");
  assert.equal(toggleArchiveTagQuery("#UI", "docs"), "#docs");
  assert.equal(toggleArchiveTagQuery("login", "docs"), "#docs");
  assert.equal(toggleArchiveTagQuery("#UI", "   "), "#UI");
  assert.equal(toggleArchiveTagQuery("#UI", "#"), "#UI");
  assert.equal(toggleArchiveTagQuery("#UI", null), "#UI");
  assert.equal(toggleArchiveTagQuery(null, "docs"), "#docs");
  assert.equal(toggleArchiveTagQuery(undefined, ""), "");
});

test("batchTagOpen closes automatically when the last selected card is deselected", async () => {
  const runtimeKey = "__kanbanBatchTagAutoCloseTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const runtime = {
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      notify: () => {},
    };
    globalThis[runtimeKey] = runtime;
    const { TOGGLE_SELECT_TASK_KEY } = await importModule("ui");
    const cx = { notify: () => {}, timer: { after: () => ({ cancel() {} }) } };
    const makeBoard = () => {
      const view = new Kanban();
      Object.assign(view, {
        role: "board",
        disposed: false,
        loading: false,
        lastRev: 0,
        lastBoardFocus: 0,
        lastOpenFolderReq: 0,
        lastSelectTaskRev: 0,
        lastToggleSelectRev: 0,
        hasLoadedStore: true,
        lastRecordedRev: 0,
        lastKnownRaw: null,
        store: normalizeStore({
          nextSeq: 3,
          tasks: [
            {
              id: "T-1",
              title: "One",
              column: "todo",
              priority: "medium",
              role: "shell",
              dependsOn: [],
              tags: [],
              tabName: "",
              runCount: 0,
              createdAt: 1,
              updatedAt: 1,
            },
            {
              id: "T-2",
              title: "Two",
              column: "todo",
              priority: "medium",
              role: "shell",
              dependsOn: [],
              tags: [],
              tabName: "",
              runCount: 0,
              createdAt: 2,
              updatedAt: 2,
            },
          ],
          archived: [],
        }),
        undoStack: [],
        redoStack: [],
        undoBanner: null,
        undoBannerTimer: null,
        selectedIds: new Set(),
        selectMode: false,
        selectionAnchorId: null,
        selectionAnchorCol: null,
        selectedTaskId: null,
        batchTagOpen: false,
        batchTagFocused: false,
        confirmBatchDelete: false,
        confirmBatchDeleteTimer: null,
        boardHandle: { focus: () => {} },
      });
      return view;
    };

    // toggleCardSelection keeps batch tag mode open while selection remains, then closes on the last removal.
    const cardView = makeBoard();
    cardView.selectedIds = new Set(["T-1", "T-2"]);
    cardView.batchTagOpen = true;
    cardView.batchTagFocused = true;
    cardView.toggleCardSelection(cx, cardView.store.tasks[0], cardView.store.tasks, false);
    assert.equal(cardView.batchTagOpen, true);
    assert.equal(cardView.batchTagFocused, true);
    cardView.toggleCardSelection(cx, cardView.store.tasks[1], cardView.store.tasks, false);
    assert.equal(cardView.selectedIds.size, 0);
    assert.equal(cardView.batchTagOpen, false);
    assert.equal(cardView.batchTagFocused, false);

    // toggleColumnSelection deselecting the whole column closes batch tag mode.
    const colView = makeBoard();
    colView.selectedIds = new Set(["T-1", "T-2"]);
    colView.batchTagOpen = true;
    colView.batchTagFocused = true;
    colView.toggleColumnSelection(cx, colView.store.tasks);
    assert.equal(colView.selectedIds.size, 0);
    assert.equal(colView.batchTagOpen, false);
    assert.equal(colView.batchTagFocused, false);

    // selectAllVisible clearing the selection closes batch tag mode.
    const allView = makeBoard();
    allView.selectedIds = new Set(["T-1"]);
    allView.batchTagOpen = true;
    allView.batchTagFocused = true;
    allView.selectAllVisible(cx, [allView.store.tasks[0]]);
    assert.equal(allView.selectedIds.size, 0);
    assert.equal(allView.batchTagOpen, false);
    assert.equal(allView.batchTagFocused, false);

    // TOGGLE_SELECT_TASK_KEY removal of the last selected card closes batch tag mode.
    const signalView = makeBoard();
    signalView.selectedIds = new Set(["T-1"]);
    signalView.batchTagOpen = true;
    signalView.batchTagFocused = true;
    signalView.lastToggleSelectRev = 1;
    sharedValues[TOGGLE_SELECT_TASK_KEY] = { rev: 2, taskId: "T-1" };
    signalView.syncIfStale(cx);
    assert.equal(signalView.selectedIds.size, 0);
    assert.equal(signalView.batchTagOpen, false);
    assert.equal(signalView.batchTagFocused, false);

    // Removing one of two selected cards keeps batch tag mode open.
    const signalKeepView = makeBoard();
    signalKeepView.selectedIds = new Set(["T-1", "T-2"]);
    signalKeepView.batchTagOpen = true;
    signalKeepView.batchTagFocused = true;
    signalKeepView.lastToggleSelectRev = 2;
    sharedValues[TOGGLE_SELECT_TASK_KEY] = { rev: 3, taskId: "T-2" };
    signalKeepView.syncIfStale(cx);
    assert.equal(signalKeepView.selectedIds.size, 1);
    assert.equal(signalKeepView.batchTagOpen, true);
    assert.equal(signalKeepView.batchTagFocused, true);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("applyLoadedStore closes batch tag mode when an external reload empties the selection", async () => {
  const runtimeKey = "__kanbanBatchTagReloadCloseTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { WELCOME_SEEN_KEY } = await importModule("ui");
    const sharedValues = { [WELCOME_SEEN_KEY]: true };
    const runtime = {
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      notify: () => {},
    };
    globalThis[runtimeKey] = runtime;
    const cx = { notify: () => {}, timer: { after: () => ({ cancel() {} }) } };
    const initial = normalizeStore({
      nextSeq: 3,
      tasks: [
        {
          id: "T-1",
          title: "One",
          column: "todo",
          priority: "medium",
          role: "shell",
          dependsOn: [],
          tags: [],
          tabName: "",
          runCount: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      archived: [],
    });
    const view = new Kanban();
    Object.assign(view, {
      role: "board",
      disposed: false,
      store: initial,
      hasLoadedStore: true,
      lastKnownRaw: null,
      lastRecordedRev: 0,
      lastRev: 0,
      selectedIds: new Set(["T-1"]),
      selectMode: true,
      selectionAnchorId: "T-1",
      selectionAnchorCol: "todo",
      batchTagOpen: true,
      batchTagFocused: true,
      confirmBatchDelete: false,
      undoStack: [],
      redoStack: [],
      undoBanner: null,
      undoBannerTimer: null,
    });
    view.applyLoadedStore(normalizeStore({ nextSeq: 3, tasks: [], archived: [] }), "reloaded-raw", cx, { rev: 1 });
    assert.equal(view.selectedIds.size, 0);
    assert.equal(view.batchTagOpen, false);
    assert.equal(view.batchTagFocused, false);
    assert.equal(view.selectionAnchorId, null);
    assert.equal(view.store.tasks.length, 0);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});
