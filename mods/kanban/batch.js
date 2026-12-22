import { run, shared, setShared, checking, notify } from "herdr";
import { tr, trCount } from "./i18n.js";
import {
  COLUMNS,
  unmetDepsOf,
  moveBoardSelection,
  normalizeTags,
  normalizeNavKey,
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
  planWithinColumnReorder,
} from "./store.js";
import { REV_KEY, FOCUS_SEARCH_KEY, getLang, closeLinkedTerminals, mutateStore } from "./ui.js";

export const batchMethods = {
  resetBatchDeleteConfirm() {
    try { this.confirmBatchDeleteTimer?.cancel?.(); } catch {}
    this.confirmBatchDeleteTimer = null;
    this.confirmBatchDelete = false;
  },

  syncEmptySelectionState() {
    if (this.selectedIds?.size === 0) {
      this.batchTagOpen = false;
      this.batchTagFocused = false;
    }
  },

  activeBatchTagInput() {
    return this.batchTagInputs?.[getLang()] ?? this.batchTagInputs?.en ?? null;
  },

  clearBatchTagDraft() {
    for (const inp of Object.values(this.batchTagInputs ?? {})) {
      try { inp.set_value(""); } catch {}
    }
  },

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
  },

  closeBatchTagMode(cx = null, refocusBoard = false) {
    try { this.batchTagFocusTimer?.cancel?.(); } catch {}
    this.batchTagFocusTimer = null;
    this.batchTagOpen = false;
    this.batchTagFocused = false;
    if (refocusBoard && !this.disposed) this.boardHandle?.focus();
    if (cx && !this.disposed) cx.notify();
  },

  submitBatchTagInput(cx) {
    const raw = String(this.activeBatchTagInput()?.value() ?? "").trim();
    const clean = normalizeTags([raw])[0] ?? "";
    if (!clean || this.selectedIds.size === 0) return;
    this.batchAddTagSelected(cx, clean, true);
  },

  clearMultiSelection(cx = null) {
    this.selectedIds?.clear?.();
    this.selectMode = false;
    this.selectionAnchorId = null;
    this.selectionAnchorCol = null;
    this.resetBatchDeleteConfirm();
    this.closeBatchTagMode(null, false);
    this.clearBatchTagDraft();
    if (cx && !this.disposed) cx.notify();
  },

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
    this.syncEmptySelectionState();
    cx?.notify?.();
  },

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
  },

  toggleCardSelection(cx, task, colVisibleCards = [], shift = false) {
    if (!task) return;
    this.resetBatchDeleteConfirm();
    if (shift && this.selectionAnchorId && this.selectionAnchorCol === task.column && colVisibleCards.length > 0) {
      const rangeIds = computeRangeSelection(colVisibleCards, this.selectionAnchorId, task.id);
      for (const id of rangeIds) this.selectedIds.add(id);
      this.selectedTaskId = task.id;
      if (this.selectedIds.size > 0) this.selectMode = true;
      this.syncEmptySelectionState();
      cx?.notify?.();
      return;
    }
    if (this.selectedIds.has(task.id)) this.selectedIds.delete(task.id);
    else this.selectedIds.add(task.id);
    this.selectionAnchorId = task.id;
    this.selectionAnchorCol = task.column;
    this.selectedTaskId = task.id;
    if (this.selectedIds.size > 0) this.selectMode = true;
    this.syncEmptySelectionState();
    cx?.notify?.();
  },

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
    this.syncEmptySelectionState();
    cx?.notify?.();
  },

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
  },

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
  },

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
  },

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
  },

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
  },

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
  },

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
  },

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
          try { closeLinkedTerminals(result.archivedTasks); } catch {}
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
  },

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
          try { closeLinkedTerminals(result.removedTasks); } catch {}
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
  },

  handleBoardKeyDown(e, cx, filtered, liveByTaskId, byId) {
    if ((this.quickAddOpen && this.quickAddFocused) || (this.batchTagOpen && this.batchTagFocused)) return;

    const mod = Boolean(e.modifiers?.control || e.modifiers?.platform);
    const shift = Boolean(e.modifiers?.shift);
    const alt = Boolean(e.modifiers?.alt);
    const key = normalizeNavKey(e.key);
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
    if (mod && shift && key === "c") {
      this.exportCurrentBoardMarkdown(cx, { tasks: filtered });
      cx.stop_propagation();
      return;
    }
    if (mod && !shift && key === "a") {
      this.selectAllVisible(cx, filtered);
      cx.stop_propagation();
      return;
    }
    if (alt && !mod && !shift && (key === "up" || key === "k" || key === "down" || key === "j")) {
      const altSelectedTask = filtered.find((task) => task.id === this.selectedTaskId) ?? null;
      if (altSelectedTask) {
        const visibleColIds = filtered
          .filter((t) => t.column === altSelectedTask.column)
          .map((t) => t.id);
        const delta = key === "up" || key === "k" ? -1 : 1;
        const plan = planWithinColumnReorder(this.store?.tasks ?? [], altSelectedTask.id, delta, visibleColIds);
        if (plan) {
          this.moveTask(
            cx,
            altSelectedTask.id,
            plan.targetCol,
            plan.beforeTaskId,
            null,
            plan.appendToEnd ? { appendToEnd: true } : null,
          );
          this.colScrollHandles?.[plan.targetCol]?.scroll_to_item(plan.nextRowIdx);
        }
      }
      cx.stop_propagation();
      return;
    }
    if (mod || alt) return;

    const selectedTask = filtered.find((task) => task.id === this.selectedTaskId) ?? null;
    const selectedLive = selectedTask ? liveByTaskId.get(selectedTask.id) ?? null : null;
    const selectedUnmet = selectedTask ? unmetDepsOf(selectedTask, byId) : [];

    if (shift && (key === "left" || key === "h" || key === "right" || key === "l")) {
      const delta = key === "left" || key === "h" ? -1 : 1;
      if (this.selectedIds.size > 0) this.batchStepSelected(cx, delta);
      else if (selectedTask) this.stepTask(cx, selectedTask, delta);
      cx.stop_propagation();
      return;
    }

    if (shift && (key === "down" || key === "j" || key === "up" || key === "k")) {
      const columnsCards = COLUMNS.map((col) => filtered.filter((task) => task.column === col.key));
      const target = moveBoardSelection(columnsCards, this.selectedTaskId, key === "down" || key === "j" ? "down" : "up");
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
      key === "down" || key === "j"
        ? "down"
        : key === "up" || key === "k"
          ? "up"
          : !shift && (key === "left" || key === "h")
            ? "left"
            : !shift && (key === "right" || key === "l")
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
  },
};
