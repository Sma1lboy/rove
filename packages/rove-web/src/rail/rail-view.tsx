import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import type { MouseEvent, ReactNode } from "react"
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { groupMenu, newGroup } from "../bots/bot-group-dialog.tsx"
import { GroupRailRows, withGroupRows } from "../bots/bot-group-rows.tsx"
import { openNewBot } from "../bots/bots-dialog.tsx"
import { botNeedsCount, isBot, loadBotFace, watchNewBots } from "../bots/bots.ts"
import { UpdateChip } from "../desktop/update-view.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { isInboxGroup, leftToBot } from "../inbox/inbox-channel.tsx"
import { availableAttention } from "../inbox/inbox.ts"
import { rowCloud, useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { PageNav, PhoneBotsLink } from "../mods/pages-host.tsx"
import { LaunchRows, useLaunches } from "../new-session/launches.tsx"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { ResumeActions } from "../sessions/resume-actions.tsx"
import { SettingsRail, blurSettingsField } from "../settings/settings-rail.tsx"
import { enterWorkspace } from "../shell/layout.ts"
import { InboxDialog, openNewChannel, openSettings as openSettingsPage } from "../shell/lazy-views.tsx"
import { useStatusMarkNotice } from "../shell/status-mark-notice.ts"
import { tc } from "../shell/tui-copy.ts"
import { WelcomePane } from "../shell/welcome-view.tsx"
import { paneEdits, taskSplitItems } from "../split/split-actions.tsx"
import { useStore } from "../store.ts"
import { terminalSessionCount, useTermEngineNotice } from "../terminal/term-engine-notice.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { PhoneBarData } from "../theme-package/phone-slots.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { warmTranscript } from "../transcript/transcript-load.ts"
import {
  type MenuItem,
  dialog,
  launchFocus,
  newSession,
  openMenu,
  page,
  settingsAt,
  startNewTask,
  startNewUngrouped,
  tuckRare,
} from "../ui.ts"
import { Legend } from "../ui/legend.tsx"
import { RAIL_EMPTY, RAIL_SEARCH, railBody, railClass } from "../ui/rail.ts"
import { RefreshRoveButton } from "../ui/refresh-rove-button.tsx"
import { tpPaneCardClass } from "../ui/theme-package.ts"
import { moveMode } from "./move-mode.ts"
import { ArchiveButton } from "./rail-archive.tsx"
import { BotArrival } from "./rail-arrive.tsx"
import { treeGuides } from "./rail-blocks.ts"
import { PhoneRecent, RailGrip } from "./rail-chrome.tsx"
import { useRowDrag } from "./rail-drag.ts"
import { RailFoot } from "./rail-foot.tsx"
import { mostUrgentStatus } from "./rail-glyphs.ts"
import { railGroup } from "./rail-group.ts"
import { RailHead } from "./rail-head.tsx"
import { openTaskRow, useRailFilters, useRailKeys } from "./rail-keys.ts"
import { repoLabel } from "./rail-labels.ts"
import { peekRail, railFolded, railPeek } from "./rail-layout.ts"
import { PaneRowView, openPane } from "./rail-pane-row.tsx"
import { withPanes } from "./rail-panes.ts"
import { PhoneRailNote, PhoneRailRow } from "./rail-phone.tsx"
import { clearPick, pickClick, pickEscape, pickRowMenu, railPick, ungroupItem } from "./rail-pick.tsx"
import { railPins } from "./rail-pins.ts"
import { RoundRowView } from "./rail-round-row.tsx"
import { RailRow, type RailRowProps } from "./rail-row.tsx"
import { SearchChip } from "./rail-search.tsx"
import { railLatestRows, railStateRows, rowRepo, splitWorkspacesByState } from "./rail-states.ts"
import { inStatusBucket, useStatusFilter } from "./rail-status-filter.ts"
import { railViews } from "./rail-views.ts"
import { BOTS_KEY, type NavRow, type RowFold, type SortMode, foldProjects, railRows } from "./rail.ts"
import { type ProjectInfo, projectMenu, rowSwipe, taskMenu, ungroupedMenu } from "./row-actions.tsx"

export { openMenu } from "../ui.ts"

interface RowHandlers {
  readonly onClick: (e?: MouseEvent) => void
  readonly onWarm: () => void
  readonly onMenu: (e: MouseEvent) => void
  readonly onToggleFold: () => void
  readonly onNewTask: () => void
}

export const RailView = memo(function RailView({ model, narrow }: { model: AppModel; narrow: boolean }) {
  const locale = useLocale()
  const payload: TasksPayload | null = useStore(model.tasks)
  const remoteTasks = useStore(model.remote)
  const machines = useMachines(model)
  const tabs = useStore(model.tabs)
  const engineIcons = useEngineIcons(model)
  useStatusMarkNotice(model, payload?.tasks.length)
  useTermEngineNotice(model, terminalSessionCount(payload?.tasks))
  const selection = useStore(model.selection)
  const allTasks = payload?.tasks ?? []
  const botIds = allTasks.flatMap((task) => (isBot(task) ? [task.id] : [])).join(",")
  useEffect(() => watchNewBots(model), [model])
  useEffect(() => {
    for (const id of botIds ? botIds.split(",") : []) void loadBotFace(model, id)
  }, [model, botIds])
  const statusFilter = useStatusFilter(allTasks)
  const tasks = statusFilter.filter
    ? allTasks.filter((task) => inStatusBucket(task, statusFilter.filter ?? ""))
    : allTasks
  const unread = availableAttention(payload, tabs).filter((row) => !row.later).length
  const selectedId = selection.taskId
  const launching = useStore(launchFocus)
  const launches = useLaunches(model)
  const composing = useStore(newSession) !== null
  const activeTaskId = useStore(page) === null && launching === null && !composing ? selectedId : null
  const byId = new Map([...tasks, ...remoteTasks].map((task) => [task.id, task]))

  const filters = useRailFilters()
  const shown = filters.search.active ? tasks : tasks.filter((task) => !leftToBot(task, tabs[task.id]))
  const moving = useStore(moveMode)
  const picked = useStore(railPick).ids
  const grouping = useStore(railGroup)
  const byState = grouping !== "project"
  const views = useStore(railViews)
  const pins = useStore(railPins)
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
  const rows = filters.search.active ? built.rows : foldProjects(withPanes(built.rows, tabs), filters.collapsed)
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
  const stops = (all: readonly NavRow[]) =>
    all.filter((row) => row.kind !== "project" && row.kind !== "state" && row.kind !== "round")
  const words = (locale === "zh" ? tasksZh : tasksEn).machine
  const offline = new Set(machines.filter((m) => m.state !== "online").map((m) => m.alias))
  const movable = groups
    .filter((group) => !group.noProject && group.machine === undefined && !group.tasks.some(isBot))
    .map((group) => group.repo)
  const projectInfo = (repo: string): ProjectInfo => {
    const at = movable.indexOf(repo)
    return {
      label: repoLabel(repo),
      local: at >= 0,
      top: at > 0 ? (movable[0] ?? null) : null,
      above: at > 0 ? (movable[at - 1] ?? null) : null,
      below: at >= 0 ? (movable[at + 1] ?? null) : null,
    }
  }
  const drag = useRowDrag(model, shown, !filters.search.active, filters.sort, sortOf)
  const { place, dragging } = drag.places(rows)
  const openSettings = useCallback(() => openSettingsPage(model), [model])
  const closeSettings = useCallback(() => settingsAt.set(null), [])
  const settingsOpen = useStore(settingsAt)
  const settingsOn = settingsOpen !== null && !narrow
  const openInbox = useCallback(() => dialog.set(<InboxDialog model={model} />), [model])
  const openBotInbox = useCallback((botId: string) => dialog.set(<InboxDialog model={model} botId={botId} />), [model])
  const inbox = useMemo(() => ({ count: unread, onClick: openInbox }), [unread, openInbox])
  const keys = useRailKeys(model, rows, filters, { selectedId, onNewTask: startNewTask, onSettings: openSettings })
  const total = filters.search.active ? stops(build("").rows).length : 0
  const rail = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const savedScroll = useRef(0)
  useLayoutEffect(() => {
    if (!settingsOn && bodyRef.current) bodyRef.current.scrollTop = savedScroll.current
  }, [settingsOn])
  const folded = useStore(railFolded) && !narrow
  const peek = useStore(railPeek) && folded
  const recent = narrow ? (tasks.find((task) => task.id === selection.taskId && !task.deleting) ?? null) : null
  const Row = narrow ? PhoneRailRow : RailRow
  const pack = useActiveThemePackage()
  const paneCard = !narrow && !folded ? tpPaneCardClass(pack?.manifest.layout?.frame) : ""
  const phoneBars = useContext(PhoneBarData)
  const ownHead = !narrow && !!pack?.manifest.slots?.["rail.header"]
  const ownTop = !narrow && !!pack?.manifest.slots?.["shell.topBar"]?.component
  const rowsById = new Map(rows.map((row) => [row.id, row]))
  const latestRef = useRef({ rows, rowsById, activeTaskId, keys, filters, model, projectInfo })
  latestRef.current = { rows, rowsById, activeTaskId, keys, filters, model, projectInfo }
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
        if (row.kind === "task") openTaskRow(cur.model, row.task.id)
      },
      onWarm: () => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (row?.kind === "task") warmTranscript(cur.model, row.task.id)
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
        openMenu(
          e,
          tuckRare(
            withSplitEntries(
              withFoldEntry(taskMenu(cur.model, row.task, null), row.fold, () =>
                cur.filters.toggleTaskFold(row.id, row.fold?.collapsed === true),
              ),
              taskSplitItems(cur.model, row.task.id),
            ),
            t("menu.more"),
          ),
        )
      },
    }
    handlersRef.current.set(rowId, next)
    return next
  }

  const railRow = (row: Exclude<NavRow, { kind: "pane" | "round" }>, i: number) => (
    <Row
      key={row.id}
      row={row}
      guides={row.kind === "task" && row.depth > 1 ? treeGuides(rows, i) : undefined}
      cloud={rowCloud(row, machines, words)}
      repo={byState && row.kind === "task" && row.depth === 1 ? rowRepo(row.task) : undefined}
      tabs={row.kind === "task" ? tabs[row.task.id] : undefined}
      engineIcon={row.kind === "task" ? engineIcons.get(row.task.engine?.id ?? "") : undefined}
      selected={row.id === activeTaskId}
      cursor={row.id === keys.cursor && dragging === null}
      stale={row.machine !== undefined && offline.has(row.machine)}
      collapsed={(row.kind === "project" || row.kind === "state") && filters.collapsed.has(row.id)}
      count={groupCounts.get(row.id)}
      drag={drag.props(row)}
      swipe={
        narrow && row.kind === "task" && row.machine === undefined && !row.task.archived
          ? rowSwipe(model, row.task)
          : undefined
      }
      dragging={dragging === row.id}
      place={place(row)}
      onNewTask={
        row.kind === "project" ? (row.noProject ? startNewUngrouped : handlersFor(row.id).onNewTask) : undefined
      }
      onNewGroup={row.id === `project:${BOTS_KEY}` ? newBotGroup : undefined}
      moving={
        picked.has(row.id) || (moving && row.machine === undefined && row.kind !== "project" && row.id === keys.cursor)
      }
      prTasks={
        row.kind === "task" && row.fold?.collapsed
          ? [row.task, ...row.fold.descendantIds.flatMap((id) => byId.get(id) ?? [])]
          : undefined
      }
      rollup={
        row.kind === "task" && row.fold?.collapsed
          ? mostUrgentStatus([row.task, ...row.fold.descendantIds.flatMap((id) => byId.get(id) ?? [])])
          : undefined
      }
      asks={row.kind === "task" && isBot(row.task) ? botNeedsCount(row.task, allTasks, payload?.gates) : undefined}
      onAsks={openBotInbox}
      onToggleFold={handlersFor(row.id).onToggleFold}
      onClick={handlersFor(row.id).onClick}
      onWarm={row.kind === "task" && isBot(row.task) ? handlersFor(row.id).onWarm : undefined}
      onMenu={handlersFor(row.id).onMenu}
    />
  )
  const withGroups = (body: ReactNode[]) =>
    withGroupRows(body, rows, filters.collapsed, filters.search.active ? filters.search.query : "", (query) => (
      <GroupRailRows
        key="bot-groups"
        model={model}
        query={query}
        task={(id) => byId.get(id)}
        menu={(e, group) => openMenu(e, groupMenu(model, group))}
      />
    ))
  const archive = picked.size > 0 && <ArchiveButton model={model} picked={picked} clear={clearPick} />
  const nav = (
    <nav
      data-tp-region="rail"
      className={`${railClass(settingsOn)} ${paneCard} ${folded ? "is-folded" : ""}`}
      ref={rail}
      style={ownTop ? { paddingTop: 0 } : undefined}
      aria-label={settingsOn ? t("settings.title") : undefined}
      inert={folded && !peek}
      aria-hidden={folded && !peek}
      onMouseEnter={folded ? () => peekRail(true) : undefined}
      onMouseLeave={folded ? () => peekRail(false) : undefined}
      tabIndex={settingsOn ? undefined : 0}
      onKeyDown={settingsOn ? blurSettingsField : (e) => pickEscape(e) || keys.onKeyDown(e)}
    >
      {settingsOn ? (
        <SettingsRail section={settingsOpen.section} onClose={closeSettings} />
      ) : (
        <>
          <RailHead
            model={model}
            narrow={narrow}
            ownHead={ownHead}
            phoneBars={phoneBars}
            statusFilter={statusFilter}
            taskCount={allTasks.length + remoteTasks.length}
            unread={unread}
            query={filters.search.active ? filters.search.query : ""}
            onSearch={(query) => filters.setSearch((s) => ({ ...s, active: query !== "", query }))}
            onOpenInbox={openInbox}
          />
          {narrow && (
            <div className="-mt-1 flex items-center gap-2 px-4 pb-2 empty:hidden">
              <UpdateChip />
              <RefreshRoveButton client={model.client} />
            </div>
          )}
          <ResumeActions model={model} />
          {narrow && payload && <PhoneRailNote model={model} />}
          {narrow && payload && !rows.some((row) => row.id === `project:${BOTS_KEY}`) && <PhoneBotsLink />}
          {moving && (
            <div className={`${RAIL_SEARCH} mono`}>
              <span className="text-primary">{tc("tasks", "moveChip").trim()}</span>
              <span className="keys-only ml-1.5 text-muted-foreground">
                <Legend text={t("taskops.moveHint")} />
              </span>
            </div>
          )}
          {filters.search.active && (
            <SearchChip
              query={filters.search.query}
              count={`${stops(rows).length}/${total}`}
              onChange={(query) => filters.setSearch((s) => ({ ...s, query }))}
            />
          )}
          {!narrow && !ownHead && <PageNav model={model} />}
          {archive}
          <div
            ref={bodyRef}
            data-rail-body
            className={railBody(dragging !== null)}
            {...drag.body}
            onScroll={(e) => {
              savedScroll.current = e.currentTarget.scrollTop
            }}
            onPointerDownCapture={keys.onPress}
          >
            {payload && tasks.length + remoteTasks.length + launches.length === 0 && narrow && (
              <WelcomePane model={model} />
            )}
            {payload && tasks.length + remoteTasks.length + launches.length === 0 && !narrow && (
              <p className={RAIL_EMPTY}>{t("rail.empty")}</p>
            )}
            {narrow && <PhoneRecent model={model} task={recent} open={(id) => openTaskRow(model, id)} />}
            <LaunchRows launches={launches} narrow={narrow} />
            {withGroups(
              rows.map((row, i) =>
                row.kind === "round" ? (
                  <RoundRowView
                    key={row.id}
                    row={row}
                    guides={row.depth > 1 ? treeGuides(rows, i) : undefined}
                    repo={byState && row.depth === 1 ? rowRepo(row.tasks[0]) : undefined}
                    cursor={row.id === keys.cursor}
                    place={place(row)}
                    onClick={() => keys.setCursor(row.id)}
                    onMenu={
                      row.tasks[0]?.groupTitle === undefined
                        ? undefined
                        : (e) => openMenu(e, ungroupItem(model, row.tasks, t("menu.ungroupAll")))
                    }
                  />
                ) : row.kind === "pane" ? (
                  <PaneRowView
                    key={row.id}
                    selectedTabId={row.task.id === activeTaskId ? selection.tabId : null}
                    row={row}
                    guides={treeGuides(rows, i)}
                    cursor={row.id === keys.cursor}
                    place={place(row)}
                    onClick={() => {
                      keys.setCursor(row.id)
                      openPane(model, row)
                      enterWorkspace()
                    }}
                    onMenu={(e) => {
                      keys.setCursor(row.id)
                      openMenu(e, paneEdits(model, row.task.id, row.tab, row.leaf))
                    }}
                  />
                ) : row.kind === "task" && isBot(row.task) && row.machine === undefined ? (
                  <BotArrival key={row.id} model={model} taskId={row.task.id}>
                    {railRow(row, i)}
                  </BotArrival>
                ) : (
                  railRow(row, i)
                ),
              ),
            )}
          </div>
          <RailFoot model={model} narrow={narrow} onSettings={openSettings} inbox={inbox} />
        </>
      )}
      {!narrow && !folded && !settingsOn && <RailGrip rail={rail} />}
    </nav>
  )
  if (settingsOn && pack?.manifest.slots?.["rail.frame"]) return nav
  return (
    <ThemeSlot
      slot="rail.frame"
      data={{
        unreadCount: unread,
        taskCount: tasks.length + remoteTasks.length,
        groupBy: grouping === "state" ? "state" : "project",
        sortBy: filters.sort,
        folded,
        narrow,
      }}
      fallback={nav}
    />
  )
})

export type { RailRowProps }

function withFoldEntry(items: MenuItem[], fold: RowFold | undefined, toggle: () => void): MenuItem[] {
  if (!fold) return items
  const entry: MenuItem = {
    label: tc("tasks", fold.collapsed ? "menu.expandChildren" : "menu.collapseChildren"),
    section: "open",
    rare: true,
    run: toggle,
  }
  const at = items.map((item) => item.section).lastIndexOf("open")
  return [...items.slice(0, at + 1), entry, ...items.slice(at + 1)]
}

function withSplitEntries(items: MenuItem[], entries: readonly MenuItem[]): MenuItem[] {
  const at = items.map((item) => item.section).lastIndexOf("open")
  return [...items.slice(0, at + 1), ...entries.map((entry) => ({ ...entry, rare: true })), ...items.slice(at + 1)]
}
