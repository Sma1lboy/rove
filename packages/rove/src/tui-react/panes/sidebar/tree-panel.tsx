/** @jsxImportSource @opentui/react */

import type { ScrollBoxRenderable } from "@opentui/core"
import { treeGuides } from "@sma1lboy/rove-core/lib/tree-guides.ts"
import { Fragment } from "react"
import { SCRATCH_SECTION_ID, type TreeRow } from "../../../tui/panes/sidebar/tree-core"
import { sidebarEmptyStateKey } from "../../../tui/panes/sidebar/view-core"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { SectionHeader } from "./chrome"
import { RowGap, type TreeRowShared } from "./tree-row-shell"
import { RecentJumpRow, WorktreeTreeRow } from "./tree-rows"

export function projectHeaderLabel(row: Extract<TreeRow, { kind: "project" }>, t: ReturnType<typeof useT>): string {
  if (row.id === SCRATCH_SECTION_ID) return t("tasks.header.scratch")
  if (row.connector === "weixin" || row.connector === "lark" || row.connector === "inbox")
    return t(`tasks.header.connector.${row.connector}`)
  return row.label
}

export function SidebarTreeBody(props: {
  readonly rows: readonly TreeRow[]
  readonly flatIndexOf: ReadonlyMap<string, number>
  readonly searching: boolean
  readonly shared: TreeRowShared
  readonly collapsedProjects?: ReadonlySet<string>
  readonly onToggleProject?: (id: string) => void
  readonly onAddTask?: (repo: string) => void
  readonly onProjectContextMenu?: (projectId: string, x: number, y: number) => void
  readonly movingProjectId?: string | null
  readonly setScrollRef: (renderable: ScrollBoxRenderable | null) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <scrollbox
      ref={props.setScrollRef}
      flexGrow={1}
      minHeight={0}
      stickyScroll={false}
      verticalScrollbarOptions={{ visible: false }}
    >
      <box flexShrink={0} gap={0}>
        {props.rows.map((row, i) => {
          if (row.kind === "project") {
            const isScratch = row.id === SCRATCH_SECTION_ID
            return (
              <SectionHeader
                key={row.id}
                label={projectHeaderLabel(row, t)}
                suffix={props.movingProjectId === row.id ? t("tasks.moveChip") : undefined}
                collapsed={props.onToggleProject ? props.collapsedProjects?.has(row.id) === true : undefined}
                onPress={() => props.onToggleProject?.(row.id)}
                onAdd={
                  props.onAddTask && !isScratch && row.machineId === "local"
                    ? () => props.onAddTask?.(row.repo)
                    : undefined
                }
                topPad={i > 0}
                depth={row.depth}
                width={props.shared.width}
                onContextMenu={
                  props.onProjectContextMenu ? (x, y) => props.onProjectContextMenu?.(row.id, x, y) : undefined
                }
              />
            )
          }
          const gap = props.shared.twoLine === true && i > 0 && props.rows[i - 1]?.kind !== "project"
          if (row.kind === "recent") {
            return (
              <RecentJumpRow
                key={row.id}
                rowId={row.id}
                flatIndex={props.flatIndexOf.get(row.id) ?? -1}
                task={row.task}
                shared={props.shared}
              />
            )
          }
          const guides = treeGuides(props.rows.length, (index) => props.rows[index]?.depth ?? 0, i)
          return (
            <Fragment key={row.id}>
              {gap ? <RowGap guides={guides} /> : null}
              <WorktreeTreeRow
                rowId={row.id}
                flatIndex={props.flatIndexOf.get(row.id) ?? -1}
                task={row.task}
                depth={row.depth}
                guides={guides}
                level={row.level}
                fold={row.fold}
                remote={row.remote}
                shared={props.shared}
              />
            </Fragment>
          )
        })}
        {props.rows.length === 0 ? (
          <box paddingTop={1} paddingLeft={1}>
            <text fg={theme.textMuted}>
              {t(sidebarEmptyStateKey({ searching: props.searching, projectFilter: false }))}
            </text>
          </box>
        ) : null}
      </box>
    </scrollbox>
  )
}
