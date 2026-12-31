import { commandSetsPins } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { isPlaceholderDerivedBranch, sanitizeTaskTitle } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type {
  Task,
  TaskId,
  TaskLinkedWorkItem,
  TaskPRStatus,
  TaskQuotaResumeState,
  TaskScheduledStart,
  TaskStatus,
  TaskWorkerReport,
  VendorId,
} from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { AutoFixState } from "@sma1lboy/rove-daemon/auto-fix-ci.ts"
import type { ReparentResult, TaskDispatcher } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { SESSION_PR_CAP } from "@sma1lboy/rove-daemon/daemon/pr/session-prs.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { detectLanguage } from "@sma1lboy/rove-daemon/prompts/observed-language.ts"
import { type TaskTodo, type TodoOp, applyTodoOps, checkNotes } from "@sma1lboy/rove-daemon/task-notes.ts"
import { childrenOf, lineageRootId, subtreeIds } from "@sma1lboy/rove-daemon/task-tree.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import { samePrStatus } from "../monitor/pr-status.ts"
import { deriveRepoBranch, readBranchPrefix, stripBranchPrefix } from "./branch-prefix.ts"
import { uniqueBranchName } from "./branch-style.ts"
import {
  IllegalTransitionError,
  REMOTE_PARENT_UNSUPPORTED_CODE,
  ReparentRefusedError,
  TaskDeletingError,
  requireTask,
} from "./errors.ts"
import type { TaskIndexStore } from "./index/store.ts"
import { holdProjectPlace, movePartition, projectOf } from "./move-partition.ts"
import { closeSandboxOwnedBy } from "./workspace/remote.ts"
import type { GitWorktreeManager } from "./worktree/manager.ts"

export class TaskEditor {
  private readonly store: TaskIndexStore
  private readonly worktrees: GitWorktreeManager

  constructor(store: TaskIndexStore, worktrees: GitWorktreeManager) {
    this.store = store
    this.worktrees = worktrees
  }

  private requireTask(id: TaskId | string): Task {
    return requireTask(this.store, id)
  }

  async setTitle(id: TaskId | string, title: string, opts?: { fromEngine?: boolean }): Promise<void> {
    const trimmed = sanitizeTaskTitle(title)
    if (!trimmed) throw new Error("setTitle: title is required (empty or whitespace-only rejected)")
    const task = this.requireTask(id)
    const engineTitle = opts?.fromEngine && task.engineTitle !== trimmed ? { engineTitle: trimmed } : {}
    if (task.title === trimmed && !("engineTitle" in engineTitle)) return
    await this.store.update(task.id, { title: trimmed, ...engineTitle })
    await this.followBranchToTitle(task, trimmed)
  }

  private async followBranchToTitle(taskBefore: Task, newTitle: string): Promise<void> {
    if (!workspaceCapabilities(taskBefore).ownsBranch || !taskBefore.worktreePath) return
    const prefix = readBranchPrefix(taskBefore.repo)
    if (!isPlaceholderDerivedBranch(stripBranchPrefix(prefix, taskBefore.branch), taskBefore.id)) return
    try {
      const names = await this.worktrees.listBranchNames(taskBefore.repo)
      const base = deriveRepoBranch(taskBefore.repo, newTitle, names, taskBefore.id)
      if (base === taskBefore.branch) return
      if (await this.worktrees.branchHasUpstream(taskBefore.worktreePath, taskBefore.branch)) return
      const taken = new Set(names.filter((n) => n !== taskBefore.branch))
      const nextBranch = uniqueBranchName(base, taken, taskBefore.id)
      await this.setBranch(taskBefore.id, nextBranch)
    } catch (err) {
      console.error(`[rove] follow-branch-to-title failed for ${taskBefore.id}:`, err)
    }
  }

  async setBranch(id: TaskId | string, branch: string, onPhase?: (name: string) => void): Promise<void> {
    const trimmed = branch.trim()
    if (!trimmed) throw new Error("setBranch: branch is required (empty or whitespace-only rejected)")
    const task = this.requireTask(id)
    if (!workspaceCapabilities(task).ownsBranch) {
      throw new Error("setBranch: a directory task tracks its own checkout; rename branches with git directly")
    }
    if (task.branch === trimmed) return
    const extras = (task.extraRepos ?? []).filter((x) => x.worktreePath && x.branch === task.branch)
    const renamed: { path: string; from: string }[] = []
    try {
      if (task.worktreePath) {
        await this.worktrees.renameBranch(task.worktreePath, task.branch, trimmed, onPhase)
        renamed.push({ path: task.worktreePath, from: task.branch })
      }
      for (const extra of extras) {
        await this.worktrees.renameBranch(extra.worktreePath, extra.branch, trimmed, onPhase)
        renamed.push({ path: extra.worktreePath, from: extra.branch })
      }
    } catch (err) {
      for (const done of renamed.reverse())
        await this.worktrees.renameBranch(done.path, trimmed, done.from).catch(() => {})
      throw err
    }
    await this.store.update(task.id, {
      branch: trimmed,
      ...(task.extraRepos
        ? { extraRepos: task.extraRepos.map((x) => (extras.includes(x) ? { ...x, branch: trimmed } : x)) }
        : {}),
    })
    onPhase?.("store")
    if (!task.worktreePath) return
    for (const holder of this.store.list()) {
      if (holder.id === task.id || holder.kind !== "task" || holder.branch !== task.branch) continue
      if (holder.worktreePath && samePath(holder.worktreePath, task.worktreePath)) {
        await this.store.update(holder.id, { branch: trimmed })
        onPhase?.("store-shared")
      }
    }
  }

  async observeLanguage(id: TaskId | string, text: string): Promise<void> {
    const observed = detectLanguage(text)
    if (!observed) return
    const task = this.requireTask(id)
    if (task.observedLanguage === observed) return
    await this.store.update(task.id, { observedLanguage: observed })
  }

  async setVendor(id: TaskId | string, vendor: VendorId, effort?: string, model?: string): Promise<void> {
    const task = this.requireTask(id)
    const switching = task.vendor !== vendor
    const effortArg = effort ?? (switching ? "" : undefined)
    const modelArg = model ?? (switching ? "" : undefined)
    const nextEffort = effortArg?.trim() ? effortArg.trim() : undefined
    const effortChanges = effortArg !== undefined && task.modelEffort !== nextEffort
    const nextModel = modelArg?.trim() ? modelArg.trim() : undefined
    const modelChanges = modelArg !== undefined && task.model !== nextModel
    if (!switching && !effortChanges && !modelChanges) return
    await this.store.update(task.id, {
      vendor,
      ...(effortArg !== undefined ? { modelEffort: nextEffort } : {}),
      ...(modelArg !== undefined ? { model: nextModel } : {}),
      ...(switching ? { profile: undefined } : {}),
    })
  }

  async setCommand(id: TaskId | string, command: string, vendor?: VendorId): Promise<void> {
    const trimmed = command.trim()
    if (!trimmed) throw new Error("setCommand: command is required (empty or whitespace-only rejected)")
    const task = this.requireTask(id)
    const switching = vendor !== undefined && task.vendor !== vendor
    if (task.command === trimmed && !switching) return
    await this.store.update(task.id, {
      command: trimmed,
      ...(switching || commandSetsPins(trimmed) ? { model: undefined, modelEffort: undefined } : {}),
      ...(switching ? { vendor, profile: undefined } : {}),
    })
  }

  async setPinned(id: TaskId | string, pinned?: boolean): Promise<void> {
    const task = this.requireTask(id)
    const next = pinned ?? !task.pinned
    if ((task.pinned ?? false) === next) return
    await this.store.update(task.id, { pinned: next })
  }

  async setConnector(id: TaskId | string, connector: string | null): Promise<void> {
    const task = this.requireTask(id)
    if ((task.connector ?? null) === connector) return
    await this.store.update(task.id, { connector: connector ?? undefined })
  }

  async setKept(id: TaskId | string, kept: boolean): Promise<void> {
    const task = this.requireTask(id)
    if ((task.kept ?? false) === kept) return
    await this.store.update(task.id, { kept: kept ? true : undefined })
  }

  async setGroup(id: TaskId | string, group: { id: string; title: string } | null): Promise<void> {
    const task = this.requireTask(id)
    if (group && task.parentTaskId) throw new Error("child sessions cannot be grouped")
    await this.store.update(task.id, { groupId: group?.id, groupTitle: group?.title })
  }

  async updateNotes(
    id: TaskId | string,
    edit: { notes?: string; ops?: readonly TodoOp[] },
  ): Promise<{ notes?: string; todos: readonly TaskTodo[] }> {
    const task = this.requireTask(id)
    const todos = edit.ops && edit.ops.length > 0 ? applyTodoOps(task.todos ?? [], edit.ops) : (task.todos ?? [])
    const notes = edit.notes === undefined ? task.notes : checkNotes(edit.notes)
    if (todos !== (task.todos ?? []) || notes !== task.notes) {
      await this.store.update(task.id, {
        notes: notes && notes.length > 0 ? notes : undefined,
        todos: todos.length > 0 ? todos : undefined,
      })
    }
    return { ...(notes ? { notes } : {}), todos }
  }

  async setParent(id: TaskId | string, parentId: string | null, replyTab?: string): Promise<ReparentResult> {
    const task = this.requireTask(id)
    if (task.deletion) throw new TaskDeletingError(String(task.id))
    if (task.routine) {
      throw new ReparentRefusedError(
        "TASK_NOT_MOVABLE",
        `${task.id} is a routine session; the sidebar keeps those in the routine fold`,
      )
    }
    if (isRemoteRepoKey(task.repo)) {
      throw new ReparentRefusedError(
        REMOTE_PARENT_UNSUPPORTED_CODE,
        `task ${task.id} lives on a remote project — re-parent it from that machine's rove`,
      )
    }
    const tasks = this.store.list()

    if (parentId === null) {
      const oldParent = task.parentTaskId
      const dispatchedFromOldTree =
        oldParent !== undefined &&
        task.dispatcher !== undefined &&
        subtreeIds(tasks, oldParent).includes(task.dispatcher.taskId)
      await this.store.update(task.id, {
        parentTaskId: undefined,
        ...(dispatchedFromOldTree ? { dispatcher: undefined } : {}),
      })
      const dispatcher = dispatchedFromOldTree ? undefined : task.dispatcher
      return { parentTaskId: null, dispatcher: dispatcher ?? null, moved: [] }
    }

    if (parentId === task.id) throw new ReparentRefusedError("PARENT_IS_SELF", `${task.id} cannot be its own parent`)
    const parent = this.store.get(parentId)
    if (!parent) {
      throw new ReparentRefusedError(
        "PARENT_NOT_FOUND",
        `no task ${parentId} on this machine — a parent must live beside its child`,
      )
    }
    if (parent.deletion) throw new TaskDeletingError(String(parent.id))
    if (isRemoteRepoKey(parent.repo)) {
      throw new ReparentRefusedError(
        REMOTE_PARENT_UNSUPPORTED_CODE,
        `task ${parent.id} lives on a remote project — re-parent under it from that machine's rove`,
      )
    }
    const archivedRoot = [parent, this.store.get(lineageRootId(tasks, parent.id))].find((t) => t?.archived)
    if (archivedRoot) {
      throw new ReparentRefusedError(
        "PARENT_ARCHIVED",
        `"${archivedRoot.title}" (${archivedRoot.id}) is archived, so its subtree is hidden — unarchive it (\`rove api unarchive --task-id ${archivedRoot.id}\`) or omit --parent`,
      )
    }
    if (subtreeIds(tasks, task.id).includes(parent.id)) {
      throw new ReparentRefusedError("PARENT_CYCLE", `${parent.id} is already a descendant of ${task.id}`)
    }

    const root = lineageRootId(tasks, parent.id)
    const keepReply = task.dispatcher?.taskId === parent.id && replyTab === undefined
    const dispatcher: TaskDispatcher = keepReply
      ? (task.dispatcher as TaskDispatcher)
      : { taskId: parent.id, tabId: replyTab ?? "tab-1" }
    const clearManualGroup = task.groupTitle ? { groupId: undefined, groupTitle: undefined } : {}
    await this.store.update(task.id, { parentTaskId: toTaskId(root), dispatcher, ...clearManualGroup })
    const moved = childrenOf(tasks, task.id).map((child) => child.id)
    for (const child of moved) await this.store.update(child, { parentTaskId: toTaskId(root) })
    return { parentTaskId: root, dispatcher, moved }
  }

  async setArchived(id: TaskId | string, archived: boolean): Promise<void> {
    const task = this.requireTask(id)
    if ((task.archived ?? false) === archived) return
    if (archived) await holdProjectPlace(this.store, task)
    await this.store.update(task.id, {
      archived: archived || undefined,
      ...(archived ? { quotaResume: undefined } : {}),
    })
    if (archived) await closeSandboxOwnedBy(task.id)
  }

  async setWorktreeOnly(id: TaskId | string, on: boolean): Promise<void> {
    const task = this.requireTask(id)
    if ((task.worktreeOnly ?? false) === on) return
    await this.store.update(task.id, { worktreeOnly: on || undefined })
  }

  async setRequireReport(id: TaskId | string, required: boolean): Promise<void> {
    const task = this.requireTask(id)
    if ((task.requireReport ?? false) === required) return
    await this.store.update(task.id, { requireReport: required || undefined })
  }

  async moveTask(id: TaskId | string, delta: -1 | 1): Promise<void> {
    const task = this.requireTask(id)
    await this.store.move(task.id, delta, movePartition(this.store.list(), task))
  }

  async moveTaskToTop(id: TaskId | string): Promise<void> {
    const task = this.requireTask(id)
    await this.store.moveToFront(task.id, movePartition(this.store.list(), task))
  }

  async moveProject(repo: string, target: string, side: "before" | "after"): Promise<void> {
    if (samePath(repo, target)) return
    const tasks = this.store.list()
    const block = tasks.filter((t) => projectOf(t) !== null && samePath(t.repo, repo)).map((t) => String(t.id))
    if (block.length === 0) throw new Error(`no project at ${repo}`)
    const rest = tasks.filter((t) => !block.includes(String(t.id)))
    const head = rest.findIndex((t) => projectOf(t) !== null && samePath(t.repo, target))
    if (head < 0) throw new Error(`no project at ${target}`)
    if (side === "before") return await this.store.moveBlock(block, String(rest[head]?.id), "before")
    const seen = rest.slice(0, head + 1).flatMap((t) => projectOf(t) ?? [])
    const next = rest.slice(head + 1).find((t) => projectOf(t) !== null && !seen.some((p) => samePath(p, t.repo)))
    if (next) await this.store.moveBlock(block, String(next.id), "before")
    else if (rest.length > 0) await this.store.moveBlock(block, String(rest.at(-1)?.id), "after")
  }

  async setStatus(id: TaskId | string, status: TaskStatus): Promise<void> {
    const task = this.requireTask(id)
    if (task.status === status) return
    if ((task.status === "done" && status === "error") || (task.status === "error" && status === "done")) {
      throw new IllegalTransitionError(task.status, status, task.id)
    }
    await this.store.update(task.id, { status })
  }

  async setWorkerReport(id: TaskId | string, report: Omit<TaskWorkerReport, "at">): Promise<void> {
    const task = this.requireTask(id)
    const next: TaskWorkerReport = { ...task.report, ...report, at: new Date().toISOString() }
    await this.store.update(task.id, { report: next })
  }

  async setProgress(id: TaskId | string, note: string | null): Promise<void> {
    const task = this.requireTask(id)
    const text = (note ?? "").replace(/\s+/g, " ").trim()
    if (text.length === 0 && !task.progress) return
    await this.store.update(task.id, { progress: text ? { note: text, at: new Date().toISOString() } : undefined })
  }

  async setPRStatus(id: TaskId | string, prStatus: TaskPRStatus | null, repoName?: string): Promise<void> {
    const task = this.requireTask(id)
    const extra = repoName ? task.extraRepos?.find((x) => x.name === repoName) : undefined
    if (repoName && !extra) return
    const current = extra ? extra.prStatus : task.prStatus
    const sameError = (current?.lastError ?? null) === (prStatus?.lastError ?? null)
    if (sameError && samePrStatus(current, prStatus ?? undefined)) return
    if (!extra) {
      await this.store.update(task.id, { prStatus: prStatus ?? undefined })
      return
    }
    const latest = this.store.get(task.id)?.extraRepos ?? []
    await this.store.update(task.id, {
      extraRepos: latest.map((x) => (x.name === repoName ? { ...x, prStatus: prStatus ?? undefined } : x)),
    })
  }

  async addSessionPr(id: TaskId | string, url: string): Promise<void> {
    const task = this.requireTask(id)
    const current = task.sessionPrs ?? []
    if (current.some((p) => p.url.toLowerCase() === url.toLowerCase())) return
    const next = [...current, { url, addedAt: new Date().toISOString() }].slice(-SESSION_PR_CAP)
    await this.store.update(task.id, { sessionPrs: next })
  }

  async setSessionPrStatus(id: TaskId | string, url: string, status: TaskPRStatus): Promise<void> {
    const task = this.store.get(id)
    const entry = task?.sessionPrs?.find((p) => p.url === url)
    if (!task || !entry) return
    if ((entry.status?.lastError ?? null) === (status.lastError ?? null) && samePrStatus(entry.status, status)) return
    await this.store.update(task.id, {
      sessionPrs: (task.sessionPrs ?? []).map((p) => (p.url === url ? { ...p, status } : p)),
    })
  }

  async setQuotaResume(id: TaskId | string, state: TaskQuotaResumeState | null): Promise<void> {
    const task = this.requireTask(id)
    const held = task.quotaResume
    if (held?.resumeAt === state?.resumeAt && held?.tabId === state?.tabId && held?.sendingAt === state?.sendingAt)
      return
    await this.store.update(task.id, { quotaResume: state ?? undefined })
  }

  async setScheduledStart(id: TaskId | string, state: TaskScheduledStart | null): Promise<void> {
    const task = this.requireTask(id)
    if (!task.scheduledStart && !state) return
    await this.store.update(task.id, { scheduledStart: state ?? undefined })
  }

  async setAutoFixCi(id: TaskId | string, state: AutoFixState | null): Promise<void> {
    const task = this.requireTask(id)
    const was = task.autoFixCi
    if (was?.attempts === state?.attempts && was?.lastSha === state?.lastSha && was?.stopped === state?.stopped) {
      if (Boolean(was) === Boolean(state)) return
    }
    await this.store.update(task.id, { autoFixCi: state ?? undefined })
  }

  async setLinkedWorkItem(id: TaskId | string, item: TaskLinkedWorkItem | null): Promise<void> {
    const task = this.requireTask(id)
    if ((task.linkedWorkItem?.url ?? null) === (item?.url ?? null)) return
    await this.store.update(task.id, { linkedWorkItem: item ?? undefined })
  }

  async setPrompt(id: TaskId | string, prompt: string): Promise<void> {
    if (prompt.trim().length === 0) throw new Error("setPrompt: prompt is required (empty or whitespace-only rejected)")
    const task = this.requireTask(id)
    if (task.prompt === prompt) return
    await this.store.update(task.id, { prompt })
  }
}
