import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import type { MouseEvent, ReactNode } from "react"
import { memo, useCallback, useContext, useMemo, useRef } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { useEngineIcons } from "./engine-icons.ts"
import { t, useLocale } from "./i18n/index.ts"
import { LaunchRows, useLaunches } from "./launches.tsx"
import { enterWorkspace, openConnectors } from "./layout.ts"
import { InboxDialog, openSettings as openSettingsPage } from "./lazy-views.tsx"
import { rowCloud, useMachines } from "./machines-view.tsx"
import type { AppModel } from "./model.ts"
import { moveMode } from "./move-mode.ts"
import { PageNav, usePageNav } from "./pages-host.tsx"
import { ShortcutBadge } from "./prefix-guide.tsx"
import { treeGuides } from "./rail-blocks.ts"
import { RailGrip, RecentRow } from "./rail-chrome.tsx"
import { useRowDrag } from "./rail-drag.ts"
import { RailFoot } from "./rail-foot.tsx"
import { mostUrgentStatus } from "./rail-glyphs.ts"
import { railGroup } from "./rail-group.ts"
import { openTaskRow, useRailFilters, useRailKeys } from "./rail-keys.ts"
import { repoLabel } from "./rail-labels.ts"
import { peekRail, railFolded, railPeek } from "./rail-layout.ts"
import { PaneRowView, openPane } from "./rail-pane-row.tsx"
import { withPanes } from "./rail-panes.ts"
import { PhoneComputer, PhoneExtensions, PhoneRailNote, PhoneRailRow, PhoneRoutines } from "./rail-phone.tsx"
import { pickClick, pickEscape, pickRowMenu, railPick } from "./rail-pick.tsx"
import { RoundRowView } from "./rail-round-row.tsx"
import { RailRow, type RailRowProps } from "./rail-row.tsx"
import { SearchChip } from "./rail-search.tsx"
import { railLatestRows, railStateRows, rowRepo, splitWorkspacesByState } from "./rail-states.ts"
import { inStatusBucket, useStatusFilter } from "./rail-status-filter.ts"
import { railViews } from "./rail-views.ts"
import { type NavRow, type RowFold, type SortMode, foldProjects, railRows } from "./rail.ts"
import { type ProjectInfo, projectMenu, rowSwipe, taskMenu, ungroupedMenu } from "./row-actions.tsx"
import { paneEdits, taskSplitItems } from "./split-actions.tsx"
import { useStatusMarkNotice } from "./status-mark-notice.ts"
import { useStore } from "./store.ts"
import { ThemeSlot } from "./theme-package/declarative.tsx"
import { PhoneBarData } from "./theme-package/phone-slots.tsx"
import { useActiveThemePackage } from "./theme-package/runtime.ts"
import { tc } from "./tui-copy.ts"
import { type MenuItem, dialog, launchFocus, menu, page, startNewTask, startNewUngrouped, tuckRare } from "./ui.ts"
import { Legend } from "./ui/legend.tsx"
import { INBOX_CHIP } from "./ui/overlay.ts"
import { ConnectorsButton } from "./ui/phone-rows.tsx"
import { RAIL, RAIL_EMPTY, RAIL_HEAD, RAIL_SEARCH, railBody } from "./ui/rail.ts"
import { RefreshRoveButton } from "./ui/refresh-rove-button.tsx"
import { BRACKET, HEAD_CHIP, WORDMARK } from "./ui/shell.ts"
import { tpPaneCardClass } from "./ui/theme-package.ts"
import { UpdateChip } from "./update-view.tsx"
import { WelcomePane } from "./welcome-view.tsx"

export function openMenu(e: MouseEvent, items: readonly MenuItem[]): void {
  e.preventDefault()
  menu.set({ x: e.clientX, y: e.clientY, items, target: e.currentTarget as Element, fromKeyboard: e.button !== 2 })
}

interface RowHandlers {
  readonly onClick: (e?: MouseEvent) => void
  readonly onMenu: (e: MouseEvent) => void
  readonly onToggleFold: () => void
  readonly onNewTask: () => void
}

function RailHeaderSlot({
  model,
  statusFilter,
  taskCount,
  unreadCount,
  query,
  onSearch,
  onOpenInbox,
  fallback,
}: {
  model: AppModel
  statusFilter: ReturnType<typeof useStatusFilter>
  taskCount: number
  unreadCount: number
  query: string
  onSearch: (query: string) => void
  onOpenInbox: () => void
  fallback: ReactNode
}) {
  const pages = usePageNav(model)
  return (
    <ThemeSlot
      slot="rail.header"
      data={{
        ...statusFilter,
        taskCount,
        unreadCount,
        narrow: false,
        query,
        onSearch,
        onNewSession: () => startNewUngrouped(),
        onOpenInbox,
        pages,
      }}
      fallback={fallback}
    />
  )
}

export const RailView = memo(function RailView({ model, narrow }: { model: AppModel; narrow: boolean }) {
  const locale = useLocale()
  const payload: TasksPayload | null = useStore(model.tasks)
  const remoteTasks = useStore(model.remote)
  const machines = useMachines(model)
  const tabs = useStore(model.tabs)
  const engineIcons = useEngineIcons(model)
  useStatusMarkNotice(model, payload?.tasks.length)
  const selection = useStore(model.selection)
  const allTasks = payload?.tasks ?? []
  const statusFilter = useStatusFilter(allTasks)
  const tasks = statusFilter.filter
    ? allTasks.filter((task) => inStatusBucket(task, statusFilter.filter ?? ""))
    : allTasks
  const unread = payload?.attention.filter((row) => row.unread).length ?? 0
  const selectedId = selection.taskId
  const launching = useStore(launchFocus)
  const launches = useLaunches(model)
  const activeTaskId = useStore(page) === null && launching === null ? selectedId : null
  const byId = new Map([...tasks, ...remoteTasks].map((task) => [task.id, task]))

  const filters = useRailFilters()
  const moving = useStore(moveMode)
  const picked = useStore(railPick).ids
  const grouping = useStore(railGroup)
  const byState = grouping !== "project"
  const views = useStore(railViews)
  const build = (query: string) => {
    const input = {
      tasks,
      remote: remoteTasks,
      machines,
      sort: filters.sort,
      query,
      fold: { ...filters.hand, selectedId: selectedId ?? undefined },
      views,
    }
    if (grouping === "latest") return railLatestRows(input)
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
  const movable = groups.filter((group) => !group.noProject && group.machine === undefined).map((group) => group.repo)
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
  const drag = useRowDrag(model, tasks, !filters.search.active && !byState, filters.sort, sortOf, workspaceOf)
  const { place, dragging } = drag.places(rows)
  const openSettings = useCallback(() => openSettingsPage(model), [model])
  const openInbox = useCallback(() => dialog.set(<InboxDialog model={model} />), [model])
  const inbox = useMemo(() => ({ count: unread, onClick: openInbox }), [unread, openInbox])
  const keys = useRailKeys(model, rows, filters, { selectedId, onNewTask: startNewTask, onSettings: openSettings })
  const total = filters.search.active ? stops(build("").rows).length : 0
  const rail = useRef<HTMLElement>(null)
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
  const handlersRef = useRef(new Map<string, RowHandlers>())
  const handlersFor = (rowId: string): RowHandlers => {
    const cached = handlersRef.current.get(rowId)
    if (cached) return cached
    const next: RowHandlers = {
      onNewTask: () => {
        const row = latestRef.current.rowsById.get(rowId)
        if (row?.kind === "project" && !row.noProject) startNewTask(row.repo, row.machine)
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
      onMenu: (e) => {
        const cur = latestRef.current
        const row = cur.rowsById.get(rowId)
        if (!row) return
        if (row.kind === "project" && row.machine !== undefined) return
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

  const head = (
    <header className={RAIL_HEAD}>
      <span className={WORDMARK} data-wordmark>
        <span className={BRACKET}>[</span> rove <span className={BRACKET}>]</span>
      </span>
      <PhoneComputer model={model} />
      <span className="mr-auto" />
      {!narrow && (
        <span className="relative">
          <button
            type="button"
            className={`m-0 text-meta font-medium normal-nums inbox-chip relative ${INBOX_CHIP} ${HEAD_CHIP} ${unread > 0 ? "text-accent" : "text-muted"}`}
            onClick={openInbox}
          >
            {t("rail.inbox", { count: unread })}
          </button>
          <ShortcutBadge model={model} bindingId="inbox.show" head />
        </span>
      )}
      {!narrow && <UpdateChip />}
      {!narrow && <RefreshRoveButton client={model.client} railBar />}
      {narrow && <PhoneRoutines model={model} />}
      {narrow && <ConnectorsButton label={t("settings.sections.connectors")} onClick={() => openConnectors()} />}
      {narrow && <PhoneExtensions model={model} />}
    </header>
  )
  const nav = (
    <nav
      data-tp-region="rail"
      className={`${RAIL} ${paneCard} ${folded ? "is-folded" : ""}`}
      ref={rail}
      style={ownTop ? { paddingTop: 0 } : undefined}
      inert={folded && !peek}
      aria-hidden={folded && !peek}
      onMouseEnter={folded ? () => peekRail(true) : undefined}
      onMouseLeave={folded ? () => peekRail(false) : undefined}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the rail takes the TUI sidebar's keys while focused
      tabIndex={0}
      onKeyDown={(e) => pickEscape(e) || keys.onKeyDown(e)}
    >
      {narrow ? (
        phoneBars ? (
          <ThemeSlot
            slot="phone.listHeader"
            data={{
              ...phoneBars,
              query: filters.search.active ? filters.search.query : "",
              onSearch: (query) => filters.setSearch((s) => ({ ...s, active: query !== "", query })),
            }}
            fallback={head}
          />
        ) : (
          head
        )
      ) : ownHead ? (
        <RailHeaderSlot
          model={model}
          statusFilter={statusFilter}
          taskCount={allTasks.length + remoteTasks.length}
          unreadCount={unread}
          query={filters.search.active ? filters.search.query : ""}
          onSearch={(query) => filters.setSearch((s) => ({ ...s, active: query !== "", query }))}
          onOpenInbox={openInbox}
          fallback={head}
        />
      ) : (
        head
      )}
      {narrow && (
        <div className="-mt-1 flex items-center gap-2 px-4 pb-2 empty:hidden">
          <UpdateChip />
          <RefreshRoveButton client={model.client} />
        </div>
      )}
      {narrow && payload && <PhoneRailNote model={model} />}
      {moving && (
        <div className={`${RAIL_SEARCH} mono`}>
          <span className="text-accent">{tc("tasks", "moveChip").trim()}</span>
          <span className="keys-only ml-1.5 text-muted">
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
      <div data-rail-body className={railBody(dragging !== null)} {...drag.body} onPointerDownCapture={keys.onPress}>
        {payload && tasks.length + remoteTasks.length + launches.length === 0 && narrow && (
          <WelcomePane model={model} />
        )}
        {payload && tasks.length + remoteTasks.length + launches.length === 0 && !narrow && (
          <p className={RAIL_EMPTY}>{t("rail.empty")}</p>
        )}
        {recent && <RecentRow title={recent.title} />}
        <LaunchRows launches={launches} narrow={narrow} />
        {rows.map((row, i) =>
          row.kind === "round" ? (
            <RoundRowView
              key={row.id}
              row={row}
              guides={row.depth > 1 ? treeGuides(rows, i) : undefined}
              repo={byState && row.depth === 1 ? rowRepo(row.tasks[0]) : undefined}
              cursor={row.id === keys.cursor}
              place={place(row)}
              onClick={() => keys.setCursor(row.id)}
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
          ) : (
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
              moving={
                picked.has(row.id) ||
                (moving && row.machine === undefined && row.kind !== "project" && row.id === keys.cursor)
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
              onToggleFold={handlersFor(row.id).onToggleFold}
              onClick={handlersFor(row.id).onClick}
              onMenu={handlersFor(row.id).onMenu}
            />
          ),
        )}
      </div>
      <RailFoot model={model} narrow={narrow} onSettings={openSettings} inbox={inbox} />
      {!narrow && !folded && <RailGrip rail={rail} />}
    </nav>
  )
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
