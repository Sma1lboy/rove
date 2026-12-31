import type { MouseEvent } from "react"
import { showEngineTerminal } from "../blocks/block-terminal.ts"
import type { AppModel } from "../model.ts"
import { activeLeafOf, activeLeaves, focusLeaf } from "../split/split-actions.tsx"
import { useStore } from "../store.ts"
import { CHILD_INDENT, guideClass } from "../ui/rail/rail.ts"
import { RAIL_CURSOR } from "../ui/rail/rail.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import type { TreeGuide } from "./rail-blocks.ts"
import type { RowPlace } from "./rail-drag.ts"
import type { NavRow } from "./rail.ts"

export type PaneRow = Extract<NavRow, { kind: "pane" }>

export function openPane(model: AppModel, { task, tab, leaf }: PaneRow): void {
  model.select(task.id, tab.id)
  showEngineTerminal(task.id, tab.id)
  if (tab.split) focusLeaf(task.id, tab, tab.split, leaf)
}

export function PaneRowView(props: {
  selectedTabId: string | null
  row: PaneRow
  guides?: readonly TreeGuide[] | undefined
  cursor: boolean
  onClick: () => void
  onMenu: (e: MouseEvent) => void
  place: RowPlace
}) {
  const { row } = props
  useStore(activeLeaves)
  const active =
    props.selectedTabId === row.tab.id &&
    !!row.tab.split &&
    activeLeafOf(row.task.id, row.tab, row.tab.split) === row.leaf
  return (
    <button
      type="button"
      className={`${rowClass({ size: "pane" })} ${props.cursor ? RAIL_CURSOR : ""}`}
      aria-current={active || undefined}
      onClick={props.onClick}
      onContextMenu={props.onMenu}
      {...props.place}
    >
      <span className={CHILD_INDENT} aria-hidden="true">
        {props.guides?.map((guide, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity
          <span key={i} className={guideClass(guide)} />
        ))}
      </span>
      <span className={`${ROW_TITLE} text-(length:--fs-meta) ${active ? "text-ink" : "text-muted-foreground"}`}>
        {row.label}
      </span>
    </button>
  )
}
