// Herdr Kanban — Pure native GPUI task board & stacked terminal dock.
// Invariants: zero network requests, zero exec/hc calls, zero third-party deps, pure local JSON storage.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, ScrollHandle } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  terminals,
  focused,
  props,
  run,
  theme,
  window,
  layout,
  settings,
  knownAgents,
  openOverlay,
  closeOverlay,
  pickFolder,
  setAgentOrder,
  appHome,
  shared,
  setShared,
  checking,
  notify,
  nextCommand,
  watchFolder,
  setBadge,
  setWindowTitle,
} from "herdr";
import { tr, trCount } from "./i18n.js";
import {
  COLUMNS,
  PRIORITIES,
  emptyStore,
  cloneStoreSnapshot,
  hasStoreContentChanged,
  pushUndoEntry,
  popUndoEntry,
  wouldCycle,
  unmetDepsOf,
  moveOrReorderTask,
  hasActiveFilters,
  filterTasks,
  archiveDoneTasks,
  buildTabName,
  formatElapsedAge,
  resolveLiveElapsedSince,
  normalizeWorkspaceMode,
  fingerprintText,
  summarizeStoreDiff,
  normalizeAiPlanMode,
  buildAiPlannerPrompt,
  hasExceededDragDeadzone,
  duplicateTaskInStore,
  summarizeBoardActivity,
  formatWindowTitle,
  moveBoardSelection,
  resolveEffectiveDensity,
  computeDockMenuAnchor,
  countOpenTasksBySpace,
  computeSpacePickerLayout,
  pickDefaultReviewer,
  buildReviewTabName,
  buildReviewerPrompt,
  buildWorktreeBranchName,
  restoreArchivedTask,
  removeArchivedTask,
  buildStarterTasks,
  shouldShowWelcomeCard,
  clearStarterTasks,
  appendDroppedPathsToPrompt,
  computeCardMenuHeight,
  normalizeTags,
  parseTagsInput,
  parseQuickAddInput,
  collectTagCounts,
  isColumnSortedByPriority,
  sortColumnByPriority,
  computeRangeSelection,
  computeColumnSelectionState,
  batchMoveTasks,
  batchStepTasks,
  resolveBatchSelectionAfterMove,
  batchSetPriority,
  batchAddTag,
  batchRemoveTag,
  batchArchiveTasks,
  batchDeleteTasks,
  shouldShowFilterStrip,
  isTaskVisibleUnderFilters,
  resolveEditorCreateDefaults,
  normalizeHeaderWidth,
  computeBatchBarLayout,
} from "./store.js";
import {
  REV_KEY,
  SELF_FP_KEY,
  LAST_MUTATION_KEY,
  LANG_KEY,
  SCOPE_KEY,
  PRIO_KEY,
  TAG_KEY,
  QUERY_KEY,
  FOCUS_SEARCH_KEY,
  FOCUS_BOARD_KEY,
  KNOWN_CACHE_KEY,
  WORKSPACE_MODE_KEY,
  LAST_EXPANDED_MODE_KEY,
  DENSITY_KEY,
  SPACE_PICKER_OPEN_KEY,
  SPACE_PICKER_CLOSED_AT_KEY,
  SPACE_TRIGGER_BOUNDS_KEY,
  WELCOME_SEEN_KEY,
  OPEN_FOLDER_REQ_KEY,
  AI_AGENT_KEY,
  SELECT_TASK_KEY,
  TOGGLE_SELECT_TASK_KEY,
  STATUS_META,
  dot,
  breathingDot,
  normSlash,
  headerMacInset,
  storePath,
  getLang,
  undoActionLabel,
  undoBannerLabel,
  readLayoutOptions,
  readTerminalTail,
  isSmoothMotion,
  findNode,
  spaceFolderOf,
  cachedExecutors,
  executorLabel,
  shortExecutorLabel,
  isReviewExecutor,
  machineChip,
  matchLiveTask,
  closeLinkedTerminal,
  readStore,
  mutateStore,
  ghostIconBtn,
  cardPillBtn,
  tagPill,
} from "./ui.js";
import { renderHeader, renderSpacePicker, renderTerminalsBar, renderPaneHeader } from "./chrome.js";
import { renderEditor, renderAiPlanner } from "./editor.js";
import { renderCardMenu, renderArchive, renderHandoff, renderQuickLook, renderShortcuts } from "./overlays.js";
export default class Kanban extends View {
  init(_p, cx) {
    this.role = props()?.role ?? "board";
    this.store = emptyStore();
    this.loading = false;
    this.disposed = false;
    this.lastRev = shared(REV_KEY) ?? 0;
    this.lastSearchFocus = shared(FOCUS_SEARCH_KEY) ?? 0;
    this.lastBoardFocus = shared(FOCUS_BOARD_KEY) ?? 0;

    const activeMachine = spaces().find((s) => s.active)?.machine ?? null;
    this.executors = cachedExecutors(activeMachine);

    this.dragTaskId = null;
    this.dragOriginCol = null;
    this.dragOverCol = null;
    this.dragOverTaskId = null;
    this.dragArmedId = null;
    this.dragArmedCol = null;
    this.dragStartPos = null;
    this.blockedCursor = -1;
    this.confirmArchive = false;
    this.runBusy = false;
    this.archiveDoneBusy = false;
    this.starterBusy = false;
    this.worktreeBusy = false;
    this.skipBoardRefocusOnClose = false;
    this.confirmArchiveTimer = null;
    this.confirmDeleteTimer = null;
    this.confirmClearArchiveTimer = null;
    this.confirmBatchDeleteTimer = null;
    this.batchTagFocusTimer = null;
    this.focusBoardTimer = null;
    this.focusSearchTimer = null;
    this.clearSearchTimer = null;
    this.clearingSearchInputs = false;
    if (this.role === "pane") this.paneHovered = false;

    if (this.role === "header") {
      this.headerRawWidth = 0;
      this.searchFocused = false;
      if (!checking()) setShared(SPACE_PICKER_OPEN_KEY, null);
      const initQuery = String(shared(QUERY_KEY) ?? "");
      this.searchInputs = {
        en: InputState.new({ value: initQuery, placeholder: tr("en", "searchPlaceholder") }),
        zh: InputState.new({ value: initQuery, placeholder: tr("zh", "searchPlaceholder") }),
      };
      for (const k of ["en", "zh"]) {
        const inp = this.searchInputs[k];
        inp.on("change", (_e, cx) => {
          const val = inp.value();
          const other = this.searchInputs[k === "en" ? "zh" : "en"];
          if (other && other.value() !== val) other.set_value(val);
          setShared(QUERY_KEY, val);
          cx.notify();
        });
        inp.on("focus", (_e, cx) => { this.searchFocused = true; cx.notify(); });
        inp.on("blur", (_e, cx) => { this.searchFocused = false; cx.notify(); });
      }
      if (!checking()) this.load(cx);
      return;
    }

    if (this.role === "card-menu") {
      const p = props() ?? {};
      this.allTasks = Array.isArray(p.allTasks) ? p.allTasks : [];
      if (Array.isArray(p.executors)) this.executors = p.executors;
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.confirmDelete = false;
      this.menuBusy = false;
      this.cardMenuCursor = 0;
      this.popupRevealed = checking() || !isSmoothMotion();
      if (!this.popupRevealed) {
        cx.timer.after(16, (cx) => {
          if (!this.disposed) {
            this.popupRevealed = true;
            cx.notify();
          }
        });
      }
      return;
    }

    if (this.role === "quick-look") {
      const p = props() ?? {};
      this.qlTaskId = p.taskId;
      this.qlHistory = [];
      this.allTasks = Array.isArray(p.allTasks) ? p.allTasks : [];
      this.executors = Array.isArray(p.executors) ? p.executors : cachedExecutors(activeMachine);
      this.handle = cx.focus_handle();
      this.handle.focus();
      if (!checking()) this.load(cx);
      return;
    }

    if (this.role === "handoff") {
      const p = props() ?? {};
      const lang = getLang();
      this.handoffTask = p.task ?? null;
      this.executors = Array.isArray(p.executors) ? p.executors : cachedExecutors(activeMachine);
      this.handoffRole = pickDefaultReviewer(this.executors, this.handoffTask?.role)?.key ?? "";
      this.handoffOpenChanges = true;
      this.handoffNote = "";
      this.handoffFocused = false;
      this.handoffBusy = false;
      this.handoffInput = InputState.new({ value: "", placeholder: tr(lang, "handoffNotePlaceholder") });
      this.handoffInput.on("change", (_e, cx) => {
        this.handoffNote = this.handoffInput.value();
        cx.notify();
      });
      this.handoffInput.on("submit", (_e, cx) => this.startHandoff(cx));
      this.handoffInput.on("focus", (_e, cx) => { this.handoffFocused = true; cx.notify(); });
      this.handoffInput.on("blur", (_e, cx) => { this.handoffFocused = false; cx.notify(); });
      this.handle = cx.focus_handle();
      cx.timer.after(80, () => {
        if (!this.disposed) this.handoffInput?.focus();
      });
      if (!checking() && this.executors.filter((a) => a.installed && a.key !== "shell").length === 0) {
        this.refreshExecutors(cx, activeMachine);
      }
      return;
    }

    if (this.role === "archive") {
      const lang = getLang();
      this.archiveQuery = "";
      this.archiveSearchFocused = false;
      this.archiveBusy = false;
      this.confirmClearArchive = false;
      this.archiveSearchInput = InputState.new({ value: "", placeholder: tr(lang, "archiveSearchPlaceholder") });
      this.archiveSearchInput.on("change", (_e, cx) => {
        this.archiveQuery = this.archiveSearchInput.value();
        cx.notify();
      });
      this.archiveSearchInput.on("focus", (_e, cx) => { this.archiveSearchFocused = true; cx.notify(); });
      this.archiveSearchInput.on("blur", (_e, cx) => { this.archiveSearchFocused = false; cx.notify(); });
      this.handle = cx.focus_handle();
      this.handle.focus();
      if (!checking()) this.load(cx);
      return;
    }

    if (this.role === "space-picker") {
      const activeIdx = spaces().findIndex((s) => s.active);
      this.spaceCursor = activeIdx >= 0 ? activeIdx : 0;
      this.popupRevealed = checking() || !isSmoothMotion();
      if (!this.popupRevealed) {
        cx.timer.after(16, (cx) => {
          if (!this.disposed) {
            this.popupRevealed = true;
            cx.notify();
          }
        });
      }
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }

    if (this.role === "editor") {
      const p = props() ?? {};
      const existing = p.task ?? null;
      const lang = getLang();
      this.editingId = existing?.id ?? null;
      this.editingTask = existing;
      this.allTasks = Array.isArray(p.allTasks) ? p.allTasks : [];
      this.executors = Array.isArray(p.executors) && p.executors.length > 0 ? p.executors : cachedExecutors(activeMachine);

      const installedDefault = this.executors.find((a) => a.installed)?.key ?? "shell";
      this.titleText = existing?.title ?? String(p.initialTitle ?? "");
      this.descText = existing?.description ?? "";
      this.colValue = existing?.column ?? "todo";
      const activeSpaceId = spaces().find((s) => s.active)?.id ?? "";
      const createDefaults = existing
        ? null
        : resolveEditorCreateDefaults({
            scope: shared(SCOPE_KEY) === "space" ? "space" : "all",
            activeSpaceId,
            priority: shared(PRIO_KEY) ?? "all",
            tag: shared(TAG_KEY) ?? "",
            initialPriority: typeof p.initialPriority === "string" ? p.initialPriority : "",
            initialTags: Array.isArray(p.initialTags) ? p.initialTags : [],
          });
      this.prioValue = existing?.priority ?? createDefaults.priority;
      this.roleValue = existing?.role ?? installedDefault;
      this.spaceIdValue = existing?.spaceId ?? createDefaults.spaceId;
      this.dependsOn = Array.isArray(existing?.dependsOn) ? [...existing.dependsOn] : [];
      const initialTags = existing ? normalizeTags(existing.tags) : createDefaults.tags;
      this.tagsList = initialTags;
      this.tagsText = initialTags.join(", ");
      this.hadLinkedTab = Boolean(existing?.tabName);
      this.unlinkRequested = false;
      this.error = "";
      this.confirmDelete = false;
      this.saving = false;

      this.titleFocused = true;
      this.descFocused = false;
      this.tagsFocused = false;

      this.titleInput = InputState.new({ value: this.titleText, placeholder: tr(lang, "titlePlaceholder") });
      this.titleInput.on("change", (_e, cx) => {
        this.titleText = this.titleInput.value();
        this.error = "";
        cx.notify();
      });
      this.titleInput.on("submit", (_e, cx) => this.saveEditor(cx));
      this.titleInput.on("focus", (_e, cx) => { this.titleFocused = true; cx.notify(); });
      this.titleInput.on("blur", (_e, cx) => { this.titleFocused = false; cx.notify(); });

      this.descInput = TextareaState.new({
        value: this.descText,
        placeholder: tr(lang, "promptPlaceholder"),
        rows: 3,
      });
      this.descInput.on("change", (_e, cx) => {
        this.descText = this.descInput.value();
        cx.notify();
      });
      this.descInput.on("focus", (_e, cx) => { this.descFocused = true; cx.notify(); });
      this.descInput.on("blur", (_e, cx) => { this.descFocused = false; cx.notify(); });

      this.tagsInput = InputState.new({ value: this.tagsText, placeholder: tr(lang, "tagsPlaceholder") });
      this.tagsInput.on("change", (_e, cx) => {
        this.tagsText = this.tagsInput.value();
        this.tagsList = parseTagsInput(this.tagsText);
        cx.notify();
      });
      this.tagsInput.on("submit", (_e, cx) => {
        this.tagsList = parseTagsInput(this.tagsInput.value());
        this.tagsText = this.tagsList.join(", ");
        this.tagsInput?.set_value(this.tagsText);
        cx.notify();
      });
      this.tagsInput.on("focus", (_e, cx) => { this.tagsFocused = true; cx.notify(); });
      this.tagsInput.on("blur", (_e, cx) => { this.tagsFocused = false; cx.notify(); });

      this.handle = cx.focus_handle();
      this.titleInput.focus();
      cx.timer.after(100, () => {
        if (!this.disposed) this.titleInput?.focus();
      });
      if (!checking()) this.refreshExecutors(cx, activeMachine);
      return;
    }

    if (this.role === "shortcuts") {
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }

    if (this.role === "ai-planner") {
      const p = props() ?? {};
      const lang = getLang();
      this.aiMode = normalizeAiPlanMode(p.initialMode);
      this.aiText = "";
      this.aiError = "";
      this.aiFocused = true;
      this.aiLaunching = false;
      const localCached = cachedExecutors(null);
      this.executors =
        localCached.length > 0
          ? localCached
          : Array.isArray(p.executors) && p.executors.length > 0
            ? p.executors
            : [];
      const rememberedAi = String(shared(AI_AGENT_KEY) ?? "");
      this.aiExecutor =
        this.executors.find((a) => a.installed && a.key !== "shell" && a.key === rememberedAi)?.key ??
        this.executors.find((a) => a.installed && a.key !== "shell")?.key ??
        "";
      this.executorsLoading = this.executors.length === 0 && !checking();

      this.aiInput = TextareaState.new({ value: "", placeholder: tr(lang, "aiPlanPlaceholder"), rows: 5 });
      this.aiInput.on("change", (_e, cx) => {
        this.aiText = this.aiInput.value();
        this.aiError = "";
        cx.notify();
      });
      this.aiInput.on("focus", (_e, cx) => { this.aiFocused = true; cx.notify(); });
      this.aiInput.on("blur", (_e, cx) => { this.aiFocused = false; cx.notify(); });

      this.handle = cx.focus_handle();
      cx.timer.after(100, () => {
        if (!this.disposed) this.aiInput?.focus();
      });
      if (!checking()) this.refreshExecutors(cx, null);
      return;
    }

    if (this.role === "board") {
      this.lastKnownRaw = null;
      this.folderWatch = null;
      this.undoStack = [];
      this.redoStack = [];
      this.undoBanner = null;
      this.undoBannerTimer = null;
      this.undoing = false;
      this.starterStripDismissed = false;
      this.lastRecordedRev = shared(REV_KEY) ?? 0;
      this.hasLoadedStore = false;
      this.watchingChange = false;
      this.lastWindowTitle = null;
      this.lastBadgeText = undefined;
      this.lastAgentOrderKey = null;
      this.tailCache = new Map();
      this.lastOpenFolderReq = shared(OPEN_FOLDER_REQ_KEY) ?? 0;
      this.lastSelectTaskRev = shared(SELECT_TASK_KEY)?.rev ?? 0;
      this.lastToggleSelectRev = shared(TOGGLE_SELECT_TASK_KEY)?.rev ?? 0;
      this.pickingFolder = false;
      this.boardRawWidth = 0;
      this.boardHandle = cx.focus_handle();
      this.selectedTaskId = null;
      this.hoveredCardId = null;
      this.selectedIds = new Set();
      this.selectMode = false;
      this.selectionAnchorId = null;
      this.selectionAnchorCol = null;
      this.sortBusy = false;
      this.batchBusy = false;
      this.confirmBatchDelete = false;
      this.batchTagOpen = false;
      this.batchTagFocused = false;
      this.batchTagInputs = null;
      this.colScrollHandles = checking()
        ? null
        : Object.fromEntries(COLUMNS.map((c) => [c.key, ScrollHandle.new()]));
    }

    if (!checking() && this.role === "board") {
      this.quickAddOpen = false;
      this.quickAddFocused = false;
      this.quickAddSaving = false;
      this.ageTickPending = false;
      this.ageTimer = null;
      this.quickAddInputs = {
        en: InputState.new({ value: "", placeholder: tr("en", "quickAddPlaceholder") }),
        zh: InputState.new({ value: "", placeholder: tr("zh", "quickAddPlaceholder") }),
      };
      for (const k of ["en", "zh"]) {
        const inp = this.quickAddInputs[k];
        inp.on("change", (_e, cx) => {
          const val = inp.value();
          const other = this.quickAddInputs?.[k === "en" ? "zh" : "en"];
          if (other && other.value() !== val) other.set_value(val);
          cx.notify();
        });
        inp.on("submit", (e, cx) => {
          if (e?.shift || e?.secondary) {
            this.openQuickAddEditor(cx);
            return;
          }
          this.submitQuickAdd(cx);
        });
        inp.on("focus", (_e, cx) => { this.quickAddFocused = true; cx.notify(); });
        inp.on("blur", (_e, cx) => { this.quickAddFocused = false; cx.notify(); });
      }
      this.batchTagInputs = {
        en: InputState.new({ value: "", placeholder: tr("en", "batchTagPlaceholder") }),
        zh: InputState.new({ value: "", placeholder: tr("zh", "batchTagPlaceholder") }),
      };
      for (const k of ["en", "zh"]) {
        const inp = this.batchTagInputs[k];
        inp.on("change", (_e, cx) => {
          const val = inp.value();
          const other = this.batchTagInputs?.[k === "en" ? "zh" : "en"];
          if (other && other.value() !== val) other.set_value(val);
          cx.notify();
        });
        inp.on("submit", (_e, cx) => this.submitBatchTagInput(cx));
        inp.on("focus", (_e, cx) => { this.batchTagFocused = true; cx.notify(); });
        inp.on("blur", (_e, cx) => { this.batchTagFocused = false; cx.notify(); });
      }

      this.load(cx);
      this.refreshExecutors(cx, activeMachine);
      this.startFolderWatch(cx);
      cx.spawn(async (cx) => {
        for (;;) {
          const cmd = await nextCommand();
          if (cmd === "new") this.openEditor(null);
          else if (cmd === "ai_plan") this.openAiPlanner();
          else if (cmd === "search") setShared(FOCUS_SEARCH_KEY, Date.now() + Math.random());
          else if (cmd === "spaces") this.toggleSpacePicker();
          else if (cmd === "focus") this.boardHandle?.focus();
          else if (cmd === "shortcuts") this.openShortcutsOverlay();
          else if (cmd === "select_mode") this.toggleSelectMode(cx);
          else if (cmd === "archive") this.openArchive();
          else if (cmd === "undo") {
            if (this.undoStack.length > 0) this.undoLastChange(cx);
            else notify({ title: tr(getLang(), "undoEmptyTitle"), body: tr(getLang(), "undoEmptyBody"), level: "info" });
          }
          else if (cmd === "redo") {
            if (this.redoStack.length > 0) this.redoLastChange(cx);
            else notify({ title: tr(getLang(), "redoEmptyTitle"), body: tr(getLang(), "redoEmptyBody"), level: "info" });
          }
          else if (cmd === "toggle_changes") this.toggleInspector("changes");
          else if (cmd === "toggle_files") this.toggleInspector("files");
          else if (cmd === "toggle_dock") this.toggleDock();
          else if (cmd === "toggle_density") this.toggleDensity();
          else if (cmd === "lang") setShared(LANG_KEY, getLang() === "zh" ? "en" : "zh");
          cx.notify();
        }
      });
    }
  }

  close() {
    this.disposed = true;
    if (this.role === "space-picker" && !checking()) {
      const overlayId = props()?.overlay;
      const openId = shared(SPACE_PICKER_OPEN_KEY);
      if (!openId || !overlayId || openId === overlayId || openId === "open") {
        setShared(SPACE_PICKER_OPEN_KEY, null);
      }
      setShared(SPACE_PICKER_CLOSED_AT_KEY, Date.now());
    }
    if (this.role === "board" && !checking()) {
      setBadge(null);
      setWindowTitle(null);
    }
    const overlayRoles = ["editor", "ai-planner", "quick-look", "handoff", "archive", "shortcuts", "card-menu", "space-picker"];
    if (overlayRoles.includes(this.role) && !checking() && !this.skipBoardRefocusOnClose) {
      setShared(FOCUS_BOARD_KEY, Date.now() + Math.random());
    }
    this.ageTickPending = false;
    try { this.ageTimer?.cancel?.(); } catch {}
    this.ageTimer = null;
    try { this.folderWatch?.cancel?.(); } catch {}
    this.folderWatch = null;
    try { this.undoBannerTimer?.cancel?.(); } catch {}
    this.undoBannerTimer = null;
    try { this.confirmArchiveTimer?.cancel?.(); } catch {}
    this.confirmArchiveTimer = null;
    try { this.confirmDeleteTimer?.cancel?.(); } catch {}
    this.confirmDeleteTimer = null;
    try { this.confirmClearArchiveTimer?.cancel?.(); } catch {}
    this.confirmClearArchiveTimer = null;
    try { this.confirmBatchDeleteTimer?.cancel?.(); } catch {}
    this.confirmBatchDeleteTimer = null;
    this.confirmBatchDelete = false;
    try { this.batchTagFocusTimer?.cancel?.(); } catch {}
    this.batchTagFocusTimer = null;
    this.batchTagOpen = false;
    this.batchTagFocused = false;
    this.selectedIds?.clear?.();
    this.selectMode = false;
    this.selectionAnchorId = null;
    this.selectionAnchorCol = null;
    try { this.focusBoardTimer?.cancel?.(); } catch {}
    this.focusBoardTimer = null;
    try { this.focusSearchTimer?.cancel?.(); } catch {}
    this.focusSearchTimer = null;
    try { this.clearSearchTimer?.cancel?.(); } catch {}
    this.clearSearchTimer = null;
    this.clearingSearchInputs = false;
    this.tailCache?.clear?.();
    this.undoBanner = null;
    this.undoStack = [];
    this.redoStack = [];
    for (const h of Object.values(this.colScrollHandles ?? {})) {
      try { h.release(); } catch {}
    }
    this.colScrollHandles = null;
    this.quickAddOpen = false;
    this.quickAddFocused = false;
    this.quickAddSaving = false;
    for (const ref of ["quickAddInputs", "batchTagInputs", "searchInputs", "titleInput", "descInput", "tagsInput", "aiInput", "handoffInput", "archiveSearchInput"]) {
      const holder = this[ref];
      if (!holder) continue;
      const list = ref === "quickAddInputs" || ref === "batchTagInputs" || ref === "searchInputs" ? Object.values(holder) : [holder];
      for (const inp of list) {
        try { inp.release(); } catch {}
      }
      this[ref] = null;
    }
  }

  refreshExecutors(cx, machine = null) {
    if (checking()) return;
    const where = machine ?? "";
    if (this.executors.length === 0) this.executorsLoading = true;
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: machine });
        if (Array.isArray(list)) {
          this.executors = list;
          if (this.role === "ai-planner") {
            const rememberedAi = String(shared(AI_AGENT_KEY) ?? "");
            const selected = list.find((a) => a.installed && a.key !== "shell" && a.key === this.aiExecutor);
            if (!selected) {
              this.aiExecutor =
                list.find((a) => a.installed && a.key !== "shell" && a.key === rememberedAi)?.key ??
                list.find((a) => a.installed && a.key !== "shell")?.key ??
                "";
            }
          } else if (this.role === "handoff") {
            const selected = list.find((a) => a.installed && a.key !== "shell" && a.key === this.handoffRole);
            if (!selected) this.handoffRole = pickDefaultReviewer(list, this.handoffTask?.role)?.key ?? "";
          }
          setShared(KNOWN_CACHE_KEY, { ...(shared(KNOWN_CACHE_KEY) ?? {}), [where]: list });
        }
      } catch {
      } finally {
        this.executorsLoading = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  load(cx) {
    if (checking() || this.loading) return;
    this.loading = true;
    const revAtStart = shared(REV_KEY) ?? 0;
    this.lastRev = revAtStart;
    cx.spawn(async (cx) => {
      try {
        const { raw, data, corrupt } = await readStore();
        const mutation = shared(LAST_MUTATION_KEY);
        this.applyLoadedStore(data, corrupt ? this.lastKnownRaw : raw, cx, {
          rev: revAtStart,
          meta: mutation?.rev === revAtStart ? mutation : null,
        });
      } finally {
        this.loading = false;
        cx.notify();
        const latestRev = shared(REV_KEY) ?? 0;
        if (latestRev !== revAtStart) this.load(cx);
      }
    });
  }

  applyLoadedStore(nextStore, raw, cx, { rev = null, meta = null, isExternal = false, diff = null } = {}) {
    if (this.role !== "board") {
      this.store = nextStore;
      return;
    }
    if (
      !checking() &&
      !shared(WELCOME_SEEN_KEY) &&
      (nextStore.tasks.length > 0 || nextStore.archived.length > 0 || (Number(nextStore.nextSeq) || 1) > 1)
    ) {
      setShared(WELCOME_SEEN_KEY, true);
    }
    if (!this.hasLoadedStore) {
      this.store = nextStore;
      this.lastKnownRaw = raw;
      this.hasLoadedStore = true;
      this.lastRecordedRev = rev ?? (shared(REV_KEY) ?? 0);
      this.lastRev = this.lastRecordedRev;
      return;
    }

    const duplicateRev = !isExternal && rev !== null && rev === this.lastRecordedRev;
    if (!duplicateRev && hasStoreContentChanged(this.store, nextStore)) {
      if (isExternal) {
        this.undoStack = pushUndoEntry(this.undoStack, {
          snapshot: this.store,
          nextSnapshot: nextStore,
          kind: "external",
          diff,
          at: Date.now(),
        });
        this.redoStack = [];
        this.showUndoBanner(cx, 15_000);
      } else if (meta?.kind !== "undo" && meta?.kind !== "redo") {
        this.undoStack = pushUndoEntry(this.undoStack, {
          snapshot: this.store,
          nextSnapshot: nextStore,
          kind: meta?.kind || "change",
          id: meta?.id || "",
          count: meta?.count || 0,
          at: Date.now(),
        });
        this.redoStack = [];
        this.showUndoBanner(cx, 8_000);
      }
    }
    this.store = nextStore;
    if (this.selectedIds?.size > 0) {
      const liveIds = new Set((nextStore.tasks ?? []).map((task) => task.id));
      for (const id of [...this.selectedIds]) {
        if (!liveIds.has(id)) this.selectedIds.delete(id);
      }
      if (this.selectionAnchorId && !liveIds.has(this.selectionAnchorId)) {
        this.selectionAnchorId = null;
        this.selectionAnchorCol = null;
      }
      if (this.selectedIds.size === 0 && this.confirmBatchDelete) this.resetBatchDeleteConfirm();
    }
    if (raw !== undefined) this.lastKnownRaw = raw;
    if (rev !== null) {
      this.lastRecordedRev = rev;
      this.lastRev = rev;
    }
  }

  showUndoBanner(cx, duration, fallbackEntry = null) {
    const entry = this.undoStack[this.undoStack.length - 1] ?? fallbackEntry;
    if (this.disposed || !entry) return;
    this.undoBanner = {
      kind: entry.kind,
      id: entry.id,
      count: entry.count,
      diff: entry.diff,
      undid: this.undoStack.length === 0 && Boolean(fallbackEntry),
    };
    try { this.undoBannerTimer?.cancel?.(); } catch {}
    this.undoBannerTimer = cx.timer.after(duration, (cx) => {
      this.undoBannerTimer = null;
      this.undoBanner = null;
      if (!this.disposed) cx.notify();
    });
  }

  dismissUndoBanner(cx) {
    try { this.undoBannerTimer?.cancel?.(); } catch {}
    this.undoBannerTimer = null;
    this.undoBanner = null;
    cx.notify();
  }

  syncIfStale(cx) {
    if (checking()) return;
    if (this.role === "board") {
      const focusReq = shared(FOCUS_BOARD_KEY) ?? 0;
      if (focusReq !== this.lastBoardFocus) {
        this.lastBoardFocus = focusReq;
        try { this.focusBoardTimer?.cancel?.(); } catch {}
        this.focusBoardTimer =
          cx?.timer?.after?.(0, () => {
            this.focusBoardTimer = null;
            if (!this.disposed) this.boardHandle?.focus();
          }) ?? null;
      }
      const openFolderReq = shared(OPEN_FOLDER_REQ_KEY) ?? 0;
      if (openFolderReq !== this.lastOpenFolderReq) {
        this.lastOpenFolderReq = openFolderReq;
        this.openFolderSpace(cx);
      }
      const selectTaskReq = shared(SELECT_TASK_KEY);
      if (selectTaskReq?.rev && selectTaskReq.rev !== this.lastSelectTaskRev) {
        this.lastSelectTaskRev = selectTaskReq.rev;
        if (typeof selectTaskReq.taskId === "string" && selectTaskReq.taskId) {
          this.selectedTaskId = selectTaskReq.taskId;
        }
      }
      const toggleSelectReq = shared(TOGGLE_SELECT_TASK_KEY);
      if (toggleSelectReq?.rev && toggleSelectReq.rev !== this.lastToggleSelectRev) {
        this.lastToggleSelectRev = toggleSelectReq.rev;
        const tid = typeof toggleSelectReq.taskId === "string" ? toggleSelectReq.taskId : "";
        if (tid) {
          this.resetBatchDeleteConfirm();
          if (this.selectedIds.has(tid)) {
            this.selectedIds.delete(tid);
          } else {
            this.selectMode = true;
            this.selectedIds.add(tid);
            this.selectionAnchorId = tid;
            this.selectionAnchorCol = (this.store?.tasks ?? []).find((item) => item.id === tid)?.column ?? null;
          }
          this.selectedTaskId = tid;
        }
      }
    }
    const rev = shared(REV_KEY) ?? 0;
    if (rev !== this.lastRev && !this.loading) {
      this.lastRev = rev;
      this.load(cx);
    }
  }

  openFolderSpace(cx) {
    if (this.pickingFolder || checking() || this.disposed) return;
    this.pickingFolder = true;
    cx.spawn(async () => {
      try {
        const folder = await pickFolder({ prompt: tr(getLang(), "pickFolderPrompt") });
        if (folder && !this.disposed) run("space.new", { folder, machine: "" });
      } catch {
      } finally {
        this.pickingFolder = false;
      }
    });
  }

  startFolderWatch(cx) {
    if (checking() || this.disposed) return;
    cx.spawn(async (cx) => {
      const dir = normSlash(appHome());
      const dirKey = dir.toLowerCase();
      while (!this.disposed) {
        try {
          this.folderWatch = watchFolder(dir);
          const changed = await this.folderWatch;
          this.folderWatch = null;
          if (this.disposed) return;
          const paths = Array.isArray(changed) ? changed : [changed];
          const hit = paths.some((rawPath) => {
            const p = normSlash(rawPath).toLowerCase();
            return p === dirKey || p.endsWith("/kanban-tasks.json");
          });
          if (hit) await this.handleExternalChange(cx);
        } catch {
          this.folderWatch = null;
          if (this.disposed) return;
          await cx.sleep(3000);
        }
      }
    });
  }

  async handleExternalChange(cx) {
    if (this.watchingChange || this.disposed) return;
    this.watchingChange = true;
    const lang = getLang();
    try {
      await cx.sleep(120);
      if (this.disposed) return;
      const { raw, data, corrupt } = await readStore();
      if (raw === null || raw === this.lastKnownRaw) return;

      if (corrupt) {
        this.lastKnownRaw = raw;
        notify({ title: tr(lang, "errExternalCorruptTitle"), body: tr(lang, "errExternalCorruptBody"), level: "error" });
        cx.notify();
        return;
      }

      if (fingerprintText(raw) === shared(SELF_FP_KEY)) {
        const rev = shared(REV_KEY) ?? null;
        const mutation = shared(LAST_MUTATION_KEY);
        this.applyLoadedStore(data, raw, cx, {
          rev,
          meta: mutation?.rev === rev ? mutation : null,
        });
        cx.notify();
        return;
      }

      const diff = summarizeStoreDiff(this.store, data);
      const nextRev = Date.now() + Math.random();
      setShared(REV_KEY, nextRev);
      this.applyLoadedStore(data, raw, cx, { rev: nextRev, isExternal: true, diff });
      cx.notify();
    } finally {
      this.watchingChange = false;
    }
  }

  undoLastChange(cx) {
    if (this.undoing || this.undoStack.length === 0) return;
    const popped = popUndoEntry(this.undoStack);
    const entry = popped.entry;
    const beforeUndo = cloneStoreSnapshot(this.store);
    const snap = cloneStoreSnapshot(entry.snapshot);
    this.undoing = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        const updated = await mutateStore((data) => {
          data.version = 2;
          data.nextSeq = snap.nextSeq;
          data.tasks = snap.tasks;
          data.archived = snap.archived;
        }, lang, { kind: "undo" });
        if (updated !== null) {
          this.undoStack = popped.stack;
          this.redoStack = pushUndoEntry(this.redoStack, {
            snapshot: beforeUndo,
            kind: entry.kind,
            id: entry.id,
            count: entry.count,
            diff: entry.diff,
            at: Date.now(),
          });
          const rev = shared(REV_KEY) ?? this.lastRecordedRev;
          this.applyLoadedStore(updated, undefined, cx, { rev, meta: { kind: "undo" } });
          this.lastRecordedRev = rev;
          this.lastRev = rev;
          this.showUndoBanner(cx, 6_000, entry);
          notify({
            title: tr(lang, "undoDoneTitle"),
            body: tr(lang, "undoDoneBody", { action: undoActionLabel(lang, entry) }),
            level: "info",
          });
        }
      } finally {
        this.undoing = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  redoLastChange(cx) {
    if (this.undoing || this.redoStack.length === 0) return;
    const popped = popUndoEntry(this.redoStack);
    const entry = popped.entry;
    const beforeRedo = cloneStoreSnapshot(this.store);
    const snap = cloneStoreSnapshot(entry.snapshot);
    this.undoing = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        const updated = await mutateStore((data) => {
          data.version = 2;
          data.nextSeq = snap.nextSeq;
          data.tasks = snap.tasks;
          data.archived = snap.archived;
        }, lang, { kind: "redo" });
        if (updated !== null) {
          this.redoStack = popped.stack;
          this.undoStack = pushUndoEntry(this.undoStack, {
            snapshot: beforeRedo,
            kind: entry.kind,
            id: entry.id,
            count: entry.count,
            diff: entry.diff,
            at: Date.now(),
          });
          const rev = shared(REV_KEY) ?? this.lastRecordedRev;
          this.applyLoadedStore(updated, undefined, cx, { rev, meta: { kind: "redo" } });
          this.lastRecordedRev = rev;
          this.lastRev = rev;
          this.showUndoBanner(cx, 6_000);
          notify({
            title: tr(lang, "redoDoneTitle"),
            body: tr(lang, "redoDoneBody", { action: undoActionLabel(lang, entry) }),
            level: "info",
          });
        }
      } finally {
        this.undoing = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  isDockCollapsed() {
    const root = layout();
    return Boolean(findNode(root, "dock-sheet")?.hidden ?? findNode(root, "live-terminals")?.hidden);
  }

  currentWorkspaceMode() {
    if (this.isDockCollapsed()) return "board";
    return shared(WORKSPACE_MODE_KEY) === "terminal" ? "terminal" : "split";
  }

  setWorkspaceMode(mode) {
    const m = normalizeWorkspaceMode(mode);
    const dockId = findNode(layout(), "dock-sheet") ? "dock-sheet" : "live-terminals";
    setShared(WORKSPACE_MODE_KEY, m);
    if (m === "board") {
      run("layout.hide", { id: dockId });
      run("layout.resize", { id: "workspace", px: 54 });
    } else if (m === "split") {
      setShared(LAST_EXPANDED_MODE_KEY, "split");
      run("layout.show", { id: dockId });
      run("layout.resize", { id: "kanban-board", weight: 58 });
      run("layout.resize", { id: "workspace", weight: 42 });
    } else {
      setShared(LAST_EXPANDED_MODE_KEY, "terminal");
      run("layout.show", { id: dockId });
      run("layout.resize", { id: "kanban-board", weight: 28 });
      run("layout.resize", { id: "workspace", weight: 72 });
    }
  }

  activeInspectorTab() {
    if (this.isDockCollapsed()) return null;
    const root = layout();
    const inspector = findNode(root, "inspector");
    if (!inspector || inspector.hidden) return null;
    const body = findNode(root, "inspector-body");
    return body?.active === "inspector-files" ? "files" : "changes";
  }

  toggleInspector(tab) {
    if (!findNode(layout(), "inspector")) return;
    const child = tab === "files" ? "inspector-files" : "inspector-changes";
    if (this.isDockCollapsed()) {
      this.expandDock();
    } else if (this.activeInspectorTab() === tab) {
      run("layout.hide", { id: "inspector" });
      return;
    }
    run("layout.select", { stack: "inspector-body", child });
    run("layout.show", { id: "inspector" });
  }

  toggleDensity() {
    const optDensity = readLayoutOptions().card_density;
    const isCompact = resolveEffectiveDensity(shared(DENSITY_KEY), optDensity) === "compact";
    setShared(DENSITY_KEY, { density: isCompact ? "comfortable" : "compact", fromOption: optDensity });
  }

  expandDock() {
    if (this.isDockCollapsed()) {
      this.setWorkspaceMode(shared(LAST_EXPANDED_MODE_KEY) === "terminal" ? "terminal" : "split");
    }
  }

  toggleDock() {
    if (this.isDockCollapsed()) this.expandDock();
    else this.setWorkspaceMode("board");
  }

  activeQuickAddInput() {
    return this.quickAddInputs?.[getLang()] ?? this.quickAddInputs?.en ?? null;
  }

  focusQuickAdd() {
    if (!this.quickAddOpen || this.disposed) return;
    this.activeQuickAddInput()?.focus();
  }

  closeQuickAdd() {
    this.quickAddOpen = false;
    this.quickAddFocused = false;
  }

  toggleQuickAdd(cx) {
    if (this.quickAddOpen) {
      this.closeQuickAdd();
      cx.notify();
      return;
    }
    this.quickAddOpen = true;
    this.focusQuickAdd();
    cx.notify();
    if (!checking()) {
      cx.timer.after(40, () => this.focusQuickAdd());
    }
  }

  clearQuickAddDraft() {
    for (const inp of Object.values(this.quickAddInputs ?? {})) {
      try { inp.set_value(""); } catch {}
    }
  }

  notifyIfCreatedHidden(task) {
    if (!task || checking()) return;
    const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
    const activeSpaceId = spaces().find((s) => s.active)?.id ?? "";
    const priority = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
    const tag = normalizeTags([shared(TAG_KEY)])[0] ?? "";
    const query = String(shared(QUERY_KEY) ?? "");
    const filters = { scope, activeSpaceId, priority, tag, query };
    if (hasActiveFilters(filters) && !isTaskVisibleUnderFilters(task, filters)) {
      const lang = getLang();
      notify({
        title: tr(lang, "createdHiddenTitle", { id: task.id }),
        body: tr(lang, "createdHiddenBody"),
        level: "info",
      });
    }
  }

  submitQuickAdd(cx) {
    if (this.quickAddSaving || !this.quickAddOpen) return;
    const lang = getLang();
    const raw = String(this.activeQuickAddInput()?.value() ?? "");
    const parsed = parseQuickAddInput(raw);
    const title = parsed.title;
    if (!title) return;

    const scopeIsSpace = shared(SCOPE_KEY) === "space";
    const activeSpace = scopeIsSpace ? (spaces().find((s) => s.active) ?? null) : null;
    const activePrio = shared(PRIO_KEY);
    const fallbackPriority = ["high", "medium", "low"].includes(activePrio) ? activePrio : "medium";
    const priority = parsed.priority ?? fallbackPriority;
    const activeTag = normalizeTags([shared(TAG_KEY)])[0] ?? "";
    const tags = normalizeTags([...(activeTag ? [activeTag] : []), ...parsed.tags]);
    const role = this.executors.find((a) => a.installed)?.key ?? "shell";
    const boundFolder = activeSpace ? spaceFolderOf(activeSpace, panes()) : "";

    this.quickAddSaving = true;
    cx.spawn(async (cx) => {
      try {
        const meta = { kind: "create", id: "" };
        let createdTask = null;
        const updated = await mutateStore((data) => {
          const now = Date.now();
          const id = `T-${data.nextSeq}`;
          meta.id = id;
          data.nextSeq += 1;
          createdTask = {
            id,
            title,
            description: "",
            column: "todo",
            priority,
            role,
            spaceId: activeSpace ? activeSpace.id : "",
            spaceName: activeSpace ? activeSpace.name : "",
            folder: boundFolder,
            dependsOn: [],
            tags,
            tabName: "",
            runCount: 0,
            createdAt: now,
            updatedAt: now,
          };
          data.tasks.unshift(createdTask);
        }, lang, meta);
        if (updated) {
          this.clearQuickAddDraft();
          if (createdTask) {
            this.selectedTaskId = createdTask.id;
            this.notifyIfCreatedHidden(createdTask);
          }
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.quickAddSaving = false;
        this.focusQuickAdd();
      }
    });
  }

  openQuickAddEditor(cx) {
    if (this.quickAddSaving || !this.quickAddOpen) return;
    const draft = String(this.activeQuickAddInput()?.value() ?? "").trim();
    const parsed = parseQuickAddInput(draft);
    this.clearQuickAddDraft();
    this.closeQuickAdd();
    this.openEditor(null, parsed.title, null, {
      initialTags: parsed.tags,
      initialPriority: parsed.priority,
    });
    cx.notify();
  }

  clearDragState(cx = null) {
    const hadVisibleDrag = Boolean(this.dragTaskId);
    this.dragArmedId = null;
    this.dragArmedCol = null;
    this.dragStartPos = null;
    this.dragTaskId = null;
    this.dragOriginCol = null;
    this.dragOverCol = null;
    this.dragOverTaskId = null;
    if (hadVisibleDrag && cx) cx.notify();
  }

  promoteArmedDrag(e, cx) {
    if (!this.dragArmedId || this.dragTaskId) return;
    if (e.pressed_button !== "left") {
      this.clearDragState(cx);
      return;
    }
    if (!hasExceededDragDeadzone(this.dragStartPos, e.position, 5)) return;
    this.dragTaskId = this.dragArmedId;
    this.dragOriginCol = this.dragArmedCol;
    this.dragOverCol = this.dragArmedCol;
    this.dragOverTaskId = null;
    cx.notify();
  }

  openCardMenu(task, live, unmet, isChecked = false) {
    const cardWidth = 276;
    const padX = 8;
    const padTop = 2;
    const padBottom = 16;
    const cardHeight = computeCardMenuHeight({ task, live });
    openOverlay({
      mod: "kanban",
      kind: "popup",
      frame: "none",
      at: "pointer",
      width: cardWidth + padX * 2,
      height: cardHeight + padTop + padBottom,
      props: {
        role: "card-menu",
        cardWidth,
        cardHeight,
        padX,
        padTop,
        padBottom,
        task,
        live,
        unmet,
        isChecked: Boolean(isChecked),
        allTasks: this.store.tasks,
        executors: this.executors,
      },
    });
  }

  openQuickLook(task) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 560,
      height: 520,
      props: { role: "quick-look", taskId: task.id, allTasks: this.store.tasks.length > 0 ? this.store.tasks : (this.allTasks ?? []), executors: this.executors },
    });
  }

  openHandoff(task) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 460,
      height: 370,
      props: { role: "handoff", task, executors: this.executors },
    });
  }

  openArchive() {
    openOverlay({ mod: "kanban", kind: "dialog", width: 540, height: 470, props: { role: "archive" } });
  }

  openEditor(task = null, initialTitle = "", allTasks = null, extra = null) {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 540,
      height: task ? 664 : 636,
      props: {
        role: "editor",
        task,
        initialTitle,
        initialTags: Array.isArray(extra?.initialTags) ? extra.initialTags : [],
        initialPriority: typeof extra?.initialPriority === "string" ? extra.initialPriority : "",
        allTasks: Array.isArray(allTasks) ? allTasks : this.store.tasks,
        executors: this.executors,
      },
    });
  }

  openAiPlanner(initialMode = "plan") {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 540,
      height: 470,
      props: { role: "ai-planner", initialMode, executors: this.executors, taskCount: this.store.tasks.length },
    });
  }

  openShortcutsOverlay() {
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 460,
      height: 684,
      props: { role: "shortcuts" },
    });
  }

  selectAiExecutor(key, cx) {
    this.aiExecutor = key;
    this.aiError = "";
    if (!checking() && key) setShared(AI_AGENT_KEY, key);
    cx?.notify?.();
  }

  launchAiPlanner(cx) {
    if (this.aiLaunching) return;
    const lang = getLang();
    const mode = normalizeAiPlanMode(this.aiMode);
    const instruction = String(this.aiText ?? "").trim();
    const installedAgents = this.executors.filter((a) => a.installed && a.key !== "shell");
    const agent = installedAgents.find((a) => a.key === this.aiExecutor) ?? null;

    if (mode === "plan" && !instruction) {
      this.aiError = tr(lang, "aiErrEmptyInstruction");
      cx.notify();
      return;
    }
    if (!agent || !Array.isArray(agent.run) || agent.run.length === 0) {
      this.aiError = tr(lang, "aiErrNoAgent");
      cx.notify();
      return;
    }

    if (!checking()) setShared(AI_AGENT_KEY, agent.key);

    const allSpaces = spaces();
    const activeSpace = allSpaces.find((s) => s.active) ?? null;
    const localSpace =
      activeSpace && !activeSpace.machine ? activeSpace : (allSpaces.find((s) => !s.machine) ?? null);
    const folder = spaceFolderOf(localSpace, panes());
    const prompt = buildAiPlannerPrompt({
      mode,
      instruction,
      storeFilePath: storePath(),
      activeSpace: localSpace ? { id: localSpace.id, name: localSpace.name, folder } : null,
      executors: installedAgents,
      taskCount: props()?.taskCount ?? 0,
    });

    this.aiLaunching = true;
    this.skipBoardRefocusOnClose = true;
    this.expandDock();
    const extra = { argv: agent.run, task: prompt, ...(folder ? { folder } : {}) };
    if (localSpace) {
      run("tab.new", { name: tr(lang, "aiTabName"), space: localSpace.id, ...extra });
    } else {
      run("space.new", { tab: tr(lang, "aiTabName"), ...extra });
    }
    closeOverlay(props()?.overlay);
  }

  toggleSpacePicker(bounds = null, macInset = null, zoom = null) {
    const openId = shared(SPACE_PICKER_OPEN_KEY);
    if (openId) {
      if (typeof openId === "string" && openId !== "open") closeOverlay(openId);
      if (!checking()) {
        setShared(SPACE_PICKER_OPEN_KEY, null);
        setShared(SPACE_PICKER_CLOSED_AT_KEY, Date.now());
      }
      return;
    }
    const closedAt = Number(shared(SPACE_PICKER_CLOSED_AT_KEY) ?? 0);
    if (bounds && closedAt > 0 && Date.now() - closedAt < 180) return;

    const safeZoom = typeof zoom === "number" && Number.isFinite(zoom) && zoom > 0 ? zoom : (Number(settings()?.zoom) || 1);
    const safeInset = typeof macInset === "number" && Number.isFinite(macInset) ? macInset : headerMacInset(safeZoom);
    const cached = shared(SPACE_TRIGGER_BOUNDS_KEY);
    const cachedMatchesZoom =
      cached &&
      typeof cached === "object" &&
      Math.abs((Number(cached.zoom) || 0) - safeZoom) < 0.001 &&
      Math.abs((Number(cached.macInset) || 14) - safeInset) < 0.001;
    const effectiveBounds = bounds ?? (cachedMatchesZoom ? cached : null);
    if (bounds && !checking()) {
      setShared(SPACE_TRIGGER_BOUNDS_KEY, {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        zoom: safeZoom,
        macInset: safeInset,
      });
    }

    const spec = computeSpacePickerLayout({
      spaceCount: spaces().length,
      bounds: effectiveBounds,
      macInset: safeInset,
      zoom: safeZoom,
    });
    const id = openOverlay({
      mod: "kanban",
      kind: "popup",
      frame: "none",
      at: spec.at,
      width: spec.overlayWidth,
      height: spec.overlayHeight,
      props: {
        role: "space-picker",
        cardWidth: spec.cardWidth,
        cardHeight: spec.cardHeight,
        padLeft: spec.padLeft,
        padRight: spec.padRight,
        padTop: spec.padTop,
        padBottom: spec.padBottom,
        spaceTaskCounts: countOpenTasksBySpace(this.store?.tasks ?? []),
      },
    });
    if (!checking()) setShared(SPACE_PICKER_OPEN_KEY, id || "open");
  }

  activateSpaceEntry(entry, overlayId, lang) {
    if (entry?.kind === "open_folder" || entry?.kind === "new_space") {
      this.skipBoardRefocusOnClose = true;
    }
    closeOverlay(overlayId);
    if (!entry) return;
    if (entry.kind === "space") {
      run("space.select", { id: entry.space.id });
    } else if (entry.kind === "open_folder") {
      if (!checking()) setShared(OPEN_FOLDER_REQ_KEY, Date.now() + Math.random());
    } else if (entry.kind === "new_space") {
      run("space.new");
    }
  }

  openNewMenu(bounds = null) {
    const at = computeDockMenuAnchor(bounds, { zoom: Number(settings()?.zoom) || 1 });
    openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512, ...(at ? { at } : {}) });
  }

  moveTask(cx, taskId, targetCol, beforeTaskId = null, overlayId = null) {
    if (overlayId) {
      if (this.menuBusy) return;
      this.menuBusy = true;
    }
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let blocked = [];
        const updated = await mutateStore((data) => {
          const res = moveOrReorderTask(data, taskId, targetCol, beforeTaskId);
          blocked = res.blocked;
          return res.changed;
        }, lang, { kind: "move", id: taskId });
        if (blocked.length > 0) {
          notify({
            title: tr(lang, "warnBlockedTitle", { id: taskId }),
            body: tr(lang, "warnBlockedBody", { deps: blocked.join(", ") }),
            level: "warning",
          });
        }
        if (updated) {
          this.applyLoadedStore(updated, undefined, cx, {
            rev: shared(REV_KEY) ?? null,
            meta: { kind: "move", id: taskId },
          });
          if (!this.disposed) cx.notify();
        }
        if (overlayId && !this.disposed) {
          if (updated || blocked.length > 0) closeOverlay(overlayId);
          else if (updated === null) cx.notify();
        }
      } finally {
        if (overlayId) this.menuBusy = false;
      }
    });
  }

  stepTask(cx, task, delta) {
    const idx = COLUMNS.findIndex((c) => c.key === task.column);
    const next = COLUMNS[idx + delta];
    if (next) this.moveTask(cx, task.id, next.key);
  }

  resetBatchDeleteConfirm() {
    try { this.confirmBatchDeleteTimer?.cancel?.(); } catch {}
    this.confirmBatchDeleteTimer = null;
    this.confirmBatchDelete = false;
  }

  activeBatchTagInput() {
    return this.batchTagInputs?.[getLang()] ?? this.batchTagInputs?.en ?? null;
  }

  clearBatchTagDraft() {
    for (const inp of Object.values(this.batchTagInputs ?? {})) {
      try { inp.set_value(""); } catch {}
    }
  }

  openBatchTagMode(cx) {
    if (this.selectedIds.size === 0) return;
    this.resetBatchDeleteConfirm();
    this.batchTagOpen = true;
    cx?.notify?.();
    if (!checking()) {
      try { this.batchTagFocusTimer?.cancel?.(); } catch {}
      this.batchTagFocusTimer = cx?.timer?.after?.(24, () => {
        this.batchTagFocusTimer = null;
        if (!this.disposed && this.batchTagOpen) this.activeBatchTagInput()?.focus();
      }) ?? null;
    }
  }

  closeBatchTagMode(cx = null, refocusBoard = false) {
    try { this.batchTagFocusTimer?.cancel?.(); } catch {}
    this.batchTagFocusTimer = null;
    this.batchTagOpen = false;
    this.batchTagFocused = false;
    if (refocusBoard && !this.disposed) this.boardHandle?.focus();
    if (cx && !this.disposed) cx.notify();
  }

  submitBatchTagInput(cx) {
    const raw = String(this.activeBatchTagInput()?.value() ?? "").trim();
    const clean = normalizeTags([raw])[0] ?? "";
    if (!clean || this.selectedIds.size === 0) return;
    this.batchAddTagSelected(cx, clean, true);
  }

  clearMultiSelection(cx = null) {
    this.selectedIds?.clear?.();
    this.selectMode = false;
    this.selectionAnchorId = null;
    this.selectionAnchorCol = null;
    this.resetBatchDeleteConfirm();
    this.closeBatchTagMode(null, false);
    this.clearBatchTagDraft();
    if (cx && !this.disposed) cx.notify();
  }

  toggleColumnSelection(cx, colCards) {
    const list = Array.isArray(colCards) ? colCards : [];
    if (list.length === 0) return;
    this.resetBatchDeleteConfirm();
    const selState = computeColumnSelectionState(list, this.selectedIds);
    if (selState.state === "all") {
      for (const task of list) this.selectedIds.delete(task.id);
    } else {
      this.selectMode = true;
      for (const task of list) this.selectedIds.add(task.id);
      this.selectionAnchorId = list[0].id;
      this.selectionAnchorCol = list[0].column;
    }
    cx?.notify?.();
  }

  toggleSelectMode(cx, seedTask = null) {
    if (seedTask) {
      this.resetBatchDeleteConfirm();
      this.selectMode = true;
      this.selectedIds.add(seedTask.id);
      this.selectionAnchorId = seedTask.id;
      this.selectionAnchorCol = seedTask.column;
      this.selectedTaskId = seedTask.id;
      cx?.notify?.();
      return;
    }
    if (this.selectMode || this.selectedIds.size > 0) {
      this.clearMultiSelection(cx);
      return;
    }
    this.selectMode = true;
    const focusedTask = this.selectedTaskId ? (this.store.tasks ?? []).find((t) => t.id === this.selectedTaskId) : null;
    if (focusedTask) {
      this.selectedIds.add(focusedTask.id);
      this.selectionAnchorId = focusedTask.id;
      this.selectionAnchorCol = focusedTask.column;
    }
    cx?.notify?.();
  }

  toggleCardSelection(cx, task, colVisibleCards = [], shift = false) {
    if (!task) return;
    this.resetBatchDeleteConfirm();
    if (shift && this.selectionAnchorId && this.selectionAnchorCol === task.column && colVisibleCards.length > 0) {
      const rangeIds = computeRangeSelection(colVisibleCards, this.selectionAnchorId, task.id);
      for (const id of rangeIds) this.selectedIds.add(id);
      this.selectedTaskId = task.id;
      if (this.selectedIds.size > 0) this.selectMode = true;
      cx?.notify?.();
      return;
    }
    if (this.selectedIds.has(task.id)) this.selectedIds.delete(task.id);
    else this.selectedIds.add(task.id);
    this.selectionAnchorId = task.id;
    this.selectionAnchorCol = task.column;
    this.selectedTaskId = task.id;
    if (this.selectedIds.size > 0) this.selectMode = true;
    cx?.notify?.();
  }

  selectAllVisible(cx, visibleTasks) {
    const visibleIds = (Array.isArray(visibleTasks) ? visibleTasks : []).map((task) => task.id);
    if (visibleIds.length === 0) return;
    this.resetBatchDeleteConfirm();
    const allAlreadySelected = visibleIds.every((id) => this.selectedIds.has(id));
    if (allAlreadySelected) {
      this.selectedIds.clear();
    } else {
      this.selectMode = true;
      for (const id of visibleIds) this.selectedIds.add(id);
    }
    cx?.notify?.();
  }

  sortColumnPriority(cx, colKey) {
    if (this.sortBusy || isColumnSortedByPriority(this.store.tasks, colKey)) return;
    this.sortBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        const meta = { kind: "sort_priority", count: 0 };
        let changed = false;
        const updated = await mutateStore((data) => {
          const res = sortColumnByPriority(data, colKey);
          meta.count = res.count;
          changed = res.changed;
          return res.changed;
        }, lang, meta);
        if (updated && changed) {
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.sortBusy = false;
      }
    });
  }

  applyPostMoveSelection(result) {
    const nextIds = resolveBatchSelectionAfterMove(this.selectedIds, result);
    if (nextIds.length === 0) {
      this.clearMultiSelection();
      return;
    }
    this.selectedIds = new Set(nextIds);
    this.selectMode = true;
    if (!this.selectedIds.has(this.selectionAnchorId)) {
      this.selectionAnchorId = nextIds[0] ?? null;
      this.selectionAnchorCol = null;
    }
    this.resetBatchDeleteConfirm();
  }

  batchMoveSelected(cx, targetCol) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    this.resetBatchDeleteConfirm();
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { movedIds: [], blockedIds: [], skippedIds: [], changed: false };
        const meta = { kind: "batch_move", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchMoveTasks(data, ids, targetCol);
          meta.count = result.movedIds.length;
          return result.changed;
        }, lang, meta);
        if (result.blockedIds.length > 0) {
          notify({
            title: tr(lang, "batchBlockedTitle"),
            body: trCount(lang, result.blockedIds.length, "batchBlockedBodyOne", "batchBlockedBody", {
              count: result.blockedIds.length,
              ids: result.blockedIds.join(", "),
            }),
            level: "warning",
          });
        }
        if (updated && result.changed) {
          this.applyPostMoveSelection(result);
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        } else {
          if (result.blockedIds.length > 0) this.applyPostMoveSelection(result);
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  batchStepSelected(cx, delta) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    this.resetBatchDeleteConfirm();
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { movedIds: [], blockedIds: [], boundaryIds: [], changed: false };
        const meta = { kind: "batch_move", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchStepTasks(data, ids, delta);
          meta.count = result.movedIds.length;
          return result.changed;
        }, lang, meta);
        if (result.blockedIds.length > 0) {
          notify({
            title: tr(lang, "batchBlockedTitle"),
            body: trCount(lang, result.blockedIds.length, "batchBlockedBodyOne", "batchBlockedBody", {
              count: result.blockedIds.length,
              ids: result.blockedIds.join(", "),
            }),
            level: "warning",
          });
        }
        if (updated && result.changed) {
          this.applyPostMoveSelection(result);
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        } else {
          if (result.blockedIds.length > 0) this.applyPostMoveSelection(result);
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  batchSetPrioritySelected(cx, priority) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    this.resetBatchDeleteConfirm();
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { updatedIds: [], skippedIds: [], changed: false };
        const meta = { kind: "batch_priority", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchSetPriority(data, ids, priority);
          meta.count = result.updatedIds.length;
          return result.changed;
        }, lang, meta);
        if (updated && result.changed) {
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  batchAddTagSelected(cx, rawTag, clearDraft = false) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    const clean = normalizeTags([rawTag])[0] ?? "";
    if (!clean) return;
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    this.resetBatchDeleteConfirm();
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { updatedIds: [], skippedIds: [], limitIds: [], tag: clean, changed: false };
        const meta = { kind: "batch_tag", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchAddTag(data, ids, clean);
          meta.count = result.updatedIds.length;
          return result.changed;
        }, lang, meta);
        if (result.limitIds.length > 0) {
          notify({
            title: tr(lang, "batchTagLimitTitle"),
            body: trCount(lang, result.limitIds.length, "batchTagLimitBodyOne", "batchTagLimitBody", {
              count: result.limitIds.length,
              ids: result.limitIds.join(", "),
            }),
            level: "warning",
          });
        }
        if (updated && result.changed) {
          if (clearDraft) this.clearBatchTagDraft();
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        } else {
          if (updated && clearDraft) this.clearBatchTagDraft();
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  batchRemoveTagSelected(cx, rawTag) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    const clean = normalizeTags([rawTag])[0] ?? "";
    if (!clean) return;
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    this.resetBatchDeleteConfirm();
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { updatedIds: [], skippedIds: [], tag: clean, changed: false };
        const meta = { kind: "batch_untag", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchRemoveTag(data, ids, clean);
          meta.count = result.updatedIds.length;
          return result.changed;
        }, lang, meta);
        if (updated && result.changed) {
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          if (!this.disposed) cx.notify();
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  batchArchiveSelected(cx) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    this.resetBatchDeleteConfirm();
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { archivedTasks: [], count: 0, changed: false };
        const meta = { kind: "batch_archive", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchArchiveTasks(data, ids);
          meta.count = result.count;
          return result.changed;
        }, lang, meta);
        if (updated && result.changed) {
          this.clearMultiSelection();
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          for (const task of result.archivedTasks) {
            try { closeLinkedTerminal(task); } catch {}
          }
          notify({
            title: tr(lang, "batchArchivedTitle"),
            body: trCount(lang, result.count, "batchArchivedBodyOne", "batchArchivedBody", { count: result.count }),
            level: "info",
          });
          if (!this.disposed) cx.notify();
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  batchDeleteSelected(cx) {
    if (this.batchBusy || this.selectedIds.size === 0) return;
    if (!this.confirmBatchDelete) {
      this.confirmBatchDelete = true;
      cx.notify();
      try { this.confirmBatchDeleteTimer?.cancel?.(); } catch {}
      this.confirmBatchDeleteTimer = cx.timer.after(3500, (cx) => {
        this.confirmBatchDeleteTimer = null;
        if (!this.disposed && this.confirmBatchDelete) {
          this.confirmBatchDelete = false;
          cx.notify();
        }
      });
      return;
    }
    this.resetBatchDeleteConfirm();
    const ids = [...this.selectedIds];
    this.batchBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let result = { removedTasks: [], count: 0, changed: false };
        const meta = { kind: "batch_delete", count: 0 };
        const updated = await mutateStore((data) => {
          result = batchDeleteTasks(data, ids);
          meta.count = result.count;
          return result.changed;
        }, lang, meta);
        if (updated && result.changed) {
          this.clearMultiSelection();
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          for (const task of result.removedTasks) {
            try { closeLinkedTerminal(task); } catch {}
          }
          notify({
            title: tr(lang, "batchDeletedTitle"),
            body: trCount(lang, result.count, "batchDeletedBodyOne", "batchDeletedBody", { count: result.count }),
            level: "info",
          });
          if (!this.disposed) cx.notify();
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        this.batchBusy = false;
      }
    });
  }

  archiveDone(cx) {
    if (this.archiveDoneBusy) return;
    const lang = getLang();
    if (!this.confirmArchive) {
      this.confirmArchive = true;
      cx.notify();
      try { this.confirmArchiveTimer?.cancel?.(); } catch {}
      this.confirmArchiveTimer = cx.timer.after(3500, (cx) => {
        this.confirmArchiveTimer = null;
        if (!this.disposed && this.confirmArchive) {
          this.confirmArchive = false;
          cx.notify();
        }
      });
      return;
    }
    try { this.confirmArchiveTimer?.cancel?.(); } catch {}
    this.confirmArchiveTimer = null;
    this.confirmArchive = false;
    this.archiveDoneBusy = true;
    cx.spawn(async (cx) => {
      try {
        let count = 0;
        let archivedTasks = [];
        const meta = { kind: "archive", count: 0 };
        const updated = await mutateStore((data) => {
          archivedTasks = data.tasks.filter((t) => t.column === "done");
          count = archiveDoneTasks(data);
          meta.count = count;
          return count > 0;
        }, lang, meta);
        if (updated && count > 0) {
          for (const t of archivedTasks) closeLinkedTerminal(t);
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          notify({
            title: tr(lang, "archivedNoticeTitle"),
            body: trCount(lang, count, "archivedNoticeBodyOne", "archivedNoticeBody", { count }),
            level: "info",
          });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.archiveDoneBusy = false;
      }
    });
  }

  restoreArchiveTask(cx, taskId) {
    if (this.archiveBusy) return;
    this.archiveBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let restored = null;
        const updated = await mutateStore((data) => {
          restored = restoreArchivedTask(data, taskId);
          return Boolean(restored);
        }, lang, { kind: "restore", id: taskId });
        if (updated && restored) {
          if (!checking()) setShared(SELECT_TASK_KEY, { rev: Date.now() + Math.random(), taskId: restored.id });
          this.applyLoadedStore(updated, undefined, cx, {
            rev: shared(REV_KEY) ?? null,
            meta: { kind: "restore", id: taskId },
          });
          notify({ title: tr(lang, "archiveRestored", { id: taskId }), level: "info" });
        }
      } finally {
        this.archiveBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  deleteArchiveTask(cx, taskId) {
    if (this.archiveBusy) return;
    this.archiveBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let removed = false;
        const updated = await mutateStore((data) => {
          removed = removeArchivedTask(data, taskId);
          return removed;
        }, lang, { kind: "archive_delete", id: taskId });
        if (updated && removed) {
          this.applyLoadedStore(updated, undefined, cx, {
            rev: shared(REV_KEY) ?? null,
            meta: { kind: "archive_delete", id: taskId },
          });
          notify({ title: tr(lang, "archiveDeleted", { id: taskId }), level: "info" });
        }
      } finally {
        this.archiveBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  clearArchive(cx) {
    if (this.archiveBusy) return;
    if (!this.confirmClearArchive) {
      this.confirmClearArchive = true;
      cx.notify();
      try { this.confirmClearArchiveTimer?.cancel?.(); } catch {}
      this.confirmClearArchiveTimer = cx.timer.after(3500, (cx) => {
        this.confirmClearArchiveTimer = null;
        if (!this.disposed && this.confirmClearArchive) {
          this.confirmClearArchive = false;
          cx.notify();
        }
      });
      return;
    }
    try { this.confirmClearArchiveTimer?.cancel?.(); } catch {}
    this.confirmClearArchiveTimer = null;
    this.archiveBusy = true;
    this.confirmClearArchive = false;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        const meta = { kind: "archive_clear", count: 0 };
        const updated = await mutateStore((data) => {
          if (data.archived.length === 0) return false;
          meta.count = data.archived.length;
          data.archived = [];
        }, lang, meta);
        if (updated) {
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          notify({ title: tr(lang, "archiveCleared"), level: "info" });
        }
      } finally {
        this.archiveBusy = false;
        if (!this.disposed) cx.notify();
      }
    });
  }

  dismissWelcome(cx) {
    if (!checking()) setShared(WELCOME_SEEN_KEY, true);
    cx?.notify?.();
  }

  seedStarterTasks(cx) {
    if (this.starterBusy) return;
    this.starterBusy = true;
    const lang = getLang();
    const activeSpace = spaces().find((s) => s.active) ?? null;
    const boundFolder = activeSpace ? spaceFolderOf(activeSpace, panes()) : "";
    if (!checking()) setShared(WELCOME_SEEN_KEY, true);
    this.starterStripDismissed = false;
    cx.spawn(async (cx) => {
      try {
        let seeded = false;
        const updated = await mutateStore((data) => {
          if (data.tasks.length > 0 || data.archived.length > 0) return false;
          const starter = buildStarterTasks({ lang, space: activeSpace, folder: boundFolder, executors: this.executors });
          data.tasks.push(...starter);
          data.nextSeq = Math.max(data.nextSeq, 5);
          seeded = true;
        }, lang, { kind: "starter", count: 4 });
        if (updated && seeded) {
          this.applyLoadedStore(updated, undefined, cx, {
            rev: shared(REV_KEY) ?? null,
            meta: { kind: "starter", count: 4 },
          });
          notify({ title: tr(lang, "starterNotice"), level: "info" });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.starterBusy = false;
      }
    });
  }

  clearStarterSamples(cx) {
    if (this.starterBusy) return;
    this.starterBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let removed = [];
        const meta = { kind: "clear_starter", count: 0 };
        const updated = await mutateStore((data) => {
          const res = clearStarterTasks(data);
          removed = res.removed;
          meta.count = res.count;
          return res.count > 0;
        }, lang, meta);
        if (updated && removed.length > 0) {
          for (const task of removed) closeLinkedTerminal(task);
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          notify({ title: trCount(lang, removed.length, "starterClearedNoticeOne", "starterClearedNotice", { count: removed.length }), level: "info" });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.starterBusy = false;
      }
    });
  }

  resolveArgvForTask(task, machine) {
    if (!task.role || task.role === "shell") return { ok: true, argv: null, name: tr(getLang(), "shellName") };
    const list = this.executors.length > 0 ? this.executors : cachedExecutors(machine);
    const hit = list.find((a) => a.key === task.role);
    if (hit && hit.installed && Array.isArray(hit.run) && hit.run.length > 0) {
      return { ok: true, argv: hit.run, name: hit.name };
    }
    return { ok: false, argv: null, name: executorLabel(task.role, list, getLang()) };
  }

  runOrFocusTask(cx, task, live, unmetDeps, overlayId = null) {
    const lang = getLang();
    if (live) {
      this.expandDock();
      if (live.kind === "agent" && live.address) {
        run("agent.focus", { terminal: live.address });
      } else {
        run("space.select", { id: live.spaceId });
        run("tab.select", { id: live.tabId });
      }
      if (overlayId) {
        this.skipBoardRefocusOnClose = true;
        closeOverlay(overlayId);
      }
      return;
    }

    if (unmetDeps.length > 0) {
      notify({
        title: tr(lang, "warnBlockedTitle", { id: task.id }),
        body: tr(lang, "warnBlockedBody", { deps: unmetDeps.join(", ") }),
        level: "warning",
      });
      if (overlayId) closeOverlay(overlayId);
      return;
    }

    if (this.runBusy || (overlayId && this.menuBusy)) return;
    this.runBusy = true;
    if (overlayId) this.menuBusy = true;

    cx.spawn(async (cx) => {
      try {
        const allSpaces = spaces();
        const allPanes = panes();
        const targetSpace =
          (task.spaceId ? allSpaces.find((s) => s.id === task.spaceId) : null) ||
          allSpaces.find((s) => s.active) ||
          allSpaces[0] ||
          null;

        const machine = targetSpace?.machine ?? null;
        if (this.executors.length === 0) {
          try {
            const fresh = await knownAgents({ on: machine });
            if (Array.isArray(fresh)) this.executors = fresh;
          } catch {}
        }

        const resolved = this.resolveArgvForTask(task, machine);
        if (!resolved.ok) {
          notify({
            title: tr(lang, "warnMissingAgentTitle"),
            body: tr(lang, "warnMissingAgentBody", { name: resolved.name }),
            level: "warning",
          });
          return;
        }

        let chosenFolder = targetSpace ? spaceFolderOf(targetSpace, allPanes) : task.folder;
        if (!targetSpace && !chosenFolder) {
          let picked = null;
          try {
            picked = await pickFolder({ prompt: tr(lang, "pickTaskFolderPrompt", { id: task.id }) });
          } catch {
            return;
          }
          if (!picked) return;
          chosenFolder = picked;
        }

        let launched = false;
        let blockedDeps = [];
        let missingAgentName = "";
        let launchTabName = "";
        let launchPrompt = "";
        let launchArgv = resolved.argv;

        const updated = await mutateStore((data) => {
          const item = data.tasks.find((t) => t.id === task.id);
          if (!item || item.column === "done") return false;
          const byIdFromData = new Map(data.tasks.map((t) => [t.id, t]));
          const freshUnmet = unmetDepsOf(item, byIdFromData);
          if (freshUnmet.length > 0) {
            blockedDeps = freshUnmet;
            return false;
          }
          const freshResolved = this.resolveArgvForTask(item, machine);
          if (!freshResolved.ok) {
            missingAgentName = freshResolved.name;
            return false;
          }
          launchArgv = freshResolved.argv;
          launchTabName = buildTabName(item);
          const desc = (item.description ?? "").trim();
          launchPrompt = launchArgv && desc ? `${item.id}: ${item.title}\n\n${desc}` : "";
          const nextCol =
            item.column === "todo"
              ? isReviewExecutor(item.role, this.executors)
                ? "in_review"
                : "in_progress"
              : item.column;
          item.tabName = launchTabName;
          item.column = nextCol;
          item.runCount = (item.runCount ?? 0) + 1;
          if (targetSpace) {
            item.spaceId = targetSpace.id;
            item.spaceName = targetSpace.name;
          }
          if (chosenFolder) item.folder = chosenFolder;
          item.updatedAt = Date.now();
          launched = true;
        }, lang, { kind: "run", id: task.id });

        if (blockedDeps.length > 0) {
          notify({
            title: tr(lang, "warnBlockedTitle", { id: task.id }),
            body: tr(lang, "warnBlockedBody", { deps: blockedDeps.join(", ") }),
            level: "warning",
          });
          if (overlayId && !this.disposed) closeOverlay(overlayId);
          return;
        }
        if (missingAgentName) {
          notify({
            title: tr(lang, "warnMissingAgentTitle"),
            body: tr(lang, "warnMissingAgentBody", { name: missingAgentName }),
            level: "warning",
          });
          if (overlayId && !this.disposed) closeOverlay(overlayId);
          return;
        }
        if (updated && launched) {
          this.expandDock();
          if (targetSpace) {
            const args = { name: launchTabName, space: targetSpace.id };
            if (launchArgv) args.argv = launchArgv;
            if (chosenFolder) args.folder = chosenFolder;
            if (launchPrompt) args.task = launchPrompt;
            run("tab.new", args);
          } else {
            const args = { folder: chosenFolder, tab: launchTabName, machine: "" };
            if (launchArgv) args.argv = launchArgv;
            if (launchPrompt) args.task = launchPrompt;
            run("space.new", args);
          }
          this.applyLoadedStore(updated, undefined, cx, {
            rev: shared(REV_KEY) ?? null,
            meta: { kind: "run", id: task.id },
          });
          if (!this.disposed) cx.notify();
          if (overlayId && !this.disposed) {
            this.skipBoardRefocusOnClose = true;
            closeOverlay(overlayId);
          }
        } else if (overlayId && !this.disposed) {
          if (updated) closeOverlay(overlayId);
          else cx.notify();
        }
      } finally {
        this.runBusy = false;
        if (overlayId) this.menuBusy = false;
      }
    });
  }

  startHandoff(cx) {
    if (this.handoffBusy) return;
    const task = this.handoffTask;
    const lang = getLang();
    const reviewer = this.executors.find(
      (agent) => agent.key === this.handoffRole && agent.installed && agent.key !== "shell" && Array.isArray(agent.run),
    );
    if (!task || !reviewer) {
      notify({ title: tr(lang, "handoffNoReviewer"), level: "warning" });
      cx.notify();
      return;
    }
    const targetSpace = spaces().find((space) => space.id === task.spaceId) ?? spaces().find((space) => space.active);
    if (!targetSpace) {
      notify({ title: tr(lang, "noSpace"), level: "warning" });
      return;
    }
    const targetFolder = spaceFolderOf(targetSpace, panes()) || task.folder || "";
    const reviewTab = buildReviewTabName(task);
    const reviewPrompt = buildReviewerPrompt(task, this.handoffNote);
    const overlayId = props()?.overlay;
    this.handoffBusy = true;
    cx.spawn(async (cx) => {
      try {
        let handedOff = false;
        const updated = await mutateStore((data) => {
          const item = data.tasks.find((candidate) => candidate.id === task.id);
          if (!item) return false;
          handedOff = true;
          item.column = "in_review";
          item.role = reviewer.key;
          item.tabName = reviewTab;
          item.runCount = (item.runCount ?? 0) + 1;
          item.updatedAt = Date.now();
        }, lang, { kind: "handoff", id: task.id });
        if (!updated || !handedOff) {
          if (!this.disposed) cx.notify();
          return;
        }
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "handoff", id: task.id },
        });
        this.expandDock();
        if (this.handoffOpenChanges && findNode(layout(), "inspector")) {
          run("layout.select", { stack: "inspector-body", child: "inspector-changes" });
          run("layout.show", { id: "inspector" });
        }
        run("tab.new", {
          name: reviewTab,
          space: targetSpace.id,
          ...(targetFolder ? { folder: targetFolder } : {}),
          argv: reviewer.run,
          task: reviewPrompt,
          focus: true,
        });
        notify({ title: tr(lang, "handoffStarted", { id: task.id, name: reviewer.name ?? reviewer.key }), level: "info" });
        if (overlayId && !this.disposed) {
          this.skipBoardRefocusOnClose = true;
          closeOverlay(overlayId);
        }
      } finally {
        this.handoffBusy = false;
      }
    });
  }

  launchInWorktree(cx, task, overlayId = null) {
    if (this.worktreeBusy) return;
    const lang = getLang();
    const targetSpace = spaces().find((space) => space.id === task.spaceId) ?? spaces().find((space) => space.active);
    if (!targetSpace) {
      notify({ title: tr(lang, "worktreeNoSpace"), level: "warning" });
      if (overlayId) closeOverlay(overlayId);
      return;
    }
    const branch = buildWorktreeBranchName(task);
    const tabName = buildTabName(task);
    const agent = this.executors.find((candidate) => candidate.key === task.role && candidate.installed && Array.isArray(candidate.run));
    if (task.description?.trim()) {
      cx.write_to_clipboard(task.description);
      notify({ title: tr(lang, "worktreePromptCopied"), level: "info" });
    }
    this.worktreeBusy = true;
    cx.spawn(async (cx) => {
      try {
        let linked = false;
        const updated = await mutateStore((data) => {
          const item = data.tasks.find((candidate) => candidate.id === task.id);
          if (!item) return false;
          linked = true;
          item.tabName = tabName;
          item.updatedAt = Date.now();
        }, lang, { kind: "worktree", id: task.id });
        if (!updated || !linked) return;
        this.applyLoadedStore(updated, undefined, cx, {
          rev: shared(REV_KEY) ?? null,
          meta: { kind: "worktree", id: task.id },
        });
        if (overlayId && !this.disposed) {
          this.skipBoardRefocusOnClose = true;
          closeOverlay(overlayId);
        }
        openOverlay({
          mod: "worktree",
          kind: "dialog",
          props: {
            space: targetSpace.id,
            action: "new",
            branch,
            tab: tabName,
            ...(agent ? { argv: agent.run } : {}),
          },
        });
      } finally {
        this.worktreeBusy = false;
      }
    });
  }

  saveEditor(cx) {
    if (this.saving) return;
    const lang = getLang();
    const title = this.titleText.replace(/\s+/g, " ").trim();
    if (!title) {
      this.error = tr(lang, "errEmptyTitle");
      cx.notify();
      return;
    }
    this.saving = true;
    this.error = "";
    cx.notify();

    const allSpaces = spaces();
    const allPanes = panes();
    const chosenSpace = this.spaceIdValue ? allSpaces.find((s) => s.id === this.spaceIdValue) : null;
    const spaceId = chosenSpace ? chosenSpace.id : "";
    const spaceName = chosenSpace ? chosenSpace.name : "";
    const folder = chosenSpace ? spaceFolderOf(chosenSpace, allPanes) : "";
    const tags = parseTagsInput(this.tagsText);
    const overlayId = props()?.overlay;

    cx.spawn(async (cx) => {
      try {
        const meta = {
          kind: this.editingId ? (this.unlinkRequested ? "unlink" : "edit") : "create",
          id: this.editingId ?? "",
        };
        let saved = false;
        let blockedDeps = [];
        let createdTask = null;
        const updated = await mutateStore((data) => {
          const now = Date.now();
          if (this.editingId) {
            const item = data.tasks.find((t) => t.id === this.editingId);
            if (!item) return false;
            const validDeps = this.dependsOn.filter(
              (d) => d !== item.id && data.tasks.some((x) => x.id === d) && !wouldCycle(data.tasks, item.id, d),
            );
            if (this.colValue === "in_progress") {
              const byId = new Map(data.tasks.map((x) => [x.id, x]));
              const unmet = unmetDepsOf({ dependsOn: validDeps }, byId);
              if (unmet.length > 0) {
                blockedDeps = unmet;
                return false;
              }
            }
            const prevSpaceId = item.spaceId;
            item.title = title;
            item.description = this.descText.trim();
            item.column = this.colValue;
            item.priority = this.prioValue;
            item.role = this.roleValue || "shell";
            item.spaceId = spaceId;
            item.spaceName = spaceName;
            if (chosenSpace) {
              item.folder = folder || (prevSpaceId === spaceId ? item.folder : "");
            } else if (prevSpaceId) {
              item.folder = "";
            }
            item.dependsOn = validDeps;
            item.tags = tags;
            if (this.unlinkRequested) item.tabName = "";
            delete item.starter;
            item.updatedAt = now;
            saved = true;
          } else {
            const id = `T-${data.nextSeq}`;
            meta.id = id;
            data.nextSeq += 1;
            const validDeps = this.dependsOn.filter((d) => data.tasks.some((x) => x.id === d));
            createdTask = {
              id,
              title,
              description: this.descText.trim(),
              column: "todo",
              priority: this.prioValue,
              role: this.roleValue || "shell",
              spaceId,
              spaceName,
              folder,
              dependsOn: validDeps,
              tags,
              tabName: "",
              runCount: 0,
              createdAt: now,
              updatedAt: now,
            };
            data.tasks.unshift(createdTask);
            saved = true;
          }
        }, lang, meta);
        if (blockedDeps.length > 0) {
          this.error = tr(lang, "warnBlockedBody", { deps: blockedDeps.join(", ") });
          if (!this.disposed) cx.notify();
        } else if (updated && saved && overlayId && !this.disposed) {
          if (createdTask) {
            if (!checking()) setShared(SELECT_TASK_KEY, { rev: Date.now() + Math.random(), taskId: createdTask.id });
            this.notifyIfCreatedHidden(createdTask);
          }
          closeOverlay(overlayId);
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        this.saving = false;
      }
    });
  }

  deleteEditorTask(cx) {
    if (!this.editingId || this.saving) return;
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      cx.notify();
      try { this.confirmDeleteTimer?.cancel?.(); } catch {}
      this.confirmDeleteTimer = cx.timer.after(3500, (cx) => {
        this.confirmDeleteTimer = null;
        if (!this.disposed && this.confirmDelete) {
          this.confirmDelete = false;
          cx.notify();
        }
      });
      return;
    }
    try { this.confirmDeleteTimer?.cancel?.(); } catch {}
    this.confirmDeleteTimer = null;
    this.saving = true;
    const targetId = this.editingId;
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      try {
        let removedTask = null;
        const updated = await mutateStore((data) => {
          const found = data.tasks.find((t) => t.id === targetId);
          if (!found) return false;
          removedTask = found;
          data.tasks = data.tasks
            .filter((t) => t.id !== targetId)
            .map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).filter((d) => d !== targetId) }));
        }, getLang(), { kind: "delete", id: targetId });
        if (updated && removedTask) {
          closeLinkedTerminal(removedTask);
          if (overlayId && !this.disposed) closeOverlay(overlayId);
        } else if (!this.disposed) {
          if (updated && overlayId) closeOverlay(overlayId);
          else cx.notify();
        }
      } finally {
        this.saving = false;
      }
    });
  }

  setCardMenuPriority(cx, task, priority) {
    if (this.menuBusy || task?.priority === priority) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let closed = false;
      try {
        let changed = false;
        const updated = await mutateStore((data) => {
          const item = data.tasks.find((t) => t.id === task.id);
          if (!item || item.priority === priority) return false;
          item.priority = priority;
          item.updatedAt = Date.now();
          changed = true;
        }, lang, { kind: "edit", id: task.id });
        if (updated && changed && !this.disposed && overlayId) {
          closed = true;
          closeOverlay(overlayId);
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        if (!closed) this.menuBusy = false;
      }
    });
  }

  duplicateCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let closed = false;
      try {
        let copy = null;
        const updated = await mutateStore((data) => {
          copy = duplicateTaskInStore(data, task.id);
          return Boolean(copy);
        }, lang, { kind: "duplicate", id: task.id });
        if (updated && copy && !this.disposed && overlayId) {
          if (!checking()) setShared(SELECT_TASK_KEY, { rev: Date.now() + Math.random(), taskId: copy.id });
          closed = true;
          closeOverlay(overlayId);
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        if (!closed) this.menuBusy = false;
      }
    });
  }

  unlinkCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let closed = false;
      try {
        let changed = false;
        const updated = await mutateStore((data) => {
          const item = data.tasks.find((t) => t.id === task.id);
          if (!item) return false;
          item.tabName = "";
          item.updatedAt = Date.now();
          changed = true;
        }, lang, { kind: "unlink", id: task.id });
        if (updated && changed && !this.disposed && overlayId) {
          closed = true;
          closeOverlay(overlayId);
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        if (!closed) this.menuBusy = false;
      }
    });
  }

  deleteCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      cx.notify();
      try { this.confirmDeleteTimer?.cancel?.(); } catch {}
      this.confirmDeleteTimer = cx.timer.after(3500, (cx) => {
        this.confirmDeleteTimer = null;
        if (!this.disposed && this.confirmDelete) {
          this.confirmDelete = false;
          cx.notify();
        }
      });
      return;
    }
    try { this.confirmDeleteTimer?.cancel?.(); } catch {}
    this.confirmDeleteTimer = null;
    this.menuBusy = true;
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let closed = false;
      try {
        let removed = null;
        const updated = await mutateStore((data) => {
          removed = data.tasks.find((t) => t.id === task.id) ?? null;
          if (!removed) return false;
          data.tasks = data.tasks
            .filter((t) => t.id !== task.id)
            .map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).filter((depId) => depId !== task.id) }));
        }, getLang(), { kind: "delete", id: task.id });
        if (updated && removed) {
          closeLinkedTerminal(removed);
          if (!this.disposed && overlayId) {
            closed = true;
            closeOverlay(overlayId);
          }
        } else if (!this.disposed) {
          cx.notify();
        }
      } finally {
        if (!closed) this.menuBusy = false;
      }
    });
  }

  attachPathsToEditor(paths, cx) {
    if (this.disposed || !Array.isArray(paths) || paths.length === 0) return;
    const allSpaces = spaces();
    const boundSpace = this.spaceIdValue
      ? allSpaces.find((space) => space.id === this.spaceIdValue)
      : allSpaces.find((space) => space.active);
    const boundFolder = boundSpace ? spaceFolderOf(boundSpace, panes()) : (this.editingTask?.folder ?? "");
    const { text, addedCount } = appendDroppedPathsToPrompt(this.descText, paths, boundFolder);
    if (addedCount === 0) return;
    this.descText = text;
    this.descInput?.set_value(text);
    notify({ title: trCount(getLang(), addedCount, "editorFilesAttachedOne", "editorFilesAttached", { n: addedCount }), level: "info" });
    cx.notify();
  }
  readCachedTail(live) {
    if (!live?.address) return "";
    const now = Date.now();
    const sig = `${live.status ?? ""}:${live.changedAt ?? ""}`;
    const hit = this.tailCache?.get(live.address);
    if (hit && hit.sig === sig && now - hit.at < 500) return hit.text;
    const text = readTerminalTail(live.address, 1)?.[0] ?? "";
    this.tailCache?.set(live.address, { sig, at: now, text });
    return text;
  }

  renderCard(
    t,
    task,
    byId,
    live,
    activeAddr,
    showSpaceTag,
    compact = false,
    spaceById = null,
    { multiActive = false, isChecked = false, colCards = [], activeTagKey = "" } = {},
  ) {
    const lang = getLang();
    const colIdx = COLUMNS.findIndex((c) => c.key === task.column);
    const prio = PRIORITIES.find((p) => p.key === task.priority) ?? PRIORITIES[1];
    const prioColor = t[prio.token] ?? t.dim;
    const unmet = unmetDepsOf(task, byId);
    const stMeta = live?.status ? STATUS_META[live.status] : null;
    const stColor = stMeta ? (t[stMeta.token] ?? t.dim) : t.accent;
    const isFocused = Boolean(live && (live.focused || (live.address && live.address === activeAddr)));
    const isSelected = this.selectedTaskId === task.id;
    const isHovered = this.hoveredCardId === task.id;
    const cardHighlighted = isChecked || isSelected || isFocused;
    const smooth = isSmoothMotion();
    const isDoneCol = task.column === "done";
    const tags = Array.isArray(task.tags) ? task.tags : [];
    const maxVisibleTags = compact ? 2 : 3;
    const isDragging =
      this.dragTaskId === task.id &&
      (this.dragOverCol !== task.column || (this.dragOverTaskId && this.dragOverTaskId !== task.id));
    const isInsertBefore = Boolean(this.dragTaskId && this.dragTaskId !== task.id && this.dragOverTaskId === task.id);

    const execName = shortExecutorLabel(task.role, this.executors, lang);
    const fullExecName = executorLabel(task.role, this.executors, lang);

    const statusLabel = live
      ? isDoneCol
        ? tr(lang, "stTerminalOpen")
        : stMeta
          ? tr(lang, stMeta.labelKey)
          : live.isAgent
            ? tr(lang, "stStarting")
            : live.program?.name ?? tr(lang, "shellName")
      : null;

    const statusBadgeColor = isDoneCol ? t.working : stMeta ? stColor : live?.isAgent ? t.accent : t.muted;

    const elapsedSince = resolveLiveElapsedSince(live, isDoneCol);
    const elapsedLabel = elapsedSince === null ? "" : formatElapsedAge(elapsedSince);
    const machineName = spaceById?.get(task.spaceId)?.machine ?? "";
    const canPeek = !isDoneCol && live?.status === "blocked" && Boolean(live.address);
    const whisper = canPeek && readLayoutOptions().blocked_preview !== "off" ? this.readCachedTail(live) : "";
    const pillH = compact ? 20 : 23;
    const ghostSize = { size: compact ? 20 : 22, iconSize: compact ? 10.5 : 11 };
    const pillPx = (base) => (compact ? 7 : base);

    return v_flex()
      .id(`kb-card-wrap-${task.id}`)
      .w_full()
      .flex_none()
      .gap(0)
      .child(
        div()
          .id(`kb-drop-slot-${task.id}`)
          .w_full()
          .flex_none()
          .overflow_hidden()
          .h(isInsertBefore ? 7 : 0)
          .opacity(isInsertBefore ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 160, damping: 1 })
              .spring("opacity", { response: 130, damping: 1 }),
          )
          .child(div().w_full().h(3).rounded(2).bg(t.accent)),
      )
      .child(
        v_flex()
          .id(`kb-card-${task.id}`)
          .w_full()
          .rounded(10)
          .px(compact ? 10 : 12)
          .py(compact ? 7 : 10)
          .gap(compact ? 4 : 7)
          .bg(
            isChecked
              ? t.selected
              : isFocused || (isSelected && live?.status !== "blocked")
                ? t.raised
                : t.surface,
          )
          .border(1)
          .border_color(
            live?.status === "blocked"
              ? t.blocked
              : isChecked
                ? t.accent
                : isSelected
                  ? multiActive
                    ? t.foreground
                    : t.accent
                  : isFocused
                    ? t.accent
                    : t.border,
          )
          .when(multiActive, (el) => el.cursor_pointer())
          .when(!multiActive, (el) => el.cursor_grab())
          .when(smooth, (el) => el.spring("opacity", { response: 160, damping: 1 }))
          .when(this.dragTaskId === task.id, (el) => el.cursor_grabbing())
          .when(isDragging, (el) => el.opacity(0.42))
          .when(cardHighlighted, (el) => el.shadow_xs())
          .when(!cardHighlighted && isHovered, (el) => el.shadow_2xs())
          .hover((s) =>
            s
              .border_color(
                live?.status === "blocked"
                  ? t.blocked
                  : isChecked || isFocused
                    ? t.accent
                    : isSelected && multiActive
                      ? t.foreground
                      : cardHighlighted
                        ? t.accent
                        : t.muted,
              )
              .bg(isChecked ? t.selected : t.raised),
          )
          .on_hover((hovered, cx) => {
            const next = hovered ? task.id : this.hoveredCardId === task.id ? null : this.hoveredCardId;
            if (next !== this.hoveredCardId) {
              this.hoveredCardId = next;
              cx.notify();
            }
          })
          .on_mouse_down("left", (e, cx) => {
            const mod = Boolean(e.modifiers?.control || e.modifiers?.platform);
            const shift = Boolean(e.modifiers?.shift);
            if (mod || shift) {
              this.clearDragState();
              cx.stop_propagation();
              if (shift && !this.selectionAnchorId && this.selectedTaskId) {
                const anchorTask = byId.get(this.selectedTaskId);
                if (anchorTask && anchorTask.column === task.column) {
                  this.selectionAnchorId = anchorTask.id;
                  this.selectionAnchorCol = task.column;
                }
              }
              this.toggleCardSelection(cx, task, colCards, shift);
              this.boardHandle?.focus();
              return;
            }
            if (multiActive) {
              this.clearDragState();
              cx.stop_propagation();
              this.toggleCardSelection(cx, task, colCards, false);
              this.boardHandle?.focus();
              return;
            }
            if (e.click_count >= 2) {
              this.clearDragState();
              cx.stop_propagation();
              this.openEditor(task);
              return;
            }
            if (this.selectedTaskId !== task.id) {
              this.selectedTaskId = task.id;
              cx.notify();
            }
            this.boardHandle?.focus();
            this.dragArmedId = task.id;
            this.dragArmedCol = task.column;
            this.dragStartPos = e.position ? { x: e.position.x, y: e.position.y } : null;
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            this.clearDragState();
            this.openCardMenu(task, live, unmet, isChecked);
          })
          .on_mouse_move((e, cx) => {
            this.promoteArmedDrag(e, cx);
            if (!this.dragTaskId || this.dragTaskId === task.id) return;
            if (e.pressed_button !== "left") return;
            if (this.dragOverCol !== task.column || this.dragOverTaskId !== task.id) {
              this.dragOverCol = task.column;
              this.dragOverTaskId = task.id;
              cx.notify();
            }
          })
          .on_mouse_up("left", (_e, cx) => {
            const dragId = this.dragTaskId;
            const moveBefore = Boolean(dragId && dragId !== task.id);
            this.clearDragState(cx);
            if (!moveBefore) return;
            cx.stop_propagation();
            this.moveTask(cx, dragId, task.column, task.id);
          })
          // Row 1: Ultra-clean meta + live runtime status
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .when(multiActive, (el) =>
                el.child(
                  h_flex()
                    .id(`kb-check-${task.id}`)
                    .size(15)
                    .rounded(4)
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .bg(isChecked ? t.accent : t.background)
                    .border(1)
                    .border_color(isChecked || isSelected ? t.accent : t.muted)
                    .hover((s) => s.border_color(t.accent))
                    .active((s) => s.opacity(0.75))
                    .when(isChecked, (box) =>
                      box.child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.solid_foreground)),
                    ),
                ),
              )
              .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(task.id))
              .child(
                div()
                  .px(6)
                  .py(1)
                  .rounded(5)
                  .bg(t.chrome)
                  .text_size(10)
                  .text_color(t.muted)
                  .flex_none()
                  .when(fullExecName !== execName, (el) => el.tooltip(fullExecName))
                  .child(execName),
              )
              .when(compact && Boolean(machineName), (el) => el.child(machineChip(t, machineName, 68)))
              .child(div().flex_1().min_w(4))
              .when(Boolean(statusLabel), (el) =>
                el.child(
                  h_flex()
                    .gap(4)
                    .min_w(0)
                    .max_w(136)
                    .items_center()
                    .when(!isDoneCol && live?.status === "working", (s) =>
                      s.child(svg("mods/workspace-chrome/spinner.svg").size(10).text_color(t.working).spin(750).flex_none()),
                    )
                    .when(!isDoneCol && live?.status === "blocked", (s) =>
                      s.child(breathingDot(t.blocked, 6, smooth)),
                    )
                    .when(isDoneCol || (live?.status !== "working" && live?.status !== "blocked"), (s) =>
                      s.child(dot(statusBadgeColor, 6)),
                    )
                    .child(div().min_w(0).text_size(10.5).font_medium().text_color(statusBadgeColor).truncate().tooltip(statusLabel).child(statusLabel))
                    .when(Boolean(elapsedLabel), (s) =>
                      s.child(div().text_size(10).text_color(t.dim).flex_none().child(`· ${elapsedLabel}`)),
                    ),
                ),
              ),
          )
          // Row 2: Refined priority capsule + Title
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(div().w(3).h(compact ? 12 : 14).rounded(2).bg(isDoneCol ? t.ansi2 : prioColor).flex_none())
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(compact ? 12.5 : 13)
                  .font_semibold()
                  .text_color(isDoneCol ? t.muted : t.foreground)
                  .truncate()
                  .tooltip(task.title)
                  .child(task.title),
              ),
          )
          // Row 2.5: Quiet single-line local tag pills (zero space when untagged)
          .when(tags.length > 0, (el) =>
            el.child(
              h_flex()
                .gap(4)
                .items_center()
                .overflow_hidden()
                .children(
                  tags.slice(0, maxVisibleTags).map((tag) => {
                    const tagKey = tag.toLowerCase();
                    const isActiveTag = Boolean(activeTagKey && tagKey === activeTagKey);
                    return tagPill(t, `kb-card-tag-${task.id}-${tagKey}`, tag, {
                      active: isActiveTag,
                      h: compact ? 16 : 18,
                      px: 5,
                      maxW: compact ? 74 : 88,
                      textSize: compact ? 9.5 : 10,
                      radius: 4,
                      tooltip: tr(lang, "tagFilterTip", { tag }),
                      onClick: (_e, cx) => {
                        cx.stop_propagation();
                        setShared(TAG_KEY, isActiveTag ? "" : tag);
                        cx.notify();
                      },
                    });
                  }),
                )
                .when(tags.length > maxVisibleTags, (more) =>
                  more.child(
                    div()
                      .px(3)
                      .flex_none()
                      .text_size(compact ? 9.5 : 10)
                      .text_color(t.dim)
                      .tooltip(tags.map((tg) => `#${tg}`).join(", "))
                      .child(`+${tags.length - maxVisibleTags}`),
                  ),
                ),
            ),
          )
          // Row 3: Blocked dependency warning OR concise notes
          .when(unmet.length > 0 && !isDoneCol, (el) => {
            const blockedText = tr(lang, "blockedBy", { deps: unmet.join(", ") });
            return el.child(
              h_flex()
                .gap(5)
                .items_center()
                .child(dot(t.blocked, 5))
                .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.blocked).truncate().tooltip(blockedText).child(blockedText)),
            );
          })
          .when(
            !compact &&
              (unmet.length === 0 || isDoneCol) &&
              Boolean(task.description || (showSpaceTag && task.spaceName) || machineName),
            (el) =>
              el.child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .when(Boolean(task.description), (s) =>
                    s.child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .text_size(11)
                        .text_color(t.dim)
                        .truncate()
                        .tooltip(task.description)
                        .child(task.description.replace(/\s+/g, " ")),
                    ),
                  )
                  .when(showSpaceTag && Boolean(task.spaceName), (s) =>
                    s.child(
                      div()
                        .max_w(116)
                        .text_size(10)
                        .text_color(t.dim)
                        .truncate()
                        .tooltip(task.spaceName)
                        .child(task.spaceName),
                    ),
                  )
                  .when(Boolean(machineName), (s) => s.child(machineChip(t, machineName))),
              ),
          )
          .when(Boolean(whisper), (el) =>
            el.child(
              div()
                .px(7)
                .py(4)
                .rounded(6)
                .bg(t.background)
                .border(1)
                .border_color(t.border)
                .text_size(10.5)
                .text_color(t.muted)
                .truncate()
                .tooltip(whisper)
                .child(whisper),
            ),
          )
          // Row 4: Quiet left icons + focused right action(s)
          .child(
            h_flex()
              .pt(compact ? 0 : 1)
              .gap(4)
              .items_center()
              .child(
                h_flex()
                  .id(`kb-card-tools-${task.id}`)
                  .gap(1)
                  .flex_none()
                  .items_center()
                  .opacity(isHovered || isSelected ? 1 : 0.68)
                  .when(smooth, (el) => el.spring("opacity", { response: 150, damping: 1 }))
                  .when(colIdx > 0 && !isDoneCol, (el) =>
                    el.child(
                      ghostIconBtn(
                        t,
                        `kb-left-${task.id}`,
                        "mods/workspace-chrome/chevron-left.svg",
                        tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx - 1].labelKey) }),
                        (_e, cx) => this.stepTask(cx, task, -1),
                        ghostSize,
                      ),
                    ),
                  )
                  .when(colIdx < COLUMNS.length - 1, (el) =>
                    el.child(
                      ghostIconBtn(
                        t,
                        `kb-right-${task.id}`,
                        "mods/workspace-chrome/chevron-right.svg",
                        tr(lang, "moveTo", { col: tr(lang, COLUMNS[colIdx + 1].labelKey) }),
                        (_e, cx) => this.stepTask(cx, task, 1),
                        ghostSize,
                      ),
                    ),
                  )
                  .child(
                    ghostIconBtn(
                      t,
                      `kb-edit-${task.id}`,
                      "mods/workspace-chrome/square-pen.svg",
                      tr(lang, "editTask"),
                      () => this.openEditor(task),
                      ghostSize,
                    ),
                  )
                  .when(!multiActive, (el) =>
                    el.child(
                      ghostIconBtn(
                        t,
                        `kb-select-${task.id}`,
                        "mods/workspace-chrome/circle-check.svg",
                        tr(lang, "selectCardTip"),
                        (_e, cx) => this.toggleSelectMode(cx, task),
                        ghostSize,
                      ),
                    ),
                  ),
              )
              .child(div().flex_1())
              .when(isDoneCol && Boolean(live), (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    `kb-close-term-${task.id}`,
                    tr(lang, "closeTermBtn"),
                    tr(lang, "closeTermTip"),
                    () => closeLinkedTerminal(task),
                    { kind: "warn", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(isDoneCol, (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    `kb-reopen-${task.id}`,
                    tr(lang, "reopenBtn"),
                    tr(lang, "reopenTip"),
                    (_e, cx) => this.moveTask(cx, task.id, "todo"),
                    { kind: "ghost", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(task.column === "in_progress" && live?.status === "done", (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    `kb-to-review-${task.id}`,
                    tr(lang, "sendToReview"),
                    tr(lang, "sendToReviewTip"),
                    (_e, cx) => this.moveTask(cx, task.id, "in_review"),
                    { kind: "accent", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(task.column === "in_review" && live?.status === "done", (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    `kb-to-done-${task.id}`,
                    tr(lang, "markDoneBtn"),
                    tr(lang, "markDoneTip"),
                    (_e, cx) => this.moveTask(cx, task.id, "done"),
                    { kind: "done", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(canPeek, (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    `kb-peek-${task.id}`,
                    tr(lang, "peekBtn"),
                    tr(lang, "peekTip"),
                    () => run("terminal.peek", { terminal: live.address }),
                    { kind: "blocked", px: pillPx(8), h: pillH },
                  ),
                ),
              )
              .when(!isDoneCol, (el) =>
                el.child(
                  cardPillBtn(
                    t,
                    `kb-run-${task.id}`,
                    live
                      ? tr(lang, "focusBtn")
                      : unmet.length > 0
                        ? tr(lang, "waitBtn")
                        : task.runCount > 0
                          ? tr(lang, "rerunBtn")
                          : tr(lang, "runBtn"),
                    live
                      ? tr(lang, "focusTip")
                      : unmet.length > 0
                        ? tr(lang, "waitTip", { deps: unmet.join(", ") })
                        : tr(lang, task.description ? "runTipPrompt" : "runTip", { executor: fullExecName }),
                    (_e, cx) => this.runOrFocusTask(cx, task, live, unmet),
                    { kind: live || unmet.length === 0 ? "primary" : "dim", px: pillPx(9), h: pillH },
                  ),
                ),
              ),
          ),
      );
  }

  handleBoardKeyDown(e, cx, filtered, liveByTaskId, byId) {
    if ((this.quickAddOpen && this.quickAddFocused) || (this.batchTagOpen && this.batchTagFocused)) return;

    const mod = Boolean(e.modifiers?.control || e.modifiers?.platform);
    const shift = Boolean(e.modifiers?.shift);
    const alt = Boolean(e.modifiers?.alt);
    const key = String(e.key ?? "").toLowerCase();
    const ch = String(e.key_char ?? "");

    if (
      ((mod && shift && key === "z") || (e.modifiers?.control && !shift && key === "y")) &&
      this.redoStack.length > 0
    ) {
      this.redoLastChange(cx);
      cx.stop_propagation();
      return;
    }
    if (mod && !shift && key === "z" && this.undoStack.length > 0) {
      this.undoLastChange(cx);
      cx.stop_propagation();
      return;
    }
    if (mod && !shift && key === "a") {
      this.selectAllVisible(cx, filtered);
      cx.stop_propagation();
      return;
    }
    if (mod || alt) return;

    const selectedTask = filtered.find((task) => task.id === this.selectedTaskId) ?? null;
    const selectedLive = selectedTask ? liveByTaskId.get(selectedTask.id) ?? null : null;
    const selectedUnmet = selectedTask ? unmetDepsOf(selectedTask, byId) : [];

    if (shift && (key === "arrowleft" || key === "h" || key === "arrowright" || key === "l")) {
      const delta = key === "arrowleft" || key === "h" ? -1 : 1;
      if (this.selectedIds.size > 0) this.batchStepSelected(cx, delta);
      else if (selectedTask) this.stepTask(cx, selectedTask, delta);
      cx.stop_propagation();
      return;
    }

    if (shift && (key === "arrowdown" || key === "j" || key === "arrowup" || key === "k")) {
      const columnsCards = COLUMNS.map((col) => filtered.filter((task) => task.column === col.key));
      const target = moveBoardSelection(columnsCards, this.selectedTaskId, key === "arrowdown" || key === "j" ? "down" : "up");
      if (target) {
        const colKey = COLUMNS[target.colIdx].key;
        const colCards = columnsCards[target.colIdx];
        if (!this.selectionAnchorId || this.selectionAnchorCol !== colKey) {
          this.selectionAnchorId = selectedTask?.column === colKey ? selectedTask.id : target.taskId;
          this.selectionAnchorCol = colKey;
        }
        const rangeIds = computeRangeSelection(colCards, this.selectionAnchorId, target.taskId);
        this.resetBatchDeleteConfirm();
        this.selectMode = true;
        for (const id of rangeIds) this.selectedIds.add(id);
        this.selectedTaskId = target.taskId;
        this.colScrollHandles?.[colKey]?.scroll_to_item(target.rowIdx);
        cx.notify();
      }
      cx.stop_propagation();
      return;
    }

    const direction =
      key === "arrowdown" || key === "j"
        ? "down"
        : key === "arrowup" || key === "k"
          ? "up"
          : !shift && (key === "arrowleft" || key === "h")
            ? "left"
            : !shift && (key === "arrowright" || key === "l")
              ? "right"
              : null;
    if (direction) {
      const columnsCards = COLUMNS.map((col) => filtered.filter((task) => task.column === col.key));
      const target = moveBoardSelection(columnsCards, this.selectedTaskId, direction);
      if (target) {
        this.selectedTaskId = target.taskId;
        this.colScrollHandles?.[COLUMNS[target.colIdx].key]?.scroll_to_item(target.rowIdx);
        cx.notify();
      }
      cx.stop_propagation();
      return;
    }

    if ((key === "space" || key === " " || ch === " ") && selectedTask) {
      this.openQuickLook(selectedTask);
      cx.stop_propagation();
      return;
    }
    if (key === "enter" && selectedTask) {
      if (!e.is_held && !e.repeat) {
        if (selectedTask.column === "done") this.openEditor(selectedTask);
        else this.runOrFocusTask(cx, selectedTask, selectedLive, selectedUnmet);
      }
      cx.stop_propagation();
      return;
    }
    if (key === "p" && selectedTask && selectedLive?.status === "blocked" && selectedLive.address) {
      run("terminal.peek", { terminal: selectedLive.address });
      cx.stop_propagation();
      return;
    }
    if (key === "e" && selectedTask) {
      this.openEditor(selectedTask);
      cx.stop_propagation();
      return;
    }
    if (key === "n") {
      this.toggleQuickAdd(cx);
      cx.stop_propagation();
      return;
    }
    if (key === "a") {
      this.openAiPlanner();
      cx.stop_propagation();
      return;
    }
    if (key === "?" || ch === "?" || (shift && key === "/")) {
      this.openShortcutsOverlay();
      cx.stop_propagation();
      return;
    }
    if (key === "/" && !shift && ch !== "?") {
      setShared(FOCUS_SEARCH_KEY, Date.now() + Math.random());
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "1" || key === "2" || key === "3") {
      this.setWorkspaceMode(key === "1" ? "board" : key === "2" ? "split" : "terminal");
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "c") {
      this.toggleDensity();
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (key === "x") {
      if (selectedTask) {
        const colCards = filtered.filter((t) => t.column === selectedTask.column);
        this.toggleCardSelection(cx, selectedTask, colCards, false);
      } else {
        this.toggleSelectMode(cx);
      }
      cx.stop_propagation();
      return;
    }
    if ((key === "delete" || key === "backspace") && this.selectedIds.size > 0) {
      this.batchDeleteSelected(cx);
      cx.stop_propagation();
      return;
    }
    if (key === "escape") {
      if (this.batchTagOpen) {
        this.closeBatchTagMode(cx, true);
        cx.stop_propagation();
        return;
      }
      if (this.confirmBatchDelete) {
        this.resetBatchDeleteConfirm();
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if (this.selectMode || this.selectedIds.size > 0) {
        this.clearMultiSelection(cx);
        cx.stop_propagation();
        return;
      }
      if (this.selectedTaskId) {
        this.selectedTaskId = null;
        cx.stop_propagation();
        cx.notify();
      }
    }
  }

  renderBoard(t, cx) {
    this.syncIfStale(cx);
    const lang = getLang();
    const agentList = agents();
    const paneList = panes();
    const spaceList = spaces();
    const termByAddr = new Map(terminals().map((tm) => [tm.address, tm]));
    const activeSpace = spaceList.find((s) => s.active);
    const activeAddr = focused()?.agent ?? focused()?.terminal ?? null;

    const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
    const prioFilter = ["high", "medium", "low"].includes(shared(PRIO_KEY)) ? shared(PRIO_KEY) : "all";
    const tagFilter = normalizeTags([shared(TAG_KEY)])[0] ?? "";
    const activeTagKey = tagFilter.toLowerCase();
    const query = String(shared(QUERY_KEY) ?? "");
    const activeSpaceId = activeSpace?.id ?? "";
    const hasFilters = hasActiveFilters({ scope, activeSpaceId, priority: prioFilter, tag: tagFilter, query });
    const prioMeta = prioFilter !== "all" ? PRIORITIES.find((p) => p.key === prioFilter) : null;
    const trimmedQuery = query.trim();

    const allTasks = this.store.tasks;
    const byId = new Map(allTasks.map((x) => [x.id, x]));
    const scopedTasks = filterTasks(allTasks, { scope, activeSpaceId, priority: "all", tag: "", query: "" });
    const tagCounts = collectTagCounts(scopedTasks);
    const hasOrphanActiveTag = Boolean(activeTagKey) && !tagCounts.some((entry) => entry.key === activeTagKey);
    const showTagBar = tagCounts.length > 0 || hasOrphanActiveTag;
    const showFilterStrip = shouldShowFilterStrip({
      scope,
      activeSpaceId,
      priority: prioFilter,
      tag: tagFilter,
      query,
      showTagBar,
    });
    const zoom = Number(settings()?.zoom) || 1;
    const logicalBoardWidth = normalizeHeaderWidth(this.boardRawWidth, zoom);
    const batchLayout = computeBatchBarLayout(logicalBoardWidth, { lang });
    const filtered = filterTasks(allTasks, {
      scope,
      activeSpaceId,
      priority: prioFilter,
      tag: tagFilter,
      query,
    });
    const activeSelectedIds = [...(this.selectedIds ?? [])].filter((id) => byId.has(id));
    const selectedCount = activeSelectedIds.length;
    const multiActive = Boolean(this.selectMode || selectedCount > 0);
    const selectedTasks = activeSelectedIds.map((id) => byId.get(id)).filter(Boolean);
    const allVisibleSelected =
      filtered.length > 0 && filtered.every((task) => this.selectedIds?.has(task.id));
    const batchColumnKeys = {
      todo: "colTodo",
      in_progress: "colInProgressShort",
      in_review: "colInReviewShort",
      done: "colDone",
    };
    const quickAddDraft = this.quickAddOpen ? String(this.activeQuickAddInput()?.value() ?? "") : "";
    const quickAddParsed = quickAddDraft ? parseQuickAddInput(quickAddDraft) : { title: "", tags: [], priority: null };
    const showQuickAddPreview = Boolean(
      this.quickAddOpen && (quickAddParsed.priority || quickAddParsed.tags.length > 0),
    );
    const quickAddPrioMeta = quickAddParsed.priority
      ? PRIORITIES.find((pr) => pr.key === quickAddParsed.priority) ?? null
      : null;
    const batchTagDraft = this.batchTagOpen ? String(this.activeBatchTagInput()?.value() ?? "") : "";
    const batchTagClean = batchTagDraft ? (normalizeTags([batchTagDraft])[0] ?? "") : "";

    const linkedAddrs = new Set();
    const liveByTaskId = new Map();
    for (const task of allTasks) {
      const m = matchLiveTask(task, agentList, paneList, termByAddr, spaceList);
      if (m) {
        liveByTaskId.set(task.id, m);
        if (m.address) linkedAddrs.add(m.address);
      }
    }
    const unlinkedAgents = agentList.filter((a) => !linkedAddrs.has(a.address));

    if (!checking()) {
      const activity = summarizeBoardActivity(allTasks, liveByTaskId);
      const badgeText = activity.blocked > 0 ? String(activity.blocked) : null;
      if (badgeText !== this.lastBadgeText) {
        this.lastBadgeText = badgeText;
        setBadge(badgeText);
      }
      const winTitle = formatWindowTitle(activity, lang);
      if (winTitle !== this.lastWindowTitle) {
        this.lastWindowTitle = winTitle;
        setWindowTitle(winTitle);
      }
    }

    const compact = resolveEffectiveDensity(shared(DENSITY_KEY), readLayoutOptions().card_density) === "compact";
    const smooth = isSmoothMotion();
    const spaceById = new Map(spaceList.map((s) => [s.id, s]));

    let hasActiveElapsed = false;
    for (const task of filtered) {
      const live = liveByTaskId.get(task.id) ?? null;
      if (resolveLiveElapsedSince(live, task.column === "done") !== null) {
        hasActiveElapsed = true;
        break;
      }
    }
    if (hasActiveElapsed && !checking() && window()?.visible !== false && !this.ageTickPending) {
      this.ageTickPending = true;
      this.ageTimer = cx.timer.after(30_000, (cx) => {
        this.ageTickPending = false;
        this.ageTimer = null;
        if (this.disposed) return;
        if (window()?.visible !== false) cx.notify();
      });
    }

    const urgentOrder = ["blocked", "working", "done", "idle"];
    const orderedAddrs = urgentOrder.flatMap((st) => agentList.filter((a) => a.status === st).map((a) => a.address));
    const orderKey = orderedAddrs.join(",");
    if (orderKey !== this.lastAgentOrderKey) {
      this.lastAgentOrderKey = orderKey;
      setAgentOrder(orderedAddrs);
    }

    const clearDrag = (cx) => this.clearDragState(cx);

    const doneCount = allTasks.filter((x) => x.column === "done").length;
    const archivedCount = this.store.archived?.length ?? 0;

    const ext = this.undoBanner;
    const extLabel = ext
      ? ext.undid
        ? tr(lang, "undoDoneBody", { action: undoActionLabel(lang, ext) })
        : undoBannerLabel(lang, ext, this.undoStack.length)
      : "";
    const showStandaloneUndoBanner = Boolean(ext) && !multiActive;
    const showInlineBatchUndo = Boolean(ext) && multiActive && (this.undoStack.length > 0 || this.redoStack.length > 0);

    return v_flex()
      .id("kb-board-root")
      .track_focus(this.boardHandle)
      .on_size_change((size, cx) => {
        const rawW = Number(size?.width) || 0;
        if (rawW !== this.boardRawWidth) {
          this.boardRawWidth = rawW;
          cx.notify();
        }
      })
      .on_key_down((e, cx) => this.handleBoardKeyDown(e, cx, filtered, liveByTaskId, byId))
      .on_mouse_down("left", () => this.boardHandle?.focus())
      .size_full()
      .bg(t.canvas)
      .on_mouse_up("left", (_e, cx) => clearDrag(cx))
      .on_window_mouse_move((e, cx) => {
        if (!this.dragArmedId && !this.dragTaskId) return;
        this.promoteArmedDrag(e, cx);
        if (e.pressed_button !== "left") clearDrag(cx);
      })
      .on_window_mouse_up("left", (_e, cx) => {
        if (!this.dragArmedId && !this.dragTaskId) return;
        cx.timer.after(0, (cx) => {
          if (!this.disposed) this.clearDragState(cx);
        });
      })
      .child(
        div()
          .id("kb-tag-bar-shell")
          .w_full()
          .flex_none()
          .overflow_hidden()
          .h(showTagBar ? 30 : 0)
          .opacity(showTagBar ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 200, damping: 1 })
              .spring("opacity", { response: 150, damping: 1 }),
          )
          .when(showTagBar, (inner) =>
            inner.child(
              h_flex()
                .id("kb-tag-bar")
                .h(30)
                .flex_none()
                .px(14)
                .gap(6)
                .items_center()
                .bg(t.chrome)
                .border_b(1)
                .border_color(t.border)
                .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(tr(lang, "tagBarLabel")))
                .child(
                  h_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(5)
                    .items_center()
                    .overflow_x_scrollbar()
                    .child(
                      h_flex()
                        .id("kb-tag-filter-all")
                        .h(20)
                        .px(7)
                        .flex_none()
                        .items_center()
                        .rounded(5)
                        .bg(!activeTagKey ? t.raised : t.surface)
                        .border(1)
                        .border_color(!activeTagKey ? t.accent : t.border)
                        .text_size(10.5)
                        .font_medium()
                        .text_color(!activeTagKey ? t.foreground : t.muted)
                        .cursor_pointer()
                        .hover((s) => s.bg(t.hover).text_color(t.foreground))
                        .active((s) => s.opacity(0.76))
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_click((_e, cx) => {
                          setShared(TAG_KEY, "");
                          cx.notify();
                        })
                        .child(tr(lang, "tagAll")),
                    )
                    .when(hasOrphanActiveTag, (el) =>
                      el.child(
                        tagPill(t, `kb-tag-filter-${activeTagKey}`, tagFilter, {
                          active: true,
                          removable: true,
                          count: 0,
                          h: 20,
                          px: 7,
                          maxW: 156,
                          textSize: 10.5,
                          radius: 5,
                          bg: t.raised,
                          tooltip: tr(lang, "tagFilterTip", { tag: tagFilter }),
                          onClick: (_e, cx) => {
                            setShared(TAG_KEY, "");
                            cx.notify();
                          },
                        }),
                      ),
                    )
                    .children(
                      tagCounts.map((entry) => {
                        const active = entry.key === activeTagKey;
                        return tagPill(t, `kb-tag-filter-${entry.key}`, entry.tag, {
                          active,
                          removable: active,
                          count: entry.count,
                          h: 20,
                          px: 7,
                          maxW: 156,
                          textSize: 10.5,
                          radius: 5,
                          bg: active ? t.raised : t.surface,
                          tooltip: tr(lang, "tagFilterTip", { tag: entry.tag }),
                          onClick: (_e, cx) => {
                            setShared(TAG_KEY, active ? "" : entry.tag);
                            cx.notify();
                          },
                        });
                      }),
                    ),
                )
                .when(Boolean(activeTagKey) && !showFilterStrip, (el) =>
                  el
                    .child(
                      h_flex()
                        .id("kb-tagbar-summary")
                        .gap(5)
                        .items_center()
                        .flex_none()
                        .child(dot(filtered.length === 0 && allTasks.length > 0 ? t.working : t.accent, 5))
                        .child(
                          div()
                            .text_size(10.5)
                            .font_medium()
                            .text_color(filtered.length === 0 && allTasks.length > 0 ? t.working : t.muted)
                            .child(tr(lang, "tagBarMatches", { shown: filtered.length, total: allTasks.length })),
                        ),
                    )
                    .child(
                      cardPillBtn(
                        t,
                        "kb-tagbar-clear",
                        tr(lang, "batchDeselectAll"),
                        tr(lang, "clearFiltersTip"),
                        (_e, cx) => {
                          setShared(TAG_KEY, "");
                          cx.notify();
                        },
                        { kind: "ghost", h: 20, px: 7, textSize: 10 },
                      ),
                    ),
                )
                .child(
                  ghostIconBtn(
                    t,
                    "kb-tagbar-select-mode",
                    "mods/workspace-chrome/circle-check.svg",
                    tr(lang, "selectModeEnterTip"),
                    (_e, cx) => this.toggleSelectMode(cx),
                    { size: 22, iconSize: 12, color: multiActive ? t.accent : t.dim },
                  ),
                ),
            ),
          ),
      )
      .child(
        div()
          .id("kb-filter-strip-shell")
          .w_full()
          .flex_none()
          .overflow_hidden()
          .h(showFilterStrip ? 30 : 0)
          .opacity(showFilterStrip ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 200, damping: 1 })
              .spring("opacity", { response: 150, damping: 1 }),
          )
          .when(showFilterStrip, (inner) =>
            inner.child(
              h_flex()
                .id("kb-filter-strip")
                .h(30)
                .flex_none()
                .px(14)
                .gap(7)
                .items_center()
                .bg(t.chrome)
                .border_b(1)
                .border_color(t.border)
                .child(dot(filtered.length === 0 && allTasks.length > 0 ? t.working : t.accent, 6))
                .child(
                  div()
                    .text_size(11)
                    .font_medium()
                    .text_color(t.muted)
                    .flex_none()
                    .child(trCount(lang, allTasks.length, "filterSummaryOne", "filterSummary", { shown: filtered.length, total: allTasks.length })),
                )
                .when(scope === "space" && Boolean(activeSpace), (el) =>
                  el.child(
                    h_flex()
                      .id("kb-filter-chip-space")
                      .h(20)
                      .px(6)
                      .gap(4)
                      .items_center()
                      .rounded(5)
                      .bg(t.surface)
                      .border(1)
                      .border_color(t.border)
                      .max_w(168)
                      .text_size(10.5)
                      .text_color(t.foreground)
                      .cursor_pointer()
                      .flex_none()
                      .tooltip(activeSpace.name)
                      .hover((s) => s.bg(t.hover).border_color(t.muted))
                      .active((s) => s.opacity(0.76))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => {
                        setShared(SCOPE_KEY, "all");
                        cx.notify();
                      })
                      .child(div().min_w(0).truncate().child(activeSpace.name))
                      .child(svg("mods/workspace-chrome/x.svg").size(9).text_color(t.dim).flex_none()),
                  ),
                )
                .when(Boolean(prioMeta), (el) =>
                  el.child(
                    h_flex()
                      .id("kb-filter-chip-prio")
                      .h(20)
                      .px(6)
                      .gap(4)
                      .items_center()
                      .rounded(5)
                      .bg(t.surface)
                      .border(1)
                      .border_color(t.border)
                      .text_size(10.5)
                      .text_color(t[prioMeta.token] ?? t.foreground)
                      .cursor_pointer()
                      .flex_none()
                      .hover((s) => s.bg(t.hover).border_color(t.muted))
                      .active((s) => s.opacity(0.76))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => {
                        setShared(PRIO_KEY, "all");
                        cx.notify();
                      })
                      .child(dot(t[prioMeta.token] ?? t.accent, 5))
                      .child(tr(lang, prioMeta.labelKey))
                      .child(svg("mods/workspace-chrome/x.svg").size(9).text_color(t.dim).flex_none()),
                  ),
                )
                .when(Boolean(tagFilter), (el) =>
                  el.child(
                    tagPill(t, "kb-filter-chip-tag", tagFilter, {
                      active: true,
                      removable: true,
                      h: 20,
                      px: 6,
                      maxW: 164,
                      textSize: 10.5,
                      radius: 5,
                      bg: t.surface,
                      tooltip: tr(lang, "tagFilterTip", { tag: tagFilter }),
                      onClick: (_e, cx) => {
                        setShared(TAG_KEY, "");
                        cx.notify();
                      },
                    }),
                  ),
                )
                .when(Boolean(trimmedQuery), (el) =>
                  el.child(
                    h_flex()
                      .id("kb-filter-chip-query")
                      .h(20)
                      .px(6)
                      .gap(4)
                      .items_center()
                      .rounded(5)
                      .bg(t.surface)
                      .border(1)
                      .border_color(t.border)
                      .max_w(188)
                      .text_size(10.5)
                      .text_color(t.foreground)
                      .cursor_pointer()
                      .tooltip(trimmedQuery)
                      .hover((s) => s.bg(t.hover).border_color(t.muted))
                      .active((s) => s.opacity(0.76))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click((_e, cx) => {
                        setShared(QUERY_KEY, "");
                        cx.notify();
                      })
                      .child(div().min_w(0).truncate().child(`"${trimmedQuery}"`))
                      .child(svg("mods/workspace-chrome/x.svg").size(9).text_color(t.dim).flex_none()),
                  ),
                )
                .child(div().flex_1())
                .child(
                  cardPillBtn(
                    t,
                    "kb-clear-filters",
                    tr(lang, "clearFiltersBtn"),
                    tr(lang, "clearFiltersTip"),
                    (_e, cx) => {
                      setShared(SCOPE_KEY, "all");
                      setShared(PRIO_KEY, "all");
                      setShared(TAG_KEY, "");
                      setShared(QUERY_KEY, "");
                      cx.notify();
                    },
                    { kind: "accent", h: 20, px: 8 },
                  ),
                ),
            ),
          ),
      )
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .px(14)
          .py(10)
          .gap(12)
          .children(
            COLUMNS.map((col) => {
              const cards = filtered.filter((x) => x.column === col.key);
              const colTotalCount = allTasks.filter((x) => x.column === col.key).length;
              const colAlreadySorted = isColumnSortedByPriority(allTasks, col.key);
              const colSel = multiActive ? computeColumnSelectionState(cards, this.selectedIds) : null;
              const colColor = t[col.token] ?? t.dim;
              const colLabel = tr(lang, col.labelKey);
              const isDropTarget = Boolean(
                this.dragTaskId && this.dragOverCol === col.key && this.dragOriginCol !== col.key && !this.dragOverTaskId,
              );
              const dragTask = isDropTarget ? byId.get(this.dragTaskId) ?? null : null;
              const dragUnmet =
                isDropTarget && col.key === "in_progress" && dragTask ? unmetDepsOf(dragTask, byId) : [];
              const isBlockedDrop = dragUnmet.length > 0;
              const showWelcome =
                col.key === "todo" &&
                cards.length === 0 &&
                shouldShowWelcomeCard({
                  store: this.store,
                  welcomeSeen: Boolean(shared(WELCOME_SEEN_KEY)),
                  query,
                });

              return v_flex()
                .id(`kb-col-${col.key}`)
                .flex_1()
                .min_w(0)
                .h_full()
                .rounded(14)
                .p(9)
                .gap(8)
                .bg(isDropTarget ? t.raised : t.chrome)
                .border(1)
                .border_color(isBlockedDrop ? t.blocked : isDropTarget ? t.accent : t.border)
                .on_mouse_move((e, cx) => {
                  this.promoteArmedDrag(e, cx);
                  if (!this.dragTaskId) return;
                  if (e.pressed_button !== "left") {
                    clearDrag(cx);
                    return;
                  }
                  if (this.dragOverCol !== col.key) {
                    this.dragOverCol = col.key;
                    this.dragOverTaskId = null;
                    cx.notify();
                  }
                })
                .on_mouse_up("left", (_e, cx) => {
                  const id = this.dragTaskId;
                  const origin = this.dragOriginCol;
                  this.clearDragState(cx);
                  if (id && origin !== col.key) {
                    cx.stop_propagation();
                    this.moveTask(cx, id, col.key);
                  }
                })
                .child(
                  v_flex()
                    .flex_none()
                    .gap(0)
                    .child(
                      h_flex()
                        .h(26)
                        .mb(isDropTarget || (col.key === "todo" && this.quickAddOpen) ? 8 : 0)
                        .flex_none()
                    .items_center()
                    .gap(7)
                    .px(3)
                    .when(multiActive && cards.length > 0, (el) =>
                      el.child(
                        h_flex()
                          .id(`kb-col-check-${col.key}`)
                          .size(15)
                          .rounded(4)
                          .flex_none()
                          .items_center()
                          .justify_center()
                          .bg(colSel?.state === "all" ? t.accent : colSel?.state === "partial" ? t.raised : t.background)
                          .border(1)
                          .border_color(colSel?.state === "none" ? t.muted : t.accent)
                          .cursor_pointer()
                          .tooltip(
                            tr(lang, colSel?.state === "all" ? "colDeselectAllTip" : "colSelectAllTip", {
                              col: colLabel,
                            }),
                          )
                          .hover((s) => s.border_color(t.accent))
                          .active((s) => s.opacity(0.75))
                          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                          .on_click((_e, cx) => {
                            cx.stop_propagation();
                            this.toggleColumnSelection(cx, cards);
                          })
                          .when(colSel?.state === "all", (box) =>
                            box.child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.solid_foreground)),
                          )
                          .when(colSel?.state === "partial", (box) =>
                            box.child(div().w(7).h(2).rounded(1).bg(t.accent)),
                          ),
                      ),
                    )
                    .child(dot(colColor, 7))
                    .child(div().text_size(12.5).font_semibold().text_color(t.foreground).truncate().child(colLabel))
                    .child(
                      h_flex()
                        .px(6)
                        .py(1)
                        .gap(1)
                        .rounded(6)
                        .bg(t.surface)
                        .min_w(20)
                        .items_center()
                        .justify_center()
                        .flex_none()
                        .child(
                          div()
                            .text_size(10.5)
                            .font_medium()
                            .text_color(colColor)
                            .child(String(cards.length)),
                        )
                        .when(hasFilters && cards.length !== colTotalCount, (el) =>
                          el.child(div().text_size(9.5).text_color(t.dim).child(`/${colTotalCount}`)),
                        ),
                    )
                    .child(div().flex_1())
                    .when(cards.length >= 2, (el) =>
                      el.child(
                        ghostIconBtn(
                          t,
                          `kb-sort-${col.key}`,
                          "mods/kanban/arrow-down-wide-narrow.svg",
                          colAlreadySorted ? tr(lang, "alreadySortedTip") : tr(lang, "sortByPriorityTip"),
                          (_e, cx) => this.sortColumnPriority(cx, col.key),
                          { size: 22, iconSize: 12, color: t.dim, hoverColor: t.accent, disabled: colAlreadySorted },
                        ),
                      ),
                    )
                    .when(col.key === "todo", (el) =>
                      el.child(
                        ghostIconBtn(
                          t,
                          "kb-add-todo",
                          "mods/workspace-chrome/plus.svg",
                          tr(lang, "addInTodoTip"),
                          (_e, cx) => this.toggleQuickAdd(cx),
                          { size: 22, iconSize: 12, color: this.quickAddOpen ? t.accent : t.dim },
                        ),
                      ),
                    )
                    .when(col.key === "done" && archivedCount > 0, (el) =>
                      el.child(
                        ghostIconBtn(
                          t,
                          "kb-open-archive",
                          "mods/workspace-chrome/clock.svg",
                          trCount(lang, archivedCount, "openArchiveTipOne", "openArchiveTip", { n: archivedCount }),
                          () => this.openArchive(),
                          { size: 22, iconSize: 12 },
                        ),
                      ),
                    )
                    .when(col.key === "done" && doneCount > 0, (el) =>
                      el.child(
                        this.confirmArchive
                          ? cardPillBtn(
                              t,
                              "kb-archive-confirm",
                              tr(lang, "confirmArchiveDone"),
                              tr(lang, "archiveDoneTip"),
                              (_e, cx) => this.archiveDone(cx),
                              { kind: "warn", px: 7 },
                            )
                          : ghostIconBtn(
                              t,
                              "kb-archive-done",
                              "mods/workspace-chrome/archive.svg",
                              tr(lang, "archiveDoneTip"),
                              (_e, cx) => this.archiveDone(cx),
                              { size: 22, iconSize: 12 },
                            ),
                      ),
                    ),
                )
                    .child(
                      div()
                        .id(`kb-drop-banner-${col.key}`)
                        .w_full()
                        .flex_none()
                        .overflow_hidden()
                        .h(isDropTarget ? 30 : 0)
                        .opacity(isDropTarget ? 1 : 0)
                        .when(smooth, (el) =>
                          el
                            .spring("height", { response: 180, damping: 1 })
                            .spring("opacity", { response: 140, damping: 1 }),
                        )
                        .when(isDropTarget, (inner) =>
                          inner.child(
                            div()
                              .h(30)
                              .px(10)
                              .py(6)
                              .rounded(8)
                              .border(1)
                              .border_color(isBlockedDrop ? t.blocked : t.accent)
                              .bg(t.surface)
                              .text_size(11)
                              .font_medium()
                              .text_color(isBlockedDrop ? t.blocked : t.accent)
                              .truncate()
                              .child(
                                isBlockedDrop
                                  ? tr(lang, "blockedBy", { deps: dragUnmet.join(", ") })
                                  : tr(lang, "dropInto", { col: colLabel }),
                              ),
                          ),
                        ),
                    )
                    .when(col.key === "todo", (el) =>
                      el.child(
                        div()
                          .id("kb-quick-add-shell")
                          .w_full()
                          .flex_none()
                          .overflow_hidden()
                          .h(this.quickAddOpen ? (showQuickAddPreview ? 64 : 38) : 0)
                          .opacity(this.quickAddOpen ? 1 : 0)
                          .when(smooth, (el) =>
                            el
                              .spring("height", { response: 195, damping: 1 })
                              .spring("opacity", { response: 150, damping: 1 }),
                          )
                          .when(this.quickAddOpen, (inner) =>
                            inner.child(
                              v_flex()
                                .id("kb-quick-add")
                                .w_full()
                                .h(showQuickAddPreview ? 64 : 38)
                                .px(8)
                                .py(6)
                                .gap(5)
                                .justify_center()
                                .rounded(10)
                                .bg(t.surface)
                                .border(1)
                                .border_color(this.quickAddFocused ? t.accent : t.border)
                                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                                .on_key_down((e, cx) => {
                                  const key = String(e.key ?? "").toLowerCase();
                                  if (key === "escape") {
                                    this.closeQuickAdd();
                                    this.boardHandle?.focus();
                                    cx.stop_propagation();
                                    cx.notify();
                                  } else if (
                                    key === "enter" &&
                                    (e.modifiers?.shift || e.modifiers?.control || e.modifiers?.platform)
                                  ) {
                                    this.openQuickAddEditor(cx);
                                    cx.stop_propagation();
                                  }
                                })
                                .child(
                                  h_flex()
                                    .gap(5)
                                    .items_center()
                                    .child(
                                      div()
                                        .flex_1()
                                        .min_w(0)
                                        .child(Input.new(this.activeQuickAddInput()).h(24).text_size(12).text_color(t.foreground)),
                                    )
                                    .child(
                                      ghostIconBtn(
                                        t,
                                        "kb-quick-add-expand",
                                        "mods/workspace-chrome/square-pen.svg",
                                        tr(lang, "quickAddOpenEditorTip"),
                                        (_e, cx) => this.openQuickAddEditor(cx),
                                        { size: 22, iconSize: 11 },
                                      ),
                                    )
                                    .child(
                                      ghostIconBtn(
                                        t,
                                        "kb-quick-add-close",
                                        "mods/workspace-chrome/x.svg",
                                        tr(lang, "quickAddCloseTip"),
                                        (_e, cx) => {
                                          this.closeQuickAdd();
                                          cx.notify();
                                        },
                                        { size: 22, iconSize: 10 },
                                      ),
                                    ),
                                )
                                .when(showQuickAddPreview, (box) =>
                                  box.child(
                                    h_flex()
                                      .id("kb-quick-add-preview")
                                      .h(18)
                                      .gap(4)
                                      .items_center()
                                      .overflow_hidden()
                                      .when(Boolean(quickAddPrioMeta), (row) =>
                                        row.child(
                                          h_flex()
                                            .h(17)
                                            .px(5)
                                            .gap(3.5)
                                            .items_center()
                                            .rounded(4)
                                            .bg(t.raised)
                                            .border(1)
                                            .border_color(t[quickAddPrioMeta.token] ?? t.border)
                                            .flex_none()
                                            .child(dot(t[quickAddPrioMeta.token] ?? t.accent, 5))
                                            .child(
                                              div()
                                                .text_size(9.5)
                                                .font_medium()
                                                .text_color(t[quickAddPrioMeta.token] ?? t.foreground)
                                                .child(tr(lang, quickAddPrioMeta.labelKey)),
                                            ),
                                        ),
                                      )
                                      .children(
                                        quickAddParsed.tags.slice(0, 3).map((tag) =>
                                          tagPill(t, `kb-qa-tag-${tag.toLowerCase()}`, tag, {
                                            active: true,
                                            h: 17,
                                            px: 5,
                                            maxW: 78,
                                            textSize: 9.5,
                                            radius: 4,
                                          }),
                                        ),
                                      )
                                      .when(quickAddParsed.tags.length > 3, (row) =>
                                        row.child(
                                          div()
                                            .flex_none()
                                            .text_size(9.5)
                                            .text_color(t.dim)
                                            .child(`+${quickAddParsed.tags.length - 3}`),
                                        ),
                                      ),
                                  ),
                                ),
                            ),
                          ),
                      ),
                    )
                )
                .child(
                  v_flex()
                    .flex_1()
                    .min_h(0)
                    .overflow_y_scrollbar()
                    .when(Boolean(this.colScrollHandles?.[col.key]), (el) => el.track_scroll(this.colScrollHandles[col.key]))
                    .gap(compact ? 5 : 8)
                    .when(showWelcome, (el) =>
                      el.child(
                        v_flex()
                          .id("kb-welcome-card")
                          .w_full()
                          .rounded(12)
                          .p(14)
                          .gap(10)
                          .bg(t.surface)
                          .border(1)
                          .border_color(t.border)
                          .child(
                            h_flex()
                              .gap(7)
                              .items_center()
                              .child(svg("mods/kanban/sparkle.svg").size(16).text_color(t.accent).flex_none())
                              .child(
                                div()
                                  .flex_1()
                                  .min_w(0)
                                  .text_size(13)
                                  .font_semibold()
                                  .text_color(t.foreground)
                                  .child(tr(lang, "welcomeTitle")),
                              )
                              .child(
                                ghostIconBtn(
                                  t,
                                  "kb-welcome-dismiss",
                                  "mods/workspace-chrome/x.svg",
                                  tr(lang, "welcomeDismissTip"),
                                  (_e, cx) => this.dismissWelcome(cx),
                                  { size: 22, iconSize: 11 },
                                ),
                              ),
                          )
                          .child(div().text_size(11).text_color(t.muted).child(tr(lang, "welcomeBody")))
                          .child(
                            h_flex()
                              .id("kb-welcome-ai-scan")
                              .h(34)
                              .px(11)
                              .gap(7)
                              .items_center()
                              .justify_center()
                              .rounded(8)
                              .bg(t.solid)
                              .text_size(11.5)
                              .font_medium()
                              .text_color(t.solid_foreground)
                              .cursor_pointer()
                              .hover((s) => s.opacity(0.88))
                              .active((s) => s.opacity(0.76))
                              .on_click((_e, cx) => {
                                this.dismissWelcome(cx);
                                this.openAiPlanner("repo");
                              })
                              .child(svg("mods/kanban/sparkle.svg").size(13).text_color(t.solid_foreground).flex_none())
                              .child(tr(lang, "welcomeAiScanBtn")),
                          )
                          .child(
                            h_flex()
                              .id("kb-welcome-starter")
                              .h(34)
                              .px(11)
                              .items_center()
                              .justify_center()
                              .rounded(8)
                              .bg(t.raised)
                              .border(1)
                              .border_color(t.border)
                              .text_size(11.5)
                              .font_medium()
                              .text_color(t.foreground)
                              .cursor_pointer()
                              .hover((s) => s.bg(t.hover))
                              .active((s) => s.opacity(0.76))
                              .on_click((_e, cx) => this.seedStarterTasks(cx))
                              .child(tr(lang, "welcomeStarterBtn")),
                          ),
                      ),
                    )
                    .when(cards.length === 0 && !showWelcome, (el) =>
                      el.child(
                        v_flex()
                          .px(11)
                          .py(12)
                          .gap(8)
                          .rounded(10)
                          .border(1)
                          .border_color(t.border)
                          .bg(t.surface)
                          .child(
                            div()
                              .text_size(11.5)
                              .text_color(t.dim)
                              .child(hasFilters ? tr(lang, "emptySearch") : col.key === "todo" ? tr(lang, "emptyTodo") : tr(lang, "emptyCol")),
                          )
                          .when(hasFilters && filtered.length === 0 && allTasks.length > 0 && col.key === "todo", (box) =>
                            box.child(
                              h_flex().child(
                                cardPillBtn(
                                  t,
                                  "kb-empty-clear-filters",
                                  tr(lang, "clearFiltersBtn"),
                                  tr(lang, "clearFiltersTip"),
                                  (_e, cx) => {
                                    setShared(SCOPE_KEY, "all");
                                    setShared(PRIO_KEY, "all");
                                    setShared(TAG_KEY, "");
                                    setShared(QUERY_KEY, "");
                                    cx.notify();
                                  },
                                  { kind: "accent", h: 22, px: 9 },
                                ),
                              ),
                            ),
                          ),
                      ),
                    )
                    .children(
                      cards.map((task) =>
                        this.renderCard(
                          t,
                          task,
                          byId,
                          liveByTaskId.get(task.id) ?? null,
                          activeAddr,
                          scope === "all" && spaceList.length > 1,
                          compact,
                          spaceById,
                          {
                            multiActive,
                            isChecked: Boolean(this.selectedIds?.has(task.id)),
                            colCards: cards,
                            activeTagKey,
                          },
                        ),
                      ),
                    ),
                );
            }),
          ),
      )
      .when(unlinkedAgents.length > 0, (el) =>
        el.child(
          h_flex()
            .h(32)
            .flex_none()
            .px(14)
            .gap(8)
            .items_center()
            .bg(t.chrome)
            .border_t(1)
            .border_color(t.border)
            .child(div().text_size(10.5).font_medium().text_color(t.dim).flex_none().child(tr(lang, "otherAgentsLabel")))
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .gap(6)
                .overflow_x_scrollbar()
                .children(
                  unlinkedAgents.map((a) => {
                    const st = STATUS_META[a.status];
                    const stColor = st ? (t[st.token] ?? t.dim) : t.dim;
                    return h_flex()
                      .id(`kb-unlinked-${a.address}`)
                      .h(22)
                      .px(8)
                      .gap(5)
                      .flex_none()
                      .items_center()
                      .rounded(6)
                      .bg(t.surface)
                      .border(1)
                      .border_color(a.status === "blocked" ? t.blocked : t.border)
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover).border_color(t.accent))
                      .active((s) => s.bg(t.selected).opacity(0.78))
                      .on_click(() => {
                        this.expandDock();
                        run("agent.focus", { terminal: a.address });
                      })
                      .tooltip(`${a.tab_name} · ${a.space_name}`)
                      .child(dot(stColor, 6))
                      .child(div().max_w(160).text_size(11).text_color(t.foreground).truncate().child(a.tab_name))
                      .child(div().max_w(100).text_size(10).text_color(t.dim).truncate().child(a.space_name));
                  }),
                ),
            ),
        ),
      )
      .child(
        div()
          .id("kb-batch-bar-shell")
          .w_full()
          .flex_none()
          .overflow_hidden()
          .h(multiActive ? 36 : 0)
          .opacity(multiActive ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 200, damping: 1 })
              .spring("opacity", { response: 150, damping: 1 }),
          )
          .when(multiActive, (inner) =>
            inner.child(
              this.batchTagOpen && selectedCount > 0
                ? h_flex()
                    .id("kb-batch-bar")
                    .h(36)
                    .flex_none()
                    .px(14)
                    .gap(6)
                    .items_center()
                    .bg(t.chrome)
                    .border_t(1)
                    .border_color(t.accent)
                    .child(
                      ghostIconBtn(
                        t,
                        "kb-batch-tag-back",
                        "mods/workspace-chrome/chevron-left.svg",
                        tr(lang, "batchTagBackTip"),
                        (_e, cx) => this.closeBatchTagMode(cx, true),
                        { size: 22, iconSize: 12, color: t.muted },
                      ),
                    )
                    .child(
                      div()
                        .text_size(11.5)
                        .font_semibold()
                        .text_color(t.foreground)
                        .flex_none()
                        .child(trCount(lang, selectedCount, "batchSelectedOne", "batchSelected", { n: selectedCount })),
                    )
                    .child(
                      h_flex()
                        .id("kb-batch-tag-input-box")
                        .w(176)
                        .h(24)
                        .px(7)
                        .gap(4)
                        .flex_none()
                        .items_center()
                        .rounded(6)
                        .bg(t.background)
                        .border(1)
                        .border_color(this.batchTagFocused ? t.accent : t.input)
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_key_down((e, cx) => {
                          if (e.key !== "escape") return;
                          this.closeBatchTagMode(cx, true);
                          cx.stop_propagation();
                        })
                        .child(div().text_size(11).font_medium().text_color(t.dim).flex_none().child("#"))
                        .child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .child(Input.new(this.activeBatchTagInput()).h(20).text_size(11).text_color(t.foreground)),
                        ),
                    )
                    .child(
                      cardPillBtn(
                        t,
                        "kb-batch-tag-apply",
                        tr(lang, "batchTagApplyBtn"),
                        batchTagClean ? tr(lang, "batchTagAddTip", { tag: batchTagClean }) : tr(lang, "batchTagBtnTip"),
                        (_e, cx) => this.submitBatchTagInput(cx),
                        { kind: "accent", disabled: !batchTagClean, h: 22, px: 8 },
                      ),
                    )
                    .when(tagCounts.length > 0, (el) =>
                      el
                        .child(div().w(1).h(14).bg(t.border).flex_none())
                        .child(
                          h_flex()
                            .flex_1()
                            .min_w(0)
                            .gap(4)
                            .items_center()
                            .overflow_x_scrollbar()
                            .children(
                              tagCounts.slice(0, 10).map((entry) => {
                                const allHave =
                                  selectedTasks.length > 0 &&
                                  selectedTasks.every((task) =>
                                    (task.tags ?? []).some((tg) => String(tg).toLowerCase() === entry.key),
                                  );
                                return tagPill(t, `kb-batch-quick-tag-${entry.key}`, entry.tag, {
                                  active: allHave,
                                  removable: allHave,
                                  h: 20,
                                  px: 6,
                                  maxW: 132,
                                  textSize: 10,
                                  radius: 5,
                                  bg: allHave ? t.raised : t.surface,
                                  tooltip: tr(lang, allHave ? "batchTagRemoveTip" : "batchTagAddTip", { tag: entry.tag }),
                                  onClick: (_e, cx) => {
                                    if (allHave) this.batchRemoveTagSelected(cx, entry.tag);
                                    else this.batchAddTagSelected(cx, entry.tag);
                                  },
                                });
                              }),
                            ),
                        ),
                    )
                    .when(tagCounts.length === 0, (el) => el.child(div().flex_1()))
                    .when(showInlineBatchUndo && this.undoStack.length > 0, (el) =>
                      el.child(
                        cardPillBtn(
                          t,
                          "kb-batch-undo",
                          tr(lang, "undoBtn"),
                          `${extLabel} · ${tr(lang, "undoTip")}`,
                          (_e, cx) => this.undoLastChange(cx),
                          { kind: "ghost", h: 22, px: 7 },
                        ),
                      ),
                    )
                    .when(showInlineBatchUndo && this.redoStack.length > 0, (el) =>
                      el.child(
                        cardPillBtn(
                          t,
                          "kb-batch-redo",
                          tr(lang, "redoBtn"),
                          `${extLabel} · ${tr(lang, "redoTip")}`,
                          (_e, cx) => this.redoLastChange(cx),
                          { kind: "ghost", h: 22, px: 7 },
                        ),
                      ),
                    )
                    .child(
                      ghostIconBtn(
                        t,
                        "kb-batch-exit",
                        "mods/workspace-chrome/x.svg",
                        tr(lang, "batchExitTip"),
                        (_e, cx) => this.clearMultiSelection(cx),
                        { size: 22, iconSize: 11 },
                      ),
                    )
                : h_flex()
                    .id("kb-batch-bar")
                    .h(36)
                    .flex_none()
                    .px(14)
                    .gap(batchLayout.gap)
                    .items_center()
                    .bg(t.chrome)
                    .border_t(1)
                    .border_color(t.accent)
                    .child(svg("mods/workspace-chrome/circle-check.svg").size(13).text_color(t.accent).flex_none())
                    .child(
                      div()
                        .text_size(11.5)
                        .font_semibold()
                        .text_color(t.foreground)
                        .flex_none()
                        .child(trCount(lang, selectedCount, "batchSelectedOne", "batchSelected", { n: selectedCount })),
                    )
                    .when(filtered.length > 0, (el) =>
                      el.child(
                        cardPillBtn(
                          t,
                          "kb-batch-select-all",
                          allVisibleSelected
                            ? tr(lang, "batchDeselectAll")
                            : tr(lang, "batchSelectAll", { n: filtered.length }),
                          allVisibleSelected
                            ? tr(lang, "batchDeselectAll")
                            : tr(lang, "batchSelectAll", { n: filtered.length }),
                          (_e, cx) => this.selectAllVisible(cx, filtered),
                          { kind: "ghost", h: 22, px: batchLayout.compactLabels ? 6 : 7 },
                        ),
                      ),
                    )
                    .child(div().w(1).h(14).bg(t.border).flex_none())
                    .child(
                      h_flex()
                        .flex_1()
                        .min_w(0)
                        .gap(batchLayout.gap)
                        .items_center()
                        .overflow_x_scrollbar()
                        .when(!batchLayout.hideGroupLabels, (el) =>
                          el.child(div().text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "batchMoveLabel"))),
                        )
                        .children(
                          COLUMNS.map((col) => {
                            const canMoveAny =
                              selectedCount > 0 && activeSelectedIds.some((id) => byId.get(id)?.column !== col.key);
                            return cardPillBtn(
                              t,
                              `kb-batch-move-${col.key}`,
                              tr(lang, batchColumnKeys[col.key]),
                              tr(lang, "moveTo", { col: tr(lang, col.labelKey) }),
                              (_e, cx) => this.batchMoveSelected(cx, col.key),
                              { kind: "ghost", disabled: !canMoveAny, h: 22, px: batchLayout.compactLabels ? 6 : 7 },
                            );
                          }),
                        )
                        .child(div().w(1).h(14).bg(t.border).flex_none())
                        .when(!batchLayout.hideGroupLabels, (el) =>
                          el.child(div().text_size(10.5).text_color(t.dim).flex_none().child(tr(lang, "batchPriorityLabel"))),
                        )
                        .children(
                          PRIORITIES.map((pr) => {
                            const canSetAny =
                              selectedCount > 0 && activeSelectedIds.some((id) => byId.get(id)?.priority !== pr.key);
                            const kind = pr.key === "high" ? "blocked" : pr.key === "medium" ? "warn" : "ghost";
                            return cardPillBtn(
                              t,
                              `kb-batch-prio-${pr.key}`,
                              tr(lang, pr.shortKey),
                              tr(lang, "batchSetPriorityTip", { prio: tr(lang, pr.labelKey) }),
                              (_e, cx) => this.batchSetPrioritySelected(cx, pr.key),
                              { kind, disabled: !canSetAny, h: 22, px: 7 },
                            );
                          }),
                        )
                        .child(div().w(1).h(14).bg(t.border).flex_none())
                        .child(
                          cardPillBtn(
                            t,
                            "kb-batch-tag-open",
                            h_flex()
                              .gap(3)
                              .items_center()
                              .child(div().text_color(selectedCount > 0 ? t.accent : t.dim).child("#"))
                              .when(!batchLayout.compactLabels, (el) => el.child(tr(lang, "batchTagBtn"))),
                            tr(lang, "batchTagBtnTip"),
                            (_e, cx) => this.openBatchTagMode(cx),
                            { kind: "ghost", disabled: selectedCount === 0, h: 22, px: 7 },
                          ),
                        ),
                    )
                    .child(
                      cardPillBtn(
                        t,
                        "kb-batch-archive",
                        h_flex()
                          .gap(4)
                          .items_center()
                          .child(svg("mods/workspace-chrome/archive.svg").size(11).flex_none())
                          .when(!batchLayout.compactLabels, (el) => el.child(tr(lang, "batchArchiveBtn"))),
                        tr(lang, "batchArchiveTip"),
                        (_e, cx) => this.batchArchiveSelected(cx),
                        { kind: "accent", disabled: selectedCount === 0, h: 22, px: batchLayout.compactLabels ? 7 : 8 },
                      ),
                    )
                    .child(
                      cardPillBtn(
                        t,
                        "kb-batch-delete",
                        this.confirmBatchDelete
                          ? trCount(lang, selectedCount, "batchConfirmDeleteOne", "batchConfirmDelete", { n: selectedCount })
                          : tr(lang, "batchDeleteBtn"),
                        tr(lang, "batchDeleteTip"),
                        (_e, cx) => this.batchDeleteSelected(cx),
                        {
                          kind: this.confirmBatchDelete ? "blocked" : "warn",
                          disabled: selectedCount === 0,
                          h: 22,
                          px: batchLayout.compactLabels ? 7 : 8,
                        },
                      ),
                    )
                    .when(showInlineBatchUndo && this.undoStack.length > 0, (el) =>
                      el.child(
                        cardPillBtn(
                          t,
                          "kb-batch-undo",
                          tr(lang, "undoBtn"),
                          `${extLabel} · ${tr(lang, "undoTip")}`,
                          (_e, cx) => this.undoLastChange(cx),
                          { kind: "ghost", h: 22, px: 7 },
                        ),
                      ),
                    )
                    .when(showInlineBatchUndo && this.redoStack.length > 0, (el) =>
                      el.child(
                        cardPillBtn(
                          t,
                          "kb-batch-redo",
                          tr(lang, "redoBtn"),
                          `${extLabel} · ${tr(lang, "redoTip")}`,
                          (_e, cx) => this.redoLastChange(cx),
                          { kind: "ghost", h: 22, px: 7 },
                        ),
                      ),
                    )
                    .child(
                      ghostIconBtn(
                        t,
                        "kb-batch-exit",
                        "mods/workspace-chrome/x.svg",
                        tr(lang, "batchExitTip"),
                        (_e, cx) => this.clearMultiSelection(cx),
                        { size: 22, iconSize: 11 },
                      ),
                    ),
            ),
          ),
      )
      .child(
        (() => {
          const starterCount = allTasks.filter((task) => task?.starter === true).length;
          const showStarterStrip = starterCount > 0 && !this.starterStripDismissed && !multiActive;
          return div()
            .id("kb-starter-strip-shell")
            .w_full()
            .flex_none()
            .overflow_hidden()
            .h(showStarterStrip ? 32 : 0)
            .opacity(showStarterStrip ? 1 : 0)
            .when(smooth, (el) =>
              el
                .spring("height", { response: 220, damping: 1 })
                .spring("opacity", { response: 160, damping: 1 }),
            )
            .when(showStarterStrip, (inner) =>
              inner.child(
                h_flex()
                  .id("kb-starter-strip")
                  .h(32)
                  .flex_none()
                  .px(14)
                  .gap(8)
                  .items_center()
                  .bg(t.chrome)
                  .border_t(1)
                  .border_color(t.border)
                  .child(dot(t.dim, 6))
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .text_size(11)
                      .text_color(t.muted)
                      .truncate()
                      .child(trCount(lang, starterCount, "starterBannerLabelOne", "starterBannerLabel", { n: starterCount })),
                  )
                  .child(
                    cardPillBtn(
                      t,
                      "kb-clear-starter",
                      tr(lang, "clearStarterBtn"),
                      tr(lang, "clearStarterTip"),
                      (_e, cx) => this.clearStarterSamples(cx),
                      { h: 20, px: 8 },
                    ),
                  )
                  .child(
                    ghostIconBtn(
                      t,
                      "kb-starter-strip-dismiss",
                      "mods/workspace-chrome/x.svg",
                      tr(lang, "dismissTip"),
                      (_e, cx) => {
                        this.starterStripDismissed = true;
                        cx.notify();
                      },
                      { size: 22, iconSize: 11 },
                    ),
                  ),
              ),
            );
        })(),
      )
      .child(
        div()
          .id("kb-external-notice-shell")
          .w_full()
          .flex_none()
          .overflow_hidden()
          .h(showStandaloneUndoBanner ? 32 : 0)
          .opacity(showStandaloneUndoBanner ? 1 : 0)
          .when(smooth, (el) =>
            el
              .spring("height", { response: 220, damping: 1 })
              .spring("opacity", { response: 160, damping: 1 }),
          )
          .when(showStandaloneUndoBanner, (inner) =>
            inner.child(
              h_flex()
                .id("kb-external-notice")
                .h(32)
                .flex_none()
                .px(14)
                .gap(8)
                .items_center()
                .bg(t.chrome)
                .border_t(1)
                .border_color(t.border)
                .child(dot(t.accent, 6))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_size(11)
                    .text_color(t.muted)
                    .truncate()
                    .child(extLabel),
                )
                .when(this.undoStack.length > 0, (el) =>
                  el.child(
                    cardPillBtn(
                      t,
                      "kb-external-undo",
                      tr(lang, "undoBtn"),
                      tr(lang, "undoTip"),
                      (_e, cx) => this.undoLastChange(cx),
                      { kind: "accent", h: 20, px: 8 },
                    ),
                  ),
                )
                .when(this.redoStack.length > 0, (el) =>
                  el.child(
                    cardPillBtn(
                      t,
                      "kb-external-redo",
                      tr(lang, "redoBtn"),
                      tr(lang, "redoTip"),
                      (_e, cx) => this.redoLastChange(cx),
                      { h: 20, px: 8 },
                    ),
                  ),
                )
                .child(
                  ghostIconBtn(
                    t,
                    "kb-external-dismiss",
                    "mods/workspace-chrome/x.svg",
                    tr(lang, "dismissTip"),
                    (_e, cx) => this.dismissUndoBanner(cx),
                    { size: 22, iconSize: 11 },
                  ),
                ),
            ),
          ),
      );
  }

  render(cx) {
    const t = theme();
    if (this.role === "header") return renderHeader(this, t, cx);
    if (this.role === "space-picker") return renderSpacePicker(this, t);
    if (this.role === "card-menu") return renderCardMenu(this, t);
    if (this.role === "terminals") return renderTerminalsBar(this, t);
    if (this.role === "pane") return renderPaneHeader(this, t);
    if (this.role === "editor") return renderEditor(this, t, cx);
    if (this.role === "ai-planner") return renderAiPlanner(this, t, cx);
    if (this.role === "quick-look") return renderQuickLook(this, t, cx);
    if (this.role === "handoff") return renderHandoff(this, t, cx);
    if (this.role === "archive") return renderArchive(this, t, cx);
    if (this.role === "shortcuts") return renderShortcuts(this, t);
    return this.renderBoard(t, cx);
  }
}
