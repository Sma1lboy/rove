import React from "react"
import { Css } from "./paper.tsx"

interface GroupHeaderProps {
  readonly data: {
    readonly label: string
    readonly collapsed: boolean
    readonly onToggle: () => void
    readonly onNewTask?: () => void
  }
}

export default function GroupHeader({ data }: GroupHeaderProps) {
  return (
    <div className="rc-head">
      <Css />
      <button type="button" aria-expanded={!data.collapsed} onClick={data.onToggle} style={{ flex: 1 }}>
        {data.collapsed ? "▸" : "▾"} {data.label}
      </button>
      {data.onNewTask && (
        <button type="button" aria-label={`New session in ${data.label}`} onClick={data.onNewTask}>
          +
        </button>
      )}
    </div>
  )
}
