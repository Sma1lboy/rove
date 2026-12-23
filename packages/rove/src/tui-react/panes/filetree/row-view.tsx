/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { memo } from "react"
import { type StatWidths, statCell, statusToken } from "../../../tui/panes/filetree/pane-core"
import { type Row, truncatePathTail } from "../../../tui/panes/filetree/rows"
import { useDiffInks } from "../../context/diff-inks"
import { useTheme } from "../../context/theme"
import { resolveRowSelectionChrome } from "../../ui/row-selection-chrome"
import { useHoverFill } from "../../ui/use-hover-fill"

export type FileTreeRowProps = {
  row: Row
  index: number
  cursor: boolean
  statWidths: StatWidths
  pathBudget: number
  onActivate: (row: Row, index: number) => void
}

export const FileTreeRowView = memo(function FileTreeRowView(props: FileTreeRowProps) {
  const { theme } = useTheme()
  const inks = useDiffInks()
  const selection = resolveRowSelectionChrome(theme, { cursor: props.cursor })
  const bar = (
    <text fg={selection.markerColor} wrapMode="none">
      {selection.marker}
    </text>
  )
  const hover = useHoverFill()
  const rowBg = !props.cursor && hover.hovered ? (hover.fill ?? theme.backgroundElement) : selection.backgroundColor
  const row = props.row
  if (row.kind === "dir") {
    const indent = "  ".repeat(row.depth)
    return (
      <box
        flexDirection="row"
        gap={0}
        backgroundColor={rowBg}
        {...hover.handlers}
        onMouseUp={() => props.onActivate(props.row, props.index)}
      >
        {bar}
        <box flexGrow={1} paddingRight={1}>
          <text fg={theme.textMuted} attributes={TextAttributes.BOLD} wrapMode="none" truncate>
            {`${indent}${row.expanded ? "▾" : "▸"} ${row.name}/`}
          </text>
        </box>
      </box>
    )
  }
  if (row.kind === "file") {
    const indent = "  ".repeat(row.depth)
    const label = row.name === row.path ? truncatePathTail(row.name, props.pathBudget - 2) : row.name
    return (
      <box
        flexDirection="row"
        gap={0}
        backgroundColor={rowBg}
        {...hover.handlers}
        onMouseUp={() => props.onActivate(props.row, props.index)}
      >
        {bar}
        <box flexDirection="row" flexGrow={1} paddingRight={1}>
          <text fg={theme.info} wrapMode="none" flexShrink={0}>
            {`${indent}${row.textMatch ? "≡ " : "  "}`}
          </text>
          <text fg={theme.text} wrapMode="none" truncate flexShrink={1}>
            {label}
          </text>
        </box>
      </box>
    )
  }
  const isUntrackedDir = row.fileCount !== undefined
  const marker = isUntrackedDir ? (row.expanded ? "▾ " : "▸ ") : ""
  const countSuffix = isUntrackedDir ? ` (${row.fileCount})` : ""
  const indent = row.depth != null ? "  ".repeat(row.depth) : row.child ? "  " : ""
  const label = row.name ?? row.path
  const pathBudget = props.pathBudget - displayWidth(marker) - displayWidth(countSuffix) - displayWidth(indent)
  const tone = statusToken(row.status)
  const statusColor =
    tone === "added"
      ? inks.added
      : tone === "warning"
        ? theme.warning
        : tone === "removed"
          ? inks.removed
          : tone === "info"
            ? theme.info
            : theme.textMuted
  return (
    <box
      flexDirection="row"
      gap={0}
      backgroundColor={rowBg}
      {...hover.handlers}
      onMouseUp={() => props.onActivate(props.row, props.index)}
    >
      {bar}
      <box flexDirection="row" flexGrow={1} gap={1} paddingRight={1}>
        <text fg={statusColor} wrapMode="none">
          {row.status}
        </text>
        <text fg={isUntrackedDir ? theme.textMuted : theme.text} wrapMode="none" flexGrow={1}>
          {`${indent}${marker}${truncatePathTail(label, pathBudget)}${countSuffix}`}
        </text>
        {props.statWidths.added > 0 ? (
          <text fg={inks.added} wrapMode="none">
            {statCell(row.added, props.statWidths.added, "+")}
          </text>
        ) : null}
        {props.statWidths.deleted > 0 ? (
          <text fg={inks.removed} wrapMode="none">
            {statCell(row.deleted, props.statWidths.deleted, "-")}
          </text>
        ) : null}
      </box>
    </box>
  )
})
