import { PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import type { MouseEvent } from "react"
import { t } from "../../i18n/index.ts"
import type { TreeGuide } from "../../rail/rail-blocks.ts"
import type { RowPlace } from "../../rail/rail-drag.ts"
import { CHILD_INDENT, RAIL_CURSOR, guideClass } from "../../ui/rail/rail.ts"
import { CHIPS, ROW_TITLE_RAIL, ROW_TITLE_RUNNING, rowClass } from "../../ui/rail/row.ts"
import { StatusGlyph } from "../../ui/status/status-orb.tsx"
import { ConversationFace } from "./conversation-head.tsx"
import type { ConversationRow } from "./conversations.ts"

export function ConversationRowView(props: {
  row: ConversationRow
  narrow: boolean
  selected: boolean
  cursor: boolean
  guides?: readonly TreeGuide[] | undefined
  onClick: () => void
  onMenu: (e: MouseEvent) => void
  place: RowPlace
}) {
  const { row } = props
  const status = row.tab.status
  const guides = props.guides && (
    <span className={CHILD_INDENT} aria-hidden="true">
      {props.guides.map((guide, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity
        <span key={i} className={guideClass(guide)} />
      ))}
    </span>
  )
  const face = <ConversationFace task={row.task} />
  if (props.narrow)
    return (
      <PhoneStatusRow
        lead={guides}
        mark={face}
        title={row.label}
        line2={<span className="truncate">{t("bots.conversationKind")}</span>}
        status={<StatusGlyph status={status} />}
        onClick={props.onClick}
        onContextMenu={props.onMenu}
        {...props.place}
      />
    )
  return (
    <button
      type="button"
      className={`group/row ${rowClass({ selected: props.selected, size: "rail" })} ${props.cursor ? RAIL_CURSOR : ""}`}
      aria-current={props.selected || undefined}
      data-conversation-row=""
      onClick={props.onClick}
      onContextMenu={props.onMenu}
      {...props.place}
    >
      {guides}
      {face}
      <span className={`${ROW_TITLE_RAIL} ${status?.kind === "running" ? ROW_TITLE_RUNNING : ""}`}>{row.label}</span>
      <span className={`${CHIPS} ml-auto items-center`}>
        <StatusGlyph status={status} />
      </span>
    </button>
  )
}
