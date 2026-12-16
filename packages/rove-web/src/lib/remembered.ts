import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { BridgeClient } from "../bridge.ts"
import { currentComputer } from "../machines/computers.ts"
import { useStore } from "../store.ts"
import { keepEntry, keptEntries } from "../transcript/kept.ts"
import { everyVisible } from "./every-visible.ts"

type Source = BridgeClient | { readonly client: BridgeClient }

const replies = new WeakMap<BridgeClient, Map<string, unknown>>()
const inflight = new WeakMap<BridgeClient, Map<string, Promise<unknown>>>()

const MAX_REPLIES = 200

const watchers = new Map<string, Set<() => void>>()

const KEPT_OPS: ReadonlySet<string> = new Set([
  "hello",
  "builtinMods.list",
  "usage.get",
  "engines.list",
  "routine.list",
  "routine.runs",
  "bots.routines",
  "bots.files",
  "bots.groups",
  "kanban.boards",
  "workitem.list",
  "workitem.links",
  "github.status",
  "e2b.status",
  "connectors.chat",
  "phone.list",
  "plugins.list",
  "machines.list",
  "background.list",
])
const KEPT_PREFIX = "rove.web.reply.v1."
const KEPT_PER_OP = 8
const KEPT_MAX_CHARS = 200_000

type Kept = { at: string; value: unknown }

const disk = new Map<string, unknown>()

const clientOf = (source: Source): BridgeClient => ("client" in source ? source.client : source)
const keyOf = (op: string, params?: Record<string, unknown>): string =>
  params ? `${op} ${JSON.stringify(params)}` : op
const keptAt = (key: string): string => {
  const computer = currentComputer()
  return computer ? `${computer.server} ${computer.code} ${key}` : key
}

function keptReply(op: string, key: string): unknown {
  if (!KEPT_OPS.has(op)) return undefined
  const at = keptAt(key)
  if (!disk.has(at)) disk.set(at, keptEntries<Kept>(KEPT_PREFIX + op).find((entry) => entry.at === at)?.value)
  return disk.get(at)
}

function keep(op: string, key: string, value: unknown): void {
  if (!KEPT_OPS.has(op)) return
  const at = keptAt(key)
  disk.set(at, value)
  const fits = (JSON.stringify(value)?.length ?? 0) <= KEPT_MAX_CHARS
  keepEntry<Kept>(KEPT_PREFIX + op, KEPT_PER_OP, (entry) => entry.at === at, fits ? { at, value } : null)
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
  const key = keyOf(op, params)
  byKey.delete(key)
  byKey.set(key, value)
  replies.set(client, byKey)
  for (const oldest of byKey.keys()) {
    if (byKey.size <= MAX_REPLIES) break
    byKey.delete(oldest)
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

export function requestRemembered<T>(source: Source, op: string, params?: Record<string, unknown>): Promise<T> {
  const client = clientOf(source)
  const key = keyOf(op, params)
  let byKey = inflight.get(client)
  const pending = byKey?.get(key)
  if (pending) return pending as Promise<T>
  if (!byKey) {
    byKey = new Map()
    inflight.set(client, byKey)
  }
  const req = client
    .request<T>(op, params)
    .then((reply) => remember(source, op, params, reply))
    .finally(() => {
      if (byKey.get(key) === req) byKey.delete(key)
    })
  byKey.set(key, req)
  return req
}

export interface Remembered<T> {
  readonly value: T | undefined
  readonly stale: boolean
  readonly failed: boolean
  readonly error?: string
  readonly code?: string
  readonly reload: () => void
}

export function useRemembered<T>(
  source: Source,
  op: string,
  params: Record<string, unknown> | undefined | null,
  { poll, cue }: { readonly poll?: number; readonly cue?: unknown } = {},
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
  const reload = useRef(() => setTick((n) => n + 1)).current
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for params; tick and cue are re-read triggers
  useEffect(() => {
    const params = asked.current
    if (params === null || !open) return
    let live = true
    const load = () =>
      requestRemembered<T>(source, op, params).then(
        (value) => live && setRead({ key, value, failed: false }),
        (e: unknown) =>
          live &&
          setRead({
            key,
            failed: true,
            error: e instanceof Error ? e.message : String(e),
            ...(e instanceof Error && "code" in e && typeof e.code === "string" ? { code: e.code } : {}),
          }),
      )
    void load()
    const stop = poll ? everyVisible(poll, () => void load()) : undefined
    return () => {
      live = false
      stop?.()
    }
  }, [client, op, key, open, poll, tick, cue])
  const last = key === null ? { value: undefined, kept: false } : recall<T>(source, op, params ?? undefined)
  const here = read?.key === key ? read : null
  if (here && !here.failed)
    return { value: last.kept ? here.value : (last.value ?? here.value), stale: false, failed: false, reload }
  return {
    value: last.value,
    stale: last.value !== undefined && !here?.failed,
    failed: here?.failed === true,
    error: here?.error,
    code: here?.code,
    reload,
  }
}
