import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { LockfileError, acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"
import { botHome } from "./store.ts"

export interface ChainPos {
  readonly id: number
  readonly line: number
}

export interface ChainSegment {
  readonly engine: string
  readonly protocol: string
  readonly sessionId: string | null
  readonly from?: ChainPos
  readonly to?: ChainPos
  readonly model?: string
  readonly at: number
}

export interface PendingHandoff {
  readonly id: string
  readonly from: string
  readonly covers: readonly number[]
  readonly resumed: boolean
  readonly source?: readonly ChainSegment[]
  readonly sentAt?: number
}

export interface ChatThread {
  readonly chain: readonly ChainSegment[]
  readonly pending?: PendingHandoff
  readonly past: readonly (readonly ChainSegment[])[]
}

export interface ChainEngine {
  readonly engine: string
  readonly protocol: string
  readonly sessionId: string | null
  readonly model?: string
}

export const SEGMENT_SPAN = 2 ** 40
const FILE = "chat-chain.json"
const PAST_MAX = 30
const LOCK_WAIT_MS = 3000

export class ChainUnreadable extends Error {}

export const threadKey = (taskId: string, tabId: string): string => `${taskId}::${tabId}`

const chainPath = (botId: string, homeDir?: string): string => join(botHome(botId, homeDir), FILE)

type ChainFile = { readonly v: 1; readonly threads: Readonly<Record<string, ChatThread>> }

const isPos = (p: unknown): boolean =>
  p === undefined ||
  (typeof p === "object" &&
    p !== null &&
    typeof (p as ChainPos).id === "number" &&
    typeof (p as ChainPos).line === "number")

const isSegment = (s: unknown): s is ChainSegment => {
  const seg = s as ChainSegment
  return (
    typeof seg === "object" &&
    seg !== null &&
    typeof seg.engine === "string" &&
    typeof seg.protocol === "string" &&
    (seg.sessionId === null || typeof seg.sessionId === "string") &&
    isPos(seg.from) &&
    isPos(seg.to)
  )
}

const isThread = (t: unknown): t is ChatThread => {
  const thread = t as ChatThread
  return (
    typeof thread === "object" &&
    thread !== null &&
    Array.isArray(thread.chain) &&
    thread.chain.every(isSegment) &&
    Array.isArray(thread.past) &&
    thread.past.every((c) => Array.isArray(c) && c.every(isSegment))
  )
}

function readFile(path: string): ChainFile {
  let raw: string
  try {
    raw = readFileSync(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { v: 1, threads: {} }
    throw new ChainUnreadable(`${FILE} can't be read`)
  }
  try {
    const parsed = JSON.parse(raw) as ChainFile
    if (parsed?.v === 1 && parsed.threads && Object.values(parsed.threads).every(isThread)) return parsed
  } catch {}
  throw new ChainUnreadable(`${FILE} is not a chat chain this Rove can read`)
}

export function readThread(botId: string, key: string, homeDir?: string): ChatThread | null {
  return readFile(chainPath(botId, homeDir)).threads[key] ?? null
}

function lock(botId: string, homeDir?: string): () => void {
  const home = botHome(botId, homeDir)
  if (!existsSync(home)) throw new ChainUnreadable(`no bot "${botId}"`)
  const path = join(home, ".chain.lock")
  try {
    const token = acquireSync(path, LOCK_WAIT_MS)
    return () => releaseSync(path, token)
  } catch (err) {
    if (err instanceof LockfileError) throw new ChainUnreadable(`${FILE} is locked by another writer`)
    throw err
  }
}

export function updateThread(
  botId: string,
  key: string,
  change: (thread: ChatThread | null) => ChatThread | null,
  homeDir?: string,
): ChatThread | null {
  const path = chainPath(botId, homeDir)
  const unlock = lock(botId, homeDir)
  try {
    const file = readFile(path)
    const before = file.threads[key] ?? null
    const after = change(before)
    if (after === before) return before
    const threads = { ...file.threads }
    if (after) threads[key] = after
    else delete threads[key]
    writeFileSync(`${path}.tmp`, JSON.stringify({ v: 1, threads }))
    renameSync(`${path}.tmp`, path)
    return after
  } finally {
    unlock()
  }
}

const segmentOf = (now: ChainEngine, extra: Partial<ChainSegment> = {}): ChainSegment => ({
  engine: now.engine,
  protocol: now.protocol,
  sessionId: now.sessionId,
  ...(now.model ? { model: now.model } : {}),
  at: Date.now(),
  ...extra,
})

const archived = (past: ChatThread["past"], chain: ChatThread["chain"]): ChatThread["past"] =>
  chain.some((s) => s.sessionId) ? [...past, chain].slice(-PAST_MAX) : past

export function syncedThread(thread: ChatThread | null, now: ChainEngine): ChatThread {
  const last = thread?.chain.at(-1)
  if (!thread || !last) return { chain: [segmentOf(now)], past: thread?.past ?? [] }
  if (last.engine !== now.engine) {
    return { chain: [segmentOf(now)], past: archived(thread.past, thread.chain) }
  }
  if (!now.sessionId || last.sessionId === now.sessionId) return thread
  if (thread.chain.some((s) => s !== last && s.sessionId === now.sessionId)) return thread
  if (!last.sessionId) {
    return { ...thread, chain: [...thread.chain.slice(0, -1), { ...last, sessionId: now.sessionId }] }
  }
  return { chain: [segmentOf(now)], past: archived(thread.past, thread.chain) }
}

export interface SwitchPlan {
  readonly thread: ChatThread
  readonly resume: ChainSegment | null
}

export function switchedThread(
  thread: ChatThread,
  closeAt: ChainPos | null,
  target: Omit<ChainEngine, "sessionId">,
  canResume: (segment: ChainSegment) => boolean,
): SwitchPlan {
  const last = thread.chain.at(-1)
  const closed = !last?.sessionId
    ? thread.chain.slice(0, -1)
    : [...thread.chain.slice(0, -1), { ...last, ...(closeAt ? { to: closeAt } : {}) }]
  const back = closed.findLastIndex((s) => s.engine === target.engine && s.sessionId && canResume(s))
  const resume = back >= 0 ? (closed[back] as ChainSegment) : null
  const covers = closed.flatMap((s, i) => (s.sessionId && i > back ? [i] : []))
  const next = resume
    ? segmentOf({ ...target, sessionId: resume.sessionId }, resume.to ? { from: resume.to } : {})
    : segmentOf({ ...target, sessionId: null })
  return {
    thread: {
      chain: [...closed, next],
      past: thread.past,
      ...(last
        ? {
            pending: {
              id: randomUUID(),
              from: last.engine,
              covers,
              resumed: resume !== null,
              ...(thread.pending?.source ? { source: thread.pending.source } : {}),
            },
          }
        : {}),
    },
    resume,
  }
}

export function resumedThread(thread: ChatThread | null, pick: ChainEngine & { sessionId: string }): ChatThread {
  const chain = thread?.chain ?? []
  if (chain.at(-1)?.sessionId === pick.sessionId && chain.at(-1)?.engine === pick.engine) return thread as ChatThread
  const past = thread?.past ?? []
  const back = past.findLastIndex((c) => c.at(-1)?.sessionId === pick.sessionId && c.at(-1)?.engine === pick.engine)
  const rest = back >= 0 ? past.filter((_, i) => i !== back) : past
  return {
    chain: back >= 0 ? (past[back] as ChainSegment[]) : [segmentOf(pick)],
    past: archived(rest, chain),
  }
}

export function sentHandoff(thread: ChatThread | null, id: string, sent: boolean): ChatThread | null {
  if (!thread?.pending || thread.pending.id !== id) return thread
  const { sentAt: _, ...rest } = thread.pending
  return { ...thread, pending: sent ? { ...rest, sentAt: Date.now() } : rest }
}

export function consumedHandoff(thread: ChatThread | null, id: string): ChatThread | null {
  if (!thread?.pending || thread.pending.id !== id) return thread
  const { pending: _, ...rest } = thread
  return rest
}

export function syncThread(botId: string, key: string, now: ChainEngine, homeDir?: string): ChatThread {
  return updateThread(botId, key, (t) => syncedThread(t, now), homeDir) as ChatThread
}
