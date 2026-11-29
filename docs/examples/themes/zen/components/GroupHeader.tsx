import React from "react"
import { Css } from "./zen.tsx"

interface GroupHeaderProps {
  readonly data: {
    readonly label: string
    readonly collapsed: boolean
    readonly onToggle: () => void
    readonly onNewTask?: () => void
  }
}

/** A group is a spaced-out word and a hairline; the line stops short when the group is folded. */
export default function GroupHeader({ data }: GroupHeaderProps) {
  return (
    <div className="zen-head">
      <Css />
      <button type="button" aria-expanded={!data.collapsed} onClick={data.onToggle}>
        {data.label}
      </button>
      <span className="zen-rule" style={{ opacity: data.collapsed ? 0.4 : 1 }} />
      {data.collapsed && <span>···</span>}
      {data.onNewTask && (
        <button type="button" className="zen-new" aria-label={`New session in ${data.label}`} onClick={data.onNewTask}>
          +
        </button>
      )}
    </div>
  )
}
