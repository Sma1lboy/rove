import { openGroup } from "../bots/bot-groups.ts"
import { botTab } from "../bots/bots.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ATTACHMENTS_KEY, promptDraft } from "../new-session/new-session-draft.ts"
import { FIRST_TAB, starts } from "../new-session/start/starting.ts"
import { claimSpaceWrites } from "../spaces/kept-writes.ts"
import { NEW_SESSION_DRAFT, appendQuote } from "../terminal/composer/term-drafts.ts"
import {
  type KeptChat,
  adopt,
  edit,
  landed,
  leaveUnsent,
  lost,
  outbox,
  saidSince,
  since,
  unanswered,
} from "../transcript/outbox-store.ts"
import { EMPTY, type Entry, type ReadReply, addPage } from "../transcript/transcript-data.ts"
import { boxAt, restoreInto } from "../transcript/uploads/boxes.ts"
import { inComposer, splitRefs } from "../transcript/uploads/refs.ts"
import { botGroupFocus, openNewSession, toast } from "../ui.ts"
import { type PageRecord, type Send, dropSend, logged, recordSend, sends } from "./log.ts"
import { NEW_SESSION_OP } from "./opening.ts"
import { KEEP_MS, claimPages, holdPage } from "./pages.ts"
import { saidInGroup, settleTaken } from "./take-back.ts"

const AGAIN_MS = 2000
const CHECK_MS = 4000
const PAGES_BACK = 10
const TOLD = new Set<string | number>()

export const wordsOf = (send: Send): string => String(send.args.prompt ?? send.args.text ?? "")
const fresh = (at: number): boolean => Date.now() - at <= KEEP_MS

const typedAgain = (send: Send): boolean => send.box !== undefined && inComposer(send.box, wordsOf(send))

function backToNewSession(model: AppModel, send: Send): void {
  const { text, files } = splitRefs({ text: wordsOf(send) })
  if (promptDraft().includes(text.trim())) return
  appendQuote(NEW_SESSION_DRAFT, text)
  restoreInto(model, boxAt(ATTACHMENTS_KEY), files)
  const repo = send.args.repo as string | undefined
  const run = () => openNewSession(repo, undefined, undefined, undefined, !repo)
  toast(t("chatbar.leftUnsent"), "error", { label: t("chatbar.leftOpen"), run })
}

async function backFromStart(model: AppModel, send: Send): Promise<void> {
  const id = String(send.args.id)
  if (starts.get()[id]) return
  await tasksLive(model)
  if (!model.serves(id)) return backToNewSession(model, send)
  const doubt = { at: send.at, once: send.once, failed: { unconfirmed: true as const }, sending: true }
  lost.add(leaveUnsent(id, FIRST_TAB, { text: wordsOf(send), ...doubt }))
  await settle(model)
}

const tasksLive = (model: AppModel): Promise<void> =>
  new Promise((done) => {
    if (model.hasLiveTasks()) return done()
    const off = model.tasks.subscribe(() => {
      if (!model.hasLiveTasks()) return
      off()
      done()
    })
  })

function take(model: AppModel, { chat, sends: list }: PageRecord<KeptChat>): void {
  if (chat) adopt(chat, fresh)
  for (const send of list) {
    if (!fresh(send.at) || (send.failed && typedAgain(send))) continue
    if (send.op === NEW_SESSION_OP) {
      void backFromStart(model, send)
      continue
    }
    if (send.op !== "tab.send" || send.taking) {
      if (!logged(send.once)) recordSend({ ...send, left: true })
      continue
    }
    if (Object.values(outbox.get()).some((items) => items.some((item) => item.once === send.once))) continue
    const { taskId, tabId, queue, ask } = send.args as {
      taskId: string
      tabId?: string
      queue?: boolean
      ask?: string
    }
    const { at, once, files } = send
    const why = files
      ? { files, failed: t("chatbar.filesLost", { names: files }) }
      : send.failed
        ? { failed: t("chatbar.notArrived") }
        : { once, failed: { unconfirmed: true as const }, sending: true, ...(queue ? { hold: true } : {}) }
    lost.add(leaveUnsent(taskId, tabId ?? botTab([]), { text: wordsOf(send), at, ask, ...why }))
  }
}

const spot = (key: string): [string, string] => [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)]
const checked = (key: string): void =>
  edit(key, (items) => items.map((item) => (unanswered(item) ? { ...item, sending: false } : item)))

async function readBackTo(model: AppModel, taskId: string, tabId: string, at: number): Promise<readonly Entry[]> {
  const read = (cursor?: string) =>
    model.client.request<ReadReply>("output.read", { taskId, tab: tabId, limit: 50, ...(cursor ? { cursor } : {}) })
  let page = await read()
  let seen = EMPTY
  for (let pages = 1; ; pages++) {
    const { messages = [], firstIndex = 0 } = page.history ?? {}
    seen = addPage(seen, messages, firstIndex)
    const older = page.olderCursor
    if (!older || pages === PAGES_BACK || Date.parse(seen.entries[0]?.at ?? "") < at) return seen.entries
    const next = await read(older).catch(() => null)
    if (!next) return seen.entries
    page = next
  }
}

export async function settleChat(model: AppModel, key: string): Promise<void> {
  if (!outbox.get()[key]?.some((item) => unanswered(item) || lost.has(item.id))) return
  const [taskId, tabId] = spot(key)
  const oldest = Math.min(...(outbox.get()[key] ?? []).filter(unanswered).map((item) => item.at ?? 0))
  try {
    const [entries, queue] = await Promise.all([
      readBackTo(model, taskId, tabId, oldest),
      model.client
        .request<{ items?: readonly { tabId?: string; text: string; at?: string | number }[] }>("queue.list", {
          taskId,
        })
        .catch(() => null),
    ])
    const waiting = (outbox.get()[key] ?? []).filter(unanswered)
    const there = new Set(landed(waiting, since, entries).map((item) => item.id))
    const queued = (queue?.items ?? []).filter((row) => row.tabId === tabId)
    for (const item of waiting) {
      const held = there.has(item.id) ? -1 : queued.findIndex((row) => row.at && saidSince(row.text, row.at, item))
      if (held < 0) continue
      queued.splice(held, 1)
      there.add(item.id)
    }
    if (there.size > 0) edit(key, (items) => items.filter((item) => !there.has(item.id)))
  } catch (err) {
    const rows = model.tasks.get()
    const known = !rows || [...rows.tasks, ...(rows.archived ?? [])].some((row) => row.id === taskId)
    if (!known && err instanceof BridgeRequestError && err.code === "TASK_NOT_FOUND") edit(key, () => [])
    if (model.client.conn.get().state !== "open") return
  }
  checked(key)
}

const spent = new Set<string>()
const resent = new Set<string>()

async function sendAgain(model: AppModel, send: Send): Promise<void> {
  const { left: _left, ...going } = send
  recordSend(going)
  model.client.sentBefore(send.once, send.at)
  try {
    await model.client.request("bots.groupSend", { ...send.args, once: send.once })
  } catch {
    recordSend(send)
  }
}

async function settleGroup(model: AppModel, send: Send): Promise<void> {
  if (send.failed || send.files) return
  const id = send.args.id
  try {
    const turns = await saidInGroup(model, id, wordsOf(send), send.at)
    const said = turns.find((turn) => !spent.has(`${id} ${turn.seq}`))
    if (!said) {
      if (!resent.has(send.once)) {
        resent.add(send.once)
        void sendAgain(model, send)
      }
      return
    }
    spent.add(`${id} ${said.seq}`)
    dropSend(send.once)
  } catch (err) {
    if (err instanceof Error && /Unknown group/.test(err.message)) dropSend(send.once)
  }
}

function tell(model: AppModel): void {
  const open = model.selection.get()
  for (const [key, items] of Object.entries(outbox.get())) {
    const left = items.filter((item) => lost.has(item.id) && item.failed !== undefined && !TOLD.has(item.id))
    if (left.length === 0) continue
    for (const item of left) TOLD.add(item.id)
    const [taskId, tabId] = spot(key)
    if (open.taskId === taskId && (open.tabId ?? tabId) === tabId && !botGroupFocus.get()) continue
    const run = () => model.select(taskId, tabId)
    toast(t("chatbar.leftUnsent"), "error", { label: t("chatbar.leftOpen"), run, taskId, tabId })
  }
  for (const send of sends.get()) {
    if (!send.left || send.taking || TOLD.has(send.once)) continue
    TOLD.add(send.once)
    const id = String(send.args.id)
    if (botGroupFocus.get() === id) continue
    toast(t("chatbar.leftUnsent"), "error", { label: t("chatbar.leftOpen"), run: () => openGroup(id), taskId: id })
  }
}

async function settle(model: AppModel): Promise<void> {
  await Promise.all([
    ...Object.keys(outbox.get()).map((key) => settleChat(model, key)),
    ...sends
      .get()
      .filter((send) => send.left)
      .map((send) => (send.taking ? settleTaken : settleGroup)(model, send)),
  ])
  if (model.client.conn.get().state === "open") tell(model)
}

export function watchUnsent(model: AppModel): void {
  holdPage()
  const look = async () => {
    await claimPages<PageRecord<KeptChat>>((page) => take(model, page))
    await claimSpaceWrites(model.client)
    window.setTimeout(() => Object.keys(outbox.get()).forEach(checked), CHECK_MS)
    if (model.client.conn.get().state === "open") await settle(model)
  }
  void look()
  window.setTimeout(() => void look(), AGAIN_MS)
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void look())
  model.client.onOpen(() => void settle(model))
}
