import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { BridgeClient } from "../bridge.ts"
import { currentComputer } from "../machines/computers.ts"
import { useStore } from "../store.ts"
import { keepEntry, keptEntries } from "../transcript/kept.ts"
import { everyVisible } from "./every-visible.ts"
import { recordPerf, startPerf } from "./perf-marks.ts"

type Source = BridgeClient | { readonly client: BridgeClient }
type Older<T> = (client: BridgeClient) => Promise<T>

export const UNKNOWN_OP = "UNKNOWN_OP"

const replies = new WeakMap<BridgeClient, Map<string, unknown>>()
const fetchedAt = new WeakMap<BridgeClient, Map<string, number>>()
const inflight = new WeakMap<BridgeClient, Map<string, Promise<unknown>>>()

const MAX_REPLIES = 200

const cutByDisconnect = (e: unknown): boolean => e instanceof Error && "code" in e && e.code === "NOT_CONNECTED"

const watchers = new Map<string, Set<() => void>>()

const KEPT_OPS: ReadonlySet<string> = new Set([
  "hello",
  "builtinMods.list",
  "space.list",
  "usage.get",
  "usage.stats",
  "usage.sessions",
  "usage.receipt",
  "usage.outcomes",
  "engines.list",
  "routine.list",
  "routine.runs",
  "bots.routines",
  "bots.files",
  "bots.groups",
  "kanban.boards",
  "workitem.list",
  "workitem.links",
  "review.queue",
  "worktrees.list",
  "pr.checks",
  "files.list",
  "diff.files",
  "github.status",
  "e2b.status",
  "daytona.status",
  "connectors.chat",
  "phone.list",
  "plugins.list",
  "machines.list",
  "background.list",
  "doc.list",
])
const KEPT_PREFIX = "rove.web.reply.v1."
const KEPT_PER_OP = 8
const KEPT_MAX_CHARS = 200_000

type Kept = { at: string; value: unknown }

const diskByStorage = new WeakMap<Storage, Map<string, unknown>>()

function diskMirror(): Map<string, unknown> | null {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return null
    let map = diskByStorage.get(localStorage)
    if (!map) {
      map = new Map()
      diskByStorage.set(localStorage, map)
    }
    return map
  } catch {
    return null
  }
}

const clientOf = (source: Source): BridgeClient => ("client" in source ? source.client : source)
const keyOf = (op: string, params?: Record<string, unknown>): string =>
  params ? `${op} ${JSON.stringify(params)}` : op

type Change = (value: unknown) => unknown
const changes = new Map<string, readonly Change[]>()
const changeWatchers = new Map<string, Set<() => void>>()

const putChanges = (key: string, next: readonly Change[]): void => {
  if (next.length) changes.set(key, next)
  else changes.delete(key)
  for (const tell of changeWatchers.get(key) ?? []) tell()
}

export async function ahead<T, R>(
  source: Source,
  op: string,
  params: Record<string, unknown> | undefined,
  change: (now: T) => T,
  send: () => Promise<R>,
): Promise<R> {
  const key = keyOf(op, params)
  putChanges(key, [...(changes.get(key) ?? []), change as Change])
  const drop = () =>
    putChanges(
      key,
      (changes.get(key) ?? []).filter((c) => c !== change),
    )
  try {
    const reply = await send()
    await inflight
      .get(clientOf(source))
      ?.get(key)
      ?.catch(() => {})
    await requestRemembered(source, op, params).catch(() => {})
    drop()
    return reply
  } catch (err) {
    drop()
    throw err
  }
}
const keptAt = (key: string): string => {
  const computer = currentComputer()
  return computer ? `${computer.server} ${computer.code} ${key}` : key
}

function keptReply(op: string, key: string): unknown {
  if (!KEPT_OPS.has(op)) return undefined
  const disk = diskMirror()
  if (!disk) return undefined
  const at = keptAt(key)
  if (!disk.has(at)) disk.set(at, keptEntries<Kept>(KEPT_PREFIX + op).find((entry) => entry.at === at)?.value)
  return disk.get(at)
}

function keep(op: string, key: string, value: unknown): void {
  if (!KEPT_OPS.has(op)) return
  const disk = diskMirror()
  if (!disk) return
  const at = keptAt(key)
  if (disk.get(at) === value) return
  disk.set(at, value)
  keepEntry<Kept>(KEPT_PREFIX + op, KEPT_PER_OP, (entry) => entry.at === at, { at, value }, KEPT_MAX_CHARS)
}

export function replyAge(source: Source, op: string, params?: Record<string, unknown>): number | null {
  const times = fetchedAt.get(clientOf(source))
  const at = times?.get(keyOf(op, params))
  return at === undefined ? null : Date.now() - at
}

export function recall<T>(
  source: Source,
  op: string,
  params?: Record<string, unknown>,
): { readonly value: T | undefined; readonly kept: boolean } {
  const key = keyOf(op, params)
  const byKey = replies.get(clientOf(source))
  if (byKey?.has(key)) return { value: byKey.get(key) as T, kept: false }
  const value = keptReply(op, key) as T | undefined
  return { value, kept: value !== undefined }
}

export function lastReply<T>(source: Source, op: string, params?: Record<string, unknown>): T | undefined {
  return recall<T>(source, op, params).value
}

export function remember<T>(source: Source, op: string, params: Record<string, unknown> | undefined, value: T): T {
  const client = clientOf(source)
  const byKey = replies.get(client) ?? new Map<string, unknown>()
  const times = fetchedAt.get(client) ?? new Map<string, number>()
  const key = keyOf(op, params)
  byKey.delete(key)
  byKey.set(key, value)
  times.delete(key)
  times.set(key, Date.now())
  replies.set(client, byKey)
  fetchedAt.set(client, times)
  for (const oldest of byKey.keys()) {
    if (byKey.size <= MAX_REPLIES) break
    byKey.delete(oldest)
    times.delete(oldest)
  }
  keep(op, key, value)
  for (const tell of watchers.get(key) ?? []) tell()
  return value
}

export function useLastReply<T>(source: Source, op: string, params?: Record<string, unknown>): T | undefined {
  const key = keyOf(op, params)
  const read = () => lastReply<T>(source, op, params)
  const subscribe = useCallback(
    (tell: () => void) => {
      const told = watchers.get(key) ?? new Set()
      watchers.set(key, told.add(tell))
      return () => void told.delete(tell)
    },
    [key],
  )
  return useSyncExternalStore(subscribe, read, read)
}

function fetchRemembered<T>(
  source: Source,
  op: string,
  params: Record<string, unknown> | undefined,
  opts: { readonly freshMs?: number; readonly older?: Older<T> } | undefined,
  trackPerf: boolean,
): Promise<T> {
  const client = clientOf(source)
  const key = keyOf(op, params)
  if (opts?.freshMs && opts.freshMs > 0) {
    const byKey = replies.get(client)
    const at = fetchedAt.get(client)?.get(key)
    if (byKey?.has(key) && at !== undefined && Date.now() - at < opts.freshMs) {
      if (trackPerf) {
        recordPerf(`cache:read:${op}`, 0, { source: "fresh" })
        recordPerf(`view:open:${op}`, 0, { source: "fresh" })
      }
      return Promise.resolve(byKey.get(key) as T)
    }
  }
  let endOpen: (() => number) | undefined
  if (trackPerf) {
    const hasCached = replies.get(client)?.has(key) || keptReply(op, key) !== undefined
    if (hasCached) {
      recordPerf(`cache:read:${op}`, 0, { source: "stale" })
      recordPerf(`view:open:${op}`, 0, { source: "stale" })
    } else {
      recordPerf(`cache:read:${op}`, 0, { source: "miss" })
      endOpen = startPerf(`view:open:${op}`, { source: "miss" })
    }
  }
  let byKey = inflight.get(client)
  const pending = byKey?.get(key)
  if (pending) {
    if (endOpen) {
      const done = endOpen
      void pending.then(
        () => done(),
        () => {},
      )
    }
    return pending as Promise<T>
  }
  if (!byKey) {
    byKey = new Map()
    inflight.set(client, byKey)
  }
  const had = recall<T>(source, op, params).value
  const known = (had as { replyKey?: unknown } | undefined)?.replyKey
  const req = client
    .request<T | { readonly unchanged: true }>(op, typeof known === "string" ? { ...params, known } : params)
    .catch((err: unknown) => {
      if (!opts?.older || (err as { code?: unknown } | undefined)?.code !== UNKNOWN_OP) throw err
      return opts.older(client)
    })
    .then((reply) => {
      endOpen?.()
      const same = typeof known === "string" && (reply as { unchanged?: unknown } | undefined)?.unchanged === true
      return remember(source, op, params, (same ? had : reply) as T)
    })
    .finally(() => {
      if (byKey.get(key) === req) byKey.delete(key)
    })
  byKey.set(key, req)
  return req
}

export function requestRemembered<T>(
  source: Source,
  op: string,
  params?: Record<string, unknown>,
  opts?: { readonly freshMs?: number },
): Promise<T> {
  return fetchRemembered<T>(source, op, params, opts, true)
}

export interface Remembered<T> {
  readonly value: T | undefined
  readonly stale: boolean
  readonly failed: boolean
  readonly error?: string
  readonly code?: string
  readonly reload: () => void
}

export function resolveRemembered<T>(args: {
  readonly last: { readonly value: T | undefined; readonly kept: boolean }
  readonly here: {
    readonly value?: T
    readonly failed: boolean
    readonly error?: string
    readonly code?: string
  } | null
  readonly freshHit: boolean
  readonly reload: () => void
}): Remembered<T> {
  const { last, here, freshHit, reload } = args
  if ((here && !here.failed) || freshHit)
    return { value: last.kept ? here?.value : (last.value ?? here?.value), stale: false, failed: false, reload }
  return {
    value: last.value,
    stale: last.value !== undefined,
    failed: here?.failed === true,
    error: here?.error,
    code: here?.code,
    reload,
  }
}

export function useRemembered<T>(
  source: Source,
  op: string,
  params: Record<string, unknown> | undefined | null,
  {
    poll,
    cue,
    freshMs,
    hold = false,
    older,
  }: {
    readonly poll?: number
    readonly cue?: unknown
    readonly freshMs?: number
    readonly hold?: boolean
    readonly older?: Older<T>
  } = {},
): Remembered<T> {
  const client = clientOf(source)
  const key = params === null ? null : keyOf(op, params)
  const asked = useRef(params)
  asked.current = params
  const open = useStore(client.conn).state === "open"
  const [tick, setTick] = useState(0)
  const [read, setRead] = useState<{
    key: string | null
    value?: T
    failed: boolean
    error?: string
    code?: string
  } | null>(null)
  const forcedRef = useRef(false)
  const reload = useRef(() => {
    forcedRef.current = true
    setTick((n) => n + 1)
  }).current
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for params; tick and cue are re-read triggers
  useEffect(() => {
    const params = asked.current
    if (params === null || !open || hold) return
    const forced = forcedRef.current
    forcedRef.current = false
    let live = true
    const load = (respectFresh: boolean, finishOpen?: () => number) =>
      fetchRemembered<T>(source, op, params, { older, freshMs: respectFresh ? freshMs : undefined }, false).then(
        (value) => {
          finishOpen?.()
          if (live) setRead({ key, value, failed: false })
        },
        (e: unknown) =>
          live &&
          !cutByDisconnect(e) &&
          setRead({
            key,
            failed: true,
            error: e instanceof Error ? e.message : String(e),
            ...(e instanceof Error && "code" in e && typeof e.code === "string" ? { code: e.code } : {}),
          }),
      )
    const hit = recall<T>(source, op, params)
    const age = replyAge(source, op, params)
    let staleTimer: ReturnType<typeof setTimeout> | undefined
    if (!forced && freshMs && age !== null && age < freshMs && !hit.kept && hit.value !== undefined) {
      recordPerf(`cache:read:${op}`, 0, { source: "fresh" })
      recordPerf(`view:open:${op}`, 0, { source: "fresh" })
      setRead({ key, value: hit.value, failed: false })
      if (!poll && Number.isFinite(freshMs))
        staleTimer = setTimeout(() => void load(false), Math.max(100, freshMs - age))
    } else if (hit.value !== undefined) {
      recordPerf(`cache:read:${op}`, 0, { source: "stale" })
      recordPerf(`view:open:${op}`, 0, { source: "stale" })
      void load(false)
    } else {
      recordPerf(`cache:read:${op}`, 0, { source: "miss" })
      const finishOpen = startPerf(`view:open:${op}`, { source: "miss" })
      void load(false, finishOpen)
    }
    const stop = poll ? everyVisible(poll, () => void load(false)) : undefined
    return () => {
      live = false
      if (staleTimer !== undefined) clearTimeout(staleTimer)
      stop?.()
    }
  }, [client, op, key, open, poll, tick, cue, freshMs, hold])
  const last = key === null ? { value: undefined, kept: false } : recall<T>(source, op, params ?? undefined)
  const here = read?.key === key ? read : null
  const freshHit =
    !last.kept &&
    last.value !== undefined &&
    freshMs !== undefined &&
    key !== null &&
    (() => {
      const age = replyAge(source, op, params ?? undefined)
      return age !== null && age < freshMs
    })()
  const reply = resolveRemembered({ last, here, freshHit, reload })
  const edits = useSyncExternalStore(
    useCallback(
      (tell: () => void) => {
        if (key === null) return () => {}
        const told = changeWatchers.get(key) ?? new Set<() => void>()
        changeWatchers.set(key, told.add(tell))
        return () => void told.delete(tell)
      },
      [key],
    ),
    () => (key === null ? undefined : changes.get(key)),
    () => (key === null ? undefined : changes.get(key)),
  )
  const value = useMemo(
    () =>
      edits?.length && reply.value !== undefined
        ? (edits.reduce((now, change) => change(now), reply.value as unknown) as T)
        : reply.value,
    [edits, reply.value],
  )
  return hold ? { value, stale: false, failed: false, reload } : { ...reply, value }
}
