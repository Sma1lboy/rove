import { useRenderer } from "@opentui/react"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { errorWithHint, failedText, userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { projectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import {
  type CodePlace,
  codeThere,
  enginesThere,
  publishPreflight,
  publishThere,
  syncThere,
} from "@sma1lboy/rove-core/machines/code-there.ts"
import { listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { DEFAULT_TASK_VENDOR, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { workspaceCapabilities } from "@sma1lboy/rove-daemon/workspace.ts"
import { copyTextToSystemClipboard } from "../../../tui/lib/clipboard-copy"
import {
  type TaskCopyField,
  copyTaskFieldFlow,
  cycleVendorFlow,
  deleteTaskFlow,
  forgetProjectFlow,
  moveToProjectFlow,
  pickVendorFlow,
  renameTaskFlow,
} from "../../../tui/lib/task-actions"
import { type CreateTaskContext, createTaskFlow } from "../../../tui/lib/task-create-flow"
import { BranchPickerDialog } from "../../component/branch-picker-dialog"
import { EnginePickerDialog } from "../../component/engine-picker-dialog"
import { FieldNotesDialog } from "../../component/field-notes-dialog"
import { ProjectPickerDialog } from "../../component/project-picker-dialog"
import { RunAgainDialog } from "../../component/run-again-dialog"
import { useLatest } from "../../lib/use-latest"
import type { DialogContext } from "../../ui/dialog"
import { DialogChoice } from "../../ui/dialog-choice"
import { DialogConfirm } from "../../ui/dialog-confirm"
import { buildBaseCreateTaskContext } from "../../ui/task-dialog-adapters"
import { runAgainBase, runAgainDraftKey } from "../handoff/quick-fork"
import { remoteTaskOf } from "../hub-singleton.ts"
import { abortOperationAction } from "./abort-operation-action"
import { archiveTaskAction } from "./archive-task-action"
import { runningEngineOf } from "./change-engine-action"
import { landTaskAction } from "./land-task-action"
import { publishTaskAction } from "./publish-task-action"
import { rerunChecksAction } from "./rerun-checks-action"
import { syncBaseAction } from "./sync-base-action"
import { useSessionAction } from "./use-session-action"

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

const codePlaceOf = (task: Task): CodePlace | undefined => remoteTaskOf(String(task.id)) ?? codeThere(task)

function explainIn(deps: WorkspaceTaskActionDeps, titleKey: string): (message: string) => void {
  const { dialog, t } = deps
  return (message) =>
    void DialogChoice.show(dialog, {
      title: t(titleKey),
      message,
      options: [{ value: true, label: t("common.close") }],
    })
}

const failuresOf = (deps: WorkspaceTaskActionDeps, id: string, titleKey: string): ((message: string) => void) =>
  remoteTaskOf(id) ? explainIn(deps, titleKey) : deps.notifyError

async function runLandTask(deps: WorkspaceTaskActionDeps, id: string): Promise<void> {
  const { orchestrator, tasks, dialog, notifyError, t } = deps
  const task = tasks().find((candidate) => String(candidate.id) === id)
  if (!task) return
  let there: CodePlace | undefined
  try {
    there = codePlaceOf(task)
  } catch (err) {
    return explainIn(deps, "tasks.menu.publish")(errorWithHint(err))
  }
  if (there) {
    const place = there
    const explain = explainIn(deps, "tasks.menu.publish")
    await publishTaskAction({
      host: place.machine,
      preflight: () => publishPreflight(place),
      publish: () => publishThere(place),
      confirm: (body) =>
        DialogConfirm.show(
          dialog,
          t("worktrees.land.publishTitle"),
          body,
          t("common.cancel"),
          t("tasks.menu.publish"),
        ).then((ok: unknown) => ok === true),
      notifyInfo: deps.notifyInfo,
      notifyNeedsInput: explain,
      notifyError: explain,
      t,
    })
    return
  }
  const several = (task.extraRepos?.length ?? 0) > 0
  const explain = explainIn(deps, "worktrees.land.button")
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
      notifyNeedsInput: several ? explain : deps.notifyNeedsInput,
      notifyError: several ? explain : notifyError,
      t,
      callerCwd: process.cwd(),
    },
    id,
    task.branch || task.title,
  )
}

async function runArchiveTask(
  deps: WorkspaceTaskActionDeps,
  id: string,
  onUnarchived: (taskId: string) => void,
): Promise<void> {
  const { orchestrator, tasks, dialog, t } = deps
  const task = tasks().find((candidate) => String(candidate.id) === id)
  if (!task) return
  await archiveTaskAction(
    {
      orchestrator,
      preflight: (taskId) => orchestrator.archivePreflight(taskId),
      confirmLost: (title, lost) =>
        DialogConfirm.show(
          dialog,
          t("tasks.archive.lostTitle", { title }),
          t("tasks.archive.lostBody", { titles: lost.join(", ") }),
          t("common.cancel"),
          t("tasks.menu.archive"),
        ).then((ok: unknown) => ok === true),
      confirmBusy: (title, lost) =>
        DialogConfirm.show(
          dialog,
          t("tasks.archive.busyTitle"),
          [
            t("tasks.archive.busyBody", { title }),
            ...(lost.length > 0 ? [t("tasks.archive.lostBody", { titles: lost.join(", ") })] : []),
          ].join("\n\n"),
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
      notifyError: failuresOf(deps, id, task.archived ? "tasks.menu.unarchive" : "tasks.menu.archive"),
      onUnarchived,
      t,
    },
    task,
  )
}

async function runAbortOperation(deps: WorkspaceTaskActionDeps, id: string): Promise<void> {
  const { tasks, dialog, notifyError, t } = deps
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

export function useWorkspaceTaskActions(deps: WorkspaceTaskActionDeps): WorkspaceTaskActions {
  const { orchestrator, tasks, dialog, notifyError, t } = deps
  const renderer = useRenderer()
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
    pickProject: (projects, ungrouped) => ProjectPickerDialog.show(dialog, { projects, ungrouped }),
    pickEngine: (opts) => EnginePickerDialog.show(dialog, opts),
    runningEngine: (task) => runningEngineOf(deps, task),
    engineIds: (id) => {
      const there = remoteTaskOf(id)
      if (!there) return undefined
      deps.notifyInfo(t("tasks.machine.readingEngines", { host: there.machine }))
      return enginesThere(there.machine)
    },
    startWithPrompt: deps.startWithPrompt,
    openScratch: deps.openScratch,
    copyText: (text) => copyTextToSystemClipboard(text, (payload) => renderer?.copyToClipboardOSC52(payload)),
    onTaskDeleted: deps.forgetTaskTabs,
  }

  const begin = useSessionAction(deps.selectedId())
  async function confirmRunAgain(id: string): Promise<Task | undefined> {
    const task = tasks().find((t) => t.id === id)
    if (!task) return undefined
    const signal = begin()
    const original = task.hasPrompt
      ? await orchestrator.taskPrompt(id).catch((err) => notifyError(userFacingErrorMessage(err)))
      : task.prompt
    if (original === undefined || signal.aborted) return undefined
    const baseRef = runAgainBase(task)
    const vendor = task.vendor ?? DEFAULT_TASK_VENDOR
    const target = [
      projectLabel(
        task.repo,
        tasks().map((other) => other.repo),
      ),
      baseRef,
      engineDisplayName(vendor),
    ].join(" · ")
    const prompt = await RunAgainDialog.show(dialog, {
      taskTitle: task.title,
      prompt: original,
      target,
      draftKey: runAgainDraftKey(task.id),
      signal,
    })
    return signal.aborted || prompt === undefined ? undefined : { ...task, baseRef, vendor, prompt }
  }

  return {
    syncBase: (id) => {
      const task = tasks().find((candidate) => String(candidate.id) === id)
      const away = task !== undefined && (remoteTaskOf(id) !== undefined || task.workspace?.backend === "remote")
      const several = (task?.extraRepos?.length ?? 0) > 0
      const explain = explainIn(deps, "tasks.menu.syncBase")
      return syncBaseAction(
        {
          orchestrator: {
            syncBase: async (taskId) => {
              const there = task && codePlaceOf(task)
              return there ? syncThere(there) : orchestrator.syncBase(taskId)
            },
          },
          notifyInfo: deps.notifyInfo,
          notifyNeedsInput: away || several ? explain : deps.notifyNeedsInput,
          notifyError: away || several ? explain : notifyError,
          t,
        },
        id,
      )
    },
    rerunChecks: (id) =>
      rerunChecksAction(
        {
          orchestrator,
          notifyInfo: deps.notifyInfo,
          notifyNeedsInput: deps.notifyNeedsInput,
          notifyError: failuresOf(deps, id, "tasks.menu.rerunChecks"),
          t,
        },
        id,
      ),
    abortOperation: (id) => runAbortOperation(deps, id),
    createTask: (repo) => createTaskFlow(taskActions, repo ? { repo } : undefined),
    createTaskFromBranch: async (id) => {
      const task = taskActions.tasks().find((candidate) => candidate.id === id)
      if (task?.branch) await createTaskFlow(taskActions, { repo: task.repo, baseRef: task.branch })
    },
    deleteTask: (id) => deleteTaskFlow({ ...taskActions, notifyError: failuresOf(deps, id, "tasks.menu.delete") }, id),
    forgetProject: (repo) => forgetProjectFlow(taskActions, repo),
    renameTask: (id) => renameTaskFlow({ ...taskActions, notifyError: failuresOf(deps, id, "tasks.menu.rename") }, id),
    renameBranch: async (id) => {
      const task = tasks().find((candidate) => candidate.id === id)
      if (!task || !workspaceCapabilities(task).ownsBranch) return
      let draft = task.branch
      let error: string | undefined
      for (;;) {
        const next = await BranchPickerDialog.show(dialog, {
          currentBranch: draft,
          repo: task.repo,
          host: remoteTaskOf(id) && task.origin?.hostLabel,
          ...(error ? { error } : {}),
        })
        if (!next) return
        try {
          await orchestrator.setBranch(id, next)
          return
        } catch (err) {
          draft = next
          error = failedText(err, errorWithHint(err), (error) =>
            t("tasks.toast.renameBranchFailed", { branch: task.branch, error }),
          )
        }
      }
    },
    cycleVendor: (id) =>
      cycleVendorFlow({ ...taskActions, notifyError: failuresOf(deps, id, "tasks.menu.changeEngine") }, id),
    pickVendor: (id) =>
      pickVendorFlow({ ...taskActions, notifyError: failuresOf(deps, id, "tasks.menu.changeEngine") }, id),
    togglePin: async (id) => {
      const task = tasks().find((candidate) => candidate.id === id)
      if (!task) return
      await orchestrator.setPinned(id, !task.pinned).catch((err) => {
        failuresOf(
          deps,
          id,
          "tasks.menu.pin",
        )(failedText(err, errorWithHint(err), (error) => t("tasks.toast.pinFailed", { error })))
      })
    },
    moveTask: async (id, delta) => {
      await orchestrator.moveTask(id, delta).catch((err) => {
        failuresOf(
          deps,
          id,
          "tasks.menu.reorder",
        )(failedText(err, errorWithHint(err), (error) => t("tasks.toast.moveFailed", { error })))
      })
    },
    moveProject: async (repo, target, side) => {
      await orchestrator.moveProject(repo, target, side).catch((err) => {
        notifyError(t("tasks.toast.moveFailed", { error: userFacingErrorMessage(err) }))
      })
    },
    moveToProject: (id) => moveToProjectFlow(taskActions, id),
    copyTaskField: (id, field, tabId) => {
      void copyTaskFieldFlow(taskActions, id, field, tabId)
    },
    showFieldNotes: (repo) => FieldNotesDialog.show(dialog, { repo, orchestrator, notifyError }),
    confirmRunAgain,
    landTask: (id) => runLandTask(deps, id),
    archiveTask: (id) => runArchiveTask(deps, id, (taskId) => onTaskUnarchivedRef.current?.(taskId)),
  }
}
