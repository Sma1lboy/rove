import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../../bots/bots.ts"
import { goesBehindSwitch } from "../../engine-pick/session-pick.ts"
import { t } from "../../i18n/index.ts"
import { rowOf } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { toast } from "../../ui.ts"
import { headlessLive, liveKey } from "../headless-live.ts"
import { type SendReply, deliver, edit, nextUnsentId, outbox, pending, sendError, stops } from "../outbox-store.ts"

const turnSince = (model: AppModel, taskId: string, tabId: string): number | undefined => {
  const status = rowOf(model, taskId)?.tabStatus?.[tabId]
  return status?.kind === "running" ? status.since : undefined
}

export async function sendNow(
  model: AppModel,
  taskId: string,
  tabId: string,
  id: number,
  justSent = false,
): Promise<void> {
  const key = liveKey(taskId, tabId)
  const turn = turnSince(model, taskId, tabId)
  const mark = (sending: boolean) =>
    edit(key, (items) => items.map((item) => (item.id === id ? { ...item, sending } : item)))
  mark(true)
  try {
    const send = pending.get(id)
    const result = send ? await send : null
    if (result && !result.delivered) return
    const item = outbox.get()[key]?.find((one) => one.id === id && !one.failed)
    const followUp = item?.followUp ?? result?.followUp
    if (followUp) {
      /* act-ok: 3 send-now waits on interrupt */
      const reply = await model.client.request<{ sending?: boolean; reason?: string }>("tab.interrupt", {
        taskId,
        tabId,
        followUp,
      })
      if (reply?.sending === false && !justSent)
        throw new Error(t(reply.reason === "sending" ? "chatbar.queuePasting" : "chatbar.queueGone"))
    } else if (item && turnSince(model, taskId, tabId) === turn)
      /* act-ok: 3 send-now waits on interrupt */
      await model.client.request("tab.interrupt", { taskId, tabId })
  } catch (err) {
    mark(false)
    throw err
  }
}

const QUEUES_ITSELF = "claude"
const READS_AT_ONCE = "codex"

export function midTurn(
  task: TaskRow | undefined,
  tabs: readonly TabRow[] | undefined,
  tabId: string,
): "queues" | "readsAtOnce" | "unknown" {
  if (chatsAsBot(task)) return "queues"
  const engine = tabs?.find((tab) => tab.id === tabId)?.engineProtocol ?? task?.engine?.protocol ?? task?.engine?.id
  return engine === QUEUES_ITSELF ? "queues" : engine === READS_AT_ONCE ? "readsAtOnce" : "unknown"
}

export function deliverNow(
  model: AppModel,
  taskId: string,
  tabId: string,
  prompt: string,
  ask?: string,
): Promise<SendReply> {
  const key = liveKey(taskId, tabId)
  const live = headlessLive.get()[key]
  const turn = turnSince(model, taskId, tabId)
  if ((!live?.working && turn === undefined) || live?.ask || stops.get()[key] !== undefined)
    return deliver(model, taskId, tabId, prompt, false, { ask })
  const id = nextUnsentId()
  const direct =
    midTurn(rowOf(model, taskId), model.tabs.get()[taskId], tabId) === "queues" && !goesBehindSwitch(key, true)
  const sent = deliver(model, taskId, tabId, prompt, true, { again: id, ask, hold: !direct, now: direct })
  const now = direct
    ? sendNow(model, taskId, tabId, id, true)
    : sent.then(async ({ queued }) => {
        if (queued && turnSince(model, taskId, tabId) === turn)
          /* act-ok: 3 send-now waits on interrupt */
          await model.client.request("tab.interrupt", { taskId, tabId })
      })
  now.catch((err) =>
    sent.then(
      () => toast(sendError(err), "error"),
      () => {},
    ),
  )
  return sent
}
