import { SearchQuery, getSearchQuery, replaceAll, replaceNext, setSearchQuery } from "@codemirror/search"
import { EditorSelection, type EditorState, type StateEffect, type Text } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { useEffect, useRef, useState } from "react"
import { useStore } from "../store.ts"
import { type Match, type Matches, matchBeside, matchNear, placeOf } from "./find-matches.ts"
import type { FindPanel } from "./find-panel.ts"
import { type FindScan, openScan } from "./find-scan.ts"

type Asked = Partial<Pick<SearchQuery, "search" | "replace" | "caseSensitive" | "regexp" | "wholeWord">>

const SETTLE_MS = 100

interface Found {
  readonly doc: Text
  readonly key: string
  readonly all: Matches | null
}

export interface Find {
  readonly query: SearchQuery
  readonly readOnly: boolean
  readonly count: number
  readonly at: number | null
  readonly slow: boolean
  readonly ready: boolean
  readonly ask: (change: Asked) => void
  readonly step: (forward: boolean) => void
  readonly replace: (all: boolean) => void
}

const changed = (was: SearchQuery, change: Asked): SearchQuery => {
  const { search, replace, caseSensitive, regexp, wholeWord } = was
  return new SearchQuery({ search, replace, caseSensitive, regexp, wholeWord, ...change })
}

const keyOf = ({ search, caseSensitive, regexp, wholeWord }: SearchQuery): string =>
  JSON.stringify([search, caseSensitive, regexp, wholeWord])

const wordCharsOf = (state: EditorState): string =>
  state.languageDataAt<string>("wordChars", state.selection.main.head).join("")

function goTo(view: EditorView, match: Match | null, effects: readonly StateEffect<unknown>[] = []): void {
  const range = match && EditorSelection.range(match.from, match.to)
  view.dispatch({
    effects: [...effects, ...(range ? [EditorView.scrollIntoView(range, { y: "center" })] : [])],
    ...(range ? { selection: range } : {}),
    userEvent: "select.search",
  })
}

export function useFind({ view, state: store }: FindPanel): Find {
  const state = useStore(store)
  const [asked, setAsked] = useState<SearchQuery | null>(null)
  const [found, setFound] = useState<Found | null>(null)
  const scan = useRef<FindScan | null>(null)
  const query = asked ?? getSearchQuery(state)
  const latest = useRef(asked)
  latest.current = asked
  const { doc } = state
  const key = keyOf(query)

  useEffect(() => {
    const opened = openScan()
    scan.current = opened
    return () => opened.close()
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the parts of the query that decide what matches
  useEffect(() => {
    const settle = (all: Matches | null) => {
      setFound({ doc, key, all })
      const next = latest.current
      if (!next || !all) return
      setAsked(null)
      goTo(view, matchNear(all, view.state.selection.main.from), [setSearchQuery.of(next)])
    }
    if (!query.valid) return settle(new Uint32Array())
    const { search, caseSensitive, regexp, wholeWord } = query
    const ask = { search, caseSensitive, regexp, wholeWord, wordChars: wordCharsOf(view.state) }
    let stop: (() => void) | undefined
    const start = () => {
      stop = scan.current?.find(doc, ask, settle)
    }
    if (found?.key !== key) start()
    const timer = found?.key === key ? setTimeout(start, SETTLE_MS) : undefined
    return () => {
      clearTimeout(timer)
      stop?.()
    }
  }, [view, doc, key])

  const fresh = found?.doc === doc && found.key === key
  const all = found?.all ?? null
  const at = useRef<number | null>(null)
  if (fresh) at.current = all && placeOf(all, state.selection.main)
  return {
    query,
    readOnly: state.readOnly,
    count: (all?.length ?? 0) / 2,
    at: at.current,
    slow: found !== null && all === null,
    ready: found !== null,
    ask(change) {
      const next = changed(query, change)
      if (keyOf(next) !== key || asked) setAsked(next)
      else view.dispatch({ effects: setSearchQuery.of(next) })
    },
    step(forward) {
      if (fresh && all) goTo(view, matchBeside(all, view.state.selection.main, forward))
    },
    replace(every) {
      if (asked || !all?.length) return
      if (every) replaceAll(view)
      else replaceNext(view)
    },
  }
}
