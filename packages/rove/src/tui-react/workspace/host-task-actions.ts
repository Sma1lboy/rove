import { useRenderer } from "@opentui/react"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import type { ToastOptions } from "@sma1lboy/rove-core/lib/notify-state.ts"
import { listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace"
import { copyTextToSystemClipboard } from "../../tui/lib/clipboard-copy"
import {
  type TaskCopyField,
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
import { useLatest } from "../lib/use-latest"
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
  notifyInfo: (message: string, opts?: ToastOptions) => void
  notifyNeedsInput: (message: string) => void
  onTaskUnarchived?: (taskId: string) => void
  t: (key: string, params?: Record<string, string | number>) => string
  selectedId: () => string | null
  setSelectedId: (id: string | null) => void
  selectedTask: () => Task | undefined
  activateTask: (id: string) => Promise<void>
  forgetTaskTabs: (taskId: string) => void
  startWithPrompt?: CreateTaskContext["startWithPrompt"]
  openScratch?: CreateTaskContext["openScratch"]
  promptNewTask: CreateTaskContext["promptNewTask"]
}

export type WorkspaceTaskActions = {
  createTask: (repo?: string) => Promise<void>
  createTaskFromBranch: (id: string) => Promise<void>
  deleteTask: (id: string) => Promise<void>
  forgetProject: (repo: string) => Promise<void>
  renameTask: (id: string) => Promise<void>
  renameBranch: (id: string) => Promise<void>
  cycleVendor: (id: string) => Promise<void>
  pickVendor: (id: string) => Promise<void>
  togglePin: (id: string) => Promise<void>
  moveTask: (id: string, delta: -1 | 1) => Promise<void>
  moveProject: (repo: string, target: string, side: "before" | "after") => Promise<void>
  setStatus: (id: string) => Promise<void>
  moveToProject: (id: string) => Promise<void>
  copyTaskField: (id: string, field: TaskCopyField, tabId?: string) => void
  showFieldNotes: (repo: string) => void
  confirmRunAgain: (id: string) => Promise<Task | undefined>
  landTask: (id: string) => Promise<void>
  archiveTask: (id: string) => Promise<void>
  syncBase: (id: string) => Promise<boolean>
  rerunChecks: (id: string) => Promise<void>
  abortOperation: (id: string) => Promise<void>
}

export function useWorkspaceTaskActions(deps: WorkspaceTaskActionDeps): WorkspaceTaskActions {
  const { orchestrator, tasks, dialog, notifyError } = deps
  const renderer = useRenderer()
  const t = deps.t
  const onTaskUnarchivedRef = useLatest(deps.onTaskUnarchived)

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
    pickStatus: (current) => StatusPickerDialog.show(dialog, { current }),
    pickProject: (projects, ungrouped) => ProjectPickerDialog.show(dialog, { projects, ungrouped }),
    pickEngine: (opts) => EnginePickerDialog.show(dialog, opts),
    startWithPrompt: deps.startWithPrompt,
    openScratch: deps.openScratch,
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
    if (task?.prompt === undefined) return undefined
    const ok = await RunAgainDialog.show(dialog, { taskTitle: task.title, prompt: task.prompt })
    return ok === true ? task : undefined
  }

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
        ownedSandbox: (taskId) => listMachines().find((m) => m.sandbox?.owner === taskId)?.alias,
        confirmSandbox: (title, machine) =>
          DialogConfirm.show(
            dialog,
            t("tasks.confirm.archiveSandboxTitle", { title }),
            t("tasks.confirm.archiveSandboxBody", { machine }),
            t("common.cancel"),
            t("tasks.confirm.archiveSandboxConfirm"),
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
        onUnarchived: (taskId) => onTaskUnarchivedRef.current?.(taskId),
        t,
      },
      task,
    )
  }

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
