import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import {
  normalizeStore,
  normalizeTask,
  MAX_UNDO_STEPS,
  MAX_TASK_TAGS,
  MAX_TAG_LENGTH,
  normalizeTags,
  parseTagsInput,
  parseQuickAddInput,
  batchSetPriority,
  batchAddTag,
  batchRemoveTag,
  shouldShowFilterStrip,
  computeColumnSelectionState,
  computeBatchBarLayout,
  toggleTagInList,
  toggleArchiveTagQuery,
  resolveEditorCreateDefaults,
  collectTagCounts,
  PRIORITY_RANK,
  isColumnSortedByPriority,
  sortColumnByPriority,
  computeRangeSelection,
  batchMoveTasks,
  batchStepTasks,
  resolveBatchSelectionAfterMove,
  batchArchiveTasks,
  batchDeleteTasks,
  cloneStoreSnapshot,
  hasStoreContentChanged,
  pushUndoEntry,
  popUndoEntry,
  wouldCycle,
  moveOrReorderTask,
  filterTasks,
  isTaskVisibleUnderFilters,
  archiveDoneTasks,
  archiveSingleTask,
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
  hasExceededDragDeadzone,
  duplicateTaskInStore,
  summarizeBoardActivity,
  formatWindowTitle,
  moveBoardSelection,
  orderTasksByBoardColumns,
  stepQuickLookTask,
  resolveEffectiveDensity,
  formatSpaceMark,
  computeProgramInkColors,
  normalizeMotionMode,
  computeSegmentedThumbGeometry,
  normalizeHeaderWidth,
  computeDockMenuAnchor,
  countOpenTasksBySpace,
  computeSpacePickerLayout,
  computeCompletionProgress,
  extractTerminalTailLines,
  findUnblockedDependents,
  pickDefaultReviewer,
  buildReviewTabName,
  buildTabName,
  buildReviewerPrompt,
  buildWorktreeBranchName,
  filterArchivedTasks,
  restoreArchivedTask,
  removeArchivedTask,
  buildStarterTasks,
  shouldShowWelcomeCard,
  clearStarterTasks,
  appendDroppedPathsToPrompt,
  computeCardMenuHeight,
  orderEligibleDependencies,
  formatTerminalTabLabel,
  hasActiveFilters,
  computeHeaderLayout,
  hasPendingHerdrUpdate,
  truncateGraphemes,
} from "../mods/kanban/store.js";
import { DICT, tr, trCount } from "../mods/kanban/i18n.js";

async function loadKanbanModule(runtimeKey) {
  const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
  const herdrExports = [
    "agents", "spaces", "panes", "terminals", "focused", "props", "run", "theme", "window", "layout",
    "settings", "knownAgents", "openOverlay", "closeOverlay", "pickFolder", "pickFiles", "setAgentOrder", "appHome",
    "readTextFile", "writeTextFile", "shared", "setShared", "checking", "notify", "nextCommand", "watchFolder",
    "setBadge", "setWindowTitle", "layoutOptions", "home", "terminalRows", "updates",
  ];
  const herdrSource = `
    const runtime = () => globalThis.${runtimeKey};
    ${herdrExports.map((name) => `export const ${name} = (...args) => runtime().${name}(...args);`).join("\n")}
  `;
  const gpuiElementSource = `
    const createElement = () => {
      const element = new Proxy({}, { get: () => () => element });
      return element;
    };
  `;
  const moduleUrls = new Map([
    ["herdr", dataUrl(herdrSource)],
    ["gpui-kit", dataUrl(`${gpuiElementSource} export class View {}; export const div = createElement; export const svg = createElement; export const image = createElement;`)],
    ["gpui-base", dataUrl(`${gpuiElementSource} const createTextState = (opts = {}) => { let v = String(opts?.value ?? ""); const listeners = new Map(); return { value: () => v, set_value: (n) => { v = String(n ?? ""); }, focus: () => {}, on: (ev, fn) => { listeners.set(ev, fn); }, emit: (ev, payload, cx) => listeners.get(ev)?.(payload, cx), release: () => {} }; }; export const h_flex = createElement; export const v_flex = createElement; export class InputState { static new(opts) { return createTextState(opts); } }; export const Input = { new: createElement }; export class TextareaState { static new(opts) { return createTextState(opts); } }; export const Textarea = { new: createElement }; export class ScrollHandle { static new() { return { scroll_to_item: () => {}, release: () => {} }; } }; export const TextView = { new: createElement, markdown: createElement };`)],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const url = moduleUrls.get(specifier);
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
    const { default: Kanban } = await import(`../mods/kanban/main.js?${runtimeKey}`);
    return {
      Kanban,
      importModule: (name) => import(`../mods/kanban/${name}.js?${runtimeKey}`),
      deregister: () => hooks.deregister(),
    };
  } catch (error) {
    hooks.deregister();
    throw error;
  }
}

test("Kanban renderer modules are acyclic and export their public renderers", () => {
  const files = ["ui", "board", "chrome", "editor", "overlays", "main"];
  const sources = Object.fromEntries(files.map((name) => [
    name,
    readFileSync(new URL(`../mods/kanban/${name}.js`, import.meta.url), "utf8"),
  ]));
  for (const name of files.slice(0, -1)) {
    assert.doesNotMatch(sources[name], /from\s+["']\.\/main\.js["']/);
  }
  assert.doesNotMatch(sources.ui, /from\s+["']\.\/(?:board|chrome|editor|overlays)\.js["']/);
  assert.doesNotMatch(sources.board, /from\s+["']\.\/(?:chrome|editor|overlays)\.js["']/);
  assert.doesNotMatch(sources.chrome, /from\s+["']\.\/(?:board|editor|overlays)\.js["']/);
  assert.doesNotMatch(sources.editor, /from\s+["']\.\/(?:board|chrome|overlays)\.js["']/);
  assert.doesNotMatch(sources.overlays, /from\s+["']\.\/(?:board|chrome|editor)\.js["']/);
  const renderers = {
    board: ["renderBoard"],
    chrome: ["renderHeader", "renderSpacePicker", "renderTerminalsBar", "renderPaneHeader"],
    editor: ["renderEditor", "renderAiPlanner"],
    overlays: ["renderCardMenu", "renderArchive", "renderHandoff", "renderQuickLook", "renderShortcuts"],
  };
  for (const [name, exports] of Object.entries(renderers)) {
    for (const exported of exports) {
      assert.match(sources[name], new RegExp(`export function ${exported}\\(view,`));
    }
  }
  assert.match(sources.board, /export function renderCard\(\s*view,/);
  assert.match(sources.main, /export default class Kanban extends View/);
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
    const { renderHeader, renderSpacePicker, renderTerminalsBar, renderPaneHeader } = await importModule("chrome");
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

test("i18n en and zh dictionaries have identical key sets", () => {
  const enKeys = Object.keys(DICT.en).sort();
  const zhKeys = Object.keys(DICT.zh).sort();
  assert.deepEqual(zhKeys, enKeys);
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

test("computeSpacePickerLayout anchors flush under trigger bounds and scales across zoom levels", () => {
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
  assert.equal(fromBounds.cardWidth, 256);
  assert.equal(fromBounds.cardHeight, 181);
  assert.equal(fromBounds.overlayWidth, 272);
  assert.equal(fromBounds.overlayHeight, 199);

  const fallback = computeSpacePickerLayout({ spaceCount: 1, macInset: 14, zoom: 1 });
  assert.equal(fallback.at.x, 30);
  assert.equal(fallback.at.y, 43);
  assert.equal(fallback.cardHeight, 147);

  const macFallback = computeSpacePickerLayout({ spaceCount: 10, macInset: 80, zoom: 1 });
  assert.equal(macFallback.at.x, 96);
  // Capped at 6 visible rows so large space lists scroll cleanly
  assert.equal(macFallback.cardHeight, 317);

  const nearLeftEdge = computeSpacePickerLayout({
    spaceCount: 1,
    bounds: { x: 3, y: 12, width: 90, height: 28 },
    zoom: 1,
  });
  assert.equal(nearLeftEdge.at.x, 0);
  assert.equal(nearLeftEdge.padLeft, 3);
});

test("computeDockMenuAnchor right-aligns the new-menu above the dock + button and clamps at zero", () => {
  const bounds = { x: 1000, y: 740, width: 28, height: 28 };
  assert.deepEqual(computeDockMenuAnchor(bounds), { x: 778, y: 222 });
  // 250 * 1.25 = 312.5 -> 715.5 rounds to 716; (512 + 6) * 1.25 = 647.5 -> 92.5 rounds to 93
  assert.deepEqual(computeDockMenuAnchor(bounds, { zoom: 1.25 }), { x: 716, y: 93 });
  assert.deepEqual(computeDockMenuAnchor(bounds, { zoom: 0 }), { x: 778, y: 222 });
  assert.deepEqual(computeDockMenuAnchor({ x: 10, y: 100, width: 20, height: 20 }), { x: 0, y: 0 });
  assert.deepEqual(
    computeDockMenuAnchor({ x: 400, y: 600, width: 20, height: 20 }, { menuWidth: 200, menuHeight: 100, gapY: 10 }),
    { x: 220, y: 490 },
  );
  assert.equal(computeDockMenuAnchor(null), null);
  assert.equal(computeDockMenuAnchor(undefined), null);
  assert.equal(computeDockMenuAnchor({}), null);
  assert.equal(computeDockMenuAnchor({ x: 1, y: 2, width: 20 }), null);
  assert.equal(computeDockMenuAnchor({ x: "1", y: 2, width: 20, height: 20 }), null);
  assert.equal(computeDockMenuAnchor({ x: NaN, y: 2, width: 20, height: 20 }), null);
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

test("chevron-up.svg uses monochrome currentColor with zero hardcoded hex colors", () => {
  const svgSrc = readFileSync(new URL("../mods/kanban/chevron-up.svg", import.meta.url), "utf8");
  assert.ok(svgSrc.includes("currentColor"));
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(svgSrc), false);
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

test("computeCardMenuHeight accounts for every runtime and operation row", () => {
  const base = { id: "T-1", title: "Ship fix", column: "todo", tabName: "" };
  assert.equal(computeCardMenuHeight({ task: base, live: null }), 386);
  assert.equal(computeCardMenuHeight({ task: { ...base, tabName: "T-1 Ship fix" }, live: { status: "blocked", address: "term-1" } }), 450);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_progress" }, live: { status: "blocked", address: "term-1" } }), 450);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_progress" }, live: { status: "blocked" } }), 418);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_progress" }, live: { status: "done" } }), 450);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_review" }, live: null }), 418);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_review" }, live: { status: "done" } }), 450);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "in_review", tabName: "T-1 Ship fix" }, live: null }), 450);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "done" }, live: null }), 386);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "done" }, live: { status: "idle" } }), 418);
  assert.equal(computeCardMenuHeight({ task: { ...base, column: "done", tabName: "T-1 Ship fix" }, live: { status: "idle" } }), 450);
  assert.equal(computeCardMenuHeight(), 386);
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
