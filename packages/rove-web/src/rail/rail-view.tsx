import { en as tasksEn, zh as tasksZh } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react"
import type { TasksPayload } from "rove-bridge/protocol"
import { isBot, loadBotFace, watchNewBots } from "../bots/bots.ts"
import { UpdateChip } from "../desktop/update-view.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { leftToBot } from "../inbox/inbox-channel.tsx"
import { availableAttention } from "../inbox/inbox.ts"
import { useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { PageNav, PhoneBotsLink } from "../mods/pages-host.tsx"
import { LaunchRows, useLaunches } from "../new-session/launches.tsx"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import { ResumeActions } from "../sessions/resume-actions.tsx"
import { SettingsRail, blurSettingsField } from "../settings/settings-rail.tsx"
import { InboxDialog, openSettings as openSettingsPage } from "../shell/lazy-views.tsx"
import { useStatusMarkNotice } from "../shell/status-mark-notice.ts"
import { tc } from "../shell/tui-copy.ts"
import { WelcomePane } from "../shell/welcome-view.tsx"
import { useStore } from "../store.ts"
import { terminalSessionCount, useTermEngineNotice } from "../terminal/term-engine-notice.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { PhoneBarData } from "../theme-package/phone-slots.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { dialog, launchFocus, newSession, page, settingsAt, startNewTask } from "../ui.ts"
import { Legend } from "../ui/legend.tsx"
import { RAIL_EMPTY, RAIL_SEARCH, railBody, railClass } from "../ui/rail.ts"
import { RefreshRoveButton } from "../ui/refresh-rove-button.tsx"
import { tpPaneCardClass } from "../ui/theme-package.ts"
import { moveMode } from "./move-mode.ts"
import { ArchiveButton } from "./rail-archive.tsx"
import { PhoneRecent, RailGrip } from "./rail-chrome.tsx"
import { useRowDrag } from "./rail-drag.ts"
import { RailFoot } from "./rail-foot.tsx"
import { railGroup } from "./rail-group.ts"
import { RailHead } from "./rail-head.tsx"
import { openTaskRow, useRailFilters, useRailKeys } from "./rail-keys.ts"
import { peekRail, railFolded, railPeek } from "./rail-layout.ts"
import { PhoneRailNote } from "./rail-phone.tsx"
import { clearPick, pickEscape, railPick } from "./rail-pick.tsx"
import { railPins } from "./rail-pins.ts"
import { buildRailModel, railStops, useRailRowHandlers } from "./rail-row-handlers.ts"
import { RailRowList } from "./rail-row-list.tsx"
import type { RailRowProps } from "./rail-row.tsx"
import { SearchChip } from "./rail-search.tsx"
import { inStatusBucket, useStatusFilter } from "./rail-status-filter.ts"
import { railViews } from "./rail-views.ts"
import { BOTS_KEY } from "./rail.ts"

export { openMenu } from "../ui.ts"
export type { RailRowProps }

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
  const views = useStore(railViews)
  const pins = useStore(railPins)
  const { byState, rows, groupCounts, sortOf, projectInfo, total } = buildRailModel({
    shown,
    remoteTasks,
    machines,
    tabs,
    byId,
    selectedId,
    filters,
    grouping,
    views,
    pins,
  })
  const words = (locale === "zh" ? tasksZh : tasksEn).machine
  const offline = new Set(machines.filter((m) => m.state !== "online").map((m) => m.alias))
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
  const { newBotGroup, handlersFor } = useRailRowHandlers({ rows, activeTaskId, keys, filters, model, projectInfo })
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
              count={`${railStops(rows).length}/${total}`}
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
            <RailRowList
              model={model}
              narrow={narrow}
              rows={rows}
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
              dragProps={drag.props}
              place={place}
              picked={picked}
              moving={moving}
              newBotGroup={newBotGroup}
              openBotInbox={openBotInbox}
              handlersFor={handlersFor}
              setCursor={keys.setCursor}
            />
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
