import { firstLine } from "@sma1lboy/rove-client/lib/first-line.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { rowOf } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { agentOf, engineTab } from "../new-session/engine-prefill.ts"
import { createStore, useStore } from "../store.ts"
import { type SendReply, sendError, unconfirmed } from "../transcript/outbox-store.ts"
import type { ReadReply } from "../transcript/transcript-data.ts"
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
  readonly end?: Mark
  readonly why?: string
}

export type Verdict = "wait" | "done" | "still"

const BUSY: ReadonlySet<string | undefined> = new Set(["busy", "running", "needs-input"])
export const STILL_MS = 6_000
export const UNSEEN_MS = 20_000
const LAST_WORDS = 10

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

function statusOf(run: CommitRun, row: TaskRow) {
  const tab = run.tabId ? row.tabStatus?.[run.tabId] : undefined
  return { kind: (tab ?? row.rowStatus)?.kind, queued: Boolean(tab?.queue) }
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
  if (commitRuns.get()[taskId]?.at === run.at) put(taskId, { ...run, phase: "failed", ...(why ? { why } : {}) })
}

async function lastWords(model: AppModel, taskId: string, run: CommitRun): Promise<string | undefined> {
  const reply = await model.client
    .request<ReadReply>("output.read", {
      taskId,
      ...(run.tabId ? { tab: run.tabId } : {}),
      source: "history",
      limit: LAST_WORDS,
    })
    .catch(() => null)
  const said = [...(reply?.history?.messages ?? [])]
    .reverse()
    .filter((message) => message.role === "assistant" && !(Date.parse(message.timestamp ?? "") < run.at))
    .map((message) => (message.blocks ?? []).flatMap((block) => (block.type === "text" && block.text) || []).join("\n"))
    .find((text) => text.trim())
  return said && firstLine(said).replace(/[*_`]/g, "")
}

export function lookAt(model: AppModel, taskId: string): void {
  const run = commitRuns.get()[taskId]
  const row = rowOf(model, taskId)
  if (!run || !row || run.phase === "done") return
  const verdict = commitVerdict(run, row)
  if (verdict === "done") {
    hush(taskId)
    const { why: _why, ...rest } = run
    put(taskId, { ...rest, phase: "done", end: markOf(row) ?? run.from })
    return
  }
  if (run.phase === "failed") return
  if (verdict === "wait") {
    hush(taskId)
    if (!run.seen) put(taskId, { ...run, seen: true })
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
  hush(taskId)
  put(taskId, run)
  watch(model)
  try {
    const { prompt } = await model.client.request<{ prompt: string }>("task.prompt", { taskId, kind: "commit" })
    const to = { taskId, ...(tabId ? { tabId } : {}), prompt, once: onceKey(), aside: true, queue: true }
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

export const useCommit = (task: TaskRow): CommitShown | null => commitShown(useStore(commitRuns)[task.id], task)
