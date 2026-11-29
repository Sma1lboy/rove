import React from "react"
import { EngineGlyph, elapsed, fmtK, status } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface RowProps {
  readonly data: {
    readonly id: string
    readonly title: string
    readonly branch?: string
    readonly repo?: string
    readonly worktree?: string
    readonly engineId?: string
    readonly engineFamily?: string
    readonly engineName?: string
    readonly engineColor?: string
    readonly model?: string
    readonly statusKind: string
    readonly selected: boolean
    readonly depth: number
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly onSelect: () => void
    readonly onMenu?: (event: unknown) => void
    readonly sessions?: readonly { readonly id: string; readonly createdAt?: number }[]
    readonly context?: { readonly used: number } | null
    readonly decisions?: readonly { readonly sessionId: string }[]
  }
  readonly locale: string
}

/** A session as a receipt line item; the selected one unfolds a stub with its running totals. */
export default function Row({ data, locale }: RowProps) {
  const w = words(locale)
  const st = status(data.statusKind, locale)
  const created = data.selected ? data.sessions?.find((s) => s.id === data.id)?.createdAt : undefined
  const cells: [string, string][] = []
  if (created) cells.push([w("elapsed"), elapsed(Date.now() - created)])
  if (data.selected && data.context?.used) cells.push([w("tokens"), fmtK(data.context.used)])
  if (data.diffStats && data.diffStats.added + data.diffStats.removed > 0)
    cells.push([w("changed"), `+${data.diffStats.added}/-${data.diffStats.removed}`])
  const foot = [data.worktree ? `wt: ${data.worktree}` : data.repo, data.model].filter(Boolean).join(" · ")
  return (
    <button
      type="button"
      className="rc-root rc-row"
      aria-current={data.selected}
      style={{ paddingLeft: data.depth * 12 }}
      onClick={data.onSelect}
      onContextMenu={data.onMenu}
    >
      <Css />
      <span className="rc-row-main">
        <EngineGlyph family={data.engineFamily} color={data.engineColor} />
        <span className="rc-row-info">
          <span className="rc-row-title">{data.title}</span>
          <span className="rc-row-sub">{data.branch || data.repo || data.engineName || ""}</span>
        </span>
        {data.decisions?.some((d) => d.sessionId === data.id) && <span className="rc-ask">{w("toStamp")}</span>}
        <span className={`rc-chip ${st.cls}`}>
          <i />
          {st.label}
        </span>
      </span>
      {data.selected && (cells.length > 0 || foot) && (
        <span className="rc-stub rc-tnum">
          {cells.length > 0 && (
            <span className="rc-stub-metrics">
              {cells.map(([k, v]) => (
                <span className="rc-stub-cell" key={k}>
                  <small>{k}</small>
                  <b>{v}</b>
                </span>
              ))}
            </span>
          )}
          {foot && <span className="rc-stub-foot">{foot}</span>}
        </span>
      )}
    </button>
  )
}
