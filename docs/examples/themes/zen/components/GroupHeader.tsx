import React from "react"
import { Css, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly label: string
    readonly count: number
    readonly collapsed: boolean
    readonly onToggle: () => void
    readonly onNewTask?: () => void
  }
}

/** A group is a tracked small-caps name, a hairline running to its count, and a "+" on hover. */
export default function GroupHeader({ data, locale, slot }: Props & { readonly slot?: string }) {
  const w = words(locale)
  return (
    <div className={slot === "phone.groupHeader" ? "zen-root zen-ws zen-pws" : "zen-root zen-ws"}>
      <Css />
      <button type="button" className="zen-ws-name" aria-expanded={!data.collapsed} onClick={data.onToggle}>
        {data.label}
      </button>
      <span className="zen-ws-line" style={{ opacity: data.collapsed ? 0.45 : 1 }} />
      <span className="zen-ws-count">
        {data.count}
        {data.collapsed ? " ···" : ""}
      </span>
      {data.onNewTask && (
        <button
          type="button"
          className="zen-ws-new"
          aria-label={`${w.newIn} ${data.label}`}
          title={`${w.newIn} ${data.label}`}
          onClick={data.onNewTask}
        >
          +
        </button>
      )}
    </div>
  )
}
