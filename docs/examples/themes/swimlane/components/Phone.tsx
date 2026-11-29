import React, { type CSSProperties, type ComponentProps, useState } from "react"
import { Quotas, RailGroup, RailHeader, RailRow } from "./Rail.tsx"
import { Css, LANES, type Session, root, words } from "./shared.tsx"

interface Bar {
  readonly taskCount: number
  readonly selectedId?: string
  readonly counts: Readonly<Record<string, number>>
  readonly filter: string | null
  readonly onFilter: (group: string | null) => void
  readonly mode: "dark" | "light"
  readonly onSetMode: (mode: "dark" | "light") => void
  readonly unreadCount: number
  readonly pages: readonly {
    readonly id: string
    readonly label: string
    readonly active: boolean
    readonly onOpen: () => void
  }[]
  readonly onNewSession: () => void
  readonly onOpenSettings: () => void
  readonly onOpenInbox: () => void
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
  readonly pane: "list" | "session" | "page" | "view"
  readonly onShowList: () => void
  readonly onShowSession: () => void
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  readonly view: string
  readonly onShowView: (kind: string) => void
  readonly sessions?: readonly Session[]
  readonly usage?: ComponentProps<typeof Quotas>["usage"]
}

interface BarProps {
  readonly data: Bar
  readonly mode?: string
  readonly locale?: string
}

/** Rove's views, its pages and its dialogs, behind one button: the mockup has no room for them on a phone. */
function More({ data, w }: { data: Bar; w: ReturnType<typeof words> }) {
  const [open, setOpen] = useState(false)
  const go = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }
  const lanes = data.pane === "view"
  return (
    <>
      <button
        type="button"
        className="swl-ph-tab swl-ph-more"
        data-swl-tab="more"
        aria-expanded={open}
        aria-label={w.more}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open && (
        <>
          <button type="button" className="swl-ph-scrim" aria-label={w.more} onClick={() => setOpen(false)} />
          <div className="swl-ph-menu" role="menu">
            {data.selectedId &&
              data.views.map((v) => (
                <button
                  type="button"
                  role="menuitem"
                  key={v.kind}
                  aria-current={data.pane === "session" && !lanes && data.view === v.kind}
                  onClick={go(() => data.onShowView(v.kind))}
                >
                  {v.title}
                </button>
              ))}
            {data.selectedId && data.views.length > 0 && <hr />}
            {data.pages.map((p) => (
              <button type="button" role="menuitem" key={p.id} aria-current={p.active} onClick={go(p.onOpen)}>
                {p.label}
              </button>
            ))}
            {data.pages.length > 0 && <hr />}
            <button type="button" role="menuitem" onClick={go(data.onOpenInbox)}>
              ✉ {w.inbox}
              {data.unreadCount > 0 && <span className="swl-sbadge-inline">{data.unreadCount}</span>}
            </button>
            <button type="button" role="menuitem" onClick={go(data.onOpenSettings)}>
              ⚙ {w.settings}
            </button>
          </div>
        </>
      )}
    </>
  )
}

/** The mockup's phone head: brand, mode and New, then Sessions (n) | Terminal | Swimlane and a menu for the rest. */
export function PhoneTopBar({ data, mode, locale }: BarProps) {
  const w = words(locale)
  const selected = data.sessions?.find((s) => s.id === data.selectedId)
  const style = { "--sw-eng": selected?.engineColor ?? "var(--sw-claude)" } as CSSProperties
  const lanes = data.pane === "view"
  const has = !!data.selectedId
  return (
    <div className="swl-ph-top" {...root(mode)} style={style}>
      <Css />
      <header className="swl-topbar swl-ph-bar">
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
        <span className="swl-sspacer" />
        <button
          type="button"
          className="swl-chip swl-ph-icon"
          aria-label={data.mode === "dark" ? w.light : w.dark}
          onClick={() => data.onSetMode(data.mode === "dark" ? "light" : "dark")}
        >
          {data.mode === "dark" ? "☀" : "☾"}
        </button>
        <button type="button" className="swl-chip swl-ph-icon" aria-label={w.inbox} onClick={data.onOpenInbox}>
          ✉{data.unreadCount > 0 && <span className="swl-sbadge-inline">{data.unreadCount}</span>}
        </button>
      </header>
      <nav className="swl-ph-nav" aria-label={w.pages}>
        <button
          type="button"
          className="swl-ph-tab"
          data-swl-tab="list"
          aria-pressed={data.pane === "list"}
          onClick={data.onShowList}
        >
          {w.sessionsTab} ({data.taskCount})
        </button>
        <button
          type="button"
          className="swl-ph-tab"
          data-swl-tab="terminal"
          aria-pressed={data.pane === "session" && !lanes}
          disabled={!has}
          onClick={() => {
            data.onPackageView(null)
            data.onShowSession()
          }}
        >
          Terminal
        </button>
        <button
          type="button"
          className="swl-ph-tab"
          data-swl-tab="lanes"
          aria-pressed={lanes}
          onClick={() => data.onPackageView(LANES)}
        >
          {w.lanesTab}
        </button>
        <More data={data} w={w} />
      </nav>
    </div>
  )
}

/** Rove's back bar over an open session or page: the top bar's switcher stands in for it; a page gets a way back. */
export function PhoneSessionHeader({ data, mode, locale }: BarProps) {
  if (data.pane !== "page") return null
  const w = words(locale)
  const page = data.pages.find((p) => p.active)
  return (
    <div className="swl-ph-page" {...root(mode)}>
      <Css />
      <button type="button" className="swl-ph-back" onClick={data.onShowList}>
        ‹ {w.back}
      </button>
      {page && <span>{page.label}</span>}
    </div>
  )
}

/** The rail header at thumb size: search, New, the status filter. */
export function PhoneListHeader(props: ComponentProps<typeof RailHeader>) {
  return (
    <div className="swl-ph" {...root(props.mode)}>
      <RailHeader {...props} />
    </div>
  )
}

export function PhoneGroup(props: ComponentProps<typeof RailGroup>) {
  return (
    <div className="swl-ph" {...root(props.mode)}>
      <RailGroup {...props} />
    </div>
  )
}

export function PhoneRow(props: ComponentProps<typeof RailRow>) {
  return (
    <div className="swl-ph" {...root(props.mode)}>
      <RailRow {...props} />
    </div>
  )
}

/** Under the list, as in the mockup: one quota bar per engine. Nothing under a session. */
export function PhoneTabs({ data, mode }: BarProps) {
  if (data.pane !== "list" || !(data.usage ?? []).some((u) => u.pct !== null)) return null
  return (
    <div className="swl-rfoot swl-ph-foot" {...root(mode)}>
      <Css />
      <Quotas usage={data.usage} onOpen={data.onOpenSettings} />
    </div>
  )
}
