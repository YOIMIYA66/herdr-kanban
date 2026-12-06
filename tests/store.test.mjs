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
