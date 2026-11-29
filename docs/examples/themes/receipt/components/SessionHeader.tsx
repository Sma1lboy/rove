import React from "react"
import { EngineGlyph, setCentreView, useCentreView } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface HeaderProps {
  readonly data: {
    readonly title: string
    readonly narrow?: boolean
    readonly branch?: string
    readonly repo?: string
    readonly worktree?: string
    readonly engineId?: string
    readonly engineFamily?: string
    readonly engineColor?: string
    readonly tabs: readonly { readonly id: string; readonly label: string; readonly active: boolean }[]
    readonly onSelectTab: (tabId: string) => void
  }
  readonly locale: string
}

/** The centre's title bar: engine, title, repo and branch slips, the session's tabs, and the Terminal / log switch. */
export default function SessionHeader({ data, locale }: HeaderProps) {
  const w = words(locale)
  const view = useCentreView()
  // On a phone `phone.sessionHeader` carries the title and the switch; this keeps only a session's extra tabs.
  if (data.narrow && data.tabs.length < 2) return null
  return (
    <div className="rc-root rc-head">
      <Css />
      <div className="rc-head-title" hidden={data.narrow}>
        <EngineGlyph family={data.engineFamily} color={data.engineColor} />
        <h1>{data.title}</h1>
        {data.worktree ? (
          <span className="rc-meta">wt: {data.worktree}</span>
        ) : (
          data.repo && <span className="rc-meta">{data.repo}</span>
        )}
        {data.branch && <span className="rc-meta">{data.branch}</span>}
      </div>
      {data.tabs.length > 1 && (
        <div className="rc-seg" role="tablist" aria-label={w("tabs")}>
          {data.tabs.map((tab, i) => (
            <button
              type="button"
              role="tab"
              key={tab.id}
              aria-selected={tab.active}
              title={tab.label}
              onClick={() => data.onSelectTab(tab.id)}
            >
              {i + 1} {tab.label.length > 14 ? `${tab.label.slice(0, 13)}…` : tab.label}
            </button>
          ))}
        </div>
      )}
      <fieldset className="rc-seg" aria-label={w("viewGroup")} hidden={data.narrow}>
        <button type="button" aria-pressed={view === "terminal"} onClick={() => setCentreView("terminal")}>
          {w("terminal")}
        </button>
        <button type="button" aria-pressed={view === "log"} onClick={() => setCentreView("log")}>
          {w("structured")}
        </button>
      </fieldset>
    </div>
  )
}
