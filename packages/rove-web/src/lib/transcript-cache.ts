import { chatsAsBot } from "../bots/bots.ts"
import type { AppModel } from "../model.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { readSharded, writeSharded } from "../transcript/kept.ts"
import { noteTerminal } from "../transcript/live/asks-terminal.ts"
import type { ScreenSays } from "../transcript/live/engine-start.ts"
import { EMPTY, type ReadReply, type Transcript, addPage } from "../transcript/transcript-data.ts"
import { TRANSCRIPT_PAGE, type TranscriptTarget } from "../transcript/transcript-fetch.ts"
import { type KeptPages, keptFrom, keptNewer, keptOlder, keptReply } from "../transcript/transcript-kept.ts"
import type { TranscriptPaintSource } from "./perf-marks.ts"

export type TranscriptState =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string; readonly gone?: boolean }
  | ({ readonly kind: "terminal"; readonly tail: readonly string[] } & ScreenSays)
  | {
      readonly kind: "ready"
      readonly transcript: Transcript
      readonly cursor: string | null
      readonly older: string | null
      readonly startedOver?: boolean
    }

const SEEN_KEPT = 48
const LAST_KEY = "rove.web.transcript"
const KEPT_REPLIES = 8
const MAX_WARM_INFLIGHT = 3
const HOVER_WARM_MS = 60
export const FRESH_WARM_MS = 1500

type KeptReply = TranscriptTarget & { reply: ReadReply; paged?: boolean }

const seen = new Map<string, TranscriptState>()
const pages = new Map<string, KeptPages>()
const paged = new Set<string>()
const written = new Map<string, KeptPages>()
const warmedAt = new Map<string, number>()
const prefetched = new Set<string>()
const inFlight = new Map<string, Promise<ReadReply>>()
const warmTimers = new Map<string, ReturnType<typeof setTimeout>>()
let warmActive = 0

export const over = (from: ScreenSays) => ({
  ...(from.startedOver ? { startedOver: true } : {}),
  ...(from.waits ? { waits: from.waits } : {}),
  ...(from.asks ? { asks: from.asks } : {}),
  ...(from.said !== undefined ? { said: from.said } : {}),
})
const sameTarget = (a: TranscriptTarget, b: TranscriptTarget) =>
  a.taskId === b.taskId && a.tab === b.tab && a.session === b.session
const shardId = (target: TranscriptTarget) => (target.tab ? streamKey(target.taskId, target.tab) : target.taskId)

export function readyFrom(reply: ReadReply): TranscriptState | null {
  if (reply.source === "terminal" || !reply.history) return null
  const transcript = addPage(EMPTY, reply.history.messages ?? [], reply.history.firstIndex ?? 0)
  return { kind: "ready", transcript, cursor: reply.cursor ?? null, older: reply.olderCursor ?? null, ...over(reply) }
}

export function rememberTranscript(key: string, state: TranscriptState): void {
  if (state.kind !== "ready" && state.kind !== "terminal") return
  if (state.kind === "ready" && state.older) paged.add(key)
  seen.delete(key)
  seen.set(key, state)
  if (seen.size <= SEEN_KEPT) return
  const oldest = seen.keys().next().value as string
  for (const kept of [seen, pages, paged, written, warmedAt, prefetched]) kept.delete(oldest)
}

export function setPages(key: string, kept: KeptPages | null): void {
  if (kept) pages.set(key, kept)
  else pages.delete(key)
}

export function setPaged(key: string, value: boolean): void {
  if (value) paged.add(key)
  else paged.delete(key)
}

export function isPaged(key: string): boolean {
  return paged.has(key)
}

export function markWarmed(key: string): void {
  warmedAt.set(key, Date.now())
}

export function isRecentlyWarmed(key: string): boolean {
  const at = warmedAt.get(key)
  return at !== undefined && Date.now() - at < FRESH_WARM_MS
}

export function inFlightRead(key: string): Promise<ReadReply> | undefined {
  return inFlight.get(key)
}

export function updatePagesNewer(key: string, history: ReadReply["history"], olderCursor?: string | null): void {
  const kept = pages.get(key)
  if (kept) pages.set(key, keptNewer(kept, history, olderCursor))
}

export function updatePagesOlder(key: string, history: ReadReply["history"], olderCursor?: string | null): void {
  const kept = pages.get(key)
  if (kept) pages.set(key, keptOlder(kept, history, olderCursor))
}

export function keepReply(target: TranscriptTarget, reply: ReadReply | null, key?: string): void {
  if (target.session) return
  const entry = reply ? { ...target, reply, ...(key && paged.has(key) ? { paged: true } : {}) } : null
  writeSharded<KeptReply>(LAST_KEY, shardId(target), KEPT_REPLIES, entry)
}

export function keepShown(key: string, target: TranscriptTarget, state: TranscriptState): void {
  const kept = pages.get(key)
  if (state.kind !== "ready" || !kept || written.get(key) === kept) return
  written.set(key, kept)
  keepReply(target, keptReply(kept, state.cursor, state.startedOver), key)
}

export function firstTranscriptStateWithSource(
  key: string,
  target: TranscriptTarget,
): { readonly state: TranscriptState; readonly source: TranscriptPaintSource } {
  const cached = seen.get(key)
  if (cached) {
    const source: TranscriptPaintSource = prefetched.delete(key) ? "prefetch" : "memory-lru"
    return { state: cached, source }
  }
  const stored = readSharded<KeptReply>(LAST_KEY, shardId(target), LAST_KEY, (kept) => sameTarget(kept, target))
  const ready = stored && readyFrom(stored.reply)
  if (!stored || !ready) return { state: { kind: "loading" }, source: "network" }
  pages.set(key, keptFrom(stored.reply))
  if (stored.paged) paged.add(key)
  return { state: ready, source: "swr" }
}

export function firstTranscriptState(key: string, target: TranscriptTarget): TranscriptState {
  return firstTranscriptStateWithSource(key, target).state
}

function warmTargetFor(
  model: AppModel,
  taskId: string,
  botHint?: boolean,
): { target: TranscriptTarget; key: string } | null {
  const task = model.tasks.get()?.tasks.find((item) => item.id === taskId)
  if (task?.deleting) return null
  const bot = botHint ?? (task ? chatsAsBot(task) : false)
  if (bot) {
    const engines = model.tabs.get()[taskId]?.filter((tab) => tab.kind === "engine")
    if (engines?.length !== 1) return null
    const tab = engines[0]?.id
    if (!tab) return null
    return { target: { taskId, tab }, key: streamKey(taskId, tab) }
  }
  return { target: { taskId }, key: taskId }
}

function runWarm(model: AppModel, taskId: string, botHint?: boolean): void {
  if (model.client.conn.get().state !== "open") return
  const resolved = warmTargetFor(model, taskId, botHint)
  if (!resolved) return
  const { target, key } = resolved
  if (seen.has(key) || inFlight.has(key)) return
  const kept = firstTranscriptState(key, target)
  if (kept.kind !== "loading") {
    rememberTranscript(key, kept)
    return
  }
  if (warmActive >= MAX_WARM_INFLIGHT) return
  warmActive++
  const req = model.client.request<ReadReply>("output.read", { ...target, limit: TRANSCRIPT_PAGE }).then((reply) => {
    const ready = readyFrom(reply)
    noteTerminal(taskId, reply)
    if (ready && !seen.has(key)) {
      pages.set(key, keptFrom(reply))
      rememberTranscript(key, ready)
      prefetched.add(key)
      keepShown(key, target, ready)
      warmedAt.set(key, Date.now())
    }
    return reply
  })
  const done = () => {
    warmActive = Math.max(0, warmActive - 1)
    if (inFlight.get(key) === req) inFlight.delete(key)
  }
  void req.then(done, done)
  inFlight.set(key, req)
}

export function cancelWarmTranscript(taskId: string): void {
  const timer = warmTimers.get(taskId)
  if (timer !== undefined) {
    clearTimeout(timer)
    warmTimers.delete(taskId)
  }
}

export function warmTranscript(
  model: AppModel,
  taskId: string,
  opts?: { readonly immediate?: boolean; readonly bot?: boolean },
): void {
  cancelWarmTranscript(taskId)
  if (opts?.immediate) {
    runWarm(model, taskId, opts.bot)
    return
  }
  const timer = setTimeout(() => {
    warmTimers.delete(taskId)
    runWarm(model, taskId, opts?.bot)
  }, HOVER_WARM_MS)
  warmTimers.set(taskId, timer)
}

export function idlePrefetchTranscripts(model: AppModel, taskIds: readonly string[]): () => void {
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let idleHandle: number | undefined
  const queue = taskIds.slice(0, 4)
  let index = 0
  const step = () => {
    if (cancelled || index >= queue.length) return
    const id = queue[index++]
    if (id) runWarm(model, id)
    if (index < queue.length) scheduleNext()
  }
  const scheduleNext = () => {
    if (typeof requestIdleCallback === "function") {
      idleHandle = requestIdleCallback(step, { timeout: 1500 })
    } else {
      timer = setTimeout(step, 250)
    }
  }
  timer = setTimeout(scheduleNext, 300)
  return () => {
    cancelled = true
    if (timer !== undefined) clearTimeout(timer)
    if (idleHandle !== undefined && typeof cancelIdleCallback === "function") cancelIdleCallback(idleHandle)
  }
}
