import React, { type CSSProperties } from "react"
import { Css, STATUS } from "./zen.tsx"

interface RowProps {
  readonly data: {
    readonly title: string
    readonly branch?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly selected: boolean
    readonly depth: number
    readonly pr?: { readonly number: number }
    readonly age?: string
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly onSelect: () => void
    readonly onMenu?: (event: unknown) => void
  }
}

/** A session as one line of type: the dot breathes while it runs, the title's weight says how much it wants you. */
export default function Row({ data }: RowProps) {
  const status = STATUS[data.statusKind] ?? STATUS.idle
  const waiting = data.statusKind === "needs-input" || data.statusKind === "attention"
  const style = {
    "--zen-engine": data.engineColor ?? "var(--accent)",
    paddingLeft: 16 + data.depth * 14,
  } as CSSProperties
  return (
    <button
      type="button"
      className="zen-row"
      data-status={data.statusKind}
      aria-current={data.selected || undefined}
      style={style}
      onClick={data.onSelect}
      onContextMenu={data.onMenu}
    >
      <Css />
      <span className="zen-dot" />
      <span
        className="zen-title"
        style={{ fontWeight: status.weight, color: data.selected || waiting ? "var(--ink)" : undefined }}
      >
        {data.title}
      </span>
      <span className="zen-state" style={{ color: status.label ? status.color : undefined }}>
        {status.label || (data.pr ? `#${data.pr.number}` : data.age)}
      </span>
      {data.selected && (
        <span className="zen-sub">
          <span className="zen-branch">{data.branch}</span>
          {data.diffStats && (
            <span>
              <span style={{ color: "var(--success)" }}>+{data.diffStats.added}</span>{" "}
              <span style={{ color: "var(--error)" }}>−{data.diffStats.removed}</span>
            </span>
          )}
          {status.label && data.age && <span style={{ marginLeft: "auto" }}>{data.age}</span>}
        </span>
      )}
      {data.selected && <span className="zen-line" />}
    </button>
  )
}
