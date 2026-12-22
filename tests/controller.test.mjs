import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeStore,
  cloneStoreSnapshot,
  archiveSingleTask,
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
