import React from "react"
import type { Entry } from "./Transcript.tsx"
import { EngineGlyph, FEED_VIEW, setCentreView, useCentreView } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

/** What every phone bar gets: the shell's data plus the pane it is on. */
interface Bar {
  readonly pane: "list" | "session" | "page"
  readonly onShowList: () => void
  readonly onShowSession: () => void
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  readonly view: string
  readonly onShowView: (kind: string) => void
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
  readonly selectedId?: string
  readonly selectedTitle: string
  readonly taskCount: number
  readonly unreadCount: number
  readonly mode: "dark" | "light"
  readonly onSetMode: (mode: "dark" | "light") => void
  readonly onOpenSettings: () => void
  readonly onOpenInbox: () => void
  readonly pages: readonly { readonly id: string; readonly label: string; readonly active: boolean }[]
  readonly sessions?: readonly {
    readonly id: string
    readonly statusKind: string
    readonly branch?: string
    readonly repo?: string
    readonly worktree?: string
    readonly engineFamily?: string
    readonly engineColor?: string
  }[]
  readonly transcript?: readonly Entry[]
}

interface BarProps {
  readonly data: Bar
  readonly locale: string
}

/** The phone shows the feed tab for the package's own view, and for any of Rove's views but the terminal. */
const onFeed = (d: Bar) => d.pane === "session" && (d.packageView === FEED_VIEW || d.view !== "terminal")

const ORDER = ["diff", "files", "quota"]
const rank = (kind: string) => (ORDER.includes(kind) ? ORDER.indexOf(kind) : ORDER.length)

/** Over both panes: the register's brand, the inbox, settings and paper / charcoal. */
export function PhoneTopBar({ data, locale }: BarProps) {
  const w = words(locale)
  return (
    <header className="rc-root rc-top rc-ptop">
      <Css />
      <div className="rc-brand">
        <span className="rc-brand-mark" aria-hidden="true">
          R
        </span>
        <span className="rc-brand-name">ROVE</span>
      </div>
      <div className="rc-controls">
        <button type="button" className="rc-ctrl" aria-label={w("inbox")} onClick={data.onOpenInbox}>
          ✉{data.unreadCount > 0 && <span className="rc-cnt rc-tnum">{data.unreadCount}</span>}
        </button>
        <button type="button" className="rc-ctrl" aria-label={w("settings")} onClick={data.onOpenSettings}>
          ⚙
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

/**
 * Over the open session: its title slip and the Terminal / log switch, as the mockup's centre; on the feed, the
 * feed's own tabs, where Rove's other views (Chat, Files, Diff…) live; on a page, the way back to the list.
 */
export function PhoneSessionHeader({ data, locale }: BarProps) {
  const w = words(locale)
  const centre = useCentreView()
  if (data.pane === "page")
    return (
      <div className="rc-root rc-head rc-phead">
        <Css />
        <button type="button" className="rc-back" onClick={data.onShowList}>
          ‹ {w("ticketList")}
        </button>
      </div>
    )
  if (onFeed(data)) {
    const count = (data.transcript ?? []).reduce((n, e) => n + e.tools.length, 0)
    const own = data.packageView === FEED_VIEW
    return (
      <div className="rc-root rc-tabs rc-ptabs" role="tablist">
        <Css />
        <button
          type="button"
          role="tab"
          className="rc-tab"
          aria-selected={own}
          onClick={() => data.onPackageView(FEED_VIEW)}
        >
          {w("feed")} <em className="rc-tnum">{count}</em>
        </button>
        {[...data.views]
          .filter((v) => v.kind !== "terminal")
          // The mockup's order: Diff, Files, Context first; Rove's other views after.
          .sort((a, b) => rank(a.kind) - rank(b.kind))
          .map((v) => (
            <button
              type="button"
              role="tab"
              key={v.kind}
              className="rc-tab"
              aria-selected={!own && data.view === v.kind}
              onClick={() => data.onShowView(v.kind)}
            >
              {v.title}
            </button>
          ))}
      </div>
    )
  }
  const s = data.sessions?.find((x) => x.id === data.selectedId)
  return (
    <div className="rc-root rc-head rc-phead">
      <Css />
      <div className="rc-head-title">
        <EngineGlyph family={s?.engineFamily} color={s?.engineColor} />
        <h1>{data.selectedTitle}</h1>
        {(s?.worktree || s?.repo) && <span className="rc-meta">{s.worktree ? `wt: ${s.worktree}` : s.repo}</span>}
      </div>
      <fieldset className="rc-seg" aria-label={w("viewGroup")}>
        <button type="button" aria-pressed={centre === "terminal"} onClick={() => setCentreView("terminal")}>
          {w("terminal")}
        </button>
        <button type="button" aria-pressed={centre === "log"} onClick={() => setCentreView("log")}>
          {w("structured")}
        </button>
      </fieldset>
    </div>
  )
}

/** The mockup's bottom switcher: ticket list, terminal, receipt feed; on the list, its totals line above it. */
export function PhoneTabs({ data, locale }: BarProps) {
  const w = words(locale)
  const all = data.sessions ?? []
  const live = all.filter((s) => s.statusKind === "running").length
  const feed = onFeed(data)
  const open = !!data.selectedId
  const terminal = () =>
    data.packageView || data.view !== "terminal" ? data.onShowView("terminal") : data.onShowSession()
  return (
    <nav className="rc-root rc-pnav-wrap">
      <Css />
      {data.pane === "list" && (
        <div className="rc-rail-foot rc-tnum">
          <span>
            <b>{all.length || data.taskCount}</b> {w("sessions")} · <b>{live}</b> {w("live")}
          </span>
        </div>
      )}
      <div className="rc-pnav">
        <button type="button" data-rc-tab="list" aria-pressed={data.pane === "list"} onClick={data.onShowList}>
          {w("ticketList")} <span className="rc-tnum">({data.taskCount})</span>
        </button>
        <button
          type="button"
          data-rc-tab="terminal"
          aria-pressed={data.pane === "session" && !feed}
          disabled={!open}
          onClick={terminal}
        >
          {w("terminalTab")}
        </button>
        <button
          type="button"
          data-rc-tab="feed"
          aria-pressed={feed}
          disabled={!open}
          onClick={() => data.onPackageView(FEED_VIEW)}
        >
          {w("feed")}
        </button>
      </div>
    </nav>
  )
}

export default PhoneTopBar
