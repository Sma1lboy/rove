import React from "react"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface HeaderProps {
  readonly data: {
    readonly query: string
    readonly onSearch: (query: string) => void
    readonly onNewSession: () => void
    readonly pages: readonly {
      readonly id: string
      readonly label: string
      readonly active: boolean
      readonly onOpen: () => void
    }[]
  }
  readonly locale: string
}

/** The top of the rail: a dashed "new session" slip, the search field, and Rove's page links in small type. */
export function RailHeader({ data, locale }: HeaderProps) {
  const w = words(locale)
  return (
    <div className="rc-root rc-rail-top">
      <Css />
      <button type="button" className="rc-new" onClick={data.onNewSession}>
        <span>+ {w("newSession")}</span>
      </button>
      <label className="rc-search">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          value={data.query}
          placeholder={w("search")}
          aria-label={w("search")}
          onChange={(e) => data.onSearch(e.currentTarget.value)}
        />
      </label>
      {data.pages.length > 0 && (
        <nav className="rc-pages">
          {data.pages.map((p) => (
            <button type="button" key={p.id} aria-current={p.active ? "page" : undefined} onClick={p.onOpen}>
              {p.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

interface FooterProps {
  readonly data: {
    readonly onOpenSettings: () => void
    readonly settingsLabel: string
    readonly sessions?: readonly { readonly statusKind: string }[]
  }
  readonly locale: string
}

/** The totals line under the rail. */
export function RailFooter({ data, locale }: FooterProps) {
  const w = words(locale)
  const all = data.sessions ?? []
  const live = all.filter((s) => s.statusKind === "running").length
  return (
    <div className="rc-root rc-rail-foot rc-tnum">
      <Css />
      <span>
        <b>{all.length}</b> {w("sessions")} · <b>{live}</b> {w("live")}
      </span>
      <button type="button" onClick={data.onOpenSettings}>
        {data.settingsLabel || w("settings")}
      </button>
    </div>
  )
}
