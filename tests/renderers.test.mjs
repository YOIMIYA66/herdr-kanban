import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadKanbanModule, createMockTheme, createMockCx } from "./helpers.mjs";

test("Kanban renderer and controller modules are acyclic and export their public entrypoints", () => {
  const files = ["ui", "card", "board-bars", "board", "chrome", "editor", "overlays", "batch", "actions", "main"];
  const sources = Object.fromEntries(files.map((name) => [
    name,
    readFileSync(new URL(`../mods/kanban/${name}.js`, import.meta.url), "utf8"),
  ]));
  for (const name of files.slice(0, -1)) {
    assert.doesNotMatch(sources[name], /from\s+["']\.\/main\.js["']/);
  }
  assert.doesNotMatch(sources.ui, /from\s+["']\.\/(?:card|board-bars|board|chrome|editor|overlays|batch|actions)\.js["']/);
  assert.doesNotMatch(sources.card, /from\s+["']\.\/(?:board-bars|board|chrome|editor|overlays|batch|actions)\.js["']/);
  assert.doesNotMatch(sources["board-bars"], /from\s+["']\.\/(?:card|board|chrome|editor|overlays|batch|actions)\.js["']/);
  assert.doesNotMatch(sources.board, /from\s+["']\.\/(?:chrome|editor|overlays|batch|actions)\.js["']/);
  assert.doesNotMatch(sources.chrome, /from\s+["']\.\/(?:card|board-bars|board|editor|overlays|batch|actions)\.js["']/);
  assert.doesNotMatch(sources.editor, /from\s+["']\.\/(?:card|board-bars|board|chrome|overlays|batch|actions)\.js["']/);
  assert.doesNotMatch(sources.overlays, /from\s+["']\.\/(?:card|board-bars|board|chrome|editor|batch|actions)\.js["']/);
  assert.doesNotMatch(sources.batch, /from\s+["']\.\/(?:card|board-bars|board|chrome|editor|overlays|actions)\.js["']/);
  assert.doesNotMatch(sources.actions, /from\s+["']\.\/(?:card|board-bars|board|chrome|editor|overlays|batch)\.js["']/);
  const renderers = {
    board: ["renderBoard"],
    chrome: ["renderHeader", "renderSpacePicker", "renderNewMenu", "renderTerminalsBar", "renderPaneHeader"],
    editor: ["renderEditor", "renderAiPlanner"],
    overlays: ["renderCardMenu", "renderArchive", "renderHandoff", "renderQuickLook", "renderShortcuts"],
  };
  for (const [name, exports] of Object.entries(renderers)) {
    for (const exported of exports) {
      assert.match(sources[name], new RegExp(`export function ${exported}\\(view,`));
    }
  }
  assert.match(sources.card, /export function renderCard\(\s*view,/);
  assert.match(sources["board-bars"], /export function renderBoardTopBars\(\s*view,/);
  assert.match(sources["board-bars"], /export function renderBoardBottomBars\(\s*view,/);
  assert.match(sources.batch, /export const batchMethods = \{/);
  assert.match(sources.actions, /export const actionMethods = \{/);
  assert.match(sources.main, /export default class Kanban extends View/);
  assert.match(sources.main, /Object\.assign\(Kanban\.prototype,\s*batchMethods,\s*actionMethods\)/);
});

test("all extracted board, chrome, editor, and overlay renderers execute cleanly", async () => {
  const runtimeKey = "__kanbanAllRenderersSmokeTest";
  const task = {
    id: "T-1",
    title: "Ship fix",
    description: "Inspect parser",
    column: "todo",
    priority: "medium",
    role: "shell",
    spaceId: "s-1",
    dependsOn: [],
    tags: ["auth", "ui"],
    runCount: 0,
    tabName: "",
    createdAt: 1,
    updatedAt: 1,
  };
  const space = { id: "s-1", name: "acme-api", active: true, folder: "/work/acme-api", tabs: [{ id: "tab-1", name: "shell", active: true }] };
  const pane = { id: "pane-1", tab: "tab-1", focused: true, terminal: "term-1", cwd: "/work/acme-api", program: { name: "shell" } };
  let activeProps = { lang: "en", overlay: "card-menu", task, pane: "pane-1" };
  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => [space],
    panes: () => [pane],
    terminals: () => [{ address: "term-1", status: "idle" }],
    focused: () => ({ pane: "pane-1", tab: "tab-1" }),
    props: () => activeProps,
    run: () => {},
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1, wsl: "" }),
    keys: () => [
      { section: "global", action: "tab.new", keys: "secondary-shift-t" },
      { section: "global", action: "space.new", keys: "secondary-shift-n" },
    ],
    shared: () => undefined,
    setShared: () => {},
    checking: () => false,
    notify: () => {},
    closeOverlay: () => {},
    pickFiles: async () => [],
    setAgentOrder: () => {},
    setBadge: () => {},
    setWindowTitle: () => {},
    layoutOptions: () => ({ motion: "reduced", space_marks: "color", card_density: "comfortable" }),
    home: () => "/home/user",
    terminalRows: () => ({ total: 0, rows: [] }),
    updates: () => ({ app: { ready: null, available: null, downloading: false }, mode: "auto" }),
  };
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);

  try {
    const { renderBoard } = await importModule("board");
    const { renderHeader, renderSpacePicker, renderNewMenu, renderTerminalsBar, renderPaneHeader } = await importModule("chrome");
    const { renderEditor, renderAiPlanner } = await importModule("editor");
    const { renderCardMenu, renderArchive, renderHandoff, renderQuickLook, renderShortcuts } = await importModule("overlays");
    const t = {
      background: "bg", canvas: "canvas", chrome: "chrome", surface: "surface", raised: "raised", popover: "popover",
      border: "border", input: "input", hover: "hover", selected: "selected", foreground: "fg",
      muted: "muted", dim: "dim", accent: "accent", solid: "solid", solid_foreground: "sfg",
      working: "working", blocked: "blocked", idle: "idle", ansi2: "ansi2",
    };
    const cx = { notify: () => {}, spawn: () => {}, stop_propagation: () => {}, timer: { after: () => ({ cancel() {} }) } };
    const view = {
      handle: {},
      boardHandle: {},
      store: { tasks: [task], archived: [{ ...task, id: "T-2", column: "done", archivedAt: 10 }] },
      allTasks: [task],
      executors: [{ key: "codex", name: "Codex", installed: true, run: ["codex"] }],
      headerRawWidth: 1200,
      boardRawWidth: 1200,
      selectedIds: new Set(),
      selectMode: false,
      undoStack: [],
      redoStack: [],
      undoBanner: null,
      quickAddOpen: false,
      batchTagOpen: false,
      lastSearchFocus: 0,
      searchFocused: false,
      searchInputs: { en: { focus: () => {}, set_value: () => {} }, zh: { focus: () => {}, set_value: () => {} } },
      popupRevealed: true,
      spaceCursor: 0,
      newMenuCursor: 0,
      executorsFailed: false,
      executorsLoading: false,
      cardMenuCursor: 0,
      paneHovered: false,
      tabsScroll: {},
      editingId: "T-1",
      editingTask: task,
      titleInput: {},
      descInput: {},
      tagsInput: {},
      titleFocused: false,
      descFocused: false,
      tagsFocused: false,
      titleText: task.title,
      descText: task.description,
      tagsList: ["auth"],
      tagsText: "auth",
      colValue: "todo",
      prioValue: "medium",
      roleValue: "shell",
      spaceIdValue: "s-1",
      dependsOn: [],
      unlinkRequested: false,
      saving: false,
      aiMode: "plan",
      aiRole: "codex",
      aiSpaceId: "s-1",
      aiGoalInput: {},
      aiGoalFocused: false,
      aiGoalText: "",
      aiLaunching: false,
      archiveInput: {},
      archiveFocused: false,
      archiveQuery: "",
      archiveBusy: false,
      confirmClearArchive: false,
      handoffTask: task,
      handoffRole: "codex",
      handoffNoteInput: {},
      handoffNoteFocused: false,
      handoffNote: "",
      handoffOpenChanges: false,
      handoffBusy: false,
      qlHistory: [],
      qlTaskId: "T-1",
      syncIfStale: () => {},
      currentWorkspaceMode: () => "split",
      activeInspectorTab: () => null,
      isDockCollapsed: () => false,
    };

    assert.doesNotThrow(() => renderBoard(view, t, cx));
    assert.doesNotThrow(() => renderHeader(view, t, cx));
    assert.doesNotThrow(() => renderSpacePicker(view, t));
    assert.doesNotThrow(() => renderNewMenu(view, t));
    assert.doesNotThrow(() => renderTerminalsBar(view, t));
    assert.doesNotThrow(() => renderPaneHeader(view, t));
    assert.doesNotThrow(() => renderEditor(view, t, cx));
    assert.doesNotThrow(() => renderAiPlanner(view, t, cx));
    assert.doesNotThrow(() => renderCardMenu(view, t));
    assert.doesNotThrow(() => renderArchive(view, t, cx));
    assert.doesNotThrow(() => renderHandoff(view, t, cx));
    activeProps = { lang: "en", overlay: "quick-look", taskId: "T-1", task };
    assert.doesNotThrow(() => renderQuickLook(view, t, cx));
    assert.doesNotThrow(() => renderShortcuts(view, t));
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("kanban layout defines seamless sheet, live Look options, and bare inspectors", () => {
  const layout = JSON.parse(readFileSync(new URL("../layouts/kanban.json", import.meta.url), "utf8"));
  assert.equal(layout.terminal_padding.join(","), "10,14");
  assert.deepEqual(Object.keys(layout.options), ["pane_gaps", "pane_veil", "space_marks", "card_density", "motion", "blocked_preview"]);
  assert.equal(layout.options.pane_gaps.default, "off");
  assert.equal(layout.options.pane_veil.default, "subtle");
  assert.equal(layout.options.space_marks.default, "color");
  assert.equal(layout.options.card_density.default, "comfortable");
  assert.equal(layout.options.motion.default, "smooth");
  assert.equal(layout.options.blocked_preview.default, "on");
  for (const value of ["4", "8", "12"]) {
    const set = layout.options.pane_gaps.set[value];
    assert.equal(set["dock-sheet"].gap, Number(value));
    assert.equal(set["live-terminals"].content.pane.gap, Number(value));
    assert.deepEqual(set.inspector.corners.radii, [11, 11, 11, 11]);
  }
  assert.equal(layout.options.pane_veil.set.off["live-terminals"].content.pane.veil, 0);

  const find = (node, id) => {
    if (node?.id === id) return node;
    for (const child of node?.children ?? []) {
      const found = find(child, id);
      if (found) return found;
    }
    return null;
  };
  const dock = find(layout, "dock-sheet");
  assert.deepEqual(dock.corners, { radii: [11, 11, 11, 11], outside: "canvas" });
  for (const forbidden of ["border", "radius", "shadow"]) assert.equal(forbidden in dock, false);
  const pane = find(layout, "live-terminals").content.pane;
  assert.equal(pane.veil, 0.14);
  assert.equal(pane.focus_lone, false);
  assert.equal(pane.header.program_background, true);
  assert.equal(pane.header.height, 32);
  assert.equal(find(layout, "inspector").hidden, true);
  assert.deepEqual(find(layout, "inspector-files").content, { mod: "files", props: { bare: true } });
  assert.deepEqual(find(layout, "inspector-changes").content, { mod: "changes", props: { bare: true } });
});

test("kanban manifest registers the complete native command palette", () => {
  const manifest = JSON.parse(readFileSync(new URL("../mods/kanban/mod.json", import.meta.url), "utf8"));
  assert.equal(manifest.place, "none");
  assert.equal(manifest.focusable, true);
  assert.deepEqual(
    manifest.palette.map((entry) => entry.command),
    [
      "kanban.new",
      "kanban.ai_plan",
      "kanban.search",
      "kanban.spaces",
      "kanban.toggle_changes",
      "kanban.toggle_files",
      "kanban.shortcuts",
      "kanban.toggle_dock",
      "kanban.toggle_density",
      "kanban.select_mode",
      "kanban.archive",
      "kanban.undo",
      "kanban.redo",
      "kanban.lang",
    ],
  );
  for (const entry of manifest.palette) {
    assert.equal(entry.group, "Kanban");
    assert.ok(entry.title.startsWith("Kanban: "));
    assert.ok(entry.words.length > 0);
  }
});

test("chevron-up.svg uses monochrome currentColor with zero hardcoded hex colors", () => {
  const svgSrc = readFileSync(new URL("../mods/kanban/chevron-up.svg", import.meta.url), "utf8");
  assert.ok(svgSrc.includes("currentColor"));
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(svgSrc), false);
});

test("arrow-down-wide-narrow.svg uses monochrome currentColor and undoActionLabel formats batch/sort actions", async () => {
  const svgSource = readFileSync(new URL("../mods/kanban/arrow-down-wide-narrow.svg", import.meta.url), "utf8");
  assert.match(svgSource, /<svg[\s\S]*stroke="currentColor"[\s\S]*<\/svg>/);
  assert.doesNotMatch(svgSource, /#[0-9a-fA-F]{3,8}/);

  const runtimeKey = "__kanbanBatchUndoLabelTest";
  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    globalThis[runtimeKey] = { shared: () => undefined, props: () => ({}) };
    const { undoActionLabel } = await importModule("ui");
    assert.equal(undoActionLabel("en", { kind: "sort_priority", count: 5 }), "Sort by priority (5)");
    assert.equal(undoActionLabel("zh", { kind: "sort_priority", count: 5 }), "按优先级排序（5）");
    assert.equal(undoActionLabel("en", { kind: "batch_move", count: 3 }), "Batch move (3)");
    assert.equal(undoActionLabel("zh", { kind: "batch_priority", count: 4 }), "批量设优先级（4）");
    assert.equal(undoActionLabel("en", { kind: "batch_tag", count: 3 }), "Batch add tag (3)");
    assert.equal(undoActionLabel("zh", { kind: "batch_untag", count: 2 }), "批量移除标签（2）");
    assert.equal(undoActionLabel("zh", { kind: "batch_archive", count: 4 }), "批量归档（4）");
    assert.equal(undoActionLabel("en", { kind: "batch_delete", count: 2 }), "Batch delete (2)");
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("macOS traffic lights inset, WSL distro badge, and remote machine chips render cleanly across platforms", async () => {
  const runtimeKey = "__kanbanCrossPlatformRendererTest";
  let currentWindow = { platform: "macos", titlebar: "none", fullscreen: false, maximized: false, traffic_lights: [12, 16] };
  let currentSettings = { zoom: 1.25, wsl: "Ubuntu" };
  let currentSpaces = [
    { id: "s-local", name: "local-repo", active: true, folder: "/Users/dev/local-repo", tabs: [] },
    { id: "s-remote", name: "gpu-box", active: false, machine: "dev-cluster", folder: "/srv/gpu-box", tabs: [] },
  ];
  const task = {
    id: "T-1",
    title: "Verify remote build",
    description: "Inspect remote worker logs",
    column: "in_progress",
    priority: "high",
    role: "codex",
    spaceId: "s-remote",
    spaceName: "gpu-box",
    dependsOn: [],
    tags: ["infra"],
    runCount: 1,
    tabName: "",
    createdAt: 1,
    updatedAt: 1,
  };

  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => currentSpaces,
    panes: () => [],
    terminals: () => [],
    focused: () => ({}),
    props: () => ({ lang: "en", overlay: "space-picker" }),
    run: () => {},
    window: () => currentWindow,
    layout: () => ({ traffic_lights: [12, 16] }),
    settings: () => currentSettings,
    shared: () => undefined,
    setShared: () => {},
    checking: () => false,
    notify: () => {},
    closeOverlay: () => {},
    setAgentOrder: () => {},
    setBadge: () => {},
    setWindowTitle: () => {},
    layoutOptions: () => ({ motion: "reduced", space_marks: "letter", card_density: "comfortable" }),
    home: () => "/Users/dev",
    terminalRows: () => ({ total: 0, rows: [] }),
    updates: () => ({ app: { ready: "0.1.22", available: "0.1.22", downloading: false }, mode: "auto" }),
  };

  const { importModule, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const { headerMacInset } = await importModule("ui");
    const { renderHeader, renderSpacePicker } = await importModule("chrome");
    const { renderCard } = await importModule("card");
    const t = createMockTheme();
    const cx = createMockCx();
    const view = {
      handle: {},
      boardHandle: {},
      store: { tasks: [task], archived: [] },
      executors: [{ key: "codex", name: "Codex", installed: true, run: ["codex"] }],
      headerRawWidth: 1100,
      lastSearchFocus: 0,
      searchFocused: false,
      searchInputs: { en: { focus: () => {}, set_value: () => {} }, zh: { focus: () => {}, set_value: () => {} } },
      popupRevealed: true,
      spaceCursor: 0,
      syncIfStale: () => {},
      readCachedTail: () => "",
    };

    // macOS non-fullscreen reserves traffic lights scaled by zoom; fullscreen or non-macos returns standard 14px inset
    assert.equal(headerMacInset(1), 78);
    assert.equal(headerMacInset(1.25), 62.4);
    assert.doesNotThrow(() => renderHeader(view, t, cx));
    assert.doesNotThrow(() => renderSpacePicker(view, t));

    currentWindow = { ...currentWindow, fullscreen: true };
    assert.equal(headerMacInset(1), 14);
    assert.doesNotThrow(() => renderHeader(view, t, cx));

    // Linux / Windows with remote active space and WSL set
    currentWindow = { platform: "linux", titlebar: "none", fullscreen: false, maximized: false, buttons: true };
    currentSpaces = [
      { id: "s-local", name: "local-repo", active: false, folder: "/home/dev/local-repo", tabs: [] },
      { id: "s-remote", name: "gpu-box", active: true, machine: "dev-cluster", folder: "/srv/gpu-box", tabs: [] },
    ];
    assert.equal(headerMacInset(1), 14);
    assert.doesNotThrow(() => renderHeader(view, t, cx));
    const spaceById = new Map(currentSpaces.map((s) => [s.id, s]));
    const byId = new Map([[task.id, task]]);
    assert.doesNotThrow(() => renderCard(view, t, task, byId, null, null, true, false, spaceById));
    assert.doesNotThrow(() => renderCard(view, t, task, byId, null, null, true, true, spaceById));
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});
