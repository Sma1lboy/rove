import React, { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Css, Dot, STATE_INK, verb, words, zenStatus } from "./shared.tsx"

interface Session {
  readonly id: string
  readonly title: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly pr?: { readonly state: string }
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

/** The mockup's order; review and landing are Rove's own groups, drawn only when they hold sessions. */
const GROUPS = ["working", "waiting-on-you", "attention", "ready-for-review", "landing", "idle", "merged"] as const
const OPTIONAL = new Set(["ready-for-review", "landing"])
/** The filters' dots in the rows' state inks. */
const DOT: Record<string, string> = {
  working: STATE_INK.running,
  "waiting-on-you": STATE_INK.waiting,
  attention: STATE_INK.error,
  "ready-for-review": STATE_INK.done,
}

/** The hairline bar: brand, status filters as type with a sliding underline, the latest activity, mode toggles. */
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

  const last = [...(data.activity ?? [])].reverse().find((e) => e.kind === "tool" || e.kind === "tool-failed")
  const lastSession = last && data.sessions?.find((s) => s.id === last.sessionId)

  const groups = GROUPS.filter((g) => !OPTIONAL.has(g) || (data.counts[g] ?? 0) > 0)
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
          {w.all} <span className="zen-cnt">{data.taskCount}</span>
        </button>
        {groups.map((g) => (
          <button
            key={g}
            type="button"
            className="zen-filter"
            aria-pressed={data.filter === g}
            onClick={() => data.onFilter(data.filter === g ? null : g)}
          >
            {DOT[g] && <span className="zen-fdot" style={{ background: DOT[g] }} />}
            {w[g]} <span className="zen-cnt">{data.counts[g] ?? 0}</span>
          </button>
        ))}
        <span className="zen-underline" style={{ width: line.w, transform: `translateX(${line.x}px)` }} />
      </nav>
      <div className="zen-top-right">
        {last && lastSession && (
          <button type="button" className="zen-whisper" title={lastSession.title} onClick={lastSession.onSelect}>
            <Dot status={zenStatus(lastSession.statusKind, lastSession.pr?.state)} color={lastSession.engineColor} />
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
          onClick={() => data.onSetMode(data.mode === "dark" ? "light" : "dark")}
        >
          {data.mode === "dark" ? w.toPaper : w.toInk}
        </button>
      </div>
    </header>
  )
}
