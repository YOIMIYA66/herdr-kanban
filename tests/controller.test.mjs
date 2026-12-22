import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeStore,
  cloneStoreSnapshot,
  archiveSingleTask,
  MAX_TASK_SUBTASKS,
  MAX_TASK_TEMPLATES,
} from "../mods/kanban/store.js";
import { loadKanbanModule } from "./helpers.mjs";

test("card-menu move and run completions stay silent after the view closes", async () => {
  const runtimeKey = "__kanbanDisposedViewTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);

  try {
    const task = {
      id: "T-1",
      title: "Ship fix",
      description: "",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "",
      spaceName: "",
      folder: "/work/herdr",
      dependsOn: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const runtime = {
      raw: "",
      writes: 0,
      props: () => ({ lang: "en" }),
      shared: () => undefined,
      setShared: () => {},
      checking: () => false,
      appHome: () => "/tmp",
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_path, text) => {
        runtime.raw = text;
        runtime.writes += 1;
      },
      spaces: () => [],
      panes: () => [],
      knownAgents: async () => [],
      layout: () => ({}),
      run: () => {},
      notify: () => {},
    };
    globalThis[runtimeKey] = runtime;
    const jobs = [];
    let notifications = 0;
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => { notifications += 1; },
    };
    const makeMenuView = () => {
      const view = new Kanban();
      view.role = "card-menu";
      view.store = { tasks: [] };
      view.executors = [];
      return view;
    };
    const resetStore = () => {
      runtime.raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [{ ...task }], archived: [] });
      runtime.writes = 0;
    };

    resetStore();
    const moveView = makeMenuView();
    moveView.moveTask(cx, task.id, "done");
    assert.equal(jobs.length, 1);
    moveView.close();
    await jobs.shift()(cx);
    assert.equal(runtime.writes, 1);
    assert.equal(notifications, 0);

    resetStore();
    const runView = makeMenuView();
    runView.runOrFocusTask(cx, task, null, []);
    assert.equal(jobs.length, 1);
    runView.close();
    await jobs.shift()(cx);
    assert.equal(runtime.writes, 1);
    assert.equal(notifications, 0);

    // Also verify all four card-menu mutation failure paths stay silent when disposed
    const missingTask = { ...task, id: "T-404" };
    for (const invoke of [
      (v) => v.setCardMenuPriority(cx, missingTask, "high"),
      (v) => v.duplicateCardMenuTask(cx, missingTask),
      (v) => v.unlinkCardMenuTask(cx, missingTask),
      (v) => {
        v.confirmDelete = true;
        v.deleteCardMenuTask(cx, missingTask);
      },
    ]) {
      resetStore();
      const v = makeMenuView();
      invoke(v);
      assert.equal(jobs.length, 1);
      v.close();
      await jobs.shift()(cx);
      assert.equal(notifications, 0);
    }

    resetStore();
    const overlays = [];
    const commands = [];
    let clipboard = "";
    runtime.spaces = () => [{ id: "space-1", name: "Herdr", active: true, folder: "/work/herdr", tabs: [] }];
    runtime.openOverlay = (options) => overlays.push(options);
    runtime.run = (command, args) => commands.push({ command, args });
    cx.write_to_clipboard = (text) => { clipboard = text; };
    const worktreeView = makeMenuView();
    worktreeView.launchInWorktree(cx, { ...task, description: "Inspect the parser" });
    assert.equal(jobs.length, 1);
    worktreeView.close();
    await jobs.shift()(cx);
    assert.equal(runtime.writes, 1);
    assert.equal(clipboard, "Inspect the parser");
    assert.equal(overlays.length, 1);
    assert.equal(overlays[0].mod, "worktree");
    assert.equal(overlays[0].props.space, "space-1");
    assert.equal(overlays[0].props.branch, "task/t-1-ship-fix");
    assert.equal(JSON.parse(runtime.raw).tasks[0].tabName, "T-1 Ship fix");

    resetStore();
    const handoffView = makeMenuView();
    handoffView.role = "handoff";
    handoffView.handoffTask = task;
    handoffView.handoffRole = "codex";
    handoffView.handoffNote = "Focus on edge cases";
    handoffView.handoffOpenChanges = false;
    handoffView.handoffBusy = false;
    handoffView.executors = [{ key: "codex", name: "Codex", installed: true, run: ["codex"] }];
    handoffView.startHandoff(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    const handedOff = JSON.parse(runtime.raw).tasks[0];
    assert.equal(handedOff.column, "in_review");
    assert.equal(handedOff.role, "codex");
    assert.equal(handedOff.runCount, 1);
    assert.equal(handedOff.tabName, "T-1 [Review] Ship fix");
    const launch = commands.find((entry) => entry.command === "tab.new");
    assert.equal(launch.args.name, handedOff.tabName);
    assert.ok(launch.args.task.includes("Focus on edge cases"));
    assert.equal(launch.args.focus, true);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("board undo stack records unified mutations and survives dismissal and failed writes", async () => {
  const runtimeKey = "__kanbanUnifiedUndoTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);

  try {
    const sharedValues = {};
    const mutationWrites = [];
    const notifications = [];
    let runtimeRuns = 0;
    const runtime = {
      raw: "",
      failWrites: false,
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => {
        sharedValues[key] = value;
        if (key === "kanban.lastMutation") mutationWrites.push(value);
      },
      checking: () => false,
      appHome: () => "/tmp",
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_path, text) => {
        if (runtime.failWrites) throw new Error("write failed");
        runtime.raw = text;
      },
      spaces: () => [],
      panes: () => [],
      agents: () => [],
      terminals: () => [],
      run: () => { runtimeRuns += 1; },
      notify: (notice) => notifications.push(notice),
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const timers = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      sleep: async () => {},
      timer: {
        after: (duration, callback) => {
          const timer = {
            duration,
            callback,
            cancelled: false,
            cancel() { this.cancelled = true; },
          };
          timers.push(timer);
          return timer;
        },
      },
    };
    const runNext = async () => {
      assert.equal(jobs.length, 1);
      await jobs.shift()(cx);
    };
    const initial = normalizeStore({
      nextSeq: 2,
      tasks: [{
        id: "T-1",
        title: "Ship fix",
        description: "",
        column: "todo",
        priority: "medium",
        role: "shell",
        dependsOn: [],
        createdAt: 1,
        updatedAt: 1,
      }],
      archived: [],
    });
    runtime.raw = `${JSON.stringify(initial, null, 2)}\n`;

    const board = new Kanban();
    Object.assign(board, {
      role: "board",
      store: normalizeStore(initial),
      disposed: false,
      loading: false,
      lastKnownRaw: null,
      undoStack: [],
      undoBanner: null,
      undoBannerTimer: null,
      undoing: false,
      lastRecordedRev: 0,
      lastRev: 0,
      hasLoadedStore: false,
      watchingChange: false,
      redoStack: [],
    });
    board.applyLoadedStore(normalizeStore(initial), runtime.raw, cx, { rev: 0 });
    assert.equal(board.undoStack.length, 0);

    board.moveTask(cx, "T-1", "done");
    await runNext();
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move"]);
    assert.equal(board.store.tasks[0].column, "done");
    assert.equal(board.undoBanner.kind, "move");

    const localBanner = board.undoBanner;
    await board.handleExternalChange(cx);
    assert.equal(board.undoStack.length, 1);
    assert.equal(board.undoBanner, localBanner);
    assert.equal(board.lastKnownRaw, runtime.raw);

    const editor = new Kanban();
    Object.assign(editor, {
      role: "editor",
      disposed: false,
      saving: false,
      editingId: "T-1",
      editingTask: board.store.tasks[0],
      titleText: "Edited task",
      descText: "Editor notes",
      colValue: "done",
      prioValue: "high",
      roleValue: "shell",
      spaceIdValue: "",
      dependsOn: [],
      unlinkRequested: false,
    });
    editor.saveEditor(cx);
    await runNext();
    board.load(cx);
    await runNext();
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move", "edit"]);
    assert.equal(board.store.tasks[0].title, "Edited task");

    const external = cloneStoreSnapshot(board.store);
    external.tasks[0].column = "in_review";
    external.tasks[0].description = "External notes";
    runtime.raw = `${JSON.stringify(external, null, 2)}\n`;
    await board.handleExternalChange(cx);
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move", "edit", "external"]);
    assert.equal(board.store.tasks[0].column, "in_review");

    board.dismissUndoBanner(cx);
    assert.equal(board.undoBanner, null);
    assert.equal(board.undoStack.length, 3);

    board.undoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks[0].title, "Edited task");
    assert.equal(board.store.tasks[0].column, "done");
    assert.equal(board.store.tasks[0].description, "Editor notes");
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move", "edit"]);
    assert.equal(board.undoBanner.kind, "edit");
    assert.equal(timers.at(-1).duration, 6_000);

    board.undoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks[0].title, "Ship fix");
    assert.equal(board.store.tasks[0].column, "done");
    assert.equal(board.store.tasks[0].description, "");
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move"]);

    board.undoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks[0].title, "Ship fix");
    assert.equal(board.store.tasks[0].column, "todo");
    assert.equal(board.undoStack.length, 0);
    assert.equal(board.undoBanner.undid, true);
    assert.equal(board.undoBanner.kind, "move");
    // Each undo appends its pre-undo snapshot, so redo replays the most recent action first
    assert.deepEqual(board.redoStack.map((entry) => entry.kind), ["external", "edit", "move"]);
    assert.equal(board.undoStack.some((entry) => entry.kind === "undo"), false);
    assert.equal(runtimeRuns, 0);
    assert.equal(notifications.at(-1).body, "Undid: Move task T-1.");

    assert.equal(mutationWrites.length, 5);
    for (const metadata of mutationWrites) {
      assert.deepEqual(Object.keys(metadata).sort(), ["count", "id", "kind", "rev"]);
      assert.equal("snapshot" in metadata, false);
      assert.equal("tasks" in metadata, false);
      assert.equal("archived" in metadata, false);
    }
    assert.equal(mutationWrites.at(-1).kind, "undo");

    board.redoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks[0].title, "Ship fix");
    assert.equal(board.store.tasks[0].column, "done");
    assert.equal(board.store.tasks[0].description, "");
    assert.deepEqual(board.redoStack.map((entry) => entry.kind), ["external", "edit"]);
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move"]);
    assert.equal(board.undoBanner.kind, "move");
    assert.equal(timers.at(-1).duration, 6_000);
    assert.equal(mutationWrites.at(-1).kind, "redo");
    assert.equal(board.undoStack.some((entry) => entry.kind === "redo"), false);
    assert.equal(notifications.at(-1).body, "Redid: Move task T-1.");

    board.redoLastChange(cx);
    await runNext();
    board.redoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks[0].title, "Edited task");
    assert.equal(board.store.tasks[0].column, "in_review");
    assert.equal(board.store.tasks[0].description, "External notes");
    assert.equal(board.redoStack.length, 0);
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move", "edit", "external"]);
    assert.equal(runtimeRuns, 0);
    board.redoLastChange(cx);
    assert.equal(jobs.length, 0);

    board.undoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks[0].column, "done");
    assert.deepEqual(board.redoStack.map((entry) => entry.kind), ["external"]);
    assert.deepEqual(board.undoStack.map((entry) => entry.kind), ["move", "edit"]);

    const beforeFailedRedo = cloneStoreSnapshot(board.store);
    const undoBeforeFailedRedo = JSON.parse(JSON.stringify(board.undoStack));
    const redoBeforeFailedRedo = JSON.parse(JSON.stringify(board.redoStack));
    runtime.failWrites = true;
    board.redoLastChange(cx);
    await runNext();
    assert.deepEqual(board.redoStack, redoBeforeFailedRedo);
    assert.deepEqual(board.undoStack, undoBeforeFailedRedo);
    assert.deepEqual(board.store, beforeFailedRedo);
    assert.equal(board.undoing, false);
    assert.equal(notifications.at(-1).title, "Kanban save failed");
    runtime.failWrites = false;

    board.moveTask(cx, "T-1", "in_progress");
    await runNext();
    assert.equal(board.redoStack.length, 0);
    assert.equal(board.undoStack.length, 3);
    const beforeFailedUndo = cloneStoreSnapshot(board.store);
    runtime.failWrites = true;
    board.undoLastChange(cx);
    await runNext();
    assert.equal(board.undoStack.length, 3);
    assert.equal(board.undoStack.at(-1).kind, "move");
    assert.equal(board.redoStack.length, 0);
    assert.deepEqual(board.store, beforeFailedUndo);
    assert.equal(board.undoing, false);
    assert.equal(notifications.at(-1).title, "Kanban save failed");
    assert.equal(runtimeRuns, 0);
    runtime.failWrites = false;

    board.moveTask(cx, "T-1", "done");
    await runNext();
    board.archiveDone(cx);
    assert.equal(jobs.length, 0);
    assert.equal(board.confirmArchive, true);
    board.archiveDone(cx);
    await runNext();
    assert.equal(board.store.tasks.length, 0);
    assert.equal(board.undoStack.at(-1).kind, "archive");
    assert.equal(board.undoStack.at(-1).count, 1);
    board.undoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks.length, 1);
    assert.equal(board.store.tasks[0].column, "done");
    assert.equal(notifications.at(-1).body, "Undid: Archive completed tasks (1).");
    assert.deepEqual(board.redoStack.map((entry) => entry.kind), ["archive"]);
    board.redoLastChange(cx);
    await runNext();
    assert.equal(board.store.tasks.length, 0);
    assert.equal(notifications.at(-1).body, "Redid: Archive completed tasks (1).");
    assert.equal(runtimeRuns, 0);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("space-picker open folder delegates through shared request and board opens it once", async () => {
  const runtimeKey = "__kanbanOpenFolderReqTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { OPEN_FOLDER_REQ_KEY } = await importModule("ui");
    const sharedValues = {};
    const closeCalls = [];
    const runs = [];
    let pickFolderCalls = 0;
    let pickFolderResult = "/work/picked";
    const runtime = {
      props: () => ({ lang: "en", overlay: "ov-picker" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      closeOverlay: (id) => closeCalls.push(id),
      pickFolder: async () => { pickFolderCalls += 1; return pickFolderResult; },
      run: (command, args) => runs.push({ command, args }),
    };
    globalThis[runtimeKey] = runtime;

    const picker = new Kanban();
    picker.role = "space-picker";
    picker.activateSpaceEntry({ kind: "open_folder" }, "ov-picker", "en");
    assert.deepEqual(closeCalls, ["ov-picker"]);
    assert.equal(pickFolderCalls, 0);
    const req = sharedValues[OPEN_FOLDER_REQ_KEY];
    assert.equal(typeof req, "number");
    assert.ok(req > 0);

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };

    const header = new Kanban();
    header.role = "header";
    header.lastRev = 0;
    header.lastSearchFocus = 0;
    header.lastBoardFocus = 0;
    header.syncIfStale(cx);
    assert.equal(jobs.length, 0);

    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.loading = false;
    board.pickingFolder = false;
    board.lastOpenFolderReq = 0;
    board.lastBoardFocus = 0;
    board.lastRev = 0;
    board.syncIfStale(cx);
    assert.equal(jobs.length, 1);
    assert.equal(board.pickingFolder, true);
    assert.equal(board.lastOpenFolderReq, req);
    board.syncIfStale(cx);
    assert.equal(jobs.length, 1);

    await jobs.shift()();
    assert.equal(pickFolderCalls, 1);
    assert.deepEqual(runs, [{ command: "space.new", args: { folder: "/work/picked", machine: "" } }]);
    assert.equal(board.pickingFolder, false);

    board.syncIfStale(cx);
    assert.equal(jobs.length, 0);

    for (const cancelled of [null, ""]) {
      pickFolderResult = cancelled;
      sharedValues[OPEN_FOLDER_REQ_KEY] = Number(sharedValues[OPEN_FOLDER_REQ_KEY]) + 1;
      board.syncIfStale(cx);
      assert.equal(jobs.length, 1);
      await jobs.shift()();
      assert.equal(pickFolderCalls, cancelled === null ? 2 : 3);
      assert.deepEqual(runs, [{ command: "space.new", args: { folder: "/work/picked", machine: "" } }]);
      assert.equal(board.pickingFolder, false);
    }

    runtime.pickFolder = async () => {
      pickFolderCalls += 1;
      throw new Error("picker unavailable");
    };
    sharedValues[OPEN_FOLDER_REQ_KEY] = Number(sharedValues[OPEN_FOLDER_REQ_KEY]) + 1;
    board.syncIfStale(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()();
    assert.equal(pickFolderCalls, 4);
    assert.equal(board.pickingFolder, false);
    assert.deepEqual(runs, [{ command: "space.new", args: { folder: "/work/picked", machine: "" } }]);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("card-menu moveTask waits for write before closing overlay and guards menuBusy", async () => {
  const runtimeKey = "__kanbanMoveOverlayTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const task = {
      id: "T-1",
      title: "Ship fix",
      description: "",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "",
      spaceName: "",
      folder: "/work/herdr",
      dependsOn: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const sharedValues = {};
    const closeCalls = [];
    const runtime = {
      raw: "",
      props: () => ({ lang: "en", overlay: "ov-menu" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_path, text) => { runtime.raw = text; },
      closeOverlay: (id) => closeCalls.push(id),
      notify: () => {},
    };
    globalThis[runtimeKey] = runtime;
    const resetStore = () => {
      runtime.raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [{ ...task }], archived: [] });
    };
    const makeView = (disposed = false) => {
      const view = new Kanban();
      view.role = "card-menu";
      view.store = { tasks: [] };
      view.executors = [];
      view.menuBusy = false;
      view.disposed = disposed;
      return view;
    };
    const jobs = [];
    let notifications = 0;
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => { notifications += 1; },
    };

    resetStore();
    let releaseWrite;
    const writeGate = new Promise((resolve) => { releaseWrite = resolve; });
    let markWriteStarted;
    const writeStarted = new Promise((resolve) => { markWriteStarted = resolve; });
    runtime.writeTextFile = async (_path, text) => {
      markWriteStarted();
      await writeGate;
      runtime.raw = text;
    };
    const view = makeView();
    view.moveTask(cx, task.id, "done", null, "ov-menu");
    assert.equal(view.menuBusy, true);
    assert.equal(jobs.length, 1);
    const run = jobs.shift();
    const pending = run(cx);
    await writeStarted;
    assert.deepEqual(closeCalls, []);
    view.moveTask(cx, task.id, "todo", null, "ov-menu");
    assert.equal(jobs.length, 0);
    assert.equal(view.menuBusy, true);
    releaseWrite();
    await pending;
    assert.deepEqual(closeCalls, ["ov-menu"]);
    assert.equal(view.menuBusy, false);
    assert.equal(JSON.parse(runtime.raw).tasks[0].column, "done");

    resetStore();
    closeCalls.length = 0;
    notifications = 0;
    runtime.writeTextFile = async () => { throw new Error("write failed"); };
    const failView = makeView();
    failView.moveTask(cx, task.id, "done", null, "ov-menu");
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.deepEqual(closeCalls, []);
    assert.equal(failView.menuBusy, false);
    assert.equal(notifications, 1);

    resetStore();
    closeCalls.length = 0;
    notifications = 0;
    runtime.writeTextFile = async (_path, text) => { runtime.raw = text; };
    const disposedView = makeView(true);
    disposedView.moveTask(cx, task.id, "done", null, "ov-menu");
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.deepEqual(closeCalls, []);
    assert.equal(notifications, 0);
    assert.equal(disposedView.menuBusy, false);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("runOrFocusTask prevents duplicate concurrent launches and refuses stale done/blocked card-menu runs", async () => {
  const runtimeKey = "__kanbanRunGuardTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const runs = [];
    const notices = [];
    const closed = [];
    const runtime = {
      raw: "",
      props: () => ({ lang: "en", overlay: "ov-menu" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "s1", name: "acme", active: true, folder: "/work/acme", tabs: [] }],
      panes: () => [],
      layout: () => ({}),
      run: (cmd, args) => runs.push({ cmd, args }),
      closeOverlay: (id) => closed.push(id),
      notify: (msg) => notices.push(msg),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const baseTask = {
      id: "T-2",
      title: "Ship fix",
      description: "Check race",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "s1",
      spaceName: "acme",
      folder: "/work/acme",
      dependsOn: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const makeView = (role = "board") => {
      const v = new Kanban();
      v.role = role;
      v.disposed = false;
      v.runBusy = false;
      v.menuBusy = false;
      v.skipBoardRefocusOnClose = false;
      v.store = { version: 2, nextSeq: 3, tasks: [], archived: [] };
      v.executors = [];
      return v;
    };

    // 1. Re-entrancy guard blocks duplicate concurrent launch
    runtime.raw = JSON.stringify({ version: 2, nextSeq: 3, tasks: [{ ...baseTask }], archived: [] });
    let releaseWrite;
    const writeGate = new Promise((resolve) => { releaseWrite = resolve; });
    runtime.writeTextFile = async (_p, text) => {
      await writeGate;
      runtime.raw = text;
    };
    const boardView = makeView("board");
    boardView.runOrFocusTask(cx, baseTask, null, []);
    boardView.runOrFocusTask(cx, baseTask, null, []);
    assert.equal(jobs.length, 1);
    assert.equal(boardView.runBusy, true);
    const pending = jobs.shift()(cx);
    releaseWrite();
    await pending;
    assert.equal(boardView.runBusy, false);
    assert.equal(runs.filter((r) => r.cmd === "tab.new").length, 1);
    assert.equal(JSON.parse(runtime.raw).tasks[0].runCount, 1);
    assert.equal(JSON.parse(runtime.raw).tasks[0].column, "in_progress");

    // 2. Stale card-menu snapshot cannot revert an externally completed done task
    runs.length = 0;
    closed.length = 0;
    runtime.writeTextFile = async (_p, text) => { runtime.raw = text; };
    runtime.raw = JSON.stringify({
      version: 2,
      nextSeq: 3,
      tasks: [{ ...baseTask, column: "done" }],
      archived: [],
    });
    const menuViewDone = makeView("card-menu");
    menuViewDone.runOrFocusTask(cx, baseTask, null, [], "ov-menu");
    await jobs.shift()(cx);
    assert.equal(runs.filter((r) => r.cmd === "tab.new").length, 0);
    assert.equal(JSON.parse(runtime.raw).tasks[0].column, "done");
    assert.deepEqual(closed, ["ov-menu"]);

    // 3. Stale card-menu snapshot re-checks freshly added unmet dependencies before spawning
    runs.length = 0;
    notices.length = 0;
    closed.length = 0;
    runtime.raw = JSON.stringify({
      version: 2,
      nextSeq: 3,
      tasks: [
        { ...baseTask, id: "T-1", title: "Blocker", column: "todo" },
        { ...baseTask, dependsOn: ["T-1"] },
      ],
      archived: [],
    });
    const menuViewBlocked = makeView("card-menu");
    menuViewBlocked.runOrFocusTask(cx, baseTask, null, [], "ov-menu");
    await jobs.shift()(cx);
    assert.equal(runs.filter((r) => r.cmd === "tab.new").length, 0);
    assert.equal(notices.length, 1);
    assert.match(notices[0].body, /T-1/);
    assert.deepEqual(closed, ["ov-menu"]);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("saveEditor enforces DAG dependency guardrail and clears stale folder when unbinding space", async () => {
  const runtimeKey = "__kanbanSaveEditorGuardTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const closed = [];
    const runtime = {
      raw: "",
      props: () => ({ lang: "en", overlay: "ov-ed" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "s1", name: "acme", active: true, folder: "/work/acme", tabs: [] }],
      panes: () => [],
      closeOverlay: (id) => closed.push(id),
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    runtime.raw = JSON.stringify({
      version: 2,
      nextSeq: 3,
      tasks: [
        { id: "T-1", title: "First", column: "todo", priority: "high", role: "shell", spaceId: "s1", spaceName: "acme", folder: "/work/acme", dependsOn: [], tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Second", column: "todo", priority: "medium", role: "shell", spaceId: "s1", spaceName: "acme", folder: "/work/acme", dependsOn: ["T-1"], tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
      ],
      archived: [],
    });

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const editor = new Kanban();
    editor.role = "editor";
    editor.disposed = false;
    editor.saving = false;
    editor.editingId = "T-2";
    editor.titleText = "Second";
    editor.descText = "";
    editor.colValue = "in_progress";
    editor.prioValue = "medium";
    editor.roleValue = "shell";
    editor.spaceIdValue = "";
    editor.dependsOn = ["T-1"];
    editor.unlinkRequested = false;
    editor.error = "";

    // Moving to in_progress with unmet T-1 is rejected in-place without closing or mutating
    editor.saveEditor(cx);
    await jobs.shift()(cx);
    assert.equal(editor.saving, false);
    assert.match(editor.error, /T-1/);
    assert.deepEqual(closed, []);
    assert.equal(JSON.parse(runtime.raw).tasks[1].column, "todo");
    assert.equal(JSON.parse(runtime.raw).tasks[1].folder, "/work/acme");

    // Staying in todo and switching Space back to Active space clears stale folder
    editor.colValue = "todo";
    editor.saveEditor(cx);
    await jobs.shift()(cx);
    assert.equal(editor.saving, false);
    assert.equal(editor.error, "");
    assert.deepEqual(closed, ["ov-ed"]);
    const updatedTask = JSON.parse(runtime.raw).tasks[1];
    assert.equal(updatedTask.spaceId, "");
    assert.equal(updatedTask.folder, "");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("deleteEditorTask skips closeLinkedTerminal when task was already deleted and auto-resets confirmDelete", async () => {
  const runtimeKey = "__kanbanDeleteEditorGuardTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const runs = [];
    const closed = [];
    const timers = [];
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 2, tasks: [], archived: [] }),
      props: () => ({ lang: "en", overlay: "ov-ed" }),
      shared: () => undefined,
      setShared: () => {},
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "s1", name: "acme", active: true, tabs: [{ id: "tab-1", name: "T-1 Gone" }] }],
      panes: () => [{ tab: "tab-1", terminal: "term-1" }],
      agents: () => [],
      terminals: () => [{ address: "term-1", status: "idle" }],
      run: (cmd, args) => runs.push({ cmd, args }),
      closeOverlay: (id) => closed.push(id),
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      timer: {
        after: (ms, fn) => {
          const entry = { ms, fn, cancelled: false, cancel() { this.cancelled = true; } };
          timers.push(entry);
          return entry;
        },
      },
    };
    const editor = new Kanban();
    editor.role = "editor";
    editor.disposed = false;
    editor.saving = false;
    editor.confirmDelete = false;
    editor.confirmDeleteTimer = null;
    editor.editingId = "T-1";
    editor.editingTask = { id: "T-1", title: "Gone", tabName: "T-1 Gone", spaceId: "s1" };

    // First click arms confirmDelete and schedules 3500ms reset
    editor.deleteEditorTask(cx);
    assert.equal(editor.confirmDelete, true);
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 3500);
    timers[0].fn(cx);
    assert.equal(editor.confirmDelete, false);

    // Confirm delete when task is already absent from disk must NOT close linked terminal
    editor.deleteEditorTask(cx);
    editor.deleteEditorTask(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(runs.length, 0);
    assert.deepEqual(closed, ["ov-ed"]);
    assert.equal(editor.saving, false);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("setCardMenuPriority skips redundant writes when clicking the active priority", async () => {
  const runtimeKey = "__kanbanMenuPrioNoopTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    let writeCalls = 0;
    const runtime = {
      raw: JSON.stringify({
        version: 2,
        nextSeq: 2,
        tasks: [{ id: "T-1", title: "One", column: "todo", priority: "high", role: "shell", dependsOn: [], tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 }],
        archived: [],
      }),
      props: () => ({ lang: "en", overlay: "ov-menu" }),
      shared: () => undefined,
      setShared: () => {},
      checking: () => false,
      appHome: () => "/tmp",
      closeOverlay: () => {},
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { writeCalls += 1; runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const view = new Kanban();
    view.role = "card-menu";
    view.disposed = false;
    view.menuBusy = false;

    view.setCardMenuPriority(cx, { id: "T-1", priority: "high" }, "high");
    assert.equal(jobs.length, 0);
    assert.equal(writeCalls, 0);
    assert.equal(view.menuBusy, false);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("overlay close restores board focus unless handed off to another overlay or terminal", async () => {
  const runtimeKey = "__kanbanOverlayFocusRestoreTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { FOCUS_BOARD_KEY } = await importModule("ui");
    const sharedValues = {};
    globalThis[runtimeKey] = {
      props: () => ({ overlay: "ov-1" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
    };

    const dismissed = new Kanban();
    dismissed.role = "editor";
    dismissed.skipBoardRefocusOnClose = false;
    dismissed.close();
    assert.equal(typeof sharedValues[FOCUS_BOARD_KEY], "number");

    delete sharedValues[FOCUS_BOARD_KEY];
    const handedOff = new Kanban();
    handedOff.role = "card-menu";
    handedOff.skipBoardRefocusOnClose = true;
    handedOff.close();
    assert.equal(sharedValues[FOCUS_BOARD_KEY], undefined);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("submitQuickAdd inherits the active priority filter so newly created cards stay visible", async () => {
  const runtimeKey = "__kanbanQuickAddPrioTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { PRIO_KEY } = await importModule("ui");
    const sharedValues = { [PRIO_KEY]: "high" };
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 1, tasks: [], archived: [] }),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [],
      panes: () => [],
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {}, timer: { after: () => ({ cancel() {} }) } };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.quickAddSaving = false;
    board.quickAddOpen = true;
    board.hasLoadedStore = true;
    board.store = { version: 2, nextSeq: 1, tasks: [], archived: [] };
    board.executors = [];
    board.undoStack = [];
    board.redoStack = [];
    board.quickAddInputs = {
      en: { value: () => "Urgent fix", set_value: () => {}, focus: () => {} },
      zh: { value: () => "Urgent fix", set_value: () => {}, focus: () => {} },
    };

    board.submitQuickAdd(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    const saved = JSON.parse(runtime.raw);
    assert.equal(saved.tasks.length, 1);
    assert.equal(saved.tasks[0].priority, "high");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("syncIfStale and renderHeader defer focus and input mutations out of render via timer tasks", async () => {
  const runtimeKey = "__kanbanDeferredFocusRenderTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { FOCUS_BOARD_KEY, FOCUS_SEARCH_KEY, QUERY_KEY } = await importModule("ui");
    const sharedValues = {
      [FOCUS_BOARD_KEY]: 42,
      [FOCUS_SEARCH_KEY]: 99,
      [QUERY_KEY]: "",
    };
    globalThis[runtimeKey] = {
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      spaces: () => [],
      window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
      layout: () => ({}),
      settings: () => ({ zoom: 1, wsl: "" }),
      layoutOptions: () => ({ motion: "reduced", space_marks: "color" }),
      updates: () => null,
    };

    const boardTimers = [];
    let boardFocusCalls = 0;
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.loading = false;
    board.lastRev = 0;
    board.lastBoardFocus = 0;
    board.lastOpenFolderReq = 0;
    board.boardHandle = { focus: () => { boardFocusCalls += 1; } };
    board.syncIfStale({
      timer: { after: (ms, fn) => { const t = { ms, fn, cancel() {} }; boardTimers.push(t); return t; } },
      spawn: () => {},
      notify: () => {},
    });
    assert.equal(boardFocusCalls, 0);
    assert.equal(boardTimers.length, 1);
    assert.equal(boardTimers[0].ms, 0);
    boardTimers[0].fn();
    assert.equal(boardFocusCalls, 1);

    // Disposed board skips deferred focus callback
    sharedValues[FOCUS_BOARD_KEY] = 43;
    board.syncIfStale({
      timer: { after: (ms, fn) => { const t = { ms, fn, cancel() {} }; boardTimers.push(t); return t; } },
      spawn: () => {},
      notify: () => {},
    });
    board.disposed = true;
    boardTimers[1].fn();
    assert.equal(boardFocusCalls, 1);

    const { renderHeader } = await importModule("chrome");
    const headerTimers = [];
    let searchFocusCalls = 0;
    let searchVal = "stale";
    const header = {
      role: "header",
      disposed: false,
      headerRawWidth: 1200,
      searchFocused: false,
      lastSearchFocus: 0,
      clearingSearchInputs: false,
      store: { tasks: [] },
      searchInputs: {
        en: {
          value: () => searchVal,
          set_value: (v) => { searchVal = v; },
          focus: () => { searchFocusCalls += 1; },
        },
      },
      syncIfStale: () => {},
    };
    const t = {
      background: "bg", chrome: "chrome", surface: "surface", raised: "raised", popover: "popover",
      border: "border", input: "input", hover: "hover", selected: "selected", foreground: "fg",
      muted: "muted", dim: "dim", accent: "accent", solid: "solid", solid_foreground: "sfg",
      working: "working", blocked: "blocked", idle: "idle", ansi2: "ansi2",
    };
    renderHeader(header, t, {
      timer: { after: (ms, fn) => { const entry = { ms, fn, cancel() {} }; headerTimers.push(entry); return entry; } },
      notify: () => {},
    });
    assert.equal(searchFocusCalls, 0);
    assert.equal(searchVal, "stale");
    assert.equal(headerTimers.length, 2);
    for (const entry of headerTimers) {
      assert.equal(entry.ms, 0);
      entry.fn();
    }
    assert.equal(searchFocusCalls, 1);
    assert.equal(searchVal, "");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("submitQuickAdd inherits active tag filter alongside priority filter", async () => {
  const runtimeKey = "__kanbanQuickAddTagTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { PRIO_KEY, TAG_KEY } = await importModule("ui");
    const sharedValues = { [PRIO_KEY]: "high", [TAG_KEY]: "auth" };
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 1, tasks: [], archived: [] }),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [],
      panes: () => [],
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {}, timer: { after: () => ({ cancel() {} }) } };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.quickAddSaving = false;
    board.quickAddOpen = true;
    board.hasLoadedStore = true;
    board.store = { version: 2, nextSeq: 1, tasks: [], archived: [] };
    board.executors = [];
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set();
    board.quickAddInputs = {
      en: { value: () => "Rotate JWT secret", set_value: () => {}, focus: () => {} },
      zh: { value: () => "Rotate JWT secret", set_value: () => {}, focus: () => {} },
    };

    board.submitQuickAdd(cx);
    for (const job of jobs) await job(cx);
    assert.equal(board.store.tasks.length, 1);
    assert.equal(board.store.tasks[0].priority, "high");
    assert.deepEqual(board.store.tasks[0].tags, ["auth"]);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("sortColumnPriority sorts via mutateStore, pushes undo history, and skips already-sorted columns", async () => {
  const runtimeKey = "__kanbanSortPriorityActionTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    let writeCount = 0;
    const initial = {
      version: 2,
      nextSeq: 4,
      tasks: [
        { id: "T-1", title: "Low", column: "todo", priority: "low", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "High", column: "todo", priority: "high", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
        { id: "T-3", title: "Med", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      ],
      archived: [],
    };
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { writeCount += 1; runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {}, timer: { after: () => ({ cancel() {} }) } };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.hasLoadedStore = true;
    board.store = structuredClone(initial);
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set();
    board.sortBusy = false;

    board.sortColumnPriority(cx, "todo");
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(writeCount, 1);
    assert.deepEqual(board.store.tasks.map((t) => t.id), ["T-2", "T-3", "T-1"]);
    assert.equal(board.undoStack.length, 1);
    assert.equal(board.undoStack[0].kind, "sort_priority");
    assert.equal(board.undoStack[0].count, 3);

    board.sortColumnPriority(cx, "todo");
    assert.equal(jobs.length, 0);
    assert.equal(writeCount, 1);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("board multi-select supports range toggle, batch move with DAG warning, archive, and 2-step delete with auto-reset", async () => {
  const runtimeKey = "__kanbanBoardBatchActionsTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const notices = [];
    const runCalls = [];
    const initial = {
      version: 2,
      nextSeq: 5,
      tasks: [
        { id: "T-1", title: "Alpha", column: "todo", priority: "high", dependsOn: [], tags: ["core"], role: "shell", spaceId: "s-1", spaceName: "app", folder: "", tabName: "T-1 Alpha", runCount: 1, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Beta", column: "todo", priority: "medium", dependsOn: ["T-1"], tags: ["core"], role: "shell", spaceId: "s-1", spaceName: "app", folder: "", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
        { id: "T-3", title: "Gamma", column: "todo", priority: "low", dependsOn: [], tags: ["ui"], role: "shell", spaceId: "s-1", spaceName: "app", folder: "", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      ],
      archived: [],
    };
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "s-1", name: "app", active: true, tabs: [{ id: "tab-1", name: "T-1 Alpha" }, { id: "tab-2", name: "shell" }] }],
      panes: () => [{ id: "p-1", tab: "tab-1", terminal: "term-1" }],
      agents: () => [],
      terminals: () => [{ address: "term-1", status: "idle" }],
      run: (cmd, args) => runCalls.push({ cmd, args }),
      notify: (msg) => notices.push(msg),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const timers = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      timer: {
        after: (ms, fn) => {
          const entry = { ms, fn, cancelled: false, cancel() { this.cancelled = true; } };
          timers.push(entry);
          return entry;
        },
      },
    };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.hasLoadedStore = true;
    board.store = structuredClone(initial);
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set();
    board.selectMode = false;
    board.selectionAnchorId = null;
    board.selectionAnchorCol = null;
    board.batchBusy = false;
    board.confirmBatchDelete = false;

    const todoCards = board.store.tasks;
    board.toggleCardSelection(cx, todoCards[0], todoCards, false);
    board.toggleCardSelection(cx, todoCards[2], todoCards, true);
    assert.deepEqual([...board.selectedIds].sort(), ["T-1", "T-2", "T-3"]);
    assert.equal(board.selectMode, true);

    board.batchMoveSelected(cx, "in_progress");
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.find((t) => t.id === "T-1").column, "in_progress");
    assert.equal(board.store.tasks.find((t) => t.id === "T-3").column, "in_progress");
    assert.equal(board.store.tasks.find((t) => t.id === "T-2").column, "todo");
    assert.ok(notices.some((n) => n.level === "warning" && n.body.includes("T-2")));
    assert.deepEqual([...board.selectedIds], ["T-2"]);
    assert.equal(board.selectMode, true);
    board.clearMultiSelection();

    board.selectAllVisible(cx, [board.store.tasks.find((t) => t.id === "T-1")]);
    board.batchDeleteSelected(cx);
    assert.equal(board.confirmBatchDelete, true);
    const resetTimer = timers.find((entry) => entry.ms === 3500);
    assert.ok(resetTimer);
    resetTimer.fn(cx);
    assert.equal(board.confirmBatchDelete, false);

    board.batchDeleteSelected(cx);
    board.batchDeleteSelected(cx);
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.some((t) => t.id === "T-1"), false);
    assert.deepEqual(board.store.tasks.find((t) => t.id === "T-2").dependsOn, []);
    assert.ok(runCalls.some((c) => c.cmd === "tab.close" && c.args.id === "tab-1"));
    assert.equal(board.undoStack[board.undoStack.length - 1].kind, "batch_delete");

    board.selectAllVisible(cx, board.store.tasks);
    assert.equal(board.selectedIds.size, 2);
    board.batchArchiveSelected(cx);
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.length, 0);
    assert.equal(board.store.archived.length, 2);
    assert.equal(board.undoStack[board.undoStack.length - 1].kind, "batch_archive");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("submitQuickAdd parses inline #tags and !priority while preserving numeric refs and merging active tag", async () => {
  const runtimeKey = "__kanbanQuickAddInlineTokensTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { PRIO_KEY, TAG_KEY } = await importModule("ui");
    const sharedValues = { [PRIO_KEY]: "low", [TAG_KEY]: "core" };
    const openedOverlays = [];
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 1, tasks: [], archived: [] }),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [],
      panes: () => [],
      notify: () => {},
      openOverlay: (opts) => openedOverlays.push(opts),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {}, timer: { after: () => ({ cancel() {} }) } };
    let draft = "Fix #123 login race #auth #perf !high";
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.quickAddSaving = false;
    board.quickAddOpen = true;
    board.hasLoadedStore = true;
    board.store = { version: 2, nextSeq: 1, tasks: [], archived: [] };
    board.executors = [];
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set();
    board.quickAddInputs = {
      en: { value: () => draft, set_value: (v) => { draft = v; }, focus: () => {} },
      zh: { value: () => draft, set_value: (v) => { draft = v; }, focus: () => {} },
    };

    board.openQuickAddEditor(cx);
    assert.equal(openedOverlays.length, 1);
    assert.equal(openedOverlays[0].props.initialTitle, "Fix #123 login race");
    assert.deepEqual(openedOverlays[0].props.initialTags, ["auth", "perf"]);
    assert.equal(openedOverlays[0].props.initialPriority, "high");
    assert.equal(draft, "");

    draft = "Fix #123 login race #auth #perf !high";
    board.quickAddOpen = true;
    board.submitQuickAdd(cx);
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.length, 1);
    assert.equal(board.store.tasks[0].title, "Fix #123 login race");
    assert.equal(board.store.tasks[0].priority, "high");
    assert.deepEqual(board.store.tasks[0].tags, ["core", "auth", "perf"]);
    assert.equal(board.selectedTaskId, "T-1");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("board batch priority, batch tag/untag, column toggle, Shift+Down range, Delete confirm, and layered Esc", async () => {
  const runtimeKey = "__kanbanBoardBatchPolishTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const notices = [];
    const initial = {
      version: 2,
      nextSeq: 5,
      tasks: [
        { id: "T-1", title: "One", column: "todo", priority: "low", dependsOn: [], tags: ["ui"], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Two", column: "todo", priority: "low", dependsOn: [], tags: ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
        { id: "T-3", title: "Three", column: "done", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      ],
      archived: [],
    };
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      notify: (msg) => notices.push(msg),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      stop_propagation: () => {},
      timer: { after: () => ({ cancel() {} }) },
    };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.hasLoadedStore = true;
    board.store = structuredClone(initial);
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set();
    board.selectMode = false;
    board.selectionAnchorId = null;
    board.selectionAnchorCol = null;
    board.selectedTaskId = "T-1";
    board.batchBusy = false;
    board.confirmBatchDelete = false;
    board.batchTagOpen = false;
    board.batchTagFocused = false;
    board.boardHandle = { focus: () => {} };
    board.batchTagInputs = {
      en: { value: () => "release", set_value: () => {}, focus: () => {} },
      zh: { value: () => "release", set_value: () => {}, focus: () => {} },
    };

    const byId = new Map(board.store.tasks.map((t) => [t.id, t]));
    const liveByTaskId = new Map();

    // Shift+ArrowDown extends range selection in Todo
    board.handleBoardKeyDown({ key: "ArrowDown", modifiers: { shift: true } }, cx, board.store.tasks, liveByTaskId, byId);
    assert.deepEqual([...board.selectedIds].sort(), ["T-1", "T-2"]);
    assert.equal(board.selectedTaskId, "T-2");
    assert.equal(board.selectMode, true);

    // Batch set priority preserves selection and records undo
    board.batchSetPrioritySelected(cx, "high");
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.find((t) => t.id === "T-1").priority, "high");
    assert.equal(board.store.tasks.find((t) => t.id === "T-2").priority, "high");
    assert.equal(board.selectedIds.size, 2);
    assert.equal(board.undoStack[board.undoStack.length - 1].kind, "batch_priority");

    // Batch add tag adds to T-1, warns on 8-tag limit for T-2, preserves selection
    board.batchAddTagSelected(cx, "release", true);
    for (const job of jobs.splice(0)) await job(cx);
    assert.deepEqual(board.store.tasks.find((t) => t.id === "T-1").tags, ["ui", "release"]);
    assert.equal(board.store.tasks.find((t) => t.id === "T-2").tags.length, 8);
    assert.ok(notices.some((n) => n.level === "warning" && n.body.includes("T-2")));
    assert.equal(board.undoStack[board.undoStack.length - 1].kind, "batch_tag");

    // Batch remove tag removes case-insensitively and records batch_untag
    board.batchRemoveTagSelected(cx, "RELEASE");
    for (const job of jobs.splice(0)) await job(cx);
    assert.deepEqual(board.store.tasks.find((t) => t.id === "T-1").tags, ["ui"]);
    assert.equal(board.undoStack[board.undoStack.length - 1].kind, "batch_untag");

    // Layered Esc: batchTagOpen -> confirmBatchDelete -> clearMultiSelection -> selectedTaskId
    board.batchTagOpen = true;
    board.handleBoardKeyDown({ key: "Escape", modifiers: {} }, cx, board.store.tasks, liveByTaskId, byId);
    assert.equal(board.batchTagOpen, false);
    assert.equal(board.selectedIds.size, 2);

    // Delete key arms 2-step confirm, then Esc disarms without clearing selection
    board.handleBoardKeyDown({ key: "Delete", modifiers: {} }, cx, board.store.tasks, liveByTaskId, byId);
    assert.equal(board.confirmBatchDelete, true);
    board.handleBoardKeyDown({ key: "Escape", modifiers: {} }, cx, board.store.tasks, liveByTaskId, byId);
    assert.equal(board.confirmBatchDelete, false);
    assert.equal(board.selectedIds.size, 2);

    // Next Esc exits multi-select while keeping selectedTaskId
    board.handleBoardKeyDown({ key: "Escape", modifiers: {} }, cx, board.store.tasks, liveByTaskId, byId);
    assert.equal(board.selectMode, false);
    assert.equal(board.selectedIds.size, 0);
    assert.equal(board.selectedTaskId, "T-2");

    // Column toggle selects and deselects an entire column cleanly
    const todoCards = board.store.tasks.filter((t) => t.column === "todo");
    board.toggleColumnSelection(cx, todoCards);
    assert.deepEqual([...board.selectedIds].sort(), ["T-1", "T-2"]);
    board.toggleColumnSelection(cx, todoCards);
    assert.equal(board.selectedIds.size, 0);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("v1.3.1 editor create defaults, AI agent memory, hidden-creation notice, batch stepping, and overlay signals", async () => {
  const runtimeKey = "__kanbanV131UxIntegrationTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const {
      SCOPE_KEY,
      PRIO_KEY,
      TAG_KEY,
      QUERY_KEY,
      AI_AGENT_KEY,
      SELECT_TASK_KEY,
      TOGGLE_SELECT_TASK_KEY,
    } = await importModule("ui");
    const sharedValues = {
      [SCOPE_KEY]: "space",
      [PRIO_KEY]: "high",
      [TAG_KEY]: "auth",
      [QUERY_KEY]: "only-matching",
      [AI_AGENT_KEY]: "codex",
    };
    const notices = [];
    const closedOverlays = [];
    const runCalls = [];
    const initial = {
      version: 2,
      nextSeq: 4,
      tasks: [
        { id: "T-1", title: "Dep task", column: "todo", priority: "high", dependsOn: [], tags: ["auth"], role: "shell", spaceId: "sp-1", spaceName: "App", folder: "/repo", tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Dependent", column: "todo", priority: "medium", dependsOn: ["T-1"], tags: [], role: "shell", spaceId: "sp-1", spaceName: "App", folder: "/repo", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
        { id: "T-3", title: "Independent", column: "todo", priority: "low", dependsOn: [], tags: [], role: "shell", spaceId: "sp-1", spaceName: "App", folder: "/repo", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      ],
      archived: [],
    };
    let currentProps = {};
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => currentProps,
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "sp-1", name: "App", active: true, folder: "/repo", tabs: [] }],
      panes: () => [],
      agents: () => [],
      terminals: () => [],
      notify: (msg) => notices.push(msg),
      run: (cmd, args) => runCalls.push({ cmd, args }),
      closeOverlay: (id) => closedOverlays.push(id),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
      knownAgents: async () => [
        { key: "claude", name: "Claude Code", installed: true, run: ["claude"] },
        { key: "codex", name: "Codex", installed: true, run: ["codex"] },
      ],
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      stop_propagation: () => {},
      focus_handle: () => ({ focus: () => {} }),
      timer: { after: () => ({ cancel() {} }) },
    };

    // 1) Editor inherits active space, priority, and tag on New Task, emits SELECT_TASK_KEY, and notifies when hidden by query
    currentProps = { role: "editor", overlay: "ov-ed", task: null, allTasks: initial.tasks, executors: [] };
    const editor = new Kanban();
    editor.init(currentProps, cx);
    assert.equal(editor.prioValue, "high");
    assert.equal(editor.spaceIdValue, "sp-1");
    assert.deepEqual(editor.tagsList, ["auth"]);
    editor.titleText = "Unmatched title";
    editor.saveEditor(cx);
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(closedOverlays.includes("ov-ed"), true);
    assert.equal(sharedValues[SELECT_TASK_KEY]?.taskId, "T-4");
    assert.ok(notices.some((n) => n.title.includes("T-4") && n.body.includes("Hidden by active filters")));

    // 2) AI Planner remembers last chosen agent via AI_AGENT_KEY
    currentProps = {
      role: "ai-planner",
      overlay: "ov-ai",
      executors: [
        { key: "claude", name: "Claude Code", installed: true, run: ["claude"] },
        { key: "codex", name: "Codex", installed: true, run: ["codex"] },
      ],
    };
    const ai = new Kanban();
    ai.init(currentProps, cx);
    assert.equal(ai.aiExecutor, "codex");
    ai.selectAiExecutor("claude", cx);
    assert.equal(sharedValues[AI_AGENT_KEY], "claude");

    // 3) Board Shift+ArrowRight batch-steps selected cards, keeps DAG-blocked cards selected, and handles overlay select signals
    currentProps = { role: "board" };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.hasLoadedStore = true;
    board.store = JSON.parse(runtime.raw);
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set(["T-2", "T-3"]);
    board.selectMode = true;
    board.batchBusy = false;
    board.lastRev = sharedValues["kanban.rev"] ?? 0;
    board.lastBoardFocus = 0;
    board.lastOpenFolderReq = 0;
    board.lastSelectTaskRev = 0;
    board.lastToggleSelectRev = 0;
    board.boardHandle = { focus: () => {} };

    const byId = new Map(board.store.tasks.map((t) => [t.id, t]));
    board.handleBoardKeyDown({ key: "ArrowRight", modifiers: { shift: true } }, cx, board.store.tasks, new Map(), byId);
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.find((t) => t.id === "T-3").column, "in_progress");
    assert.equal(board.store.tasks.find((t) => t.id === "T-2").column, "todo");
    assert.deepEqual([...board.selectedIds], ["T-2"]);
    assert.equal(board.selectMode, true);

    // syncIfStale applies SELECT_TASK_KEY and TOGGLE_SELECT_TASK_KEY
    board.syncIfStale(cx);
    assert.equal(board.selectedTaskId, "T-4");
    sharedValues[TOGGLE_SELECT_TASK_KEY] = { rev: 99, taskId: "T-1" };
    board.syncIfStale(cx);
    assert.equal(board.selectedIds.has("T-1"), true);
    assert.equal(board.selectedTaskId, "T-1");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("quick-add Shift+Enter / Ctrl+Enter promotes to editor exactly once without creating a duplicate task", async () => {
  const runtimeKey = "__kanbanQuickAddModifierSubmitTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const openedOverlays = [];
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 1, tasks: [], archived: [] }),
      props: () => ({ role: "board", lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [],
      panes: () => [],
      notify: () => {},
      openOverlay: (opts) => openedOverlays.push(opts),
      knownAgents: async () => [],
      watchFolder: () => new Promise(() => {}),
      nextCommand: () => new Promise(() => {}),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      focus_handle: () => ({ focus: () => {} }),
      timer: { after: () => ({ cancel() {} }) },
    };

    const board = new Kanban();
    board.init({ role: "board" }, cx);
    jobs.length = 0;

    // Shift+Enter emits submit({ shift: true }) then bubbles to openQuickAddEditor -> opens editor once, 0 tasks created
    board.quickAddOpen = true;
    board.quickAddInputs.en.set_value("Plan auth rollout #auth !high");
    board.quickAddInputs.en.emit("submit", { shift: true }, cx);
    board.openQuickAddEditor(cx); // simulated bubbled container handler
    assert.equal(openedOverlays.length, 1);
    assert.equal(openedOverlays[0].props.initialTitle, "Plan auth rollout");
    assert.deepEqual(openedOverlays[0].props.initialTags, ["auth"]);
    assert.equal(openedOverlays[0].props.initialPriority, "high");
    assert.equal(jobs.length, 0);
    assert.equal(board.quickAddOpen, false);

    // Secondary (Ctrl/Cmd+Enter) behaves identically without creating a quick-add task
    board.quickAddOpen = true;
    board.quickAddInputs.en.set_value("Second draft #ui !low");
    board.quickAddInputs.en.emit("submit", { secondary: true }, cx);
    board.openQuickAddEditor(cx);
    assert.equal(openedOverlays.length, 2);
    assert.equal(openedOverlays[1].props.initialTitle, "Second draft");
    assert.equal(jobs.length, 0);

    // Guarded while quickAddSaving is active
    board.quickAddOpen = true;
    board.quickAddSaving = true;
    board.quickAddInputs.en.set_value("In-flight");
    board.openQuickAddEditor(cx);
    assert.equal(openedOverlays.length, 2);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("archiveSingleTask and Done card-menu archive remove one task, clean deps, close linked terminal, and record undo", async () => {
  const data = normalizeStore({
    tasks: [
      { id: "T-1", title: "Finished work", column: "done", tabName: "T-1 Finished work", updatedAt: 1 },
      { id: "T-2", title: "Follow-up", column: "todo", dependsOn: ["T-1"], updatedAt: 2 },
    ],
    archived: [],
  });
  const archived = archiveSingleTask(data, "T-1", 500);
  assert.equal(archived?.id, "T-1");
  assert.equal(archived?.updatedAt, 500);
  assert.deepEqual(data.tasks.map((t) => t.id), ["T-2"]);
  assert.deepEqual(data.tasks[0].dependsOn, []);
  assert.deepEqual(data.archived.map((t) => t.id), ["T-1"]);
  assert.equal(archiveSingleTask(data, "T-404"), null);
  assert.equal(archiveSingleTask(null, "T-2"), null);

  const runtimeKey = "__kanbanDoneSingleArchiveTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const closedOverlays = [];
    const notices = [];
    const runCalls = [];
    const initial = {
      version: 2,
      nextSeq: 3,
      tasks: [
        { id: "T-1", title: "Done item", column: "done", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "sp-1", spaceName: "App", folder: "", tabName: "T-1 Done item", runCount: 1, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Keep item", column: "done", priority: "low", dependsOn: [], tags: [], role: "shell", spaceId: "sp-1", spaceName: "App", folder: "", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
      ],
      archived: [],
    };
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => ({ role: "card-menu", overlay: "ov-cm", lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "sp-1", name: "App", active: true, tabs: [{ id: "tab-1", name: "T-1 Done item" }, { id: "tab-2", name: "Shell" }] }],
      panes: () => [{ pane: "p-1", tab: "tab-1", terminal: "term-1", program: { name: "Shell" } }],
      agents: () => [],
      terminals: () => [{ address: "term-1", status: "idle" }],
      run: (cmd, args) => runCalls.push({ cmd, args }),
      closeOverlay: (id) => closedOverlays.push(id),
      notify: (msg) => notices.push(msg),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const menu = new Kanban();
    menu.role = "card-menu";
    menu.disposed = false;
    menu.menuBusy = false;

    menu.archiveCardMenuTask(cx, initial.tasks[0]);
    for (const job of jobs.splice(0)) await job(cx);
    const saved = JSON.parse(runtime.raw);
    assert.deepEqual(saved.tasks.map((t) => t.id), ["T-2"]);
    assert.deepEqual(saved.archived.map((t) => t.id), ["T-1"]);
    assert.ok(runCalls.some((c) => c.cmd === "tab.close" && c.args.id === "tab-1"));
    assert.deepEqual(closedOverlays, ["ov-cm"]);
    assert.equal(sharedValues["kanban.lastMutation"]?.kind, "archive_task");
    assert.equal(sharedValues["kanban.lastMutation"]?.id, "T-1");
    assert.ok(notices.some((n) => n.title.includes("T-1")));
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("AI Planner switches mode-specific placeholders while syncing draft text across modes", async () => {
  const runtimeKey = "__kanbanAiModePlaceholdersTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const runtime = {
      props: () => ({ role: "ai-planner", lang: "zh", initialMode: "plan", executors: [{ key: "claude", name: "Claude Code", installed: true, run: ["claude"] }] }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => true,
      spaces: () => [],
      knownAgents: async () => [],
    };
    globalThis[runtimeKey] = runtime;

    const cx = {
      notify: () => {},
      focus_handle: () => ({ focus: () => {} }),
      timer: { after: () => ({ cancel() {} }) },
    };

    const ai = new Kanban();
    ai.init({}, cx);
    assert.ok(ai.aiInputs.plan && ai.aiInputs.organize && ai.aiInputs.repo);
    assert.equal(ai.activeAiInput(), ai.aiInputs.plan);

    ai.aiInputs.plan.set_value("梳理认证模块边界");
    ai.aiInputs.plan.emit("change", {}, cx);
    assert.equal(ai.aiText, "梳理认证模块边界");
    assert.equal(ai.aiInputs.organize.value(), "梳理认证模块边界");
    assert.equal(ai.aiInputs.repo.value(), "梳理认证模块边界");

    ai.aiMode = "organize";
    assert.equal(ai.activeAiInput(), ai.aiInputs.organize);
    ai.aiMode = "repo";
    assert.equal(ai.activeAiInput(), ai.aiInputs.repo);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("board handleBoardKeyDown accepts GPUI native arrow key names alongside DOM arrow keys", async () => {
  const runtimeKey = "__kanbanGpuiArrowKeysTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const initial = {
      version: 2,
      nextSeq: 5,
      tasks: [
        { id: "T-1", title: "One", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Two", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
        { id: "T-3", title: "Three", column: "in_review", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "", spaceName: "", folder: "", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      ],
      archived: [],
    };
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => ({ role: "board", lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [],
      panes: () => [],
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      stop_propagation: () => {},
      timer: { after: () => ({ cancel() {} }) },
    };
    const board = new Kanban();
    board.role = "board";
    board.disposed = false;
    board.hasLoadedStore = true;
    board.store = JSON.parse(runtime.raw);
    board.undoStack = [];
    board.redoStack = [];
    board.selectedIds = new Set();
    board.selectMode = false;
    board.selectionAnchorId = null;
    board.selectionAnchorCol = null;
    board.selectedTaskId = "T-1";
    board.batchBusy = false;
    board.confirmBatchDelete = false;
    board.batchTagOpen = false;
    board.batchTagFocused = false;
    board.quickAddOpen = false;
    board.quickAddFocused = false;
    board.boardHandle = { focus: () => {} };

    const liveByTaskId = new Map();
    const press = (key, modifiers = {}) => {
      const byId = new Map(board.store.tasks.map((t) => [t.id, t]));
      board.handleBoardKeyDown({ key, modifiers }, cx, board.store.tasks, liveByTaskId, byId);
    };

    // GPUI plain arrow key names move the board selection
    press("down");
    assert.equal(board.selectedTaskId, "T-2");
    press("up");
    assert.equal(board.selectedTaskId, "T-1");
    press("right");
    assert.equal(board.selectedTaskId, "T-3");
    press("left");
    assert.equal(board.selectedTaskId, "T-1");

    // GPUI Shift+Down extends the range selection within the column
    press("down", { shift: true });
    assert.equal(board.selectedTaskId, "T-2");
    assert.deepEqual([...board.selectedIds].sort(), ["T-1", "T-2"]);
    assert.equal(board.selectMode, true);

    // GPUI Shift+Right batch-steps selected cards into the next column
    press("right", { shift: true });
    assert.equal(jobs.length, 1);
    for (const job of jobs.splice(0)) await job(cx);
    assert.equal(board.store.tasks.find((t) => t.id === "T-1").column, "in_progress");
    assert.equal(board.store.tasks.find((t) => t.id === "T-2").column, "in_progress");

    // DOM Arrow* key names stay supported through normalizeNavKey
    board.selectedIds = new Set();
    board.selectMode = false;
    board.selectedTaskId = "T-1";
    press("ArrowRight");
    assert.equal(board.selectedTaskId, "T-3");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("dock openNewMenu opens native scrollable kanban new-menu, toggles cleanly, and activates entries", async () => {
  const runtimeKey = "__kanbanDockNewMenuTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { KNOWN_CACHE_KEY, NEW_MENU_OPEN_KEY, NEW_MENU_CLOSED_AT_KEY, WORKSPACE_MODE_KEY } = await importModule("ui");
    const sharedValues = {};
    const opened = [];
    const closed = [];
    const runs = [];
    const tenAgents = Array.from({ length: 10 }, (_, idx) => ({
      key: `agent-${idx + 1}`,
      name: `Agent ${idx + 1}`,
      icon: "icons/codex.svg",
      tint: true,
      installed: true,
      run: [`agent-${idx + 1}`],
    }));
    sharedValues[KNOWN_CACHE_KEY] = { "": tenAgents };
    sharedValues[WORKSPACE_MODE_KEY] = "split";

    let dockHidden = false;
    let activeSpace = { id: "s-1", name: "app", active: true, folder: "/work/app", tabs: [{ id: "tab-1" }] };
    let paneList = [{ pane: "p-1", tab: "tab-1", focused: false, cwd: "/work/app" }];
    let boardWeight = 58;
    let workspaceWeight = 42;
    let overlaySeq = 0;

    globalThis[runtimeKey] = {
      props: () => ({ role: "terminals", lang: "zh", overlay: "ov-nm-1" }),
      spaces: () => (activeSpace ? [activeSpace] : []),
      panes: () => paneList,
      layout: () => ({
        id: "root",
        children: [
          { id: "kanban-board", size: { weight: boardWeight } },
          { id: "workspace", size: { weight: workspaceWeight }, children: [{ id: "dock-sheet", hidden: dockHidden }] },
        ],
      }),
      settings: () => ({ zoom: 1 }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      openOverlay: (spec) => {
        overlaySeq += 1;
        const id = `ov-nm-${overlaySeq}`;
        opened.push({ id, spec });
        return id;
      },
      closeOverlay: (id) => closed.push(id),
      run: (command, args) => runs.push({ command, args }),
      knownAgents: async () => tenAgents,
      layoutOptions: () => ({ motion: "reduced" }),
    };

    const dock = new Kanban();
    dock.role = "terminals";
    dock.openNewMenu({ x: 990, y: 513, width: 24, height: 24 });

    assert.equal(opened.length, 1);
    const first = opened[0].spec;
    assert.equal(first.mod, "kanban");
    assert.equal(first.kind, "popup");
    assert.equal(first.frame, "none");
    assert.equal(first.props.role, "new-menu");
    assert.equal(first.props.placement, "above");
    assert.equal(first.props.cardHeight, 414);
    assert.ok(first.at.y + first.props.padTop >= 62);
    assert.equal(sharedValues[NEW_MENU_OPEN_KEY], "ov-nm-1");

    // Re-clicking while open toggles the menu closed
    dock.openNewMenu({ x: 990, y: 513, width: 24, height: 24 });
    assert.deepEqual(closed, ["ov-nm-1"]);
    assert.equal(sharedValues[NEW_MENU_OPEN_KEY], null);
    assert.equal(opened.length, 1);

    // Clicking within 180ms close debounce does not immediately reopen
    dock.openNewMenu({ x: 990, y: 513, width: 24, height: 24 });
    assert.equal(opened.length, 1);

    // Term mode flips popup downward after debounce expires
    sharedValues[NEW_MENU_CLOSED_AT_KEY] = Date.now() - 500;
    sharedValues[WORKSPACE_MODE_KEY] = "terminal";
    boardWeight = 28;
    workspaceWeight = 72;
    dock.openNewMenu({ x: 990, y: 275, width: 24, height: 24 });
    assert.equal(opened.length, 2);
    assert.equal(opened[1].spec.props.placement, "below");
    assert.equal(opened[1].spec.at.y + opened[1].spec.props.padTop, 305);

    // Activating entries in collapsed board mode expands dock and launches terminal / agent / worktree
    const menu = new Kanban();
    menu.role = "new-menu";
    dockHidden = true;
    menu.activateNewMenuEntry({ kind: "terminal", enabled: true }, "ov-nm-2");
    assert.equal(menu.skipBoardRefocusOnClose, true);
    assert.ok(runs.some((r) => r.command === "layout.show" && r.args.id === "dock-sheet"));
    assert.ok(runs.some((r) => r.command === "tab.new" && r.args.space === "s-1" && !r.args.argv));

    runs.length = 0;
    dockHidden = false;
    menu.activateNewMenuEntry({ kind: "agent", agent: tenAgents[3], enabled: true }, "ov-nm-2");
    assert.deepEqual(runs, [{ command: "tab.new", args: { space: "s-1", argv: ["agent-4"] } }]);

    runs.length = 0;
    menu.activateNewMenuEntry({ kind: "new_space", enabled: true }, "ov-nm-2");
    assert.deepEqual(runs, [{ command: "space.new", args: undefined }]);

    const openedBeforeWt = opened.length;
    menu.activateNewMenuEntry({ kind: "new_worktree", enabled: true }, "ov-nm-2");
    menu.activateNewMenuEntry({ kind: "open_worktree", enabled: true }, "ov-nm-2");
    assert.equal(opened.length, openedBeforeWt + 2);
    assert.equal(opened[openedBeforeWt].spec.mod, "worktree");
    assert.equal(opened[openedBeforeWt].spec.props.action, "new");
    assert.equal(opened[openedBeforeWt].spec.props.folder, "/work/app");
    assert.equal(opened[openedBeforeWt + 1].spec.props.action, "open");

    // Disabled entries are ignored
    runs.length = 0;
    menu.activateNewMenuEntry({ kind: "agent", agent: tenAgents[0], enabled: false }, "ov-nm-2");
    assert.equal(runs.length, 0);

    // close() clears NEW_MENU_OPEN_KEY and disposes spring scroll states
    let cancelled = false;
    sharedValues[NEW_MENU_OPEN_KEY] = "ov-nm-1";
    menu.newMenuScrollState = {
      y: 20,
      drag: { startY: 10 },
      idleTimer: { cancel: () => { cancelled = true; } },
    };
    menu.close();
    assert.equal(cancelled, true);
    assert.equal(menu.newMenuScrollState.idleTimer, null);
    assert.equal(menu.newMenuScrollState.drag, null);
    assert.equal(sharedValues[NEW_MENU_OPEN_KEY], null);
    assert.ok(Number(sharedValues[NEW_MENU_CLOSED_AT_KEY]) > 0);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("surfaceOf caches palettes until any theme field including hover/selected/muted/done changes", async () => {
  const runtimeKey = "__kanbanSurfaceCacheTest";
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    globalThis[runtimeKey] = {};
    const { surfaceOf } = await importModule("ui");
    const theme = {
      canvas: "#101418",
      background: "#101418",
      chrome: "#161c22",
      surface: "#1b222a",
      raised: "#232c36",
      popover: "#28323d",
      border: "#33404d",
      input: "#3a4857",
      foreground: "#e6edf3",
      accent: "#3b82f6",
      blocked: "#ef4444",
      working: "#f59e0b",
      ansi1: "#dc2626",
      solid_foreground: "#ffffff",
      done: "#22c55e",
      muted: "#94a3b8",
      hover: "#2a3440",
      selected: "#334155",
    };
    const p0 = surfaceOf(theme);
    assert.equal(surfaceOf(theme), p0);
    assert.equal(surfaceOf({ ...theme }), p0);

    const variants = [
      ["hover", "#3b4a5c", "rowHover"],
      ["selected", "#41506a", "rowActive"],
      ["muted", "#a8b6c8", null],
      ["done", "#16a34a", "doneTint"],
    ];
    let prev = p0;
    let current = theme;
    for (const [field, value, paletteKey] of variants) {
      current = { ...current, [field]: value };
      const next = surfaceOf(current);
      assert.notEqual(next, prev, `${field} must invalidate the cached palette`);
      if (paletteKey) assert.notEqual(next[paletteKey], prev[paletteKey], `${field} must rebuild the palette`);
      prev = next;
    }
    assert.equal(surfaceOf(current), prev);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("matchLiveTask indexed and legacy results agree on precedence, space scoping, and earliest-index ties", async () => {
  const runtimeKey = "__kanbanLiveTaskIndexTest";
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    globalThis[runtimeKey] = {};
    const ui = await importModule("ui");
    const spaces = [
      {
        id: "s1",
        tabs: [
          { id: "s1-prefix", name: "T-1 Tail", status: "idle", working_since: 10, changed_at: 11 },
          { id: "s1-exact-id", name: "T-1", status: "working" },
          { id: "s1-exact-name", name: "T-1 Beta", status: "blocked" },
          { id: "s1-other", name: "T-2 Alpha", status: "idle" },
        ],
      },
      {
        id: "s2",
        tabs: [
          { id: "s2-prefix", name: "T-1 Remote", status: "idle" },
          { id: "s2-exact-id", name: "T-1", status: "working" },
        ],
      },
    ];
    const panes = [
      { tab: "s1-prefix", terminal: "term-p1", status: "idle", program: { name: "shell" } },
      { tab: "s1-prefix", terminal: "term-p2", status: "working", program: { agent: true, name: "codex" } },
      { tab: "s1-exact-id", terminal: "term-e1", status: "working", program: { name: "shell" } },
      { tab: "s2-prefix", terminal: "term-s2", status: "blocked", program: { name: "shell" } },
    ];
    const terminals = [
      { address: "term-p1", status: "idle" },
      { address: "term-p2", status: "working" },
      { address: "term-e1", status: "working" },
      { address: "term-s2", status: "blocked" },
    ];
    const termByAddr = new Map(terminals.map((tm) => [tm.address, tm]));
    const agents = [
      { tab: "s1-exact-id", tab_name: "T-1", space: "s1", status: "idle", address: "a-id", program: { agent: true }, focused: false, since: 5 },
      { tab: "s1-exact-name", tab_name: "T-1 Beta", space: "s1", status: "working", address: "a-name", program: { agent: true }, focused: true, since: 7 },
      { tab: "s2-prefix", tab_name: "T-1 Remote", space: "s2", status: "blocked", address: "a-s2", program: { agent: true }, focused: false },
    ];
    const idx = ui.buildLiveTaskIndex(agents, panes, termByAddr, spaces);
    const check = (task, agentList = agents, spaceList = spaces) => {
      const ix =
        agentList === agents && spaceList === spaces
          ? idx
          : ui.buildLiveTaskIndex(agentList, panes, termByAddr, spaceList);
      const legacy = ui.matchLiveTask(task, agentList, panes, termByAddr, spaceList);
      const indexed = ui.matchLiveTask(task, agentList, panes, termByAddr, spaceList, ix);
      assert.deepEqual(indexed, legacy);
      if (!String(task.id).includes(" ")) assert.deepEqual(ui.matchLiveTaskIndexed(task, ix), legacy);
      return legacy;
    };

    // Exact tabName later in the agent list loses to the earlier task.id match (original order wins).
    let live = check({ id: "T-1", tabName: "T-1 Beta", spaceId: "s1" });
    assert.equal(live.kind, "agent");
    assert.equal(live.address, "a-id");
    assert.equal(live.tabId, "s1-exact-id");

    // Space scoping skips earlier s1 agents and resolves the remote s2 prefix agent.
    live = check({ id: "T-1", tabName: "T-1 Beta", spaceId: "s2" });
    assert.equal(live.kind, "agent");
    assert.equal(live.address, "a-s2");
    assert.equal(live.spaceId, "s2");

    // Agents always win over tabs; unscoped tasks pick the first matching agent.
    live = check({ id: "T-1", tabName: "T-1 Beta", spaceId: "" });
    assert.equal(live.kind, "agent");
    assert.equal(live.address, "a-id");

    // With no agents, unscoped tabs pick the earliest index (prefix tab) and prefer its agent pane as lead.
    live = check({ id: "T-1", tabName: "T-1 Beta", spaceId: "" }, [], spaces);
    assert.equal(live.kind, "tab");
    assert.equal(live.tabId, "s1-prefix");
    assert.equal(live.tabName, "T-1 Tail");
    assert.equal(live.address, "term-p2");
    assert.equal(live.status, "working");
    assert.equal(live.isAgent, true);
    assert.equal(live.workingSince, 10);
    assert.equal(live.changedAt, 11);

    // Space-scoped tab matching ignores s1 tabs in favor of s2.
    live = check({ id: "T-1", tabName: "T-1 Beta", spaceId: "s2" }, [], spaces);
    assert.equal(live.kind, "tab");
    assert.equal(live.tabId, "s2-prefix");
    assert.equal(live.address, "term-s2");
    assert.equal(live.status, "blocked");

    // Exact tabName tab match with no panes falls back to the tab status.
    live = check({ id: "T-2", tabName: "T-2 Alpha", spaceId: "s1" }, [], spaces);
    assert.equal(live.kind, "tab");
    assert.equal(live.tabId, "s1-other");
    assert.equal(live.tabName, "T-2 Alpha");
    assert.equal(live.address, null);
    assert.equal(live.status, "idle");

    // Missing live matches return null in both paths.
    live = check({ id: "T-9", tabName: "T-9 Gone", spaceId: "s1" }, [], spaces);
    assert.equal(live, null);

    // Task IDs containing spaces fall back to the linear scan even when a liveIndex is supplied.
    const spacedSpaces = [{ id: "s1", tabs: [{ id: "tab-space", name: "T 1 Tail" }] }];
    const spacedAgents = [
      { tab: "tab-space", tab_name: "T 1", space: "s1", status: "working", address: "a-space", program: { agent: true }, focused: false },
    ];
    live = check({ id: "T 1", tabName: "", spaceId: "" }, spacedAgents, spacedSpaces);
    assert.equal(live.kind, "agent");
    assert.equal(live.address, "a-space");

    // tabStatusOf matches its legacy signature when given the pre-indexed panes map.
    const tab = spaces[0].tabs[0];
    assert.deepEqual(
      ui.tabStatusOf(tab, panes, termByAddr, idx.panesByTabId),
      ui.tabStatusOf(tab, panes, termByAddr),
    );
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("closeLinkedTerminals replaces fully closed spaces once and survives per-tab close failures", async () => {
  const runtimeKey = "__kanbanCloseLinkedTerminalsTest";
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    let spaceList = [];
    let paneList = [];
    let agentList = [];
    let terminalList = [];
    let runCalls = [];
    let closeErrorOn = new Set();
    const runtime = {
      spaces: () => spaceList,
      panes: () => paneList,
      agents: () => agentList,
      terminals: () => terminalList,
      run: (cmd, args) => {
        if (cmd === "tab.close" && closeErrorOn.has(args.id)) throw new Error("close failed");
        runCalls.push({ cmd, args });
      },
    };
    globalThis[runtimeKey] = runtime;
    const ui = await importModule("ui");
    spaceList = [{ id: "s1", tabs: [{ id: "tab-1", name: "T-1 One" }, { id: "tab-2", name: "T-2 Two" }] }];
    paneList = [{ tab: "tab-1", terminal: "term-1" }, { tab: "tab-2", terminal: "term-2" }];
    terminalList = [{ address: "term-1", status: "idle" }, { address: "term-2", status: "idle" }];
    const tasks = [
      { id: "T-1", tabName: "T-1 One", spaceId: "s1" },
      { id: "T-2", tabName: "T-2 Two", spaceId: "s1" },
    ];

    // Closing every tab of a 2-tab space spawns exactly one replacement before closing both.
    runCalls = [];
    let closed = ui.closeLinkedTerminals(tasks);
    assert.equal(closed, 2);
    assert.deepEqual(runCalls.map((c) => c.cmd), ["tab.new", "tab.close", "tab.close"]);
    assert.deepEqual(runCalls[0].args, { space: "s1", focus: true });
    assert.deepEqual(runCalls.slice(1).map((c) => c.args), [
      { id: "tab-1", confirmed: true },
      { id: "tab-2", confirmed: true },
    ]);

    // Closing one of two tabs does not spawn a replacement.
    runCalls = [];
    closed = ui.closeLinkedTerminals([tasks[0]]);
    assert.equal(closed, 1);
    assert.deepEqual(runCalls.map((c) => c.cmd), ["tab.close"]);
    assert.deepEqual(runCalls[0].args, { id: "tab-1", confirmed: true });

    // A throwing close on the first tab still closes the remaining unique tab.
    runCalls = [];
    closeErrorOn = new Set(["tab-1"]);
    closed = ui.closeLinkedTerminals(tasks);
    assert.equal(closed, 1);
    assert.equal(runCalls.filter((c) => c.cmd === "tab.new").length, 1);
    assert.equal(runCalls.filter((c) => c.cmd === "tab.close").length, 1);
    assert.deepEqual(runCalls.find((c) => c.cmd === "tab.close").args, { id: "tab-2", confirmed: true });
    closeErrorOn = new Set();

    // A single-tab space gets a replacement before its only tab closes; boolean wrapper delegates.
    spaceList = [{ id: "s2", tabs: [{ id: "tab-only", name: "T-3 Only" }] }];
    paneList = [{ tab: "tab-only", terminal: "term-3" }];
    terminalList = [{ address: "term-3", status: "idle" }];
    runCalls = [];
    const onlyTask = { id: "T-3", tabName: "T-3 Only", spaceId: "s2" };
    assert.equal(ui.closeLinkedTerminal(onlyTask), true);
    assert.deepEqual(runCalls.map((c) => c.cmd), ["tab.new", "tab.close"]);
    assert.equal(runCalls[1].args.id, "tab-only");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("mutateStore retries stale CAS writes, fails after three attempts, and refuses corrupt stores", async () => {
  const runtimeKey = "__kanbanMutateStoreCasTest";
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const notices = [];
    const baseTask = {
      id: "T-1",
      title: "One",
      description: "",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "",
      spaceName: "",
      folder: "",
      dependsOn: [],
      tags: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const externalTask = { ...baseTask, id: "T-2", title: "External", createdAt: 2, updatedAt: 2 };
    const makeRaw = (tasks, nextSeq = tasks.length + 1) =>
      `${JSON.stringify(normalizeStore({ version: 2, nextSeq, tasks, archived: [] }), null, 2)}\n`;
    let storedRaw = makeRaw([baseTask]);
    let writeCalls = 0;
    let mutatorCalls = 0;
    let rejectWrites = false;
    let conflictOnce = true;
    const runtime = {
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      notify: (msg) => notices.push(msg),
      readTextFile: async () => storedRaw,
      writeTextFile: async (_path, text, expectedRaw) => {
        writeCalls += 1;
        if (rejectWrites) throw new Error("always stale");
        if (expectedRaw !== storedRaw) throw new Error("stale expected raw");
        if (conflictOnce) {
          conflictOnce = false;
          storedRaw = makeRaw([baseTask, externalTask], 3);
          throw new Error("concurrent write");
        }
        storedRaw = text;
      },
    };
    globalThis[runtimeKey] = runtime;
    const { mutateStore } = await importModule("ui");
    const { tr } = await importModule("i18n");

    const updated = await mutateStore((data) => {
      mutatorCalls += 1;
      data.tasks.find((t) => t.id === "T-1").title = "Renamed";
      return true;
    }, "en", { kind: "edit", id: "T-1" });
    assert.ok(updated);
    assert.equal(writeCalls, 2);
    assert.equal(mutatorCalls, 2);
    const parsed = JSON.parse(storedRaw);
    assert.deepEqual(parsed.tasks.map((t) => t.id), ["T-1", "T-2"]);
    assert.equal(parsed.tasks.find((t) => t.id === "T-1").title, "Renamed");
    assert.equal(sharedValues["kanban.lastMutation"]?.id, "T-1");

    // Three consecutive write failures notify once and return null.
    writeCalls = 0;
    mutatorCalls = 0;
    notices.length = 0;
    rejectWrites = true;
    storedRaw = makeRaw([baseTask]);
    const failed = await mutateStore((data) => {
      mutatorCalls += 1;
      data.tasks[0].title = "Lost";
      return true;
    }, "en", { kind: "edit", id: "T-1" });
    assert.equal(failed, null);
    assert.equal(writeCalls, 3);
    assert.equal(mutatorCalls, 3);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].level, "error");
    assert.equal(notices[0].title, tr("en", "errSaveTitle"));
    assert.equal(notices[0].body, tr("en", "errSaveBody"));
    assert.equal(JSON.parse(storedRaw).tasks[0].title, "One");

    // Corrupt JSON refuses to mutate or overwrite and reports the corrupt error.
    notices.length = 0;
    writeCalls = 0;
    mutatorCalls = 0;
    rejectWrites = false;
    storedRaw = "{not valid json";
    const corruptResult = await mutateStore((data) => {
      mutatorCalls += 1;
      data.tasks.push({ ...baseTask, id: "T-3" });
      return true;
    }, "en");
    assert.equal(corruptResult, null);
    assert.equal(mutatorCalls, 0);
    assert.equal(writeCalls, 0);
    assert.equal(storedRaw, "{not valid json");
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, tr("en", "errCorruptTitle"));
    assert.equal(notices[0].level, "error");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("load preserves memory on corrupt JSON, notifies once per distinct raw, and honors disposal", async () => {
  const runtimeKey = "__kanbanLoadCorruptGuardTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const notices = [];
    let raw = "";
    let writes = 0;
    let notifyCalls = 0;
    let bumpRevOnRead = false;
    const runtime = {
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      readTextFile: async () => {
        if (bumpRevOnRead) {
          bumpRevOnRead = false;
          sharedValues["kanban.rev"] = (sharedValues["kanban.rev"] ?? 0) + 1;
        }
        return raw;
      },
      writeTextFile: async (_path, text) => {
        writes += 1;
        raw = text;
      },
      notify: (msg) => notices.push(msg),
      setBadge: () => {},
      setWindowTitle: () => {},
    };
    globalThis[runtimeKey] = runtime;
    const { tr } = await importModule("i18n");
    const { REV_KEY } = await importModule("ui");
    const validTask = {
      id: "T-1",
      title: "Keep me",
      description: "",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "",
      spaceName: "",
      folder: "",
      dependsOn: [],
      tags: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const validRaw = `${JSON.stringify(normalizeStore({ version: 2, nextSeq: 2, tasks: [validTask], archived: [] }), null, 2)}\n`;
    raw = validRaw;
    sharedValues[REV_KEY] = 0;
    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => { notifyCalls += 1; },
    };
    const board = new Kanban();
    Object.assign(board, {
      role: "board",
      disposed: false,
      loading: false,
      lastRev: 0,
      lastKnownRaw: validRaw,
      store: normalizeStore({ version: 2, nextSeq: 2, tasks: [validTask], archived: [] }),
      hasLoadedStore: true,
      lastRecordedRev: 0,
      undoStack: [],
      redoStack: [],
      undoBanner: null,
      undoBannerTimer: null,
      selectedIds: new Set(),
      selectMode: false,
      batchTagOpen: false,
      batchTagFocused: false,
      colScrollHandles: {},
    });

    board.load(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(board.store.tasks[0].title, "Keep me");
    assert.equal(notices.length, 0);
    assert.equal(board.loading, false);

    // Corrupt reload keeps the existing in-memory tasks and notifies once for that raw.
    raw = "{broken one";
    board.load(cx);
    await jobs.shift()(cx);
    assert.equal(board.store.tasks.length, 1);
    assert.equal(board.store.tasks[0].title, "Keep me");
    assert.equal(writes, 0);
    assert.equal(board.lastKnownRaw, "{broken one");
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, tr("en", "errCorruptTitle"));
    assert.equal(notices[0].level, "error");

    // Re-reading the same corrupt raw does not spam duplicate notifications.
    board.load(cx);
    await jobs.shift()(cx);
    assert.equal(notices.length, 1);

    // A different corrupt raw notifies again.
    raw = "{broken two";
    board.load(cx);
    await jobs.shift()(cx);
    assert.equal(notices.length, 2);

    // Disposed views neither notify nor schedule recursive reloads even if shared rev changes.
    board.close();
    assert.equal(board.disposed, true);
    raw = "{broken three";
    sharedValues[REV_KEY] = 0;
    bumpRevOnRead = true;
    const notificationsBefore = notifyCalls;
    board.load(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(notices.length, 2);
    assert.equal(notifyCalls, notificationsBefore);
    assert.equal(jobs.length, 0);
    assert.equal(board.loading, false);
    assert.equal(board.store.tasks[0].title, "Keep me");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("runOrFocusTask resolves remote machine executors instead of local ones", async () => {
  const runtimeKey = "__kanbanMultiMachineRunTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { KNOWN_CACHE_KEY } = await importModule("ui");
    const sharedValues = {};
    const runs = [];
    const notices = [];
    const knownCalls = [];
    const localExecutors = [{ key: "claude", name: "Local Claude", installed: true, run: ["local-claude"] }];
    const remoteExecutors = [
      { key: "claude", name: "Remote Claude", installed: true, run: ["remote-claude", "--yes"] },
    ];
    const baseTask = {
      id: "T-1",
      title: "Remote fix",
      description: "Do remote work",
      column: "todo",
      priority: "medium",
      role: "claude",
      spaceId: "s-remote",
      spaceName: "Remote",
      folder: "/remote",
      dependsOn: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    let raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [{ ...baseTask }], archived: [] });
    const runtime = {
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [
        { id: "s-remote", name: "Remote", machine: "ssh-box", active: true, folder: "/remote", tabs: [] },
      ],
      panes: () => [],
      layout: () => ({}),
      run: (cmd, args) => runs.push({ cmd, args }),
      notify: (msg) => notices.push(msg),
      closeOverlay: () => {},
      knownAgents: async (opts) => {
        knownCalls.push(opts);
        return opts?.on === "ssh-box" ? remoteExecutors : localExecutors;
      },
      readTextFile: async () => raw,
      writeTextFile: async (_path, text) => { raw = text; },
    };
    globalThis[runtimeKey] = runtime;
    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const view = new Kanban();
    Object.assign(view, {
      role: "card-menu",
      disposed: false,
      runBusy: false,
      menuBusy: false,
      skipBoardRefocusOnClose: false,
      store: { version: 2, nextSeq: 2, tasks: [], archived: [] },
      executors: localExecutors,
      executorsMachine: "",
    });

    // Machine-scoped resolution never falls back to local executors when the cache is empty.
    assert.equal(view.resolveArgvForTask(baseTask, "ssh-box").ok, false);
    assert.deepEqual(view.resolveArgvForTask(baseTask, null).argv, ["local-claude"]);

    view.runOrFocusTask(cx, baseTask, null, []);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(knownCalls.length, 1);
    assert.equal(knownCalls[0]?.on, "ssh-box");
    const tabNew = runs.find((entry) => entry.cmd === "tab.new");
    assert.ok(tabNew);
    assert.equal(tabNew.args.space, "s-remote");
    assert.deepEqual(tabNew.args.argv, ["remote-claude", "--yes"]);
    assert.deepEqual(sharedValues[KNOWN_CACHE_KEY]?.["ssh-box"], remoteExecutors);
    assert.equal(view.executors, localExecutors);
    assert.equal(view.executorsMachine, "");
    assert.deepEqual(view.resolveArgvForTask(baseTask, "ssh-box").argv, ["remote-claude", "--yes"]);
    const saved = JSON.parse(raw);
    assert.equal(saved.tasks[0].column, "in_progress");
    assert.equal(saved.tasks[0].runCount, 1);
    assert.equal(notices.length, 0);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("launchInWorktree copies the prompt and notifies only after a successful mutation", async () => {
  const runtimeKey = "__kanbanWorktreePromptOrderTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { tr } = await importModule("i18n");
    const sharedValues = {};
    const notices = [];
    const overlays = [];
    let clipboard = "";
    let raw = "";
    let writeCalls = 0;
    const task = {
      id: "T-1",
      title: "Fix parser",
      description: "Inspect the parser",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "s1",
      spaceName: "App",
      folder: "/work/app",
      dependsOn: [],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const runtime = {
      props: () => ({ role: "card-menu", lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      readTextFile: async () => raw,
      writeTextFile: async (_path, text) => {
        writeCalls += 1;
        raw = text;
      },
      spaces: () => [{ id: "s1", name: "App", active: true, folder: "/work/app", tabs: [] }],
      notify: (msg) => notices.push(msg),
      openOverlay: (spec) => overlays.push(spec),
      closeOverlay: () => {},
      run: () => {},
    };
    globalThis[runtimeKey] = runtime;
    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      write_to_clipboard: (text) => { clipboard = text; },
    };
    const makeView = () => {
      const view = new Kanban();
      Object.assign(view, {
        role: "card-menu",
        store: { tasks: [] },
        executors: [],
        disposed: false,
        worktreeBusy: false,
      });
      return view;
    };

    // Missing task: no write, clipboard, toast, or overlay.
    raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [], archived: [] });
    makeView().launchInWorktree(cx, task);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(writeCalls, 0);
    assert.equal(clipboard, "");
    assert.equal(notices.length, 0);
    assert.equal(overlays.length, 0);

    // Corrupt store: only the corrupt-store error fires, never the copied-prompt toast.
    raw = "{corrupt";
    clipboard = "";
    notices.length = 0;
    overlays.length = 0;
    makeView().launchInWorktree(cx, task);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(clipboard, "");
    assert.equal(notices.some((notice) => notice.title === tr("en", "worktreePromptCopied")), false);
    assert.equal(
      notices.some((notice) => notice.title === tr("en", "errCorruptTitle") && notice.level === "error"),
      true,
    );
    assert.equal(overlays.length, 0);
    assert.equal(raw, "{corrupt");

    // Successful mutation: prompt is copied, toast fires, and the worktree overlay opens.
    raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [task], archived: [] });
    clipboard = "";
    notices.length = 0;
    overlays.length = 0;
    writeCalls = 0;
    makeView().launchInWorktree(cx, task);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(writeCalls, 1);
    assert.equal(clipboard, "Inspect the parser");
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, tr("en", "worktreePromptCopied"));
    assert.equal(notices[0].level, "info");
    assert.equal(overlays.length, 1);
    assert.equal(overlays[0].mod, "worktree");
    assert.equal(JSON.parse(raw).tasks[0].tabName, "T-1 Fix parser");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("board Alt+Arrow/j/k reorders the selected card within its column and stops propagation at edges", async () => {
  const runtimeKey = "__kanbanAltReorderTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    globalThis[runtimeKey] = {
      props: () => ({ role: "board", lang: "en" }),
      shared: () => undefined,
      setShared: () => {},
      checking: () => false,
      spaces: () => [],
      panes: () => [],
    };
    const tasks = [
      { id: "T-1", title: "One", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", tabName: "", runCount: 0, createdAt: 1, updatedAt: 1 },
      { id: "T-2", title: "Two", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
      { id: "T-3", title: "Three", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      { id: "T-4", title: "Four", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", tabName: "", runCount: 0, createdAt: 4, updatedAt: 4 },
    ];
    const moves = [];
    const scrolls = [];
    let stopCalls = 0;
    const cx = { stop_propagation: () => { stopCalls += 1; } };
    const board = new Kanban();
    Object.assign(board, {
      role: "board",
      disposed: false,
      store: { tasks },
      selectedIds: new Set(),
      selectedTaskId: "T-1",
      quickAddOpen: false,
      quickAddFocused: false,
      batchTagOpen: false,
      batchTagFocused: false,
      moveTask: (...args) => moves.push(args.slice(1)),
      colScrollHandles: { todo: { scroll_to_item: (idx) => scrolls.push(idx) } },
    });
    const liveByTaskId = new Map();
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const press = (key, modifiers, filtered = tasks) => {
      board.handleBoardKeyDown({ key, modifiers }, cx, filtered, liveByTaskId, byId);
    };

    // Alt+ArrowDown moves the first card before the card after the next one
    press("ArrowDown", { alt: true });
    assert.deepEqual(moves.at(-1), ["T-1", "todo", "T-3", null, null]);
    assert.equal(scrolls.at(-1), 1);

    // Alt+ArrowUp at the top edge is a no-op but still consumes the key
    press("ArrowUp", { alt: true });
    assert.equal(moves.length, 1);
    assert.equal(scrolls.length, 1);

    // Alt+j on the second-to-last card appends to the end of the column
    board.selectedTaskId = "T-3";
    press("j", { alt: true });
    assert.deepEqual(moves.at(-1), ["T-3", "todo", null, null, { appendToEnd: true }]);
    assert.equal(scrolls.at(-1), 3);

    // Alt+k moves up before the previous card
    press("k", { alt: true });
    assert.deepEqual(moves.at(-1), ["T-3", "todo", "T-2", null, null]);
    assert.equal(scrolls.at(-1), 1);

    // Alt+ArrowDown at the bottom edge is a no-op without throwing
    board.selectedTaskId = "T-4";
    press("ArrowDown", { alt: true });
    assert.equal(moves.length, 3);
    assert.equal(scrolls.length, 3);

    // Filtered board passes visible column ids so hidden cards are skipped
    board.selectedTaskId = "T-1";
    const filtered = tasks.filter((t) => t.id !== "T-2");
    press("ArrowDown", { alt: true }, filtered);
    assert.deepEqual(moves.at(-1), ["T-1", "todo", "T-4", null, null]);
    assert.equal(scrolls.at(-1), 1);

    assert.equal(stopCalls, 6);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("planPaneClose resolves pane IDs and pane objects into space, tab, and pane close plans", async () => {
  const runtimeKey = "__kanbanPlanPaneCloseTest";
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { planPaneClose } = await importModule("ui");
    let spacesList = [];
    let panesList = [];
    globalThis[runtimeKey] = {
      spaces: () => spacesList,
      panes: () => panesList,
      props: () => ({ lang: "en" }),
      shared: () => undefined,
      setShared: () => {},
      checking: () => false,
    };

    // Pane ID string resolves to a single-tab space close confirmation
    spacesList = [{ id: "sp-1", name: "App", tabs: [{ id: "tb-1", name: "pwsh", panes: 1, status: "idle" }] }];
    panesList = [{ pane: "p-1", tab: "tb-1", terminal: "t-1", name: "pwsh", status: "idle" }];
    assert.deepEqual(planPaneClose("p-1"), {
      confirm: { kind: "close_space", name: "App", tabCount: 1, termCount: 1 },
      command: { name: "space.close", args: { id: "sp-1", confirmed: true } },
    });

    // Plain split pane closes directly even when given a header pane object
    panesList = [
      { pane: "p-1", tab: "tb-1", terminal: "t-1", name: "pwsh", status: "idle" },
      { pane: "p-2", tab: "tb-1", terminal: "t-2", name: "pwsh", status: "idle" },
    ];
    assert.deepEqual(planPaneClose({ pane: "p-1", tab: "tb-1", name: "pwsh", title: "pwsh" }), {
      confirm: null,
      command: { name: "pane.close", args: { pane: "p-1" } },
    });

    // Busy agent pane in a non-last unnamed tab asks close_tab confirmation named from the pane
    spacesList = [
      {
        id: "sp-2",
        name: "Dev",
        tabs: [
          { id: "tb-1", name: "Main", panes: 1, status: "idle" },
          { id: "tb-2", name: "codex", panes: 1, status: "working" },
        ],
      },
    ];
    panesList = [
      {
        pane: "p-3",
        tab: "tb-2",
        terminal: "t-3",
        name: "Codex CLI",
        program: { name: "codex", agent: true },
        status: "working",
      },
    ];
    assert.deepEqual(
      planPaneClose({ pane: "p-3", tab: "tb-2", name: "Codex CLI", program: { name: "codex", agent: true } }),
      {
        confirm: { kind: "close_tab", name: "Codex CLI", paneCount: 1, hasBusyAgent: true },
        command: { name: "tab.close", args: { id: "tb-2", confirmed: true } },
      },
    );
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("single-task deletes strip dangling dependsOn via batchDeleteTasks and close linked terminals", async () => {
  const runtimeKey = "__kanbanSingleDeleteDedupeTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const initial = {
      version: 2,
      nextSeq: 4,
      tasks: [
        { id: "T-1", title: "Gone", column: "todo", priority: "medium", dependsOn: [], tags: [], role: "shell", spaceId: "s1", spaceName: "acme", folder: "", tabName: "T-1 Gone", runCount: 1, createdAt: 1, updatedAt: 1 },
        { id: "T-2", title: "Dependent", column: "todo", priority: "medium", dependsOn: ["T-1"], tags: [], role: "shell", spaceId: "s1", spaceName: "acme", folder: "", tabName: "", runCount: 0, createdAt: 2, updatedAt: 2 },
        { id: "T-3", title: "Chained", column: "todo", priority: "medium", dependsOn: ["T-1", "T-2"], tags: [], role: "shell", spaceId: "s1", spaceName: "acme", folder: "", tabName: "", runCount: 0, createdAt: 3, updatedAt: 3 },
      ],
      archived: [],
    };
    const runs = [];
    const closed = [];
    const sharedValues = {};
    const runtime = {
      raw: JSON.stringify(initial),
      props: () => ({ lang: "en", overlay: "ov-del" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "s1", name: "acme", active: true, tabs: [{ id: "tab-1", name: "T-1 Gone" }] }],
      panes: () => [{ tab: "tab-1", terminal: "term-1" }],
      agents: () => [],
      terminals: () => [{ address: "term-1", status: "idle" }],
      run: (cmd, args) => runs.push({ cmd, args }),
      closeOverlay: (id) => closed.push(id),
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = {
      spawn: (job) => jobs.push(job),
      notify: () => {},
      timer: { after: () => ({ cancel() {} }) },
    };

    const editor = new Kanban();
    Object.assign(editor, {
      role: "editor",
      disposed: false,
      saving: false,
      confirmDelete: true,
      confirmDeleteTimer: null,
      editingId: "T-1",
      editingTask: initial.tasks[0],
    });
    editor.deleteEditorTask(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);

    let saved = JSON.parse(runtime.raw);
    assert.deepEqual(saved.tasks.map((t) => t.id), ["T-2", "T-3"]);
    assert.deepEqual(saved.tasks.find((t) => t.id === "T-2").dependsOn, []);
    assert.deepEqual(saved.tasks.find((t) => t.id === "T-3").dependsOn, ["T-2"]);
    assert.ok(runs.some((entry) => entry.cmd === "tab.close" && entry.args.id === "tab-1"));
    assert.deepEqual(closed, ["ov-del"]);
    assert.equal(editor.saving, false);
    assert.equal(sharedValues["kanban.lastMutation"].kind, "delete");
    assert.equal(sharedValues["kanban.lastMutation"].id, "T-1");

    // Card-menu single delete performs the same deduplicated cleanup
    runtime.raw = JSON.stringify(initial);
    runs.length = 0;
    closed.length = 0;
    const menu = new Kanban();
    Object.assign(menu, {
      role: "card-menu",
      disposed: false,
      menuBusy: false,
      confirmDelete: true,
      confirmDeleteTimer: null,
    });
    menu.deleteCardMenuTask(cx, { id: "T-1" });
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);

    saved = JSON.parse(runtime.raw);
    assert.deepEqual(saved.tasks.map((t) => t.id), ["T-2", "T-3"]);
    assert.deepEqual(saved.tasks.find((t) => t.id === "T-2").dependsOn, []);
    assert.deepEqual(saved.tasks.find((t) => t.id === "T-3").dependsOn, ["T-2"]);
    assert.ok(runs.some((entry) => entry.cmd === "tab.close" && entry.args.id === "tab-1"));
    assert.deepEqual(closed, ["ov-del"]);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("runOrFocusTask includes unchecked subtasks in launch prompt even when description is empty", async () => {
  const runtimeKey = "__kanbanLaunchPromptSubtasksTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const runs = [];
    const notices = [];
    const task = {
      id: "T-1",
      title: "Ship fix",
      description: "",
      column: "todo",
      priority: "medium",
      role: "claude",
      spaceId: "s1",
      spaceName: "App",
      folder: "/work/app",
      dependsOn: [],
      subtasks: [
        { id: "s1", text: "Write tests", done: false },
        { id: "s2", text: "Already done", done: true },
        { id: "s3", text: "Update docs", done: false },
      ],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const runtime = {
      raw: "",
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [{ id: "s1", name: "App", active: true, folder: "/work/app", tabs: [] }],
      panes: () => [],
      layout: () => ({}),
      run: (cmd, args) => runs.push({ cmd, args }),
      notify: (msg) => notices.push(msg),
      closeOverlay: () => {},
      knownAgents: async () => [{ key: "claude", name: "Claude", installed: true, run: ["claude"] }],
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;
    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const makeView = () => {
      const view = new Kanban();
      Object.assign(view, {
        role: "board",
        disposed: false,
        runBusy: false,
        menuBusy: false,
        skipBoardRefocusOnClose: false,
        store: { version: 2, nextSeq: 2, tasks: [], archived: [] },
        executors: [],
        executorsMachine: "",
      });
      return view;
    };

    runtime.raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [task], archived: [] });
    const view = makeView();
    view.runOrFocusTask(cx, task, null, []);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    const launch = runs.find((entry) => entry.cmd === "tab.new");
    assert.ok(launch);
    assert.match(launch.args.task, /^T-1: Ship fix/);
    assert.match(launch.args.task, /Checklist:/);
    assert.match(launch.args.task, /- \[ \] Write tests/);
    assert.match(launch.args.task, /- \[ \] Update docs/);
    assert.equal(launch.args.task.includes("Already done"), false);
    assert.equal(notices.length, 0);

    // All-checked checklist with empty description omits the prompt entirely
    runs.length = 0;
    runtime.raw = JSON.stringify({
      version: 2,
      nextSeq: 2,
      tasks: [{ ...task, subtasks: [{ id: "s1", text: "Done item", done: true }] }],
      archived: [],
    });
    const checkedView = makeView();
    checkedView.runOrFocusTask(cx, task, null, []);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    const checkedLaunch = runs.find((entry) => entry.cmd === "tab.new");
    assert.ok(checkedLaunch);
    assert.equal("task" in checkedLaunch.args, false);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("editor subtask helpers and saveEditor persist subtasks including pending draft", async () => {
  const runtimeKey = "__kanbanEditorSubtasksTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const closed = [];
    const task = {
      id: "T-1",
      title: "Base",
      description: "",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "",
      spaceName: "",
      folder: "",
      dependsOn: [],
      tags: [],
      subtasks: [{ id: "s1", text: "Existing step", done: true }],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const runtime = {
      raw: "",
      props: () => ({ lang: "en", overlay: "ov-ed" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [],
      panes: () => [],
      closeOverlay: (id) => closed.push(id),
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => { runtime.raw = text; },
    };
    globalThis[runtimeKey] = runtime;

    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const makeEditor = () => {
      const editor = new Kanban();
      Object.assign(editor, {
        role: "editor",
        disposed: false,
        saving: false,
        editingId: "T-1",
        editingTask: task,
        titleText: "Base",
        descText: "",
        colValue: "todo",
        prioValue: "medium",
        roleValue: "shell",
        spaceIdValue: "",
        dependsOn: [],
        unlinkRequested: false,
        tagsText: "",
        error: "",
        subtasks: [{ id: "s1", text: "Existing step", done: true }],
        subtaskDraft: "",
      });
      return editor;
    };

    const editor = makeEditor();
    let draftValue = "   ";
    editor.subtaskInput = {
      value: () => draftValue,
      set_value: (value) => { draftValue = value; },
    };
    editor.addEditorSubtask(cx);
    assert.equal(editor.subtasks.length, 1);

    draftValue = "  New step  ";
    editor.subtaskDraft = draftValue;
    editor.addEditorSubtask(cx);
    assert.deepEqual(editor.subtasks.map((s) => s.text), ["Existing step", "New step"]);
    assert.equal(editor.subtasks[1].done, false);
    assert.equal(draftValue, "");
    assert.equal(editor.subtaskDraft, "");
    assert.equal(editor.error, "");

    editor.subtasks = Array.from({ length: MAX_TASK_SUBTASKS }, (_, idx) => ({
      id: `s${idx + 1}`,
      text: `Step ${idx + 1}`,
      done: false,
    }));
    draftValue = "Overflow step";
    editor.addEditorSubtask(cx);
    assert.equal(editor.subtasks.length, MAX_TASK_SUBTASKS);
    assert.match(editor.error, new RegExp(String(MAX_TASK_SUBTASKS)));

    const listBefore = editor.subtasks;
    editor.toggleEditorSubtask(cx, "s2");
    assert.notEqual(editor.subtasks, listBefore);
    assert.equal(editor.subtasks.find((s) => s.id === "s2").done, true);
    editor.removeEditorSubtask(cx, "s2");
    assert.equal(editor.subtasks.some((s) => s.id === "s2"), false);
    assert.equal(editor.subtasks.length, MAX_TASK_SUBTASKS - 1);

    runtime.raw = JSON.stringify({ version: 2, nextSeq: 2, tasks: [task], archived: [] });
    const saveView = makeEditor();
    saveView.subtasks = [{ id: "s1", text: "Existing step", done: true }];
    saveView.subtaskDraft = "  Typed but not submitted ";
    saveView.saveEditor(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.deepEqual(closed, ["ov-ed"]);
    const saved = JSON.parse(runtime.raw).tasks[0];
    assert.deepEqual(saved.subtasks, [
      { id: "s1", text: "Existing step", done: true },
      { id: "s2", text: "Typed but not submitted", done: false },
    ]);
    assert.equal(saved.title, "Base");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("toggleQuickLookSubtask toggles checklist state on disk and in the quick-look store", async () => {
  const runtimeKey = "__kanbanQuickLookSubtaskTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const sharedValues = {};
    const task = {
      id: "T-1",
      title: "Review",
      description: "",
      column: "todo",
      priority: "medium",
      role: "shell",
      spaceId: "",
      spaceName: "",
      folder: "",
      dependsOn: [],
      tags: [],
      subtasks: [
        { id: "s1", text: "Check A", done: false },
        { id: "s2", text: "Check B", done: true },
      ],
      tabName: "",
      runCount: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    let writeCount = 0;
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 2, tasks: [task], archived: [], templates: [] }),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      notify: () => {},
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => {
        writeCount += 1;
        runtime.raw = text;
      },
    };
    globalThis[runtimeKey] = runtime;
    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const view = new Kanban();
    Object.assign(view, {
      role: "quick-look",
      disposed: false,
      subtaskBusy: false,
      store: JSON.parse(runtime.raw),
    });

    view.toggleQuickLookSubtask(cx, "T-1", "s1");
    assert.equal(view.subtaskBusy, true);
    view.toggleQuickLookSubtask(cx, "T-2", "s2");
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(view.subtaskBusy, false);
    assert.equal(writeCount, 1);
    assert.equal(JSON.parse(runtime.raw).tasks[0].subtasks[0].done, true);
    assert.equal(view.store.tasks[0].subtasks[0].done, true);
    assert.equal(sharedValues["kanban.lastMutation"].kind, "subtask");

    // Unknown subtask id does not write or mutate the in-memory store
    view.toggleQuickLookSubtask(cx, "T-1", "missing");
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(writeCount, 1);
    assert.equal(view.store.tasks[0].subtasks[0].done, true);
    assert.equal(view.subtaskBusy, false);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("applyEditorTemplate updates fields without touching title and falls back when template role is missing", async () => {
  const runtimeKey = "__kanbanEditorTemplateApplyTest";
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    globalThis[runtimeKey] = {
      props: () => ({ lang: "en" }),
      shared: () => undefined,
      setShared: () => {},
      checking: () => false,
    };
    let tagsInputValue = "";
    let descInputValue = "";
    let notifyCalls = 0;
    const cx = { notify: () => { notifyCalls += 1; } };
    const editor = new Kanban();
    Object.assign(editor, {
      role: "editor",
      disposed: false,
      titleText: "Keep my title",
      prioValue: "low",
      roleValue: "shell",
      tagsList: ["old"],
      tagsText: "old",
      descText: "old description",
      subtasks: [{ id: "s1", text: "old step", done: true }],
      error: "stale error",
      executors: [
        { key: "shell", installed: true },
        { key: "claude", installed: true },
        { key: "codex", installed: false },
      ],
      tagsInput: { set_value: (value) => { tagsInputValue = value; } },
      descInput: { set_value: (value) => { descInputValue = value; } },
    });

    editor.applyEditorTemplate(cx, {
      id: "tpl-x",
      name: "Bug Fix",
      priority: "high",
      role: "codex",
      tags: ["bug", "ui"],
      description: "Fix it",
      subtasks: [{ id: "s1", text: "Reproduce", done: true }, { text: "Add test" }],
    });
    assert.equal(editor.titleText, "Keep my title");
    assert.equal(editor.prioValue, "high");
    assert.equal(editor.roleValue, "shell");
    assert.deepEqual(editor.tagsList, ["bug", "ui"]);
    assert.equal(editor.tagsText, "bug, ui");
    assert.equal(tagsInputValue, "bug, ui");
    assert.equal(editor.descText, "Fix it");
    assert.equal(descInputValue, "Fix it");
    assert.deepEqual(
      editor.subtasks.map((s) => ({ text: s.text, done: s.done })),
      [
        { text: "Reproduce", done: false },
        { text: "Add test", done: false },
      ],
    );
    assert.equal(editor.error, "");
    assert.equal(notifyCalls, 1);

    editor.applyEditorTemplate(cx, {
      id: "tpl-y",
      name: "Claude task",
      priority: "low",
      role: "claude",
      tags: [],
      description: "",
      subtasks: [],
    });
    assert.equal(editor.roleValue, "claude");
    assert.equal(editor.prioValue, "low");
    assert.deepEqual(editor.tagsList, []);
    assert.equal(editor.descText, "");
    assert.deepEqual(editor.subtasks, []);
    assert.equal(editor.titleText, "Keep my title");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("saveEditorAsTemplate and deleteCustomTemplate persist templates and enforce the template limit", async () => {
  const runtimeKey = "__kanbanEditorTemplatesCrudTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { tr } = await importModule("i18n");
    const sharedValues = {};
    const notices = [];
    let writeCount = 0;
    const runtime = {
      raw: "",
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      notify: (msg) => notices.push(msg),
      readTextFile: async () => runtime.raw,
      writeTextFile: async (_p, text) => {
        writeCount += 1;
        runtime.raw = text;
      },
    };
    globalThis[runtimeKey] = runtime;
    const jobs = [];
    const cx = { spawn: (job) => jobs.push(job), notify: () => {} };
    const makeEditor = (nameValue = "") => {
      const editor = new Kanban();
      Object.assign(editor, {
        role: "editor",
        disposed: false,
        templateBusy: false,
        templateNameOpen: true,
        templateNameDraft: nameValue,
        templateNameFocused: true,
        titleText: "Draft title",
        prioValue: "high",
        roleValue: "claude",
        tagsText: "auth, api",
        descText: "  Describe work  ",
        subtasks: [
          { id: "s1", text: "Step one", done: true },
          { id: "s2", text: "Step two", done: false },
        ],
        templates: [],
        templateNameInput: {
          value: () => nameValue,
          set_value: (value) => { nameValue = value; },
        },
      });
      return editor;
    };

    runtime.raw = JSON.stringify({ version: 2, nextSeq: 1, tasks: [], archived: [], templates: [] });

    const blankEditor = makeEditor("");
    blankEditor.saveEditorAsTemplate(cx);
    assert.equal(jobs.length, 0);
    assert.equal(blankEditor.error, tr("en", "templateEmptyName"));
    assert.equal(blankEditor.templateBusy, false);

    const editor = makeEditor("  My   Template ");
    editor.saveEditorAsTemplate(cx);
    assert.equal(editor.templateBusy, true);
    editor.saveEditorAsTemplate(cx);
    assert.equal(jobs.length, 1);
    await jobs.shift()(cx);
    assert.equal(editor.templateBusy, false);
    assert.equal(writeCount, 1);
    const savedStore = JSON.parse(runtime.raw);
    assert.equal(savedStore.templates.length, 1);
    assert.equal(savedStore.templates[0].name, "My Template");
    assert.equal(savedStore.templates[0].priority, "high");
    assert.equal(savedStore.templates[0].role, "claude");
    assert.deepEqual(savedStore.templates[0].tags, ["auth", "api"]);
    assert.equal(savedStore.templates[0].description, "Describe work");
    assert.deepEqual(
      savedStore.templates[0].subtasks.map((s) => ({ text: s.text, done: s.done })),
      [
        { text: "Step one", done: false },
        { text: "Step two", done: false },
      ],
    );
    assert.equal(editor.templates.length, 1);
    assert.equal(editor.templates[0].name, "My Template");
    assert.equal(editor.templateNameOpen, false);
    assert.equal(editor.templateNameDraft, "");
    assert.equal(editor.error, "");
    assert.equal(notices.at(-1).level, "info");
    assert.match(notices.at(-1).title, /Saved template/);
    const templateId = savedStore.templates[0].id;

    // Saving an existing name updates it instead of duplicating
    const updateEditor = makeEditor("my template");
    updateEditor.prioValue = "low";
    updateEditor.saveEditorAsTemplate(cx);
    await jobs.shift()(cx);
    const updatedStore = JSON.parse(runtime.raw);
    assert.equal(updatedStore.templates.length, 1);
    assert.equal(updatedStore.templates[0].id, templateId);
    assert.equal(updatedStore.templates[0].priority, "low");
    assert.match(notices.at(-1).title, /Updated template/);

    // Limit reached warns without writing
    const fullTemplates = Array.from({ length: MAX_TASK_TEMPLATES }, (_, idx) => ({
      id: `tpl-${idx + 1}`,
      name: `Template ${idx + 1}`,
      priority: "medium",
      role: "",
      tags: [],
      description: "",
      subtasks: [],
    }));
    runtime.raw = JSON.stringify({ version: 2, nextSeq: 1, tasks: [], archived: [], templates: fullTemplates });
    const writesBeforeLimit = writeCount;
    const limitEditor = makeEditor("One too many");
    limitEditor.saveEditorAsTemplate(cx);
    await jobs.shift()(cx);
    assert.equal(writeCount, writesBeforeLimit);
    assert.equal(JSON.parse(runtime.raw).templates.length, MAX_TASK_TEMPLATES);
    assert.equal(notices.at(-1).level, "warning");
    assert.equal(notices.at(-1).title, tr("en", "templateLimitTitle"));
    assert.match(notices.at(-1).body, new RegExp(String(MAX_TASK_TEMPLATES)));
    assert.equal(limitEditor.templateBusy, false);

    // Deleting a custom template removes it from disk and updates the cached list
    const deleteEditor = new Kanban();
    Object.assign(deleteEditor, { role: "editor", disposed: false, templateBusy: false, templates: [] });
    deleteEditor.deleteCustomTemplate(cx, "tpl-2");
    await jobs.shift()(cx);
    const afterDelete = JSON.parse(runtime.raw);
    assert.equal(afterDelete.templates.length, MAX_TASK_TEMPLATES - 1);
    assert.equal(afterDelete.templates.some((tpl) => tpl.id === "tpl-2"), false);
    assert.equal(deleteEditor.templates.length, MAX_TASK_TEMPLATES - 1);
    assert.equal(notices.at(-1).level, "info");
    assert.match(notices.at(-1).title, /Removed template/);
    assert.match(notices.at(-1).title, /Template 2/);
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("exportCurrentBoardMarkdown, Ctrl+Shift+C, and copyTaskMarkdown write Markdown and notify accurately", async () => {
  const runtimeKey = "__kanbanMarkdownExportTest";
  const { Kanban, importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { SCOPE_KEY, PRIO_KEY, TAG_KEY, QUERY_KEY } = await importModule("ui");
    const { tr } = await importModule("i18n");
    const sharedValues = {};
    const notices = [];
    let clipboard = "";
    let stopCalls = 0;
    const tasks = [
      {
        id: "T-1",
        title: "Fix auth",
        description: "Handle OAuth callback",
        column: "todo",
        priority: "high",
        role: "shell",
        spaceId: "s1",
        spaceName: "App",
        folder: "",
        dependsOn: [],
        tags: ["auth"],
        subtasks: [{ id: "s1", text: "Add test", done: false }],
        tabName: "",
        runCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "T-2",
        title: "Write docs",
        description: "",
        column: "done",
        priority: "low",
        role: "shell",
        spaceId: "s2",
        spaceName: "Docs",
        folder: "",
        dependsOn: [],
        tags: ["docs"],
        subtasks: [],
        tabName: "",
        runCount: 0,
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const runtime = {
      raw: JSON.stringify({ version: 2, nextSeq: 3, tasks, archived: [], templates: [] }),
      props: () => ({ lang: "en" }),
      shared: (key) => sharedValues[key],
      setShared: (key, value) => { sharedValues[key] = value; },
      checking: () => false,
      appHome: () => "/tmp",
      spaces: () => [
        { id: "s1", name: "App", active: true, tabs: [] },
        { id: "s2", name: "Docs", active: false, tabs: [] },
      ],
      notify: (msg) => notices.push(msg),
    };
    globalThis[runtimeKey] = runtime;
    const cx = {
      spawn: () => {},
      notify: () => {},
      stop_propagation: () => { stopCalls += 1; },
      write_to_clipboard: (text) => { clipboard = text; },
    };
    const board = new Kanban();
    Object.assign(board, {
      role: "board",
      disposed: false,
      store: JSON.parse(runtime.raw),
      executors: [],
      selectedIds: new Set(),
      selectMode: false,
      selectionAnchorId: null,
      selectionAnchorCol: null,
      selectedTaskId: null,
      quickAddOpen: false,
      quickAddFocused: false,
      batchTagOpen: false,
      batchTagFocused: false,
      undoStack: [],
      redoStack: [],
      colScrollHandles: {},
    });

    assert.equal(board.exportCurrentBoardMarkdown(cx), true);
    assert.match(clipboard, /^# Herdr Kanban/);
    assert.match(clipboard, /## Todo \(1\)/);
    assert.match(clipboard, /## Done \(1\)/);
    assert.match(clipboard, /- \[ \] \*\*T-1\*\* Fix auth/);
    assert.match(clipboard, /  - \[ \] Add test/);
    assert.match(clipboard, /- \[x\] \*\*T-2\*\* Write docs/);
    assert.equal(notices.at(-1).title, "Copied 2 tasks as Markdown");
    assert.equal(notices.at(-1).level, "info");

    assert.equal(board.exportCurrentBoardMarkdown(cx, { tasks: [tasks[0]] }), true);
    assert.equal(notices.at(-1).title, "Copied 1 task as Markdown");
    assert.equal(board.exportCurrentBoardMarkdown(cx, { tasks: tasks.slice(), columnKey: "done" }), true);
    assert.match(clipboard, /## Done \(1\)/);
    assert.equal(clipboard.includes("Fix auth"), false);

    clipboard = "keep";
    assert.equal(board.exportCurrentBoardMarkdown(cx, { tasks: [] }), false);
    assert.equal(clipboard, "keep");
    assert.equal(notices.at(-1).title, tr("en", "exportMdEmpty"));

    sharedValues[SCOPE_KEY] = "space";
    sharedValues[PRIO_KEY] = "high";
    sharedValues[TAG_KEY] = "auth";
    sharedValues[QUERY_KEY] = "oauth";
    assert.equal(board.exportCurrentBoardMarkdown(cx), true);
    assert.match(clipboard, /> Filters: App · High · #auth · "oauth"/);
    assert.match(clipboard, /Fix auth/);
    assert.equal(clipboard.includes("Write docs"), false);
    assert.equal(notices.at(-1).title, "Copied 1 task as Markdown");

    sharedValues[SCOPE_KEY] = "all";
    sharedValues[PRIO_KEY] = "all";
    sharedValues[TAG_KEY] = "";
    sharedValues[QUERY_KEY] = "";

    clipboard = "";
    stopCalls = 0;
    board.handleBoardKeyDown({ key: "c", modifiers: { control: true, shift: true } }, cx, [tasks[0]], new Map(), new Map());
    assert.equal(stopCalls, 1);
    assert.match(clipboard, /Fix auth/);
    assert.equal(clipboard.includes("Write docs"), false);

    clipboard = "";
    board.handleBoardKeyDown({ key: "c", modifiers: { platform: true, shift: true } }, cx, [tasks[1]], new Map(), new Map());
    assert.equal(stopCalls, 2);
    assert.match(clipboard, /Write docs/);

    clipboard = "";
    assert.equal(board.copyTaskMarkdown(cx, tasks[0]), true);
    assert.match(clipboard, /- \[ \] \*\*T-1\*\* Fix auth/);
    assert.match(clipboard, /  - \[ \] Add test/);
    assert.equal(notices.at(-1).title, "Copied T-1 as Markdown");
    assert.equal(notices.at(-1).level, "info");
    clipboard = "unchanged";
    assert.equal(board.copyTaskMarkdown(cx, null), false);
    assert.equal(clipboard, "unchanged");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});
