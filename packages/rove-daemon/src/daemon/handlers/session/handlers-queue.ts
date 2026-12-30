import { ROVE_API_VERSION } from "@sma1lboy/rove-mod-sdk/contract"
import { deliveryFooter } from "../../contracts/delivery-contracts.ts"
import type { DocNotice } from "../../contracts/doc-contracts.ts"
import { participantPrompt } from "../../contracts/participant-contracts.ts"
import { logDaemonError } from "../../infra/crash-log.ts"
import { noteSend } from "../../infra/sent-once.ts"
import { ptyScopeFor } from "../../pty/pty-alias.ts"
import { COMMANDS, DRAFT, type EngineRestart } from "../../stores/prompt-queue-switch.ts"
import { DROPPED, type PromptQueue, type QueuedPrompt, UNSURE } from "../../stores/prompt-queue.ts"
import { rowReopening } from "../../stores/tabs-ops.ts"
import { optionalBoolean, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"
import { docNotice } from "../work/handlers-docs.ts"

function queueOf(ctx: DaemonHandlerContext): PromptQueue {
  if (!ctx.promptQueue) throw new Error("this daemon has no prompt queue")
  return ctx.promptQueue
}

export function awaitingMenu(
  ctx: Pick<DaemonHandlerContext, "rowStatus" | "promptQueue">,
  taskId: string,
  tabId: string,
): boolean {
  const status = ctx.rowStatus?.list().tasks[taskId]?.tabs[tabId]
  if (status?.kind === "needs-input" && !status.pane) return true
  return ctx.promptQueue?.restUnconfirmed(taskId, tabId, ctx.rowStatus?.answeredAt(taskId, tabId)) === true
}

export function heldBack(
  ctx: Pick<DaemonHandlerContext, "activity" | "rowStatus" | "promptQueue" | "tabs">,
  item: Pick<QueuedPrompt, "taskId" | "tabId" | "restart">,
): "busy" | "awaiting-permission" | null {
  if (ctx.tabs?.get(item.taskId).state?.tabs.some((tab) => tab.id === item.tabId && rowReopening(tab))) return "busy"
  const state = ctx.activity.stateOf(item.taskId, item.tabId)
  if (state === "permission_needed" || awaitingMenu(ctx, item.taskId, item.tabId)) return "awaiting-permission"
  if (state === "running" || (state === "rate_limited" && !item.restart)) return "busy"
  return null
}

function docNoteFor(
  ctx: DaemonHandlerContext,
  { taskId, tabId, text }: QueuedPrompt,
  vendor?: string,
): DocNotice | null {
  const row = ctx.tabs?.get(taskId).state?.tabs.find((tab) => tab.id === tabId && tab.kind === "engine")
  const engine = typeof row?.vendor === "string" ? row.vendor : vendor
  if (text.trimStart().startsWith("/") || !ctx.runtime.wantsDocNote?.({ taskId, tabId, engine })) return null
  try {
    return docNotice({ taskId, tabId }, ctx)
  } catch (err) {
    logDaemonError("queue-doc-note", err)
    return null
  }
}

const RESTART_WAITS: Readonly<Record<string, string>> = {
  ENGINE_DRAFT: DRAFT,
  COMMANDS_RUNNING: COMMANDS,
  TASK_BUSY: "busy",
}

async function restartQueued(
  ctx: DaemonHandlerContext,
  item: QueuedPrompt,
  pins: EngineRestart,
): Promise<string | null> {
  if (!ctx.runtime.invokeApi) return "this daemon cannot switch a running engine"
  const reply = await ctx.runtime.invokeApi(
    "tab-engine",
    { "task-id": item.taskId, tab: item.tabId, when: "idle", ...pins },
    ctx.daemon.socketPath,
  )
  if (reply.ok) return null
  const waits = RESTART_WAITS[reply.error.code]
  if (waits) return waits
  logDaemonError("queue-engine-restart", new Error(`${reply.error.code}: ${reply.error.message}`))
  return `${UNSURE}:${reply.error.code}`
}

function restartOf(payload: Readonly<Record<string, unknown>>): EngineRestart | undefined {
  if (typeof payload.restart !== "object" || payload.restart === null) return undefined
  const { model, effort } = payload.restart as Record<string, unknown>
  return { ...(typeof model === "string" ? { model } : {}), ...(typeof effort === "string" ? { effort } : {}) }
}

export async function pasteQueued(ctx: DaemonHandlerContext, item: QueuedPrompt): Promise<string | null> {
  const task = ctx.orch.getTask(item.taskId)
  if (!task || task.deletion || !task.worktreePath) return "task is gone"
  const blocked = heldBack(ctx, item)
  if (blocked) return blocked
  if (item.restart) return restartQueued(ctx, item, item.restart)
  const { by } = item
  if (by && ctx.participants?.get(by.id)?.taskId !== item.taskId) return DROPPED
  let deliveryId: string | null = null
  let writing = false
  let news: DocNotice | null = null
  const giveBack = () => {
    if (news?.text) docNotice({ taskId: item.taskId, tabId: item.tabId, giveBack: news.taken }, ctx)
  }
  try {
    if (item.expectReport || (task.requireReport === true && !item.notice && !by)) {
      const delivery = await ctx.deliveries.arm({
        taskId: task.id,
        tabId: item.tabId,
        source: "send",
        promptHead: item.text,
      })
      deliveryId = delivery.id
    }
    news = by ? null : docNoteFor(ctx, item, task.vendor)
    const own = by ? participantPrompt(by, item.text) : item.text
    const said = news?.text ? `${news.text}\n\n${own}` : own
    const text = deliveryId ? `${said}\n\n${deliveryFooter(deliveryId, ctx.runtime.roveApiInvocation())}` : said
    writing = true
    const result = await ctx.runtime.deliverPromptToLiveEngineTabDetailed(
      {
        id: task.id,
        vendor: task.vendor,
        command: task.command,
        worktreePath: task.worktreePath,
        scope: ptyScopeFor(ctx.orch.listTasks(), task.id),
        tabId: item.tabId,
        once: `queue-${item.id}-${item.at}`,
        ...(by ? { guarded: true } : {}),
      },
      text,
    )
    if (result.outcome !== "delivered") {
      giveBack()
      if (deliveryId) await ctx.deliveries.cancel(deliveryId)
      return result.outcome
    }
    if (deliveryId) await ctx.deliveries.setTab(deliveryId, result.tabId)
    return null
  } catch (err) {
    logDaemonError("queue-handover", err)
    if (writing) return UNSURE
    if (deliveryId) await ctx.deliveries.cancel(deliveryId).catch(() => {})
    return err instanceof Error ? err.message : String(err)
  }
}

export const QUEUE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "queue.add",
    handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const task = ctx.orch.getTask(taskId)
      if (!task || task.deletion) throw new Error(`task not found: ${taskId}`)
      const tabId = requireString(payload, "tabId")
      const { held } = payload
      const added = queueOf(ctx).add({
        taskId,
        tabId,
        text: requireString(payload, "text"),
        expectReport: optionalBoolean(payload, "expectReport") === true,
        restart: restartOf(payload),
        ...(held === true || held === DRAFT || held === COMMANDS ? { held } : {}),
      })
      const once = optionalString(payload, "once")
      if (once && added.queued) {
        const { item, position } = added
        const result = { ok: true, taskId, tabId, queued: true, queueId: item.id, position }
        noteSend("daemon", once, { result: { apiVersion: ROVE_API_VERSION, ok: true, result } })
      }
      return added
    },
  },
  {
    name: "queue.list",
    handle(payload, ctx) {
      const queue = queueOf(ctx)
      for (const item of queue.list()) if (!ctx.orch.getTask(item.taskId)) queue.cancel(item.id)
      return { items: queue.rows(optionalString(payload, "taskId")) }
    },
  },
  {
    name: "queue.edit",
    handle(payload, ctx) {
      const text = requireString(payload, "text")
      if (text.trim().length === 0) throw new Error("text is empty; take the prompt back with queue.cancel instead")
      return queueOf(ctx).edit(requireString(payload, "id"), text)
    },
  },
  {
    name: "queue.cancel",
    handle(payload, ctx) {
      return queueOf(ctx).cancel(requireString(payload, "id"))
    },
  },
  {
    name: "queue.send",
    handle(payload, ctx) {
      return queueOf(ctx).sendNow(requireString(payload, "id"))
    },
  },
  {
    name: "queue.setAside",
    handle(payload, ctx) {
      const back = payload.bringBack
      if (Array.isArray(back)) {
        queueOf(ctx).bringBack(back.map(String))
        return { items: [] }
      }
      return { items: queueOf(ctx).setAside(requireString(payload, "taskId"), requireString(payload, "tabId")) }
    },
  },
  {
    name: "send.check",
    handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const named = optionalString(payload, "tabId")
      const tabs = named
        ? [named]
        : [
            ...new Set([
              ...Object.keys(ctx.rowStatus?.list().tasks[taskId]?.tabs ?? {}),
              ...(ctx.promptQueue?.tabsOf(taskId) ?? []),
            ]),
          ]
      return {
        awaiting: tabs.filter((tab) => awaitingMenu(ctx, taskId, tab)),
        settleMs: Math.max(0, ...tabs.map((tab) => ctx.promptQueue?.settleLeft(taskId, tab) ?? 0)),
      }
    },
  },
]
