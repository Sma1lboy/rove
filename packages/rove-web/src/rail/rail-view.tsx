import { DndContext } from "@dnd-kit/core"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { isBot, watchNewBots } from "../bots/bots.ts"
import { loadBotFace } from "../bots/face/face-cache.ts"
import { useListedRemote } from "../bots/members/far-bots.ts"
import { UpdateChip } from "../desktop/update-view.tsx"
import { t, tuiCopy, useLocale } from "../i18n/index.ts"
import { useStillWaiting } from "../inbox/handle-all.ts"
import { leftToBot } from "../inbox/inbox-helpers.ts"
import { finishedCount, pendingCount } from "../inbox/inbox.ts"
import { useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { PageNav, PhoneBotsLink } from "../mods/pages-host.tsx"
import { LaunchRows, useLaunches } from "../new-session/launches.tsx"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { ResumeActions } from "../sessions/resume-actions.tsx"
import { prefsStore } from "../settings/prefs.ts"
import { blurSettingsField } from "../settings/settings-rail-state.ts"
import { SettingsRail } from "../settings/settings-rail.tsx"
import { openInbox as openInboxDialog, openSettings as openSettingsPage } from "../shell/open-actions.ts"
import { useStatusMarkNotice } from "../shell/status-mark-notice.ts"
import { tc } from "../shell/tui-copy.ts"
import { WelcomePane } from "../shell/welcome-view.tsx"
import { useStore } from "../store.ts"
import { terminalSessionCount, useTermEngineNotice } from "../terminal/term-engine-notice.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { PhoneBarData } from "../theme-package/phone-slots.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { idlePrefetchTranscripts } from "../transcript/transcript-load.ts"
import { launchFocus, newSession, page, settingsAt, startNewTask } from "../ui.ts"
import { tpPaneCardClass } from "../ui/pages/theme-package.ts"
import { RAIL_BODY_WRAP, RAIL_EMPTY, RAIL_SEARCH, railBody, railClass } from "../ui/rail/rail.ts"
import { RefreshRoveButton } from "../ui/rail/refresh-rove-button.tsx"
import { moveMode } from "./move-mode.ts"
import { withOpenAsks } from "./rail-asks.ts"
import { PhoneRecent, RailGrip } from "./rail-chrome.tsx"
import { useRowDrag } from "./rail-drag.ts"
import { RailFoot } from "./rail-foot.tsx"
import { railGroup } from "./rail-group.ts"
import { RailHead } from "./rail-head.tsx"
import { openTaskRow, useRailFilters, useRailKeys } from "./rail-keys.ts"
import { peekRail, railFolded, railPeek } from "./rail-layout.ts"
import { PhoneRailNote, PhoneSearchButton } from "./rail-phone.tsx"
import { bindPickDismiss, railPick } from "./rail-pick.tsx"
import { railPins } from "./rail-pins.ts"
import { buildRailModel, railStops, useRailRowHandlers } from "./rail-row-handlers.ts"
import { RailDragBody, RailRowList } from "./rail-row-list.tsx"
import type { RailRowProps } from "./rail-row.tsx"
import { SearchChip } from "./rail-search.tsx"
import { useHoverFreeze } from "./rail-slide.ts"
import { inStatusBucket, useStatusFilter } from "./rail-status-filter.ts"
import { railViews } from "./rail-views.ts"
import { BOTS_KEY } from "./rail.ts"

export type { RailRowProps }

const EMPTY_TASKS: readonly TaskRow[] = []

export const RailView = memo(function RailView({ model, narrow }: { model: AppModel; narrow: boolean }) {
  useLocale()
  const payload: TasksPayload | null = useStore(model.tasks)
  const remoteTasks = useListedRemote(model)
  const machines = useMachines(model)
  const tabs = useStore(model.tabs)
  const engineIcons = useEngineIcons(model)
  useStatusMarkNotice(model, payload?.tasks.length)
  useTermEngineNotice(model, terminalSessionCount(payload?.tasks))
  const selection = useStore(model.selection)
  const allTasks = useMemo(
    () => withOpenAsks(payload?.tasks ?? EMPTY_TASKS, payload?.gates),
    [payload?.tasks, payload?.gates],
  )
  const botIds = useMemo(() => allTasks.flatMap((task) => (isBot(task) ? [task.id] : [])).join(","), [allTasks])
  const loadedFaces = useRef(new Set<string>())
  useEffect(() => watchNewBots(model), [model])
  useEffect(() => {
    for (const id of botIds ? botIds.split(",") : []) {
      if (loadedFaces.current.has(id)) continue
      loadedFaces.current.add(id)
      void loadBotFace(model, id)
    }
  }, [model, botIds])
  const statusFilter = useStatusFilter(allTasks)
  const tasks = useMemo(
    () => (statusFilter.filter ? allTasks.filter((task) => inStatusBucket(task, statusFilter.filter ?? "")) : allTasks),
    [allTasks, statusFilter.filter],
  )
  const waiting = useStillWaiting(payload)
  const unread = useMemo(() => pendingCount(waiting, tabs), [waiting, tabs])
  const finished = useMemo(() => finishedCount(waiting, tabs), [waiting, tabs])
  const selectedId = selection.taskId
  const launching = useStore(launchFocus)
  const launches = useLaunches(model)
  const composing = useStore(newSession) !== null
  const activeTaskId = useStore(page) === null && launching === null && !composing ? selectedId : null
  const byId = useMemo(() => new Map([...tasks, ...remoteTasks].map((task) => [task.id, task])), [tasks, remoteTasks])

  const filters = useRailFilters()
  const shown = useMemo(
    () => (filters.search.active ? tasks : tasks.filter((task) => !leftToBot(task, tabs[task.id]))),
    [filters.search.active, tasks, tabs],
  )
  const moving = useStore(moveMode)
  const picked = useStore(railPick).ids
  const picking = picked.size > 0
  useEffect(() => (picking ? bindPickDismiss() : undefined), [picking])
  const grouping = useStore(railGroup)
  const views = useStore(railViews)
  const pins = useStore(railPins)
  const { sort, hand, collapsed, search } = filters
  const peekFolded = useStore(prefsStore).prefs.railFoldShowsActive
  const foldSelectedId = selectedId && byId.get(selectedId)?.parentTaskId !== undefined ? selectedId : null
  const unfilteredTotal = useMemo(() => {
    if (!search.active) return 0
    const base = buildRailModel({
      shown,
      remoteTasks,
      machines,
      tabs,
      byId,
      selectedId: foldSelectedId,
      filters: { sort, hand, collapsed, search: { active: false, query: "" } },
      grouping,
      views,
      pins,
      unfilteredTotal: 0,
    })
    return railStops(base.rows).length
  }, [
    search.active,
    shown,
    remoteTasks,
    machines,
    tabs,
    byId,
    foldSelectedId,
    sort,
    hand,
    collapsed,
    grouping,
    views,
    pins,
  ])
  const { byState, rows, groupCounts, sortOf, projectInfo, total } = useMemo(
    () =>
      buildRailModel({
        shown,
        remoteTasks,
        machines,
        tabs,
        byId,
        selectedId: foldSelectedId,
        openId: selectedId,
        peekFolded,
        filters: { sort, hand, collapsed, search },
        grouping,
        views,
        pins,
        unfilteredTotal,
      }),
    [
      shown,
      remoteTasks,
      machines,
      tabs,
      byId,
      foldSelectedId,
      selectedId,
      peekFolded,
      sort,
      hand,
      collapsed,
      search,
      grouping,
      views,
      pins,
      unfilteredTotal,
    ],
  )
  const recentWarmKey = useMemo(
    () =>
      allTasks
        .filter((task) => !task.routine && !task.deleting && task.id !== selectedId)
        .slice(0, 4)
        .map((task) => task.id)
        .join(","),
    [allTasks, selectedId],
  )
  useEffect(() => {
    if (!recentWarmKey) return
    return idlePrefetchTranscripts(model, recentWarmKey.split(","))
  }, [model, recentWarmKey])
  const freezeResetKey = useMemo(
    () =>
      JSON.stringify([
        sort,
        grouping,
        statusFilter.filter ?? "",
        search.active,
        search.query,
        [...collapsed],
        [...hand.folded],
        [...hand.opened],
        pins,
        views,
      ]),
    [sort, grouping, statusFilter.filter, search.active, search.query, collapsed, hand, pins, views],
  )
  const frozen = useHoverFreeze(rows, { enabled: !narrow && !moving && !search.active, resetKey: freezeResetKey })
  const displayRows = frozen.rows
  const rowOrderKey = useMemo(() => displayRows.map((row) => row.id).join("\0"), [displayRows])
  const words = tuiCopy("tasks").machine
  const offline = useMemo(() => new Set(machines.filter((m) => m.state !== "online").map((m) => m.alias)), [machines])
  const drag = useRowDrag(model, shown, !filters.search.active, filters.sort, sortOf, rowOrderKey)
  const { place, dragging } = drag.places(displayRows)
  const openSettings = useCallback(() => openSettingsPage(model), [model])
  const closeSettings = useCallback(() => settingsAt.set(null), [])
  const settingsOpen = useStore(settingsAt)
  const settingsOn = settingsOpen !== null && !narrow
  const openInbox = useCallback(() => openInboxDialog(model), [model])
  const openBotInbox = useCallback((botId: string) => openInboxDialog(model, botId), [model])
  const inbox = useMemo(() => ({ count: unread, onClick: openInbox }), [unread, openInbox])
  const keys = useRailKeys(model, displayRows, filters, {
    selectedId,
    onNewTask: startNewTask,
    onSettings: openSettings,
  })
  const rail = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const savedScroll = useRef(0)
  useLayoutEffect(() => {
    if (!settingsOn && bodyRef.current) bodyRef.current.scrollTop = savedScroll.current
  }, [settingsOn])
  const folded = useStore(railFolded) && !narrow
  const peek = useStore(railPeek) && folded
  const recent = narrow ? (tasks.find((task) => task.id === selection.taskId && !task.deleting) ?? null) : null
  const pack = useActiveThemePackage()
  const paneCard = !narrow && !folded ? tpPaneCardClass(pack?.manifest.layout?.frame) : ""
  const phoneBars = useContext(PhoneBarData)
  const ownHead = !narrow && !!pack?.manifest.slots?.["rail.header"]
  const ownTop = !narrow && !!pack?.manifest.slots?.["shell.topBar"]?.component
  const { newBotGroup, handlersFor } = useRailRowHandlers({
    rows: displayRows,
    activeTaskId,
    keys,
    filters,
    model,
    projectInfo,
  })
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
      onKeyDown={settingsOn ? blurSettingsField : keys.onKeyDown}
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
            finished={finished}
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
              <span className="keys-only ml-2 text-muted-foreground">
                <Legend text={t("taskops.moveHint")} />
              </span>
            </div>
          )}
          {filters.search.active && (
            <SearchChip
              query={filters.search.query}
              count={`${railStops(rows).length}/${total}`}
              onChange={(query) => filters.setSearch((s) => ({ ...s, query }))}
            />
          )}
          {!narrow && !ownHead && <PageNav model={model} />}
          <div className={RAIL_BODY_WRAP}>
            <DndContext
              {...drag.context}
              onDragStart={(e) => {
                frozen.release()
                drag.context.onDragStart?.(e)
              }}
            >
              <RailDragBody
                bodyRef={(el) => {
                  bodyRef.current = el
                  drag.bodyRef(el)
                }}
                data-rail-body
                className={railBody(dragging !== null)}
                {...frozen.bind}
                onScroll={(e) => {
                  savedScroll.current = e.currentTarget.scrollTop
                }}
                onPointerDownCapture={keys.onPress}
                onFocusCapture={keys.onPress}
              >
                {payload && tasks.length + remoteTasks.length + launches.length === 0 && narrow && (
                  <WelcomePane model={model} />
                )}
                {payload && tasks.length + remoteTasks.length + launches.length === 0 && !narrow && (
                  <p className={RAIL_EMPTY}>{t("rail.empty")}</p>
                )}
                {narrow && <PhoneRecent model={model} task={recent} open={(id) => openTaskRow(model, id)} />}
                <LaunchRows launches={launches} narrow={narrow} />
                <RailRowList
                  model={model}
                  narrow={narrow}
                  rows={displayRows}
                  allTasks={allTasks}
                  gates={payload?.gates}
                  byId={byId}
                  machines={machines}
                  words={words}
                  byState={byState}
                  tabs={tabs}
                  engineIcons={engineIcons}
                  activeTaskId={activeTaskId}
                  selectedTabId={selection.tabId}
                  cursor={keys.cursor}
                  dragging={dragging}
                  offline={offline}
                  collapsed={filters.collapsed}
                  searchQuery={filters.search.active ? filters.search.query : ""}
                  groupCounts={groupCounts}
                  canDrag={drag.can}
                  place={place}
                  picked={picked}
                  moving={moving}
                  newBotGroup={newBotGroup}
                  openBotInbox={openBotInbox}
                  handlersFor={handlersFor}
                  setCursor={keys.setCursor}
                />
              </RailDragBody>
            </DndContext>
            {narrow && allTasks.length > 0 && <PhoneSearchButton />}
          </div>
          <RailFoot model={model} narrow={narrow} onSettings={openSettings} inbox={inbox} />
        </>
      )}
    </nav>
  )
  if (settingsOn && pack?.manifest.slots?.["rail.frame"]) return nav
  return (
    <>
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
      {!narrow && !folded && !settingsOn && !pack?.manifest.slots?.["rail.frame"]?.hidden && <RailGrip rail={rail} />}
    </>
  )
})
