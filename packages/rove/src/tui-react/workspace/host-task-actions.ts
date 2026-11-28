/**
 * Builds the `CreateTaskContext` the shared `tui/lib/task-actions` flows run
 * on (confirm copy, DIRTY_WORKTREE, errors live there). Only this host's
 * divergences are wired: dialogs, toasts, selection. No `reload`: this host
 * is render-driven.
 */

import { useRenderer } from "@opentui/react"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import type { Task, VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace"
import { copyTextToSystemClipboard } from "../../tui/lib/clipboard-copy"
import {
  type TaskCopyField,
  applyVendorChange,
  copyTaskFieldFlow,
  cycleVendorFlow,
  deleteTaskFlow,
  forgetProjectFlow,
  moveToProjectFlow,
  pickVendorFlow,
  renameTaskFlow,
  setStatusFlow,
} from "../../tui/lib/task-actions"
import { type CreateTaskContext, createTaskFlow } from "../../tui/lib/task-create-flow"
import { BranchPickerDialog } from "../component/branch-picker-dialog"
import { EnginePickerDialog } from "../component/engine-picker-dialog"
import { FieldNotesDialog } from "../component/field-notes-dialog"
import { ProjectPickerDialog } from "../component/project-picker-dialog"
import { RunAgainDialog } from "../component/run-again-dialog"
import { StatusPickerDialog } from "../component/status-picker-dialog"
import type { DialogContext } from "../ui/dialog"
import { DialogChoice } from "../ui/dialog-choice"
import { DialogConfirm } from "../ui/dialog-confirm"
import { buildBaseCreateTaskContext } from "../ui/task-dialog-adapters"
import { abortOperationAction } from "./abort-operation-action"
import { archiveTaskAction } from "./archive-task-action"
import { landTaskAction } from "./land-task-action"
import { rerunChecksAction } from "./rerun-checks-action"
import { syncBaseAction } from "./sync-base-action"

export type WorkspaceTaskActionDeps = {
  orchestrator: RemoteOrchestrator
  tasks: () => readonly Task[]
  dialog: DialogContext
  notifyError: (message: string) => void
  notifyInfo: (message: string) => void
  /** Attention tone (yellow): it worked, but something needs a human next. */
  notifyNeedsInput: (message: string) => void
  /** Passed in, not `useT()`: the unit tests have no React render. */
  t: (key: string, params?: Record<string, string | number>) => string
  selectedId: () => string | null
  setSelectedId: (id: string | null) => void
  selectedTask: () => Task | undefined
  activateTask: (id: string) => Promise<void>
  /** Reclaim a deleted task's terminal-tab snapshot. */
  forgetTaskTabs: (taskId: string) => void
  /** New-task dialog with a first message: create the task and run its engine on it. */
  startWithPrompt?: CreateTaskContext["startWithPrompt"]
  openScratch?: CreateTaskContext["openScratch"]
  promptNewTask: CreateTaskContext["promptNewTask"]
}

export type WorkspaceTaskActions = {
  /** The new-task page; `repo` starts it in that project, else on No folder. */
  createTask: (repo?: string) => Promise<void>
  /** The new-task dialog seeded with a task's repo and branch as the base. */
  createTaskFromBranch: (id: string) => Promise<void>
  deleteTask: (id: string) => Promise<void>
  /** Project-header menu "Remove project": un-save the repo. */
  forgetProject: (repo: string) => Promise<void>
  renameTask: (id: string) => Promise<void>
  renameBranch: (id: string) => Promise<void>
  cycleVendor: (id: string) => Promise<void>
  /** Tree-menu "Change engine": `v`'s persist behind a picker. */
  pickVendor: (id: string) => Promise<void>
  /** ctrl+e engine pick: `cycleVendor`'s persist, silent on success. */
  setVendor: (id: string, vendor: VendorId) => Promise<void>
  togglePin: (id: string) => Promise<void>
  moveTask: (id: string, delta: -1 | 1) => Promise<void>
  /** Project-header menu: the whole project beside another one. */
  moveProject: (repo: string, target: string, side: "before" | "after") => Promise<void>
  /** Tree-menu "Set status" — a picker over the six board statuses. */
  setStatus: (id: string) => Promise<void>
  /** Tree-menu "Move to project…": a picker over the other saved projects; regroups only. */
  moveToProject: (id: string) => Promise<void>
  /** Tree-menu "Copy task ID" / "Copy tab address" / "Copy branch name" / "Copy path" — system clipboard + toast. */
  copyTaskField: (id: string, field: TaskCopyField, tabId?: string) => void
  /** Project-row menu "Field notes" — read-only list of the repo's notes. */
  showFieldNotes: (repo: string) => void
  /** Row menu "Run again": the brief dialog; resolves the task to re-fire, or
   *  `undefined` on cancel. quick-fork's `runAgainTask` does the create. */
  confirmRunAgain: (id: string) => Promise<Task | undefined>
  /** Row menu "Land": the Worktrees page's `l`. No busy state: the row goes with its worktree. */
  landTask: (id: string) => Promise<void>
  /** Row menu "Archive" / "Unarchive": hide or restore the task and its children. */
  archiveTask: (id: string) => Promise<void>
  /** Row menu "Sync with base": merge the base branch into the worktree. */
  syncBase: (id: string) => Promise<boolean>
  /** Row menu "Re-run failed checks": restart the PR's failed CI jobs. */
  rerunChecks: (id: string) => Promise<void>
  /** Row menu "Abort paused merge or rebase": `git <op> --abort` behind a confirm. */
  abortOperation: (id: string) => Promise<void>
}

export function useWorkspaceTaskActions(deps: WorkspaceTaskActionDeps): WorkspaceTaskActions {
  const { orchestrator, tasks, dialog, notifyError } = deps
  const renderer = useRenderer()
  const t = deps.t

  const taskActions: CreateTaskContext = {
    ...buildBaseCreateTaskContext({
      orch: orchestrator,
      tasks,
      dialog,
      promptNewTask: deps.promptNewTask,
      notifyError,
      notifyInfo: deps.notifyInfo,
      selectedId: deps.selectedId,
      setSelectedId: deps.setSelectedId,
      logPrefix: "[rove workspace]",
      enterTask: deps.activateTask,
    }),
    // Pickers are adapters so the flows stay opentui-free.
    pickStatus: (current) => StatusPickerDialog.show(dialog, { current }),
    pickProject: (projects, ungrouped) => ProjectPickerDialog.show(dialog, { projects, ungrouped }),
    pickEngine: (opts) => EnginePickerDialog.show(dialog, opts),
    startWithPrompt: deps.startWithPrompt,
    openScratch: deps.openScratch,
    // Local pipe + OSC52 (the half that reaches the user's machine over SSH).
    copyText: (text) => copyTextToSystemClipboard(text, (payload) => renderer?.copyToClipboardOSC52(payload)),
    onTaskDeleted: deps.forgetTaskTabs,
  }

  async function togglePin(id: string): Promise<void> {
    const task = tasks().find((t) => t.id === id)
    if (!task) return
    await orchestrator.setPinned(id, !task.pinned).catch((err) => {
      notifyError(t("tasks.toast.pinFailed", { error: userFacingErrorMessage(err) }))
    })
  }

  async function moveTask(id: string, delta: -1 | 1): Promise<void> {
    await orchestrator.moveTask(id, delta).catch((err) => {
      notifyError(t("tasks.toast.moveFailed", { error: userFacingErrorMessage(err) }))
    })
  }

  async function moveProject(repo: string, target: string, side: "before" | "after"): Promise<void> {
    await orchestrator.moveProject(repo, target, side).catch((err) => {
      notifyError(t("tasks.toast.moveFailed", { error: userFacingErrorMessage(err) }))
    })
  }

  // `b`: branch-listing picker. `setBranch` rejects main/dir rows, so guard
  // before opening a picker that could only end in an error toast.
  async function renameBranch(id: string): Promise<void> {
    const task = tasks().find((t) => t.id === id)
    if (!task || !workspaceCapabilities(task).ownsBranch) return
    const next = await BranchPickerDialog.show(dialog, { currentBranch: task.branch, repo: task.repo })
    if (!next) return
    await orchestrator.setBranch(id, next).catch((err) => {
      notifyError(t("tasks.toast.renameBranchFailed", { branch: task.branch, error: userFacingErrorMessage(err) }))
    })
  }

  async function confirmRunAgain(id: string): Promise<Task | undefined> {
    const task = tasks().find((t) => t.id === id)
    // Only a stale row reaches here (the menu hides it without a brief).
    if (task?.prompt === undefined) return undefined
    const ok = await RunAgainDialog.show(dialog, { taskTitle: task.title, prompt: task.prompt })
    return ok === true ? task : undefined
  }

  // The land is `land-task-action.ts`; this is the host's dialog and toasts.
  async function landTask(id: string): Promise<void> {
    const task = tasks().find((candidate) => String(candidate.id) === id)
    if (!task) return
    await landTaskAction(
      {
        orchestrator,
        confirm: (body) =>
          DialogConfirm.show(
            dialog,
            t("worktrees.land.confirmTitle"),
            body,
            t("common.cancel"),
            t("worktrees.land.button"),
          ).then((ok: unknown) => ok === true),
        notifyInfo: deps.notifyInfo,
        notifyNeedsInput: deps.notifyNeedsInput,
        notifyError,
        t,
        callerCwd: process.cwd(),
      },
      id,
      task.branch || task.title,
    )
  }

  // Archive only hides, so it asks only when an engine is still busy (TASK_BUSY).
  async function archiveTask(id: string): Promise<void> {
    const task = tasks().find((candidate) => String(candidate.id) === id)
    if (!task) return
    await archiveTaskAction(
      {
        orchestrator,
        confirmBusy: (title) =>
          DialogConfirm.show(
            dialog,
            t("tasks.archive.busyTitle"),
            t("tasks.archive.busyBody", { title }),
            t("common.cancel"),
            t("tasks.archive.busyConfirm"),
          ).then((ok: unknown) => ok === true),
        pickChildren: (title, count) =>
          DialogChoice.show<"promote" | "cascade">(dialog, {
            title: t("tasks.confirm.childrenTitle", { title, count: String(count) }),
            message: t("tasks.confirm.archiveChildrenBody"),
            options: [
              { value: "promote", label: t("tasks.confirm.childrenPromote") },
              { value: "cascade", label: t("tasks.confirm.archiveChildrenAll") },
              { value: undefined, label: t("common.cancel") },
            ],
            initial: 0,
          }),
        tasks,
        notifyInfo: deps.notifyInfo,
        notifyError,
        t,
      },
      task,
    )
  }

  // No dialog: a merge from base is additive and `git merge --abort` undoes it.
  const syncBase = (id: string): Promise<boolean> =>
    syncBaseAction(
      { orchestrator, notifyInfo: deps.notifyInfo, notifyNeedsInput: deps.notifyNeedsInput, notifyError, t },
      id,
    )

  const rerunChecks = (id: string): Promise<void> =>
    rerunChecksAction(
      { orchestrator, notifyInfo: deps.notifyInfo, notifyNeedsInput: deps.notifyNeedsInput, notifyError, t },
      id,
    )

  async function abortOperation(id: string): Promise<void> {
    const task = tasks().find((candidate) => String(candidate.id) === id)
    if (!task?.worktreePath) return
    await abortOperationAction(
      {
        confirm: (title, body, confirmLabel) =>
          DialogConfirm.show(dialog, title, body, t("common.cancel"), confirmLabel).then((ok: unknown) => ok === true),
        notifyInfo: deps.notifyInfo,
        notifyError,
        t,
      },
      task.worktreePath,
      task.branch,
    )
  }

  return {
    syncBase,
    rerunChecks,
    abortOperation,
    createTask: (repo) => createTaskFlow(taskActions, repo ? { repo } : undefined),
    createTaskFromBranch: async (id) => {
      const task = taskActions.tasks().find((candidate) => candidate.id === id)
      if (task?.branch) await createTaskFlow(taskActions, { repo: task.repo, baseRef: task.branch })
    },
    deleteTask: (id) => deleteTaskFlow(taskActions, id),
    forgetProject: (repo) => forgetProjectFlow(taskActions, repo),
    renameTask: (id) => renameTaskFlow(taskActions, id),
    renameBranch,
    cycleVendor: (id) => cycleVendorFlow(taskActions, id),
    pickVendor: (id) => pickVendorFlow(taskActions, id),
    // Silent on success: the opened tab IS the new engine. Failures still toast.
    setVendor: async (id, vendor) => {
      await applyVendorChange(taskActions, id, vendor, { silentSuccess: true })
    },
    togglePin,
    moveTask,
    moveProject,
    setStatus: (id) => setStatusFlow(taskActions, id),
    moveToProject: (id) => moveToProjectFlow(taskActions, id),
    copyTaskField: (id, field, tabId) => {
      void copyTaskFieldFlow(taskActions, id, field, tabId)
    },
    showFieldNotes: (repo) => FieldNotesDialog.show(dialog, { repo, orchestrator }),
    confirmRunAgain,
    landTask,
    archiveTask,
  }
}
