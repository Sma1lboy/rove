import { repoFolder } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import type { MouseEvent } from "react"
import { useCallback, useMemo, useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { newGroup } from "../bots/bot-group-dialog.tsx"
import { openNewBot } from "../bots/bots-dialog.tsx"
import { isBot } from "../bots/bots.ts"
import { openMainChat, withConversations } from "../bots/conversations/conversations.ts"
import { t } from "../i18n/index.ts"
import { isInboxGroup } from "../inbox/inbox-helpers.ts"
import type { useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { isNarrow } from "../shell/layout.ts"
import { openNewChannel } from "../shell/open-actions.ts"
import { tc } from "../shell/tui-copy.ts"
import { taskSplitItems } from "../split/split-actions.tsx"
import { cancelWarmTranscript, warmTranscript } from "../transcript/transcript-load.ts"
import { type MenuItem, openMenu, phoneRowMenu, startNewTask, tuckRare } from "../ui.ts"
import { keepsUnderFold } from "./rail-glyphs.ts"
import type { RailGroup } from "./rail-group.ts"
import { openTaskRow, type useRailFilters, type useRailKeys } from "./rail-keys.ts"
import { withPanes } from "./rail-panes.ts"
import { pickClick, pickRowMenu } from "./rail-pick.tsx"
import { railLatestRows, railStateRows, splitWorkspacesByState } from "./rail-states.ts"
import type { WorkspaceViews } from "./rail-views.ts"
import { BOTS_KEY, type NavRow, type RowFold, type SortMode, foldProjects, railRows } from "./rail.ts"
import { type ProjectInfo, projectMenu, taskMenu, ungroupedMenu } from "./row-actions.tsx"

export interface RowHandlers {
  readonly onClick: (e?: MouseEvent) => void
  readonly onWarm: () => void
  readonly onWarmNow: () => void
  readonly onWarmCancel: () => void
  readonly onMenu: (e: MouseEvent) => void
  readonly onToggleFold: () => void
  readonly onNewTask: () => void
}

export function railStops(all: readonly NavRow[]): NavRow[] {
  return all.filter((row) => row.kind !== "project" && row.kind !== "state" && row.kind !== "round")
}

export function buildRailModel(args: {
  shown: readonly TaskRow[]
  remoteTasks: readonly TaskRow[]
  machines: ReturnType<typeof useMachines>
  tabs: ReturnType<AppModel["tabs"]["get"]>
  byId: ReadonlyMap<string, TaskRow>
  selectedId: string | null
  openId?: string | null
  peekFolded?: boolean
  filters: Pick<ReturnType<typeof useRailFilters>, "sort" | "hand" | "collapsed" | "search">
  grouping: RailGroup
  views: WorkspaceViews
  pins: readonly string[]
  unfilteredTotal?: number
}) {
  const { shown, remoteTasks, machines, tabs, byId, selectedId, filters, grouping, views, pins, unfilteredTotal } = args
  const byState = grouping !== "project"
  const build = (query: string) => {
    const input = {
      tasks: shown,
      remote: remoteTasks,
      machines,
      sort: filters.sort,
      query,
      fold: { ...filters.hand, selectedId: selectedId ?? undefined },
      views,
    }
    if (grouping === "latest") return railLatestRows({ ...input, pins })
    if (byState) return railStateRows(input)
    const built = railRows(input)
    return { ...built, rows: splitWorkspacesByState(built.rows, views, byId) }
  }
  const built = build(filters.search.active ? filters.search.query : "")
  const { groups } = built
  const rows = filters.search.active
    ? built.rows
    : foldProjects(
        withPanes(withConversations(built.rows, tabs), tabs),
        filters.collapsed,
        args.peekFolded ? keepsUnderFold(byId, args.openId) : undefined,
      )
  const groupCounts = new Map<string, number>()
  const workspaceOf = new Map<string, string>()
  let groupId = ""
  let sectionId = ""
  for (const row of built.rows) {
    if (row.kind === "state" && row.parent !== undefined) sectionId = row.id
    else if (row.kind === "project" || row.kind === "state") {
      groupId = row.id
      sectionId = ""
    } else if (row.kind === "task") {
      workspaceOf.set(row.task.id, groupId)
      for (const id of sectionId ? [groupId, sectionId] : [groupId]) groupCounts.set(id, (groupCounts.get(id) ?? 0) + 1)
    }
  }
  const sortOf = (task: TaskRow): SortMode | null => {
    const view = views[workspaceOf.get(task.id) ?? ""]
    return view?.group === "state" ? null : (view?.sort ?? filters.sort)
  }
  const movable = groups
    .filter((group) => !group.noProject && group.machine === undefined && !group.tasks.some(isBot))
    .map((group) => group.repo)
  const projectInfo = (repo: string): ProjectInfo => {
    const at = movable.indexOf(repo)
    return {
      label: groups.find((group) => group.repo === repo)?.label ?? repoFolder(repo),
      local: at >= 0,
      top: at > 0 ? (movable[0] ?? null) : null,
      above: at > 0 ? (movable[at - 1] ?? null) : null,
      below: at >= 0 ? (movable[at + 1] ?? null) : null,
    }
  }
  const total = filters.search.active ? (unfilteredTotal ?? railStops(build("").rows).length) : 0
  return { byState, rows, groupCounts, sortOf, projectInfo, total }
}

export function useRailRowHandlers(latest: {
  rows: readonly NavRow[]
  activeTaskId: string | null
  keys: ReturnType<typeof useRailKeys>
  filters: ReturnType<typeof useRailFilters>
  model: AppModel
  projectInfo: (repo: string) => ProjectInfo
}) {
  const rowsById = useMemo(() => new Map(latest.rows.map((row) => [row.id, row])), [latest.rows])
  const latestRef = useRef({ ...latest, rowsById })
  latestRef.current = { ...latest, rowsById }

  const newBotGroup = useCallback(
    () =>
      newGroup(latestRef.current.model, [], () => {
        const { filters } = latestRef.current
        if (filters.collapsed.has(`project:${BOTS_KEY}`)) filters.toggleProject(`project:${BOTS_KEY}`)
      }),
    [],
  )

  const handlersRef = useRef(new Map<string, RowHandlers>())
  const handlersFor = (rowId: string): RowHandlers => {
    const cached = handlersRef.current.get(rowId)
    if (cached) return cached
    const next: RowHandlers = {
      onNewTask: () => {
        const row = latestRef.current.rowsById.get(rowId)
        const model = latestRef.current.model
        if (row?.id === `project:${BOTS_KEY}`) openNewBot(model)
        else if (row?.kind === "project" && isInboxGroup(model, row.repo)) openNewChannel(model)
        else if (row?.kind === "project" && !row.noProject) startNewTask(row.repo, row.machine)
      },
      onToggleFold: () => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (row?.kind === "task") cur.filters.toggleTaskFold(row.id, row.fold?.collapsed === true)
      },
      onClick: (e) => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (!row) return
        if (row.kind === "task" && e && pickClick(e, row.id, cur.rows, cur.activeTaskId)) return
        cur.keys.setCursor(row.id)
        if (row.kind === "project" || row.kind === "state") cur.filters.toggleProject(row.id)
        if (row.kind === "task" && isBot(row.task)) openMainChat(cur.model, row.task)
        else if (row.kind === "task") openTaskRow(cur.model, row.task.id)
      },
      onWarm: () => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (row?.kind === "task") warmTranscript(cur.model, row.task.id, { bot: isBot(row.task) })
      },
      onWarmNow: () => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (row?.kind === "task") warmTranscript(cur.model, row.task.id, { immediate: true, bot: isBot(row.task) })
      },
      onWarmCancel: () => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (row?.kind === "task") cancelWarmTranscript(row.task.id)
      },
      onMenu: (e) => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (!row) return
        if (row.kind === "project" && (row.machine !== undefined || row.id === `project:${BOTS_KEY}`)) return
        if (row.kind === "project" && row.noProject) {
          openMenu(e, ungroupedMenu(cur.model))
          return
        }
        if (row.kind === "project") {
          openMenu(e, projectMenu(cur.model, row.repo, cur.projectInfo(row.repo)))
          return
        }
        if (row.kind !== "task") return
        cur.keys.setCursor(row.id)
        const many = pickRowMenu(cur.model, row.id, cur.rows)
        if (many) return openMenu(e, many)
        if (isBot(row.task)) return openMenu(e, taskMenu(cur.model, row.task, null))
        const toggle = () => cur.filters.toggleTaskFold(row.id, row.fold?.collapsed === true)
        openMenu(e, sessionRowMenu(cur.model, row.task, row.fold, toggle, isNarrow()))
      },
    }
    handlersRef.current.set(rowId, next)
    return next
  }

  return { newBotGroup, handlersFor }
}

export function sessionRowMenu(
  model: AppModel,
  task: TaskRow,
  fold: RowFold | undefined,
  toggle: () => void,
  phone: boolean,
): MenuItem[] {
  const items = withSplitEntries(
    withFoldEntry(taskMenu(model, task, null), fold, toggle),
    taskSplitItems(model, task.id),
  )
  return (phone ? phoneRowMenu : tuckRare)(items, t("menu.more"))
}

function withFoldEntry(items: MenuItem[], fold: RowFold | undefined, toggle: () => void): MenuItem[] {
  if (!fold) return items
  const entry: MenuItem = {
    label: tc("tasks", fold.collapsed ? "menu.expandChildren" : "menu.collapseChildren"),
    section: "open",
    rare: true,
    phoneTop: true,
    run: toggle,
  }
  const at = items.map((item) => item.section).lastIndexOf("open")
  return [...items.slice(0, at + 1), entry, ...items.slice(at + 1)]
}

function withSplitEntries(items: MenuItem[], entries: readonly MenuItem[]): MenuItem[] {
  const at = items.map((item) => item.section).lastIndexOf("open")
  return [...items.slice(0, at + 1), ...entries.map((entry) => ({ ...entry, rare: true })), ...items.slice(at + 1)]
}
