import { ui } from "@rove/theme"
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
export default function RailHeader({ data, locale, slot }: Props & { readonly slot?: string }) {
  const w = words(locale)
  return (
    <div className={slot === "phone.listHeader" ? "zen-root zen-rail-top zen-plist" : "zen-root zen-rail-top"}>
      <Css />
      <div className="zen-rail-line">
        <div className="zen-search">
          <ui.SearchField value={data.query} onChange={data.onSearch} placeholder={w.search} />
          <span className="zen-kbd">/</span>
        </div>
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
