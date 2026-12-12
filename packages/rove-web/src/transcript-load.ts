import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import type { AppModel } from "./model.ts"
import { createStore, useSelector } from "./store.ts"
import { engineTabId, streamKey } from "./term-contract.ts"
import {
  EMPTY,
  type RawMessage,
  type ReadReply,
  type Transcript,
  type TranscriptUpdateEvent,
  addPage,
  isTranscriptUpdateEvent,
} from "./transcript-data.ts"

const PAGE = 50

export type TranscriptState =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string; readonly gone?: boolean }
  | { readonly kind: "terminal"; readonly tail: readonly string[]; readonly startedOver?: boolean }
  | {
      readonly kind: "ready"
      readonly transcript: Transcript
      readonly cursor: string | null
      readonly older: string | null
      readonly startedOver?: boolean
    }

export interface TranscriptLoader {
  readonly state: TranscriptState
  readonly paging: boolean
  readonly streaming: boolean
  readonly loadOlder: () => Promise<void>
  readonly loadAll: () => Promise<Transcript | null>
  readonly refresh: () => Promise<void>
  readonly reload: () => void
}

const over = (from: { readonly startedOver?: boolean }) => (from.startedOver ? { startedOver: true } : {})

export function applyTranscriptUpdate(cur: TranscriptState, ev: TranscriptUpdateEvent): TranscriptState {
  if (ev.reset) {
    if (ev.source === "terminal" || !ev.history) {
      return { kind: "terminal", tail: ev.terminal?.tail ?? [], ...over(ev) }
    }
    const transcript = addPage(EMPTY, ev.history.messages ?? [], ev.history.firstIndex ?? 0)
    return {
      kind: "ready",
      transcript,
      cursor: ev.cursor ?? null,
      older: ev.olderCursor ?? null,
      ...over(ev),
    }
  }
  if (ev.source === "history" && ev.history) {
    const messages = ev.history.messages ?? []
    const firstIndex = ev.history.firstIndex ?? 0
    if (cur.kind === "ready") {
      return {
        ...cur,
        transcript: addPage(cur.transcript, messages, firstIndex),
        cursor: ev.cursor ?? cur.cursor,
      }
    }
    return {
      kind: "ready",
      transcript: addPage(EMPTY, messages, firstIndex),
      cursor: ev.cursor ?? null,
      older: ev.olderCursor ?? null,
    }
  }
  if (ev.source === "terminal" && ev.terminal) {
    return { kind: "terminal", tail: ev.terminal.tail ?? [], ...over(ev) }
  }
  return cur
}

const GONE = new Set(["TASK_NOT_FOUND", "NOT_FOUND", "FORBIDDEN", "BAD_ARGS", "UNKNOWN_OP", "UNKNOWN_MACHINE"])
const RETRY_MS = [500, 1000, 2000, 4000, 8000]
const RETRY_SLOW_MS = 15_000

const codeOf = (err: unknown): string => (err instanceof BridgeRequestError ? err.code : "")

function whenOpen(client: BridgeClient): Promise<void> {
  return new Promise((resolve) => {
    let off: (() => void) | null = null
    let done = false
    off = client.onOpen(() => {
      done = true
      off?.()
      resolve()
    })
    if (done) off()
  })
}

export interface RetryOpts<T> {
  readonly read: () => Promise<T>
  readonly whenOpen: () => Promise<void>
  readonly alive: () => boolean
  readonly shown: () => boolean
  readonly onStuck: (err: unknown, gone: boolean) => void
  readonly sleep?: (ms: number) => Promise<void>
}

export async function readUntilLoaded<T>(opts: RetryOpts<T>): Promise<T | null> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  for (let failures = 0; opts.alive(); ) {
    try {
      return await opts.read()
    } catch (err) {
      if (!opts.alive()) return null
      const code = codeOf(err)
      if (GONE.has(code)) {
        opts.onStuck(err, true)
        return null
      }
      if (code === "NOT_CONNECTED") {
        await opts.whenOpen()
        continue
      }
      if (failures >= RETRY_MS.length && !opts.shown()) opts.onStuck(err, false)
      await sleep(RETRY_MS[failures++] ?? RETRY_SLOW_MS)
    }
  }
  return null
}

const SEEN_KEPT = 30
const seen = new Map<string, TranscriptState>()

function remember(key: string, state: TranscriptState): void {
  if (state.kind !== "ready" && state.kind !== "terminal") return
  seen.delete(key)
  seen.set(key, state)
  if (seen.size > SEEN_KEPT) seen.delete(seen.keys().next().value as string)
}

const LAST_KEY = "rove.web.transcript"
const KEPT_REPLIES = 6

type TranscriptTarget = { taskId: string; tab?: string }
type KeptReply = TranscriptTarget & { reply: ReadReply }

const sameTarget = (a: TranscriptTarget, b: TranscriptTarget) => a.taskId === b.taskId && a.tab === b.tab

function keptReplies(): KeptReply[] {
  try {
    const kept = JSON.parse(localStorage.getItem(LAST_KEY) ?? "[]") as KeptReply | KeptReply[]
    return Array.isArray(kept) ? kept : [kept]
  } catch {
    return []
  }
}

function storedReply(target: TranscriptTarget): ReadReply | null {
  return keptReplies().find((kept) => sameTarget(kept, target))?.reply ?? null
}

function keepReply(target: TranscriptTarget, reply: ReadReply | null): void {
  const others = keptReplies().filter((kept) => !sameTarget(kept, target))
  const next = reply ? [{ ...target, reply }, ...others].slice(0, KEPT_REPLIES) : others
  for (const kept of [next, next.slice(0, 1)]) {
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify(kept))
      return
    } catch {}
  }
  try {
    localStorage.removeItem(LAST_KEY)
  } catch {}
}

function readyFrom(reply: ReadReply): TranscriptState | null {
  if (reply.source === "terminal" || !reply.history) return null
  const transcript = addPage(EMPTY, reply.history.messages ?? [], reply.history.firstIndex ?? 0)
  return { kind: "ready", transcript, cursor: reply.cursor ?? null, older: reply.olderCursor ?? null, ...over(reply) }
}

function firstState(key: string, target: TranscriptTarget): TranscriptState {
  const cached = seen.get(key)
  if (cached) return cached
  const reply = storedReply(target)
  return (reply && readyFrom(reply)) ?? { kind: "loading" }
}

export const chatPending = createStore<string | null>(null)

export function useChatPending(taskId: string, loading: boolean): void {
  useLayoutEffect(() => {
    if (loading) chatPending.set(taskId)
    else if (chatPending.get() === taskId) chatPending.set(null)
    return () => {
      if (chatPending.get() === taskId) chatPending.set(null)
    }
  }, [taskId, loading])
}

const warming = new Set<string>()

export function warmTranscript(model: AppModel, taskId: string): void {
  const engines = model.tabs.get()[taskId]?.filter((tab) => tab.kind === "engine")
  if (engines?.length !== 1) return
  const tab = engines[0]?.id
  if (!tab) return
  const key = streamKey(taskId, tab)
  if (seen.has(key) || warming.has(key)) return
  warming.add(key)
  model.client
    .request<ReadReply>("output.read", { taskId, tab, limit: PAGE })
    .then((reply) => {
      const ready = readyFrom(reply)
      if (ready && !seen.has(key)) remember(key, ready)
    })
    .catch(() => {})
    .finally(() => warming.delete(key))
}

export function useTranscript(model: AppModel, taskId: string, active = true, bot = false): TranscriptLoader {
  const picked = useSelector(model.selection, (s) => (bot && s.taskId === taskId ? s.tabId : null))
  const tabs = useSelector(model.tabs, (rows) => (bot ? rows[taskId] : undefined))
  const tab = bot ? (tabs?.length ? engineTabId(tabs, picked) : (picked ?? undefined)) : undefined
  const target = useMemo(() => (tab ? { taskId, tab } : { taskId }), [taskId, tab])
  const key = tab ? streamKey(taskId, tab) : taskId
  const [prior, setPrior] = useState(key)
  const [state, setState] = useState<TranscriptState>(() => firstState(key, target))
  useEffect(() => remember(key, state), [key, state])
  const [paging, setPaging] = useState(false)
  const [streaming, setStreaming] = useState(false)
  if (prior !== key) {
    setPrior(key)
    const next = firstState(key, target)
    const tabResolved = prior === taskId && next.kind === "loading" && state.kind !== "error"
    setState(tabResolved ? state : next)
    setPaging(false)
    setStreaming(false)
  }
  const latest = useRef(state)
  latest.current = state
  const busy = useRef(false)
  const turn = useRef(0)

  const read = useCallback(
    (args: Record<string, unknown>) =>
      model.client.request<ReadReply>("output.read", { ...target, limit: PAGE, ...args }),
    [model, target],
  )

  const load = useCallback(async () => {
    const mine = ++turn.current
    busy.current = true
    const shown = () => latest.current.kind === "ready" || latest.current.kind === "terminal"
    const reply = await readUntilLoaded({
      read: () => read({}),
      whenOpen: () => whenOpen(model.client),
      alive: () => mine === turn.current,
      shown,
      onStuck: (err, gone) => setState({ kind: "error", message: errorText(err), gone }),
    })
    if (mine !== turn.current) return
    busy.current = false
    if (!reply) return
    const ready = readyFrom(reply)
    keepReply(target, ready ? reply : null)
    setState(ready ?? { kind: "terminal", tail: reply.terminal?.tail ?? [], ...over(reply) })
  }, [read, target, model])

  useEffect(() => {
    setStreaming(false)
    if (!taskId) return
    void load()
    return () => {
      turn.current++
      busy.current = false
    }
  }, [load, taskId])

  const loadedKind = state.kind === "ready" || state.kind === "terminal" ? state.kind : null
  useEffect(() => {
    if (!active || !loadedKind) {
      setStreaming(false)
      return
    }
    return subscribeTranscript(
      model.client,
      target,
      () => (latest.current.kind === "ready" ? latest.current.cursor : null),
      (event) => setState((cur) => applyTranscriptUpdate(cur, event)),
      setStreaming,
    )
  }, [active, loadedKind, model, target])

  const refresh = useCallback(async () => {
    const now = latest.current
    if (busy.current) return
    if (now.kind === "terminal") return load()
    if (now.kind !== "ready" || !now.cursor) return
    const mine = turn.current
    busy.current = true
    try {
      const reply = await read({ cursor: now.cursor, source: "history" })
      if (mine !== turn.current) return
      setState((cur) =>
        cur.kind !== "ready"
          ? cur
          : {
              ...cur,
              transcript: addPage(cur.transcript, reply.history?.messages ?? [], reply.history?.firstIndex ?? 0),
              cursor: reply.cursor ?? cur.cursor,
            },
      )
    } catch {
      if (mine === turn.current) {
        busy.current = false
        await load()
      }
    } finally {
      if (mine === turn.current) busy.current = false
    }
  }, [read, load])

  const loadOlder = useCallback(async () => {
    const now = latest.current
    if (busy.current || now.kind !== "ready" || !now.older) return
    const mine = turn.current
    busy.current = true
    setPaging(true)
    try {
      const reply = await read({ cursor: now.older, source: "history" })
      if (mine !== turn.current) return
      setState((cur) =>
        cur.kind !== "ready"
          ? cur
          : {
              ...cur,
              transcript: addPage(cur.transcript, reply.history?.messages ?? [], reply.history?.firstIndex ?? 0),
              older: reply.olderCursor ?? null,
            },
      )
    } catch (err) {
      if (mine === turn.current && codeOf(err) !== "NOT_CONNECTED") {
        setPaging(false)
        await load()
      }
    } finally {
      if (mine === turn.current) {
        busy.current = false
        setPaging(false)
      }
    }
  }, [read, load])

  const loadAll = useCallback(async (): Promise<Transcript | null> => {
    const now = latest.current
    if (now.kind !== "ready") return null
    if (busy.current || !now.older) return now.transcript
    const mine = turn.current
    busy.current = true
    setPaging(true)
    const pages: { messages: readonly RawMessage[]; firstIndex: number }[] = []
    let transcript = now.transcript
    try {
      for (let older: string | null = now.older; older && mine === turn.current; ) {
        const reply = await read({ cursor: older, source: "history" })
        const page = { messages: reply.history?.messages ?? [], firstIndex: reply.history?.firstIndex ?? 0 }
        pages.push(page)
        transcript = addPage(transcript, page.messages, page.firstIndex)
        older = reply.olderCursor ?? null
      }
      if (mine !== turn.current) return null
      setState((cur) =>
        cur.kind !== "ready"
          ? cur
          : {
              ...cur,
              transcript: pages.reduce((all, page) => addPage(all, page.messages, page.firstIndex), cur.transcript),
              older: null,
            },
      )
      return transcript
    } catch {
      return null
    } finally {
      if (mine === turn.current) {
        busy.current = false
        setPaging(false)
      }
    }
  }, [read])

  const reload = useCallback(() => {
    setState({ kind: "loading" })
    void load()
  }, [load])

  return { state, paging, streaming, loadOlder, loadAll, refresh, reload }
}

export function subscribeTranscript(
  client: Pick<BridgeClient, "request" | "on" | "onOpen">,
  target: TranscriptTarget,
  cursor: () => string | null,
  update: (event: TranscriptUpdateEvent) => void,
  streaming: (value: boolean) => void,
) {
  let disposed = false
  let requested = false
  const offEvent = client.on("transcript.update", (data) => {
    if (!disposed && isTranscriptUpdateEvent(data) && data.taskId === target.taskId && data.tab === target.tab)
      update(data)
  })
  const offOpen = client.onOpen(() => {
    requested = true
    const from = cursor()
    void client
      .request<{ streaming?: boolean }>("transcript.subscribe", { ...target, ...(from ? { cursor: from } : {}) })
      .then(
        (res) => {
          if (!disposed) streaming(res?.streaming === true)
        },
        () => {
          if (!disposed) streaming(false)
        },
      )
  })
  return () => {
    disposed = true
    offEvent()
    offOpen()
    if (requested) void client.request("transcript.unsubscribe", target).catch(() => {})
  }
}
