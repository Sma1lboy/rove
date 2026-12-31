import type { GroupQueued, GroupThread, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { leaveUnsent, lost, saidSince, unconfirmed } from "../transcript/outbox-store.ts"
import { type Send, dropSend, onceKey, recordSend } from "./log.ts"

const JUST_BEFORE_MS = 60_000

type Message = Pick<Send, "op" | "args"> & { readonly since?: number }

export const queuedIn = (
  taskId: string,
  tabId: string,
  { text, ask, at }: { readonly text: string; readonly ask?: string; readonly at?: number },
): Message => ({ op: "tab.send", args: { taskId, tabId, prompt: text, ask }, since: at })

export const queuedInGroup = (id: string, { text, files, quote, thread }: GroupQueued): Message => ({
  op: "bots.groupSend",
  args: { id, text, files, replyTo: quote?.ref, thread, queue: true },
})

const detail = (err: unknown) => (err instanceof BridgeRequestError ? err.detail : undefined)
const doubtful = (err: unknown, args: Send["args"]): boolean =>
  detail(err)?.spent === true || (unconfirmed(err) && args.followUp !== true)
export const cutMidway = (err: unknown): boolean => detail(err)?.sent === true
const settled = (reply: unknown): boolean => {
  const { cancelled, ok, reason } = (reply ?? {}) as { cancelled?: boolean; ok?: boolean; reason?: string }
  return cancelled === true || ok === true || reason === "sending"
}

export const lineBack = (model: AppModel) =>
  new Promise<void>((done) => {
    const off = model.client.onOpen(() => {
      done()
      queueMicrotask(() => off())
    })
  })

export async function saidInGroup(model: AppModel, id: unknown, text: string, at: number): Promise<GroupTurn[]> {
  const [thread, past] = await Promise.all([
    model.client.request<GroupThread>("bots.groupRead", { id }),
    model.client.request<{ turns: GroupTurn[] }>("bots.groupHistory", { id, before: Number.MAX_SAFE_INTEGER }),
  ])
  return [...past.turns, ...(thread.turn ? [thread.turn] : [])].filter(
    (turn) => !turn.author && turn.at && saidSince(turn.text, turn.at, { text, at }),
  )
}

async function leave(model: AppModel, send: Send, sure = false): Promise<void> {
  const { op, args } = send
  const at = send.taking?.since ?? send.at - JUST_BEFORE_MS
  if (op === "tab.send") {
    const { taskId, tabId, prompt, ask } = args as { taskId: string; tabId: string; prompt: string; ask?: string }
    const why = sure ? { failed: t("chatbar.notArrived") } : { once: onceKey(), failed: { unconfirmed: true as const } }
    lost.add(leaveUnsent(taskId, tabId, { text: prompt, ask, at, ...why }))
    return
  }
  const said = sure ? [] : await saidInGroup(model, args.id, String(args.text), at).catch(() => [])
  if (said.length === 0) recordSend({ once: onceKey(), at: send.at, op, args, left: true, failed: true })
}

export async function takeBack<T>(model: AppModel, op: string, args: Send["args"], message: Message): Promise<T> {
  const { since, ...words } = message
  const send: Send = { once: onceKey(), at: Date.now(), ...words, taking: { op, args, since } }
  recordSend(send)
  let cut = false
  try {
    for (;;) {
      try {
        const reply = await model.client.request<T>(op, { ...args, token: send.once })
        if (cut && !settled(reply)) await leave(model, send)
        return reply
      } catch (err) {
        if (!cutMidway(err)) {
          if (cut || doubtful(err, args)) await leave(model, send)
          throw err
        }
        cut = true
        await lineBack(model)
      }
    }
  } finally {
    dropSend(send.once)
  }
}

export async function settleTaken(model: AppModel, send: Send): Promise<void> {
  const { op, args } = send.taking ?? send
  try {
    const reply = await model.client.request<{ reason?: string }>(op, { ...args, token: send.once })
    if (reply?.reason !== "sending") await leave(model, send, settled(reply))
  } catch (err) {
    if (model.client.conn.get().state !== "open") return
    await leave(model, send)
  }
  dropSend(send.once)
}
