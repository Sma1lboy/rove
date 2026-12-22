import type { MouseEvent } from "react"
import { t } from "../i18n/index.ts"
import { openCompare } from "../shell/layout.ts"
import { CHILD_INDENT, RAIL_CURSOR, guideClass } from "../ui/rail/rail.ts"
import { CHIPS, ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import type { TreeGuide } from "./rail-blocks.ts"
import type { RowPlace } from "./rail-drag.ts"
import { mostUrgentStatus } from "./rail-glyphs.ts"
import type { NavRow } from "./rail.ts"

export type RoundRow = Extract<NavRow, { kind: "round" }>

export function RoundRowView(props: {
  row: RoundRow
  guides?: readonly TreeGuide[] | undefined
  repo?: string | undefined
  cursor: boolean
  place: RowPlace
  onClick: () => void
  onMenu?: ((e: MouseEvent) => void) | undefined
}) {
  const { row } = props
  const manual = row.tasks[0]?.groupTitle !== undefined
  return (
    <button // ui-ok: a rail row is a button in the row recipe (`rowClass`), as the pane and task rows are
      type="button"
      className={`${rowClass({ size: "pane" })} narrow:px-4 ${props.cursor ? RAIL_CURSOR : ""}`}
      title={manual ? row.title : t("compare.menu")}
      onClick={() => {
        props.onClick()
        if (!manual) openCompare(row.groupId)
      }}
      onContextMenu={props.onMenu}
      {...props.place}
    >
      {props.guides && (
        <span className={CHILD_INDENT} aria-hidden="true">
          {props.guides.map((guide, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity
            <span key={i} className={guideClass(guide)} />
          ))}
        </span>
      )}
      <span className={`${ROW_TITLE} text-(length:--fs-meta) text-muted-foreground`}>{row.title}</span>
      <span className={`${CHIPS} ml-auto items-center`}>
        {props.repo && <span className="max-w-24 truncate text-subtle">{props.repo}</span>}
        <span className="text-subtle">{row.tasks.length}</span>
        <StatusGlyph status={mostUrgentStatus(row.tasks)} />
      </span>
    </button>
  )
}
