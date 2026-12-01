import React, { useState } from "react"
import { Css, words } from "./shared.tsx"

interface Bar {
  readonly pane: "list" | "session" | "page"
  readonly title?: string
  readonly taskCount: number
  readonly selectedId?: string
  readonly unreadCount: number
  readonly mode: "dark" | "light"
  readonly onSetMode: (mode: "dark" | "light") => void
  readonly onOpenSettings: () => void
  readonly onOpenInbox: () => void
  readonly onShowList: () => void
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  readonly view: string
  readonly onShowView: (kind: string) => void
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
}
interface Props {
  readonly locale?: string
  readonly data: Bar
}

/** The phone's hairline bar, then the switcher: the list, the open session, and Rove's other views. */
export function PhoneTopBar({ data, locale }: Props) {
  const w = words(locale)
  const [more, setMore] = useState(false)
  const has = !!data.selectedId
  const onSession = data.pane === "session"
  // Rove's "terminal" view is the session pane: zen draws the conversation or the terminal there, by the header's switch.
  const garden = data.packageView === "zen"
  const session = onSession && !garden && data.view === "terminal"
  const others = data.views.filter((v) => v.kind !== "terminal")
  const other = onSession && !garden && !session ? others.find((v) => v.kind === data.view) : undefined
  return (
    <div className="zen-root zen-ptop">
      <Css />
      <header className="zen-pbar">
        <div className="zen-brand">
          <span className="zen-brand-word">rove</span>
          <span className="zen-brand-slash">/</span>
          <span className="zen-brand-zen">禅</span>
        </div>
        <div className="zen-pbar-right">
          <button type="button" className="zen-toggle" data-zen="inbox" onClick={data.onOpenInbox}>
            {w.inbox}
            {data.unreadCount > 0 && (
              <span className="zen-cnt" style={{ marginLeft: 5 }}>
                {data.unreadCount}
              </span>
            )}
          </button>
          <button type="button" className="zen-toggle" data-zen="settings" onClick={data.onOpenSettings}>
            {w.settings}
          </button>
          <button
            type="button"
            className="zen-toggle"
            data-zen="mode"
            title={w.modeHint}
            onClick={() => data.onSetMode(data.mode === "dark" ? "light" : "dark")}
          >
            {data.mode === "dark" ? w.toPaper : w.toInk}
          </button>
        </div>
      </header>
      <nav className="zen-pnav">
        <button type="button" data-zen="list" aria-pressed={data.pane === "list" && !garden} onClick={data.onShowList}>
          {w.sessionsTab} <span className="zen-cnt">{data.taskCount}</span>
        </button>
        <button
          type="button"
          data-zen="session"
          disabled={!has}
          aria-pressed={session}
          onClick={() => data.onShowView("terminal")}
        >
          {w.sessionTab}
        </button>
        <button type="button" data-zen="garden" aria-pressed={garden} onClick={() => data.onPackageView("zen")}>
          {w.garden}
        </button>
        {others.length > 0 && (
          <span className="zen-pmore">
            <button
              type="button"
              data-zen="more"
              disabled={!has}
              aria-pressed={!!other}
              aria-expanded={more}
              onClick={() => setMore((on) => !on)}
            >
              {other ? other.title : w.more} ▾
            </button>
            {more && (
              <span className="zen-pmenu" role="menu">
                {others.map((v) => (
                  <button
                    key={v.kind}
                    type="button"
                    role="menuitem"
                    data-zen={`view-${v.kind}`}
                    aria-current={v.kind === other?.kind || undefined}
                    onClick={() => {
                      setMore(false)
                      data.onShowView(v.kind)
                    }}
                  >
                    {v.title}
                  </button>
                ))}
              </span>
            )}
          </span>
        )}
      </nav>
    </div>
  )
}

/** Nothing under the panes: the switcher above already leads everywhere, and Settings is in the bar. */
export function PhoneTabs() {
  return null
}

/** Over a page (Routines, New session) its name; over a session nothing: the switcher leads back. */
export function PhoneSessionHeader({ data }: Props) {
  if (data.pane !== "page" || !data.title) return null
  return (
    <div className="zen-root zen-ppage">
      <Css />
      <h1 className="zen-h1">{data.title}</h1>
    </div>
  )
}
