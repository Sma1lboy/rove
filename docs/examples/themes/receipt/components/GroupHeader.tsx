import React from "react"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface GroupProps {
  readonly data: {
    readonly label: string
    readonly repo?: string
    readonly count: number
    readonly collapsed: boolean
    readonly onToggle: () => void
    readonly onNewTask?: () => void
  }
  readonly locale: string
}

/** A workspace header: chevron, name, where it lives, how many tickets. */
export default function GroupHeader({ data, locale }: GroupProps) {
  const w = words(locale)
  const path = data.repo && data.repo.toLowerCase() !== data.label.toLowerCase() ? data.repo : ""
  return (
    <div className="rc-root rc-ws">
      <Css />
      <button type="button" aria-expanded={!data.collapsed} onClick={data.onToggle}>
        <span className={`rc-ws-chev ${data.collapsed ? "is-closed" : ""}`}>▾</span>
        <span>{data.label}</span>
        {path && <span className="rc-ws-path">{path}</span>}
      </button>
      {data.onNewTask && (
        <button type="button" className="rc-ws-add" aria-label={w("newIn")} title={w("newIn")} onClick={data.onNewTask}>
          +
        </button>
      )}
      {data.count > 0 && <span className="rc-ws-count rc-tnum">{data.count}</span>}
    </div>
  )
}
