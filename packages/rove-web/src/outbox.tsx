import { useEffect, useMemo } from "react"
import { flyFromComposer } from "./bot-hello.tsx"
import { botTab, isBot } from "./bots.ts"
import { BridgeRequestError } from "./bridge.ts"
import { liveKey } from "./headless-live.ts"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { createStore, useStore } from "./store.ts"
import { draftKey, getDraft, setDraft } from "./term-drafts.ts"
import { type Entry, splitImageRefs } from "./transcript-data.ts"
import { ImageRef } from "./transcript-image.tsx"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { QueueRows } from "./ui/chat-composer.tsx"
import { Dots } from "./ui/dots.tsx"
import { Icon } from "./ui/icon.tsx"
import * as s from "./ui/transcript.ts"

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
            if (item.hold && !item.queueId && !item.failed) return { ...item, failed: t("chatbar.notArrived") }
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
const since = new Map<number, number>(kept.since)
const tip = new Map<string, number>()
const squash = (text: string): string => text.replace(/\s+/g, "")
let ids = Math.max(0, ...kept.since.map(([id]) => id))
outbox.subscribe(() => {
  const items = outbox.get()
  const live = new Set(Object.values(items).flatMap((list) => list.map((item) => item.id)))
  disk?.setItem(KEPT, JSON.stringify({ items, since: [...since].filter(([id]) => live.has(id)) }))
})
const pending = new Map<number, Promise<SendReply>>()
const STUCK_MS = 4000

export const flies = (entry: Entry): boolean =>
  entry.role === "user" && Date.now() - Date.parse(entry.at) < 6000 && !shown.has(squash(entry.text))

function edit(key: string, change: (items: readonly Unsent[]) => readonly Unsent[]): void {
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
    if (item.hold || typeof item.failed === "string") return false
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
  edit(key, (items) => [
    ...items.filter((item) => item.id !== id),
    { id, text: prompt, ...(waits ? { waits } : {}), ...(hold ? { hold } : {}) },
  ])
  const fail = (failed: string) =>
    edit(key, (items) => items.map((item) => (item.id === id ? { ...item, failed } : item)))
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
    const request = ask(true).catch((err) => (cold(err) ? ask(false) : Promise.reject(err)))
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
    fail(sendError(err))
    throw err
  } finally {
    pending.delete(id)
  }
}

function Sent({ model, text }: { model: AppModel; text: string }) {
  const said = splitImageRefs(text)
  return (
    <>
      {said.text !== "" && <MarkdownView source={said.text} />}
      {said.images.length > 0 && (
        <div className={s.CHAT_IMAGES}>
          {said.images.map((path) => (
            <ImageRef key={path} model={model} path={path} />
          ))}
        </div>
      )}
    </>
  )
}

export function Outbox({
  model,
  taskId,
  tabId,
  entries,
  idle,
  refresh,
  ask,
}: {
  model: AppModel
  taskId: string
  tabId: string
  entries: readonly Entry[]
  idle?: boolean
  refresh?: () => Promise<void>
  ask?: string
}) {
  const key = liveKey(taskId, tabId)
  const all = useStore(outbox)[key]
  const ahead = (all ?? []).some((item) => item.waits && !item.hold && item.failed === undefined)
  useEffect(() => {
    if (ask && ahead) void model.client.request("live.control", { taskId, tabId, op: "yield", id: ask }).catch(() => {})
  }, [ask, ahead, model, taskId, tabId])
  const done = useMemo(() => landed(all ?? [], since, entries), [all, entries])
  useEffect(() => {
    tip.set(key, entries.at(-1)?.index ?? -1)
    if (done.length > 0) edit(key, (old) => old.filter((item) => !done.includes(item)))
  }, [done, entries, key])
  useEffect(() => {
    const stuck = idle ? (all ?? []).filter((item) => item.waits && !item.hold && item.failed === undefined) : []
    if (stuck.length === 0) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      await Promise.allSettled(stuck.map((item) => pending.get(item.id)))
      if (cancelled) return
      await refresh?.()
      if (!cancelled)
        edit(key, (old) =>
          old.map((item) => (stuck.includes(item) ? { ...item, failed: { unconfirmed: true } } : item)),
        )
    }, STUCK_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [idle, all, key, refresh])
  const items = (all ?? []).filter(
    (item) => !done.includes(item) && ((!item.hold && (!item.waits || item.sending)) || item.failed !== undefined),
  )
  const back = (item: Unsent): void => {
    const draft = draftKey(taskId, tabId)
    const typed = getDraft(draft)
    setDraft(draft, typed.trim() ? `${item.text}\n${typed}` : item.text)
    edit(key, (old) => old.filter((one) => one.id !== item.id))
  }
  return items.map((item) => (
    <article key={item.id} className={s.chatTurnClass({ flash: false, role: "user" })} data-tp-part="unsent">
      <div
        ref={(el) => {
          if (!el || el.dataset.in) return
          el.dataset.in = "1"
          const thread = el.closest('[data-tp-part="transcript-thread"]')
          if (thread) thread.scrollTop = thread.scrollHeight
          flyFromComposer(el)
        }}
        className={s.chatBubble(item.failed !== undefined)}
      >
        <Sent model={model} text={item.text} />
      </div>
      {item.sending && !item.failed && (
        <output className="text-subtle" aria-label={t("chatbar.sending")}>
          <Dots />
        </output>
      )}
      {item.failed !== undefined && (
        <div className={s.CHAT_UNSENT} role="alert">
          <span className="min-w-0 truncate">
            {typeof item.failed === "string" ? item.failed : t("chatbar.notArrived")}
          </span>
          <Button
            variant="link"
            onClick={() =>
              void deliver(model, taskId, tabId, item.text, item.waits === true, {
                again: item.id,
                hold: item.hold === true,
              }).catch(() => {})
            }
          >
            {t("chatbar.resend")}
          </Button>
          <Button variant="link" onClick={() => back(item)}>
            {t("chatbar.queueEdit")}
          </Button>
        </div>
      )}
    </article>
  ))
}

export function OutboxWaiting({ model, taskId, tabId }: { model: AppModel; taskId: string; tabId: string }) {
  const all = useStore(outbox)[liveKey(taskId, tabId)] ?? []
  const items = all
    .filter((item) => item.waits && !item.hold && !item.sending && item.failed === undefined)
    .map((item) => ({ id: String(item.id), ...splitImageRefs(item.text) }))
  return (
    <QueueRows
      items={items}
      tag={
        <span className="flex" role="img" aria-label={t("chatbar.waits")} title={t("chatbar.waits")}>
          <Icon name="clock" />
        </span>
      }
      nowLabel={t("chatbar.sendNow")}
      onNow={(item) =>
        void sendNow(model, taskId, tabId, Number(item.id)).catch((err) => toast(sendError(err), "error"))
      }
      before={(item) => item.images.map((path) => <ImageRef key={path} model={model} path={path} tiny />)}
    />
  )
}
