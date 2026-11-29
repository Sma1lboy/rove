import React from "react"
import { Css, STATUS } from "./paper.tsx"

interface LineItemProps {
  readonly data: {
    readonly title: string
    readonly branch?: string
    readonly statusKind: string
    readonly selected: boolean
    readonly depth: number
    readonly pr?: { readonly number: number }
    readonly age?: string
    readonly todos?: { readonly done: number; readonly total: number }
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly onSelect: () => void
    readonly onMenu?: (event: unknown) => void
  }
}

/** A session as a receipt line: the title is the item, its status sits where the price would. */
export default function LineItem({ data }: LineItemProps) {
  const status = STATUS[data.statusKind] ?? STATUS.idle
  const metrics = [
    data.age && ["for", data.age],
    data.diffStats && ["diff", `+${data.diffStats.added}/−${data.diffStats.removed}`],
    data.todos && ["todo", `${data.todos.done}/${data.todos.total}`],
    data.pr && ["pr", `#${data.pr.number}`],
  ].filter(Boolean) as [string, string][]
  return (
    <button
      type="button"
      className="rc-item"
      aria-current={data.selected || undefined}
      style={{ paddingLeft: 14 + data.depth * 12 }}
      onClick={data.onSelect}
      onContextMenu={data.onMenu}
    >
      <Css />
      <span className="rc-title">{data.title}</span>
      <span className="rc-price" style={{ color: status.color }}>
        <i />
        {status.label}
      </span>
      {data.branch && <span className="rc-branch">{data.branch}</span>}
      {data.selected && metrics.length > 0 && (
        <span className="rc-dots">
          {metrics.map(([key, value], i) => (
            <React.Fragment key={key}>
              {i > 0 && <span className="rc-lead" />}
              <span>
                <b>{key}</b> {value}
              </span>
            </React.Fragment>
          ))}
        </span>
      )}
    </button>
  )
}
