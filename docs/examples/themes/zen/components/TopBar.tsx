import React, { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Css, Dot, STATES, STATE_INK, type State, look, sessionInk, stateOf, verb, words } from "./shared.tsx"

interface Session {
  readonly id: string
  readonly title: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly state?: State
  readonly onSelect: () => void
}
interface Props {
  readonly locale?: string
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly taskCount: number
    readonly railFolded: boolean
    readonly onToggleRail: () => void
    readonly mode: "dark" | "light"
    readonly onSetMode: (mode: "dark" | "light") => void
    readonly sessions?: readonly Session[]
    readonly activity?: readonly { sessionId: string; kind: string; at: number; detail: string }[]
  }
}

/** The bucket each state filters by on a Rove from before the states: the daemon's nearest list group. */
const OLD_BUCKET: Record<State, string> = {
  needs: "waiting-on-you",
  working: "working",
  ready: "ready-for-review",
  idle: "idle",
}

/** The hairline bar: brand, the four states as filters under a sliding underline, what a running session is doing, mode toggles. */
export default function TopBar({ data, locale }: Props) {
  const w = words(locale)
  const nav = useRef<HTMLElement>(null)
  const [line, setLine] = useState({ x: 0, w: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: the underline is re-measured when the filter, the counts or the words change.
  useLayoutEffect(() => {
    const on = nav.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (on) setLine({ x: on.offsetLeft, w: on.offsetWidth })
  }, [data.filter, data.counts, locale])

  // The latest tool call any session made: its title and the tool, from real activity.
  // Focus mode lives on the root as an attribute the stylesheet reads, and survives a reload.
  const [focus, setFocus] = useState(() => localStorage.getItem("zen.focus") === "on")
  useEffect(() => {
    const root = document.documentElement
    if (focus) root.dataset.zenFocus = "on"
    else delete root.dataset.zenFocus
    localStorage.setItem("zen.focus", focus ? "on" : "off")
    return () => {
      delete root.dataset.zenFocus
    }
  }, [focus])

  // What is happening now: the newest tool call of a session that is still running.
  const sessions = (data.sessions ?? []).map((s) => ({ ...s, state: stateOf(s.state, s.statusKind) }))
  const running = new Map(sessions.filter((s) => s.state === "working").map((s) => [s.id, s]))
  const last = [...(data.activity ?? [])].reverse().find((e) => running.has(e.sessionId) && e.kind.startsWith("tool"))
  const lastSession = last && running.get(last.sessionId)

  const old = data.counts.needs === undefined
  const bucket = (state: State) => (old ? OLD_BUCKET[state] : state)
  const total = old ? data.taskCount : STATES.reduce((n, state) => n + (data.counts[state] ?? 0), 0)
  return (
    <header className="zen-root zen-top">
      <Css />
      <div className="zen-brand">
        <span className="zen-brand-word">rove</span>
        <span className="zen-brand-slash">/</span>
        <span className="zen-brand-zen">禅</span>
      </div>
      <nav className="zen-filters" ref={nav} aria-label={w.all}>
        <button
          type="button"
          className="zen-filter"
          aria-pressed={data.filter === null}
          onClick={() => data.onFilter(null)}
        >
          {w.all} <span className="zen-cnt">{total}</span>
        </button>
        {STATES.map((state) => (
          <button
            key={state}
            type="button"
            className="zen-filter"
            aria-pressed={data.filter === bucket(state)}
            onClick={() => data.onFilter(data.filter === bucket(state) ? null : bucket(state))}
          >
            <span className="zen-fdot" style={{ background: STATE_INK[state] }} />
            {w[state]} <span className="zen-cnt">{data.counts[bucket(state)] ?? 0}</span>
          </button>
        ))}
        <span className="zen-underline" style={{ width: line.w, transform: `translateX(${line.x}px)` }} />
      </nav>
      <div className="zen-top-right">
        {last && lastSession && (
          <button type="button" className="zen-whisper" title={lastSession.title} onClick={lastSession.onSelect}>
            <Dot
              status={look(lastSession.state, lastSession.statusKind)}
              color={sessionInk(lastSession.state, lastSession.statusKind)}
            />
            <span className="zen-whisper-text" key={`${last.sessionId}${last.at}`}>
              {lastSession.title} · {verb(last.detail)}
            </span>
          </button>
        )}
        <span className="zen-vsep" />
        <button
          type="button"
          className="zen-toggle"
          title={w.railHint}
          aria-pressed={!data.railFolded}
          onClick={data.onToggleRail}
        >
          {w.rail}
        </button>
        <button
          type="button"
          className="zen-toggle"
          title={w.focusHint}
          aria-pressed={focus}
          onClick={() => setFocus((on) => !on)}
        >
          {w.focus}
        </button>
        <button
          type="button"
          className="zen-toggle"
          title={w.modeHint}
          aria-pressed={data.mode === "dark"}
          onClick={() => data.onSetMode(data.mode === "dark" ? "light" : "dark")}
        >
          {w.dark}
        </button>
      </div>
    </header>
  )
}
