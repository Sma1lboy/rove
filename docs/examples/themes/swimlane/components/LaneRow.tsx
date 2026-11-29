import React, { type CSSProperties } from "react"
import { Css, STATE } from "./lanes.tsx"

interface LaneRowProps {
  readonly data: {
    readonly title: string
    readonly branch?: string
    readonly engineName?: string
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

/** A session as a ticket with its engine's colour down the left edge; the selected one opens its numbers. */
export default function LaneRow({ data }: LaneRowProps) {
  const state = STATE[data.statusKind] ?? STATE.idle
  const style = {
    "--sl-engine": data.engineColor ?? "var(--muted)",
    marginLeft: 6 + data.depth * 12,
    width: `calc(100% - ${12 + data.depth * 12}px)`,
  } as CSSProperties
  return (
    <button
      type="button"
      className="sl-row"
      aria-current={data.selected || undefined}
      style={style}
      onClick={data.onSelect}
      onContextMenu={data.onMenu}
    >
      <Css />
      <span className="sl-title">{data.title}</span>
      {data.statusKind !== "idle" && (
        <span className="sl-chip" style={{ color: state.color }}>
          {state.label}
        </span>
      )}
      <span className="sl-meta">
        <span>{data.branch}</span>
        {data.engineName && <span style={{ color: data.engineColor }}>{data.engineName}</span>}
      </span>
      {data.selected && (
        <span className="sl-stats">
          {data.age && <span>{data.age}</span>}
          {data.diffStats && (
            <span>
              +{data.diffStats.added} −{data.diffStats.removed}
            </span>
          )}
          {data.pr && <span>#{data.pr.number}</span>}
        </span>
      )}
    </button>
  )
}
