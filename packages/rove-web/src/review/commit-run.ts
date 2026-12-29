import { firstLine } from "@sma1lboy/rove-client/lib/first-line.ts"
import { isCommitAsk } from "@sma1lboy/rove-core/lib/pure/pr/commit-ask.ts"
import { useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { rowOf } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { agentOf, engineTab } from "../new-session/engine-prefill.ts"
import { createStore, useStore } from "../store.ts"
import { type SendReply, sendError, unconfirmed } from "../transcript/outbox-store.ts"
import type { QueueItem } from "../transcript/queue/queue-list.tsx"
import type { RawMessage, ReadReply } from "../transcript/transcript-data.ts"
import { onceKey } from "../unsent/log.ts"

interface Mark {
  readonly head?: string
  readonly ahead: number
  readonly files: number
}

export interface CommitRun {
  readonly phase: "doing" | "done" | "failed"
  readonly tabId?: string
  readonly from: Mark
  readonly at: number
  readonly seen?: true
  readonly waited?: true
  readonly end?: Mark
  readonly over?: number
  readonly why?: string
}

export type Verdict = "wait" | "done" | "still"

const BUSY: ReadonlySet<string | undefined> = new Set(["busy", "running", "needs-input"])
export const STILL_MS = 6_000
export const UNSEEN_MS = 20_000
const PAGE = 50
const PAGES = 4
const WRITTEN_MS = 3_000
const LOOKS = 3
const JUST_BEGAN_MS = 10_000

export const commitRuns = createStore<Readonly<Record<string, CommitRun>>>({})

export function markOf(row: TaskRow | undefined): Mark | null {
  const changes = row?.changes
  if (!changes || !("added" in changes)) return null
  return {
    ...(changes.head ? { head: changes.head } : {}),
    ahead: changes.ahead ?? 0,
    files: changes.added + changes.deleted,
  }
}

const moved = (from: Mark, now: Mark): boolean =>
  from.head && now.head ? from.head !== now.head : now.ahead > from.ahead

function statusOf(run: Pick<CommitRun, "tabId">, row: TaskRow | undefined) {
  const tab = run.tabId ? row?.tabStatus?.[run.tabId] : undefined
  const { kind, since } = tab ?? row?.rowStatus ?? {}
  return { kind, since, queued: Boolean(tab?.queue) }
}

export function commitVerdict(run: CommitRun, row: TaskRow): Verdict {
  const now = markOf(row)
  const { kind, queued } = statusOf(run, row)
  const busy = queued || BUSY.has(kind)
  if (now && moved(run.from, now) && (!busy || now.files === 0)) return "done"
  return busy ? "wait" : "still"
}

export type CommitShown =
  | { readonly kind: "doing"; readonly queued: boolean; readonly asks: boolean; readonly tabId?: string }
  | { readonly kind: "done" }
  | { readonly kind: "failed"; readonly why?: string; readonly tabId?: string }

export function commitShown(run: CommitRun | undefined, row: TaskRow): CommitShown | null {
  if (!run) return null
  if (run.phase === "doing") {
    const { kind, queued } = statusOf(run, row)
    return { kind: "doing", queued: queued && BUSY.has(kind), asks: kind === "needs-input", tabId: run.tabId }
  }
  const now = markOf(row)
  if (run.phase === "done")
    return now && run.end && now.head === run.end.head && now.files === run.end.files ? { kind: "done" } : null
  return now?.files === 0 ? null : { kind: "failed", why: run.why, tabId: run.tabId }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const watched = new WeakSet<object>()

function put(taskId: string, run: CommitRun): void {
  commitRuns.set({ ...commitRuns.get(), [taskId]: run })
}

function hush(taskId: string): void {
  clearTimeout(timers.get(taskId))
  timers.delete(taskId)
}

function fail(taskId: string, run: CommitRun, why?: string): void {
  hush(taskId)
  if (commitRuns.get()[taskId]?.at === run.at)
    put(taskId, { ...run, phase: "failed", over: Date.now(), ...(why ? { why } : {}) })
}

const textOf = (message: RawMessage): string =>
  (message.blocks ?? []).flatMap((block) => (block.type === "text" && block.text) || []).join("\n")

interface Turn {
  readonly commit: boolean
  readonly at: number
  readonly last?: RawMessage
}

async function lastTurn(model: AppModel, taskId: string, tabId: string | undefined): Promise<Turn | null> {
  const of = { taskId, ...(tabId ? { tab: tabId } : {}), source: "history", limit: PAGE }
  let last: RawMessage | undefined
  let cursor: string | null | undefined
  for (let page = 0; page < PAGES && cursor !== null; page++) {
    const read: ReadReply = await model.client.request("output.read", { ...of, ...(cursor ? { cursor } : {}) })
    const messages = read.history?.messages ?? []
    last ??= messages.at(-1)
    const said = messages.filter((message) => message.role === "user" && textOf(message)).at(-1)
    if (said) return { commit: isCommitAsk(textOf(said)), at: Date.parse(said.timestamp ?? "") || Date.now(), last }
    cursor = read.olderCursor ?? null
  }
  return null
}

async function askedAt(model: AppModel, taskId: string, tabId: string | undefined): Promise<number | false | null> {
  const row = rowOf(model, taskId)
  if (!row) return null
  const { kind, queued } = statusOf({ tabId }, row)
  if (queued) {
    const { items = [] } = await model.client.request<{ items?: readonly QueueItem[] }>("queue.list", { taskId })
    if (items.some((item) => item.tabId === tabId && isCommitAsk(item.text))) return Date.now()
  }
  if (!BUSY.has(kind)) return null
  const turn = await lastTurn(model, taskId, tabId)
  return turn?.commit && turn.at > (commitRuns.get()[taskId]?.over ?? 0) ? turn.at : turn && false
}

const newest = new Map<string, symbol>()

export async function joinCommit(model: AppModel, taskId: string, tabId: string | undefined): Promise<void> {
  const before = commitRuns.get()[taskId]
  if (before?.phase === "doing" && !before.waited) return
  const mine = Symbol(taskId)
  newest.set(taskId, mine)
  const look = () => askedAt(model, taskId, tabId).catch(() => null)
  const { since = 0 } = statusOf({ tabId }, rowOf(model, taskId))
  const looks = before || Date.now() - since < JUST_BEGAN_MS ? LOOKS : 1
  let at = await look()
  for (let i = 1; i < looks && at === false && newest.get(taskId) === mine; i++) {
    await new Promise((resolve) => setTimeout(resolve, WRITTEN_MS))
    at = await look()
  }
  if (newest.get(taskId) !== mine) return
  const run = commitRuns.get()[taskId]
  if (run?.phase === "doing") {
    if (at !== false || !run.waited || run.at !== before?.at) return
    const { [taskId]: _gone, ...rest } = commitRuns.get()
    hush(taskId)
    commitRuns.set(rest)
    return
  }
  const from = markOf(rowOf(model, taskId))
  if (!at || !from?.files) return
  put(taskId, { phase: "doing", seen: true, from, at, ...(tabId ? { tabId } : {}) })
  watch(model)
  lookAt(model, taskId)
}

const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" })
const firstSentence = (line: string): string => [...sentences.segment(line)][0]?.segment.trim() ?? line

async function lastWords(model: AppModel, taskId: string, run: CommitRun): Promise<string | undefined> {
  const turn = await lastTurn(model, taskId, run.tabId).catch(() => null)
  const last = turn?.commit && turn.last?.role === "assistant" ? turn.last : null
  const said = last && !last.blocks?.some((block) => block.type === "tool_call") ? textOf(last) : ""
  return said.trim() ? firstSentence(firstLine(said).replace(/[*_`]/g, "")) : undefined
}

export function lookAt(model: AppModel, taskId: string): void {
  const run = commitRuns.get()[taskId]
  const row = rowOf(model, taskId)
  if (!run || !row || run.phase === "done") return
  const verdict = commitVerdict(run, row)
  if (verdict === "done") {
    hush(taskId)
    const { why: _why, ...rest } = run
    put(taskId, { ...rest, phase: "done", over: run.over ?? Date.now(), end: markOf(row) ?? run.from })
    return
  }
  if (run.phase === "failed") return
  if (verdict === "wait") {
    hush(taskId)
    const waited = run.waited ?? (statusOf(run, row).queued || undefined)
    if (!run.seen || waited !== run.waited) put(taskId, { ...run, seen: true, ...(waited ? { waited } : {}) })
    return
  }
  if (timers.has(taskId)) return
  const wait = run.seen ? STILL_MS : Math.max(STILL_MS, run.at + UNSEEN_MS - Date.now())
  timers.set(
    taskId,
    setTimeout(() => {
      timers.delete(taskId)
      void lastWords(model, taskId, run).then((why) => {
        const now = commitRuns.get()[taskId]
        const row = rowOf(model, taskId)
        if (now?.phase === "doing" && now.at === run.at && row && commitVerdict(now, row) === "still")
          fail(taskId, now, why)
      })
    }, wait),
  )
}

function watch(model: AppModel): void {
  if (watched.has(model)) return
  watched.add(model)
  const look = () => {
    for (const taskId of Object.keys(commitRuns.get())) lookAt(model, taskId)
  }
  model.tasks.subscribe(look)
  model.remote.subscribe(look)
}

export async function commitNow(model: AppModel, taskId: string): Promise<void> {
  if (commitRuns.get()[taskId]?.phase === "doing") return
  const tabId = engineTab(model, taskId)
  const from = markOf(rowOf(model, taskId)) ?? { ahead: 0, files: 0 }
  const run: CommitRun = { phase: "doing", from, at: Date.now(), ...(tabId ? { tabId } : {}) }
  const already = askedAt(model, taskId, tabId).catch(() => null)
  hush(taskId)
  put(taskId, run)
  watch(model)
  const joined = await already
  if (joined) {
    put(taskId, { ...run, at: joined, seen: true })
    return lookAt(model, taskId)
  }
  try {
    const { prompt } = await model.client.request<{ prompt: string }>("task.prompt", { taskId, kind: "commit" })
    const to = { taskId, ...(tabId ? { tabId } : {}), prompt, once: onceKey(), aside: true, queue: true }
    /* act-ok: 3 commit button shows running */
    const sent = await model.client.request<SendReply>("tab.send", to)
    if (sent.delivered === false && !sent.queued)
      return fail(taskId, run, t("layout.composerNotSent", { reason: sent.reason ?? "" }))
  } catch (err) {
    const asking = err instanceof BridgeRequestError && err.code === "AWAITING_PERMISSION"
    const why = asking ? t("files.commitAsks", { agent: agentOf(rowOf(model, taskId)) }) : sendError(err)
    if (!unconfirmed(err)) return fail(taskId, run, why)
  }
  lookAt(model, taskId)
}

export function useCommit(model: AppModel, task: TaskRow): CommitShown | null {
  const { id } = task
  useStore(model.tabs)
  useStore(model.selection)
  const tabId = engineTab(model, id)
  const { kind, queued } = statusOf({ tabId }, task)
  const turn = queued || BUSY.has(kind) ? `${tabId}|${(tabId && task.tabStatus?.[tabId]?.queue) || ""}` : null
  useEffect(() => {
    if (turn !== null) void joinCommit(model, id, tabId)
  }, [model, id, tabId, turn])
  return commitShown(useStore(commitRuns)[id], task)
}
