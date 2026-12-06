import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeStore,
  wouldCycle,
  moveOrReorderTask,
  filterTasks,
  archiveDoneTasks,
  formatElapsedAge,
  resolveLiveElapsedSince,
  normalizeWorkspaceMode,
  normalizeDensity,
  WORKSPACE_MODES,
  sanitizeDependencies,
  fingerprintText,
  summarizeStoreDiff,
  AI_PLAN_MODES,
  normalizeAiPlanMode,
  buildAiPlannerPrompt,
} from "../mods/kanban/store.js";
import { DICT, tr } from "../mods/kanban/i18n.js";

test("i18n en and zh dictionaries have identical key sets", () => {
  const enKeys = Object.keys(DICT.en).sort();
  const zhKeys = Object.keys(DICT.zh).sort();
  assert.deepEqual(zhKeys, enKeys);
  assert.equal(tr("zh", "blockedBy", { deps: "T-1" }), "等待前置：T-1");
  assert.equal(tr("en", "blockedBy", { deps: "T-1" }), "Waiting on T-1");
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
