import React from "react"
import { Css, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly query: string
    readonly onSearch: (query: string) => void
    readonly onNewSession: () => void
    readonly onOpenInbox: () => void
    readonly unreadCount: number
    readonly pages: readonly { id: string; label: string; active: boolean; onOpen: () => void }[]
  }
}

/** A search line and "+ new" on one hairline; Rove's page links as small mono words under it. */
export default function RailHeader({ data, locale }: Props) {
  const w = words(locale)
  return (
    <div className="zen-root zen-rail-top">
      <Css />
      <div className="zen-rail-line">
        <label className="zen-search">
          <input
            type="text"
            value={data.query}
            placeholder={w.search}
            aria-label={w.search}
            onChange={(e) => data.onSearch(e.target.value)}
          />
          <span className="zen-kbd">/</span>
        </label>
        <button type="button" className="zen-new" onClick={data.onNewSession}>
          {w.new}
        </button>
      </div>
      <nav className="zen-pages">
        <button type="button" className="zen-page" onClick={data.onOpenInbox}>
          {w.inbox}
          {data.unreadCount > 0 ? ` ${data.unreadCount}` : ""}
        </button>
        {data.pages.map((p) => (
          <button
            key={p.id}
            type="button"
            className="zen-page"
            aria-current={p.active ? "page" : undefined}
            onClick={p.onOpen}
          >
            {p.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
