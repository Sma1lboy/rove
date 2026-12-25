/** @jsxImportSource @opentui/react */

import { type RGBA, TextAttributes } from "@opentui/core"
import { displayWidth, padEndCells } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { Fragment, useMemo } from "react"
import { breathColor } from "../../../tui/lib/breathe"
import type { SidebarGroup } from "../../../tui/panes/sidebar/project-groups"
import { buildSidebarRowView, rowIsLoading, withSpinnerFrame } from "../../../tui/panes/sidebar/row-view"
import { type ChildMarker, buildRowsFromGroups, childMarkerOf } from "../../../tui/panes/sidebar/tree-core"
import { toneColor } from "../../../tui/panes/sidebar/view-core"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useGlyphs } from "../../lib/use-glyphs"
import { resolveRowSelectionChrome } from "../../ui/row-selection-chrome"
import { taskRowStatus, useRowStatusMap } from "../../workspace/sidebar/row-status-sync"
import { CollapseButton } from "./collapse-button"
import { useSpinnerFrame } from "./row-cards"
import { projectHeaderLabel } from "./tree-panel"
import { SHARED_MARK, WORKTREE_MARK } from "./tree-rows"

import type { CollapsedRailStyle } from "@sma1lboy/rove-client/settings/appearance.ts"
export type { CollapsedRailStyle }

export const DEFAULT_COLLAPSED_RAIL_STYLE: CollapsedRailStyle = "glyphs"

export const COLLAPSED_RAIL_STYLES: readonly CollapsedRailStyle[] = ["glyphs", "initials", "hairline"]

export const COLLAPSED_RAIL_WIDTH: Record<CollapsedRailStyle, number> = {
  hairline: 2,
  glyphs: 4,
  initials: 7,
}

export function railInitials(title: string): string {
  const words = title
    .trim()
    .split(/[\s_\-/.]+/)
    .filter(Boolean)
  const [first, second] = words
  if (first === undefined) return "··"
  const source = second === undefined ? first : `${[...first][0] ?? ""}${[...second][0] ?? ""}`
  let out = ""
  for (const ch of source) {
    if (displayWidth(out + ch) > 2) break
    out += ch
  }
  return padEndCells(out, 2)
}

interface RailRow {
  readonly task: Task
  readonly glyph: string
  readonly tone: Parameters<typeof toneColor>[1]
  readonly breath?: number
  readonly selected: boolean
  readonly depth: number
  readonly marker: ChildMarker | null
}

interface RailSection {
  readonly key: string
  readonly label: string
  readonly rows: readonly RailRow[]
}

function useRailSections(props: {
  groups: readonly SidebarGroup[]
  selectedId: string | null
}): readonly RailSection[] {
  const t = useT()
  const treeRows = useMemo(() => buildRowsFromGroups({ groups: props.groups }), [props.groups])
  const tasks = useMemo(() => treeRows.flatMap((row) => (row.kind === "worktree" ? [row.task] : [])), [treeRows])
  const statuses = useRowStatusMap()
  const spinning = tasks.some((task) => rowIsLoading(taskRowStatus(statuses, task.id)))
  const frame = useSpinnerFrame(spinning)
  const glyphs = useGlyphs()
  const sections: { key: string; label: string; rows: RailRow[] }[] = []
  for (const row of treeRows) {
    if (row.kind === "project") {
      sections.push({ key: row.id, label: projectHeaderLabel(row, t), rows: [] })
      continue
    }
    if (row.kind !== "worktree") continue
    const base = buildSidebarRowView({
      task: row.task,
      status: taskRowStatus(statuses, row.task.id),
      spinnerFrame: frame,
      subtitleBudget: 0,
      truncateBranch: (branch) => branch,
      glyphs,
    })
    const view = withSpinnerFrame(base, () => frame)
    sections[sections.length - 1]?.rows.push({
      task: row.task,
      glyph: view.stateGlyph,
      tone: view.tone,
      breath: spinning && view.loading ? frame : undefined,
      selected: row.task.id === props.selectedId,
      depth: row.depth,
      marker: childMarkerOf(row.task),
    })
  }
  return sections
}

export interface CollapsedRailProps {
  readonly style: CollapsedRailStyle
  readonly groups: readonly SidebarGroup[]
  readonly selectedId: string | null
  readonly onSelect: (taskId: string) => void
  readonly onExpand: () => void
}

function projectHeading(label: string, width: number): string {
  const first = new Intl.Segmenter().segment(label.trim()).containing(0)?.segment ?? "·"
  const initial = first.toLowerCase()
  const cells = displayWidth(initial)
  const head = cells > 0 && cells <= width ? initial : "·"
  return head + "─".repeat(width - displayWidth(head))
}

export function CollapsedRail(props: CollapsedRailProps) {
  const { theme } = useTheme()
  const sections = useRailSections(props)
  const width = COLLAPSED_RAIL_WIDTH[props.style]
  return (
    <box width={width} flexShrink={0} flexDirection="column" backgroundColor={theme.backgroundPanel} paddingTop={1}>
      {sections.map((section) => (
        <Fragment key={section.key}>
          <text fg={theme.textMuted} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
            {projectHeading(section.label, width)}
          </text>
          {section.rows.map((row) => (
            <RailRowView key={row.task.id} row={row} style={props.style} onSelect={props.onSelect} />
          ))}
        </Fragment>
      ))}
      <CollapseButton collapsed onToggle={props.onExpand} />
    </box>
  )
}

function RailRowView(props: { row: RailRow; style: CollapsedRailStyle; onSelect: (taskId: string) => void }) {
  const { theme } = useTheme()
  const { row } = props
  const fg =
    row.breath !== undefined && row.tone === "primary"
      ? breathColor(theme.primary, theme.textMuted, row.breath)
      : toneColor(theme, row.tone)
  const chrome = resolveRowSelectionChrome(theme, { cursor: row.selected })
  return (
    <box
      flexShrink={0}
      flexDirection="row"
      backgroundColor={chrome.backgroundColor}
      onMouseUp={() => props.onSelect(row.task.id)}
    >
      {props.style === "hairline" ? null : (
        <text fg={chrome.markerColor ?? fg} wrapMode="none" flexShrink={0}>
          {row.selected ? chrome.marker : " "}
        </text>
      )}
      <RailCell row={row} style={props.style} fg={fg} />
    </box>
  )
}

function RailCell(props: { row: RailRow; style: CollapsedRailStyle; fg: string | RGBA }) {
  const { theme } = useTheme()
  const { row, fg } = props
  const bold = row.selected ? TextAttributes.BOLD : undefined
  const indent = " ".repeat(Math.min(row.depth - 1, props.style === "initials" ? 2 : 1))
  const mark = row.marker ? (
    <text fg={row.marker === "shared" ? theme.info : theme.textMuted} wrapMode="none" flexShrink={0}>
      {row.marker === "shared" ? SHARED_MARK : WORKTREE_MARK}
    </text>
  ) : null
  switch (props.style) {
    case "hairline":
      return (
        <text fg={fg} wrapMode="none">
          {row.selected ? "█ " : "▎ "}
        </text>
      )
    case "glyphs":
      return (
        <box flexDirection="row" flexShrink={0}>
          <text fg={fg} attributes={bold} wrapMode="none" flexShrink={0}>
            {`${indent}${row.glyph}`}
          </text>
          {mark}
          <text wrapMode="none" flexShrink={0}>
            {" ".repeat(Math.max(0, 2 - indent.length - (mark ? 1 : 0)))}
          </text>
        </box>
      )
    default:
      return (
        <box flexDirection="row" flexShrink={0}>
          <text fg={fg} wrapMode="none" flexShrink={0}>
            {`${indent}${row.glyph}${mark ? "" : " "}`}
          </text>
          {mark}
          <text fg={row.selected ? theme.text : theme.textMuted} attributes={bold} wrapMode="none" flexShrink={0}>
            {railInitials(row.task.title ?? "")}
          </text>
        </box>
      )
  }
}
