/** @jsxImportSource @opentui/react */

import type { ScrollBoxRenderable } from "@opentui/core"
import type { RowTokenMap, TaskEngineState, TaskJobState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { treeGuides } from "@sma1lboy/rove-core/lib/pure/display/tree-guides.ts"
import { Fragment, memo, useMemo } from "react"
import { SCRATCH_SECTION_ID, type TreeRow } from "../../../tui/panes/sidebar/tree-core"
import { sidebarEmptyStateKey } from "../../../tui/panes/sidebar/view-core"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { SectionHeader } from "./chrome"
import { RowGap, type TreeRowShared, rowMarks } from "./tree-row-shell"
import { RecentJumpRow, WorktreeTreeRow, rowActivity } from "./tree-rows"

export function projectHeaderLabel(row: Extract<TreeRow, { kind: "project" }>, t: ReturnType<typeof useT>): string {
  if (row.id === SCRATCH_SECTION_ID) return t("tasks.header.scratch")
  if (row.connector === "weixin" || row.connector === "lark" || row.connector === "inbox" || row.connector === "bot")
    return t(`tasks.header.connector.${row.connector}`)
  return row.label
}

type ProjectRow = Extract<TreeRow, { kind: "project" }>

const ProjectHeaderRow = memo(function ProjectHeaderRow(props: {
  readonly row: ProjectRow
  readonly topPad: boolean
  readonly moving: boolean
  readonly collapsed: boolean | undefined
  readonly width: number | undefined
  readonly onToggleProject?: (id: string) => void
  readonly onAddTask?: (repo: string) => void
  readonly onProjectContextMenu?: (projectId: string, x: number, y: number) => void
}) {
  const t = useT()
  const { row, onToggleProject, onAddTask, onProjectContextMenu } = props
  const bots = row.connector === "bot"
  return (
    <SectionHeader
      label={projectHeaderLabel(row, t)}
      suffix={props.moving ? t("tasks.moveChip") : undefined}
      collapsed={props.collapsed}
      onPress={() => onToggleProject?.(row.id)}
      onAdd={
        onAddTask && row.id !== SCRATCH_SECTION_ID && row.machineId === "local" && !bots
          ? () => onAddTask(row.repo)
          : undefined
      }
      topPad={props.topPad}
      depth={row.depth}
      width={props.width}
      onContextMenu={onProjectContextMenu && !bots ? (x, y) => onProjectContextMenu(row.id, x, y) : undefined}
    />
  )
})

export function SidebarTreeBody(props: {
  readonly rows: readonly TreeRow[]
  readonly flatIndexOf: ReadonlyMap<string, number>
  readonly searching: boolean
  readonly shared: TreeRowShared
  readonly cursorIndex: number
  readonly activeRowId: string | null
  readonly movingRowId: string | null
  readonly engineTabState?: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>
  readonly engineLifecycle?: ReadonlyMap<string, { readonly subagents: number }>
  readonly taskJobs?: ReadonlyMap<string, TaskJobState>
  readonly rowTokens?: RowTokenMap
  readonly collapsedProjects?: ReadonlySet<string>
  readonly onToggleProject?: (id: string) => void
  readonly onAddTask?: (repo: string) => void
  readonly onProjectContextMenu?: (projectId: string, x: number, y: number) => void
  readonly movingProjectId?: string | null
  readonly setScrollRef: (renderable: ScrollBoxRenderable | null) => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const guides = useMemo(
    () => props.rows.map((_, i) => treeGuides(props.rows.length, (index) => props.rows[index]?.depth ?? 0, i)),
    [props.rows],
  )
  const marksOf = (rowId: string, flatIndex: number) =>
    rowMarks(flatIndex === props.cursorIndex, rowId === props.activeRowId, rowId === props.movingRowId)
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
            return (
              <ProjectHeaderRow
                key={row.id}
                row={row}
                topPad={i > 0}
                moving={props.movingProjectId === row.id}
                collapsed={props.onToggleProject ? props.collapsedProjects?.has(row.id) === true : undefined}
                width={props.shared.width}
                onToggleProject={props.onToggleProject}
                onAddTask={props.onAddTask}
                onProjectContextMenu={props.onProjectContextMenu}
              />
            )
          }
          const gap = props.shared.twoLine === true && i > 0 && props.rows[i - 1]?.kind !== "project"
          const flatIndex = props.flatIndexOf.get(row.id) ?? -1
          if (row.kind === "recent") {
            return (
              <RecentJumpRow
                key={row.id}
                rowId={row.id}
                flatIndex={flatIndex}
                task={row.task}
                shared={props.shared}
                marks={marksOf(row.id, flatIndex)}
              />
            )
          }
          const task = row.task
          const activity = rowActivity(task, props.engineTabState)
          return (
            <Fragment key={row.id}>
              {gap ? <RowGap guides={guides[i]} /> : null}
              <WorktreeTreeRow
                rowId={row.id}
                flatIndex={flatIndex}
                task={task}
                depth={row.depth}
                guides={guides[i]}
                level={row.level}
                fold={row.fold}
                remote={row.remote}
                shared={props.shared}
                marks={marksOf(row.id, flatIndex)}
                lifecycle={props.engineLifecycle?.get(task.id)}
                completionAt={activity.completionAt}
                activityAt={props.shared.twoLine ? activity.at : undefined}
                jobProgress={props.taskJobs?.get(task.id)?.progress}
                tokens={props.rowTokens?.get(task.id)}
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
