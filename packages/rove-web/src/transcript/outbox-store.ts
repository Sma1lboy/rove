import type { HeadlessSentFollowUp } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { STRING_CLIP_CHARS, clipMiddle } from "@sma1lboy/rove-core/lib/pure/display/clip-middle.ts"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { goesBehindSwitch, switchSent } from "../engine-pick/session-pick.ts"
import { t } from "../i18n/index.ts"
import { worktreeGone } from "../lib/optimistic.ts"
import type { AppModel } from "../model.ts"
import { forgetNoteDrafts } from "../review/note-drafts.ts"
import { createStore, useSelector } from "../store.ts"
import { tellQuestionMoved } from "../terminal/composer/question-hold.ts"
import { draftKey } from "../terminal/composer/term-drafts.ts"
import { failureLine, startFailureOf } from "../terminal/failure/engine-failure.tsx"
import { toast } from "../ui.ts"
import { dropSends, keepChat, onceKey, recordSend } from "../unsent/log.ts"
import { OUTBOX, signedOut } from "../unsent/pages.ts"
import { liveKey } from "./headless-live.ts"
import { engineStarting } from "./live/engine-start.ts"
import type { Entry } from "./transcript-data.ts"
import { leaveEarlierChat, showChat } from "./transcript-focus.ts"
import { backToComposer } from "./uploads/refs.ts"

export interface Unsent {
  readonly id: number
  readonly text: string
  readonly failed?: string | { readonly unconfirmed: true }
  readonly waits?: boolean
  readonly hold?: boolean
  readonly later?: boolean
  readonly queueId?: string
  readonly followUp?: string
  readonly sending?: boolean
  readonly cleared?: boolean
  readonly wakes?: boolean
  readonly once?: string
  readonly at?: number
  readonly files?: string
  readonly ask?: string
}

interface Target {
  readonly taskId: string
  readonly tabId?: string
  readonly ask?: string
  readonly aside?: true
}

export interface SendReply {
  readonly delivered: boolean
  readonly queued?: boolean
  readonly queueId?: string
  readonly followUp?: string
  readonly reason?: string
}

export type Held = Readonly<Record<string, readonly Unsent[]>>
export interface KeptChat {
  readonly items: Held
  readonly since: readonly (readonly [number, number])[]
}
const KEPT = OUTBOX
const disk = typeof sessionStorage === "undefined" ? null : sessionStorage

export function keptOutbox(raw: string | null): { items: Held; since: [number, number][] } {
  try {
    const kept = JSON.parse(raw ?? "") as { items?: Held; since?: [number, number][] }
    if (kept.items && Array.isArray(kept.since)) {
      const items = Object.fromEntries(
        Object.entries(kept.items).map(([key, list]) => [
          key,
          list.map((item): Unsent => {
            if (item.once) return { ...item, failed: { unconfirmed: true }, sending: true }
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
export const markShown = (text: string): void => void shown.add(squash(text))
export const since = new Map<number, number>(kept.since)
export const tip = new Map<string, number>()
const squash = (text: string): string => text.replace(/\s+/g, "")
let ids = Math.max(0, ...kept.since.map(([id]) => id))
export const nextUnsentId = (): number => ++ids
outbox.subscribe(() => {
  const items = outbox.get()
  const live = new Set(Object.values(items).flatMap((list) => list.map((item) => item.id)))
  const marks = [...since].filter(([id]) => live.has(id))
  const open = Object.fromEntries(
    Object.entries(items).flatMap(([key, list]) => {
      const own = list.filter((item) => item.once || item.failed !== undefined)
      return own.length > 0 ? [[key, own]] : []
    }),
  )
  keepChat(Object.keys(open).length > 0 ? { items: open, since: marks } : null)
  try {
    if (signedOut()) disk?.removeItem(KEPT)
    else disk?.setItem(KEPT, JSON.stringify({ items, since: marks }))
  } catch {}
})

export const unanswered = (item: Unsent): boolean => item.once !== undefined && item.failed !== undefined

export const waitsInRow = (item: Unsent): boolean =>
  item.waits === true && !item.hold && !item.sending && item.failed === undefined

export const firstSent = (items: readonly Unsent[] | undefined): boolean =>
  items?.some((item) => item.failed === undefined && !item.hold && (!item.waits || item.sending === true)) === true

export const lost = new Set<number>(
  Object.values(kept.items).flatMap((list) => list.filter(unanswered).map((item) => item.id)),
)

export function adopt(chat: KeptChat, fresh: (at: number) => boolean): void {
  const marks = new Map(chat.since)
  for (const [key, list] of Object.entries(chat.items)) {
    const here = outbox.get()[key] ?? []
    const news = list
      .filter((item) => fresh(item.at ?? 0) && !here.some((one) => one.at === item.at && one.text === item.text))
      .map((item): Unsent => {
        const { waits: _waits, wakes, sending: _sending, queueId: _queueId, ...rest } = item
        if (wakes) asleep.add(key)
        const id = ++ids
        since.set(id, marks.get(item.id) ?? -1)
        lost.add(id)
        return { ...rest, id, ...(item.once ? { failed: { unconfirmed: true }, sending: true } : {}) }
      })
    if (news.length > 0) edit(key, (items) => [...news, ...items])
  }
}

export function leaveUnsent(taskId: string, tabId: string, item: Omit<Unsent, "id">): number {
  const id = ++ids
  since.set(id, -1)
  edit(liveKey(taskId, tabId), (items) => [...items, { ...item, id }])
  return id
}

export function forgetUnsent(taskId: string): void {
  forgetNoteDrafts(taskId)
  dropSends((send) => send.args.taskId === taskId)
  for (const key of Object.keys(outbox.get())) if (key.startsWith(liveKey(taskId, ""))) edit(key, () => [])
}

export const pending = new Map<number, Promise<SendReply>>()
export const stops = createStore<Readonly<Record<string, Promise<void>>>>({})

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
  if (code === "TYPED_NOT_SENT") return t("layout.composerTyped")
  return err instanceof Error ? err.message : String(err)
}

export const unconfirmed = (err: unknown): boolean => err instanceof BridgeRequestError && err.code === "UNCONFIRMED"

const questionChanged = (err: unknown): boolean => err instanceof BridgeRequestError && err.code === "QUESTION_CHANGED"

export const keyAfter = (err: unknown, once: string): string =>
  err instanceof BridgeRequestError && err.detail?.spent === true ? onceKey() : once

export function backToBox(
  model: Pick<AppModel, "client">,
  taskId: string,
  tabId: string,
  prompt: string,
  moved = true,
): void {
  const draft = draftKey(taskId, tabId)
  recordSend({
    once: onceKey(),
    at: Date.now(),
    op: "tab.send",
    args: { taskId, tabId, prompt },
    box: draft,
    failed: true,
  })
  backToComposer(model, taskId, tabId, [{ text: prompt }], { after: true })
  if (moved) tellQuestionMoved(draft)
}

export async function sendPlain(client: BridgeClient, to: Target, prompt: string): Promise<boolean> {
  const [once, at, tabId] = [onceKey(), Date.now(), to.tabId ?? botTab([])]
  leaveEarlierChat(to.taskId)
  const fail = (failed: string) => {
    leaveUnsent(to.taskId, tabId, { text: prompt, at, failed })
    toast(failed, "error")
    return false
  }
  try {
    const res = await client.request<SendReply>("tab.send", { ...to, prompt, once })
    return res.delivered === false && !res.queued
      ? fail(t("layout.composerNotSent", { reason: res.reason ?? "" }))
      : true
  } catch (err) {
    if (questionChanged(err)) backToBox({ client }, to.taskId, tabId, prompt)
    else if (!unconfirmed(err)) return fail(sendError(err))
    else
      leaveUnsent(to.taskId, tabId, {
        text: prompt,
        ask: to.ask,
        at,
        once: keyAfter(err, once),
        failed: { unconfirmed: true },
      })
    return false
  }
}

const WHOLE_CHARS = 12
const holds = (said: string, text: string): boolean =>
  squash(said).includes(squash(text)) ||
  (text.length > STRING_CLIP_CHARS &&
    said.length >= STRING_CLIP_CHARS &&
    squash(said).includes(squash(clipMiddle(text))))
const same = (said: string, text: string): boolean =>
  squash(text).length >= WHOLE_CHARS ? holds(said, text) : squash(said) === squash(text)

const latestAt = (at: string): number => Date.parse(at) + (/\.\d/.test(at) ? 0 : 999)

export const saidSince = (text: string, at: string | number | undefined, item: Pick<Unsent, "text" | "at">): boolean =>
  same(text, item.text) && !((typeof at === "string" ? latestAt(at) : (at ?? Number.NaN)) < (item.at ?? 0))

const SLASH_COMMAND = /^\/(?!(?:clear|compact)\b)[\w:-]+(?:\s|$)/i

const opensTurn = (entry: Entry): boolean => entry.role === "user" || entry.notice !== undefined || !!entry.scheduled

export function landed(
  waiting: readonly Unsent[],
  from: Map<number, number>,
  entries: readonly Entry[],
  working = false,
) {
  const last = entries.at(-1)?.index ?? -1
  const used = new Set<number>()
  const gone = waiting.filter((item) => {
    if (typeof item.failed === "string" || (!unanswered(item) && (item.hold || item.wakes))) return false
    const mark = from.get(item.id) ?? -1
    const otherConversation = mark > last
    const clear = /^\/clear\b/i.test(item.text.trim())
    if (clear && (otherConversation || (item.cleared && entries.length === 0))) return true
    const after = entries.filter((entry) => entry.index > (otherConversation ? -1 : mark))
    if (item.once) {
      const seen = !otherConversation && mark >= 0
      const said = after.find(
        ({ index, role, text, at }) =>
          role === "user" && !used.has(index) && saidSince(text, seen ? undefined : at, item),
      )
      if (said) used.add(said.index)
      return said !== undefined
    }
    const others = working ? after.findIndex(opensTurn) : -1
    return after.some(
      (entry, i) =>
        (entry.role === "assistant" &&
          !item.waits &&
          (others < 0 || i < others) &&
          !(mark < 0 && Date.parse(entry.at) < (item.at ?? 0))) ||
        (entry.compaction !== undefined && !item.waits && /^\/compact\b/i.test(item.text.trim())) ||
        (entry.role === "user" &&
          (holds(entry.text, item.text) || (!item.waits && !item.failed && SLASH_COMMAND.test(item.text.trim())))),
    )
  })
  const spent = entries.filter((entry) => used.has(entry.index)).reverse()
  for (const item of waiting) {
    const mark = spent.find((entry) => item.once && !gone.includes(item) && same(entry.text, item.text))
    if (mark) from.set(item.id, Math.max(from.get(item.id) ?? -1, mark.index))
  }
  return gone
}

export function notWritten(
  sent: readonly HeadlessSentFollowUp[],
  entries: readonly Entry[],
): readonly HeadlessSentFollowUp[] {
  const used = new Set<number>()
  return sent.filter((item) => {
    const said = entries.find(
      ({ index, role, text, at }) => role === "user" && !used.has(index) && saidSince(text, at, item),
    )
    if (said) used.add(said.index)
    return said === undefined
  })
}

export function queueRead(key: string, seen: readonly Unsent[]): void {
  if (seen.some((item) => item.queueId))
    edit(key, (items) => items.filter((item) => !item.queueId || !seen.includes(item)))
}

const ENGINE_UP_MS = 10_000
const ENGINE_POLL_MS = 400
const asleep = new Set<string>(
  Object.entries(kept.items).flatMap(([key, items]) => (items.some((item) => item.wakes) ? [key] : [])),
)
const waking = createStore<Readonly<Record<string, Promise<void>>>>({})
const startingKeys = new Set<string>()

export const useWaking = (taskId: string | undefined): boolean =>
  useSelector(
    waking,
    (all) =>
      taskId !== undefined &&
      Object.keys(all).some((key) => !startingKeys.has(key) && key.startsWith(liveKey(taskId, ""))),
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
  const tabNow = () => model.tabs.get()[taskId]?.find((tab) => tab.id === tabId)
  const starting = !asleep.has(key) && engineStarting(key, tabNow())
  if (!asleep.has(key) && !starting) return undefined
  if (starting) startingKeys.add(key)
  const wake = async () => {
    if (row && (archived || gone)) {
      const open = model.selection.get()
      if (open.taskId === taskId && open.tabId !== tabId) model.select(taskId, tabId)
      if (!chatsAsBot(row)) showChat(taskId)
      if (archived) await model.act("task.archive", { taskId, archived: false })
      if (gone) await model.client.request("task.ensureWorktree", { taskId })
    }
    await model.client.request("term.revive", { taskId, tabId, ...(starting ? {} : { restartExited: true }) })
    const until = Date.now() + ENGINE_UP_MS
    while (true) {
      await model.refreshTabsNow(taskId)
      const tab = tabNow()
      if (tab?.engineAlive) {
        asleep.delete(key)
        return
      }
      if (starting && !engineStarting(key, tab)) {
        const failure = tab?.exit?.failure
        if (failure) throw new BridgeRequestError("ENGINE_NOT_RUNNING", failureLine(failure), { failure })
        return
      }
      if (Date.now() > until) return
      await new Promise((resolve) => setTimeout(resolve, ENGINE_POLL_MS))
    }
  }
  const run = Promise.resolve()
    .then(wake)
    .finally(() => {
      startingKeys.delete(key)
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
  {
    again,
    hold: asked = false,
    now = false,
    ask: shownAsk,
  }: { again?: number; hold?: boolean; now?: boolean; ask?: string } = {},
): Promise<SendReply> {
  const key = liveKey(taskId, tabId)
  const hold = asked || goesBehindSwitch(key, waits)
  const id = again ?? ++ids
  const old = outbox.get()[key]?.find((item) => item.id === again)
  const before = old?.once ? old : undefined
  const question = shownAsk ?? old?.ask
  let once = before?.once ?? old?.followUp ?? onceKey()
  lost.delete(id)
  shown.add(squash(prompt))
  leaveEarlierChat(taskId)
  if (!before) since.set(id, tip.get(key) ?? -1)
  const bot = chatsAsBot(model.tasks.get()?.tasks.find((row) => row.id === taskId))
  const wake = wakeSession(model, taskId, tabId)
  edit(key, (items) => [
    ...items.filter((item) => item.id !== id),
    {
      id,
      text: prompt,
      once,
      at: before?.at ?? Date.now(),
      ...(waits ? { waits } : {}),
      ...(hold ? (bot && waits ? { later: true } : { hold }) : {}),
      ...(question === undefined ? {} : { ask: question }),
      ...(wake ? { wakes: true } : {}),
    },
  ])
  const answered = () =>
    edit(key, (items) => items.map((item) => (item.id === id ? { ...item, once: undefined } : item)))
  const fail = (failed: string, notStarted = false, toBox = false) => {
    if (notStarted) asleep.add(key)
    else if (!wake && !toBox)
      return edit(key, (items) => items.map((item) => (item.id === id ? { ...item, failed, sending: false } : item)))
    edit(key, (items) => items.filter((item) => item.id !== id))
    backToBox(model, taskId, tabId, prompt, toBox && !notStarted)
    if (notStarted) void model.refreshTabsNow(taskId)
    else if (!toBox) toast(failed, "error")
  }
  try {
    const when = hold ? "turnEnd" : now ? "now" : undefined
    const ask = (tab: boolean) =>
      model.client.request<SendReply>("tab.send", {
        taskId,
        ...(tab ? { tabId } : {}),
        prompt,
        once,
        ...(question === undefined ? { aside: true } : { ask: question }),
        ...(hold ? { queue: true } : {}),
        ...(bot && waits && tab ? { followUp: true, ...(when ? { when } : {}) } : {}),
      })
    const coldStart = bot && tabId === botTab([]) && !model.tabs.get()[taskId]?.some((tab) => tab.kind === "engine")
    const askCold = () => {
      once = onceKey()
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, once } : item)))
      return ask(false)
    }
    const cold = (err: unknown) => coldStart && err instanceof BridgeRequestError && err.code === "TAB_NOT_FOUND"
    const awake = () => {
      if (!before) since.set(id, tip.get(key) ?? -1)
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, wakes: false } : item)))
      return ask(true)
    }
    const waitsFor = [stops.get()[key], switchSent(key)].filter((one) => one !== undefined)
    const ready = waitsFor.length > 0 ? Promise.all(waitsFor) : undefined
    const first = wake ? wake.then(awake) : ready?.then(() => ask(true))
    const request = (first ?? ask(true)).catch((err) => (cold(err) ? askCold() : Promise.reject(err)))
    pending.set(id, request)
    const res = await request
    answered()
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
    if (unconfirmed(err)) {
      const doubt = { once: keyAfter(err, once), failed: { unconfirmed: true as const }, sending: false }
      edit(key, (items) => items.map((item) => (item.id === id ? { ...item, ...doubt } : item)))
      throw err
    }
    answered()
    fail(sendError(err), startFailureOf(err) !== undefined, questionChanged(err))
    throw err
  } finally {
    pending.delete(id)
  }
}
