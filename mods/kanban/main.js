// Herdr Kanban — Pure native GPUI task board & stacked terminal dock.
// Invariants: zero network requests, zero exec/hc calls, zero third-party deps, pure local JSON storage.

import { View } from "gpui-kit";
import { InputState, TextareaState, ScrollHandle } from "gpui-base";
import {
  spaces,
  panes,
  terminals,
  props,
  run,
  theme,
  layout,
  settings,
  knownAgents,
  openOverlay,
  closeOverlay,
  pickFolder,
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
import { tr } from "./i18n.js";
import {
  COLUMNS,
  emptyStore,
  cloneStoreSnapshot,
  hasStoreContentChanged,
  pushUndoEntry,
  popUndoEntry,
  moveOrReorderTask,
  hasActiveFilters,
  normalizeWorkspaceMode,
  fingerprintText,
  summarizeStoreDiff,
  normalizeAiPlanMode,
  buildAiPlannerPrompt,
  hasExceededDragDeadzone,
  resolveEffectiveDensity,
  buildNewMenuChoices,
  countOpenTasksBySpace,
  pickDefaultReviewer,
  normalizeTags,
  normalizeSubtasks,
  normalizeTemplates,
  parseTagsInput,
  parseQuickAddInput,
  isTaskVisibleUnderFilters,
  resolveEditorCreateDefaults,
  buildTerminalMenuItems,
} from "./store.js";
import {
  computeNewMenuLayout,
  computeSpacePickerLayout,
  SPACE_PICKER_ROW_HEIGHT,
  SPACE_PICKER_ROW_GAP,
  SPACE_PICKER_VIEWPORT_CHROME_OFFSET,
  computeRowRevealScrollY,
  computeCardMenuWidth,
  computeCardMenuHeight,
  CARD_MENU_ROW_HEIGHT,
  CARD_MENU_PADDING_Y,
} from "./layout-math.js";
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
  NEW_MENU_OPEN_KEY,
  NEW_MENU_CLOSED_AT_KEY,
  WELCOME_SEEN_KEY,
  OPEN_FOLDER_REQ_KEY,
  AI_AGENT_KEY,
  SELECT_TASK_KEY,
  TOGGLE_SELECT_TASK_KEY,
  normSlash,
  headerMacInset,
  storePath,
  getLang,
  undoActionLabel,
  readLayoutOptions,
  isSmoothMotion,
  findNode,
  spaceFolderOf,
  cachedExecutors,
  readStore,
  mutateStore,
  createSpringScrollState,
  createHorizontalScrollState,
  disposeSpringScrollState,
  planPaneClose,
} from "./ui.js";
import { renderHeader, renderSpacePicker, renderNewMenu, renderTerminalsBar, renderPaneHeader } from "./chrome.js";
import { renderEditor, renderAiPlanner } from "./editor.js";
import { renderCardMenu, renderArchive, renderHandoff, renderQuickLook, renderShortcuts, renderConfirm, renderTerminalMenu, renderRenamePane } from "./overlays.js";
import { renderBoard } from "./board.js";
import { batchMethods } from "./batch.js";
import { actionMethods } from "./actions.js";
export default class Kanban extends View {
  init(_p, cx) {
    const initProps = props() ?? {};
    this.role = initProps.role ?? (initProps.tab === "pane" ? "terminal-menu" : "board");
    this.store = emptyStore();
    this.loading = false;
    this.disposed = false;
    this.lastRev = shared(REV_KEY) ?? 0;
    this.lastSearchFocus = shared(FOCUS_SEARCH_KEY) ?? 0;
    this.lastBoardFocus = shared(FOCUS_BOARD_KEY) ?? 0;

    const activeMachine = spaces().find((s) => s.active)?.machine ?? null;
    this.executors = cachedExecutors(activeMachine);
    this.executorsMachine = activeMachine ?? "";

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
    if (this.role === "terminals") {
      this.dockTabsScroll = createHorizontalScrollState();
      if (!checking()) setShared(NEW_MENU_OPEN_KEY, null);
    }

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
      this.cardMenuCursor = -1;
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
      const p = props() ?? {};
      const allSpaces = spaces();
      const activeIdx = allSpaces.findIndex((s) => s.active);
      this.spaceCursor = activeIdx >= 0 ? activeIdx : 0;
      this.spaceKeyNav = false;
      this.spaceScroll = createSpringScrollState();
      if (activeIdx > 0 && allSpaces.length > 6) {
        const fallbackSpec = computeSpacePickerLayout({ spaceCount: allSpaces.length });
        const cardH = Number(p.cardHeight) || fallbackSpec.cardHeight;
        const viewportH = Math.max(SPACE_PICKER_ROW_HEIGHT, cardH - SPACE_PICKER_VIEWPORT_CHROME_OFFSET);
        const contentH = allSpaces.length * SPACE_PICKER_ROW_HEIGHT + (allSpaces.length - 1) * SPACE_PICKER_ROW_GAP + 4;
        this.spaceScroll.y = computeRowRevealScrollY({
          scrollY: 0,
          maxScroll: Math.max(0, contentH - viewportH),
          rowIndex: activeIdx,
          rowHeight: SPACE_PICKER_ROW_HEIGHT,
          rowGap: SPACE_PICKER_ROW_GAP,
          topPad: 2,
          viewportHeight: viewportH,
          edgeMargin: 6,
        });
      }
      this.popupRevealed = checking() || !isSmoothMotion();
      if (!this.popupRevealed) {
        cx.timer.after(0, (cx) => {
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

    if (this.role === "new-menu") {
      const p = props() ?? {};
      this.executors = Array.isArray(p.executors) && p.executors.length > 0 ? p.executors : cachedExecutors(activeMachine);
      this.executorsFailed = false;
      this.newMenuCursor = -1;
      this.newMenuScrollState = createSpringScrollState();
      this.popupRevealed = checking() || !isSmoothMotion();
      if (!this.popupRevealed) {
        cx.timer.after(0, (cx) => {
          if (!this.disposed) {
            this.popupRevealed = true;
            cx.notify();
          }
        });
      }
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.refreshExecutors(cx, activeMachine);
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
      this.subtasks = normalizeSubtasks(existing?.subtasks);
      this.subtaskDraft = "";
      this.subtaskFocused = false;
      this.templates = normalizeTemplates(p.templates);
      this.templateNameOpen = false;
      this.templateNameDraft = "";
      this.templateNameFocused = false;
      this.templateBusy = false;
      this.editorTemplatesScroll = createHorizontalScrollState();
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

      this.subtaskInput = InputState.new({ value: "", placeholder: tr(lang, "subtaskPlaceholder") });
      this.subtaskInput.on("change", (_e, cx) => {
        this.subtaskDraft = this.subtaskInput.value();
        cx.notify();
      });
      this.subtaskInput.on("submit", (_e, cx) => this.addEditorSubtask(cx));
      this.subtaskInput.on("focus", (_e, cx) => { this.subtaskFocused = true; cx.notify(); });
      this.subtaskInput.on("blur", (_e, cx) => { this.subtaskFocused = false; cx.notify(); });

      this.templateNameInput = InputState.new({ value: "", placeholder: tr(lang, "templateNamePlaceholder") });
      this.templateNameInput.on("change", (_e, cx) => {
        this.templateNameDraft = this.templateNameInput.value();
        this.error = "";
        cx.notify();
      });
      this.templateNameInput.on("submit", (_e, cx) => this.saveEditorAsTemplate(cx));
      this.templateNameInput.on("focus", (_e, cx) => { this.templateNameFocused = true; cx.notify(); });
      this.templateNameInput.on("blur", (_e, cx) => { this.templateNameFocused = false; cx.notify(); });

      this.handle = cx.focus_handle();
      this.titleInput.focus();
      cx.timer.after(100, () => {
        if (!this.disposed) this.titleInput?.focus();
      });
      if (!checking()) this.refreshExecutors(cx, activeMachine);
      return;
    }

    if (this.role === "shortcuts" || this.role === "confirm") {
      if (props()?.skipBoardRefocus) this.skipBoardRefocusOnClose = true;
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }

    if (this.role === "terminal-menu") {
      this.termMenuCursor = 0;
      this.skipBoardRefocusOnClose = true;
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }

    if (this.role === "rename-pane") {
      const p = props() ?? {};
      const lang = getLang();
      this.skipBoardRefocusOnClose = true;
      this.renameText = String(p.value ?? "");
      this.renameFocused = true;
      this.renameInput = InputState.new({ value: this.renameText, placeholder: tr(lang, "renamePanePlaceholder") });
      if (this.renameText && typeof this.renameInput.set_selected_range === "function") {
        this.renameInput.set_selected_range({ start: 0, end: this.renameText.length });
      }
      this.renameInput.on("change", (_e, cx) => {
        this.renameText = this.renameInput.value();
        cx.notify();
      });
      this.renameInput.on("submit", () => this.submitRenamePane());
      this.renameInput.on("focus", (_e, cx) => { this.renameFocused = true; cx.notify(); });
      this.renameInput.on("blur", (_e, cx) => { this.renameFocused = false; cx.notify(); });
      this.handle = cx.focus_handle();
      this.renameInput.focus();
      cx.timer.after(80, () => {
        if (!this.disposed) this.renameInput?.focus();
      });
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

      const aiPlaceholderKeys = {
        plan: "aiPlanPlaceholderPlan",
        organize: "aiPlanPlaceholderOrganize",
        repo: "aiPlanPlaceholderRepo",
      };
      this.aiInputs = Object.fromEntries(
        ["plan", "organize", "repo"].map((m) => [
          m,
          TextareaState.new({ value: "", placeholder: tr(lang, aiPlaceholderKeys[m]), rows: 5 }),
        ]),
      );
      for (const [modeKey, inp] of Object.entries(this.aiInputs)) {
        inp.on("change", (_e, cx) => {
          const val = inp.value();
          this.aiText = val;
          for (const [otherKey, otherInp] of Object.entries(this.aiInputs ?? {})) {
            if (otherKey !== modeKey && otherInp.value() !== val) otherInp.set_value(val);
          }
          this.aiError = "";
          cx.notify();
        });
        inp.on("focus", (_e, cx) => { this.aiFocused = true; cx.notify(); });
        inp.on("blur", (_e, cx) => { this.aiFocused = false; cx.notify(); });
      }
      this.aiInput = this.activeAiInput();

      this.handle = cx.focus_handle();
      cx.timer.after(100, () => {
        if (!this.disposed) this.activeAiInput()?.focus();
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
      this.tagBarScroll = createHorizontalScrollState();
      this.unlinkedAgentsScroll = createHorizontalScrollState();
      this.batchTagScroll = createHorizontalScrollState();
      this.batchActionsScroll = createHorizontalScrollState();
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
          if (this.disposed) return;
          if (cmd === "new") this.openEditor(null);
          else if (cmd === "ai_plan") this.openAiPlanner();
          else if (cmd === "search") setShared(FOCUS_SEARCH_KEY, Date.now() + Math.random());
          else if (cmd === "spaces") this.toggleSpacePicker();
          else if (cmd === "focus") this.boardHandle?.focus();
          else if (cmd === "shortcuts") this.openShortcutsOverlay();
          else if (cmd === "select_mode") this.toggleSelectMode(cx);
          else if (cmd === "archive") this.openArchive();
          else if (cmd === "export_markdown") this.exportCurrentBoardMarkdown(cx);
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
          if (!this.disposed) cx.notify();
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
    if (this.role === "new-menu" && !checking()) {
      const overlayId = props()?.overlay;
      const openId = shared(NEW_MENU_OPEN_KEY);
      if (!openId || !overlayId || openId === overlayId || openId === "open") {
        setShared(NEW_MENU_OPEN_KEY, null);
      }
      setShared(NEW_MENU_CLOSED_AT_KEY, Date.now());
    }
    if (this.role === "board" && !checking()) {
      setBadge(null);
      setWindowTitle(null);
    }
    const overlayRoles = ["editor", "ai-planner", "quick-look", "handoff", "archive", "shortcuts", "confirm", "card-menu", "space-picker", "new-menu"];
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
    disposeSpringScrollState(this.newMenuScrollState);
    disposeSpringScrollState(this.spaceScroll);
    disposeSpringScrollState(this.dockTabsScroll);
    disposeSpringScrollState(this.tagBarScroll);
    disposeSpringScrollState(this.unlinkedAgentsScroll);
    disposeSpringScrollState(this.batchTagScroll);
    disposeSpringScrollState(this.batchActionsScroll);
    disposeSpringScrollState(this.editorTemplatesScroll);
    this.quickAddOpen = false;
    this.quickAddFocused = false;
    this.quickAddSaving = false;
    for (const ref of ["quickAddInputs", "batchTagInputs", "searchInputs", "aiInputs", "titleInput", "descInput", "tagsInput", "subtaskInput", "templateNameInput", "handoffInput", "archiveSearchInput", "renameInput"]) {
      const holder = this[ref];
      if (!holder) continue;
      const list =
        ref === "quickAddInputs" || ref === "batchTagInputs" || ref === "searchInputs" || ref === "aiInputs"
          ? Object.values(holder)
          : [holder];
      for (const inp of list) {
        try { inp.release(); } catch {}
      }
      this[ref] = null;
    }
    this.aiInput = null;
  }

  refreshExecutors(cx, machine = null) {
    if (checking()) return;
    const where = machine ?? "";
    if (this.executors.length === 0) this.executorsLoading = true;
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: machine });
        if (this.disposed) return;
        if (Array.isArray(list)) {
          this.executors = list;
          this.executorsMachine = where;
          this.executorsFailed = false;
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
        if (!this.disposed) this.executorsFailed = true;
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
        if (this.disposed) return;
        if (corrupt) {
          if (this.role === "board" && raw !== this.lastKnownRaw) {
            this.lastKnownRaw = raw;
            notify({ title: tr(getLang(), "errCorruptTitle"), body: tr(getLang(), "errCorruptBody"), level: "error" });
          }
          return;
        }
        const mutation = shared(LAST_MUTATION_KEY);
        this.applyLoadedStore(data, raw, cx, {
          rev: revAtStart,
          meta: mutation?.rev === revAtStart ? mutation : null,
        });
      } finally {
        this.loading = false;
        if (this.disposed) return;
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
      if (this.selectedIds.size === 0 && this.batchTagOpen) {
        this.batchTagOpen = false;
        this.batchTagFocused = false;
      }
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
          this.syncEmptySelectionState?.();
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
    const lang = getLang();
    const cardWidth = computeCardMenuWidth(lang);
    const cardHeight = computeCardMenuHeight({ task, live });
    openOverlay({
      mod: "kanban",
      kind: "popup",
      at: "pointer",
      width: cardWidth,
      height: cardHeight,
      props: {
        role: "card-menu",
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
      height: task ? 696 : 668,
      props: {
        role: "editor",
        task,
        initialTitle,
        initialTags: Array.isArray(extra?.initialTags) ? extra.initialTags : [],
        initialPriority: typeof extra?.initialPriority === "string" ? extra.initialPriority : "",
        allTasks: Array.isArray(allTasks) ? allTasks : this.store.tasks,
        executors: this.executors,
        templates: this.store?.templates ?? [],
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
      height: 736,
      props: { role: "shortcuts" },
    });
  }

  requestCloseAction(plan, opts = null) {
    if (!plan) return;
    if (plan.confirm) {
      openOverlay({
        mod: "kanban",
        kind: "dialog",
        width: 420,
        height: 174,
        props: {
          role: "confirm",
          confirm: plan.confirm,
          command: plan.command,
          ...(opts?.skipBoardRefocus ? { skipBoardRefocus: true } : {}),
        },
      });
      return;
    }
    if (plan.command?.name) run(plan.command.name, plan.command.args ?? {});
  }

  openTerminalMenu(paneId, terminalAddr = null) {
    if (!paneId && !terminalAddr) return;
    const target = { pane: paneId ?? "", terminal: terminalAddr ?? "" };
    const items = buildTerminalMenuItems({ target, panes: panes(), terminals: terminals() });
    if (items.length === 0) return;
    const dividers = items.filter((item) => item.dividerBefore).length;
    const height = items.length * CARD_MENU_ROW_HEIGHT + dividers * 9 + CARD_MENU_PADDING_Y * 2;
    openOverlay({
      mod: "kanban",
      kind: "popup",
      at: "pointer",
      width: 232,
      height,
      props: {
        tab: "pane",
        target,
      },
    });
  }

  openRenamePane(paneId, currentValue = "") {
    if (!paneId) return;
    openOverlay({
      mod: "kanban",
      kind: "dialog",
      width: 420,
      height: 224,
      props: {
        role: "rename-pane",
        pane: paneId,
        value: String(currentValue ?? ""),
      },
    });
  }

  submitRenamePane() {
    const p = props() ?? {};
    const paneId = p.pane;
    const nextName = String(this.renameText ?? "").trim();
    closeOverlay(p.overlay);
    if (paneId) run("pane.rename", { pane: paneId, name: nextName });
  }

  activateTerminalMenuItem(item, menuProps = null) {
    if (!item) return;
    const p = menuProps ?? props() ?? {};
    const tg = p.target ?? {};
    this.skipBoardRefocusOnClose = true;
    closeOverlay(p.overlay);
    if (item.kind === "rename") {
      const paneInfo = panes().find((pane) => pane?.pane === tg.pane) ?? null;
      this.openRenamePane(tg.pane, paneInfo?.name ?? "");
      return;
    }
    if (item.kind === "close") {
      const plan = planPaneClose(tg.pane);
      this.requestCloseAction(plan, { skipBoardRefocus: true });
      return;
    }
    if (item.command) run(item.command, item.args ?? {});
  }

  activeAiInput() {
    const m = normalizeAiPlanMode(this.aiMode);
    return this.aiInputs?.[m] ?? this.aiInputs?.plan ?? this.aiInput ?? null;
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
    const openId = shared(NEW_MENU_OPEN_KEY);
    if (openId) {
      if (typeof openId === "string" && openId !== "open") closeOverlay(openId);
      if (!checking()) {
        setShared(NEW_MENU_OPEN_KEY, null);
        setShared(NEW_MENU_CLOSED_AT_KEY, Date.now());
      }
      return;
    }
    const closedAt = Number(shared(NEW_MENU_CLOSED_AT_KEY) ?? 0);
    if (bounds && closedAt > 0 && Date.now() - closedAt < 180) return;

    const activeMachine = spaces().find((s) => s.active)?.machine ?? null;
    const cached = cachedExecutors(activeMachine);
    const { choices } = buildNewMenuChoices(cached, false);
    const root = layout();
    const boardWeight = findNode(root, "kanban-board")?.size?.weight ?? null;
    const workspaceWeight = findNode(root, "workspace")?.size?.weight ?? null;
    const spec = computeNewMenuLayout({
      choiceCount: cached.length > 0 ? choices.length : 6,
      bounds,
      zoom: Number(settings()?.zoom) || 1,
      mode: this.currentWorkspaceMode(),
      boardWeight,
      workspaceWeight,
    });
    const id = openOverlay({
      mod: "kanban",
      kind: "popup",
      frame: "none",
      ...(spec.at ? { at: spec.at } : {}),
      width: spec.overlayWidth,
      height: spec.overlayHeight,
      props: {
        role: "new-menu",
        cardWidth: spec.cardWidth,
        cardHeight: spec.cardHeight,
        padLeft: spec.padLeft,
        padRight: spec.padRight,
        padTop: spec.padTop,
        padBottom: spec.padBottom,
        placement: spec.placement,
        executors: cached,
      },
    });
    if (!checking()) setShared(NEW_MENU_OPEN_KEY, id || "open");
  }

  activateNewMenuEntry(entry, overlayId) {
    if (!entry || entry.enabled === false) return;
    const activeSpace = spaces().find((s) => s.active) ?? null;
    const paneList = panes();
    const folder = paneList.find((p) => p.focused)?.cwd || spaceFolderOf(activeSpace, paneList) || undefined;
    this.skipBoardRefocusOnClose = true;
    closeOverlay(overlayId);
    if (entry.kind === "terminal") {
      this.expandDock();
      run("tab.new", activeSpace ? { space: activeSpace.id } : {});
    } else if (entry.kind === "agent" && entry.agent && Array.isArray(entry.agent.run) && entry.agent.run.length > 0) {
      this.expandDock();
      run("tab.new", { ...(activeSpace ? { space: activeSpace.id } : {}), argv: entry.agent.run });
    } else if (entry.kind === "new_space") {
      run("space.new");
    } else if (entry.kind === "new_worktree" && activeSpace) {
      openOverlay({
        mod: "worktree",
        kind: "dialog",
        width: 460,
        height: 280,
        props: { space: activeSpace.id, ...(folder ? { folder } : {}), action: "new" },
      });
    } else if (entry.kind === "open_worktree" && activeSpace) {
      openOverlay({
        mod: "worktree",
        kind: "dialog",
        width: 560,
        height: 480,
        props: { space: activeSpace.id, ...(folder ? { folder } : {}), action: "open" },
      });
    }
  }

  moveTask(cx, taskId, targetCol, beforeTaskId = null, overlayId = null, options = null) {
    if (overlayId) {
      if (this.menuBusy) return;
      this.menuBusy = true;
    }
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let blocked = [];
        const updated = await mutateStore((data) => {
          const res = moveOrReorderTask(data, taskId, targetCol, beforeTaskId, Date.now(), options);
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

  render(cx) {
    const t = theme();
    if (this.role === "header") return renderHeader(this, t, cx);
    if (this.role === "space-picker") return renderSpacePicker(this, t);
    if (this.role === "new-menu") return renderNewMenu(this, t);
    if (this.role === "card-menu") return renderCardMenu(this, t);
    if (this.role === "terminals") return renderTerminalsBar(this, t);
    if (this.role === "pane") return renderPaneHeader(this, t);
    if (this.role === "editor") return renderEditor(this, t, cx);
    if (this.role === "ai-planner") return renderAiPlanner(this, t, cx);
    if (this.role === "quick-look") return renderQuickLook(this, t, cx);
    if (this.role === "handoff") return renderHandoff(this, t, cx);
    if (this.role === "archive") return renderArchive(this, t, cx);
    if (this.role === "shortcuts") return renderShortcuts(this, t);
    if (this.role === "confirm") return renderConfirm(this, t);
    if (this.role === "terminal-menu") return renderTerminalMenu(this, t);
    if (this.role === "rename-pane") return renderRenamePane(this, t);
    return renderBoard(this, t, cx);
  }
}

Object.assign(Kanban.prototype, batchMethods, actionMethods);
