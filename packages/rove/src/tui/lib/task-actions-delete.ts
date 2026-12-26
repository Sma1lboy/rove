import type { TaskDeleteReply } from "@sma1lboy/rove-client/client/remote-orchestrator-writes.ts"
import type { RoveOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { removeBot } from "@sma1lboy/rove-core/bots/session.ts"
import { BOT_CONNECTOR, listBots } from "@sma1lboy/rove-core/bots/store.ts"
import {
  hostedTaskKeys,
  killHostedSessions,
  listHostedSessions,
  openHostedSessionHost,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { errorMessage, errorWithHint, failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { checkpointsLeftTexts, removalBody } from "@sma1lboy/rove-core/lib/pure/removal-body.ts"
import { projectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { dirtyRefusalReason } from "@sma1lboy/rove-core/orchestrator/errors.ts"
import { childrenOf } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { type TeardownScope, teardownScope } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { TaskActionContext, TaskActionLogger } from "./task-actions"

async function stopHostedTask(
  taskId: string,
  tasks: readonly Task[],
  logger: TaskActionLogger,
  logPrefix: string,
  daemonScope?: TeardownScope,
): Promise<void> {
  const host = await openHostedSessionHost()
  if (!host) return
  try {
    const scope = daemonScope ?? teardownScope(tasks, taskId, new Set([taskId]))
    await killHostedSessions(host.rpc, hostedTaskKeys(await listHostedSessions(host.rpc), taskId, scope))
  } catch (err) {
    logger.error(`${logPrefix} kill hosted session failed:`, err)
  } finally {
    host.close()
  }
}

function removedTaskIsActive(orch: RoveOrchestrator, taskId: string): boolean {
  const read = (orch as { activeTaskSignal?: () => () => string | null }).activeTaskSignal
  if (typeof read !== "function") return true
  return read.call(orch)() === taskId
}

const NO_SCOPE_CHANGE: TeardownScope = { spare: [], also: [] }

export async function finishDeletedTaskFlow(opts: {
  readonly orch?: RoveOrchestrator
  readonly tasks: readonly Task[]
  readonly taskId: string
  readonly logger: TaskActionLogger
  readonly logPrefix: string
  readonly updateActiveTask?: boolean
  readonly scope?: TeardownScope
}): Promise<void> {
  if (opts.updateActiveTask && opts.orch && removedTaskIsActive(opts.orch, opts.taskId)) {
    await opts.orch.setActiveTask(null).catch(() => {})
  }
  await stopHostedTask(opts.taskId, opts.tasks, opts.logger, opts.logPrefix, opts.scope)
}

export async function forgetProjectFlow(ctx: TaskActionContext, repo: string): Promise<void> {
  if (!ctx.orch) return
  const ok = await ctx.confirm({
    title: t("tasks.confirm.forgetProjectTitle", {
      title: projectLabel(
        repo,
        ctx.tasks().map((task) => task.repo),
      ),
    }),
    body: t("tasks.confirm.forgetProjectBody"),
    cancelLabel: t("tasks.confirm.cancel"),
    confirmLabel: t("tasks.confirm.forgetProjectConfirm"),
  })
  if (!ok) return
  try {
    await ctx.orch.forgetProject(repo)
  } catch (err) {
    ctx.logger.error(`${ctx.logPrefix} forget project failed:`, err)
    ctx.notifyError?.(t("tasks.toast.forgetProjectFailed", { error: errorMessage(err) }))
    return
  }
  await ctx.reload?.()
}

function deleteBody(tasks: readonly Task[], task: Task, deleteBranch: boolean): string {
  const machine = task.workspace?.machine
  const body = removalBody(
    { id: task.id, kind: task.kind, machine },
    machine ? listMachines().flatMap((m) => (m.sandbox ? [{ alias: m.alias, owner: m.sandbox.owner }] : [])) : [],
    tasks.filter((row) => row.id !== task.id).map((row) => row.workspace?.machine),
  )
  if (body === "deleteBodyTask" && deleteBranch) return t("tasks.confirm.deleteBodyTaskBranch")
  return t(`tasks.confirm.${body}`, machine ? { machine } : undefined)
}

export async function deleteTaskFlow(ctx: TaskActionContext, taskId: string): Promise<void> {
  if (!ctx.orch) return
  const task = ctx.tasks().find((t) => t.id === taskId)
  if (!task) return
  const bot = task.connector === BOT_CONNECTOR ? listBots().find((row) => row.taskId === taskId) : undefined
  if (bot) {
    const ok = await ctx.confirm({
      title: t("tasks.confirm.deleteBotTitle", { title: task.title }),
      body: t("tasks.confirm.deleteBotBody"),
      cancelLabel: t("tasks.confirm.cancel"),
      confirmLabel: t("tasks.confirm.deleteBotConfirm"),
      danger: true,
    })
    if (!ok) return
    const orch = ctx.orch
    await removeBot(bot, {
      routine: async (id) => ("deleteAutomation" in orch ? orch.deleteAutomation(id) : undefined),
      routines: async () => ("listAutomations" in orch ? (await orch.listAutomations()).automations : []),
      session: async (id) => {
        const seat = ctx.tasks().find((row) => row.id === id)
        if (seat && !(await removeTask(ctx, seat, { deleteBranch: false, cascade: false })))
          throw new Error("session kept")
      },
    }).catch((err) => ctx.logger.error(`${ctx.logPrefix} bot delete stopped:`, err))
    return
  }
  const deleteBranch = task.kind !== "dir" && ctx.deleteBranchOnDelete?.() === true
  const children = childrenOf(ctx.tasks(), taskId)
  let cascade = false
  if (children.length > 0 && ctx.pickChildren) {
    const choice = await ctx.pickChildren({
      title: t("tasks.confirm.childrenTitle", { title: task.title, count: String(children.length) }),
      body: t("tasks.confirm.childrenBody"),
      promoteLabel: t("tasks.confirm.childrenPromote"),
      cascadeLabel: t("tasks.confirm.childrenCascade"),
      cancelLabel: t("tasks.confirm.cancel"),
    })
    if (choice === undefined) return
    cascade = choice === "cascade"
  } else {
    const ok = await ctx.confirm({
      title: t(task.kind === "dir" ? "tasks.confirm.deleteTitleDir" : "tasks.confirm.deleteTitle", {
        title: task.title,
      }),
      body: deleteBody(ctx.tasks(), task, deleteBranch),
      cancelLabel: t("tasks.confirm.cancel"),
      confirmLabel: t("tasks.confirm.deleteConfirm"),
      danger: true,
    })
    if (!ok) return
  }
  await removeTask(ctx, task, { deleteBranch, cascade })
}

async function removeTask(
  ctx: TaskActionContext,
  task: Task,
  opts: { readonly deleteBranch: boolean; readonly cascade: boolean },
): Promise<boolean> {
  const { orch } = ctx
  if (!orch) return false
  const { deleteBranch, cascade } = opts
  const taskId = task.id
  const cascadeOpt = cascade ? { cascade: true } : {}
  let reply: TaskDeleteReply | undefined
  let deleted = false
  const notDeleted = (err: unknown): string =>
    failedText(err, errorWithHint(err), (error) => t("tasks.toast.deleteFailed", { title: task.title, error }))
  try {
    reply = (await (deleteBranch || cascade
      ? orch.deleteTask(taskId, { ...(deleteBranch ? { deleteBranch: true } : {}), ...cascadeOpt })
      : orch.deleteTask(taskId))) as TaskDeleteReply | undefined
    deleted = true
  } catch (err) {
    const reason = dirtyRefusalReason(err)
    if (reason !== null) {
      const forceOk = await ctx.confirm({
        title: t("tasks.confirm.forceDeleteTitle", { title: task.title }),
        body: `${t("worktrees.delete.forceBody", { branch: task.branch || task.title })}\n\n${t("worktrees.delete.forceReason", { reason: reason.replace(`task ${taskId} `, "") })}`,
        cancelLabel: t("tasks.confirm.cancel"),
        confirmLabel: t("tasks.confirm.forceDeleteConfirm"),
        danger: true,
      })
      if (forceOk) {
        try {
          reply = (await orch.deleteTask(taskId, { force: true, ...cascadeOpt })) as TaskDeleteReply | undefined
          deleted = true
        } catch (forceErr) {
          ctx.logger.error(`${ctx.logPrefix} force delete failed:`, forceErr)
          ctx.notifyError?.(notDeleted(forceErr))
        }
      }
    } else {
      ctx.logger.error(`${ctx.logPrefix} delete failed:`, err)
      ctx.notifyError?.(notDeleted(err))
    }
  }
  if (!deleted) return false
  const titleOf = (id: string) => ctx.tasks().find((candidate) => candidate.id === id)?.title
  const lost = checkpointsLeftTexts(reply?.checkpointsLeft, titleOf, (key, params) => t(`tasks.toast.${key}`, params))
  for (const text of lost) ctx.notifyError?.(text)
  const removed = reply?.deleted ?? [taskId]
  const gone = new Set(removed)
  const remaining = ctx.tasks().filter((candidate) => !gone.has(candidate.id))
  for (const id of removed) {
    await finishDeletedTaskFlow({
      orch,
      tasks: remaining,
      taskId: id,
      logger: ctx.logger,
      logPrefix: ctx.logPrefix,
      updateActiveTask: ctx.updateActiveTask,
      scope: reply?.teardown?.[id] ?? (reply?.deleted ? NO_SCOPE_CHANGE : undefined),
    })
  }
  await ctx.reload?.()
  for (const id of removed) ctx.onTaskDeleted?.(id)
  return true
}
