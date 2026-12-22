import { botTab, isBot } from "../bots/bots.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { worktreeGone } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { createStore, useSelector } from "../store.ts"
import { draftKey, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { type StartFailure, startFailureOf } from "../terminal/failure/engine-failure.tsx"
import { toast } from "../ui.ts"
import { liveKey } from "./headless-live.ts"
import type { Entry } from "./transcript-data.ts"
import { showChat } from "./transcript-focus.ts"

export interface Unsent {
  readonly id: number
  readonly text: string
  readonly failed?: string | { readonly unconfirmed: true }
  readonly waits?: boolean
  readonly hold?: boolean
  readonly queueId?: string
  readonly followUp?: string
  readonly sending?: boolean
  readonly cleared?: boolean
  readonly wakes?: boolean
  readonly failure?: StartFailure
}

export interface SendReply {
  readonly delivered: boolean
  readonly queued?: boolean
  readonly queueId?: string
  readonly followUp?: string
  readonly reason?: string
}

type Held = Readonly<Record<string, readonly Unsent[]>>
const KEPT = "rove.outbox"
const disk = typeof sessionStorage === "undefined" ? null : sessionStorage

export function keptOutbox(raw: string | null): { items: Held; since: [number, number][] } {
  try {
    const kept = JSON.parse(raw ?? "") as { items?: Held; since?: [number, number][] }
    if (kept.items && Array.isArray(kept.since)) {
      const items = Object.fromEntries(
        Object.entries(kept.items).map(([key, list]) => [
          key,
          list.map((item): Unsent => {
            if ((item.wakes || (item.hold && !item.queueId)) && !item.failed)
              return { ...item, failed: { unconfirmed: true } }
            if (item.waits && !item.hold && item.failed === t("chatbar.notArrived"))
              return { ...item, failed: { unconfirmed: true } }
            return item
          }),
        ]),
      )
      return { items, since: kept.since }
    }
  } catch {
    return { items: {}, since: [] }
  }
  return { items: {}, since: [] }
}

const kept = keptOutbox(disk?.getItem(KEPT) ?? null)
export const outbox = createStore<Held>(kept.items)
const shown = new Set<string>()
export const since = new Map<number, number>(kept.since)
export const tip = new Map<string, number>()
const squash = (text: string): string => text.replace(/\s+/g, "")
let ids = Math.max(0, ...kept.since.map(([id]) => id))
outbox.subscribe(() => {
  const items = outbox.get()
  const live = new Set(Object.values(items).flatMap((list) => list.map((item) => item.id)))
  disk?.setItem(KEPT, JSON.stringify({ items, since: [...since].filter(([id]) => live.has(id)) }))
})
export const pending = new Map<number, Promise<SendReply>>()

export const flies = (entry: Entry): boolean =>
  entry.role === "user" && Date.now() - Date.parse(entry.at) < 6000 && !shown.has(squash(entry.text))

export function edit(key: string, change: (items: readonly Unsent[]) => readonly Unsent[]): void {
  outbox.set({ ...outbox.get(), [key]: change(outbox.get()[key] ?? []) })
}

export function sendError(err: unknown): string {
  const code = err instanceof BridgeRequestError ? err.code : undefined
  if (code === "UNKNOWN_OP") return t("layout.composerOldBridge")
  if (code === "AWAITING_PERMISSION") return t("layout.composerAtMenu")
  if (code === "TAB_NOT_FOUND" || code === "ENGINE_NOT_RUNNING" || code === "NO_ENGINE_TAB")
    return t("layout.composerNoEngine")
  return err instanceof Error ? err.message : String(err)
}

export function landed(waiting: readonly Unsent[], from: ReadonlyMap<number, number>, entries: readonly Entry[]) {
  const last = entries.at(-1)?.index ?? -1
  return waiting.filter((item) => {
    if (item.hold || item.wakes || typeof item.failed === "string") return false
    const mark = from.get(item.id) ?? -1
    const otherConversation = mark > last
    const clear = /^\/clear\b/i.test(item.text.trim())
    if (clear && (otherConversation || (item.cleared && entries.length === 0))) return true
    const after = entries.filter((entry) => entry.index > (otherConversation ? -1 : mark))
    return after.some(
      (entry) =>
        (entry.role === "assistant" && !item.waits) ||
        (entry.compaction !== undefined && !item.waits && /^\/compact\b/i.test(item.text.trim())) ||
        (entry.role === "user" && squash(entry.text).includes(squash(item.text))),
    )
  })
}

export function queueRead(key: string, seen: readonly Unsent[]): void {
  if (seen.some((item) => item.queueId))
    edit(key, (items) => items.filter((item) => !item.queueId || !seen.includes(item)))
}

export async function sendNow(model: AppModel, taskId: string, tabId: string, id: number): Promise<void> {
  const key = liveKey(taskId, tabId)
  const mark = (sending: boolean) =>
    edit(key, (items) => items.map((item) => (item.id === id ? { ...item, sending } : item)))
  mark(true)
  try {
    const send = pending.get(id)
    if (send && !(await send).delivered) return
    const item = outbox.get()[key]?.find((item) => item.id === id && !item.failed)
    if (item)
      await model.client.request("tab.interrupt", {
        taskId,
        tabId,
        ...(item.followUp ? { followUp: item.followUp } : {}),
      })
  } catch (err) {
    mark(false)
    throw err
  }
}

const ENGINE_UP_MS = 10_000
const ENGINE_POLL_MS = 400
const asleep = new Set<string>(
  Object.entries(kept.items).flatMap(([key, items]) => (items.some((item) => item.wakes) ? [key] : [])),
)
const waking = createStore<Readonly<Record<string, Promise<void>>>>({})

export const useWaking = (taskId: string | undefined): boolean =>
  useSelector(
    waking,
    (all) => taskId !== undefined && Object.keys(all).some((key) => key.startsWith(liveKey(taskId, ""))),
  )

function wakeSession(model: AppModel, taskId: string, tabId: string): Promise<void> | undefined {
  const key = liveKey(taskId, tabId)
  const going = waking.get()[key]
  if (going) return going
  const payload = model.tasks.get()
  const listed = payload?.tasks.find((row) => row.id === taskId)
  const archived = listed ? undefined : payload?.archived?.find((row) => row.id === taskId)
  const row = listed ?? archived
  const gone = row !== undefined && worktreeGone(row)
  if (archived || gone) asleep.add(key)
  if (!asleep.has(key)) return undefined
  const wake = async () => {
    if (row && (archived || gone)) {
      const open = model.selection.get()
      if (open.taskId === taskId && open.tabId !== tabId) model.select(taskId, tabId)
      if (!isBot(row)) showChat(taskId)
      if (archived) await model.act("task.archive", { taskId, archived: false })
      if (gone) await model.client.request("task.ensureWorktree", { taskId })
    }
    await model.client.request("term.revive", { taskId, tabId, restartExited: true })
    const until = Date.now() + ENGINE_UP_MS
    while (true) {
      await model.refreshTabsNow(taskId)
      if (model.tabs.get()[taskId]?.find((tab) => tab.id === tabId)?.engineAlive) {
        asleep.delete(key)
        return
      }
      if (Date.now() > until) return
      await new Promise((resolve) => setTimeout(resolve, ENGINE_POLL_MS))
    }
  }
  const run = Promise.resolve()
    .then(wake)
    .finally(() => {
      const { [key]: _done, ...rest } = waking.get()
      waking.set(rest)
    })
  waking.set({ ...waking.get(), [key]: run })
  return run
}

export async function deliver(
  model: AppModel,
  taskId: string,
  tabId: string,
  prompt: string,
  waits: boolean,
  { again, hold = false }: { again?: number; hold?: boolean } = {},
): Promise<SendReply> {
  const key = liveKey(taskId, tabId)
  const id = again ?? ++ids
  shown.add(squash(prompt))
  since.set(id, tip.get(key) ?? -1)
  const wake = wakeSession(model, taskId, tabId)
  edit(key, (items) => [
    ...items.filter((item) => item.id !== id),
    { id, text: prompt, ...(waits ? { waits } : {}), ...(hold ? { hold } : {}), ...(wake ? { wakes: true } : {}) },
  ])
  const fail = (failed: string, failure?: StartFailure) => {
    if (!wake) return edit(key, (items) => items.map((item) => (item.id === id ? { ...item, failed, failure } : item)))
    edit(key, (items) => items.filter((item) => item.id !== id))
    const draft = draftKey(taskId, tabId)
    setDraft(draft, [getDraft(draft).trimEnd(), prompt].filter(Boolean).join("\n"))
    if (failure) void model.refreshTabsNow(taskId)
    else toast(failed, "error")
  }
  try {
    const bot = isBot(model.tasks.get()?.tasks.find((row) => row.id === taskId))
    const ask = (tab: boolean) =>
      model.client.request<SendReply>("tab.send", {
        taskId,
        ...(tab ? { tabId } : {}),
        prompt,
        ...(hold ? { queue: true } : {}),
        ...(bot && waits && !hold && tab ? { followUp: true } : {}),
      })
    const coldStart = bot && tabId === botTab([]) && !model.tabs.get()[taskId]?.some((tab) => tab.kind === "engine")
    const cold = (err: unknown) => coldStart && err instanceof BridgeRequestError && err.code === "TAB_NOT_FOUND"
    const awake = () => {
      since.set(id, tip.get(key) ?? -1)
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, wakes: false } : item)))
      return ask(true)
    }
    const request = (wake ? wake.then(awake) : ask(true)).catch((err) => (cold(err) ? ask(false) : Promise.reject(err)))
    pending.set(id, request)
    const res = await request
    if (res.followUp)
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, followUp: res.followUp } : item)))
    else if (res.queued)
      edit(key, (items) =>
        items.map((item) => (item.id === id ? { ...item, hold: true, queueId: res.queueId ?? String(id) } : item)),
      )
    else if (res.delivered && hold)
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, hold: false, sending: true } : item)))
    else if (!res.delivered) fail(t("layout.composerNotSent", { reason: res.reason ?? "" }))
    else if (/^\/clear\b/i.test(prompt.trim()))
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, cleared: true } : item)))
    return res
  } catch (err) {
    fail(sendError(err), startFailureOf(err))
    throw err
  } finally {
    pending.delete(id)
  }
}
