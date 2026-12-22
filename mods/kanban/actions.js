import {
  spaces,
  panes,
  props,
  run,
  layout,
  knownAgents,
  openOverlay,
  closeOverlay,
  pickFolder,
  shared,
  setShared,
  checking,
  notify,
} from "herdr";
import { tr, trCount } from "./i18n.js";
import {
  wouldCycle,
  unmetDepsOf,
  archiveDoneTasks,
  archiveSingleTask,
  buildTabName,
  duplicateTaskInStore,
  buildReviewTabName,
  buildReviewerPrompt,
  buildWorktreeBranchName,
  restoreArchivedTask,
  removeArchivedTask,
  buildStarterTasks,
  clearStarterTasks,
  appendDroppedPathsToPrompt,
  parseTagsInput,
  normalizeTags,
  normalizeSubtasks,
  normalizeTemplates,
  MAX_TASK_SUBTASKS,
  MAX_TASK_TEMPLATES,
  toggleTaskSubtask,
  buildTaskLaunchPrompt,
  formatBoardMarkdown,
  formatTaskMarkdown,
  saveTaskTemplate,
  deleteTaskTemplate,
  applyTemplateToDraft,
  filterTasks,
  batchDeleteTasks,
} from "./store.js";
import {
  REV_KEY,
  KNOWN_CACHE_KEY,
  WELCOME_SEEN_KEY,
  SELECT_TASK_KEY,
  SCOPE_KEY,
  PRIO_KEY,
  TAG_KEY,
  QUERY_KEY,
  getLang,
  readTerminalTail,
  findNode,
  spaceFolderOf,
  cachedExecutors,
  executorLabel,
  isReviewExecutor,
  closeLinkedTerminal,
  closeLinkedTerminals,
  mutateStore,
} from "./ui.js";

export const actionMethods = {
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
          try { closeLinkedTerminals(archivedTasks); } catch {}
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
  },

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
  },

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
  },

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
  },

  dismissWelcome(cx) {
    if (!checking()) setShared(WELCOME_SEEN_KEY, true);
    cx?.notify?.();
  },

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
  },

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
          try { closeLinkedTerminals(removed); } catch {}
          this.applyLoadedStore(updated, undefined, cx, { rev: shared(REV_KEY) ?? null, meta });
          notify({ title: trCount(lang, removed.length, "starterClearedNoticeOne", "starterClearedNotice", { count: removed.length }), level: "info" });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.starterBusy = false;
      }
    });
  },

  resolveArgvForTask(task, machine, execList = null) {
    if (!task.role || task.role === "shell") return { ok: true, argv: null, name: tr(getLang(), "shellName") };
    const where = machine ?? "";
    let list = [];
    if (Array.isArray(execList) && execList.length > 0) {
      list = execList;
    } else {
      const cached = cachedExecutors(machine);
      if (cached.length > 0) list = cached;
      else if ((this.executorsMachine ?? "") === where && Array.isArray(this.executors)) list = this.executors;
    }
    const hit = list.find((a) => a.key === task.role);
    if (hit && hit.installed && Array.isArray(hit.run) && hit.run.length > 0) {
      return { ok: true, argv: hit.run, name: hit.name };
    }
    return { ok: false, argv: null, name: executorLabel(task.role, list, getLang()) };
  },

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
        const where = machine ?? "";
        let targetExecs = cachedExecutors(machine);
        if (targetExecs.length === 0 && (this.executorsMachine ?? "") === where && Array.isArray(this.executors)) {
          targetExecs = this.executors;
        }
        if (targetExecs.length === 0) {
          try {
            const fresh = await knownAgents({ on: machine });
            if (Array.isArray(fresh)) {
              setShared(KNOWN_CACHE_KEY, { ...(shared(KNOWN_CACHE_KEY) ?? {}), [where]: fresh });
              targetExecs = fresh;
              if ((this.executorsMachine ?? "") === where || (this.executors?.length ?? 0) === 0) {
                this.executors = fresh;
                this.executorsMachine = where;
              }
            }
          } catch {}
        }

        const resolved = this.resolveArgvForTask(task, machine, targetExecs);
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
          const freshResolved = this.resolveArgvForTask(item, machine, targetExecs);
          if (!freshResolved.ok) {
            missingAgentName = freshResolved.name;
            return false;
          }
          launchArgv = freshResolved.argv;
          launchTabName = buildTabName(item);
          launchPrompt = launchArgv ? buildTaskLaunchPrompt(item) : "";
          const nextCol =
            item.column === "todo"
              ? isReviewExecutor(item.role, targetExecs)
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
  },

  startHandoff(cx) {
    if (this.handoffBusy) return;
    const task = this.handoffTask;
    const lang = getLang();
    const reviewer = this.executors.find(
      (agent) =>
        agent.key === this.handoffRole &&
        agent.installed &&
        agent.key !== "shell" &&
        Array.isArray(agent.run) &&
        agent.run.length > 0,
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
  },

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
    const where = targetSpace.machine ?? "";
    const execList =
      (this.executorsMachine ?? "") === where ? (this.executors ?? []) : cachedExecutors(targetSpace.machine ?? null);
    const agent = execList.find(
      (candidate) =>
        candidate.key === task.role &&
        candidate.installed &&
        Array.isArray(candidate.run) &&
        candidate.run.length > 0,
    );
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
        if (task.description?.trim()) {
          cx.write_to_clipboard(task.description);
          notify({ title: tr(lang, "worktreePromptCopied"), level: "info" });
        }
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
  },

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
    const pendingSub = String(this.subtaskDraft ?? "").trim();
    const subtasks = normalizeSubtasks(
      pendingSub ? [...(this.subtasks ?? []), { text: pendingSub, done: false }] : this.subtasks,
    );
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
            item.subtasks = subtasks;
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
              subtasks,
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
  },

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
          const res = batchDeleteTasks(data, [targetId]);
          if (!res.changed) return false;
          removedTask = res.removedTasks[0] ?? null;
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
  },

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
  },

  archiveCardMenuTask(cx, task) {
    if (this.menuBusy) return;
    this.menuBusy = true;
    const lang = getLang();
    const overlayId = props()?.overlay;
    cx.spawn(async (cx) => {
      let closed = false;
      try {
        let archived = null;
        const updated = await mutateStore((data) => {
          archived = archiveSingleTask(data, task.id);
          return Boolean(archived);
        }, lang, { kind: "archive_task", id: task.id });
        if (updated && archived) {
          closeLinkedTerminal(archived);
          notify({ title: tr(lang, "archiveTaskDone", { id: task.id }), level: "info" });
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
  },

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
  },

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
  },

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
          const res = batchDeleteTasks(data, [task.id]);
          if (!res.changed) return false;
          removed = res.removedTasks[0] ?? null;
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
  },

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
  },

  readCachedTailLines(live, lines = 6) {
    if (!live?.address) return null;
    const count = Math.max(1, Math.floor(Number(lines) || 1));
    const now = Date.now();
    const sig = `${live.status ?? ""}:${live.changedAt ?? ""}`;
    const cacheKey = `${live.address}:${count}`;
    if (!this.tailCache) this.tailCache = new Map();
    const hit = this.tailCache.get(cacheKey);
    if (hit && hit.sig === sig && now - hit.at < 500) return hit.lines;
    const result = readTerminalTail(live.address, count);
    this.tailCache.set(cacheKey, { sig, at: now, lines: result });
    return result;
  },

  readCachedTail(live) {
    return this.readCachedTailLines(live, 1)?.[0] ?? "";
  },

  addEditorSubtask(cx) {
    const raw = String(this.subtaskInput?.value?.() ?? this.subtaskDraft ?? "").trim();
    if (!raw) return;
    if ((this.subtasks?.length ?? 0) >= MAX_TASK_SUBTASKS) {
      this.error = tr(getLang(), "subtaskLimitReached", { max: MAX_TASK_SUBTASKS });
      cx?.notify?.();
      return;
    }
    this.subtasks = normalizeSubtasks([...(this.subtasks ?? []), { text: raw, done: false }]);
    this.subtaskDraft = "";
    this.subtaskInput?.set_value?.("");
    this.error = "";
    cx?.notify?.();
  },

  toggleEditorSubtask(cx, subId) {
    this.subtasks = (this.subtasks ?? []).map((item) =>
      item && item.id === subId ? { ...item, done: !item.done } : item,
    );
    cx?.notify?.();
  },

  removeEditorSubtask(cx, subId) {
    this.subtasks = (this.subtasks ?? []).filter((item) => item && item.id !== subId);
    cx?.notify?.();
  },

  toggleQuickLookSubtask(cx, taskId, subId) {
    if (this.subtaskBusy) return;
    this.subtaskBusy = true;
    cx.spawn(async (cx) => {
      try {
        let changed = false;
        const updated = await mutateStore((data) => {
          const res = toggleTaskSubtask(data, taskId, subId);
          changed = res.changed;
          return res.changed;
        }, getLang(), { kind: "subtask", id: taskId });
        if (updated && changed) {
          this.applyLoadedStore(updated, undefined, cx, {
            rev: shared(REV_KEY) ?? null,
            meta: { kind: "subtask", id: taskId },
          });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.subtaskBusy = false;
      }
    });
  },

  applyEditorTemplate(cx, template) {
    if (!template) return;
    const installedRoles = (this.executors ?? []).filter((a) => a.installed).map((a) => a.key);
    const applied = applyTemplateToDraft(
      template,
      { priority: this.prioValue, role: this.roleValue },
      installedRoles,
    );
    this.prioValue = applied.priority;
    this.roleValue = applied.role;
    this.tagsList = applied.tags;
    this.tagsText = applied.tags.join(", ");
    this.tagsInput?.set_value?.(this.tagsText);
    this.descText = applied.description;
    this.descInput?.set_value?.(this.descText);
    this.subtasks = applied.subtasks;
    this.error = "";
    cx?.notify?.();
  },

  openSaveTemplateMode(cx) {
    this.templateNameOpen = true;
    if (!String(this.templateNameDraft ?? "").trim()) {
      this.templateNameDraft = String(this.titleText ?? "").trim();
      this.templateNameInput?.set_value?.(this.templateNameDraft);
    }
    this.error = "";
    cx?.notify?.();
    cx?.timer?.after?.(0, () => {
      if (!this.disposed) this.templateNameInput?.focus?.();
    });
  },

  closeSaveTemplateMode(cx) {
    this.templateNameOpen = false;
    this.templateNameFocused = false;
    this.templateNameDraft = "";
    this.templateNameInput?.set_value?.("");
    cx?.notify?.();
  },

  saveEditorAsTemplate(cx) {
    if (this.templateBusy) return;
    const lang = getLang();
    const name = String(this.templateNameInput?.value?.() ?? this.templateNameDraft ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!name) {
      this.error = tr(lang, "templateEmptyName");
      cx?.notify?.();
      return;
    }
    const draft = {
      name,
      priority: this.prioValue,
      role: this.roleValue || "shell",
      tags: parseTagsInput(this.tagsText),
      description: String(this.descText ?? "").trim(),
      subtasks: normalizeSubtasks(this.subtasks),
    };
    this.templateBusy = true;
    cx.spawn(async (cx) => {
      try {
        let result = { ok: false, updated: false, template: null, reason: "" };
        const updated = await mutateStore((data) => {
          result = saveTaskTemplate(data, draft);
          return result.ok;
        }, lang, { kind: "template", id: "" });
        if (!result.ok) {
          if (result.reason === "limit") {
            notify({
              title: tr(lang, "templateLimitTitle"),
              body: tr(lang, "templateLimitBody", { max: MAX_TASK_TEMPLATES }),
              level: "warning",
            });
          }
          if (!this.disposed) cx.notify();
          return;
        }
        if (updated) {
          this.templates = normalizeTemplates(updated.templates);
          this.templateNameOpen = false;
          this.templateNameFocused = false;
          this.templateNameDraft = "";
          this.templateNameInput?.set_value?.("");
          this.error = "";
          notify({
            title: tr(lang, result.updated ? "templateUpdated" : "templateSaved", { name: result.template?.name ?? name }),
            level: "info",
          });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.templateBusy = false;
      }
    });
  },

  deleteCustomTemplate(cx, templateId) {
    if (this.templateBusy) return;
    this.templateBusy = true;
    const lang = getLang();
    cx.spawn(async (cx) => {
      try {
        let removed = null;
        const updated = await mutateStore((data) => {
          const res = deleteTaskTemplate(data, templateId);
          removed = res.removed;
          return res.changed;
        }, lang, { kind: "template_delete", id: templateId });
        if (updated && removed) {
          this.templates = normalizeTemplates(updated.templates);
          notify({ title: tr(lang, "templateDeleted", { name: removed.name }), level: "info" });
          if (!this.disposed) cx.notify();
        }
      } finally {
        this.templateBusy = false;
      }
    });
  },

  exportCurrentBoardMarkdown(cx, { tasks = null, columnKey = null } = {}) {
    const lang = getLang();
    const scope = shared(SCOPE_KEY) === "space" ? "space" : "all";
    const activeSpace = (spaces() ?? []).find((s) => s.active) ?? null;
    const activeSpaceId = activeSpace?.id ?? "";
    const rawPrio = shared(PRIO_KEY);
    const priority = ["high", "medium", "low"].includes(rawPrio) ? rawPrio : "all";
    const tag = normalizeTags([shared(TAG_KEY)])[0] ?? "";
    const query = String(shared(QUERY_KEY) ?? "");
    let exportTasks;
    if (Array.isArray(tasks)) {
      exportTasks = tasks.slice();
    } else {
      const allTasks = Array.isArray(this.store?.tasks) ? this.store.tasks : [];
      exportTasks = filterTasks(allTasks, { scope, activeSpaceId, priority, tag, query });
    }
    if (columnKey) {
      exportTasks = exportTasks.filter((task) => task && task.column === columnKey);
    }
    if (exportTasks.length === 0) {
      notify({ title: tr(lang, "exportMdEmpty"), level: "info" });
      return false;
    }
    const summaryParts = [];
    if (scope === "space" && activeSpace) summaryParts.push(activeSpace.name);
    if (priority !== "all") summaryParts.push(tr(lang, priority === "high" ? "prioHigh" : priority === "medium" ? "prioMedium" : "prioLow"));
    if (tag) summaryParts.push(`#${tag}`);
    if (query.trim()) summaryParts.push(`"${query.trim()}"`);
    const filterSummary = summaryParts.length > 0
      ? `${lang === "zh" ? "筛选：" : "Filters: "}${summaryParts.join(" · ")}`
      : "";
    const md = formatBoardMarkdown(exportTasks, { lang, filterSummary, columnKey });
    cx.write_to_clipboard(md);
    notify({
      title: trCount(lang, exportTasks.length, "exportMdCopiedOne", "exportMdCopied", { n: exportTasks.length }),
      level: "info",
    });
    return true;
  },

  copyTaskMarkdown(cx, task) {
    if (!task) return false;
    const lang = getLang();
    const md = formatTaskMarkdown(task, { lang });
    cx.write_to_clipboard(md);
    notify({ title: tr(lang, "qlCopyMdDone", { id: task.id }), level: "info" });
    return true;
  },
};
