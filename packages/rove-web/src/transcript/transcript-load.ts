import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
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
import { type TranscriptPaintSource, finishSessionTranscript } from "../lib/perf-marks.ts"
import {
  type TranscriptState,
  cancelWarmTranscript,
  firstTranscriptStateWithSource,
  idlePrefetchTranscripts,
  inFlightRead,
  isPaged,
  isRecentlyWarmed,
  keepReply,
  keepShown,
  markWarmed,
  over,
  readyFrom,
  rememberTranscript,
  setPaged,
  setPages,
  updatePagesNewer,
  updatePagesOlder,
  warmTranscript,
} from "../lib/transcript-cache.ts"
import type { AppModel } from "../model.ts"
import { createStore, useSelector } from "../store.ts"
import { engineTabId, streamKey } from "../terminal/term-contract.ts"
import { noteTerminal } from "./live/asks-terminal.ts"
import { withReactions } from "./reactions.ts"
import {
  EMPTY,
  type ReadReply,
  type Transcript,
  type TranscriptUpdateEvent,
  addPage,
  visibleEntries,
} from "./transcript-data.ts"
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
import { keptFrom } from "./transcript-kept.ts"

export { type RetryOpts, readUntilLoaded, subscribeTranscript } from "./transcript-fetch.ts"
export { type TranscriptState, cancelWarmTranscript, idlePrefetchTranscripts, warmTranscript }

export interface TranscriptLoader {
  readonly state: TranscriptState
  readonly paging: boolean
  readonly streaming: boolean
  readonly paged: boolean
  readonly loadOlder: () => Promise<void>
  readonly loadAll: () => Promise<Transcript | null>
  readonly refresh: () => Promise<void>
  readonly reload: () => void
  readonly isFresh: () => boolean
}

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

const firstShown = (transcript: Transcript): number | undefined => visibleEntries(transcript)[0]?.index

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

interface TranscriptRefs {
  readonly latest: { current: TranscriptState }
  readonly busy: { current: boolean }
  readonly turn: { current: number }
  readonly source: { current: TranscriptPaintSource }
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
    const joinedPrefetch = inFlightRead(key) !== undefined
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
    setPages(key, ready ? keptFrom(reply) : null)
    setPaged(key, ready?.kind === "ready" && !!ready.older)
    markWarmed(key)
    keepReply(target, ready ? reply : null, key)
    refs.source.current = joinedPrefetch ? "prefetch" : "network"
    if (!target.session) noteTerminal(target.taskId, reply)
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
      for (const reply of news) updatePagesNewer(key, reply.history, reply.olderCursor)
      markWarmed(key)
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
      let seen = now.transcript
      let cursor: string | null = now.older
      while (cursor) {
        const reply = await read({ cursor, source: "history" })
        if (mine !== refs.turn.current) return
        updatePagesOlder(key, reply.history, reply.olderCursor)
        const page = (base: Transcript) => addPage(base, reply.history?.messages ?? [], reply.history?.firstIndex ?? 0)
        setState((cur) =>
          cur.kind !== "ready" ? cur : { ...cur, transcript: page(cur.transcript), older: reply.olderCursor ?? null },
        )
        const next = page(seen)
        cursor = firstShown(next) === firstShown(seen) ? (reply.olderCursor ?? null) : null
        seen = next
      }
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

export function useTranscript(
  model: AppModel,
  taskId: string,
  active = true,
  bot = false,
  fixedTab?: string,
  session?: string,
): TranscriptLoader {
  const picked = useSelector(model.selection, (s) => (bot && s.taskId === taskId ? s.tabId : null))
  const tabs = useSelector(model.tabs, (rows) => (bot ? rows[taskId] : undefined))
  const tab = fixedTab ?? (bot ? (tabs?.length ? engineTabId(tabs, picked) : (picked ?? undefined)) : undefined)
  const target = useMemo(
    () => (session ? { taskId, session } : tab ? { taskId, tab } : { taskId }),
    [taskId, tab, session],
  )
  const key = session ? `${taskId}@${session}` : tab ? streamKey(taskId, tab) : taskId
  const [prior, setPrior] = useState(key)
  const source = useRef<TranscriptPaintSource>("network")
  const [state, setState] = useState<TranscriptState>(() => {
    const first = firstTranscriptStateWithSource(key, target)
    source.current = first.source
    return first.state
  })
  useEffect(() => rememberTranscript(key, state), [key, state])
  const [paging, setPaging] = useState(false)
  const [streaming, setStreaming] = useState(false)
  if (prior !== key) {
    setPrior(key)
    const next = firstTranscriptStateWithSource(key, target)
    const tabResolved = prior === taskId && next.state.kind === "loading" && state.kind !== "error"
    if (!tabResolved) {
      source.current = next.source
      setState(next.state)
    }
    setPaging(false)
    setStreaming(false)
  }
  const latest = useRef(state)
  latest.current = state
  const busy = useRef(false)
  const turn = useRef(0)
  const refs = useMemo<TranscriptRefs>(() => ({ latest, busy, turn, source }), [])
  const read = useCallback<ReadPage>(
    (args) => {
      if (Object.keys(args).length === 0) {
        const pending = inFlightRead(key)
        if (pending) return pending
      }
      return model.client.request<ReadReply>("output.read", { ...target, limit: TRANSCRIPT_PAGE, ...args })
    },
    [model, target, key],
  )
  const { load, refresh } = useTranscriptLoaders(model, target, key, read, refs, setState)
  const { loadOlder, loadAll } = useTranscriptPaging(key, read, load, refs, setState, setPaging)

  useEffect(() => {
    setStreaming(false)
    if (!taskId) return
    const shown = latest.current
    if (shown.kind === "ready" && shown.cursor) {
      if (!isRecentlyWarmed(key)) void refresh()
    } else {
      void load()
    }
    const keep = () => keepShown(key, target, latest.current)
    window.addEventListener("pagehide", keep)
    return () => {
      turn.current++
      busy.current = false
      window.removeEventListener("pagehide", keep)
      keepShown(key, target, latest.current)
    }
  }, [load, refresh, taskId, key, target])

  const loadedKind = state.kind === "ready" || state.kind === "terminal" ? state.kind : null
  useEffect(() => {
    if (active && taskId && loadedKind) finishSessionTranscript(taskId, source.current)
  }, [active, taskId, loadedKind])
  useEffect(() => {
    if (!active || !loadedKind || session) {
      setStreaming(false)
      return
    }
    return subscribeTranscript(
      model.client,
      target,
      () => (latest.current.kind === "ready" ? latest.current.cursor : null),
      (event) => {
        noteTerminal(target.taskId, event)
        if (event.reset && !event.olderCursor) setPaged(key, false)
        if (event.reset && event.source === "history" && event.history) setPages(key, keptFrom(event))
        else if (event.reset) setPages(key, null)
        else if (event.history) updatePagesNewer(key, event.history, event.olderCursor)
        setState((cur) => applyTranscriptUpdate(cur, event))
      },
      setStreaming,
    )
  }, [active, loadedKind, model, target, key, session])

  const reload = useCallback(() => {
    setState({ kind: "loading" })
    void load()
  }, [load])
  const shown = useMemo(
    () => (bot && state.kind === "ready" ? { ...state, transcript: withReactions(state.transcript) } : state),
    [bot, state],
  )
  const loadAllShown = useCallback(async () => {
    const all = await loadAll()
    return all && bot ? withReactions(all) : all
  }, [bot, loadAll])

  return {
    state: shown,
    paging,
    streaming,
    paged: isPaged(key) || (state.kind === "ready" && !!state.older),
    loadOlder,
    loadAll: loadAllShown,
    refresh,
    reload,
    isFresh: () => isRecentlyWarmed(key),
  }
}
