import React from "react"
import { GROUPS, clock, receiptLine } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface TopBarProps {
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly taskCount: number
    readonly railFolded: boolean
    readonly onToggleRail: () => void
    readonly mode: "dark" | "light"
    readonly onSetMode: (mode: "dark" | "light") => void
    readonly onOpenSettings: () => void
    readonly onOpenInbox: () => void
    readonly activity?: readonly {
      readonly sessionId: string
      readonly kind: string
      readonly at: number
      readonly detail: string
      readonly summary?: string
    }[]
    readonly sessions?: readonly { readonly id: string; readonly title: string; readonly statusKind: string }[]
  }
  readonly locale: string
}

/** The register's top bar: brand, status filter with real counts, the latest tool event, paper / charcoal. */
export default function TopBar({ data, locale }: TopBarProps) {
  const w = words(locale)
  const total = Object.values(data.counts).reduce((a, b) => a + b, 0) || data.taskCount
  const last = [...(data.activity ?? [])].reverse().find((e) => e.kind === "tool" || e.kind === "tool-failed")
  const who = last && data.sessions?.find((s) => s.id === last.sessionId)
  const line =
    last && receiptLine({ name: last.detail, summary: last.summary ?? "", failed: last.kind === "tool-failed" })
  const live = who?.statusKind === "running"
  return (
    <header className="rc-root rc-top">
      <Css />
      <button type="button" className="rc-fold" title={w("fold")} aria-label={w("fold")} onClick={data.onToggleRail}>
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          aria-hidden="true"
        >
          <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
          <path d={data.railFolded ? "M5.5 2.5v11" : "M5.5 2.5v11M3 6h1M3 8h1"} />
        </svg>
      </button>
      <div className="rc-brand">
        <span className="rc-brand-mark" aria-hidden="true">
          R
        </span>
        <span className="rc-brand-name">ROVE</span>
        <span className="rc-brand-tag">{w("tag")}</span>
      </div>
      <fieldset className="rc-pills" aria-label={w("filterGroup")}>
        <button
          type="button"
          className="rc-pill rc-tnum"
          aria-pressed={data.filter === null}
          onClick={() => data.onFilter(null)}
        >
          <span>{w("all")}</span>
          <b>{total}</b>
        </button>
        {[...GROUPS, ...((data.counts.landing ?? 0) > 0 ? ([{ id: "landing", dot: "wait" }] as const) : [])].map(
          (g) => (
            <button
              type="button"
              key={g.id}
              className="rc-pill rc-tnum"
              aria-pressed={data.filter === g.id}
              onClick={() => data.onFilter(data.filter === g.id ? null : g.id)}
            >
              <span className={`rc-dot ${g.dot}`} />
              <span>{w(g.id)}</span>
              <b>{data.counts[g.id] ?? 0}</b>
            </button>
          ),
        )}
      </fieldset>
      <div className="rc-ticker rc-tnum" aria-live="polite">
        <span className={`rc-ticker-dot ${live ? "on" : ""} ${last?.kind === "tool-failed" ? "fail" : ""}`} />
        <span className="rc-ticker-text">
          {last && line ? (
            <>
              <b>{clock(last.at)}</b> {who?.title ?? ""} · {line.verb} {line.desc}
              {line.val !== "OK" ? ` (${line.val})` : ""}
            </>
          ) : (
            w("noTicker")
          )}
        </span>
      </div>
      <div className="rc-controls">
        <button type="button" className="rc-ctrl" onClick={data.onOpenInbox}>
          {w("inbox")}
        </button>
        <button type="button" className="rc-ctrl" onClick={data.onOpenSettings}>
          {w("settings")}
        </button>
        <fieldset className="rc-switch" aria-label={w("modeGroup")}>
          <button type="button" aria-pressed={data.mode === "light"} onClick={() => data.onSetMode("light")}>
            ☀ {w("paper")}
          </button>
          <button type="button" aria-pressed={data.mode === "dark"} onClick={() => data.onSetMode("dark")}>
            ☾ {w("charcoal")}
          </button>
        </fieldset>
      </div>
    </header>
  )
}
