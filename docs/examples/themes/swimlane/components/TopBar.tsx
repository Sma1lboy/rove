import React, { type CSSProperties } from "react"
import { type Activity, Css, type Session, root, useNow, words } from "./shared.tsx"

interface TopBarProps {
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly selectedId?: string
    readonly railFolded: boolean
    readonly onToggleRail: () => void
    readonly mode: "dark" | "light"
    readonly onSetMode: (mode: "dark" | "light") => void
    readonly onNewSession: () => void
    readonly onOpenSettings: () => void
    readonly sessions?: readonly Session[]
    readonly activity?: readonly Activity[]
  }
  readonly mode?: string
  readonly locale?: string
}

const MINUTES = 20

/** Tool calls per minute across every session, the last `MINUTES` minutes, oldest first. */
function perMinute(activity: readonly Activity[], now: number): number[] {
  const bins = new Array<number>(MINUTES).fill(0)
  for (const e of activity) {
    if (e.kind !== "tool" && e.kind !== "tool-failed") continue
    const ago = Math.floor((now - e.at) / 60_000)
    if (ago >= 0 && ago < MINUTES) bins[MINUTES - 1 - ago] += 1
  }
  return bins
}

/** The page's top bar: brand, status filters with real counts, the fleet's tool-call pulse, and the mode. */
export default function TopBar({ data, mode, locale }: TopBarProps) {
  const w = words(locale)
  const now = useNow(15_000)
  const bins = perMinute(data.activity ?? [], now)
  const max = Math.max(1, ...bins)
  const points = bins
    .map((n, i) => `${((i / (MINUTES - 1)) * 76).toFixed(1)},${(16 - (n / max) * 14).toFixed(1)}`)
    .join(" ")
  // The last five minutes, averaged: one minute alone is mostly zero.
  const rate = Math.round(bins.slice(-5).reduce((a, b) => a + b, 0) / 5)
  const selected = data.sessions?.find((s) => s.id === data.selectedId)
  const style = { "--sw-eng": selected?.engineColor ?? "var(--sw-claude)" } as CSSProperties
  const chips = [
    { group: "working", label: w.working, color: "var(--sw-success)", cls: "" },
    { group: "waiting-on-you", label: w.waiting, color: "var(--sw-wait)", cls: "wait" },
    { group: "attention", label: w.error, color: "var(--sw-error)", cls: "err" },
    { group: "merged", label: w.merged, color: "var(--sw-merged)", cls: "" },
  ]
  return (
    <header className="swl-topbar" {...root(mode)} style={style}>
      <Css />
      <button
        type="button"
        className="swl-fold"
        title={w.foldRail}
        aria-pressed={!data.railFolded}
        onClick={data.onToggleRail}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M6.5 2.5v11" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      <div className="swl-brand">
        <div className="swl-brand-mark" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
            <title>Rove</title>
            <path d="M2.5 5h11M2.5 8h7.5M2.5 11h9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="13" cy="8" r="1.8" fill="var(--sw-wait)" />
          </svg>
        </div>
        ROVE
        <span className="swl-brand-sub">SWIMLANE</span>
      </div>
      <div className="swl-pills">
        {chips.map((c) => {
          const n = data.counts[c.group] ?? 0
          const on = data.filter === c.group
          return (
            <button
              type="button"
              key={c.group}
              className={`swl-pill ${n > 0 ? c.cls : ""}`}
              aria-pressed={on}
              onClick={() => data.onFilter(on ? null : c.group)}
            >
              <span className="swl-dot" style={{ background: c.color }} />
              <b>{n}</b> {c.label}
            </button>
          )
        })}
      </div>
      <div className="swl-top-center">
        <div className="swl-ecg">
          <span>{w.pulse}</span>
          <svg viewBox="0 0 76 18" aria-hidden="true">
            <polyline points={points} fill="none" stroke="var(--sw-success)" strokeWidth="1.6" strokeLinejoin="round" />
            <circle cx="76" cy={16 - (bins[MINUTES - 1] / max) * 14} r="2" fill="var(--sw-success)" />
          </svg>
          <span className="swl-ecg-rate">
            {rate} {w.perMin}
          </span>
        </div>
      </div>
      <div className="swl-actions">
        <button type="button" className="swl-chip accent" onClick={data.onNewSession}>
          {w.newSession}
        </button>
        <fieldset className="swl-seg2">
          <button type="button" aria-pressed={data.mode === "dark"} onClick={() => data.onSetMode("dark")}>
            ☾ {w.dark}
          </button>
          <button type="button" aria-pressed={data.mode === "light"} onClick={() => data.onSetMode("light")}>
            ☀ {w.light}
          </button>
        </fieldset>
        <button
          type="button"
          className="swl-chip"
          title={w.settings}
          onClick={data.onOpenSettings}
          aria-label={w.settings}
        >
          ⚙
        </button>
      </div>
    </header>
  )
}
