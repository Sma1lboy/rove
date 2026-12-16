import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { AppModel } from "../model.ts"
import { createStore, useSelector } from "../store.ts"
import { engineTabId, streamKey } from "../terminal/term-contract.ts"
import { errorText } from "../ui/dialogs.tsx"
import { keepEntry, keptEntries } from "./kept.ts"
import { EMPTY, type ReadReply, type Transcript, type TranscriptUpdateEvent, addPage } from "./transcript-data.ts"
import {
  type ReadPage,
  TRANSCRIPT_PAGE,
  type TranscriptTarget,
  codeOf,
  fetchAllOlderPages,
  fetchCatchUpPages,
  readUntilLoaded,
  subscribeTranscript,
  whenOpen,
} from "./transcript-fetch.ts"
import { type KeptPages, keptFrom, keptNewer, keptOlder, keptReply } from "./transcript-kept.ts"

export { type RetryOpts, readUntilLoaded, subscribeTranscript } from "./transcript-fetch.ts"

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
  readonly paged: boolean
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

const SEEN_KEPT = 30
const seen = new Map<string, TranscriptState>()
const pages = new Map<string, KeptPages>()
const paged = new Set<string>()

function remember(key: string, state: TranscriptState): void {
  if (state.kind !== "ready" && state.kind !== "terminal") return
  if (state.kind === "ready" && state.older) paged.add(key)
  seen.delete(key)
  seen.set(key, state)
  if (seen.size <= SEEN_KEPT) return
  const oldest = seen.keys().next().value as string
  for (const kept of [seen, pages, paged, written]) kept.delete(oldest)
}

function turnPages(key: string, next: (kept: KeptPages) => KeptPages): void {
  const kept = pages.get(key)
  if (kept) pages.set(key, next(kept))
}

const LAST_KEY = "rove.web.transcript"
const KEPT_REPLIES = 6

type KeptReply = TranscriptTarget & { reply: ReadReply; paged?: boolean }

const sameTarget = (a: TranscriptTarget, b: TranscriptTarget) => a.taskId === b.taskId && a.tab === b.tab

function keepReply(target: TranscriptTarget, reply: ReadReply | null, key?: string): void {
  const entry = reply ? { ...target, reply, ...(key && paged.has(key) ? { paged: true } : {}) } : null
  keepEntry<KeptReply>(LAST_KEY, KEPT_REPLIES, (kept) => sameTarget(kept, target), entry)
}

const written = new Map<string, KeptPages>()

function keepShown(key: string, target: TranscriptTarget, state: TranscriptState): void {
  const kept = pages.get(key)
  if (state.kind !== "ready" || !kept || written.get(key) === kept) return
  written.set(key, kept)
  keepReply(target, keptReply(kept, state.cursor, state.startedOver), key)
}

function readyFrom(reply: ReadReply): TranscriptState | null {
  if (reply.source === "terminal" || !reply.history) return null
  const transcript = addPage(EMPTY, reply.history.messages ?? [], reply.history.firstIndex ?? 0)
  return { kind: "ready", transcript, cursor: reply.cursor ?? null, older: reply.olderCursor ?? null, ...over(reply) }
}

function firstState(key: string, target: TranscriptTarget): TranscriptState {
  const cached = seen.get(key)
  if (cached) return cached
  const stored = keptEntries<KeptReply>(LAST_KEY).find((kept) => sameTarget(kept, target))
  const ready = stored && readyFrom(stored.reply)
  if (!stored || !ready) return { kind: "loading" }
  pages.set(key, keptFrom(stored.reply))
  if (stored.paged) paged.add(key)
  return ready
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
  const kept = firstState(key, { taskId, tab })
  if (kept.kind !== "loading") {
    remember(key, kept)
    return
  }
  warming.add(key)
  model.client
    .request<ReadReply>("output.read", { taskId, tab, limit: TRANSCRIPT_PAGE })
    .then((reply) => {
      const ready = readyFrom(reply)
      if (!ready || seen.has(key)) return
      pages.set(key, keptFrom(reply))
      remember(key, ready)
    })
    .catch(() => {})
    .finally(() => warming.delete(key))
}

interface TranscriptRefs {
  readonly latest: { current: TranscriptState }
  readonly busy: { current: boolean }
  readonly turn: { current: number }
}

function useTranscriptLoaders(
  model: AppModel,
  target: TranscriptTarget,
  key: string,
  read: ReadPage,
  refs: TranscriptRefs,
  setState: Dispatch<SetStateAction<TranscriptState>>,
) {
  const load = useCallback(async () => {
    const mine = ++refs.turn.current
    refs.busy.current = true
    const reply = await readUntilLoaded({
      read: () => read({}),
      whenOpen: () => whenOpen(model.client),
      alive: () => mine === refs.turn.current,
      shown: () => refs.latest.current.kind === "ready" || refs.latest.current.kind === "terminal",
      onStuck: (err, gone) => setState({ kind: "error", message: errorText(err), gone }),
    })
    if (mine !== refs.turn.current) return
    refs.busy.current = false
    if (!reply) return
    const ready = readyFrom(reply)
    if (ready) pages.set(key, keptFrom(reply))
    else pages.delete(key)
    if (ready?.kind === "ready" && ready.older) paged.add(key)
    else paged.delete(key)
    keepReply(target, ready ? reply : null, key)
    setState(ready ?? { kind: "terminal", tail: reply.terminal?.tail ?? [], ...over(reply) })
  }, [read, target, model, key, refs, setState])

  const refresh = useCallback(async () => {
    const now = refs.latest.current
    if (refs.busy.current) return
    if (now.kind === "terminal") return load()
    if (now.kind !== "ready" || !now.cursor) return
    const mine = refs.turn.current
    refs.busy.current = true
    try {
      const news = await fetchCatchUpPages(read, now.cursor, () => mine === refs.turn.current)
      if (!news) return
      for (const reply of news) turnPages(key, (kept) => keptNewer(kept, reply.history, reply.olderCursor))
      setState((cur) =>
        cur.kind !== "ready"
          ? cur
          : {
              ...cur,
              transcript: news.reduce(
                (all, reply) => addPage(all, reply.history?.messages ?? [], reply.history?.firstIndex ?? 0),
                cur.transcript,
              ),
              cursor: news.at(-1)?.cursor ?? cur.cursor,
            },
      )
    } catch {
      if (mine === refs.turn.current) {
        refs.busy.current = false
        await load()
      }
    } finally {
      if (mine === refs.turn.current) refs.busy.current = false
    }
  }, [read, load, key, refs, setState])

  return { load, refresh }
}

function useTranscriptPaging(
  key: string,
  read: ReadPage,
  load: () => Promise<void>,
  refs: TranscriptRefs,
  setState: Dispatch<SetStateAction<TranscriptState>>,
  setPaging: Dispatch<SetStateAction<boolean>>,
) {
  const loadOlder = useCallback(async () => {
    const now = refs.latest.current
    if (refs.busy.current || now.kind !== "ready" || !now.older) return
    const mine = refs.turn.current
    refs.busy.current = true
    setPaging(true)
    try {
      const reply = await read({ cursor: now.older, source: "history" })
      if (mine !== refs.turn.current) return
      turnPages(key, (kept) => keptOlder(kept, reply.history, reply.olderCursor))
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
      if (mine === refs.turn.current && codeOf(err) !== "NOT_CONNECTED") {
        setPaging(false)
        await load()
      }
    } finally {
      if (mine === refs.turn.current) {
        refs.busy.current = false
        setPaging(false)
      }
    }
  }, [read, load, key, refs, setState, setPaging])

  const loadAll = useCallback(async (): Promise<Transcript | null> => {
    const now = refs.latest.current
    if (now.kind !== "ready") return null
    if (refs.busy.current || !now.older) return now.transcript
    const mine = refs.turn.current
    refs.busy.current = true
    setPaging(true)
    try {
      const result = await fetchAllOlderPages(read, now.older, now.transcript, () => mine === refs.turn.current)
      if (!result) return null
      setState((cur) =>
        cur.kind !== "ready"
          ? cur
          : {
              ...cur,
              transcript: result.pages.reduce(
                (all, page) => addPage(all, page.messages, page.firstIndex),
                cur.transcript,
              ),
              older: null,
            },
      )
      return result.transcript
    } catch {
      return null
    } finally {
      if (mine === refs.turn.current) {
        refs.busy.current = false
        setPaging(false)
      }
    }
  }, [read, refs, setState, setPaging])

  return { loadOlder, loadAll }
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
  const refs = useMemo<TranscriptRefs>(() => ({ latest, busy, turn }), [])
  const read = useCallback<ReadPage>(
    (args) => model.client.request<ReadReply>("output.read", { ...target, limit: TRANSCRIPT_PAGE, ...args }),
    [model, target],
  )
  const { load, refresh } = useTranscriptLoaders(model, target, key, read, refs, setState)
  const { loadOlder, loadAll } = useTranscriptPaging(key, read, load, refs, setState, setPaging)

  useEffect(() => {
    setStreaming(false)
    if (!taskId) return
    const shown = latest.current
    void (shown.kind === "ready" && shown.cursor ? refresh() : load())
    const keep = () => keepShown(key, target, latest.current)
    window.addEventListener("pagehide", keep)
    return () => {
      turn.current++
      busy.current = false
      window.removeEventListener("pagehide", keep)
      const left = latest.current
      setTimeout(() => keepShown(key, target, left))
    }
  }, [load, refresh, taskId, key, target])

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
      (event) => {
        if (event.reset && !event.olderCursor) paged.delete(key)
        if (event.reset && event.source === "history" && event.history) pages.set(key, keptFrom(event))
        else if (event.reset) pages.delete(key)
        else if (event.history) turnPages(key, (kept) => keptNewer(kept, event.history, event.olderCursor))
        setState((cur) => applyTranscriptUpdate(cur, event))
      },
      setStreaming,
    )
  }, [active, loadedKind, model, target, key])

  const reload = useCallback(() => {
    setState({ kind: "loading" })
    void load()
  }, [load])

  return {
    state,
    paging,
    streaming,
    paged: paged.has(key) || (state.kind === "ready" && !!state.older),
    loadOlder,
    loadAll,
    refresh,
    reload,
  }
}
