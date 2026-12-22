import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_UNDO_STEPS,
  moveBoardSelection,
  normalizeStore,
  cloneStoreSnapshot,
  hasStoreContentChanged,
  pushUndoEntry,
  popUndoEntry,
  sanitizeDependencies,
  fingerprintText,
  summarizeStoreDiff,
  AI_PLAN_MODES,
  normalizeAiPlanMode,
  buildAiPlannerPrompt,
  wouldCycle,
  computeCardMenuWidth,
  computeCardMenuHeight,
  orderEligibleDependencies,
  formatTerminalTabLabel,
  hasExceededDragDeadzone,
  duplicateTaskInStore,
  moveOrReorderTask,
  planWithinColumnReorder,
  hasActiveFilters,
  computeHeaderLayout,
  hasPendingHerdrUpdate,
  tokenizeSearchQuery,
  matchesTaskSearch,
  filterTasks,
  archiveDoneTasks,
  buildTabName,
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
  WORKSPACE_MODES,
  normalizeWorkspaceMode,
  normalizeDensity,
  normalizeMotionMode,
  normalizeNavKey,
  computeSegmentedThumbGeometry,
  normalizeHeaderWidth,
  NEW_MENU_MAX_UNSCROLLED_AGENTS,
  buildNewMenuChoices,
  formatHerdrShortcut,
  computeNewMenuLayout,
  computeSmoothScrollMetrics,
  applySmoothWheelDelta,
  applyHorizontalWheelDelta,
  computeRowRevealScrollY,
  countOpenTasksBySpace,
  withAlpha,
  mixColors,
  computeSurfacePalette,
  SPACE_PICKER_MAX_UNSCROLLED_ROWS,
  SPACE_PICKER_ROW_HEIGHT,
  SPACE_PICKER_ROW_GAP,
  SPACE_PICKER_VIEWPORT_CHROME_OFFSET,
  SPACE_PICKER_FIXED_CHROME_HEIGHT,
  computeSpacePickerLayout,
  computeCompletionProgress,
  formatElapsedAge,
  planCloseAction,
  buildTerminalMenuItems,
  parseQuickAddInput,
  summarizeBoardActivity,
  formatWindowTitle,
  resolveLiveElapsedSince,
  resolveEffectiveDensity,
  formatSpaceMark,
  sliceGraphemes,
  truncateGraphemes,
  computeProgramInkColors,
  MAX_TASK_SUBTASKS,
  MAX_SUBTASK_LENGTH,
  MAX_TASK_TEMPLATES,
  MAX_TEMPLATE_NAME_LENGTH,
  normalizeSubtasks,
  summarizeSubtasks,
  toggleTaskSubtask,
  buildTaskLaunchPrompt,
  formatTaskMarkdown,
  formatBoardMarkdown,
  normalizeTemplate,
  normalizeTemplates,
  getBuiltinTemplates,
  saveTaskTemplate,
  deleteTaskTemplate,
  applyTemplateToDraft,
} from "../mods/kanban/store.js";
import { DICT, tr, trCount } from "../mods/kanban/i18n.js";

test("i18n en and zh dictionaries have identical key sets, non-empty copy, and matching placeholders", () => {
  const enKeys = Object.keys(DICT.en).sort();
  const zhKeys = Object.keys(DICT.zh).sort();
  assert.deepEqual(zhKeys, enKeys);
  const placeholders = (str) => [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
  for (const key of enKeys) {
    assert.ok(String(DICT.en[key]).trim().length > 0, `empty en key: ${key}`);
    assert.ok(String(DICT.zh[key]).trim().length > 0, `empty zh key: ${key}`);
    assert.deepEqual(placeholders(DICT.zh[key]), placeholders(DICT.en[key]), `placeholder mismatch for ${key}`);
  }
  assert.equal(tr("zh", "blockedBy", { deps: "T-1" }), "等待前置：T-1");
  assert.equal(tr("en", "blockedBy", { deps: "T-1" }), "Waiting on T-1");
});

test("moveBoardSelection returns null on an empty board", () => {
  const columns = [[], [], [], []];
  for (const direction of ["up", "down", "left", "right"]) {
    assert.equal(moveBoardSelection(columns, null, direction), null);
    assert.equal(moveBoardSelection(columns, "T-404", direction), null);
  }
});

test("moveBoardSelection selects the first card of the first non-empty column without a current selection", () => {
  const columns = [[], [{ id: "T-2" }, { id: "T-3" }], [{ id: "T-4" }], []];
  for (const currentTaskId of [null, "T-404"]) {
    for (const direction of ["up", "down", "left", "right"]) {
      assert.deepEqual(moveBoardSelection(columns, currentTaskId, direction), { taskId: "T-2", colIdx: 1, rowIdx: 0 });
    }
  }
});

test("moveBoardSelection moves vertically and clamps at column bounds", () => {
  const columns = [[{ id: "T-1" }, { id: "T-2" }, { id: "T-3" }], [], [], []];
  assert.deepEqual(moveBoardSelection(columns, "T-1", "down"), { taskId: "T-2", colIdx: 0, rowIdx: 1 });
  assert.deepEqual(moveBoardSelection(columns, "T-2", "down"), { taskId: "T-3", colIdx: 0, rowIdx: 2 });
  assert.deepEqual(moveBoardSelection(columns, "T-3", "down"), { taskId: "T-3", colIdx: 0, rowIdx: 2 });
  assert.deepEqual(moveBoardSelection(columns, "T-2", "up"), { taskId: "T-1", colIdx: 0, rowIdx: 0 });
  assert.deepEqual(moveBoardSelection(columns, "T-1", "up"), { taskId: "T-1", colIdx: 0, rowIdx: 0 });
});

test("moveBoardSelection skips empty columns and clamps the target row", () => {
  const columns = [
    [{ id: "T-1" }, { id: "T-2" }, { id: "T-3" }],
    [],
    [{ id: "T-4" }],
    [{ id: "T-5" }, { id: "T-6" }],
  ];
  assert.deepEqual(moveBoardSelection(columns, "T-3", "right"), { taskId: "T-4", colIdx: 2, rowIdx: 0 });
  assert.deepEqual(moveBoardSelection(columns, "T-4", "right"), { taskId: "T-5", colIdx: 3, rowIdx: 0 });
  assert.deepEqual(moveBoardSelection(columns, "T-6", "left"), { taskId: "T-4", colIdx: 2, rowIdx: 0 });
  assert.deepEqual(moveBoardSelection(columns, "T-4", "left"), { taskId: "T-1", colIdx: 0, rowIdx: 0 });
});

test("moveBoardSelection stays on the current card beyond horizontal board edges", () => {
  const columns = [[{ id: "T-1" }, { id: "T-2" }], [], [], [{ id: "T-3" }]];
  assert.deepEqual(moveBoardSelection(columns, "T-2", "left"), { taskId: "T-2", colIdx: 0, rowIdx: 1 });
  assert.deepEqual(moveBoardSelection(columns, "T-3", "right"), { taskId: "T-3", colIdx: 3, rowIdx: 0 });
});

test("normalizeStore migrates v1 tasks cleanly to v2", () => {
  const v1 = {
    version: 1,
    nextSeq: 2,
    tasks: [{ id: "T-3", title: "Legacy card", column: "todo", priority: "high", role: "claude" }],
  };
  const s = normalizeStore(v1);
  assert.equal(s.version, 2);
  assert.equal(s.nextSeq, 4);
  assert.equal(s.tasks.length, 1);
  assert.deepEqual(s.archived, []);
});

test("undo snapshots are bounded deep clones", () => {
  assert.equal(MAX_UNDO_STEPS, 10);
  const source = normalizeStore({
    nextSeq: 4,
    tasks: [
      { id: "T-1", title: "One", dependsOn: ["T-2"] },
      { id: "T-2", title: "Two" },
    ],
    archived: [{ id: "T-3", title: "Archived", column: "done" }],
  });
  const snapshot = cloneStoreSnapshot(source);
  assert.deepEqual(snapshot, source);
  snapshot.tasks[0].title = "Changed";
  snapshot.tasks[0].dependsOn.push("T-3");
  snapshot.archived[0].title = "Changed archive";
  assert.equal(source.tasks[0].title, "One");
  assert.deepEqual(source.tasks[0].dependsOn, ["T-2"]);
  assert.equal(source.archived[0].title, "Archived");
});

test("store content comparison detects every undoable canonical change", () => {
  const base = normalizeStore({
    nextSeq: 4,
    tasks: [{ id: "T-1", title: "One" }, { id: "T-2", title: "Two" }],
    archived: [{ id: "T-3", title: "Done", column: "done" }],
  });
  assert.equal(hasStoreContentChanged(base, cloneStoreSnapshot(base)), false);

  const moved = cloneStoreSnapshot(base);
  moved.tasks[0].column = "done";
  assert.equal(hasStoreContentChanged(base, moved), true);

  const edited = cloneStoreSnapshot(base);
  edited.tasks[0].title = "Edited";
  assert.equal(hasStoreContentChanged(base, edited), true);

  const reordered = cloneStoreSnapshot(base);
  reordered.tasks.reverse();
  assert.equal(hasStoreContentChanged(base, reordered), true);

  const restored = cloneStoreSnapshot(base);
  restoreArchivedTask(restored, "T-3");
  assert.equal(hasStoreContentChanged(base, restored), true);

  const cleared = cloneStoreSnapshot(base);
  cleared.archived = [];
  assert.equal(hasStoreContentChanged(base, cleared), true);

  const sequenced = cloneStoreSnapshot(base);
  sequenced.nextSeq += 1;
  assert.equal(hasStoreContentChanged(base, sequenced), true);
});

test("undo stack evicts FIFO, skips no-op entries, and pops LIFO", () => {
  const base = normalizeStore({ nextSeq: 3, tasks: [{ id: "T-1", title: "One" }] });
  let stack = [];
  for (let index = 0; index < 12; index += 1) {
    const snapshot = cloneStoreSnapshot(base);
    snapshot.nextSeq += index;
    stack = pushUndoEntry(stack, { snapshot, kind: "change", id: String(index), at: index + 1 });
  }
  assert.equal(stack.length, MAX_UNDO_STEPS);
  assert.equal(stack[0].id, "2");
  assert.equal(stack[0].snapshot.nextSeq, 5);
  assert.equal(stack.at(-1).id, "11");

  const before = stack.slice();
  const skipped = pushUndoEntry(stack, { snapshot: base, nextSnapshot: cloneStoreSnapshot(base) });
  assert.deepEqual(skipped, before);
  assert.notEqual(skipped, stack);

  const isolated = cloneStoreSnapshot(base);
  const withEntry = pushUndoEntry([], { snapshot: isolated });
  isolated.tasks[0].title = "Mutated later";
  assert.equal(withEntry[0].snapshot.tasks[0].title, "One");
  assert.equal(withEntry[0].kind, "change");
  assert.equal(withEntry[0].id, "");
  assert.equal(withEntry[0].count, 0);
  assert.equal(withEntry[0].diff, null);

  const popped = popUndoEntry(stack);
  assert.equal(popped.entry.id, "11");
  assert.equal(popped.stack.at(-1).id, "10");
  assert.equal(popped.stack.length, 9);
  assert.deepEqual(popUndoEntry([]), { entry: null, stack: [] });
  assert.deepEqual(popUndoEntry(null), { entry: null, stack: [] });
});

test("sanitizeDependencies deterministically breaks direct and transitive cycles", () => {
  const direct = [
    { id: "T-1", dependsOn: ["T-2"] },
    { id: "T-2", dependsOn: ["T-1"] },
  ];
  assert.equal(sanitizeDependencies(direct), direct);
  assert.deepEqual(direct.map((t) => t.dependsOn), [["T-2"], []]);

  const transitive = [
    { id: "T-1", dependsOn: ["T-2"] },
    { id: "T-2", dependsOn: ["T-3"] },
    { id: "T-3", dependsOn: ["T-1"] },
  ];
  sanitizeDependencies(transitive);
  assert.deepEqual(transitive.map((t) => t.dependsOn), [["T-2"], ["T-3"], []]);
});

test("sanitizeDependencies strips self, dangling, and duplicate edges while preserving a DAG", () => {
  const tasks = [
    { id: "T-1", dependsOn: ["T-1", "T-404", "T-2", "T-2"] },
    { id: "T-2", dependsOn: [] },
    { id: "T-3", dependsOn: ["T-1", "T-2"] },
  ];
  sanitizeDependencies(tasks);
  assert.deepEqual(tasks.map((t) => t.dependsOn), [["T-2"], [], ["T-1", "T-2"]]);
});

test("normalizeStore sanitizes every loaded task dependency list", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "One", dependsOn: ["T-2", "T-1", "missing"] },
      { id: "T-2", title: "Two", dependsOn: ["T-1"] },
      { id: "T-3", title: "Three", dependsOn: ["T-2"] },
    ],
  });
  assert.deepEqual(store.tasks.map((t) => t.dependsOn), [["T-2"], [], ["T-2"]]);
});

test("normalizeStore trims whitespace around dependsOn ids before dedupe and self-filter", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "One", dependsOn: [" T-3 "] },
      { id: "T-2", title: "Two", dependsOn: [" T-1 ", "T-1", " T-2 ", "  ", "T-1  "] },
      { id: "T-3", title: "Three", dependsOn: [] },
    ],
  });
  assert.deepEqual(store.tasks.map((t) => t.dependsOn), [["T-3"], ["T-1"], []]);
});

test("normalizeStore floors fractional nextSeq and rejects non-finite or out-of-range values", () => {
  assert.equal(normalizeStore({ nextSeq: 5.7, tasks: [] }).nextSeq, 5);
  assert.equal(normalizeStore({ nextSeq: 5.7, tasks: [{ id: "T-5", title: "Five" }] }).nextSeq, 6);
  assert.equal(normalizeStore({ nextSeq: Infinity, tasks: [{ id: "T-3", title: "Three" }] }).nextSeq, 4);
  assert.equal(normalizeStore({ nextSeq: NaN, tasks: [{ id: "T-3", title: "Three" }] }).nextSeq, 4);
  assert.equal(normalizeStore({ nextSeq: -3, tasks: [{ id: "T-2", title: "Two" }] }).nextSeq, 3);
  assert.equal(normalizeStore({ nextSeq: 1.9, tasks: [] }).nextSeq, 1);
});

test("wouldCycle allows dependencies on new tasks and blocks direct/transitive cycles", () => {
  const tasks = [
    { id: "T-1", dependsOn: [] },
    { id: "T-2", dependsOn: ["T-1"] },
    { id: "T-3", dependsOn: ["T-2"] },
  ];
  assert.equal(wouldCycle(tasks, null, "T-1"), false);
  assert.equal(wouldCycle(tasks, "T-1", "T-1"), true);
  assert.equal(wouldCycle(tasks, "T-1", "T-3"), true);
  assert.equal(wouldCycle(tasks, "T-3", "T-1"), false);
});

test("fingerprintText is deterministic FNV-1a and detects single-character edits", () => {
  const original = '{"tasks":[{"title":"a"}]}';
  const edited = '{"tasks":[{"title":"b"}]}';
  assert.equal(fingerprintText(original), fingerprintText(original));
  assert.match(fingerprintText(original), /^\d+:[0-9a-f]{8}$/);
  assert.notEqual(fingerprintText(original), fingerprintText(edited));
  assert.equal(fingerprintText("abc"), "3:1a47e90b");
  assert.equal(fingerprintText(""), "0:811c9dc5");
});

test("summarizeStoreDiff counts added, removed, updated, and reordered tasks", () => {
  const base = { id: "T-1", title: "One", description: "Notes", column: "todo", priority: "medium", role: "shell", spaceId: "", dependsOn: [] };
  const prevStore = { tasks: [base, { ...base, id: "T-2", title: "Two" }] };
  const nextStore = { tasks: [{ ...base, title: "One revised" }, { ...base, id: "T-3", title: "Three" }] };
  assert.deepEqual(summarizeStoreDiff(prevStore, nextStore), { added: 1, removed: 1, updated: 1, reordered: false });
  assert.deepEqual(summarizeStoreDiff(prevStore, prevStore), { added: 0, removed: 0, updated: 0, reordered: false });
  assert.deepEqual(summarizeStoreDiff(null, null), { added: 0, removed: 0, updated: 0, reordered: false });
  const reorderedStore = { tasks: [{ ...base, id: "T-2", title: "Two" }, base] };
  assert.deepEqual(summarizeStoreDiff(prevStore, reorderedStore), { added: 0, removed: 0, updated: 0, reordered: true });
});

test("summarizeStoreDiff tracks the complete visible task contract", () => {
  const base = { id: "T-1", title: "One", description: "Notes", column: "todo", priority: "medium", role: "shell", spaceId: "", dependsOn: [] };
  const changes = [
    ["title", "Changed"],
    ["description", "Changed"],
    ["column", "done"],
    ["priority", "high"],
    ["role", "claude"],
    ["spaceId", "space-1"],
    ["dependsOn", ["T-2"]],
  ];
  for (const [field, value] of changes) {
    assert.deepEqual(
      summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, [field]: value }] }),
      { added: 0, removed: 0, updated: 1, reordered: false },
      field,
    );
  }
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, tabName: "Live", runCount: 4, updatedAt: 99 }] }),
    { added: 0, removed: 0, updated: 0, reordered: false },
  );
});

test("moveOrReorderTask blocks unmet dependencies from entering in_progress", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "First", column: "todo" },
      { id: "T-2", title: "Second", column: "todo", dependsOn: ["T-1"] },
    ],
  });
  const blocked = moveOrReorderTask(store, "T-2", "in_progress");
  assert.equal(blocked.changed, false);
  assert.deepEqual(blocked.blocked, ["T-1"]);
  assert.equal(store.tasks.find((t) => t.id === "T-2").column, "todo");

  moveOrReorderTask(store, "T-1", "done");
  const ok = moveOrReorderTask(store, "T-2", "in_progress");
  assert.equal(ok.changed, true);
  assert.deepEqual(ok.blocked, []);
  assert.equal(store.tasks.find((t) => t.id === "T-2").column, "in_progress");
});

test("moveOrReorderTask supports same-column reordering", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "A", column: "todo" },
      { id: "T-2", title: "B", column: "todo" },
      { id: "T-3", title: "C", column: "todo" },
    ],
  });
  const res = moveOrReorderTask(store, "T-3", "todo", "T-1");
  assert.equal(res.changed, true);
  assert.deepEqual(
    store.tasks.map((t) => t.id),
    ["T-3", "T-1", "T-2"],
  );
});

test("filterTasks combines search, priority, and space scope", () => {
  const tasks = normalizeStore({
    tasks: [
      { id: "T-1", title: "Fix auth token", priority: "high", spaceId: "sp1", description: "rotation bug" },
      { id: "T-2", title: "Polish docs", priority: "low", spaceId: "sp2", description: "readme" },
    ],
  }).tasks;
  assert.equal(filterTasks(tasks, { query: "rotation" }).length, 1);
  assert.equal(filterTasks(tasks, { scope: "space", activeSpaceId: "sp2" }).length, 1);
  assert.equal(filterTasks(tasks, { priority: "high", query: "docs" }).length, 0);
});

test("archiveDoneTasks moves completed tasks into bounded archive", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "Shipped", column: "done" },
      { id: "T-2", title: "Open", column: "todo" },
    ],
  });
  const moved = archiveDoneTasks(store);
  assert.equal(moved, 1);
  assert.equal(store.tasks.length, 1);
  assert.equal(store.archived.length, 1);
  assert.equal(store.archived[0].id, "T-1");
});

test("formatElapsedAge rejects invalid timestamps and buckets ages", () => {
  const now = 1_700_000_000_000;
  assert.equal(formatElapsedAge(null, now), "");
  assert.equal(formatElapsedAge(undefined, now), "");
  assert.equal(formatElapsedAge("123", now), "");
  assert.equal(formatElapsedAge(NaN, now), "");
  assert.equal(formatElapsedAge(Infinity, now), "");
  assert.equal(formatElapsedAge(0, now), "");
  assert.equal(formatElapsedAge(-5, now), "");
  assert.equal(formatElapsedAge(now + 1, now), "");

  assert.equal(formatElapsedAge(now, now), "<1m");
  assert.equal(formatElapsedAge(now - 59_000, now), "<1m");
  assert.equal(formatElapsedAge(now - 60_000, now), "1m");
  assert.equal(formatElapsedAge(now - 4 * 60_000, now), "4m");
  assert.equal(formatElapsedAge(now - 59 * 60_000 - 59_000, now), "59m");
  assert.equal(formatElapsedAge(now - 2 * 3_600_000, now), "2h");
  assert.equal(formatElapsedAge(now - 23 * 3_600_000, now), "23h");
  assert.equal(formatElapsedAge(now - 3 * 86_400_000, now), "3d");
});

test("resolveLiveElapsedSince picks the right timestamp per live status", () => {
  assert.equal(resolveLiveElapsedSince(null), null);
  assert.equal(resolveLiveElapsedSince({}), null);
  assert.equal(resolveLiveElapsedSince({ status: "idle", changedAt: 5 }), null);
  assert.equal(resolveLiveElapsedSince({ status: "working", workingSince: 10, changedAt: 5 }), 10);
  assert.equal(resolveLiveElapsedSince({ status: "working", changedAt: 5 }), 5);
  assert.equal(resolveLiveElapsedSince({ status: "working" }), null);
  assert.equal(resolveLiveElapsedSince({ status: "blocked", workingSince: 10, changedAt: 5 }), 5);
  assert.equal(resolveLiveElapsedSince({ status: "done", changedAt: 7 }), 7);
  assert.equal(resolveLiveElapsedSince({ status: "blocked" }), null);
  assert.equal(resolveLiveElapsedSince({ status: "working", workingSince: 10 }, true), null);
  assert.equal(resolveLiveElapsedSince({ status: "blocked", changedAt: 5 }, true), null);
});

test("resolveLiveElapsedSince prefers exact AgentInfo.since and rejects invalid values", () => {
  assert.equal(resolveLiveElapsedSince({ status: "working", since: 42, workingSince: 10, changedAt: 5 }), 42);
  assert.equal(resolveLiveElapsedSince({ status: "blocked", since: 42, changedAt: 5 }), 42);
  assert.equal(resolveLiveElapsedSince({ status: "done", since: 42, changedAt: 5 }), 42);
  for (const since of [null, undefined, 0, -1, NaN, Infinity, "42"]) {
    assert.equal(resolveLiveElapsedSince({ status: "working", since, workingSince: 10, changedAt: 5 }), 10);
  }
  assert.equal(resolveLiveElapsedSince({ status: "working", since: 42, workingSince: 10 }, true), null);
  assert.equal(resolveLiveElapsedSince({ since: 42 }), null);
});

test("normalizeAiPlanMode accepts every planner mode and defaults safely", () => {
  assert.deepEqual(AI_PLAN_MODES, ["plan", "organize", "repo"]);
  for (const mode of AI_PLAN_MODES) assert.equal(normalizeAiPlanMode(mode), mode);
  for (const raw of [undefined, null, "", "PLAN", "unknown", 42]) {
    assert.equal(normalizeAiPlanMode(raw), "plan");
  }
});

test("buildAiPlannerPrompt embeds mode objectives, workspace, instructions, and executors", () => {
  const storeFilePath = "/home/user/.config/herdr-app/kanban-tasks.json";
  const instruction = "  Keep this exact instruction.\nDo not trim it.  ";
  const prompts = Object.fromEntries(
    AI_PLAN_MODES.map((mode) => [
      mode,
      buildAiPlannerPrompt({
        mode,
        instruction,
        storeFilePath,
        activeSpace: { id: "space-1", name: "Herdr", folder: "/work/herdr" },
        executors: [{ key: "claude", name: "Claude" }, { key: "codex", name: "Codex" }],
        taskCount: 17,
      }),
    ]),
  );

  assert.match(prompts.plan, /Decompose the user's goal or notes/);
  assert.match(prompts.organize, /Review the existing board \(17 tasks\)/);
  assert.match(prompts.repo, /Inspect the current project workspace/);
  assert.match(prompts.repo, /git status/);
  for (const mode of AI_PLAN_MODES) {
    const prompt = prompts[mode];
    assert.ok(prompt.includes(`Mode: ${mode}`));
    assert.ok(prompt.includes(storeFilePath));
    assert.ok(prompt.includes(instruction));
    assert.ok(prompt.includes('name "Herdr"'));
    assert.ok(prompt.includes('folder "/work/herdr"'));
    assert.ok(prompt.includes("- claude (Claude)"));
    assert.ok(prompt.includes("- codex (Codex)"));
    assert.ok(prompt.includes("- shell (plain interactive terminal)"));
  }
  assert.ok(buildAiPlannerPrompt({ mode: "organize", storeFilePath }).includes("(none — work from the mode objective alone)"));
});

test("buildAiPlannerPrompt specifies the v2 schema and all safety rules", () => {
  const storeFilePath = "/tmp/kanban-tasks.json";
  const prompt = buildAiPlannerPrompt({ mode: "plan", storeFilePath, executors: [{ key: "claude" }] });
  assert.ok(prompt.includes('{ "version": 2, "nextSeq": <number>, "tasks": [ <task>, ... ], "archived": [ <task>, ... ] }'));
  for (const field of ["id", "title", "description", "column", "priority", "role", "spaceId", "spaceName", "folder", "dependsOn", "tabName", "runCount", "createdAt", "updatedAt"]) {
    assert.ok(prompt.includes(field), field);
  }
  assert.ok(prompt.includes("todo | in_progress | in_review | done"));
  assert.ok(prompt.includes("high | medium | low"));
  assert.ok(prompt.includes(`Read ${storeFilePath} first`));
  assert.ok(prompt.includes('Preserve "version": 2 and "archived"'));
  assert.ok(prompt.includes("id, tabName, runCount and createdAt unchanged"));
  assert.ok(prompt.includes('"nextSeq" strictly greater than the highest "T-N"'));
  assert.ok(prompt.includes("Never create cycles or dangling references"));
  assert.ok(prompt.includes("Write valid UTF-8 JSON"));
  assert.ok(prompt.includes("brief summary of what changed"));
});

test("hasExceededDragDeadzone rejects invalid points and starts dragging at five pixels", () => {
  assert.equal(hasExceededDragDeadzone(null, { x: 10, y: 10 }), false);
  assert.equal(hasExceededDragDeadzone({ x: 0, y: 0 }, undefined), false);
  assert.equal(hasExceededDragDeadzone({ x: NaN, y: 0 }, { x: 10, y: 10 }), false);
  assert.equal(hasExceededDragDeadzone({ x: 0, y: 0 }, { x: Infinity, y: 10 }), false);
  assert.equal(hasExceededDragDeadzone({ x: 0, y: 0 }, { x: 3, y: 3 }), false);
  assert.equal(hasExceededDragDeadzone({ x: 0, y: 0 }, { x: 3, y: 4 }), true);
  assert.equal(hasExceededDragDeadzone({ x: 10, y: 10 }, { x: 2, y: 2 }), true);
});

test("duplicateTaskInStore inserts a clean Todo copy and preserves task content", () => {
  const store = normalizeStore({
    nextSeq: 8,
    tasks: [{
      id: "T-3",
      title: "Inspect parser",
      description: "Check nested dependencies",
      column: "in_review",
      priority: "high",
      role: "claude",
      spaceId: "space-1",
      spaceName: "Herdr",
      folder: "/work/herdr",
      dependsOn: ["T-2"],
      tabName: "T-3 Inspect parser",
      runCount: 4,
      createdAt: 10,
      updatedAt: 20,
    }, { id: "T-2", title: "Dependency" }],
  });
  const source = store.tasks.find((task) => task.id === "T-3");
  const copy = duplicateTaskInStore(store, "T-3", 1234);
  assert.equal(store.nextSeq, 9);
  assert.equal(store.tasks[0], copy);
  assert.equal(copy.id, "T-8");
  assert.equal(copy.column, "todo");
  assert.equal(copy.tabName, "");
  assert.equal(copy.runCount, 0);
  assert.equal(copy.createdAt, 1234);
  assert.equal(copy.updatedAt, 1234);
  assert.equal(copy.title, source.title);
  assert.equal(copy.description, source.description);
  assert.equal(copy.priority, source.priority);
  assert.equal(copy.role, source.role);
  assert.equal(copy.spaceId, source.spaceId);
  assert.equal(copy.spaceName, source.spaceName);
  assert.equal(copy.folder, source.folder);
  assert.deepEqual(copy.dependsOn, ["T-2"]);
  assert.notEqual(copy.dependsOn, source.dependsOn);
  assert.equal(duplicateTaskInStore(store, "T-404"), null);
  assert.equal(store.nextSeq, 9);
});

test("extractTerminalTailLines reconstructs wrapped rows and returns a clean bounded tail", () => {
  assert.equal(extractTerminalTailLines(null), null);
  assert.equal(extractTerminalTailLines({}), null);
  assert.deepEqual(extractTerminalTailLines({ total: 0, rows: [] }), []);
  const rowsResult = {
    total: 8,
    rows: [
      { cells: [{ text: "first" }], wrapped: false },
      { cells: [{ text: "wrap" }, { text: "ped" }], wrapped: true },
      { cells: [{ text: " line   " }], wrapped: false },
      { cells: [{ text: "   " }], wrapped: false },
      { cells: [{ text: "third" }], wrapped: false },
      { cells: [{ text: "fourth" }], wrapped: false },
    ],
  };
  assert.deepEqual(extractTerminalTailLines(rowsResult, 2), ["third", "fourth"]);
  assert.deepEqual(extractTerminalTailLines(rowsResult), ["first", "wrapped line", "third", "fourth"]);
  assert.deepEqual(extractTerminalTailLines({ rows: [{ cells: [{ text: "x".repeat(240) }] }] }), ["x".repeat(200)]);
});

test("findUnblockedDependents returns direct dependents without the source task", () => {
  const tasks = [
    { id: "T-1", dependsOn: ["T-1"] },
    { id: "T-2", dependsOn: ["T-1"] },
    { id: "T-3", dependsOn: ["T-2"] },
    { id: "T-4", dependsOn: ["T-1", "T-3"] },
  ];
  assert.deepEqual(findUnblockedDependents(tasks, "T-1").map((task) => task.id), ["T-2", "T-4"]);
  assert.deepEqual(findUnblockedDependents(tasks, "T-404"), []);
});

test("pickDefaultReviewer prefers another installed agent and handles fallback cases", () => {
  const executors = [
    { key: "claude", installed: true },
    { key: "codex", installed: true },
    { key: "shell", installed: true },
    { key: "offline", installed: false },
  ];
  assert.equal(pickDefaultReviewer(executors, "claude").key, "codex");
  assert.equal(pickDefaultReviewer(executors, "gemini").key, "claude");
  assert.equal(pickDefaultReviewer([executors[0], executors[2]], "claude").key, "claude");
  assert.equal(pickDefaultReviewer([executors[2], executors[3]], "claude"), null);
  assert.equal(pickDefaultReviewer([], "claude"), null);
});

test("buildReviewTabName and buildReviewerPrompt produce a linked structured review request", () => {
  const task = {
    id: "T-12",
    title: "  Audit   permission guardrails with extra detail  ",
    description: "Check authorization boundaries.",
  };
  const tabName = buildReviewTabName(task);
  assert.equal(tabName, "T-12 [Review] Audit permission guard");
  assert.ok(tabName.startsWith("T-12 "));
  const prompt = buildReviewerPrompt(task, "Focus on symlink handling.");
  assert.ok(prompt.includes("T-12"));
  assert.ok(prompt.includes(task.title));
  assert.ok(prompt.includes(task.description));
  assert.ok(prompt.includes("Focus on symlink handling."));
  assert.match(prompt, /uncommitted and branch changes/i);
  assert.match(prompt, /edge cases.*tests/i);
  assert.match(prompt, /concise, actionable findings/i);
  assert.ok(buildReviewerPrompt({ ...task, description: "" }).includes("(none provided)"));
});

test("buildTabName and buildReviewTabName slice by grapheme without splitting surrogate pairs or emoji clusters", () => {
  const loneSurrogate = /[\uD800-\uDFFF]/u;
  const family = "\u{1F469}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}";
  const emojiTitle = `${"a".repeat(26)}🦊${"b".repeat(4)}`;
  const tab = buildTabName({ id: "T-1", title: emojiTitle });
  assert.equal(tab, `T-1 ${"a".repeat(26)}🦊b`);
  assert.equal(loneSurrogate.test(tab), false);

  const titleBoundary = `${"a".repeat(27)}\u{1F680}\u{1F680}`;
  const boundaryTab = buildTabName({ id: "T-2", title: titleBoundary });
  assert.equal(boundaryTab, `T-2 ${"a".repeat(27)}\u{1F680}`);
  assert.equal(loneSurrogate.test(boundaryTab), false);

  const zwjTitle = `${"x".repeat(20)}${"y".repeat(2)}${family}tail`;
  const review = buildReviewTabName({ id: "T-3", title: zwjTitle });
  assert.equal(review, `T-3 [Review] ${"x".repeat(20)}yy`);
  assert.equal(loneSurrogate.test(review), false);

  const emojiReview = buildReviewTabName({ id: "T-4", title: `${"z".repeat(21)}${family}tail` });
  assert.equal(emojiReview, `T-4 [Review] ${"z".repeat(21)}${family}`);
  assert.equal(loneSurrogate.test(emojiReview), false);

  assert.equal(buildTabName({ id: "T-5", title: "权限审查任务标题测试" }), "T-5 权限审查任务标题测试");
  assert.equal(buildTabName({ id: "T-6", title: "short title" }), "T-6 short title");
  assert.equal(buildReviewTabName({ id: "T-7", title: "short title" }), "T-7 [Review] short title");
});

test("buildWorktreeBranchName slugs ASCII, handles Unicode fallback, and caps length", () => {
  assert.equal(buildWorktreeBranchName({ id: "T-3", title: "Audit Permission Guardrails" }), "task/t-3-audit-permission-guardrails");
  assert.equal(buildWorktreeBranchName({ id: "T-4", title: "Fix API: retries & backoff!" }), "task/t-4-fix-api-retries-backoff");
  assert.equal(buildWorktreeBranchName({ id: "T-5", title: "权限审查" }), "task/t-5");
  const long = buildWorktreeBranchName({ id: "T-6", title: "a very long task title ".repeat(8) });
  assert.equal(long.length, 48);
  assert.equal(long.endsWith("-"), false);
});

test("archive helpers filter, restore with clean dependencies, and remove tasks", () => {
  const data = normalizeStore({
    tasks: [{ id: "T-1", title: "Active", column: "done" }],
    archived: [
      { id: "T-2", title: "Rotate credentials", description: "Production token", spaceName: "Core", role: "claude", column: "done", tabName: "T-2 old", dependsOn: ["T-1", "T-404"] },
      { id: "T-3", title: "Docs", description: "中文说明", spaceName: "Docs", role: "shell", column: "done" },
    ],
  });
  assert.deepEqual(filterArchivedTasks(data.archived, "PRODUCTION").map((task) => task.id), ["T-2"]);
  assert.deepEqual(filterArchivedTasks(data.archived, "core").map((task) => task.id), ["T-2"]);
  assert.deepEqual(filterArchivedTasks(data.archived, "中文").map((task) => task.id), ["T-3"]);
  assert.equal(filterArchivedTasks(data.archived).length, 2);
  const restored = restoreArchivedTask(data, "T-2", 1234);
  assert.equal(restored.id, "T-2");
  assert.equal(restored.column, "todo");
  assert.equal(restored.tabName, "");
  assert.equal(restored.updatedAt, 1234);
  assert.deepEqual(restored.dependsOn, ["T-1"]);
  assert.equal(data.tasks[0], restored);
  assert.deepEqual(data.archived.map((task) => task.id), ["T-3"]);
  assert.equal(restoreArchivedTask(data, "T-404"), null);
  assert.equal(removeArchivedTask(data, "T-3"), true);
  assert.equal(removeArchivedTask(data, "T-3"), false);
  assert.equal(data.archived.length, 0);
});

test("buildStarterTasks localizes four useful columns with a valid DAG", () => {
  const executors = [{ key: "claude", installed: true }, { key: "codex", installed: true }, { key: "shell", installed: true }];
  const space = { id: "space-1", name: "Herdr" };
  for (const lang of ["en", "zh"]) {
    const tasks = buildStarterTasks({ lang, space, folder: "/work/herdr", executors, now: 100 });
    assert.equal(tasks.length, 4);
    assert.deepEqual(tasks.map((task) => task.column), ["in_progress", "todo", "in_review", "done"]);
    assert.deepEqual(tasks.map((task) => task.id), ["T-1", "T-2", "T-3", "T-4"]);
    assert.deepEqual(tasks[1].dependsOn, ["T-1"]);
    assert.ok(tasks.every((task) => task.description.includes("\n")));
    assert.ok(tasks.every((task) => task.spaceId === "space-1" && task.folder === "/work/herdr"));
    assert.equal(tasks[0].role, "claude");
    assert.equal(tasks[1].role, "codex");
    assert.equal(lang === "zh" ? tasks[0].title.includes("项目") : tasks[0].title.includes("project"), true);
  }
  assert.ok(buildStarterTasks().every((task) => task.role === "shell" && task.starter === true));
});

test("shouldShowWelcomeCard shows only once on a truly fresh empty board", () => {
  const fresh = { version: 2, nextSeq: 1, tasks: [], archived: [] };
  assert.equal(shouldShowWelcomeCard({ store: fresh, welcomeSeen: false, query: "" }), true);
  assert.equal(shouldShowWelcomeCard({ store: fresh, welcomeSeen: true, query: "" }), false);
  assert.equal(shouldShowWelcomeCard({ store: fresh, welcomeSeen: false, query: "auth" }), false);
  assert.equal(shouldShowWelcomeCard({ store: { ...fresh, nextSeq: 5 }, welcomeSeen: false }), false);
  assert.equal(shouldShowWelcomeCard({ store: { ...fresh, tasks: [{ id: "T-1" }] }, welcomeSeen: false }), false);
  assert.equal(shouldShowWelcomeCard({ store: { ...fresh, archived: [{ id: "T-1" }] }, welcomeSeen: false }), false);
});

test("clearStarterTasks removes only untouched starter items and strips dangling dependsOn", () => {
  const starter = buildStarterTasks({ lang: "en", now: 10 });
  const data = normalizeStore({
    version: 2,
    nextSeq: 6,
    tasks: [
      ...starter,
      { id: "T-5", title: "Real task", column: "todo", dependsOn: ["T-1", "T-2"] },
    ],
    archived: [],
  });
  // Promote T-2 to a real task as saveEditor does when edited
  delete data.tasks[1].starter;
  const res = clearStarterTasks(data);
  assert.equal(res.count, 3);
  assert.deepEqual(res.removed.map((t) => t.id), ["T-1", "T-3", "T-4"]);
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2", "T-5"]);
  assert.deepEqual(data.tasks[0].dependsOn, []);
  assert.deepEqual(data.tasks[1].dependsOn, ["T-2"]);
  assert.equal(clearStarterTasks(data).count, 0);
});

test("appendDroppedPathsToPrompt makes clean relative references and deduplicates paths", () => {
  const result = appendDroppedPathsToPrompt(
    "Investigate parser behavior",
    ["C:\\work\\herdr\\src\\store.js", "c:/work/herdr/src/store.js", "/tmp/external file.txt", "C:\\work\\herdr\\src\\store.js"],
    "C:\\work\\herdr",
  );
  assert.equal(result.addedCount, 2);
  assert.equal(result.text, "Investigate parser behavior\n\nFiles:\n- `src/store.js`\n- `/tmp/external file.txt`");
  const appended = appendDroppedPathsToPrompt(result.text, ["C:/work/herdr/src/main.js"], "c:/work/herdr");
  assert.equal(appended.addedCount, 1);
  assert.ok(appended.text.endsWith("\n- `src/main.js`"));
  assert.equal(appended.text.match(/Files:/g).length, 1);
  assert.deepEqual(appendDroppedPathsToPrompt(result.text, ["C:/work/herdr/src/store.js"], "C:/work/herdr"), { text: result.text, addedCount: 0 });
  const overlap = appendDroppedPathsToPrompt(
    "Fix restore.js bug\n\nFiles:\n- `domain.js`",
    ["C:/work/herdr/store.js", "C:/work/herdr/main.js"],
    "C:/work/herdr",
  );
  assert.equal(overlap.addedCount, 2);
  assert.ok(overlap.text.endsWith("- `store.js`\n- `main.js`"));
  const mixedCase = appendDroppedPathsToPrompt("", ["C:\\work\\herdr\\README.md"], "C:/work/herdr");
  assert.deepEqual(appendDroppedPathsToPrompt(mixedCase.text, ["c:/WORK/herdr/readme.md"], "C:/work/herdr"), {
    text: mixedCase.text,
    addedCount: 0,
  });
  const absoluteWindows = "Files:\n- `C:/Users/Dev/README.md`";
  assert.deepEqual(appendDroppedPathsToPrompt(absoluteWindows, ["c:\\users\\dev\\readme.md"]), {
    text: absoluteWindows,
    addedCount: 0,
  });
  const posix = appendDroppedPathsToPrompt("", ["/Work/project/a.js", "/work/project/b.js"], "/work/project");
  assert.equal(posix.text, "Files:\n- `/Work/project/a.js`\n- `b.js`");
  const driveRoot = appendDroppedPathsToPrompt("Files:\n- `repo/A.ts`", ["c:\\repo\\a.ts", "c:\\repo\\b.ts", "C:\\"], "C:\\");
  assert.equal(driveRoot.addedCount, 1);
  assert.equal(driveRoot.text, "Files:\n- `repo/A.ts`\n- `repo/b.ts`");
});

test("summarizeBoardActivity counts only actionable live statuses outside Done", () => {
  const tasks = [
    { id: "T-1", column: "todo" },
    { id: "T-2", column: "in_progress" },
    { id: "T-3", column: "in_review" },
    { id: "T-4", column: "in_progress" },
    { id: "T-5", column: "done" },
    { id: "T-6", column: "todo" },
    { id: "T-7", column: "done" },
  ];
  const live = new Map([
    ["T-1", { status: "working" }],
    ["T-2", { status: "blocked" }],
    ["T-3", { status: "done" }],
    ["T-4", { status: "idle" }],
    ["T-5", { status: "blocked" }],
    ["T-6", { status: "working" }],
    ["T-7", { status: "done" }],
  ]);
  assert.deepEqual(summarizeBoardActivity(tasks, live), { working: 2, blocked: 1, turnDone: 1 });
  assert.deepEqual(summarizeBoardActivity([], live), { working: 0, blocked: 0, turnDone: 0 });
});

test("formatWindowTitle localizes activity and orders statuses by urgency", () => {
  assert.equal(formatWindowTitle({ working: 0, blocked: 0, turnDone: 0 }, "en"), "Herdr Kanban");
  assert.equal(formatWindowTitle({}, "zh"), "Herdr Kanban");
  assert.equal(formatWindowTitle({ blocked: 2 }, "en"), "Herdr Kanban · 2 needs you");
  assert.equal(formatWindowTitle({ working: 1 }, "zh"), "Herdr Kanban · 1 执行中");
  assert.equal(formatWindowTitle({ turnDone: 3 }, "en"), "Herdr Kanban · 3 turn done");
  assert.equal(
    formatWindowTitle({ working: 4, blocked: 2, turnDone: 1 }, "en"),
    "Herdr Kanban · 2 needs you · 4 working · 1 turn done",
  );
  assert.equal(
    formatWindowTitle({ working: 4, blocked: 2, turnDone: 1 }, "zh"),
    "Herdr Kanban · 2 待确认 · 4 执行中 · 1 回合结束",
  );
  assert.equal(formatWindowTitle({ blocked: 1 }, "fr"), "Herdr Kanban · 1 needs you");
});

test("normalizeWorkspaceMode passes valid modes and defaults to split", () => {
  assert.deepEqual(WORKSPACE_MODES, ["board", "split", "terminal"]);
  assert.equal(normalizeWorkspaceMode("board"), "board");
  assert.equal(normalizeWorkspaceMode("split"), "split");
  assert.equal(normalizeWorkspaceMode("terminal"), "terminal");
  assert.equal(normalizeWorkspaceMode("grid"), "split");
  assert.equal(normalizeWorkspaceMode(undefined), "split");
  assert.equal(normalizeWorkspaceMode(null), "split");
  assert.equal(normalizeWorkspaceMode(42), "split");
});

test("normalizeDensity passes compact and defaults to comfortable", () => {
  assert.equal(normalizeDensity("compact"), "compact");
  assert.equal(normalizeDensity("comfortable"), "comfortable");
  assert.equal(normalizeDensity("cozy"), "comfortable");
  assert.equal(normalizeDensity(undefined), "comfortable");
  assert.equal(normalizeDensity(null), "comfortable");
});

test("normalizeMotionMode only enables reduced motion explicitly", () => {
  assert.equal(normalizeMotionMode("reduced"), "reduced");
  for (const raw of ["smooth", "invalid", undefined, null, "REDUCED", 42]) {
    assert.equal(normalizeMotionMode(raw), "smooth");
  }
});

test("computeSegmentedThumbGeometry measures every deterministic segment and gap", () => {
  const widths = [36, 52, 28];
  assert.deepEqual(computeSegmentedThumbGeometry(widths, 0), { left: 0, width: 36 });
  assert.deepEqual(computeSegmentedThumbGeometry(widths, 1), { left: 38, width: 52 });
  assert.deepEqual(computeSegmentedThumbGeometry(widths, 2), { left: 92, width: 28 });
  assert.deepEqual(computeSegmentedThumbGeometry(widths, 2, 4), { left: 96, width: 28 });
  for (const [segments, index] of [[[], 0], [widths, -1], [widths, 3], [widths, 1.5]]) {
    assert.deepEqual(computeSegmentedThumbGeometry(segments, index), { left: 0, width: 0 });
  }
});

test("normalizeHeaderWidth converts on_size_change window pixels to unscaled track width", () => {
  assert.equal(normalizeHeaderWidth(500, 1), 500);
  assert.equal(normalizeHeaderWidth(1000, 1.25), 800);
  assert.equal(normalizeHeaderWidth(500.5, 1), 501);
  assert.equal(normalizeHeaderWidth(500, 0), 500);
  assert.equal(normalizeHeaderWidth(500, NaN), 500);
  assert.equal(normalizeHeaderWidth(-20, 1.25), 0);
  assert.equal(normalizeHeaderWidth(undefined, 1.25), 0);
  assert.equal(computeCompletionProgress([{ column: "done" }], normalizeHeaderWidth(1000, 1.25)).fillWidth, 800);
});

test("computeCompletionProgress counts completion and clamps rounded fill widths", () => {
  assert.deepEqual(computeCompletionProgress([], 100), { total: 0, done: 0, ratio: 0, fillWidth: 0, allDone: false });
  const partial = [{ column: "done" }, { column: "todo" }, { column: "done" }, { column: "in_review" }];
  assert.deepEqual(computeCompletionProgress(partial, 101), { total: 4, done: 2, ratio: 0.5, fillWidth: 51, allDone: false });
  assert.deepEqual(computeCompletionProgress([{ column: "done" }, { column: "done" }], 99.6), {
    total: 2,
    done: 2,
    ratio: 1,
    fillWidth: 100,
    allDone: true,
  });
  assert.deepEqual(computeCompletionProgress(partial, 0), { total: 4, done: 2, ratio: 0.5, fillWidth: 0, allDone: false });
  assert.deepEqual(computeCompletionProgress(partial, -20), { total: 4, done: 2, ratio: 0.5, fillWidth: 0, allDone: false });
  assert.deepEqual(computeCompletionProgress([{ column: "done" }, { column: "todo" }, { column: "todo" }], 10.4), {
    total: 3,
    done: 1,
    ratio: 1 / 3,
    fillWidth: 3,
    allDone: false,
  });
});

test("resolveEffectiveDensity combines option defaults, local toggles, and legacy strings", () => {
  assert.equal(resolveEffectiveDensity(undefined), "comfortable");
  assert.equal(resolveEffectiveDensity(undefined, "compact"), "compact");
  assert.equal(resolveEffectiveDensity({ density: "compact", fromOption: "comfortable" }, "comfortable"), "compact");
  assert.equal(resolveEffectiveDensity({ density: "comfortable", fromOption: "comfortable" }, "comfortable"), "comfortable");
  assert.equal(resolveEffectiveDensity({ density: "comfortable", fromOption: "comfortable" }, "compact"), "compact");
  assert.equal(resolveEffectiveDensity({ density: "compact", fromOption: "compact" }, "comfortable"), "comfortable");
  assert.equal(resolveEffectiveDensity("compact"), "compact");
  assert.equal(resolveEffectiveDensity("comfortable"), "comfortable");
  assert.equal(resolveEffectiveDensity("comfortable", "compact"), "compact");
  assert.equal(resolveEffectiveDensity("compact", "compact"), "compact");
});

test("formatSpaceMark preserves graphemes and normalizes visible initials", () => {
  for (const useSegmenter of [true, false]) {
    assert.equal(formatSpaceMark("acme-api", useSegmenter), "A");
    assert.equal(formatSpaceMark("  éclair", useSegmenter), "É");
    assert.equal(formatSpaceMark("看板", useSegmenter), "看");
    assert.equal(formatSpaceMark("🚀 api", useSegmenter), "🚀");
    assert.equal(formatSpaceMark("👩‍💻 platform", useSegmenter), "👩‍💻");
    assert.equal(formatSpaceMark("🇺🇸 ops", useSegmenter), "🇺🇸");
    assert.equal(formatSpaceMark("   ", useSegmenter), "?");
    assert.equal(formatSpaceMark("", useSegmenter), "?");
    assert.equal(formatSpaceMark(null, useSegmenter), "?");
  }
});

test("computeProgramInkColors chooses readable dynamic ink and rejects malformed colors", () => {
  const base = { canvas: "canvas", custom: 7 };
  const bright = computeProgramInkColors(base, "#ffffff");
  assert.equal(bright.foreground, "#000000");
  assert.equal(bright.canvas, "canvas");
  assert.equal(bright.custom, 7);
  const dark = computeProgramInkColors(base, "#102030");
  assert.equal(dark.foreground, "#ffffff");
  for (const key of ["foreground", "muted", "dim", "hover", "raised", "accent", "working", "blocked", "done"]) {
    assert.match(bright[key], /^#[0-9a-f]{6}$/);
    assert.match(dark[key], /^#[0-9a-f]{6}$/);
  }
  assert.notEqual(bright.raised, bright.blocked);
  assert.notEqual(dark.raised, dark.blocked);
  assert.notEqual(bright.foreground, bright.muted);
  assert.notEqual(dark.foreground, dark.dim);
  for (const invalid of [null, undefined, "", "fff", "#fff", "#12345", "#1234567", "#gggggg", 123456]) {
    assert.equal(computeProgramInkColors(base, invalid), null);
  }
});

test("computeSpacePickerLayout anchors flush under trigger bounds and scales across zoom levels", () => {
  assert.equal(SPACE_PICKER_MAX_UNSCROLLED_ROWS, 6);
  assert.equal(SPACE_PICKER_ROW_HEIGHT, 32);
  assert.equal(SPACE_PICKER_ROW_GAP, 2);
  assert.equal(SPACE_PICKER_VIEWPORT_CHROME_OFFSET, 117);
  assert.equal(SPACE_PICKER_FIXED_CHROME_HEIGHT, 121);

  const fromBounds = computeSpacePickerLayout({
    spaceCount: 2,
    bounds: { x: 47, y: 15, width: 120, height: 35 },
    zoom: 1.25,
  });
  // Overlay left shifted by 8 * 1.25 = 10px so card left aligns flush with triggerLeft (47)
  assert.equal(fromBounds.at.x, 37);
  assert.equal(fromBounds.padLeft, 8);
  // Trigger bottom is 50; gapY(5) - padTop(2) = 3 * 1.25 = 3.75 -> 54
  assert.equal(fromBounds.at.y, 54);
  assert.equal(fromBounds.cardWidth, 272);
  assert.equal(fromBounds.cardHeight, 187);
  assert.equal(fromBounds.overlayWidth, 288);
  assert.equal(fromBounds.overlayHeight, 205);
  assert.equal(fromBounds.scrollable, false);

  const fallback = computeSpacePickerLayout({ spaceCount: 1, macInset: 14, zoom: 1 });
  assert.equal(fallback.at.x, 30);
  assert.equal(fallback.at.y, 43);
  assert.equal(fallback.cardHeight, 153);
  assert.equal(fallback.scrollable, false);

  const macFallback = computeSpacePickerLayout({ spaceCount: 10, macInset: 80, zoom: 1 });
  assert.equal(macFallback.at.x, 96);
  // Capped at 6 visible rows with a 16px seventh-row peek so large space lists scroll cleanly
  assert.equal(macFallback.cardHeight, 339);
  assert.equal(macFallback.scrollable, true);

  const atThreshold = computeSpacePickerLayout({ spaceCount: 6 });
  assert.equal(atThreshold.scrollable, false);
  assert.equal(atThreshold.cardHeight, 121 + 6 * 32 + 5 * 2);
  const pastThreshold = computeSpacePickerLayout({ spaceCount: 7 });
  assert.equal(pastThreshold.scrollable, true);
  assert.equal(pastThreshold.cardHeight, 339);

  const nearLeftEdge = computeSpacePickerLayout({
    spaceCount: 1,
    bounds: { x: 3, y: 12, width: 90, height: 28 },
    zoom: 1,
  });
  assert.equal(nearLeftEdge.at.x, 0);
  assert.equal(nearLeftEdge.padLeft, 3);
});

test("buildNewMenuChoices filters shell, keeps installed agents, and caps uninstalled preview", () => {
  const executors = [
    { key: "shell", name: "Shell", installed: true, run: ["pwsh"] },
    { key: "claude", name: "Claude Code", installed: true, run: ["claude"] },
    { key: "codex", name: "Codex", installed: true, run: ["codex"] },
    { key: "aider", name: "Aider", installed: false, run: ["aider"] },
    { key: "kiro", name: "Kiro", installed: false, run: ["kiro"] },
    { key: "goose", name: "Goose", installed: false, run: ["goose"] },
  ];
  const normal = buildNewMenuChoices(executors, false);
  assert.deepEqual(normal.installed.map((a) => a.key), ["claude", "codex"]);
  assert.deepEqual(normal.choices.map((a) => a.key), ["claude", "codex", "aider", "kiro"]);

  const failed = buildNewMenuChoices(executors, true);
  assert.deepEqual(failed.installed.map((a) => a.key), ["claude", "codex"]);
  assert.deepEqual(failed.choices.map((a) => a.key), ["claude", "codex"]);

  assert.deepEqual(buildNewMenuChoices(null), { installed: [], choices: [] });
});

test("formatHerdrShortcut formats Herdr keybindings for Windows/Linux and macOS", () => {
  assert.equal(formatHerdrShortcut("secondary-shift-t", false), "Ctrl ⇧ T");
  assert.equal(formatHerdrShortcut("secondary-shift-t", true), "⇧⌘T");
  assert.equal(formatHerdrShortcut("secondary-shift-n", false), "Ctrl ⇧ N");
  assert.equal(formatHerdrShortcut("secondary-shift-n", true), "⇧⌘N");
  assert.equal(formatHerdrShortcut("ctrl-alt-K", false), "Ctrl Alt ⇧ K");
  assert.equal(formatHerdrShortcut("ctrl--", false), "Ctrl -");
  assert.equal(formatHerdrShortcut("escape", false), "Esc");
  assert.equal(formatHerdrShortcut("", false), "");
  assert.equal(formatHerdrShortcut(null, true), "");
});

test("computeNewMenuLayout switches to scroll past threshold, clears header in Split, and flips below in Term", () => {
  // Few models (<= 6) shrink tightly above the dock + button without scrolling
  const three = computeNewMenuLayout({
    choiceCount: 3,
    bounds: { x: 990, y: 513, width: 24, height: 24 },
    zoom: 1,
    mode: "split",
  });
  assert.equal(three.placement, "above");
  assert.equal(three.scrollable, false);
  assert.equal(three.cardWidth, 276);
  assert.equal(three.cardHeight, 293);
  assert.equal(three.at.x + three.padLeft + three.cardWidth, 1014);
  assert.equal(three.at.y + three.padTop + three.cardHeight, 507);

  // At exact threshold (6 models), all 6 show without scrollbar
  const six = computeNewMenuLayout({
    choiceCount: NEW_MENU_MAX_UNSCROLLED_AGENTS,
    bounds: { x: 990, y: 513, width: 24, height: 24 },
    zoom: 1,
    mode: "split",
  });
  assert.equal(six.placement, "above");
  assert.equal(six.scrollable, false);
  assert.equal(six.cardHeight, 398);

  // 10+ models cap at scrolled height (414px) and stay well below the 52px header in Split mode
  const ten = computeNewMenuLayout({
    choiceCount: 10,
    bounds: { x: 990, y: 513, width: 24, height: 24 },
    zoom: 1,
    mode: "split",
  });
  assert.equal(ten.placement, "above");
  assert.equal(ten.scrollable, true);
  assert.equal(ten.cardHeight, 414);
  const tenCardTop = ten.at.y + ten.padTop;
  assert.ok(tenCardTop >= 62, `expected card top (${tenCardTop}) to clear 52px header + 10px margin`);
  assert.equal(tenCardTop + ten.cardHeight, 507);

  // 25 models use the exact same bounded card height as 10 models
  const twentyFive = computeNewMenuLayout({
    choiceCount: 25,
    bounds: { x: 990, y: 513, width: 24, height: 24 },
    zoom: 1,
    mode: "split",
  });
  assert.equal(twentyFive.cardHeight, ten.cardHeight);
  assert.equal(twentyFive.scrollable, true);

  // Term mode (dock high near y=275) flips cleanly downward into the terminal area
  const term = computeNewMenuLayout({
    choiceCount: 10,
    bounds: { x: 990, y: 275, width: 24, height: 24 },
    zoom: 1,
    mode: "terminal",
    boardWeight: 28,
    workspaceWeight: 72,
  });
  assert.equal(term.placement, "below");
  assert.equal(term.scrollable, true);
  assert.equal(term.cardHeight, 414);
  assert.equal(term.at.y + term.padTop, 305);

  // Short Split window clamps cardHeight below 414px so top still clears the 52px header
  const shortSplit = computeNewMenuLayout({
    choiceCount: 10,
    bounds: { x: 990, y: 400, width: 24, height: 24 },
    zoom: 1,
    mode: "split",
    boardWeight: 58,
    workspaceWeight: 42,
  });
  assert.equal(shortSplit.placement, "above");
  assert.equal(shortSplit.scrollable, true);
  assert.equal(shortSplit.cardHeight, 332);
  assert.equal(shortSplit.at.y + shortSplit.padTop, 62);

  // Board mode (dock collapsed at bottom) always opens upward
  const board = computeNewMenuLayout({
    choiceCount: 10,
    bounds: { x: 990, y: 776, width: 24, height: 24 },
    zoom: 1,
    mode: "board",
  });
  assert.equal(board.placement, "above");
  assert.equal(board.cardHeight, 414);

  // Zoom scaling right-aligns the card edge accurately and clamps near left edge
  const zoomed = computeNewMenuLayout({
    choiceCount: 10,
    bounds: { x: 990, y: 640, width: 24, height: 24 },
    zoom: 1.25,
    mode: "split",
  });
  assert.equal(zoomed.at.x + (zoomed.padLeft + zoomed.cardWidth) * 1.25, 1014);
  assert.equal(zoomed.placement, "above");

  const nearLeft = computeNewMenuLayout({
    choiceCount: 3,
    bounds: { x: 10, y: 513, width: 24, height: 24 },
    zoom: 1,
    mode: "split",
  });
  assert.equal(nearLeft.at.x, 0);
  assert.equal(nearLeft.padLeft, 0);

  // Missing or invalid bounds fall back cleanly with at: null
  const noBounds = computeNewMenuLayout({ choiceCount: 10, bounds: null, zoom: 0 });
  assert.equal(noBounds.at, null);
  assert.equal(noBounds.placement, "above");
  assert.equal(noBounds.scrollable, true);
  assert.equal(noBounds.cardHeight, 414);
  assert.equal(computeNewMenuLayout({ choiceCount: 2, bounds: { x: NaN, y: 2, width: 20, height: 20 } }).at, null);
});

test("computeSmoothScrollMetrics, applySmoothWheelDelta, and computeRowRevealScrollY compute iOS-style scroll geometry", () => {
  // Non-scrollable content produces zero travel and hides scrollbar
  const fits = computeSmoothScrollMetrics({ contentHeight: 180, viewportHeight: 223, scrollY: 40 });
  assert.equal(fits.scrollable, false);
  assert.equal(fits.maxScroll, 0);
  assert.equal(fits.scrollY, 0);
  assert.equal(fits.thumbHeight, 0);

  // 10 agents (351px) in 223px viewport -> maxScroll 128px, proportional pill thumb inside padded track
  const mid = computeSmoothScrollMetrics({ contentHeight: 351, viewportHeight: 223, scrollY: 64, trackPadding: 6, minThumbHeight: 30 });
  assert.equal(mid.scrollable, true);
  assert.equal(mid.maxScroll, 128);
  assert.equal(mid.trackHeight, 211);
  assert.equal(mid.thumbHeight, Math.round((223 / 351) * 211));
  assert.equal(mid.canScrollUp, true);
  assert.equal(mid.canScrollDown, true);
  assert.equal(mid.thumbTop, Math.round(0.5 * mid.thumbTravel));

  // Discrete mouse wheel notches accelerate smoothly on rapid consecutive flicks and clamp at bounds
  const notch1 = applySmoothWheelDelta({ scrollY: 0, maxScroll: 300, deltaLinesY: -3, now: 1000 });
  assert.equal(notch1.inputKind, "wheel");
  assert.equal(notch1.scrollY, 54);
  assert.equal(notch1.streak, 0);

  const notch2 = applySmoothWheelDelta({
    scrollY: notch1.scrollY,
    maxScroll: 300,
    deltaLinesY: -3,
    now: 1060,
    lastWheelAt: notch1.lastWheelAt,
    lastWheelDir: notch1.lastWheelDir,
    streak: notch1.streak,
  });
  assert.equal(notch2.streak, 1);
  assert.ok(notch2.scrollY - notch1.scrollY > 54, "rapid second flick in same direction should gently accelerate");

  // Precision touchpad delta tracks directly with touch inputKind
  const touch = applySmoothWheelDelta({ scrollY: 40, maxScroll: 300, deltaY: -12.5, now: 2000 });
  assert.equal(touch.inputKind, "touch");
  assert.equal(touch.scrollY, 52.5);

  // Keyboard reveal brings off-screen rows into view with breathing margin
  assert.equal(
    computeRowRevealScrollY({ scrollY: 0, maxScroll: 128, rowIndex: 8, viewportHeight: 223 }),
    97,
  );
  assert.equal(
    computeRowRevealScrollY({ scrollY: 120, maxScroll: 128, rowIndex: 0, viewportHeight: 223 }),
    0,
  );
});

test("normalizeNavKey canonicalizes GPUI and DOM arrow key names", () => {
  assert.equal(normalizeNavKey("ArrowUp"), "up");
  assert.equal(normalizeNavKey("ARROWDOWN"), "down");
  assert.equal(normalizeNavKey("arrowleft"), "left");
  assert.equal(normalizeNavKey("ArrowRight"), "right");
  assert.equal(normalizeNavKey("up"), "up");
  assert.equal(normalizeNavKey("down"), "down");
  assert.equal(normalizeNavKey("left"), "left");
  assert.equal(normalizeNavKey("right"), "right");
  assert.equal(normalizeNavKey("Escape"), "escape");
  assert.equal(normalizeNavKey("Enter"), "enter");
  assert.equal(normalizeNavKey("J"), "j");
  assert.equal(normalizeNavKey(""), "");
  assert.equal(normalizeNavKey(null), "");
  assert.equal(normalizeNavKey(undefined), "");
});

test("applyHorizontalWheelDelta maps vertical Windows wheel notches to horizontal scroll", () => {
  const down = applyHorizontalWheelDelta({ scrollX: 0, maxScroll: 300, deltaLinesY: -3, now: 1000 });
  assert.deepEqual(down, {
    scrollX: 54,
    changed: true,
    inputKind: "wheel",
    lastWheelAt: 1000,
    lastWheelDir: 1,
    streak: 0,
  });
  const up = applyHorizontalWheelDelta({ scrollX: 120, maxScroll: 300, deltaLinesY: 3, now: 1000 });
  assert.equal(up.scrollX, 66);
  assert.equal(up.lastWheelDir, -1);
});

test("applyHorizontalWheelDelta prefers native horizontal wheel lines and pixel deltas", () => {
  const horizontalLines = applyHorizontalWheelDelta({
    scrollX: 100,
    maxScroll: 300,
    deltaLinesX: 1,
    deltaLinesY: -5,
    now: 1000,
  });
  assert.equal(horizontalLines.scrollX, 82);
  assert.equal(horizontalLines.lastWheelDir, -1);
  assert.equal(horizontalLines.inputKind, "wheel");

  const horizontalPixels = applyHorizontalWheelDelta({
    scrollX: 40,
    maxScroll: 300,
    deltaX: 10,
    deltaY: -12.5,
    now: 2000,
  });
  assert.equal(horizontalPixels.scrollX, 30);
  assert.equal(horizontalPixels.inputKind, "touch");

  const verticalPixelFallback = applyHorizontalWheelDelta({
    scrollX: 40,
    maxScroll: 300,
    deltaX: 0,
    deltaY: -12.5,
    now: 2000,
  });
  assert.equal(verticalPixelFallback.scrollX, 52.5);
  assert.equal(verticalPixelFallback.inputKind, "touch");
  assert.equal(verticalPixelFallback.changed, true);
});

test("applyHorizontalWheelDelta accelerates rapid flicks and clamps at both bounds", () => {
  const notch1 = applyHorizontalWheelDelta({ scrollX: 0, maxScroll: 300, deltaLinesY: -3, now: 1000 });
  const notch2 = applyHorizontalWheelDelta({
    scrollX: notch1.scrollX,
    maxScroll: 300,
    deltaLinesY: -3,
    now: 1060,
    lastWheelAt: notch1.lastWheelAt,
    lastWheelDir: notch1.lastWheelDir,
    streak: notch1.streak,
  });
  assert.equal(notch2.streak, 1);
  assert.ok(notch2.scrollX - notch1.scrollX > 54);

  const slow = applyHorizontalWheelDelta({
    scrollX: notch2.scrollX,
    maxScroll: 300,
    deltaLinesY: -3,
    now: 1300,
    lastWheelAt: notch2.lastWheelAt,
    lastWheelDir: notch2.lastWheelDir,
    streak: notch2.streak,
  });
  assert.equal(slow.streak, 0);

  const clampedLow = applyHorizontalWheelDelta({ scrollX: 10, maxScroll: 300, deltaLinesY: 3, now: 1000 });
  assert.equal(clampedLow.scrollX, 0);
  assert.equal(clampedLow.changed, true);

  const clampedHigh = applyHorizontalWheelDelta({ scrollX: 280, maxScroll: 300, deltaLinesY: -5, now: 1000 });
  assert.equal(clampedHigh.scrollX, 300);
  assert.equal(clampedHigh.changed, true);

  const atBound = applyHorizontalWheelDelta({ scrollX: 300, maxScroll: 300, deltaLinesY: -3, now: 1000 });
  assert.equal(atBound.scrollX, 300);
  assert.equal(atBound.changed, false);

  const noScroll = applyHorizontalWheelDelta({ scrollX: 40, maxScroll: 0, deltaLinesY: -3, now: 5000 });
  assert.deepEqual(noScroll, {
    scrollX: 0,
    changed: false,
    inputKind: "wheel",
    lastWheelAt: 5000,
    lastWheelDir: 0,
    streak: 0,
  });
});

test("countOpenTasksBySpace aggregates open tasks per space and skips done or unscoped tasks", () => {
  const tasks = [
    { id: "T-1", column: "todo", spaceId: "s1" },
    { id: "T-2", column: "in_progress", spaceId: "s1" },
    { id: "T-3", column: "done", spaceId: "s1" },
    { id: "T-4", column: "todo", spaceId: "s2" },
    { id: "T-5", column: "todo", spaceId: "" },
    { id: "T-6", column: "in_review" },
    null,
  ];
  assert.deepEqual(countOpenTasksBySpace(tasks), { s1: 2, s2: 1 });
  assert.deepEqual(countOpenTasksBySpace([]), {});
  assert.deepEqual(countOpenTasksBySpace(null), {});
  assert.deepEqual(countOpenTasksBySpace(undefined), {});
  assert.equal(JSON.stringify(countOpenTasksBySpace(tasks)), '{"s1":2,"s2":1}');
});

test("computeCardMenuHeight and computeCardMenuWidth match exact rendered card-menu geometry", () => {
  const base = { id: "T-1", title: "Ship fix", column: "todo", tabName: "" };
  assert.equal(computeCardMenuWidth("zh"), 260);
  assert.equal(computeCardMenuWidth("en"), 284);
  assert.equal(computeCardMenuWidth(), 284);
  assert.equal(computeCardMenuHeight({ task: base, live: null }), 367);
  assert.equal(computeCardMenuHeight({ task: { ...base, tabName: "T-1 Ship fix" }, live: { status: "blocked", address: "term-1" } }), 429);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_progress" }, live: { status: "blocked", address: "term-1" } }), 429);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_progress" }, live: { status: "blocked" } }), 398);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_progress" }, live: { status: "done" } }), 429);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_review" }, live: null }), 398);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_review" }, live: { status: "done" } }), 429);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_review", tabName: "T-1 Ship fix" }, live: null }), 429);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "done" }, live: null }), 367);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "done" }, live: { status: "idle" } }), 398);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "done", tabName: "T-1 Ship fix" }, live: { status: "idle" } }), 429);
  assert.equal(computeCardMenuHeight(), 367);
});

test("orderEligibleDependencies keeps selected dependencies first without truncation", () => {
  const tasks = [];
  for (let index = 1; index <= 18; index += 1) {
    tasks.push({
      id: `T-${index}`,
      title: `Task ${index}`,
      dependsOn: index === 2 ? ["T-1"] : [],
    });
  }
  const ordered = orderEligibleDependencies(tasks, "T-1", ["T-1", "T-2", "T-4", "T-15"]);
  assert.equal(ordered.length, 16);
  assert.deepEqual(ordered.slice(0, 2).map((task) => task.id), ["T-4", "T-15"]);
  assert.deepEqual(
    ordered.map((task) => task.id),
    [
      "T-4", "T-15",
      "T-3", "T-5", "T-6", "T-7", "T-8", "T-9", "T-10", "T-11",
      "T-12", "T-13", "T-14", "T-16", "T-17", "T-18",
    ],
  );
  assert.equal(ordered.some((task) => task.id === "T-1" || task.id === "T-2"), false);
  assert.deepEqual(orderEligibleDependencies(tasks, "T-5", []).length, 17);
});

test("formatTerminalTabLabel prefers telling live agent titles without clobbering task tabs", () => {
  const taskTab = { id: "tab-1", named: true, name: "T-1 Fix auth" };
  const genericTab = { id: "tab-1", named: false, name: "claude" };
  const claude = { agent: true, name: "claude", key: "claude" };

  assert.equal(
    formatTerminalTabLabel(taskTab, { program: claude, title: "⠋ Fix authentication bug", terminal: "term-1" }),
    "T-1 Fix auth",
  );
  assert.equal(
    formatTerminalTabLabel({ ...taskTab, name: "claude" }, { program: claude, title: "⠋ Fix authentication bug", terminal: "term-1" }),
    "Fix authentication bug",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ Fix authentication bug", terminal: "term-1" }),
    "Fix authentication bug",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "[ ! ] Waiting for input", terminal: "term-1" }),
    "Waiting for input",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "[ . ] Thinking about tests", terminal: "term-1" }),
    "Thinking about tests",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ /home/user/project", terminal: "term-1" }),
    "claude",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ C:\\Users\\dev\\project", terminal: "term-1" }),
    "claude",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ user@host:~/repo", terminal: "term-1" }),
    "claude",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ claude", terminal: "term-1" }),
    "claude",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ Claude", terminal: "term-1" }),
    "claude",
  );
  assert.equal(
    formatTerminalTabLabel(genericTab, { program: claude, title: "⠋ term-1", terminal: "term-1" }),
    "claude",
  );
  assert.equal(
    formatTerminalTabLabel({ id: "tab-2", named: false, name: "pwsh" }, {
      program: { agent: false, name: "pwsh", key: "shell" },
      title: "⠋ Fix authentication bug",
      terminal: "term-2",
    }),
    "pwsh",
  );
});

test("computeHeaderLayout collapses secondary header labels gracefully on narrow and zoomed viewports", () => {
  assert.deepEqual(computeHeaderLayout(0, { lang: "en", hasSpaceBadge: false, searchActive: false }), {
    compactMain: false,
    compactNewTask: false,
    hideScope: false,
    searchWidth: 156,
    spaceMaxWidth: 168,
    gap: 8,
  });
  assert.deepEqual(computeHeaderLayout(1280, { lang: "en", hasSpaceBadge: true, searchActive: true }), {
    compactMain: false,
    compactNewTask: false,
    hideScope: false,
    searchWidth: 204,
    spaceMaxWidth: 230,
    gap: 8,
  });
  assert.deepEqual(computeHeaderLayout(1040, { lang: "zh", hasSpaceBadge: false, searchActive: false }), {
    compactMain: true,
    compactNewTask: false,
    hideScope: false,
    searchWidth: 110,
    spaceMaxWidth: 132,
    gap: 7,
  });
  assert.deepEqual(computeHeaderLayout(1040, { lang: "en", hasSpaceBadge: false, searchActive: false }), {
    compactMain: false,
    compactNewTask: false,
    hideScope: false,
    searchWidth: 132,
    spaceMaxWidth: 148,
    gap: 8,
  });
  assert.deepEqual(computeHeaderLayout(900, { lang: "en", hasSpaceBadge: false, searchActive: true }), {
    compactMain: true,
    compactNewTask: true,
    hideScope: false,
    searchWidth: 124,
    spaceMaxWidth: 116,
    gap: 6,
  });
  assert.deepEqual(computeHeaderLayout(948, { lang: "zh", hasSpaceBadge: true, searchActive: true }), {
    compactMain: true,
    compactNewTask: true,
    hideScope: false,
    searchWidth: 124,
    spaceMaxWidth: 144,
    gap: 6,
  });
});

test("computeHeaderLayout hides the space scope below the ultra-narrow tier thresholds", () => {
  const ultraZh = {
    compactMain: true,
    compactNewTask: true,
    hideScope: true,
    searchWidth: 112,
    spaceMaxWidth: 124,
    gap: 5,
  };
  const ultraEn = {
    compactMain: true,
    compactNewTask: true,
    hideScope: true,
    searchWidth: 84,
    spaceMaxWidth: 98,
    gap: 5,
  };
  assert.deepEqual(computeHeaderLayout(849, { lang: "zh", hasSpaceBadge: true, searchActive: true }), ultraZh);
  assert.deepEqual(computeHeaderLayout(600, { lang: "zh", hasSpaceBadge: true, searchActive: true }), ultraZh);
  assert.deepEqual(computeHeaderLayout(779, { lang: "en", hasSpaceBadge: false, searchActive: false }), ultraEn);
  assert.deepEqual(computeHeaderLayout(500, { lang: "en", hasSpaceBadge: false, searchActive: false }), ultraEn);
  assert.equal(computeHeaderLayout(850, { lang: "zh" }).hideScope, false);
  assert.equal(computeHeaderLayout(780, { lang: "en" }).hideScope, false);
  assert.equal(computeHeaderLayout(849, { lang: "zh" }).hideScope, true);
  assert.equal(computeHeaderLayout(779, { lang: "en" }).hideScope, true);
});

test("hasPendingHerdrUpdate matches Herdr 0.1.21 Settings update-dot rules", () => {
  assert.equal(hasPendingHerdrUpdate(null), false);
  assert.equal(hasPendingHerdrUpdate({ app: { ready: null, available: null, downloading: false }, mode: "auto" }), false);
  assert.equal(hasPendingHerdrUpdate({ app: { ready: "0.1.22", available: null, downloading: false }, mode: "auto" }), true);
  assert.equal(hasPendingHerdrUpdate({ app: { ready: null, available: "0.1.22", downloading: true }, mode: "auto" }), false);
  assert.equal(hasPendingHerdrUpdate({ app: { ready: null, available: "0.1.22", downloading: false }, mode: "auto" }), true);
  assert.equal(hasPendingHerdrUpdate({ app: { ready: null, available: "0.1.22", downloading: true }, mode: "notify" }), true);
});

test("hasActiveFilters detects priority, search query, and bound space scope accurately", () => {
  assert.equal(hasActiveFilters({ scope: "all", activeSpaceId: "sp1", priority: "all", query: "" }), false);
  assert.equal(hasActiveFilters({ scope: "all", activeSpaceId: "sp1", priority: "all", query: "   " }), false);
  assert.equal(hasActiveFilters({ scope: "space", activeSpaceId: "", priority: "all", query: "" }), false);
  assert.equal(hasActiveFilters({ scope: "space", activeSpaceId: "sp1", priority: "all", query: "" }), true);
  assert.equal(hasActiveFilters({ scope: "all", activeSpaceId: "", priority: "high", query: "" }), true);
  assert.equal(hasActiveFilters({ scope: "all", activeSpaceId: "", priority: "all", query: "auth" }), true);
});

test("truncateGraphemes preserves ZWJ emoji clusters and collapses embedded newlines", () => {
  const zwj = "\u{1F469}\u{1F3FD}\u{200D}\u{1F4BB} Priya — OAuth2 refresh";
  const cut = truncateGraphemes(zwj, 6);
  assert.ok(cut.startsWith("\u{1F469}\u{1F3FD}\u{200D}\u{1F4BB}"));
  assert.ok(cut.endsWith("…"));
  assert.equal(truncateGraphemes("Line one\n  Line two", 30), "Line one Line two");
  assert.equal(truncateGraphemes("🦊 Fox", 6), "🦊 Fox");
  assert.equal(truncateGraphemes("Đặng Thị Ngọc Hân", 8), "Đặng Th…");
  assert.equal(truncateGraphemes("abcdef", 4, false), "abc…");
});

test("normalizeStore collapses multiline task titles to a single clean line", () => {
  const store = normalizeStore({
    version: 2,
    nextSeq: 2,
    tasks: [{ id: "T-1", title: "  Line one\r\n  Line two\tthree  ", column: "todo", priority: "medium", role: "shell" }],
    archived: [],
  });
  assert.equal(store.tasks[0].title, "Line one Line two three");
});

test("trCount formats natural singular and plural English copy without robotic (s) suffixes", () => {
  assert.equal(trCount("en", 1, "filterSummaryOne", "filterSummary", { shown: 1, total: 1 }), "Showing 1 of 1 task");
  assert.equal(trCount("en", 15, "filterSummaryOne", "filterSummary", { shown: 2, total: 15 }), "Showing 2 of 15 tasks");
  assert.equal(trCount("en", 1, "starterBannerLabelOne", "starterBannerLabel", { n: 1 }), "1 starter sample on board");
  assert.equal(trCount("en", 4, "starterBannerLabelOne", "starterBannerLabel", { n: 4 }), "4 starter samples on board");
  assert.equal(trCount("en", 1, "editorFilesAttachedOne", "editorFilesAttached", { n: 1 }), "Attached 1 file reference to the prompt.");
  assert.equal(trCount("en", 3, "editorFilesAttachedOne", "editorFilesAttached", { n: 3 }), "Attached 3 file references to the prompt.");
  assert.equal(trCount("zh", 1, "openArchiveTipOne", "openArchiveTip", { n: 1 }), "浏览归档 · 1 项任务");
});

test("tokenizeSearchQuery splits whitespace, lowercases, dedupes, and ignores blanks", () => {
  assert.deepEqual(tokenizeSearchQuery(""), []);
  assert.deepEqual(tokenizeSearchQuery("   \t\n  "), []);
  assert.deepEqual(tokenizeSearchQuery(null), []);
  assert.deepEqual(tokenizeSearchQuery(undefined), []);
  assert.deepEqual(tokenizeSearchQuery("  #Auth   Login  #auth  API "), ["#auth", "login", "api"]);
});

test("filterTasks and filterArchivedTasks support order-independent multi-token AND search", () => {
  const tasks = [
    {
      id: "T-1",
      title: "Fix login redirect loop",
      description: "Handle OAuth callback tokens",
      column: "todo",
      priority: "high",
      role: "codex",
      spaceId: "s-1",
      spaceName: "web-app",
      tags: ["auth", "backend"],
    },
    {
      id: "T-2",
      title: "Polish login button spacing",
      description: "Align focus rings in header",
      column: "in_review",
      priority: "low",
      role: "claude",
      spaceId: "s-1",
      spaceName: "web-app",
      tags: ["ui"],
    },
    {
      id: "T-3",
      title: "Rotate signing keys",
      description: "Audit token TTL",
      column: "done",
      priority: "medium",
      role: "codex",
      spaceId: "s-2",
      spaceName: "ops",
      tags: ["auth", "security"],
    },
  ];

  assert.equal(matchesTaskSearch(tasks[0], "#auth login"), true);
  assert.equal(matchesTaskSearch(tasks[0], "login #auth"), true);
  assert.equal(matchesTaskSearch(tasks[0], "#au codex callback"), true);
  assert.equal(matchesTaskSearch(tasks[0], "#auth #ui"), false);
  assert.equal(matchesTaskSearch(null, "login"), false);
  assert.equal(matchesTaskSearch(null, "   "), true);

  assert.deepEqual(
    filterTasks(tasks, { query: "#auth login" }).map((t) => t.id),
    ["T-1"],
  );
  assert.deepEqual(
    filterTasks(tasks, { query: "login #auth" }).map((t) => t.id),
    ["T-1"],
  );
  assert.deepEqual(
    filterTasks(tasks, { query: "codex #auth" }).map((t) => t.id),
    ["T-1", "T-3"],
  );
  assert.deepEqual(
    filterTasks(tasks, { query: "codex #auth", tag: "backend" }).map((t) => t.id),
    ["T-1"],
  );
  assert.deepEqual(
    filterTasks(tasks, { query: "login #security" }).map((t) => t.id),
    [],
  );

  assert.deepEqual(
    filterArchivedTasks(tasks, "#auth login").map((t) => t.id),
    ["T-1"],
  );
  assert.deepEqual(
    filterArchivedTasks(tasks, "login #ui").map((t) => t.id),
    ["T-2"],
  );
  assert.deepEqual(
    filterArchivedTasks(tasks, "#auth #security ops").map((t) => t.id),
    ["T-3"],
  );
  assert.deepEqual(
    filterArchivedTasks(tasks, "#auth missing-term").map((t) => t.id),
    [],
  );
});

test("withAlpha and mixColors derive translucent and blended hex colors with safe fallbacks", () => {
  assert.equal(withAlpha("#ff0000", 0.5), "#ff000080");
  assert.equal(withAlpha("#0f8", 0), "#00ff8800");
  assert.equal(withAlpha("#112233cc", 1), "#112233ff");
  assert.equal(withAlpha("accent", 0.2, "border"), "border");
  assert.equal(mixColors("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mixColors("#102030", "#304050", 0), "#102030");
  assert.equal(mixColors("#102030", "#304050", 1), "#304050");
  assert.equal(mixColors("surface", "#ffffff", 0.4, "surface"), "surface");
});

test("computeSurfacePalette adapts dark and light themes with translucent hairlines and readable danger ink", () => {
  const darkTheme = {
    canvas: "#101114",
    background: "#121316",
    chrome: "#15171b",
    surface: "#1b1d22",
    raised: "#252830",
    popover: "#1e2026",
    border: "#2e323c",
    foreground: "#e6e8ed",
    muted: "#9ca3af",
    accent: "#7aa2f7",
    blocked: "#ef6b73",
    working: "#e5b567",
    ansi2: "#7bc88f",
    solid: "#f3f4f6",
    solid_foreground: "#111317",
  };
  const dark = computeSurfacePalette(darkTheme);
  assert.equal(dark.isDark, true);
  assert.equal(dark.popoverBg, darkTheme.popover);
  assert.equal(dark.danger, "#ef6b73");
  assert.equal(dark.dangerSolidInk, "#ffffff");
  assert.match(dark.hairlineFaint, /^#e6e8ed[0-9a-f]{2}$/);
  assert.match(dark.inputBorder, /^#e6e8ed[0-9a-f]{2}$/);
  assert.match(dark.dangerTint, /^#ef6b73[0-9a-f]{2}$/);
  assert.match(dark.accentTint, /^#7aa2f7[0-9a-f]{2}$/);
  assert.notEqual(dark.columnBg, dark.cardBg);
  assert.notEqual(dark.cardBg, dark.cardHoverBg);

  const lightTheme = {
    ...darkTheme,
    canvas: "#eceef2",
    background: "#ffffff",
    chrome: "#f3f4f7",
    surface: "#ffffff",
    raised: "#eef0f4",
    popover: "#ffffff",
    foreground: "#181a1f",
    accent: "#2563eb",
    blocked: "#dc2626",
  };
  const light = computeSurfacePalette(lightTheme);
  assert.equal(light.isDark, false);
  assert.equal(light.cardBg, "#ffffff");
  assert.equal(light.thumbBg, "#ffffff");
  assert.equal(light.dangerSolidInk, "#ffffff");
  assert.match(light.hairline, /^#181a1f[0-9a-f]{2}$/);

  const brightPastelDanger = computeSurfacePalette({ ...darkTheme, blocked: "#ffb4b8" });
  assert.equal(brightPastelDanger.dangerSolidInk, "#121418");

  const symbolic = computeSurfacePalette({
    canvas: "canvas",
    chrome: "chrome",
    surface: "surface",
    raised: "raised",
    popover: "popover",
    border: "border",
    foreground: "fg",
    accent: "accent",
    blocked: "blocked",
    working: "working",
    solid_foreground: "sfg",
  });
  assert.equal(symbolic.danger, "blocked");
  assert.equal(symbolic.dangerSolidInk, "sfg");
  assert.equal(symbolic.hairline, "border");
});

test("planCloseAction routes last-tab space close and busy/split tabs through bilingual confirmation", () => {
  const space = { id: "sp-1", name: "clawd-on-desk" };
  const tab1 = { id: "tb-1", name: "pwsh", panes: 1, status: "idle" };
  const tab2 = { id: "tb-2", name: "codex", panes: 1, status: "working" };
  const pane1 = { pane: "p-1", tab: "tb-1", terminal: "t-1", status: "idle" };
  const pane2 = { pane: "p-2", tab: "tb-1", terminal: "t-2", status: "idle" };

  // Closing the sole tab in a space requires close_space confirmation and runs confirmed space.close
  assert.deepEqual(
    planCloseAction({ kind: "tab", space, tab: tab1, spaceTabs: [tab1], tabPanes: [pane1], spacePanes: [pane1] }),
    {
      confirm: { kind: "close_space", name: "clawd-on-desk", tabCount: 1, termCount: 1 },
      command: { name: "space.close", args: { id: "sp-1", confirmed: true } },
    },
  );

  // Closing the sole pane in the sole tab of a space also uses close_space confirmation
  assert.deepEqual(
    planCloseAction({ kind: "pane", space, tab: tab1, pane: pane1, spaceTabs: [tab1], tabPanes: [pane1], spacePanes: [pane1] }),
    {
      confirm: { kind: "close_space", name: "clawd-on-desk", tabCount: 1, termCount: 1 },
      command: { name: "space.close", args: { id: "sp-1", confirmed: true } },
    },
  );

  // Closing one split pane inside a multi-pane tab closes that pane immediately
  assert.deepEqual(
    planCloseAction({ kind: "pane", space, tab: tab1, pane: pane1, spaceTabs: [tab1], tabPanes: [pane1, pane2], spacePanes: [pane1, pane2] }),
    {
      confirm: null,
      command: { name: "pane.close", args: { pane: "p-1" } },
    },
  );

  // Closing a non-last tab with a working agent asks close_tab confirmation
  assert.deepEqual(
    planCloseAction({ kind: "tab", space, tab: tab2, spaceTabs: [tab1, tab2], tabPanes: [{ pane: "p-3", tab: "tb-2", terminal: "t-3", status: "working" }], spacePanes: [pane1] }),
    {
      confirm: { kind: "close_tab", name: "codex", paneCount: 1, hasBusyAgent: true },
      command: { name: "tab.close", args: { id: "tb-2", confirmed: true } },
    },
  );

  // Closing a non-last idle single-pane tab runs confirmed tab.close directly without an English fallback dialog
  assert.deepEqual(
    planCloseAction({ kind: "tab", space, tab: tab1, spaceTabs: [tab1, tab2], tabPanes: [pane1], spacePanes: [pane1] }),
    {
      confirm: null,
      command: { name: "tab.close", args: { id: "tb-1", confirmed: true } },
    },
  );
});

test("parseQuickAddInput supports Chinese priority shorthands and formatElapsedAge localizes zh units", () => {
  assert.deepEqual(parseQuickAddInput("修复登录 #前端 !高"), { title: "修复登录", tags: ["前端"], priority: "high" });
  assert.deepEqual(parseQuickAddInput("整理文档 !低"), { title: "整理文档", tags: [], priority: "low" });
  assert.deepEqual(parseQuickAddInput("排查超时 !中"), { title: "排查超时", tags: [], priority: "medium" });

  const now = 1_700_000_000_000;
  assert.equal(formatElapsedAge(now - 30_000, now, "zh"), "<1分");
  assert.equal(formatElapsedAge(now - 5 * 60_000, now, "zh"), "5分");
  assert.equal(formatElapsedAge(now - 2 * 3600_000, now, "zh"), "2时");
  assert.equal(formatElapsedAge(now - 3 * 86400_000, now, "zh"), "3天");
  assert.equal(formatElapsedAge(now - 5 * 60_000, now, "en"), "5m");
});

test("buildTerminalMenuItems mirrors Herdr pane menu actions, shortcuts, toggles, and sub-agent parking", () => {
  const keys = [
    { section: "global", action: "pane.split:right", keys: "ctrl-shift-o" },
    { section: "global", action: "pane.split:down", keys: "ctrl-shift-e" },
    { section: "global", action: "pane.zoom", keys: "ctrl-shift-z" },
    { section: "global", action: "pane.close", keys: "ctrl-shift-x" },
  ];
  const normal = buildTerminalMenuItems({
    target: { pane: "p-1", terminal: "t-1" },
    panes: [{ pane: "p-1", tab: "tb-1", terminal: "t-1", zoomed: false }],
    terminals: [{ address: "t-1", labels: {} }],
    keys,
    isMac: false,
  });
  assert.deepEqual(
    normal.map((item) => [item.id, item.labelKey, item.shortcut, Boolean(item.danger), Boolean(item.dividerBefore)]),
    [
      ["kb-tm-rename", "termMenuRename", "", false, false],
      ["kb-tm-split-right", "termMenuSplitRight", "Ctrl ⇧ O", false, false],
      ["kb-tm-split-down", "termMenuSplitDown", "Ctrl ⇧ E", false, false],
      ["kb-tm-zoom", "termMenuZoom", "Ctrl ⇧ Z", false, false],
      ["kb-tm-right-click", "termMenuRightClickToPane", "", false, false],
      ["kb-tm-close", "termMenuClosePane", "Ctrl ⇧ X", true, true],
    ],
  );
  assert.deepEqual(normal[4].args, { terminal: "t-1", to: "program" });

  // Zoomed pane + program right-click + parked sub-agent parent on macOS
  const rich = buildTerminalMenuItems({
    target: { pane: "p-2", terminal: "t-child" },
    panes: [{ pane: "p-2", tab: "tb-1", terminal: "t-child", zoomed: true }],
    terminals: [
      { address: "t-parent", name: "Claude Code", labels: {} },
      { address: "t-child", parent: "t-parent", labels: { "herdr.right-click": "program" } },
    ],
    keys: [{ section: "global", action: "pane.split:right", keys: "secondary-shift-o" }],
    isMac: true,
  });
  assert.equal(rich.find((i) => i.id === "kb-tm-zoom")?.labelKey, "termMenuUnzoom");
  assert.equal(rich.find((i) => i.id === "kb-tm-split-right")?.shortcut, "⇧⌘O");
  assert.equal(rich.find((i) => i.id === "kb-tm-right-click")?.labelKey, "termMenuRightClickToMenu");
  assert.deepEqual(rich.find((i) => i.id === "kb-tm-right-click")?.args, { terminal: "t-child", to: "menu" });
  const park = rich.find((i) => i.id === "kb-tm-park");
  assert.equal(park?.labelKey, "termMenuSendBack");
  assert.deepEqual(park?.labelVars, { parent: "Claude Code" });
  assert.deepEqual(park?.args, { terminal: "t-child" });

  // Terminal outside any tab omits pane-only entries
  const detached = buildTerminalMenuItems({
    target: { pane: "block-1", terminal: "t-1" },
    panes: [],
    terminals: [{ address: "t-1", labels: {} }],
    keys,
  });
  assert.deepEqual(detached.map((i) => i.id), ["kb-tm-right-click"]);
});

test("sliceGraphemes, truncateGraphemes, and formatSpaceMark handle grapheme boundaries and fast paths", () => {
  const family = "\u{1F469}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}";
  const combining = "e\u0301";
  const loneSurrogate = /[\uD800-\uDFFF]/u;

  assert.equal(sliceGraphemes("abc", 5), "abc");
  assert.equal(sliceGraphemes("abc", 3), "abc");
  assert.equal(sliceGraphemes("abc", 2), "ab");
  assert.equal(sliceGraphemes("abc", 0), "");
  assert.equal(sliceGraphemes("abc", -4), "");
  assert.equal(sliceGraphemes("", 4), "");
  assert.equal(sliceGraphemes(null, 4), "");
  assert.equal(sliceGraphemes(undefined, 4), "");
  assert.equal(sliceGraphemes("🦊🦊", 2), "🦊🦊");

  assert.equal(sliceGraphemes(`${family}abc`, 1), family);
  assert.equal(sliceGraphemes(`${family}abc`, 2), `${family}a`);
  assert.equal(sliceGraphemes(`${combining}x`, 1), combining);
  assert.equal(sliceGraphemes("🦊x", 1, false), "🦊");
  assert.equal(sliceGraphemes("🦊x", 2, false), "🦊x");

  assert.equal(truncateGraphemes("abc", 3), "abc");
  assert.equal(truncateGraphemes("abc", 10), "abc");
  assert.equal(truncateGraphemes("abcd", 3), "ab…");
  assert.equal(truncateGraphemes("", 4), "");
  assert.equal(truncateGraphemes("   \n\t ", 4), "");
  assert.equal(truncateGraphemes(family, 1), family);
  assert.equal(truncateGraphemes(`${family}tail`, 1), `${family}…`);
  assert.equal(truncateGraphemes(`${family}tail`, 5), `${family}tail`);
  assert.equal(truncateGraphemes(`${combining}${combining}${combining}`, 2), `${combining}…`);
  assert.equal(truncateGraphemes(`${combining}${combining}`, 2), `${combining}${combining}`);
  assert.equal(truncateGraphemes("abcdef", 4, false), "abc…");

  assert.equal(loneSurrogate.test(sliceGraphemes(`${family}tail`, 1)), false);
  assert.equal(loneSurrogate.test(truncateGraphemes(`${family}tail`, 1)), false);

  assert.equal(formatSpaceMark(`${combining}clair`), "E\u0301");
  assert.equal(formatSpaceMark(`  ${family} crew`), family);
});

test("orderEligibleDependencies matches wouldCycle across graph shapes and preserves selected-first ordering", () => {
  const compare = (tasks, editingId, selectedIds = []) => {
    const selected = new Set(selectedIds);
    const expected = tasks
      .filter((task) => task.id !== editingId && !wouldCycle(tasks, editingId, task.id))
      .map((task) => task.id);
    const expectedOrdered = [
      ...expected.filter((id) => selected.has(id)),
      ...expected.filter((id) => !selected.has(id)),
    ];
    assert.deepEqual(
      orderEligibleDependencies(tasks, editingId, selectedIds).map((task) => task.id),
      expectedOrdered,
      `editingId=${String(editingId)}`,
    );
  };

  const chain = [
    { id: "T-1", dependsOn: [] },
    { id: "T-2", dependsOn: ["T-1"] },
    { id: "T-3", dependsOn: ["T-2"] },
    { id: "T-4", dependsOn: ["T-3"] },
  ];
  compare(chain, "T-1");
  compare(chain, "T-2", ["T-1"]);
  compare(chain, "T-4", ["T-2", "T-4", "T-1"]);

  const diamond = [
    { id: "T-1", dependsOn: [] },
    { id: "T-2", dependsOn: ["T-1"] },
    { id: "T-3", dependsOn: ["T-1"] },
    { id: "T-4", dependsOn: ["T-2", "T-3"] },
  ];
  for (const id of ["T-1", "T-2", "T-3", "T-4"]) compare(diamond, id);
  compare(diamond, "T-2", ["T-3", "T-1"]);

  const cyclic = [
    { id: "T-1", dependsOn: ["T-2"] },
    { id: "T-2", dependsOn: ["T-1"] },
    { id: "T-3", dependsOn: ["T-2"] },
    { id: "T-4", dependsOn: [] },
  ];
  for (const id of ["T-1", "T-2", "T-3", "T-4"]) compare(cyclic, id, ["T-4", "T-1"]);

  const disconnected = [
    { id: "T-1", dependsOn: [] },
    { id: "T-2", dependsOn: ["T-1"] },
    { id: "T-3", dependsOn: [] },
    { id: "T-4", dependsOn: ["T-3"] },
    { id: "T-5", dependsOn: ["T-2", "T-4"] },
  ];
  for (const id of ["T-1", "T-2", "T-3", "T-4", "T-5"]) compare(disconnected, id, ["T-3", "T-1", "T-5"]);

  for (const editingId of [null, undefined, ""]) {
    compare(disconnected, editingId, ["T-4", "T-2"]);
  }

  assert.deepEqual(
    orderEligibleDependencies(diamond, "T-4", ["T-3", "T-1"]).map((task) => task.id),
    ["T-1", "T-3", "T-2"],
  );
  assert.deepEqual(
    orderEligibleDependencies(diamond, "T-4", ["T-2"]).map((task) => task.id),
    ["T-2", "T-1", "T-3"],
  );
});

test("normalizeStore keeps the first task per ID across tasks and archived and sanitizes after dedupe", () => {
  const dupInTasks = normalizeStore({
    nextSeq: 1,
    tasks: [
      { id: "T-1", title: "First active" },
      { id: "T-2", title: "Second active" },
      { id: "T-1", title: "Duplicate active" },
    ],
  });
  assert.deepEqual(
    dupInTasks.tasks.map((t) => [t.id, t.title]),
    [
      ["T-1", "First active"],
      ["T-2", "Second active"],
    ],
  );
  assert.equal(dupInTasks.nextSeq, 3);

  const dupInArchived = normalizeStore({
    archived: [
      { id: "T-5", title: "First archived", column: "done" },
      { id: "T-5", title: "Duplicate archived", column: "done" },
      { id: "T-6", title: "Other archived", column: "done" },
    ],
  });
  assert.deepEqual(
    dupInArchived.archived.map((t) => [t.id, t.title]),
    [
      ["T-5", "First archived"],
      ["T-6", "Other archived"],
    ],
  );
  assert.equal(dupInArchived.nextSeq, 7);

  const acrossLists = normalizeStore({
    tasks: [{ id: "T-1", title: "Active wins" }],
    archived: [
      { id: "T-1", title: "Archived collision", column: "done" },
      { id: "T-2", title: "Archived kept", column: "done" },
    ],
  });
  assert.deepEqual(acrossLists.tasks.map((t) => [t.id, t.title]), [["T-1", "Active wins"]]);
  assert.deepEqual(acrossLists.archived.map((t) => [t.id, t.title]), [["T-2", "Archived kept"]]);
  assert.equal(acrossLists.nextSeq, 3);

  const sanitized = normalizeStore({
    tasks: [
      { id: "T-1", title: "First", dependsOn: ["T-2"] },
      { id: "T-2", title: "First two", dependsOn: ["T-1"] },
      { id: "T-2", title: "Duplicate two", dependsOn: [] },
      { id: "T-3", title: "Third", dependsOn: ["T-404"] },
    ],
  });
  assert.deepEqual(sanitized.tasks.map((t) => t.id), ["T-1", "T-2", "T-3"]);
  assert.deepEqual(sanitized.tasks.map((t) => t.title), ["First", "First two", "Third"]);
  assert.deepEqual(sanitized.tasks.map((t) => t.dependsOn), [["T-2"], [], []]);
});

test("moveOrReorderTask treats dropping a card before its immediate same-column successor as a no-op", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "A", column: "todo", updatedAt: 100 },
      { id: "T-4", title: "Other column", column: "in_progress", updatedAt: 100 },
      { id: "T-2", title: "B", column: "todo", updatedAt: 100 },
      { id: "T-5", title: "Also other", column: "done", updatedAt: 100 },
      { id: "T-3", title: "C", column: "todo", updatedAt: 100 },
    ],
  });
  const before = store.tasks.map((t) => [t.id, t.updatedAt]);
  const res = moveOrReorderTask(store, "T-1", "todo", "T-2", 999);
  assert.deepEqual(res, { changed: false, blocked: [] });
  assert.deepEqual(store.tasks.map((t) => [t.id, t.updatedAt]), before);
  assert.deepEqual(store.tasks.map((t) => t.id), ["T-1", "T-4", "T-2", "T-5", "T-3"]);

  const mid = moveOrReorderTask(store, "T-2", "todo", "T-3", 999);
  assert.deepEqual(mid, { changed: false, blocked: [] });
  assert.deepEqual(store.tasks.map((t) => [t.id, t.updatedAt]), before);
});

test("moveOrReorderTask reorders before a later same-column card with interleaved columns", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "A", column: "todo", updatedAt: 100 },
      { id: "T-4", title: "Other column", column: "in_progress", updatedAt: 100 },
      { id: "T-2", title: "B", column: "todo", updatedAt: 100 },
      { id: "T-5", title: "Done", column: "done", updatedAt: 100 },
      { id: "T-3", title: "C", column: "todo", updatedAt: 100 },
    ],
  });
  const res = moveOrReorderTask(store, "T-1", "todo", "T-3", 555);
  assert.deepEqual(res, { changed: true, blocked: [] });
  assert.deepEqual(
    store.tasks.filter((t) => t.column === "todo").map((t) => t.id),
    ["T-2", "T-1", "T-3"],
  );
  assert.equal(store.tasks.find((t) => t.id === "T-1").updatedAt, 555);
  assert.equal(store.tasks.find((t) => t.id === "T-2").updatedAt, 100);
});

test("moveOrReorderTask supports opt-in same-column appendToEnd without no-op timestamp churn", () => {
  const store = normalizeStore({
    tasks: [
      { id: "T-1", title: "A", column: "todo", updatedAt: 10 },
      { id: "T-2", title: "B", column: "todo", updatedAt: 10 },
      { id: "T-3", title: "C", column: "todo", updatedAt: 10 },
    ],
  });
  const t1 = store.tasks.find((t) => t.id === "T-1");

  const legacy = moveOrReorderTask(store, "T-1", "todo", null, 400);
  assert.deepEqual(legacy, { changed: false, blocked: [] });
  assert.equal(t1.updatedAt, 10);
  const explicitFalse = moveOrReorderTask(store, "T-1", "todo", null, 400, { appendToEnd: false });
  assert.deepEqual(explicitFalse, { changed: false, blocked: [] });
  assert.equal(t1.updatedAt, 10);

  const moved = moveOrReorderTask(store, "T-1", "todo", null, 500, { appendToEnd: true });
  assert.deepEqual(moved, { changed: true, blocked: [] });
  assert.deepEqual(store.tasks.map((t) => t.id), ["T-2", "T-3", "T-1"]);
  assert.equal(t1.updatedAt, 500);

  const alreadyLast = moveOrReorderTask(store, "T-1", "todo", null, 700, { appendToEnd: true });
  assert.deepEqual(alreadyLast, { changed: false, blocked: [] });
  assert.equal(t1.updatedAt, 500);
  assert.deepEqual(store.tasks.map((t) => t.id), ["T-2", "T-3", "T-1"]);
});

test("planWithinColumnReorder computes within-column targets and rejects edges", () => {
  const makeStore = () =>
    normalizeStore({
      tasks: [
        { id: "T-1", title: "A", column: "todo", updatedAt: 1 },
        { id: "T-2", title: "B", column: "todo", updatedAt: 2 },
        { id: "T-3", title: "C", column: "todo", updatedAt: 3 },
        { id: "T-4", title: "D", column: "todo", updatedAt: 4 },
      ],
    });
  const tasks = makeStore().tasks;

  assert.equal(planWithinColumnReorder(tasks, "T-404", -1), null);
  assert.equal(planWithinColumnReorder(tasks, "T-2", 0), null);
  assert.equal(planWithinColumnReorder(tasks, "T-2", Number.NaN), null);
  // Column edges return null
  assert.equal(planWithinColumnReorder(tasks, "T-1", -1), null);
  assert.equal(planWithinColumnReorder(tasks, "T-4", 1), null);

  // Moving up inserts before the previous card
  const upPlan = planWithinColumnReorder(tasks, "T-2", -1);
  assert.deepEqual(upPlan, { targetCol: "todo", beforeTaskId: "T-1", appendToEnd: false, nextRowIdx: 0 });
  const upStore = makeStore();
  assert.equal(moveOrReorderTask(upStore, "T-2", upPlan.targetCol, upPlan.beforeTaskId, 10).changed, true);
  assert.deepEqual(upStore.tasks.map((t) => t.id), ["T-2", "T-1", "T-3", "T-4"]);

  // Moving down inserts before the card after the next card
  const downPlan = planWithinColumnReorder(tasks, "T-2", 1);
  assert.deepEqual(downPlan, { targetCol: "todo", beforeTaskId: "T-4", appendToEnd: false, nextRowIdx: 2 });
  const downStore = makeStore();
  assert.equal(moveOrReorderTask(downStore, "T-2", downPlan.targetCol, downPlan.beforeTaskId, 10).changed, true);
  assert.deepEqual(downStore.tasks.map((t) => t.id), ["T-1", "T-3", "T-2", "T-4"]);

  // Second-to-last moving down appends to the end of the column
  const appendPlan = planWithinColumnReorder(tasks, "T-3", 1);
  assert.deepEqual(appendPlan, { targetCol: "todo", beforeTaskId: null, appendToEnd: true, nextRowIdx: 3 });
  const appendStore = makeStore();
  const applied = moveOrReorderTask(
    appendStore,
    "T-3",
    appendPlan.targetCol,
    appendPlan.beforeTaskId,
    10,
    appendPlan.appendToEnd ? { appendToEnd: true } : null,
  );
  assert.equal(applied.changed, true);
  assert.deepEqual(appendStore.tasks.map((t) => t.id), ["T-1", "T-2", "T-4", "T-3"]);
});

test("planWithinColumnReorder steps across filtered visible cards with interleaved and hidden tasks", () => {
  const makeStore = () =>
    normalizeStore({
      tasks: [
        { id: "T-1", title: "Hidden head", column: "todo", updatedAt: 1 },
        { id: "T-10", title: "Other lane", column: "in_progress", updatedAt: 1 },
        { id: "T-2", title: "Visible A", column: "todo", updatedAt: 2 },
        { id: "T-11", title: "Done lane", column: "done", updatedAt: 1 },
        { id: "T-3", title: "Hidden middle", column: "todo", updatedAt: 3 },
        { id: "T-4", title: "Visible B", column: "todo", updatedAt: 4 },
        { id: "T-12", title: "Other lane 2", column: "in_progress", updatedAt: 1 },
        { id: "T-5", title: "Hidden tail", column: "todo", updatedAt: 5 },
      ],
    });
  const visibleColIds = ["T-2", "T-4"];
  const tasks = makeStore().tasks;

  // Visible A moves past Visible B, landing before the hidden tail card
  const downPlan = planWithinColumnReorder(tasks, "T-2", 1, visibleColIds);
  assert.deepEqual(downPlan, { targetCol: "todo", beforeTaskId: "T-5", appendToEnd: false, nextRowIdx: 1 });
  const downStore = makeStore();
  assert.equal(
    moveOrReorderTask(downStore, "T-2", downPlan.targetCol, downPlan.beforeTaskId, 10).changed,
    true,
  );
  assert.deepEqual(
    downStore.tasks.filter((t) => t.column === "todo").map((t) => t.id),
    ["T-1", "T-3", "T-4", "T-2", "T-5"],
  );
  assert.deepEqual(
    downStore.tasks.filter((t) => visibleColIds.includes(t.id)).map((t) => t.id),
    ["T-4", "T-2"],
  );

  // Visible B moves up before Visible A while hidden cards stay in place
  const upPlan = planWithinColumnReorder(tasks, "T-4", -1, visibleColIds);
  assert.deepEqual(upPlan, { targetCol: "todo", beforeTaskId: "T-2", appendToEnd: false, nextRowIdx: 0 });
  const upStore = makeStore();
  assert.equal(moveOrReorderTask(upStore, "T-4", upPlan.targetCol, upPlan.beforeTaskId, 10).changed, true);
  assert.deepEqual(
    upStore.tasks.filter((t) => t.column === "todo").map((t) => t.id),
    ["T-1", "T-4", "T-2", "T-3", "T-5"],
  );
  assert.deepEqual(
    upStore.tasks.filter((t) => visibleColIds.includes(t.id)).map((t) => t.id),
    ["T-4", "T-2"],
  );

  // Visible edges stay put when filtered
  assert.equal(planWithinColumnReorder(tasks, "T-2", -1, visibleColIds), null);
  assert.equal(planWithinColumnReorder(tasks, "T-4", 1, visibleColIds), null);
});

test("normalizeSubtasks normalizes entries, preserves unique ids, and enforces bounds", () => {
  assert.deepEqual(normalizeSubtasks(null), []);
  assert.deepEqual(normalizeSubtasks("not a list"), []);
  assert.deepEqual(normalizeSubtasks(["a", "b"]), [
    { id: "s1", text: "a", done: false },
    { id: "s2", text: "b", done: false },
  ]);

  const normalized = normalizeSubtasks([
    "  First   step  ",
    { id: "custom", text: "Second\tstep", done: true },
    { id: "custom", text: "Duplicate id" },
    { id: "s1", text: "Keeps s1" },
    { text: "   " },
    "",
    "x".repeat(MAX_SUBTASK_LENGTH + 25),
  ]);
  assert.deepEqual(normalized.slice(0, 4), [
    { id: "s2", text: "First step", done: false },
    { id: "custom", text: "Second step", done: true },
    { id: "s3", text: "Duplicate id", done: false },
    { id: "s1", text: "Keeps s1", done: false },
  ]);
  assert.equal(normalized[4].text.length, MAX_SUBTASK_LENGTH);
  assert.equal(normalized.length, 5);

  const many = Array.from({ length: MAX_TASK_SUBTASKS + 4 }, (_, index) => `step ${index}`);
  assert.equal(normalizeSubtasks(many).length, MAX_TASK_SUBTASKS);

  const coerced = normalizeSubtasks([{ text: "yes", done: "truthy" }, { text: "no", done: 0 }]);
  assert.deepEqual(coerced, [
    { id: "s1", text: "yes", done: true },
    { id: "s2", text: "no", done: false },
  ]);
});

test("summarizeSubtasks reports totals, remaining, and allDone state", () => {
  assert.deepEqual(summarizeSubtasks([]), { total: 0, done: 0, remaining: 0, allDone: false });
  assert.deepEqual(summarizeSubtasks(null), { total: 0, done: 0, remaining: 0, allDone: false });
  assert.deepEqual(summarizeSubtasks([{ done: true }, { done: false }, { done: true }]), {
    total: 3,
    done: 2,
    remaining: 1,
    allDone: false,
  });
  assert.deepEqual(summarizeSubtasks([{ done: true }, { done: true }]), {
    total: 2,
    done: 2,
    remaining: 0,
    allDone: true,
  });
});

test("toggleTaskSubtask flips done state, touches updatedAt, and handles missing targets", () => {
  const data = normalizeStore({
    tasks: [
      {
        id: "T-1",
        title: "One",
        updatedAt: 10,
        subtasks: [
          { id: "s1", text: "First" },
          { id: "s2", text: "Second", done: true },
        ],
      },
    ],
  });
  const toggled = toggleTaskSubtask(data, "T-1", "s1", 500);
  assert.equal(toggled.changed, true);
  assert.equal(toggled.task, data.tasks[0]);
  assert.equal(toggled.subtask.id, "s1");
  assert.equal(toggled.subtask.done, true);
  assert.equal(data.tasks[0].updatedAt, 500);

  const back = toggleTaskSubtask(data, "T-1", "s1", 600);
  assert.equal(back.changed, true);
  assert.equal(back.subtask.done, false);
  assert.equal(data.tasks[0].updatedAt, 600);

  assert.deepEqual(toggleTaskSubtask(data, "T-404", "s1", 700), { changed: false, task: null, subtask: null });
  assert.deepEqual(toggleTaskSubtask(data, "T-1", "s404", 700), { changed: false, task: null, subtask: null });
  assert.equal(data.tasks[0].updatedAt, 600);
});

test("duplicateTaskInStore deep-copies subtasks with every step reset to unchecked", () => {
  const store = normalizeStore({
    nextSeq: 2,
    tasks: [
      {
        id: "T-1",
        title: "One",
        subtasks: [
          { id: "s1", text: "First", done: true },
          { id: "s2", text: "Second" },
        ],
      },
    ],
  });
  const source = store.tasks[0];
  const copy = duplicateTaskInStore(store, "T-1", 1234);
  assert.deepEqual(copy.subtasks, [
    { id: "s1", text: "First", done: false },
    { id: "s2", text: "Second", done: false },
  ]);
  assert.notEqual(copy.subtasks, source.subtasks);
  assert.notEqual(copy.subtasks[0], source.subtasks[0]);
  assert.equal(source.subtasks[0].done, true);
});

test("matchesTaskSearch includes checklist item text", () => {
  const task = {
    id: "T-1",
    title: "Ship release",
    description: "Notes",
    tags: ["api"],
    subtasks: [
      { id: "s1", text: "Rotate signing keys", done: false },
      { id: "s2", text: "Update changelog", done: true },
    ],
  };
  assert.equal(matchesTaskSearch(task, "rotate"), true);
  assert.equal(matchesTaskSearch(task, "changelog ship"), true);
  assert.equal(matchesTaskSearch(task, "rotate #api"), true);
  assert.equal(matchesTaskSearch(task, "unrelated"), false);
});

test("summarizeStoreDiff registers subtask text and done-state edits as updates", () => {
  const base = {
    id: "T-1",
    title: "One",
    description: "",
    column: "todo",
    priority: "medium",
    role: "shell",
    spaceId: "",
    dependsOn: [],
    tags: [],
    subtasks: [{ id: "s1", text: "Step", done: false }],
  };
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, subtasks: [{ id: "s1", text: "Step", done: true }] }] }),
    { added: 0, removed: 0, updated: 1, reordered: false },
  );
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, subtasks: [{ id: "s1", text: "Renamed", done: false }] }] }),
    { added: 0, removed: 0, updated: 1, reordered: false },
  );
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, subtasks: [...base.subtasks, { id: "s2", text: "Next", done: false }] }] }),
    { added: 0, removed: 0, updated: 1, reordered: false },
  );
  assert.deepEqual(
    summarizeStoreDiff({ tasks: [base] }, { tasks: [{ ...base, subtasks: [] }] }),
    { added: 0, removed: 0, updated: 1, reordered: false },
  );
});

test("buildTaskLaunchPrompt combines description and unchecked checklist steps", () => {
  assert.equal(buildTaskLaunchPrompt({ id: "T-1", title: "One", description: "   ", subtasks: [] }), "");
  assert.equal(buildTaskLaunchPrompt({ id: "T-1", title: "One" }), "");
  assert.equal(
    buildTaskLaunchPrompt({
      id: "T-1",
      title: "One",
      description: "",
      subtasks: [{ id: "s1", text: "Done step", done: true }],
    }),
    "",
  );
  assert.equal(
    buildTaskLaunchPrompt({ id: "T-1", title: "One", description: "  Do it  ", subtasks: [] }),
    "T-1: One\n\nDo it",
  );
  assert.equal(
    buildTaskLaunchPrompt({
      id: "T-1",
      title: "One",
      description: "   ",
      subtasks: [
        { id: "s1", text: "First", done: false },
        { id: "s2", text: "Skipped", done: true },
        { id: "s3", text: "Second", done: false },
      ],
    }),
    "T-1: One\n\nChecklist:\n- [ ] First\n- [ ] Second",
  );
  assert.equal(
    buildTaskLaunchPrompt({
      id: "T-2",
      title: "Two",
      description: "Do it",
      subtasks: [
        { id: "s1", text: "First", done: false },
        { id: "s2", text: "Already done", done: true },
      ],
    }),
    "T-2: Two\n\nDo it\n\nChecklist:\n- [ ] First",
  );
});

test("buildReviewerPrompt includes checklist completion state only when subtasks exist", () => {
  const prompt = buildReviewerPrompt(
    {
      id: "T-1",
      title: "One",
      description: "Check it",
      subtasks: [
        { id: "s1", text: "Reproduce", done: true },
        { id: "s2", text: "Fix", done: false },
      ],
    },
    "Focus on edges",
  );
  assert.ok(prompt.includes("Checklist:"));
  assert.ok(prompt.includes("- [x] Reproduce"));
  assert.ok(prompt.includes("- [ ] Fix"));
  assert.ok(prompt.includes("Focus on edges"));

  const withoutSubtasks = buildReviewerPrompt({ id: "T-2", title: "Two", description: "Hi" });
  assert.equal(withoutSubtasks.includes("Checklist:"), false);
});

test("formatTaskMarkdown renders localized priority, tags, dependencies, and subtasks", () => {
  const task = {
    id: "T-1",
    title: "Fix login",
    column: "todo",
    priority: "high",
    tags: ["auth", "api"],
    dependsOn: ["T-2", "T-3"],
    subtasks: [
      { id: "s1", text: "Reproduce", done: true },
      { id: "s2", text: "Patch", done: false },
    ],
  };
  assert.equal(
    formatTaskMarkdown(task),
    [
      "- [ ] **T-1** Fix login · [High] #auth #api (depends on: T-2, T-3)",
      "  - [x] Reproduce",
      "  - [ ] Patch",
    ].join("\n"),
  );
  assert.equal(
    formatTaskMarkdown(task, { lang: "zh" }),
    [
      "- [ ] **T-1** Fix login · [高] #auth #api （前置依赖：T-2, T-3）",
      "  - [x] Reproduce",
      "  - [ ] Patch",
    ].join("\n"),
  );
  assert.equal(
    formatTaskMarkdown({ id: "T-2", title: "Done task", column: "done", priority: "low" }),
    "- [x] **T-2** Done task · [Low]",
  );
  assert.equal(formatTaskMarkdown(null), "");
  for (const lang of ["en", "zh"]) {
    const lines = formatTaskMarkdown(task, { lang }).split("\n");
    assert.ok(lines.every((line) => !/[ \t]+$/.test(line)), "no trailing whitespace");
  }
});

test("formatBoardMarkdown renders columns, filters, titles, and localized empty states", () => {
  const tasks = [
    { id: "T-1", title: "Todo item", column: "todo", priority: "high", tags: ["api"] },
    { id: "T-2", title: "Active item", column: "in_progress", priority: "medium" },
    {
      id: "T-3",
      title: "Done item",
      column: "done",
      priority: "low",
      subtasks: [{ id: "s1", text: "Verify", done: true }],
    },
  ];
  assert.equal(
    formatBoardMarkdown(tasks),
    [
      "# Herdr Kanban",
      "",
      "## Todo (1)",
      "- [ ] **T-1** Todo item · [High] #api",
      "",
      "## In Progress (1)",
      "- [ ] **T-2** Active item · [Medium]",
      "",
      "## Done (1)",
      "- [x] **T-3** Done item · [Low]",
      "  - [x] Verify",
    ].join("\n"),
  );
  assert.equal(
    formatBoardMarkdown(tasks, {
      lang: "zh",
      title: "我的看板",
      filterSummary: "标签 #api",
      columnKey: "todo",
    }),
    ["# 我的看板", "", "> 标签 #api", "", "## 待办 (1)", "- [ ] **T-1** Todo item · [高] #api"].join("\n"),
  );
  assert.equal(formatBoardMarkdown([], { lang: "en" }), "# Herdr Kanban\n\n_No tasks match the current view._");
  assert.equal(formatBoardMarkdown([], { lang: "zh" }), "# Herdr 看板\n\n_当前视图暂无任务。_");
  assert.equal(
    formatBoardMarkdown(tasks, { columnKey: "in_review" }),
    "# Herdr Kanban\n\n_No tasks match the current view._",
  );
  assert.equal(
    formatBoardMarkdown(tasks, { lang: "zh", title: "   " }).startsWith("# Herdr 看板"),
    true,
  );
});

test("normalizeTemplate and normalizeTemplates validate, dedupe, assign ids, and cap entries", () => {
  assert.equal(normalizeTemplate(null), null);
  assert.equal(normalizeTemplate([]), null);
  assert.equal(normalizeTemplate({ name: "   " }), null);

  const template = normalizeTemplate({
    name: "  Fix   Bug  ",
    priority: "urgent",
    tags: ["#bug", "BUG", "api"],
    description: "  Prompt notes  ",
    subtasks: [{ text: "Repro", done: true }, "Fix"],
  });
  assert.equal(template.id, "");
  assert.equal(template.name, "Fix Bug");
  assert.equal(template.priority, "medium");
  assert.equal(template.role, "");
  assert.deepEqual(template.tags, ["bug", "api"]);
  assert.equal(template.description, "Prompt notes");
  assert.deepEqual(template.subtasks, [
    { id: "s1", text: "Repro", done: false },
    { id: "s2", text: "Fix", done: false },
  ]);
  assert.equal(normalizeTemplate({ name: "Named" }, "fallback-id").id, "fallback-id");
  assert.equal(
    normalizeTemplate({ name: "a".repeat(MAX_TEMPLATE_NAME_LENGTH + 10) }).name.length,
    MAX_TEMPLATE_NAME_LENGTH,
  );
  assert.equal(normalizeTemplate({ name: "  Spaced  ", role: " claude " }).role, "claude");

  const templates = normalizeTemplates([
    { name: "Alpha", priority: "high", role: " claude ", tags: ["#ui"], subtasks: ["one", { text: "two", done: true }] },
    { id: "custom", name: "Beta" },
    { id: "custom", name: "Gamma" },
    { name: "ALPHA" },
    { name: "No id again" },
    { name: "x".repeat(50) },
  ]);
  assert.deepEqual(templates.map((item) => item.id), ["tpl-1", "custom", "tpl-2", "tpl-3"]);
  assert.deepEqual(templates.map((item) => item.name), ["Alpha", "Beta", "No id again", "x".repeat(36)]);
  assert.deepEqual(templates[0].subtasks, [
    { id: "s1", text: "one", done: false },
    { id: "s2", text: "two", done: false },
  ]);

  const preservingExplicit = normalizeTemplates([{ name: "First" }, { id: "tpl-1", name: "Second" }]);
  assert.deepEqual(
    preservingExplicit.map((item) => [item.id, item.name]),
    [
      ["tpl-2", "First"],
      ["tpl-1", "Second"],
    ],
  );

  const capped = normalizeTemplates(
    Array.from({ length: MAX_TASK_TEMPLATES + 5 }, (_, index) => ({ name: `Template ${index}` })),
  );
  assert.equal(capped.length, MAX_TASK_TEMPLATES);
  assert.equal(capped[0].id, "tpl-1");
  assert.equal(capped.at(-1).id, `tpl-${MAX_TASK_TEMPLATES}`);
  assert.deepEqual(normalizeTemplates(null), []);
});

test("getBuiltinTemplates returns localized starter presets with fresh unchecked checklists", () => {
  const en = getBuiltinTemplates("en");
  assert.equal(en.length, 3);
  assert.deepEqual(en.map((item) => item.id), ["builtin-bug", "builtin-review", "builtin-refactor"]);
  assert.deepEqual(en.map((item) => item.name), ["Bug Fix", "Code Review", "Refactor"]);
  assert.deepEqual(en.map((item) => item.priority), ["high", "medium", "low"]);
  assert.deepEqual(en.map((item) => item.tags), [["bug"], ["review"], ["refactor"]]);
  for (const item of en) {
    assert.equal(item.builtin, true);
    assert.ok(item.description.length > 0);
    assert.equal(item.subtasks.length, 3);
    assert.ok(item.subtasks.every((subtask) => subtask.done === false && subtask.text.length > 0));
  }

  const zh = getBuiltinTemplates("zh");
  assert.equal(zh.length, 3);
  assert.deepEqual(zh.map((item) => item.id), ["builtin-bug", "builtin-review", "builtin-refactor"]);
  assert.deepEqual(zh.map((item) => item.name), ["修复缺陷", "代码评审", "重构整理"]);
  for (const item of zh) {
    assert.equal(item.builtin, true);
    assert.ok(item.description.length > 0);
    assert.equal(item.subtasks.length, 3);
  }

  const first = getBuiltinTemplates("en");
  const second = getBuiltinTemplates("en");
  assert.notEqual(first[0], second[0]);
  first[0].subtasks[0].done = true;
  assert.equal(second[0].subtasks[0].done, false);
});

test("saveTaskTemplate creates, updates case-insensitively, rejects empty names, and enforces the cap", () => {
  const data = { tasks: [], archived: [] };
  assert.deepEqual(saveTaskTemplate(data, { name: "   " }), { ok: false, reason: "empty_name", template: null });

  const created = saveTaskTemplate(data, {
    name: "Bug Fix",
    priority: "high",
    role: "claude",
    tags: ["#bug", "bug"],
    description: "  Reproduce and fix  ",
    subtasks: [{ text: "Repro", done: true }, "Fix"],
  });
  assert.equal(created.ok, true);
  assert.equal(created.updated, false);
  assert.equal(created.template.id, "tpl-1");
  assert.equal(created.template.name, "Bug Fix");
  assert.equal(created.template.priority, "high");
  assert.equal(created.template.role, "claude");
  assert.deepEqual(created.template.tags, ["bug"]);
  assert.equal(created.template.description, "Reproduce and fix");
  assert.deepEqual(created.template.subtasks, [
    { id: "s1", text: "Repro", done: false },
    { id: "s2", text: "Fix", done: false },
  ]);
  assert.equal(data.templates.length, 1);
  assert.equal(data.templates[0], created.template);

  const second = saveTaskTemplate(data, { name: "Review" });
  assert.equal(second.ok, true);
  assert.equal(second.updated, false);
  assert.equal(second.template.id, "tpl-2");
  assert.equal(data.templates.length, 2);

  const updatedByName = saveTaskTemplate(data, { name: "bug fix", priority: "low", description: "Changed" });
  assert.equal(updatedByName.ok, true);
  assert.equal(updatedByName.updated, true);
  assert.equal(updatedByName.template.id, "tpl-1");
  assert.equal(updatedByName.template.priority, "low");
  assert.equal(updatedByName.template.description, "Changed");
  assert.equal(data.templates.length, 2);

  const updatedById = saveTaskTemplate(data, { id: "tpl-2", name: "Review v2", priority: "high" });
  assert.equal(updatedById.ok, true);
  assert.equal(updatedById.updated, true);
  assert.equal(updatedById.template.id, "tpl-2");
  assert.equal(updatedById.template.name, "Review v2");
  assert.equal(data.templates.length, 2);

  const full = { templates: normalizeTemplates(Array.from({ length: MAX_TASK_TEMPLATES }, (_, index) => ({ name: `T${index}` }))) };
  const limited = saveTaskTemplate(full, { name: "One too many" });
  assert.deepEqual(limited, { ok: false, reason: "limit", template: null });
  assert.equal(full.templates.length, MAX_TASK_TEMPLATES);
  const stillUpdates = saveTaskTemplate(full, { name: "t0", priority: "high" });
  assert.equal(stillUpdates.ok, true);
  assert.equal(stillUpdates.updated, true);
  assert.equal(full.templates.length, MAX_TASK_TEMPLATES);
});

test("deleteTaskTemplate removes matching templates and reports missing entries", () => {
  const data = {
    templates: normalizeTemplates([
      { id: "a", name: "Alpha" },
      { id: "b", name: "Beta" },
    ]),
  };
  const removed = deleteTaskTemplate(data, "a");
  assert.equal(removed.changed, true);
  assert.equal(removed.removed.id, "a");
  assert.deepEqual(data.templates.map((item) => item.id), ["b"]);

  assert.deepEqual(deleteTaskTemplate(data, "missing"), { changed: false, removed: null });
  assert.deepEqual(deleteTaskTemplate(null, "a"), { changed: false, removed: null });
  assert.deepEqual(deleteTaskTemplate({}, "a"), { changed: false, removed: null });
});

test("applyTemplateToDraft applies allowed fields, role fallbacks, and fresh unchecked subtasks", () => {
  const template = {
    priority: "high",
    role: "codex",
    tags: ["#impl", "impl"],
    description: "Do it",
    subtasks: [{ id: "s1", text: "Step", done: true }],
  };
  const applied = applyTemplateToDraft(template, { priority: "low", role: "claude" }, ["claude", "codex"]);
  assert.deepEqual(applied, {
    priority: "high",
    role: "codex",
    tags: ["impl"],
    description: "Do it",
    subtasks: [{ id: "s1", text: "Step", done: false }],
  });
  assert.notEqual(applied.subtasks, template.subtasks);
  assert.notEqual(applied.subtasks[0], template.subtasks[0]);

  assert.equal(applyTemplateToDraft(template, { role: "claude" }, ["claude"]).role, "claude");
  assert.equal(applyTemplateToDraft(template, { role: "claude" }, []).role, "claude");
  assert.equal(applyTemplateToDraft({ ...template, role: "shell" }, { role: "claude" }, []).role, "shell");
  assert.equal(applyTemplateToDraft(template, {}, []).role, "shell");

  const fallback = applyTemplateToDraft(
    { priority: "urgent", tags: "bad", description: null, subtasks: "bad" },
    { priority: "low", role: "claude" },
    [],
  );
  assert.deepEqual(fallback, {
    priority: "low",
    role: "claude",
    tags: [],
    description: "",
    subtasks: [],
  });
  assert.equal(applyTemplateToDraft({ priority: "urgent" }, {}).priority, "medium");

  const builtin = getBuiltinTemplates("en")[0];
  const fromBuiltin = applyTemplateToDraft(builtin, { role: "claude" }, ["claude"]);
  assert.equal(fromBuiltin.priority, "high");
  assert.deepEqual(fromBuiltin.tags, ["bug"]);
  assert.equal(fromBuiltin.role, "claude");
  assert.equal(fromBuiltin.subtasks.length, 3);
  assert.ok(fromBuiltin.subtasks.every((subtask) => subtask.done === false));
});

test("normalizeStore preserves templates and hasStoreContentChanged detects template edits", () => {
  const store = normalizeStore({
    tasks: [{ id: "T-1", title: "One", subtasks: ["Step one"] }],
    templates: [
      {
        name: "My Template",
        priority: "high",
        tags: ["#x"],
        subtasks: ["a", { text: "b", done: true }],
      },
    ],
  });
  assert.deepEqual(store.tasks[0].subtasks, [{ id: "s1", text: "Step one", done: false }]);
  assert.deepEqual(store.templates, [
    {
      id: "tpl-1",
      name: "My Template",
      priority: "high",
      role: "",
      tags: ["x"],
      description: "",
      subtasks: [
        { id: "s1", text: "a", done: false },
        { id: "s2", text: "b", done: false },
      ],
    },
  ]);

  const legacy = normalizeStore({ tasks: [{ id: "T-1", title: "Legacy" }] });
  assert.deepEqual(legacy.templates, []);
  assert.deepEqual(legacy.tasks[0].subtasks, []);
  assert.deepEqual(normalizeStore(null).templates, []);

  const base = normalizeStore({ tasks: [], templates: [{ name: "Alpha" }] });
  assert.equal(hasStoreContentChanged(base, cloneStoreSnapshot(base)), false);

  const renamed = cloneStoreSnapshot(base);
  renamed.templates[0].name = "Beta";
  assert.equal(hasStoreContentChanged(base, renamed), true);

  const added = cloneStoreSnapshot(base);
  added.templates.push(normalizeTemplate({ id: "tpl-2", name: "Gamma" }));
  assert.equal(hasStoreContentChanged(base, added), true);

  const removed = cloneStoreSnapshot(base);
  removed.templates = [];
  assert.equal(hasStoreContentChanged(base, removed), true);
});

