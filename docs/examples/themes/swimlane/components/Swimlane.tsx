import React, { type CSSProperties, useEffect, useState } from "react"
import { Css, STATE } from "./lanes.tsx"

interface Session {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly since: number
  readonly selected: boolean
  readonly onSelect: () => void
}

interface SwimlaneProps {
  readonly data: {
    readonly index: number
    readonly sessions?: readonly Session[]
  }
  readonly defaultNode: React.ReactNode
}

interface Segment {
  readonly kind: string
  readonly from: number
  /** Absent while the session is still in this state. */
  to?: number
}

const WINDOWS = [
  { label: "15m", ms: 15 * 60_000 },
  { label: "1h", ms: 60 * 60_000 },
  { label: "6h", ms: 6 * 60 * 60_000 },
] as const

/**
 * What each session has been doing, as far as this page saw it. Rove reports a session's state and when it
 * began, not its past, so a lane starts with the state it is in and grows a segment each time that changes
 * while the page is open.
 */
const history = new Map<string, Segment[]>()

function record(sessions: readonly Session[], now: number): void {
  for (const s of sessions) {
    const lane = history.get(s.id) ?? []
    const last = lane[lane.length - 1]
    // Still in the same state: one bar, even when the engine reported it again (a new turn while running).
    if (last && last.kind === s.statusKind) continue
    const from = Math.min(s.since > 0 ? s.since : now, now)
    if (last) last.to = Math.max(last.from, from)
    lane.push({ kind: s.statusKind, from: last?.to ?? from })
    history.set(s.id, lane)
  }
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

const span = (ms: number): string => {
  const m = Math.round(ms / 60_000)
  if (m < 1) return "<1m"
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`
}

/** Every session as a time lane above the panel: one bar per stretch it ran, waited for you, finished or stopped. */
export default function Swimlane({ data, defaultNode }: SwimlaneProps) {
  const [open, setOpen] = useState(true)
  const [windowMs, setWindowMs] = useState<number>(WINDOWS[0].ms)
  const now = useNow(5000)
  const sessions = data.sessions ?? []
  record(sessions, now)
  // The panel can show several columns; one set of lanes is enough.
  if (data.index > 0) return defaultNode

  const start = now - windowMs
  const at = (time: number) => ((Math.max(time, start) - start) / windowMs) * 100
  const repos = [...new Set(sessions.map((s) => s.repo ?? ""))]
  const counts = sessions.reduce<Record<string, number>>((acc, s) => {
    acc[s.statusKind] = (acc[s.statusKind] ?? 0) + 1
    return acc
  }, {})

  return (
    <div className="sl-panel">
      <Css />
      <div className="sl-top">
        <div className="sl-bar">
          <button type="button" className="sl-name" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "▾" : "▸"} Lanes · {sessions.length}
          </button>
          <span style={{ marginLeft: "auto" }} />
          {open &&
            WINDOWS.map((w) => (
              <button type="button" key={w.label} aria-pressed={w.ms === windowMs} onClick={() => setWindowMs(w.ms)}>
                {w.label}
              </button>
            ))}
        </div>
        {open && (
          <>
            <div className="sl-legend">
              {Object.entries(STATE)
                .filter(([kind]) => counts[kind])
                .map(([kind, state]) => (
                  <span key={kind} style={{ color: state.color }}>
                    <i />
                    <span style={{ color: "var(--muted)" }}>
                      {state.label} {counts[kind]}
                    </span>
                  </span>
                ))}
            </div>
            <div className="sl-grid">
              <div className="sl-ruler">
                <span />
                <span className="sl-ticks">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} style={{ left: `${i * 25}%` }}>
                      {i === 0 ? "" : `−${span(windowMs * (1 - i / 4))}`}
                    </span>
                  ))}
                  <span style={{ left: "100%" }}>now</span>
                </span>
              </div>
              <div className="sl-now" />
              {repos.map((repo) => (
                <React.Fragment key={repo}>
                  {repos.length > 1 && <div className="sl-group">{repo || "no project"}</div>}
                  {sessions
                    .filter((s) => (s.repo ?? "") === repo)
                    .map((s) => (
                      <button
                        type="button"
                        key={s.id}
                        className="sl-lane"
                        aria-current={s.selected || undefined}
                        style={{ "--sl-engine": s.engineColor ?? "var(--muted)" } as CSSProperties}
                        onClick={s.onSelect}
                      >
                        <span className="sl-lane-label">
                          <i style={{ color: s.engineColor ?? "var(--muted)" }} />
                          <span>{s.title}</span>
                        </span>
                        <span className="sl-track">
                          {(history.get(s.id) ?? [])
                            .filter((seg) => seg.kind !== "idle" && (seg.to ?? now) > start)
                            .map((seg) => {
                              const state = STATE[seg.kind] ?? STATE.idle
                              const left = at(seg.from)
                              const right = at(seg.to ?? now)
                              const length = span((seg.to ?? now) - seg.from)
                              return (
                                <span
                                  key={seg.from}
                                  className="sl-seg"
                                  data-kind={seg.kind}
                                  data-live={seg.to === undefined || undefined}
                                  title={`${state.label} for ${length}`}
                                  // Held by its right edge, so a stretch that just began still shows at "now".
                                  style={
                                    {
                                      "--sl-c": state.color,
                                      right: `${100 - right}%`,
                                      width: `${right - left}%`,
                                    } as CSSProperties
                                  }
                                >
                                  {right - left > 45 ? `${state.label} · ${length}` : length}
                                </span>
                              )
                            })}
                        </span>
                      </button>
                    ))}
                </React.Fragment>
              ))}
            </div>
          </>
        )}
      </div>
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>{defaultNode}</div>
    </div>
  )
}
