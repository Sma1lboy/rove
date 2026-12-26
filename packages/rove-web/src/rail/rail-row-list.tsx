import { useDraggable } from "@dnd-kit/core"
import type { en as tasksEn } from "@sma1lboy/rove-core/i18n/messages/tasks.ts"
import { type ComponentProps, type MouseEvent, type Ref, useMemo } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { groupMenu } from "../bots/bot-group-dialog.tsx"
import { GroupRailRows, withGroupRows } from "../bots/bot-group-rows.tsx"
import { botNeedsCount, isBot } from "../bots/bots.ts"
import { ConversationRowView } from "../bots/conversations/conversation-row.tsx"
import { conversationTabs, newConversation, openConversation } from "../bots/conversations/conversations.ts"
import { t } from "../i18n/index.ts"
import { rowCloud, type useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import type { useEngineIcons } from "../sessions/engine-icons.ts"
import { enterWorkspace } from "../shell/layout.ts"
import { paneEdits } from "../split/split-actions.tsx"
import { useStore } from "../store.ts"
import { openMenu, startNewUngrouped } from "../ui.ts"
import { projectNamer } from "./project-namer.ts"
import { BotArrival } from "./rail-arrive.tsx"
import { allTreeGuides } from "./rail-blocks.ts"
import { dragRow, type useRowDrag } from "./rail-drag.ts"
import { mostUrgentStatus } from "./rail-glyphs.ts"
import { PaneRowView, openPane } from "./rail-pane-row.tsx"
import { PhoneRailRow } from "./rail-phone.tsx"
import { ungroupItem } from "./rail-pick.tsx"
import { RoundRowView } from "./rail-round-row.tsx"
import type { RowHandlers } from "./rail-row-handlers.ts"
import { RailRow } from "./rail-row.tsx"
import { rowRepo } from "./rail-states.ts"
import { BOTS_KEY, type NavRow } from "./rail.ts"
import { conversationMenu } from "./row-actions.tsx"
import { rowSwipe } from "./row-actions.tsx"

export function RailRowList(props: {
  model: AppModel
  narrow: boolean
  rows: readonly NavRow[]
  allTasks: readonly TaskRow[]
  gates?: TasksPayload["gates"]
  byId: ReadonlyMap<string, TaskRow>
  machines: ReturnType<typeof useMachines>
  words: typeof tasksEn.machine
  byState: boolean
  tabs: ReturnType<AppModel["tabs"]["get"]>
  engineIcons: ReturnType<typeof useEngineIcons>
  activeTaskId: string | null
  selectedTabId: string | null
  cursor: string | null
  dragging: string | null
  offline: ReadonlySet<string>
  collapsed: ReadonlySet<string>
  searchQuery: string
  groupCounts: ReadonlyMap<string, number>
  canDrag: ReturnType<typeof useRowDrag>["can"]
  place: ReturnType<ReturnType<typeof useRowDrag>["places"]>["place"]
  picked: ReadonlySet<string>
  moving: boolean
  newBotGroup: () => void
  openBotInbox: (botId: string) => void
  handlersFor: (rowId: string) => RowHandlers
  setCursor: (id: string) => void
}) {
  const {
    model,
    narrow,
    rows,
    allTasks,
    gates,
    byId,
    machines,
    words,
    byState,
    tabs,
    engineIcons,
    activeTaskId,
    selectedTabId,
    cursor,
    dragging,
    offline,
    collapsed,
    searchQuery,
    groupCounts,
    canDrag,
    place,
    picked,
    moving,
    newBotGroup,
    openBotInbox,
    handlersFor,
    setCursor,
  } = props
  const drafting = useStore(newConversation) === activeTaskId && activeTaskId !== null
  const activeTask = activeTaskId === null ? undefined : byId.get(activeTaskId)
  const openTabId = drafting ? null : selectedTabId
  const conversationOpen =
    drafting ||
    (!!activeTask && conversationTabs(activeTask, tabs[activeTask.id]).some((tab) => tab.id === selectedTabId))
  const Row = narrow ? PhoneRailRow : RailRow
  const guidesByRow = useMemo(() => allTreeGuides(rows), [rows])
  const nameOf = useMemo(() => projectNamer([...byId.values()]), [byId])
  const botAsks = useMemo(() => {
    const out = new Map<string, number>()
    for (const task of allTasks) {
      if (isBot(task)) out.set(task.id, botNeedsCount(task, allTasks, gates))
    }
    return out
  }, [allTasks, gates])
  const railRow = (row: Exclude<NavRow, { kind: "pane" | "round" | "conversation" }>, i: number) => {
    const handlers = handlersFor(row.id)
    const collapsedTasks =
      row.kind === "task" && row.fold?.collapsed
        ? [row.task, ...row.fold.descendantIds.flatMap((id) => byId.get(id) ?? [])]
        : undefined
    return (
      <Row
        key={row.id}
        row={row}
        guides={row.kind === "task" && row.depth > 1 ? guidesByRow[i] : undefined}
        cloud={rowCloud(row, machines, words)}
        repo={byState && row.kind === "task" && row.depth === 1 ? rowRepo(row.task, nameOf) : undefined}
        tabs={row.kind === "task" ? tabs[row.task.id] : undefined}
        engineIcon={row.kind === "task" ? engineIcons.get(row.task.engine?.id ?? "") : undefined}
        selected={row.id === activeTaskId && !conversationOpen}
        cursor={row.id === cursor && dragging === null}
        stale={row.machine !== undefined && offline.has(row.machine)}
        collapsed={(row.kind === "project" || row.kind === "state") && collapsed.has(row.id)}
        count={groupCounts.get(row.id)}
        drag={canDrag(row)}
        swipe={
          narrow && row.kind === "task" && row.machine === undefined && !row.task.archived
            ? rowSwipe(model, row.task)
            : undefined
        }
        dragging={dragging === row.id}
        place={place(row)}
        onNewTask={row.kind === "project" ? (row.noProject ? startNewUngrouped : handlers.onNewTask) : undefined}
        onNewGroup={row.id === `project:${BOTS_KEY}` ? newBotGroup : undefined}
        moving={
          picked.has(row.id) || (moving && row.machine === undefined && row.kind !== "project" && row.id === cursor)
        }
        prTasks={collapsedTasks}
        rollup={collapsedTasks ? mostUrgentStatus(collapsedTasks) : undefined}
        asks={row.kind === "task" && isBot(row.task) ? botAsks.get(row.task.id) : undefined}
        onAsks={openBotInbox}
        onToggleFold={handlers.onToggleFold}
        onClick={handlers.onClick}
        onWarm={row.kind === "task" ? handlers.onWarm : undefined}
        onWarmNow={row.kind === "task" ? handlers.onWarmNow : undefined}
        onWarmCancel={row.kind === "task" ? handlers.onWarmCancel : undefined}
        onMenu={handlers.onMenu}
      />
    )
  }

  return withGroupRows(
    rows.map((row, i) =>
      row.kind === "round" ? (
        <RoundRowView
          key={row.id}
          row={row}
          guides={row.depth > 1 ? guidesByRow[i] : undefined}
          repo={byState && row.depth === 1 ? rowRepo(row.tasks[0], nameOf) : undefined}
          cursor={row.id === cursor}
          place={place(row)}
          onClick={() => setCursor(row.id)}
          onMenu={
            row.tasks[0]?.groupTitle === undefined
              ? undefined
              : (e) => openMenu(e, ungroupItem(model, row.tasks, t("menu.ungroupAll")))
          }
        />
      ) : row.kind === "conversation" ? (
        <ConversationRowView
          key={row.id}
          row={row}
          narrow={narrow}
          selected={row.task.id === activeTaskId && openTabId === row.tab.id}
          cursor={row.id === cursor && dragging === null}
          guides={guidesByRow[i]}
          place={place(row)}
          onClick={() => {
            setCursor(row.id)
            openConversation(model, row.task.id, row.tab.id)
          }}
          onMenu={(e) => {
            setCursor(row.id)
            openMenu(e, conversationMenu(model, row.task, row.tab))
          }}
        />
      ) : row.kind === "pane" ? (
        <PaneRowView
          key={row.id}
          selectedTabId={row.task.id === activeTaskId ? selectedTabId : null}
          row={row}
          guides={guidesByRow[i] ?? []}
          cursor={row.id === cursor}
          place={place(row)}
          onClick={() => {
            setCursor(row.id)
            openPane(model, row)
            enterWorkspace()
          }}
          onMenu={(e) => {
            setCursor(row.id)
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
    rows,
    collapsed,
    searchQuery,
    (query) => (
      <GroupRailRows
        key="bot-groups"
        model={model}
        query={query}
        task={(id) => byId.get(id)}
        menu={(e, group) => openMenu(e, groupMenu(model, group))}
      />
    ),
  )
}

export function RailDragBody(props: ComponentProps<"div"> & { bodyRef: Ref<HTMLDivElement> }) {
  const { bodyRef, onMouseDown, ...rest } = props
  const grip = useDraggable({ id: "rail" })
  const press = (e: MouseEvent<HTMLDivElement>) => {
    onMouseDown?.(e)
    const row = dragRow(e.target)
    if (!row) return
    grip.setNodeRef(row)
    grip.listeners?.onMouseDown?.(e)
  }
  return <div ref={bodyRef} {...rest} onMouseDown={press} />
}
