import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import type { AppModel } from "./model.ts"
import { createStore } from "./store.ts"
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

function remember(taskId: string, state: TranscriptState): void {
  if (state.kind !== "ready" && state.kind !== "terminal") return
  seen.delete(taskId)
  seen.set(taskId, state)
  if (seen.size > SEEN_KEPT) seen.delete(seen.keys().next().value as string)
}

const LAST_KEY = "rove.web.transcript"

function keepReply(taskId: string, reply: ReadReply | null): void {
  try {
    if (reply) sessionStorage.setItem(LAST_KEY, JSON.stringify({ taskId, reply }))
    else if (sessionStorage.getItem(LAST_KEY)?.includes(JSON.stringify(taskId))) sessionStorage.removeItem(LAST_KEY)
  } catch {}
}

function readyFrom(reply: ReadReply): TranscriptState | null {
  if (reply.source === "terminal" || !reply.history) return null
  const transcript = addPage(EMPTY, reply.history.messages ?? [], reply.history.firstIndex ?? 0)
  return { kind: "ready", transcript, cursor: reply.cursor ?? null, older: reply.olderCursor ?? null, ...over(reply) }
}

function keptState(taskId: string): TranscriptState | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(LAST_KEY) ?? "null") as { taskId?: string; reply?: ReadReply } | null
    return kept?.taskId === taskId && kept.reply ? readyFrom(kept.reply) : null
  } catch {
    return null
  }
}

const firstState = (taskId: string): TranscriptState => seen.get(taskId) ?? keptState(taskId) ?? { kind: "loading" }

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
  if (seen.has(taskId) || warming.has(taskId)) return
  warming.add(taskId)
  model.client
    .request<ReadReply>("output.read", { taskId, limit: PAGE })
    .then((reply) => {
      const ready = readyFrom(reply)
      if (ready && !seen.has(taskId)) remember(taskId, ready)
    })
    .catch(() => {})
    .finally(() => warming.delete(taskId))
}

export function useTranscript(model: AppModel, taskId: string, active = true): TranscriptLoader {
  const [state, setState] = useState<TranscriptState>(() => firstState(taskId))
  useEffect(() => remember(taskId, state), [taskId, state])
  const [paging, setPaging] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const latest = useRef(state)
  latest.current = state
  const busy = useRef(false)
  const turn = useRef(0)

  const read = useCallback(
    (args: Record<string, unknown>) => model.client.request<ReadReply>("output.read", { taskId, limit: PAGE, ...args }),
    [model, taskId],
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
    keepReply(taskId, ready ? reply : null)
    setState(ready ?? { kind: "terminal", tail: reply.terminal?.tail ?? [], ...over(reply) })
  }, [read, taskId, model])

  useEffect(() => {
    setState(firstState(taskId))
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
    let disposed = false
    let subscribed = false

    const offEvent = model.client.on("transcript.update", (data) => {
      if (disposed || !isTranscriptUpdateEvent(data) || data.taskId !== taskId || data.tab) return
      setState((cur) => applyTranscriptUpdate(cur, data))
    })

    const subscribe = (): void => {
      const cur = latest.current
      const cursor = cur.kind === "ready" ? cur.cursor : null
      void model.client
        .request<{ streaming?: boolean }>("transcript.subscribe", {
          taskId,
          ...(cursor ? { cursor } : {}),
        })
        .then(
          (res) => {
            if (disposed) return
            const ok = res?.streaming === true
            subscribed = ok
            setStreaming(ok)
          },
          () => {
            if (!disposed) setStreaming(false)
          },
        )
    }

    const offOpen = model.client.onOpen(subscribe)

    return () => {
      disposed = true
      offEvent()
      offOpen()
      setStreaming(false)
      if (subscribed) {
        void model.client.request("transcript.unsubscribe", { taskId }).catch(() => {})
      }
    }
  }, [active, loadedKind, model, taskId])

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
