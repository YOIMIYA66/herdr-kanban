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
  const layoutMathSrc = readFileSync(new URL("../mods/kanban/layout-math.js", import.meta.url), "utf8");
  const storeSrc = readFileSync(new URL("../mods/kanban/store.js", import.meta.url), "utf8");
  assert.doesNotMatch(layoutMathSrc, /\bfrom\s+["']/);
  const storeImports = [...storeSrc.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]);
  assert.ok(storeImports.length > 0);
  assert.ok(storeImports.every((specifier) => specifier === "./layout-math.js"));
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
    overlays: ["renderCardMenu", "renderArchive", "renderHandoff", "renderQuickLook", "renderShortcuts", "renderConfirm", "renderTerminalMenu", "renderRenamePane"],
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
    const { renderCardMenu, renderArchive, renderHandoff, renderQuickLook, renderShortcuts, renderConfirm, renderTerminalMenu, renderRenamePane } = await importModule("overlays");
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
      spaceScroll: { y: 0, viewportH: 200, kind: "wheel", active: false, railHovered: false, drag: null },
      newMenuCursor: -1,
      newMenuScrollState: { y: 0, viewportH: 227, kind: "wheel", active: false, railHovered: false, drag: null },
      dockTabsScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
      tagBarScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
      unlinkedAgentsScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
      executorsFailed: false,
      executorsLoading: false,
      cardMenuCursor: -1,
      paneHovered: false,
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
      termMenuCursor: 0,
      renameInput: {},
      renameFocused: true,
      renameText: "",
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
    activeProps = {
      lang: "zh",
      overlay: "confirm-1",
      confirm: { kind: "close_space", name: "acme-api", tabCount: 1, termCount: 1 },
      command: { name: "space.close", args: { id: "s-1", confirmed: true } },
    };
    assert.doesNotThrow(() => renderConfirm(view, t));
    activeProps = { tab: "pane", target: { pane: "pane-1", terminal: "term-1" }, overlay: "term-menu-1" };
    assert.doesNotThrow(() => renderTerminalMenu(view, t));
    activeProps = { role: "rename-pane", pane: "pane-1", value: "pwsh", overlay: "rename-1" };
    assert.doesNotThrow(() => renderRenamePane(view, t));
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

test("kanban layout defines seamless sheet, live Look options, and bare inspectors", () => {
  const layout = JSON.parse(readFileSync(new URL("../layouts/kanban.json", import.meta.url), "utf8"));
  assert.equal(layout.terminal_menu, "kanban");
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
      "kanban.export_markdown",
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

test("Quick-Look, Space Picker, and Card Menu handle GPUI native arrow keys and scroll reveal cleanly", async () => {
  const runtimeKey = "__kanbanOverlayNavKeyTest";
  const tasks = [
    { id: "T-1", title: "First", description: "", column: "todo", priority: "high", role: "codex", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 1, updatedAt: 1 },
    { id: "T-2", title: "Second", description: "", column: "in_progress", priority: "medium", role: "codex", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 2, updatedAt: 2 },
  ];
  const manySpaces = Array.from({ length: 10 }, (_, idx) => ({
    id: `s-${idx + 1}`,
    name: `repo-${idx + 1}`,
    active: idx === 0,
    folder: `/work/repo-${idx + 1}`,
    tabs: [],
  }));
  const capturedKeyHandlers = new Map();
  let lastId = "";
  const { registerHooks } = await import("node:module");
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "theme", "window", "layout",
    "settings", "keys", "knownAgents", "openOverlay", "closeOverlay", "pickFolder", "pickFiles", "setAgentOrder", "appHome",
    "readTextFile", "writeTextFile", "shared", "setShared", "checking", "notify", "nextCommand", "watchFolder",
    "setBadge", "setWindowTitle", "layoutOptions", "home", "terminalRows", "updates",
  ];
  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => manySpaces,
    panes: () => [],
    terminals: () => [],
    focused: () => ({}),
    props: () => ({ lang: "en", overlay: "ov-test", task: tasks[0], taskId: "T-1" }),
    run: () => {},
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1 }),
    keys: () => [],
    shared: () => undefined,
    setShared: () => {},
    checking: () => false,
    notify: () => {},
    closeOverlay: () => {},
    layoutOptions: () => ({ motion: "reduced", space_marks: "color", card_density: "comfortable" }),
    home: () => "/home/user",
    terminalRows: () => ({ total: 0, rows: [] }),
    updates: () => ({ app: {}, mode: "auto" }),
    __captureKey: (id, fn) => capturedKeyHandlers.set(id, fn),
    __setLastId: (id) => { lastId = id; },
    __getLastId: () => lastId,
  };
  const elementSource = `
    const createElement = () => {
      let ownId = "";
      const element = new Proxy({}, {
        get: (_target, prop) => (...args) => {
          if (prop === "id") { ownId = String(args[0] ?? ""); globalThis.${runtimeKey}.__setLastId(ownId); }
          if (prop === "on_key_down" && ownId) globalThis.${runtimeKey}.__captureKey(ownId, args[0]);
          return element;
        },
      });
      return element;
    };
  `;
  const herdrSource = `const r = () => globalThis.${runtimeKey}; ${herdrExports.map((n) => `export const ${n} = (...a) => r().${n}(...a);`).join("\n")}`;
  const urls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(`${elementSource} export class View {}; export const div = createElement; export const svg = createElement; export const image = createElement;`)],
    ["gpui-base", dataUrl(`${elementSource} export const h_flex = createElement; export const v_flex = createElement; export const Input = { new: createElement }; export const Textarea = { new: createElement }; export const Scrollbar = { new: createElement, vertical: createElement, horizontal: createElement }; export const TextView = { new: createElement, markdown: createElement };`)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (urls.has(specifier)) return { url: urls.get(specifier), shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js") && context.parentURL?.includes("/mods/kanban/")) {
        const resolved = new URL(specifier, context.parentURL);
        resolved.search = runtimeKey;
        return { url: resolved.href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { renderQuickLook, renderCardMenu } = await import(`../mods/kanban/overlays.js?${runtimeKey}`);
    const { renderSpacePicker } = await import(`../mods/kanban/chrome.js?${runtimeKey}`);
    const t = createMockTheme();
    const cx = createMockCx();

    // Quick-Look steps with GPUI native "right" / "left" and returns via Alt + "left"
    const qlView = {
      handle: {},
      store: { tasks, archived: [] },
      allTasks: tasks,
      executors: [],
      qlTaskId: "T-1",
      qlHistory: [],
      syncIfStale: () => {},
    };
    renderQuickLook(qlView, t, cx);
    const qlKey = capturedKeyHandlers.get("kanban-quick-look");
    assert.equal(typeof qlKey, "function");
    qlKey({ key: "right", modifiers: {} }, cx);
    assert.equal(qlView.qlTaskId, "T-2");
    qlView.qlHistory = ["T-1"];
    qlKey({ key: "left", modifiers: { alt: true } }, cx);
    assert.equal(qlView.qlTaskId, "T-1");
    assert.deepEqual(qlView.qlHistory, []);

    // Space Picker smoothly reveals off-screen space when stepping down with GPUI "down"
    const spView = {
      handle: {},
      popupRevealed: true,
      spaceCursor: 6,
      spaceKeyNav: false,
      spaceScroll: { y: 0, viewportH: 222, kind: "wheel", active: false, railHovered: false, drag: null, lastWheelAt: 0, lastWheelDir: 0, streak: 0, idleTimer: null },
      activateSpaceEntry: () => {},
    };
    renderSpacePicker(spView, t);
    const spKey = capturedKeyHandlers.get("kb-space-popup");
    assert.equal(typeof spKey, "function");
    spKey({ key: "down", modifiers: {} }, cx);
    assert.equal(spView.spaceKeyNav, true);
    assert.equal(spView.spaceCursor, 7);
    assert.ok(spView.spaceScroll.y > 0, `expected spaceScroll.y (${spView.spaceScroll.y}) to advance to reveal row 7`);

    // Card Menu starts unfocused (-1), activates keyboard focus on "down", and dispatches advertised hotkeys live
    const cmEvents = [];
    const cmView = {
      handle: {},
      popupRevealed: true,
      cardMenuCursor: -1,
      confirmDelete: false,
      allTasks: tasks,
      openQuickLook: (task) => cmEvents.push(`ql:${task.id}`),
      openEditor: (task) => cmEvents.push(`edit:${task.id}`),
      deleteCardMenuTask: (_cx, task) => cmEvents.push(`delete:${task.id}`),
    };
    renderCardMenu(cmView, t);
    const cmKey = capturedKeyHandlers.get("kb-card-menu");
    assert.equal(typeof cmKey, "function");
    cmKey({ key: "down", modifiers: {} }, cx);
    assert.equal(cmView.cardMenuCursor, 0);
    cmKey({ key: "space", key_char: " ", modifiers: {} }, cx);
    cmKey({ key: "e", modifiers: {} }, cx);
    cmKey({ key: "delete", modifiers: {} }, cx);
    assert.deepEqual(cmEvents, ["ql:T-1", "edit:T-1", "delete:T-1"]);
  } finally {
    hooks.deregister();
    delete globalThis[runtimeKey];
  }
});

test("batch delete uses crimson destructive material and solid primary CTAs omit redundant border strokes", async () => {
  const { registerHooks } = await import("node:module");
  const runtimeKey = "__kanbanMaterialStyleTest";
  const recorded = new Map();
  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => [{ id: "s-1", name: "acme", active: true, folder: "/work/acme", tabs: [] }],
    panes: () => [],
    terminals: () => [],
    focused: () => null,
    props: () => ({ lang: "zh" }),
    run: () => {},
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1, wsl: "" }),
    keys: () => [],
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
    recordStyle: (id, key, value) => {
      if (!id) return;
      if (!recorded.has(id)) recorded.set(id, {});
      recorded.get(id)[key] = value;
    },
  };
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "window", "layout",
    "settings", "keys", "closeOverlay", "pickFiles", "setAgentOrder", "appHome", "readTextFile",
    "writeTextFile", "shared", "setShared", "checking", "notify", "setBadge", "setWindowTitle",
    "layoutOptions", "home", "terminalRows", "updates",
  ];
  const herdrSource = `const rt = () => globalThis.${runtimeKey}; ${herdrExports.map((n) => `export const ${n} = (...a) => rt().${n}(...a);`).join(" ")}`;
  const gpuiEl = `
    const createElement = () => {
      let curId = "";
      const pending = {};
      const flush = () => {
        if (!curId) return;
        for (const [k, v] of Object.entries(pending)) globalThis.${runtimeKey}.recordStyle(curId, k, v);
      };
      const el = new Proxy({}, {
        get: (_t, prop) => (...args) => {
          if (prop === "id") { curId = String(args[0] ?? ""); flush(); }
          else if (prop === "bg" || prop === "text_color" || prop === "border" || prop === "border_color") {
            pending[prop] = args[0];
            if (curId) globalThis.${runtimeKey}.recordStyle(curId, prop, args[0]);
          } else if (prop === "when") {
            if (args[0] && typeof args[1] === "function") args[1](el);
          }
          return el;
        },
      });
      return el;
    };
  `;
  const urls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(`${gpuiEl} export const div = createElement; export const svg = createElement; export const image = createElement;`)],
    ["gpui-base", dataUrl(`${gpuiEl} export const h_flex = createElement; export const v_flex = createElement; export const Input = { new: createElement }; export const Scrollbar = { vertical: createElement };`)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (urls.has(specifier)) return { url: urls.get(specifier), shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js") && context.parentURL?.includes("/mods/kanban/")) {
        const resolved = new URL(specifier, context.parentURL);
        resolved.search = runtimeKey;
        return { url: resolved.href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { renderBoardBottomBars } = await import(`../mods/kanban/board-bars.js?${runtimeKey}`);
    const { renderHeader } = await import(`../mods/kanban/chrome.js?${runtimeKey}`);
    const { computeSurfacePalette } = await import(`../mods/kanban/store.js?${runtimeKey}`);
    const t = {
      canvas: "#101114",
      background: "#121316",
      chrome: "#15171b",
      surface: "#1b1d22",
      raised: "#252830",
      popover: "#1e2026",
      border: "#2e323c",
      input: "#2e323c",
      hover: "#2a2e38",
      selected: "#313644",
      foreground: "#e6e8ed",
      muted: "#9ca3af",
      dim: "#6b7280",
      accent: "#7aa2f7",
      solid: "#f3f4f6",
      solid_foreground: "#111317",
      working: "#e5b567",
      blocked: "#ef6b73",
      idle: "#6b7280",
      ansi2: "#7bc88f",
    };
    const m = computeSurfacePalette(t);
    const task = { id: "T-1", title: "Ship fix", column: "todo", priority: "medium", tags: [] };
    const cx = createMockCx();
    const baseOpts = {
      lang: "zh",
      smooth: false,
      allTasks: [task],
      filtered: [task],
      byId: new Map([[task.id, task]]),
      unlinkedAgents: [],
      multiActive: true,
      selectedCount: 1,
      selectedTasks: [task],
      activeSelectedIds: [task.id],
      allVisibleSelected: true,
      batchLayout: { gap: 6, compactLabels: false, hideGroupLabels: false },
      batchColumnKeys: { todo: "colTodo", in_progress: "colInProgressShort", in_review: "colInReviewShort", done: "colDone" },
      batchTagClean: "",
      tagCounts: [],
      showInlineBatchUndo: false,
      showStandaloneUndoBanner: false,
      extLabel: "",
    };

    const view = { confirmBatchDelete: false, batchTagOpen: false, undoStack: [], redoStack: [], store: { tasks: [task], archived: [] }, headerRawWidth: 1280, searchInputs: {}, syncIfStale: () => {} };
    renderBoardBottomBars(view, t, baseOpts);
    assert.equal(recorded.get("kb-batch-delete")?.text_color, m.danger);
    assert.equal(recorded.get("kb-batch-delete")?.bg, m.dangerTint);
    assert.notEqual(recorded.get("kb-batch-delete")?.text_color, t.working);

    recorded.clear();
    view.confirmBatchDelete = true;
    renderBoardBottomBars(view, t, baseOpts);
    assert.equal(recorded.get("kb-batch-delete")?.bg, m.danger);
    assert.equal(recorded.get("kb-batch-delete")?.text_color, m.dangerSolidInk);
    assert.equal(recorded.get("kb-batch-delete")?.border, undefined);

    recorded.clear();
    renderHeader(view, t, cx);
    assert.equal(recorded.get("kb-new-task")?.bg, t.solid);
    assert.equal(recorded.get("kb-new-task")?.border, undefined);
  } finally {
    hooks.deregister();
    delete globalThis[runtimeKey];
  }
});

test("renderConfirm localizes close_space confirmation in Chinese and executes confirmed command on Enter", async () => {
  const { registerHooks } = await import("node:module");
  const runtimeKey = "__kanbanConfirmOverlayTest";
  const texts = [];
  const ran = [];
  const closed = [];
  let keyHandler = null;
  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => [],
    panes: () => [],
    terminals: () => [],
    focused: () => null,
    props: () => ({
      lang: "zh",
      overlay: "ov-confirm",
      confirm: { kind: "close_space", name: "acme-api", tabCount: 1, termCount: 1 },
      command: { name: "space.close", args: { id: "sp-1", confirmed: true } },
    }),
    run: (name, args) => ran.push({ name, args }),
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1 }),
    keys: () => [],
    shared: () => undefined,
    setShared: () => {},
    checking: () => false,
    notify: () => {},
    closeOverlay: (id) => closed.push(id),
    pickFiles: async () => [],
    setAgentOrder: () => {},
    setBadge: () => {},
    setWindowTitle: () => {},
    layoutOptions: () => ({ motion: "reduced" }),
    home: () => "/home/user",
    terminalRows: () => null,
    updates: () => null,
    captureText: (val) => { if (typeof val === "string") texts.push(val); },
    captureKey: (fn) => { keyHandler = fn; },
  };
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "window", "layout",
    "settings", "keys", "closeOverlay", "pickFiles", "setAgentOrder", "appHome", "readTextFile",
    "writeTextFile", "shared", "setShared", "checking", "notify", "setBadge", "setWindowTitle",
    "layoutOptions", "home", "terminalRows", "updates",
  ];
  const herdrSource = `const rt = () => globalThis.${runtimeKey}; ${herdrExports.map((n) => `export const ${n} = (...a) => rt().${n}(...a);`).join(" ")}`;
  const gpuiEl = `
    const createElement = () => {
      const el = new Proxy({}, {
        get: (_t, prop) => (...args) => {
          if (prop === "child") globalThis.${runtimeKey}.captureText(args[0]);
          else if (prop === "on_key_down") globalThis.${runtimeKey}.captureKey(args[0]);
          else if (prop === "when" && args[0] && typeof args[1] === "function") args[1](el);
          return el;
        },
      });
      return el;
    };
  `;
  const urls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(`${gpuiEl} export const div = createElement; export const svg = createElement; export const image = createElement;`)],
    ["gpui-base", dataUrl(`${gpuiEl} export const h_flex = createElement; export const v_flex = createElement; export const Input = { new: createElement }; export const TextView = { markdown: createElement }; export const Scrollbar = { vertical: createElement };`)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (urls.has(specifier)) return { url: urls.get(specifier), shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js") && context.parentURL?.includes("/mods/kanban/")) {
        const resolved = new URL(specifier, context.parentURL);
        resolved.search = runtimeKey;
        return { url: resolved.href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { renderConfirm } = await import(`../mods/kanban/overlays.js?${runtimeKey}`);
    const cx = createMockCx();
    renderConfirm({ handle: {} }, createMockTheme());
    assert.ok(texts.includes("关闭工作空间？"));
    assert.ok(texts.includes("acme-api — 将关闭 1 个标签页、1 个终端。"));
    assert.ok(texts.includes("取消"));
    assert.ok(texts.includes("关闭空间"));
    assert.equal(typeof keyHandler, "function");

    keyHandler({ key: "escape" }, cx);
    assert.deepEqual(closed, ["ov-confirm"]);
    assert.deepEqual(ran, []);

    keyHandler({ key: "enter" }, cx);
    assert.deepEqual(closed, ["ov-confirm", "ov-confirm"]);
    assert.deepEqual(ran, [{ name: "space.close", args: { id: "sp-1", confirmed: true } }]);
  } finally {
    hooks.deregister();
    delete globalThis[runtimeKey];
  }
});

test("renderCardMenu balances shortcut hints and crimson confirm state while renderEditor keeps flex_none inputs", async () => {
  const { registerHooks } = await import("node:module");
  const runtimeKey = "__kanbanMenuAndEditorLayoutTest";
  const recorded = new Map();
  const texts = [];
  const task = {
    id: "T-7",
    title: "mr",
    description: "",
    column: "todo",
    priority: "medium",
    role: "codex",
    spaceId: "s-1",
    dependsOn: [],
    tags: [],
    runCount: 1,
    tabName: "T-7 mr",
    createdAt: 1,
    updatedAt: 1,
  };
  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => [{ id: "s-1", name: "acme", active: true, folder: "/work/acme", tabs: [] }],
    panes: () => [],
    terminals: () => [],
    focused: () => null,
    props: () => ({ lang: "zh", overlay: "ov-menu", task, executors: [{ key: "codex", name: "Codex", installed: true, run: ["codex"] }] }),
    run: () => {},
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1 }),
    keys: () => [],
    shared: () => undefined,
    setShared: () => {},
    checking: () => false,
    notify: () => {},
    closeOverlay: () => {},
    pickFiles: async () => [],
    setAgentOrder: () => {},
    setBadge: () => {},
    setWindowTitle: () => {},
    layoutOptions: () => ({ motion: "reduced" }),
    home: () => "/home/user",
    terminalRows: () => null,
    updates: () => null,
    record: (id, key, val) => {
      if (!id) return;
      if (!recorded.has(id)) recorded.set(id, {});
      recorded.get(id)[key] = val;
    },
    captureText: (val) => {
      if (typeof val === "string") texts.push(val);
    },
  };
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "window", "layout",
    "settings", "keys", "closeOverlay", "pickFiles", "setAgentOrder", "appHome", "readTextFile",
    "writeTextFile", "shared", "setShared", "checking", "notify", "setBadge", "setWindowTitle",
    "layoutOptions", "home", "terminalRows", "updates",
  ];
  const herdrSource = `const rt = () => globalThis.${runtimeKey}; ${herdrExports.map((n) => `export const ${n} = (...a) => rt().${n}(...a);`).join(" ")}`;
  const gpuiEl = `
    const createElement = () => {
      let curId = "";
      const pending = {};
      const flush = () => {
        if (!curId) return;
        for (const [k, v] of Object.entries(pending)) globalThis.${runtimeKey}.record(curId, k, v);
      };
      const el = new Proxy({}, {
        get: (_t, prop) => (...args) => {
          if (prop === "id") { curId = String(args[0] ?? ""); flush(); }
          else if (prop === "child") globalThis.${runtimeKey}.captureText(args[0]);
          else if (prop === "when") { if (args[0] && typeof args[1] === "function") args[1](el); }
          else if (["w", "h", "bg", "text_color", "text_size", "flex_none", "flex_1", "items_center"].includes(prop)) {
            const value = args.length > 0 ? args[0] : true;
            pending[prop] = value;
            if (curId) globalThis.${runtimeKey}.record(curId, prop, value);
          }
          return el;
        },
      });
      return el;
    };
  `;
  const urls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(`${gpuiEl} export const div = createElement; export const svg = createElement; export const image = createElement;`)],
    ["gpui-base", dataUrl(`${gpuiEl} export const h_flex = createElement; export const v_flex = createElement; export const Input = { new: createElement }; export const Textarea = { new: createElement }; export const TextView = { markdown: createElement }; export const Scrollbar = { vertical: createElement };`)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (urls.has(specifier)) return { url: urls.get(specifier), shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js") && context.parentURL?.includes("/mods/kanban/")) {
        const resolved = new URL(specifier, context.parentURL);
        resolved.search = runtimeKey;
        return { url: resolved.href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { renderCardMenu } = await import(`../mods/kanban/overlays.js?${runtimeKey}`);
    const { renderEditor } = await import(`../mods/kanban/editor.js?${runtimeKey}`);
    const { computeSurfacePalette } = await import(`../mods/kanban/store.js?${runtimeKey}`);
    const t = {
      canvas: "#101114", background: "#121316", chrome: "#15171b", surface: "#1b1d22", raised: "#252830",
      popover: "#1e2026", border: "#2e323c", input: "#2e323c", hover: "#2a2e38", selected: "#313644",
      foreground: "#e6e8ed", muted: "#9ca3af", dim: "#6b7280", accent: "#7aa2f7", solid: "#f3f4f6",
      solid_foreground: "#111317", working: "#e5b567", blocked: "#ef6b73", idle: "#6b7280", ansi2: "#7bc88f",
    };
    const m = computeSurfacePalette(t);
    const cmView = { handle: {}, cardMenuCursor: -1, confirmDelete: false, executors: [{ key: "codex", name: "Codex", installed: true }] };
    renderCardMenu(cmView, t);
    assert.equal(recorded.get("kb-card-menu")?.bg, t.popover);
    assert.equal(recorded.get("kb-card-menu")?.text_size, 12.8);
    assert.equal(recorded.get("kb-menu-quick-look")?.h, 31);
    assert.equal(recorded.get("kb-menu-move-T-7-todo")?.flex_1, true);
    assert.equal(recorded.get("kb-menu-prio-T-7-high")?.flex_1, true);
    for (const hint of ["Enter", "Space", "x", "e", "Del", "Codex"]) {
      assert.ok(texts.includes(hint), `expected card menu to include "${hint}"`);
    }

    recorded.clear();
    texts.length = 0;
    cmView.confirmDelete = true;
    renderCardMenu(cmView, t);
    assert.equal(recorded.get("kb-menu-delete")?.bg, m.danger);
    assert.equal(recorded.get("kb-menu-delete")?.text_color, m.dangerSolidInk);
    assert.equal(texts.includes("Del"), false);

    recorded.clear();
    const edView = {
      handle: {},
      allTasks: [task],
      executors: [{ key: "codex", name: "Codex", installed: true }],
      editingId: null,
      titleInput: {},
      descInput: {},
      tagsInput: {},
      titleFocused: false,
      descFocused: false,
      tagsFocused: false,
      tagsList: [],
      colValue: "todo",
      prioValue: "medium",
      roleValue: "codex",
      spaceIdValue: "",
      dependsOn: [],
      hadLinkedTab: false,
      unlinkRequested: false,
      saving: false,
      error: "",
    };
    renderEditor(edView, t, createMockCx());
    assert.equal(recorded.get("ed-title-field")?.flex_none, true);
    assert.equal(recorded.get("ed-title-field")?.h, 40);
    assert.equal(recorded.get("ed-title-field")?.items_center, true);
    assert.equal(recorded.get("ed-tags-field")?.flex_none, true);
    assert.equal(recorded.get("ed-tags-field")?.h, 38);
    assert.equal(recorded.get("ed-tags-field")?.items_center, true);
  } finally {
    hooks.deregister();
    delete globalThis[runtimeKey];
  }
});

test("terminal right-click menu resolves terminal-menu role, localizes ZH/EN labels, and routes rename & last-pane close cleanly", async () => {
  const runtimeKey = "__kanbanTerminalMenuTest";
  const runs = [];
  const overlays = [];
  const closed = [];
  const sharedState = new Map([["kanban.lang", "zh"]]);
  const space = { id: "sp-1", name: "clawd-on-desk", active: true, folder: "/work/clawd-on-desk", tabs: [{ id: "tb-1", name: "pwsh", named: false, active: true }] };
  const pane = { pane: "p-1", tab: "tb-1", terminal: "t-1", name: "custom", title: "pwsh", focused: true, zoomed: false, program: { name: "pwsh" } };
  let activeProps = { tab: "pane", target: { pane: "p-1", terminal: "t-1" }, overlay: "ov-tm" };
  globalThis[runtimeKey] = {
    agents: () => [],
    spaces: () => [space],
    panes: () => [pane],
    terminals: () => [{ address: "t-1", labels: {} }],
    focused: () => ({ pane: "p-1", tab: "tb-1", terminal: "t-1" }),
    props: () => activeProps,
    run: (name, args) => runs.push({ name, args }),
    theme: () => createMockTheme(),
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1 }),
    keys: () => [
      { section: "global", action: "pane.split:right", keys: "ctrl-shift-o" },
      { section: "global", action: "pane.split:down", keys: "ctrl-shift-e" },
      { section: "global", action: "pane.zoom", keys: "ctrl-shift-z" },
      { section: "global", action: "pane.close", keys: "ctrl-shift-x" },
    ],
    knownAgents: async () => [],
    openOverlay: (spec) => { overlays.push(spec); return `ov-${overlays.length}`; },
    closeOverlay: (id) => closed.push(id),
    pickFolder: async () => null,
    pickFiles: async () => [],
    setAgentOrder: () => {},
    appHome: () => "/tmp/herdr-test",
    readTextFile: async () => null,
    writeTextFile: async () => {},
    shared: (k) => sharedState.get(k),
    setShared: (k, v) => sharedState.set(k, v),
    checking: () => false,
    notify: () => {},
    nextCommand: () => new Promise(() => {}),
    watchFolder: () => ({ cancel() {} }),
    setBadge: () => {},
    setWindowTitle: () => {},
    layoutOptions: () => ({ motion: "reduced" }),
    home: () => "/home/user",
    terminalRows: () => null,
    updates: () => null,
  };
  const { Kanban, deregister } = await loadKanbanModule(runtimeKey);
  try {
    const cx = { ...createMockCx(), focus_handle: () => ({ focus: () => {} }) };
    const menuView = new Kanban();
    menuView.init(activeProps, cx);
    assert.equal(menuView.role, "terminal-menu");
    assert.equal(menuView.skipBoardRefocusOnClose, true);
    assert.doesNotThrow(() => menuView.render(cx));

    // Selecting Rename closes popup and opens Kanban's bilingual rename-pane dialog prefilled with pane.name
    menuView.activateTerminalMenuItem({ id: "kb-tm-rename", kind: "rename", command: "pane.rename", args: { pane: "p-1" } }, activeProps);
    assert.deepEqual(closed, ["ov-tm"]);
    assert.equal(overlays.length, 1);
    assert.equal(overlays[0].props.role, "rename-pane");
    assert.equal(overlays[0].props.pane, "p-1");
    assert.equal(overlays[0].props.value, "custom");

    // Submitting rename-pane calls pane.rename with trimmed text and never triggers FOCUS_BOARD_KEY on close
    activeProps = { ...overlays[0].props, overlay: "ov-rename" };
    const renameView = new Kanban();
    renameView.init(activeProps, cx);
    assert.equal(renameView.role, "rename-pane");
    renameView.renameText = "  API Server  ";
    renameView.submitRenamePane();
    assert.deepEqual(runs.at(-1), { name: "pane.rename", args: { pane: "p-1", name: "API Server" } });
    renameView.close();
    assert.equal(sharedState.has("kanban.focusBoard"), false);

    // Selecting Close pane on the sole pane of a space routes through bilingual confirm overlay with skipBoardRefocus
    activeProps = { tab: "pane", target: { pane: "p-1", terminal: "t-1" }, overlay: "ov-tm-2" };
    menuView.activateTerminalMenuItem({ id: "kb-tm-close", kind: "close", command: "pane.close", args: { pane: "p-1" } }, activeProps);
    assert.equal(overlays.length, 2);
    assert.equal(overlays[1].props.role, "confirm");
    assert.equal(overlays[1].props.confirm.kind, "close_space");
    assert.equal(overlays[1].props.skipBoardRefocus, true);
    assert.deepEqual(overlays[1].props.command, { name: "space.close", args: { id: "sp-1", confirmed: true } });

    // Closing terminal-menu never steals focus back to the board
    menuView.close();
    assert.equal(sharedState.has("kanban.focusBoard"), false);

    // Pane header right-click opens terminal-menu sized exactly to its item count with zero dead space
    menuView.openTerminalMenu("p-1", "t-1");
    const tmOverlay = overlays.at(-1);
    assert.equal(tmOverlay.width, 232);
    assert.equal(tmOverlay.height, 6 * 31 + 9 + 10);
    assert.deepEqual(tmOverlay.props, { tab: "pane", target: { pane: "p-1", terminal: "t-1" } });
  } finally {
    deregister();
    delete globalThis[runtimeKey];
  }
});

function createRecordingElementBaseSource(runtimeKey) {
  return `
    const createElement = () => {
      const state = {
        id: "",
        styles: {},
        texts: [],
        tooltips: [],
        children: [],
        events: [],
        calls: [],
      };
      const rt = () => globalThis.${runtimeKey};
      rt().__records.push(state);
      let el;
      el = new Proxy({}, {
        get: (_target, prop) => {
          if (prop === "__state") return state;
          return (...args) => {
            if (prop === "id") {
              state.id = String(args[0] ?? "");
            } else if (prop === "child") {
              const child = args[0];
              if (typeof child === "string" || typeof child === "number") state.texts.push(String(child));
              else if (child && child.__state) state.children.push(child.__state);
            } else if (prop === "children") {
              for (const child of args[0] ?? []) {
                if (typeof child === "string" || typeof child === "number") state.texts.push(String(child));
                else if (child && child.__state) state.children.push(child.__state);
              }
            } else if (prop === "tooltip") {
              state.tooltips.push(args[0]);
            } else if (prop === "when") {
              if (args[0] && typeof args[1] === "function") args[1](el);
            } else if (prop === "on_key_down") {
              state.events.push(["key", args[0]]);
              if (state.id) rt().__handlers.set("key:" + state.id, args[0]);
            } else if (prop === "on_mouse_up") {
              state.events.push(["mouseup", args[0], args[1]]);
              if (state.id) rt().__handlers.set("mouseup:" + state.id + ":" + args[0], args[1]);
            } else if (prop === "on_mouse_down") {
              state.events.push(["mousedown", args[0], args[1]]);
              if (state.id) rt().__handlers.set("mousedown:" + state.id + ":" + args[0], args[1]);
            } else if (prop === "on_click") {
              state.events.push(["click", args[0]]);
              if (state.id) rt().__handlers.set("click:" + state.id, args[0]);
            } else if (prop === "on_drop") {
              state.events.push(["drop", args[0]]);
              if (state.id) rt().__handlers.set("drop:" + state.id, args[0]);
            } else if (prop === "on_mouse_move") {
              state.events.push(["mousemove", args[0]]);
              if (state.id) rt().__handlers.set("mousemove:" + state.id, args[0]);
            } else if (prop === "bg" || prop === "text_color" || prop === "border_color" || prop === "h" || prop === "opacity") {
              state.styles[prop] = args[0];
            } else if (prop === "spring" || prop === "transition" || prop === "loop" || prop === "spin") {
              state.calls.push(String(prop));
              rt().__calls.push(String(prop));
            }
            return el;
          };
        },
      });
      return el;
    };
  `;
}

function collectRecordTexts(state, out = []) {
  out.push(...(state?.texts ?? []));
  for (const child of state?.children ?? []) collectRecordTexts(child, out);
  return out;
}

async function useRecordingRendererRuntime(runtimeKey, runtime, fn) {
  const { registerHooks } = await import("node:module");
  const state = {
    ...runtime,
    __records: [],
    __handlers: new Map(),
    __calls: [],
  };
  globalThis[runtimeKey] = state;
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const elementBase = createRecordingElementBaseSource(runtimeKey);
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "theme", "window", "layout",
    "settings", "keys", "knownAgents", "openOverlay", "closeOverlay", "pickFolder", "pickFiles", "setAgentOrder", "appHome",
    "readTextFile", "writeTextFile", "shared", "setShared", "checking", "notify", "nextCommand", "watchFolder",
    "setBadge", "setWindowTitle", "layoutOptions", "home", "terminalRows", "updates",
  ];
  const herdrSource = `
    const runtime = () => globalThis.${runtimeKey};
    ${herdrExports.map((name) => `export const ${name} = (...args) => runtime().${name}(...args);`).join("\n")}
  `;
  const gpuiKitSource = `${elementBase}
    export class View {};
    export const div = createElement;
    export const svg = createElement;
    export const image = createElement;
  `;
  const gpuiBaseSource = `${elementBase}
    export const h_flex = createElement;
    export const v_flex = createElement;
    export const Input = { new: createElement };
    export const Textarea = { new: createElement };
    export const TextView = { markdown: createElement };
    export const Scrollbar = { new: createElement, vertical: createElement, horizontal: createElement };
  `;
  const urls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(gpuiKitSource)],
    ["gpui-base", dataUrl(gpuiBaseSource)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const url = urls.get(specifier);
      if (url) return { url, shortCircuit: true };
      if (specifier.startsWith("./") && specifier.endsWith(".js") && context.parentURL?.includes("/mods/kanban/")) {
        const resolved = new URL(specifier, context.parentURL);
        resolved.search = runtimeKey;
        return { url: resolved.href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    return await fn({
      runtime: state,
      importModule: (name) => import(`../mods/kanban/${name}.js?${runtimeKey}`),
    });
  } finally {
    hooks.deregister();
    delete globalThis[runtimeKey];
  }
}

function baseRendererRuntime(overrides = {}) {
  return {
    agents: () => [],
    spaces: () => [],
    panes: () => [],
    terminals: () => [],
    focused: () => null,
    props: () => ({ lang: "en" }),
    run: () => {},
    window: () => ({ platform: "windows", titlebar: "none", fullscreen: false, maximized: false }),
    layout: () => ({}),
    settings: () => ({ zoom: 1, wsl: "" }),
    keys: () => [],
    shared: () => undefined,
    setShared: () => {},
    checking: () => false,
    notify: () => {},
    closeOverlay: () => {},
    pickFiles: async () => [],
    setAgentOrder: () => {},
    setBadge: () => {},
    setWindowTitle: () => {},
    layoutOptions: () => ({ motion: "reduced", space_marks: "color", card_density: "comfortable", blocked_preview: "on" }),
    home: () => "/home/user",
    terminalRows: () => ({ total: 0, rows: [] }),
    updates: () => ({ app: {}, mode: "auto" }),
    ...overrides,
  };
}

test("renderBoard same-column background drop appends non-last cards to end and skips already-last cards", async () => {
  const runtimeKey = "__kanbanBoardSameColEndDropTest";
  const tasks = [
    { id: "T-1", title: "First", description: "", column: "todo", priority: "medium", role: "shell", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 1, updatedAt: 1 },
    { id: "T-2", title: "Second", description: "", column: "todo", priority: "medium", role: "shell", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 2, updatedAt: 2 },
  ];
  const moves = [];
  const stops = [];
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      spaces: () => [{ id: "s-1", name: "acme", active: true, folder: "/work", tabs: [] }],
    }),
    async ({ importModule, runtime }) => {
      const { renderBoard } = await importModule("board");
      const t = createMockTheme();
      const cx = { ...createMockCx(), stop_propagation: () => stops.push(true) };
      const view = {
        boardHandle: {},
        store: { tasks },
        executors: [],
        selectedIds: new Set(),
        selectMode: false,
        undoStack: [],
        redoStack: [],
        undoBanner: null,
        quickAddOpen: false,
        batchTagOpen: false,
        boardRawWidth: 1200,
        tagBarScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
        unlinkedAgentsScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
        syncIfStale: () => {},
        clearDragState: () => {
          view.dragTaskId = null;
          view.dragOriginCol = null;
        },
        moveTask: (...args) => moves.push(args),
      };
      renderBoard(view, t, cx);
      const colDrop = runtime.__handlers.get("mouseup:kb-col-todo:left");
      assert.equal(typeof colDrop, "function");

      view.dragTaskId = "T-1";
      view.dragOriginCol = "todo";
      colDrop({}, cx);
      assert.equal(moves.length, 1);
      assert.equal(moves[0][0], cx);
      assert.equal(moves[0][1], "T-1");
      assert.equal(moves[0][2], "todo");
      assert.equal(moves[0][3], null);
      assert.equal(moves[0][4], null);
      assert.deepEqual(moves[0][5], { appendToEnd: true });
      assert.ok(stops.length >= 1);

      moves.length = 0;
      stops.length = 0;
      view.dragTaskId = "T-2";
      view.dragOriginCol = "todo";
      colDrop({}, cx);
      assert.equal(moves.length, 0);
      assert.equal(stops.length, 0);
    },
  );
});

test("renderCard honors hoisted lang/smooth/showBlockedPreview options and preserves executor badge/tooltip", async () => {
  const runtimeKey = "__kanbanCardHoistedPropsTest";
  const executorName = "Extremely Long Executor Name";
  const expectedBadge = "Extremely Lon…";
  let langProp = "en";
  let layoutOpt = { motion: "reduced", blocked_preview: "off" };
  const tailCalls = [];
  const task = { id: "T-1", title: "Ship", description: "", column: "todo", priority: "medium", role: "codex", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 1, updatedAt: 1 };
  const shellTask = { ...task, id: "T-2", title: "Shell task", role: "shell" };
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang: langProp }),
      layoutOptions: () => layoutOpt,
    }),
    async ({ importModule, runtime }) => {
      const { renderCard } = await importModule("card");
      const t = createMockTheme();
      const view = {
        store: { tasks: [task], archived: [] },
        executors: [{ key: "codex", name: executorName, installed: true }],
        selectedTaskId: null,
        dragTaskId: null,
        dragOverCol: null,
        dragOverTaskId: null,
        readCachedTail: (live) => {
          tailCalls.push(live);
          return "cached whisper";
        },
      };
      const byId = new Map([[task.id, task]]);
      const render = (targetTask, live, opts) => {
        runtime.__records.length = 0;
        runtime.__calls.length = 0;
        renderCard(view, t, targetTask, byId, live, null, false, false, null, opts);
        return runtime.__records;
      };

      const defaultRecords = render(task, null, undefined);
      const defaultBadges = defaultRecords.filter((r) => r.texts.includes(expectedBadge));
      assert.equal(defaultBadges.length, 1);
      assert.ok(defaultBadges[0].tooltips.includes(executorName));

      const explicitRecords = render(task, null, { lang: "en", smooth: false, showBlockedPreview: false });
      const explicitBadges = explicitRecords.filter((r) => r.texts.includes(expectedBadge));
      assert.equal(explicitBadges.length, 1);
      assert.ok(explicitBadges[0].tooltips.includes(executorName));

      runtime.__records.length = 0;
      renderCard(view, t, shellTask, byId, null, null, false, false, null, { lang: "zh" });
      assert.ok(runtime.__records.some((r) => r.texts.includes("终端 Shell")));

      layoutOpt = { motion: "reduced", blocked_preview: "off" };
      render(task, null, { smooth: true });
      assert.ok(runtime.__calls.includes("spring"));

      layoutOpt = { motion: "smooth", blocked_preview: "off" };
      render(task, null, { smooth: false });
      assert.equal(runtime.__calls.includes("spring"), false);

      const live = { status: "blocked", address: "term-1", isAgent: true };
      layoutOpt = { motion: "reduced", blocked_preview: "off" };
      tailCalls.length = 0;
      const previewOn = render(task, live, { showBlockedPreview: true });
      assert.equal(tailCalls.length, 1);
      assert.ok(previewOn.some((r) => r.texts.includes("cached whisper")));

      layoutOpt = { motion: "reduced", blocked_preview: "on" };
      tailCalls.length = 0;
      const previewOff = render(task, live, { showBlockedPreview: false });
      assert.equal(tailCalls.length, 0);
      assert.equal(previewOff.some((r) => r.texts.includes("cached whisper")), false);
    },
  );
});

test("renderEditor attach-files swallows picker rejection and blocks double-click re-entry", async () => {
  const runtimeKey = "__kanbanEditorAttachFilesGuardTest";
  let pickImpl = () => Promise.resolve([]);
  const task = { id: "T-1", title: "Ship", description: "", column: "todo", priority: "medium", role: "codex", spaceId: "", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 1, updatedAt: 1 };
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang: "en", overlay: "ov-ed" }),
      pickFiles: (...args) => pickImpl(...args),
    }),
    async ({ importModule, runtime }) => {
      const { renderEditor } = await importModule("editor");
      const t = createMockTheme();
      const attachCalls = [];
      const spawnPromises = [];
      const cx = {
        ...createMockCx(),
        spawn: (fn) => {
          const promise = Promise.resolve(fn(cx));
          spawnPromises.push(promise);
          return promise;
        },
      };
      const view = {
        handle: {},
        allTasks: [task],
        executors: [{ key: "codex", name: "Codex", installed: true }],
        editingId: null,
        titleInput: {},
        descInput: {},
        tagsInput: {},
        titleFocused: false,
        descFocused: false,
        tagsFocused: false,
        tagsList: [],
        colValue: "todo",
        prioValue: "medium",
        roleValue: "codex",
        spaceIdValue: "",
        dependsOn: [],
        hadLinkedTab: false,
        unlinkRequested: false,
        saving: false,
        error: "",
        disposed: false,
        pickingFiles: false,
        attachPathsToEditor: (paths, cxArg) => attachCalls.push([paths, cxArg]),
      };
      renderEditor(view, t, cx);
      const attachClick = runtime.__handlers.get("click:ed-attach-files");
      assert.equal(typeof attachClick, "function");

      let pickCalls = 0;
      pickImpl = () => {
        pickCalls += 1;
        return Promise.reject(new Error("dialog cancelled"));
      };
      attachClick({}, cx);
      assert.equal(view.pickingFiles, true);
      assert.equal(spawnPromises.length, 1);
      await spawnPromises[0];
      assert.equal(view.pickingFiles, false);
      assert.equal(pickCalls, 1);
      assert.equal(attachCalls.length, 0);

      pickCalls = 0;
      spawnPromises.length = 0;
      let resolvePick;
      pickImpl = () => {
        pickCalls += 1;
        return new Promise((resolve) => {
          resolvePick = resolve;
        });
      };
      attachClick({}, cx);
      attachClick({}, cx);
      assert.equal(pickCalls, 1);
      assert.equal(spawnPromises.length, 1);
      assert.equal(view.pickingFiles, true);
      resolvePick(["src/a.js"]);
      await spawnPromises[0];
      assert.equal(view.pickingFiles, false);
      assert.equal(attachCalls.length, 1);
      assert.deepEqual(attachCalls[0][0], ["src/a.js"]);

      view.disposed = true;
      spawnPromises.length = 0;
      pickImpl = () => Promise.resolve(["src/b.js"]);
      attachClick({}, cx);
      await spawnPromises[0];
      assert.equal(view.pickingFiles, false);
      assert.equal(attachCalls.length, 1);
    },
  );
});

test("renderQuickLook guards single-key hotkeys against modifiers and uses cached tail lines", async () => {
  const runtimeKey = "__kanbanQuickLookModifiersTest";
  const task = { id: "T-1", title: "Blocked task", description: "Prompt body", column: "todo", priority: "high", role: "codex", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "T-1", createdAt: 1, updatedAt: 1 };
  const tasks = [task];
  const space = { id: "s-1", name: "acme", active: true, folder: "/work", tabs: [{ id: "tab-1", name: "T-1", active: true }] };
  const pane = { pane: "p-1", tab: "tab-1", focused: true, terminal: "term-1", title: "", program: { name: "codex", agent: true, key: "codex" } };
  const terminal = { address: "term-1", status: "blocked" };
  let terminalRowsCalls = 0;
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang: "en", overlay: "ov-quick-look", task, taskId: "T-1" }),
      spaces: () => [space],
      panes: () => [pane],
      terminals: () => [terminal],
      focused: () => ({ pane: "p-1", tab: "tab-1", terminal: "term-1" }),
      terminalRows: () => {
        terminalRowsCalls += 1;
        return { total: 0, rows: [] };
      },
    }),
    async ({ importModule, runtime }) => {
      const { renderQuickLook } = await importModule("overlays");
      const t = createMockTheme();
      const closed = [];
      const runCalls = [];
      const editCalls = [];
      const cachedCalls = [];
      const results = { closed, runCalls, editCalls, loadCalls: 0, stops: 0 };
      Object.assign(runtime, {
        run: (...args) => runCalls.push(args),
        closeOverlay: (id) => closed.push(id),
      });
      const cx = {
        ...createMockCx(),
        stop_propagation: () => {
          results.stops += 1;
        },
      };
      const view = {
        handle: {},
        store: { tasks, archived: [] },
        allTasks: tasks,
        executors: [],
        qlTaskId: "T-1",
        qlHistory: [],
        syncIfStale: () => {},
        readCachedTailLines: (liveArg, lines) => {
          cachedCalls.push([liveArg, lines]);
          return ["cached-line"];
        },
        skipBoardRefocusOnClose: false,
        openEditor: (...args) => editCalls.push(args),
        load: () => {
          results.loadCalls += 1;
        },
        runOrFocusTask: () => {},
        openHandoff: () => {},
        launchInWorktree: () => {},
      };
      renderQuickLook(view, t, cx);
      const keyHandler = runtime.__handlers.get("key:kanban-quick-look");
      assert.equal(typeof keyHandler, "function");
      assert.equal(cachedCalls.length, 1);
      assert.equal(cachedCalls[0][1], 6);
      assert.equal(cachedCalls[0][0].address, "term-1");
      assert.equal(terminalRowsCalls, 0);
      assert.ok(runtime.__records.some((r) => r.texts.includes("cached-line")));

      const reset = () => {
        results.closed.length = 0;
        results.runCalls.length = 0;
        results.editCalls.length = 0;
        results.loadCalls = 0;
        results.stops = 0;
        view.qlTaskId = "T-1";
        view.qlHistory = [];
        view.skipBoardRefocusOnClose = false;
      };
      const fire = (key, modifiers = {}, key_char = "") => keyHandler({ key, key_char, modifiers }, cx);

      reset();
      fire("e", { control: true });
      fire("r", { control: true });
      fire("p", { control: true });
      fire("r", { platform: true });
      fire("e", { alt: true });
      fire("space", { control: true }, " ");
      assert.equal(results.closed.length, 0);
      assert.equal(results.runCalls.length, 0);
      assert.equal(results.editCalls.length, 0);
      assert.equal(results.loadCalls, 0);
      assert.equal(view.skipBoardRefocusOnClose, false);
      assert.equal(results.stops, 0);

      reset();
      fire("e");
      assert.deepEqual(results.closed, ["ov-quick-look"]);
      assert.equal(results.editCalls.length, 1);
      assert.equal(results.editCalls[0][0], task);
      assert.equal(results.editCalls[0][1], "");
      assert.equal(results.editCalls[0][2], tasks);
      assert.equal(view.skipBoardRefocusOnClose, true);

      reset();
      fire("r");
      assert.equal(results.loadCalls, 1);

      reset();
      fire("p");
      assert.deepEqual(results.runCalls, [["terminal.peek", { terminal: "term-1" }]]);

      reset();
      fire(" ", {}, " ");
      assert.deepEqual(results.closed, ["ov-quick-look"]);

      reset();
      fire("space");
      assert.deepEqual(results.closed, ["ov-quick-look"]);

      reset();
      fire("escape", { control: true });
      assert.deepEqual(results.closed, ["ov-quick-look"]);
    },
  );
});

test("renderTerminalsBar groups panes by tab with lead and rank precedence", async () => {
  const runtimeKey = "__kanbanTerminalsPanesByTabTest";
  const space = {
    id: "s-1",
    name: "acme",
    active: true,
    folder: "/work",
    tabs: [
      { id: "tab-blocked", name: "pwsh", named: false, active: false },
      { id: "tab-working", name: "shell", named: false, active: true },
    ],
  };
  const panesList = [
    { pane: "p-b1", tab: "tab-blocked", focused: false, terminal: "t-b1", title: "", program: { name: "codex-cli", agent: true, key: "codex" } },
    { pane: "p-b2", tab: "tab-blocked", focused: false, terminal: "t-b2", title: "", program: { name: "pwsh" } },
    { pane: "p-w1", tab: "tab-working", focused: false, terminal: "t-w1", title: "", program: { name: "pwsh" } },
    { pane: "p-w2", tab: "tab-working", focused: true, terminal: "t-w2", title: "", program: { name: "claude-code", agent: true, key: "claude" } },
  ];
  const terminalsList = [
    { address: "t-b1", status: "working" },
    { address: "t-b2", status: "blocked" },
    { address: "t-w1", status: "idle" },
    { address: "t-w2", status: "working" },
  ];
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      spaces: () => [space],
      panes: () => panesList,
      terminals: () => terminalsList,
    }),
    async ({ importModule, runtime }) => {
      const { renderTerminalsBar } = await importModule("chrome");
      const { computeSurfacePalette } = await importModule("store");
      const t = {
        canvas: "#101114", background: "#121316", chrome: "#15171b", surface: "#1b1d22", raised: "#252830",
        popover: "#1e2026", border: "#2e323c", input: "#2e323c", hover: "#2a2e38", selected: "#313644",
        foreground: "#e6e8ed", muted: "#9ca3af", dim: "#6b7280", accent: "#7aa2f7", solid: "#f3f4f6",
        solid_foreground: "#111317", working: "#e5b567", blocked: "#ef6b73", idle: "#6b7280", ansi2: "#7bc88f",
      };
      const m = computeSurfacePalette(t);
      const view = {
        dockTabsScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
        isDockCollapsed: () => false,
        activeInspectorTab: () => null,
        currentWorkspaceMode: () => "split",
      };
      renderTerminalsBar(view, t);
      const blockedEl = runtime.__records.find((r) => r.id === "kb-dock-tab-tab-blocked");
      const workingEl = runtime.__records.find((r) => r.id === "kb-dock-tab-tab-working");
      assert.ok(blockedEl, "blocked tab rendered");
      assert.ok(workingEl, "working tab rendered");
      assert.ok(collectRecordTexts(blockedEl).includes("codex-cli"));
      assert.ok(collectRecordTexts(workingEl).includes("claude-code"));
      assert.equal(blockedEl.styles.bg, m.dangerTint);
      assert.equal(blockedEl.styles.border_color, m.dangerRim);
      assert.notEqual(workingEl.styles.bg, m.dangerTint);
      assert.ok(workingEl.children.some((child) => child.calls.includes("spin")));
      const urgentBadge = runtime.__records.find(
        (r) => !r.id && r.styles.bg === m.dangerTint && collectRecordTexts(r).includes("Terminals"),
      );
      assert.ok(urgentBadge, "urgent dock badge reflects blocked rank precedence");
    },
  );
});

test("renderBoard restrains same-column end drop to a 2px slot and clears stale drag hover state", async () => {
  const runtimeKey = "__kanbanBoardSameColEndDropIndicatorTest";
  const tasks = [
    { id: "T-1", title: "First", description: "", column: "todo", priority: "medium", role: "shell", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 1, updatedAt: 1 },
    { id: "T-2", title: "Second", description: "", column: "todo", priority: "medium", role: "shell", spaceId: "s-1", dependsOn: [], tags: [], runCount: 0, tabName: "", createdAt: 2, updatedAt: 2 },
  ];
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      spaces: () => [{ id: "s-1", name: "acme", active: true, folder: "/work", tabs: [] }],
    }),
    async ({ importModule, runtime }) => {
      const { renderBoard } = await importModule("board");
      const t = createMockTheme();
      let notifyCount = 0;
      let stopCount = 0;
      const cx = {
        ...createMockCx(),
        notify: () => {
          notifyCount += 1;
        },
        stop_propagation: () => {
          stopCount += 1;
        },
      };
      const view = {
        boardHandle: {},
        store: { tasks },
        executors: [],
        selectedIds: new Set(),
        selectMode: false,
        undoStack: [],
        redoStack: [],
        undoBanner: null,
        quickAddOpen: false,
        batchTagOpen: false,
        boardRawWidth: 1200,
        tagBarScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
        unlinkedAgentsScroll: { x: 0, viewportW: 600, contentW: 800, kind: "wheel", active: false },
        dragTaskId: null,
        dragOriginCol: null,
        dragOverCol: null,
        dragOverTaskId: null,
        syncIfStale: () => {},
        promoteArmedDrag: () => {},
        clearDragState: () => {
          view.dragTaskId = null;
          view.dragOriginCol = null;
        },
        moveTask: () => {},
      };
      const renderSlot = () => {
        runtime.__records.length = 0;
        renderBoard(view, t, cx);
        return runtime.__records.find((r) => r.id === "kb-drop-slot-end-todo");
      };

      // Non-last card over its own column background: restrained 7px slot (2px line) is revealed.
      view.dragTaskId = "T-1";
      view.dragOriginCol = "todo";
      view.dragOverCol = "todo";
      view.dragOverTaskId = null;
      let slot = renderSlot();
      assert.ok(slot, "end drop slot rendered after cards");
      assert.equal(slot.styles.h, 7);
      assert.equal(slot.styles.opacity, 1);

      // Hovering any card (including the dragged card itself) hides the end drop slot.
      view.dragOverTaskId = "T-2";
      slot = renderSlot();
      assert.equal(slot.styles.h, 0);
      assert.equal(slot.styles.opacity, 0);
      view.dragOverTaskId = "T-1";
      slot = renderSlot();
      assert.equal(slot.styles.h, 0);
      assert.equal(slot.styles.opacity, 0);

      // Dragging the already-last card never reveals the end drop slot.
      view.dragTaskId = "T-2";
      view.dragOriginCol = "todo";
      view.dragOverCol = "todo";
      view.dragOverTaskId = null;
      slot = renderSlot();
      assert.equal(slot.styles.h, 0);
      assert.equal(slot.styles.opacity, 0);

      // Column mouse move over empty space clears stale card hover state.
      const colMove = runtime.__handlers.get("mousemove:kb-col-todo");
      assert.equal(typeof colMove, "function");
      view.dragTaskId = "T-1";
      view.dragOriginCol = "todo";
      view.dragOverCol = "todo";
      view.dragOverTaskId = "T-2";
      notifyCount = 0;
      colMove({ pressed_button: "left" }, cx);
      assert.equal(view.dragOverCol, "todo");
      assert.equal(view.dragOverTaskId, null);
      assert.equal(notifyCount, 1);

      // Card mouse move stops propagation and sets hovered card, notifying only on change.
      const cardMove = runtime.__handlers.get("mousemove:kb-card-T-2");
      assert.equal(typeof cardMove, "function");
      view.dragTaskId = "T-1";
      view.dragOverCol = null;
      view.dragOverTaskId = null;
      notifyCount = 0;
      stopCount = 0;
      cardMove({ pressed_button: "left" }, cx);
      assert.equal(stopCount, 1);
      assert.equal(view.dragOverCol, "todo");
      assert.equal(view.dragOverTaskId, "T-2");
      assert.equal(notifyCount, 1);
      notifyCount = 0;
      cardMove({ pressed_button: "left" }, cx);
      assert.equal(notifyCount, 0);

      // Hovering the dragged card itself still stops propagation and records its id.
      const draggedCardMove = runtime.__handlers.get("mousemove:kb-card-T-1");
      assert.equal(typeof draggedCardMove, "function");
      view.dragTaskId = "T-1";
      view.dragOverCol = "todo";
      view.dragOverTaskId = null;
      notifyCount = 0;
      stopCount = 0;
      draggedCardMove({ pressed_button: "left" }, cx);
      assert.equal(stopCount, 1);
      assert.equal(view.dragOverCol, "todo");
      assert.equal(view.dragOverTaskId, "T-1");
      assert.equal(notifyCount, 1);
    },
  );
});

test("renderShortcuts includes the Alt + Up/Down reorder-card row in EN and ZH", async () => {
  const runtimeKey = "__kanbanShortcutsReorderRowTest";
  let lang = "en";
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang, overlay: "ov-shortcuts" }),
    }),
    async ({ importModule, runtime }) => {
      const { renderShortcuts } = await importModule("overlays");
      const t = createMockTheme();
      const view = { handle: {} };

      runtime.__records.length = 0;
      renderShortcuts(view, t);
      let texts = runtime.__records.flatMap((r) => r.texts);
      assert.ok(texts.includes("Alt + ↑ / ↓"));
      assert.ok(texts.includes("Reorder card within column"));

      lang = "zh";
      runtime.__records.length = 0;
      renderShortcuts(view, t);
      texts = runtime.__records.flatMap((r) => r.texts);
      assert.ok(texts.includes("Alt + ↑ / ↓"));
      assert.ok(texts.includes("在列内上下调整卡片顺序"));
    },
  );
});

test("renderPaneHeader close button routes through shared planPaneClose", async () => {
  const runtimeKey = "__kanbanPaneHeaderClosePlanTest";
  let panesList = [];
  const space = {
    id: "s-1",
    name: "acme",
    active: true,
    folder: "/work",
    tabs: [{ id: "tb-1", name: "shell", active: true }],
  };
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      spaces: () => [space],
      panes: () => panesList,
      props: () => ({ lang: "en", pane: "p-1" }),
    }),
    async ({ importModule, runtime }) => {
      const { renderPaneHeader } = await importModule("chrome");
      const t = createMockTheme();
      const runCalls = [];
      runtime.run = (...args) => runCalls.push(args);
      const plans = [];
      let stops = 0;
      const cx = {
        ...createMockCx(),
        stop_propagation: () => {
          stops += 1;
        },
      };

      // Last pane of the space triggers the close_space confirm plan.
      panesList = [
        { pane: "p-1", tab: "tb-1", focused: true, terminal: "t-1", cwd: "/work", program: { name: "shell" } },
      ];
      const view = {
        paneHovered: true,
        requestCloseAction: (plan, opts) => plans.push([plan, opts]),
      };
      renderPaneHeader(view, t);
      const closeClick = runtime.__handlers.get("click:kb-pane-close-p-1");
      assert.equal(typeof closeClick, "function");
      closeClick({}, cx);
      assert.equal(stops, 1);
      assert.equal(plans.length, 1);
      assert.equal(plans[0][0].confirm.kind, "close_space");
      assert.equal(plans[0][0].command.name, "space.close");
      assert.deepEqual(plans[0][0].command.args, { id: "s-1", confirmed: true });
      assert.deepEqual(plans[0][1], { skipBoardRefocus: true });

      // Non-busy split pane in the same tab closes directly via pane.close.
      panesList = [
        { pane: "p-1", tab: "tb-1", focused: true, terminal: "t-1", cwd: "/work", program: { name: "shell" } },
        { pane: "p-2", tab: "tb-1", focused: false, terminal: "t-2", cwd: "/work", program: { name: "shell" } },
      ];
      plans.length = 0;
      renderPaneHeader(view, t);
      const splitClose = runtime.__handlers.get("click:kb-pane-close-p-1");
      assert.equal(typeof splitClose, "function");
      splitClose({}, cx);
      assert.equal(plans.length, 1);
      assert.equal(plans[0][0].confirm, null);
      assert.deepEqual(plans[0][0].command, { name: "pane.close", args: { pane: "p-1" } });

      // Without requestCloseAction the resolved command runs directly.
      const directView = { paneHovered: true };
      renderPaneHeader(directView, t);
      const directClose = runtime.__handlers.get("click:kb-pane-close-p-1");
      assert.equal(typeof directClose, "function");
      runCalls.length = 0;
      directClose({}, cx);
      assert.deepEqual(runCalls, [["pane.close", { pane: "p-1" }]]);
    },
  );
});

test("renderCard renders interactive subtask progress pill and opens Quick Look on click", async () => {
  const runtimeKey = "__kanbanCardSubtasksPillTest";
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang: "en" }),
    }),
    async ({ importModule, runtime }) => {
      const { renderCard } = await importModule("card");
      const t = createMockTheme();
      const quickLookCalls = [];
      const view = {
        executors: [],
        selectedTaskId: null,
        selectedIds: new Set(),
        dragTaskId: null,
        dragOverCol: null,
        dragOverTaskId: null,
        openQuickLook: (task) => quickLookCalls.push(task.id),
        readCachedTail: () => "",
      };
      const taskWithSubs = {
        id: "T-1",
        title: "Build checklist",
        description: "",
        column: "todo",
        priority: "medium",
        role: "shell",
        dependsOn: [],
        tags: [],
        subtasks: [
          { id: "s1", text: "Step one", done: true },
          { id: "s2", text: "Step two", done: false },
        ],
        tabName: "",
        runCount: 0,
      };
      const taskWithoutSubs = { ...taskWithSubs, id: "T-2", subtasks: [] };
      const byId = new Map([
        ["T-1", taskWithSubs],
        ["T-2", taskWithoutSubs],
      ]);

      renderCard(view, t, taskWithSubs, byId, null, null, false, false, null, { lang: "en", smooth: false });
      const badgeClick = runtime.__handlers.get("click:kb-subtasks-T-1");
      assert.equal(typeof badgeClick, "function");
      assert.ok(runtime.__records.flatMap((r) => r.texts).includes("1/2"));
      let stopped = 0;
      badgeClick({}, { stop_propagation: () => { stopped += 1; } });
      assert.equal(stopped, 1);
      assert.deepEqual(quickLookCalls, ["T-1"]);

      runtime.__handlers.clear();
      renderCard(view, t, taskWithoutSubs, byId, null, null, false, false, null, { lang: "en", smooth: false });
      assert.equal(runtime.__handlers.has("click:kb-subtasks-T-2"), false);
    },
  );
});

test("renderEditor renders templates strip, save-template row, and interactive checklist controls", async () => {
  const runtimeKey = "__kanbanEditorTemplatesSubtasksTest";
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang: "en", overlay: "ov-ed" }),
      settings: () => ({ zoom: 1 }),
    }),
    async ({ importModule, runtime }) => {
      const { renderEditor } = await importModule("editor");
      const { createHorizontalScrollState } = await importModule("ui");
      const t = createMockTheme();
      const events = [];
      let closedOverlay = null;
      runtime.closeOverlay = (id) => { closedOverlay = id; };

      const view = {
        editingId: null,
        editingTask: null,
        allTasks: [],
        executors: [{ key: "codex", name: "Codex", installed: true, run: ["codex"] }],
        titleText: "Fix race",
        descText: "",
        colValue: "todo",
        prioValue: "high",
        roleValue: "codex",
        spaceIdValue: "",
        dependsOn: [],
        tagsList: ["bug"],
        tagsText: "bug",
        subtasks: [{ id: "s1", text: "Reproduce", done: false }],
        subtaskDraft: "Add test",
        subtaskFocused: false,
        subtaskInput: { value: () => "Add test" },
        templates: [{ id: "tpl-custom", name: "My Preset", priority: "high", role: "codex", tags: ["bug"], description: "", subtasks: [] }],
        templateNameOpen: true,
        templateNameDraft: "My Preset",
        templateNameFocused: false,
        templateNameInput: { value: () => "My Preset" },
        templateBusy: false,
        editorTemplatesScroll: createHorizontalScrollState(),
        titleInput: { value: () => "Fix race" },
        descInput: { value: () => "" },
        tagsInput: { value: () => "bug" },
        handle: {},
        applyEditorTemplate: (_cx, tpl) => events.push(["apply", tpl.id]),
        deleteCustomTemplate: (_cx, id) => events.push(["deleteTpl", id]),
        saveEditorAsTemplate: () => events.push(["saveTpl"]),
        closeSaveTemplateMode: () => events.push(["closeSaveTpl"]),
        addEditorSubtask: () => events.push(["addSub"]),
        toggleEditorSubtask: (_cx, id) => events.push(["toggleSub", id]),
        removeEditorSubtask: (_cx, id) => events.push(["removeSub", id]),
      };

      renderEditor(view, t, createMockCx());
      assert.equal(typeof runtime.__handlers.get("click:ed-tpl-builtin-bug"), "function");
      assert.equal(typeof runtime.__handlers.get("click:ed-tpl-tpl-custom"), "function");
      assert.equal(typeof runtime.__handlers.get("click:ed-tpl-del-tpl-custom"), "function");
      assert.equal(typeof runtime.__handlers.get("click:ed-template-confirm-save"), "function");
      assert.equal(typeof runtime.__handlers.get("click:ed-subtask-s1"), "function");
      assert.equal(typeof runtime.__handlers.get("click:ed-subtask-del-s1"), "function");
      assert.equal(typeof runtime.__handlers.get("click:ed-subtask-add"), "function");

      const cx = { ...createMockCx(), stop_propagation: () => {} };
      runtime.__handlers.get("click:ed-tpl-builtin-bug")({}, cx);
      runtime.__handlers.get("click:ed-tpl-del-tpl-custom")({}, cx);
      runtime.__handlers.get("click:ed-template-confirm-save")({}, cx);
      runtime.__handlers.get("click:ed-subtask-s1")({}, cx);
      runtime.__handlers.get("click:ed-subtask-del-s1")({}, cx);
      runtime.__handlers.get("click:ed-subtask-add")({}, cx);
      // Escape while templateNameOpen closes save-template mode instead of closing the whole editor.
      runtime.__handlers.get("key:kanban-editor")({ key: "escape", modifiers: {} }, cx);
      assert.equal(closedOverlay, null);
      assert.deepEqual(events, [
        ["apply", "builtin-bug"],
        ["deleteTpl", "tpl-custom"],
        ["saveTpl"],
        ["toggleSub", "s1"],
        ["removeSub", "s1"],
        ["addSub"],
        ["closeSaveTpl"],
      ]);
    },
  );
});

test("renderQuickLook, renderShortcuts, and board-bars wire subtasks toggle and Markdown export controls", async () => {
  const runtimeKey = "__kanbanQlExportControlsTest";
  await useRecordingRendererRuntime(
    runtimeKey,
    baseRendererRuntime({
      props: () => ({ lang: "en", overlay: "ov-ql" }),
    }),
    async ({ importModule, runtime }) => {
      const { renderQuickLook, renderShortcuts } = await importModule("overlays");
      const { renderBoardTopBars, renderBoardBottomBars } = await importModule("board-bars");
      const { createHorizontalScrollState } = await importModule("ui");
      const t = createMockTheme();
      const events = [];
      const task = {
        id: "T-9",
        title: "Ship v1.4",
        description: "Checklist and export",
        column: "in_progress",
        priority: "high",
        role: "shell",
        dependsOn: [],
        tags: ["release"],
        subtasks: [{ id: "s1", text: "Write tests", done: false }],
        tabName: "",
        runCount: 0,
      };
      const view = {
        syncIfStale: () => {},
        store: { tasks: [task], archived: [] },
        allTasks: [task],
        qlTaskId: "T-9",
        qlHistory: [],
        executors: [],
        handle: {},
        selectedIds: new Set(["T-9"]),
        selectMode: true,
        tagBarScroll: createHorizontalScrollState(),
        unlinkedAgentsScroll: createHorizontalScrollState(),
        batchTagScroll: createHorizontalScrollState(),
        batchActionsScroll: createHorizontalScrollState(),
        undoStack: [],
        redoStack: [],
        toggleQuickLookSubtask: (_cx, taskId, subId) => events.push(["qlSub", taskId, subId]),
        copyTaskMarkdown: (_cx, target) => events.push(["copyMd", target.id]),
        exportCurrentBoardMarkdown: (_cx, opts) => events.push(["exportMd", opts.tasks.length]),
        toggleSelectMode: () => {},
      };

      renderQuickLook(view, t, createMockCx());
      runtime.__handlers.get("click:kb-ql-sub-s1")({}, createMockCx());
      runtime.__handlers.get("click:kb-ql-copy-md")({}, createMockCx());

      runtime.__records.length = 0;
      renderShortcuts(view, t);
      const shortcutTexts = runtime.__records.flatMap((r) => r.texts);
      assert.ok(shortcutTexts.includes("Ctrl/⌘ + Shift + C"));
      assert.ok(shortcutTexts.includes("Export current board as Markdown"));

      renderBoardTopBars(view, t, {
        lang: "en",
        zoom: 1,
        smooth: false,
        scope: "all",
        activeSpace: null,
        prioFilter: "high",
        prioMeta: { key: "high", labelKey: "prioHigh", token: "blocked" },
        tagFilter: "release",
        activeTagKey: "release",
        trimmedQuery: "",
        tagCounts: [{ key: "release", tag: "release", count: 1 }],
        hasOrphanActiveTag: false,
        showTagBar: true,
        showFilterStrip: true,
        multiActive: true,
        allTasks: [task],
        filtered: [task],
      });
      runtime.__handlers.get("click:kb-tagbar-export-md")({}, createMockCx());
      runtime.__handlers.get("click:kb-filter-export-md")({}, createMockCx());

      renderBoardBottomBars(view, t, {
        lang: "en",
        zoom: 1,
        smooth: false,
        allTasks: [task],
        filtered: [task],
        byId: new Map([["T-9", task]]),
        unlinkedAgents: [],
        multiActive: true,
        selectedCount: 1,
        selectedTasks: [task],
        activeSelectedIds: ["T-9"],
        allVisibleSelected: true,
        batchLayout: { gap: 6, hideGroupLabels: false, compactLabels: false },
        batchColumnKeys: { todo: "colTodo", in_progress: "colInProgressShort", in_review: "colInReviewShort", done: "colDone" },
        batchTagClean: "",
        tagCounts: [],
        showInlineBatchUndo: false,
        showStandaloneUndoBanner: false,
        extLabel: "",
      });
      runtime.__handlers.get("click:kb-batch-export-md")({}, createMockCx());

      assert.deepEqual(events, [
        ["qlSub", "T-9", "s1"],
        ["copyMd", "T-9"],
        ["exportMd", 1],
        ["exportMd", 1],
        ["exportMd", 1],
      ]);
    },
  );
});
