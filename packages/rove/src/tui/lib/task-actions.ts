import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { availableEngineIds } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { errorMessage, errorWithHint, failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { getSavedRepos, isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import { DEFAULT_TASK_VENDOR, type Task, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { nextVendorWithin } from "@sma1lboy/rove-core/types/vendor.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"

export interface TaskActionLogger {
  error(message?: unknown, ...optionalParams: unknown[]): void
}

export interface ConfirmPrompt {
  readonly title: string
  readonly body: string
  readonly cancelLabel: string
  readonly confirmLabel: string
  readonly danger?: boolean
}

export interface ChildrenPrompt {
  readonly title: string
  readonly body: string
  readonly promoteLabel: string
  readonly cascadeLabel: string
  readonly cancelLabel: string
}

export interface TextPromptOpts {
  readonly dialogTitle?: string
  readonly fieldLabel?: string
  readonly error?: string
}

interface EnginePickOpts {
  readonly engines: readonly VendorId[]
  readonly current: VendorId
  readonly currentEffort?: string
  readonly currentModel?: string
}
export interface EnginePick {
  readonly vendor: VendorId
  readonly effort?: string
  readonly model?: string
}

export interface RunningEngine {
  readonly vendor: VendorId
  readonly model?: string
  readonly modelEffort?: string
  readonly change: (pick: EnginePick) => Promise<void>
}

export interface TaskActionContext {
  readonly orch: RoveOrchestrator | null
  readonly tasks: () => readonly Task[]
  readonly confirm: (prompt: ConfirmPrompt) => Promise<boolean>
  readonly promptText: (initial: string, opts?: TextPromptOpts) => Promise<string | undefined>
  readonly engineIds?: (taskId: string) => Promise<readonly VendorId[]> | undefined
  readonly pickEngine?: (opts: EnginePickOpts) => Promise<EnginePick | undefined>
  readonly runningEngine?: (task: Task) => RunningEngine | undefined
  readonly pickProject?: (projects: readonly string[], ungrouped: boolean) => Promise<string | null | undefined>
  readonly copyText?: (text: string) => Promise<boolean>
  readonly logger: TaskActionLogger
  readonly logPrefix: string
  readonly notifyError?: (message: string, opts?: ToastOptions) => void
  readonly notifyInfo?: (message: string, opts?: ToastOptions) => void
  readonly reload?: () => Promise<void>
  readonly updateActiveTask?: boolean
  readonly onTaskDeleted?: (taskId: string) => void
  readonly deleteBranchOnDelete?: () => boolean
  readonly pickChildren?: (prompt: ChildrenPrompt) => Promise<"promote" | "cascade" | undefined>
}

export { deleteTaskFlow, finishDeletedTaskFlow, forgetProjectFlow } from "./task-actions-delete"

export async function renameTaskFlow(ctx: TaskActionContext, taskId: string): Promise<void> {
  const task = ctx.tasks().find((t) => t.id === taskId)
  if (!task || !ctx.orch) return
  let draft = task.title
  let error: string | undefined
  for (;;) {
    const next = error ? await ctx.promptText(draft, { error }) : await ctx.promptText(draft)
    if (!next) return
    try {
      await ctx.orch.setTitle(taskId, next)
      break
    } catch (err) {
      ctx.logger.error(`${ctx.logPrefix} task.rename failed:`, err)
      draft = next
      error = failedText(err, errorWithHint(err), (error) => t("tasks.toast.renameFailed", { error }))
    }
  }
  await ctx.reload?.()
}

export async function renameBranchFlow(ctx: TaskActionContext, taskId: string): Promise<void> {
  const task = ctx.tasks().find((t) => t.id === taskId)
  if (!task || !ctx.orch) return
  let draft = task.branch
  let error: string | undefined
  for (;;) {
    const next = await ctx.promptText(draft, {
      dialogTitle: t("tasks.renameBranch.title"),
      fieldLabel: t("tasks.renameBranch.fieldLabel"),
      ...(error ? { error } : {}),
    })
    if (!next) return
    try {
      await ctx.orch.setBranch(taskId, next)
      break
    } catch (err) {
      ctx.logger.error(`${ctx.logPrefix} task.setBranch failed:`, err)
      draft = next
      error = t("tasks.toast.renameBranchFailed", { branch: task.branch, error: errorMessage(err) })
    }
  }
  await ctx.reload?.()
}

export async function applyVendorChange(
  ctx: Pick<TaskActionContext, "orch" | "logger" | "logPrefix" | "notifyError" | "notifyInfo">,
  taskId: string,
  next: VendorId,
  opts: {
    readonly silentSuccess?: boolean
    readonly effort?: string
    readonly model?: string
  } = {},
): Promise<boolean> {
  if (!ctx.orch) return false
  try {
    await ctx.orch.setVendor(taskId, next, opts.effort, opts.model)
  } catch (err) {
    ctx.logger.error(`${ctx.logPrefix} task.setVendor failed:`, err)
    ctx.notifyError?.(failedText(err, errorWithHint(err), (error) => t("tasks.toast.switchEngineFailed", { error })))
    return false
  }
  if (!opts.silentSuccess) ctx.notifyInfo?.(t("tasks.toast.engineSwitched", { engine: engineDisplayName(next) }))
  return true
}

async function engineChoices(ctx: TaskActionContext, taskId: string): Promise<readonly VendorId[] | undefined> {
  try {
    return await (ctx.engineIds?.(taskId) ?? availableEngineIds())
  } catch (err) {
    ctx.notifyError?.(t("tasks.toast.switchEngineFailed", { error: errorWithHint(err) }))
    return undefined
  }
}

export async function pickVendorFlow(ctx: TaskActionContext, taskId: string): Promise<void> {
  const task = ctx.tasks().find((t) => t.id === taskId)
  if (!task || !ctx.pickEngine) return
  const running = ctx.runningEngine?.(task)
  const from = running ?? task
  const current = from.vendor ?? DEFAULT_TASK_VENDOR
  const engines = await engineChoices(ctx, taskId)
  if (!engines) return
  const pick = await ctx.pickEngine({
    engines: engines.length > 0 ? engines : [current],
    current,
    currentEffort: from.modelEffort,
    currentModel: from.model,
  })
  if (!pick) return
  const sameEffort = pick.effort === undefined || pick.effort === (from.modelEffort ?? "")
  const sameModel = pick.model === undefined || pick.model === (from.model ?? "")
  if (pick.vendor === current && sameEffort && sameModel) return
  if (running && pick.vendor === current) return running.change(pick)
  await applyVendorChange(ctx, taskId, pick.vendor, { effort: pick.effort, model: pick.model })
}

export async function cycleVendorFlow(ctx: TaskActionContext, taskId: string): Promise<void> {
  const task = ctx.tasks().find((t) => t.id === taskId)
  if (!task || !ctx.orch || runsBot(task.connector)) return
  const engines = await engineChoices(ctx, taskId)
  if (!engines) return
  const next = nextVendorWithin(engines, task.vendor ?? DEFAULT_TASK_VENDOR)
  if (!(await applyVendorChange(ctx, taskId, next))) return
  await ctx.reload?.()
}

export type TaskCopyField = "branch" | "path" | "id" | "tab"

export function tabAddress(taskId: string, tabId: string): string {
  return `--task-id ${taskId} --tab ${tabId}`
}

const COPIED_TOAST: Record<TaskCopyField, string> = {
  branch: "tasks.toast.copiedBranch",
  path: "tasks.toast.copiedPath",
  id: "tasks.toast.copiedId",
  tab: "tasks.toast.copiedTab",
}

export async function copyTaskFieldFlow(
  ctx: TaskActionContext,
  taskId: string,
  field: TaskCopyField,
  tabId?: string,
): Promise<void> {
  const task = ctx.tasks().find((candidate) => candidate.id === taskId)
  if (!task || !ctx.copyText) return
  if (field === "tab" && !tabId) return
  const text =
    field === "branch"
      ? task.branch
      : field === "path"
        ? task.worktreePath
        : field === "tab"
          ? tabAddress(task.id, tabId ?? "")
          : task.id
  if (text === "") return
  if (!(await ctx.copyText(text))) {
    ctx.notifyError?.(t("tasks.toast.copyFailed"))
    return
  }
  ctx.notifyInfo?.(t(COPIED_TOAST[field], { text }))
}

export async function moveToProjectFlow(ctx: TaskActionContext, taskId: string): Promise<void> {
  const task = ctx.tasks().find((candidate) => candidate.id === taskId)
  if (!task || !ctx.orch || !ctx.pickProject) return
  if (task.parentTaskId) {
    try {
      await ctx.orch.setParent(taskId, null)
    } catch (err) {
      ctx.logger.error(`${ctx.logPrefix} task.setParent failed:`, err)
      ctx.notifyError?.(t("tasks.toast.moveToProjectFailed", { error: errorMessage(err) }))
      return
    }
    await ctx.reload?.()
    return
  }
  const ungrouped = isUngrouped(task)
  const offerUngrouped = task.kind === "dir" && !ungrouped
  const projects = getSavedRepos().filter((repo) => !isRemoteRepoKey(repo) && (ungrouped || !samePath(repo, task.repo)))
  if (projects.length === 0 && !offerUngrouped) {
    ctx.notifyInfo?.(t("tasks.moveToProject.empty"))
    return
  }
  const repo = await ctx.pickProject(projects, offerUngrouped)
  if (repo === undefined) return
  try {
    await ctx.orch.moveTaskToProject(taskId, repo)
  } catch (err) {
    ctx.logger.error(`${ctx.logPrefix} task.moveToProject failed:`, err)
    ctx.notifyError?.(t("tasks.toast.moveToProjectFailed", { error: errorMessage(err) }))
    return
  }
  ctx.notifyInfo?.(t("tasks.toast.movedToProject", { project: repo ?? t("tasks.moveToProject.ungrouped") }))
  await ctx.reload?.()
}
