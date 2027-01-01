import type { ThemePackageManifest } from "@sma1lboy/rove-core/theme/package/index.ts"
import { CountPill } from "@sma1lboy/rove-ui/count-badge.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import {
  GlassButton,
  PhoneFoldRow,
  PhoneGroup,
  PhoneGroupHead,
  PhoneNavRow,
  PhoneStatusRow,
} from "@sma1lboy/rove-ui/phone.tsx"
import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { type ReactNode, memo, useEffect } from "react"
import { BotAvatar } from "../bot-avatar.tsx"
import { botLine, botPose, chatsAsBot, freshBots, isBot, isConversation } from "../bots/bots.ts"
import { ConversationFace } from "../bots/conversations/conversation-head.tsx"
import type { Hello } from "../bridge.ts"
import { useChatsDown } from "../connectors/chat-health.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useStillWaiting } from "../inbox/handle-all.ts"
import { finishedCount, inboxName, pendingCount } from "../inbox/inbox.ts"
import { pressing } from "../lib/press/once.ts"
import { lastReply, remember, useRemembered } from "../lib/remembered.ts"
import { openComputers } from "../machines/computers-dialog.tsx"
import { nameCurrentComputer } from "../machines/computers.ts"
import { CloudMark } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import { type PageLink, linkMenu, usePageNav } from "../mods/pages-host.tsx"
import { useReload } from "../mods/pages-kit.ts"
import { skillMissing } from "../mods/skill-status.ts"
import { chatAtMenu, isMain, narrowView } from "../panels/panel-layout.ts"
import { relayed } from "../relay/relay-transport.ts"
import { PrChip } from "../review/pr-chip.tsx"
import { type RoutinesReply, routineNeedsYou } from "../routines/routines-data.ts"
import { useMode } from "../sessions/task-colors.ts"
import { appShell } from "../shell/app-shell.ts"
import { beginLayer, hasPrePushed, layerDepth, layersSuppressed, takePrePushed } from "../shell/back/layers.ts"
import {
  backToTasks,
  enterWorkspace,
  listReturns,
  narrowPane,
  openPage,
  openSessions,
  useNarrow,
} from "../shell/layout.ts"
import { openInbox, openSettings } from "../shell/lazy-views.tsx"
import { fromTab, navState } from "../shell/nav-history.ts"
import { DOWN_GRACE_MS, useDownFor } from "../shell/status-bar.tsx"
import { tc } from "../shell/tui-copy.ts"
import { useSelector, useStore } from "../store.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { botGroupFocus, newSession, page, spaceSession, startNewTask, temporarySession } from "../ui.ts"
import { EngineIcon } from "../ui/brand/engine-icon.tsx"
import { BOT_AVATAR_LAND, BOT_AVATAR_ROW } from "../ui/chat/bot.ts"
import { ComputerSwitch } from "../ui/phone/phone-rows.tsx"
import { PHONE_FLOAT_BUTTON, PhonePage, type PhoneTab, PhoneTabBar } from "../ui/phone/phone.tsx"
import { CHILD_INDENT, guideClass, projectHead } from "../ui/rail/rail.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { modPane, morePages, sessionLine2 } from "./phone-rows.ts"
import { agentless } from "./rail-glyphs.ts"
import { railHidden } from "./rail-hidden.ts"
import { BotLineText, BotUnread, groupSlotData, rowSlotData, sameRailRowProps } from "./rail-row.tsx"
import { openViewMenu } from "./rail-sort.ts"
import type { RailRowProps } from "./rail-view.tsx"
import { AUTO_FOLD_CHILDREN, BOTS_KEY } from "./rail.ts"
import { WaitingMark } from "./status/waiting-mark.tsx"

function PhoneRowThemedSlot({
  props,
  manifest,
  fallback,
}: {
  props: RailRowProps
  manifest: ThemePackageManifest
  fallback: ReactNode
}) {
  const mode = useMode()
  return <ThemeSlot slot="phone.row" data={rowSlotData(props, manifest, mode)} fallback={fallback} />
}

function PhoneRailRowInner(props: RailRowProps) {
  useLocale()
  const { row } = props
  const returns = useStore(listReturns)
  const pack = useActiveThemePackage()
  if (row.kind === "project" || row.kind === "state") {
    const bots = row.id === `project:${BOTS_KEY}`
    const repo = row.kind === "project" && !row.noProject ? row.repo : undefined
    const section = row.kind === "state" && row.parent !== undefined
    const head = (
      <h2
        className={`${projectHead({ moving: props.moving, dragging: false, grab: false, section })} narrow:mb-0`}
        onContextMenu={props.onMenu}
        {...props.place}
      >
        <PhoneGroupHead
          label={row.label}
          onOpen={bots ? () => openPage("bots") : repo ? () => openSessions(repo) : undefined}
          collapsed={!!props.collapsed}
          foldLabel={t(props.collapsed ? "rail.expandGroup" : "rail.collapseGroup", { name: row.label })}
          onToggle={props.onClick}
          view={
            section
              ? undefined
              : {
                  label: t("rail.view.title"),
                  onClick: (e) => openViewMenu(e, row.kind === "project" ? row.id : undefined),
                }
          }
          add={props.onNewTask ? { label: t(bots ? "bots.add" : "rail.newTask"), onClick: props.onNewTask } : undefined}
          addGroup={props.onNewGroup ? { label: t("bots.newGroup"), onClick: props.onNewGroup } : undefined}
        />
      </h2>
    )
    if (!pack?.manifest.slots?.["phone.groupHeader"]) return head
    return <ThemeSlot slot="phone.groupHeader" data={groupSlotData(props)} fallback={head} />
  }
  const task = row.task
  const line = sessionLine2(task)
  const status = row.fold?.collapsed ? props.rollup : task.rowStatus
  const bot = isBot(task)
  const fresh = useSelector(freshBots, (ids) => ids.has(task.id))
  const action = botPose(task, props.asks, status)
  const said = bot ? botLine(task, props.asks, status) : null
  const waiting = useSelector(pressing, (p) => p[task.id])
  const native = (
    <PhoneStatusRow
      lead={
        props.guides && (
          <span className={CHILD_INDENT} aria-hidden="true">
            {props.guides.map((guide, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity
              <span key={i} className={guideClass(guide)} />
            ))}
          </span>
        )
      }
      mark={
        bot ? (
          <BotAvatar
            task={task}
            action={action}
            className={fresh ? `${BOT_AVATAR_ROW} ${BOT_AVATAR_LAND}` : BOT_AVATAR_ROW}
          />
        ) : isConversation(task) ? (
          <ConversationFace task={task} />
        ) : (
          <EngineIcon icon={props.engineIcon} name={task.engine?.name} blank={agentless(task, props.tabs)} />
        )
      }
      title={row.attempt ?? task.label}
      dim={props.stale}
      flash={props.selected ? returns : 0}
      line2={
        <>
          {said && (
            <BotLineText
              line={said}
              className="min-w-0 truncate"
              onAsks={props.asks && props.onAsks ? () => props.onAsks?.(task.id) : undefined}
            />
          )}
          {isConversation(task) && <span className="flex-none text-subtle">{t("bots.conversationKind")}</span>}
          {props.repo && <span className="max-w-24 flex-none truncate text-subtle">{props.repo}</span>}
          {line.branch && <span className="min-w-0 truncate font-mono">{line.branch}</span>}
          {line.behind && <span className="flex-none tabular-nums">{line.behind}</span>}
          {task.pinned && !bot && <Mark is="pin" className="text-subtle" />}
          {props.cloud && <CloudMark label={props.cloud} />}
        </>
      }
      trail={<PrChip tasks={props.prTasks ?? [task]} sheet />}
      status={
        <WaitingMark waiting={waiting}>
          {said ? said.unread && <BotUnread /> : <StatusGlyph status={status} />}
        </WaitingMark>
      }
      pressing={waiting ? task.id : undefined}
      onClick={props.onClick}
      onContextMenu={props.onMenu}
      {...props.place}
    />
  )
  const button = pack?.manifest.slots?.["phone.row"] ? (
    <PhoneRowThemedSlot props={props} manifest={pack.manifest} fallback={native} />
  ) : (
    native
  )
  const swiped = props.swipe ? (
    <SwipeRow left={props.swipe.left} right={props.swipe.right} ground="paper">
      {button}
    </SwipeRow>
  ) : (
    button
  )
  const fold = row.fold
  if (!fold || (!fold.collapsed && fold.count <= AUTO_FOLD_CHILDREN)) return swiped
  return (
    <>
      {swiped}
      <PhoneFoldRow
        label={fold.collapsed ? t("rail.children.show", { count: fold.count }) : t("rail.children.hide")}
        a11y={tc("tasks", fold.collapsed ? "menu.expandChildren" : "menu.collapseChildren")}
        expanded={!fold.collapsed}
        onToggle={props.onToggleFold}
      />
    </>
  )
}

export const PhoneRailRow = memo(PhoneRailRowInner, sameRailRowProps)

export function PhoneSearchButton() {
  useLocale()
  return (
    <div className={PHONE_FLOAT_BUTTON}>
      <GlassButton label={t("menu.searchSessions")} onClick={() => openSessions("", "active", true)}>
        <Icon name="search" size="lg" />
      </GlassButton>
    </div>
  )
}

export function PhoneRailNote({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  if (!useDownFor(model.client, DOWN_GRACE_MS)) return null
  return (
    <div className="relative z-1 h-0">
      <p
        className="absolute inset-x-0 top-0 m-0 truncate bg-paper px-4 pb-2 font-sans text-meta text-muted-foreground"
        data-rail-note
      >
        {t(conn.state === "retrying" ? "rail.reconnecting" : "status.connecting")}
      </p>
    </div>
  )
}

export function PhoneComputer({ model }: { model: AppModel }) {
  useLocale()
  const live = useStore(model.client.conn).hello
  const hello = live ?? lastReply<Hello>(model, "hello")
  const host = hello ? (hello.name ?? hello.host.replace(/\.(local|lan|home|localdomain)$/i, "")) : undefined
  const shell = appShell()
  useEffect(() => {
    if (live) remember(model, "hello", undefined, live)
  }, [model, live])
  useEffect(() => {
    if (host) shell?.postMessage(`host:${host}`)
    if (host && relayed) nameCurrentComputer(host)
  }, [host, shell])
  if (!shell && !relayed && !hello?.relay) return null
  return (
    <ComputerSwitch
      name={host ?? t("rail.computer")}
      label={t("rail.switchComputer")}
      onClick={() => (shell ? shell.postMessage("computers") : openComputers(model))}
    />
  )
}

const ROUTINES_POLL_MS = 30_000

export function startOrResume(): void {
  const open = newSession.get()
  if (!open || temporarySession(open)) {
    startNewTask()
    return
  }
  page.set(null)
  botGroupFocus.set(null)
  enterWorkspace()
}

function useRoutinesNeedingYou(model: AppModel): number {
  const [tick] = useReload(ROUTINES_POLL_MS)
  const reply = useRemembered<RoutinesReply>(model.client, "routine.list", undefined, { cue: tick }).value ?? null
  return (reply?.automations ?? []).filter((routine) => routineNeedsYou(reply, routine)).length
}

type Tab = "sessions" | "bots" | "new" | "inbox" | "more"
const ICONS: Record<Tab, IconName> = { sessions: "message", bots: "ghost", new: "add", inbox: "inbox", more: "apps" }
const ORDER: readonly Tab[] = ["sessions", "bots", "new", "inbox", "more"]

export function useInsideChat(): boolean {
  const pane = useStore(narrowPane)
  const pageOn = useStore(page)
  const draft = useStore(newSession)
  const view = useStore(narrowView)
  const session = useStore(spaceSession)
  if (pane === "sidebar") return false
  return pageOn === "space" ? session !== null : pageOn === null && draft === null && !isMain(view)
}

export function PhoneTabs({ model }: { model: AppModel }) {
  useLocale()
  const pane = useStore(narrowPane)
  const pageOn = useStore(page)
  useStore(navState)
  const draft = useStore(newSession)
  const view = useStore(narrowView)
  const group = useStore(botGroupFocus)
  const payload = useStore(model.tasks)
  const waiting = useStillWaiting(payload)
  const allTabs = useStore(model.tabs)
  const selection = useStore(model.selection)
  const routines = useRoutinesNeedingYou(model)
  const skillGap = useStore(skillMissing).length > 0
  const chatsDown = useChatsDown(model.client)
  const inside = useInsideChat()
  const task = payload?.tasks.find((row) => row.id === selection.taskId)
  const list = pane === "sidebar"
  const composing = !list && pageOn === null && draft !== null && !temporarySession(draft)
  const bot = chatsAsBot(task) || group !== null
  const chat = !list && pageOn === null && draft === null && (bot || view === "chat")
  if (inside || (!list && pageOn === null && !composing && !chat)) return null
  const current: Tab = composing
    ? "new"
    : list
      ? "sessions"
      : pageOn === "bots" || (pageOn === null && bot)
        ? "bots"
        : pageOn === "inbox"
          ? "inbox"
          : pageOn === null || (pageOn === "sessions" && fromTab() !== "more") || pageOn === "compare"
            ? "sessions"
            : "more"
  const go: Record<Tab, () => void> = {
    sessions: () => {
      page.set(null)
      backToTasks()
    },
    bots: () => openPage("bots"),
    new: startOrResume,
    inbox: () => openInbox(model),
    more: () => openPage("more"),
  }
  const finished = finishedCount(waiting, allTabs)
  const counts: Partial<Record<Tab, number>> = {
    inbox: pendingCount(waiting, allTabs),
    more: routines,
  }
  const tabs: PhoneTab[] = ORDER.map((id) => ({
    id,
    label: t(`rail.tabs.${id}`),
    caption: id === "new" ? t("rail.tabs.newShort") : undefined,
    icon: ICONS[id],
    active: current === id,
    count: counts[id],
    dot: (id === "more" && (skillGap || chatsDown !== null)) || (id === "inbox" && finished > 0),
    name: id === "inbox" && finished > 0 ? inboxName(counts.inbox ?? 0, finished) : undefined,
    lead: id === "new",
    onClick: () => {
      go[id]()
      takePrePushed()
    },
  }))
  const beforePress = (tab: PhoneTab) => {
    if (tab.id === current || hasPrePushed()) return
    const depth = layerDepth()
    if (depth === 0 || (tab.id === "new" && depth === 1 && (pageOn === "inbox" || pageOn === "more"))) beginLayer()
  }
  return (
    <>
      <div className={chat && chatAtMenu(task, selection.tabId, view) ? "touch:hidden" : "contents"}>
        <PhoneTabBar label={t("rail.tabs.label")} tabs={tabs} beforePress={beforePress} atOnce={layersSuppressed} />
      </div>
    </>
  )
}

export function MorePage({ model }: { model: AppModel }) {
  useLocale()
  const narrow = useNarrow()
  const routines = useRoutinesNeedingYou(model)
  const skillGap = useStore(skillMissing).length > 0
  const chatsDown = useChatsDown(model.client)
  const hidden = useStore(railHidden)
  const panes = useStore(model.mods).filter((pane) => !hidden.includes(`mod:${pane.plugin}`))
  const pages = morePages(usePageNav(model), panes, (key) => {
    modPane.set(key)
    openPage("mods")
  })
  const row = (
    key: string,
    icon: IconName | ReactNode,
    label: string,
    run: () => void,
    note?: ReactNode,
    more?: PageLink["menu"],
  ) => (
    <PhoneNavRow
      key={key}
      data-more-row={key}
      icon={typeof icon === "string" ? <Icon name={icon as IconName} size="lg" /> : icon}
      label={label}
      note={note}
      onClick={run}
      onContextMenu={linkMenu({ menu: more })}
    />
  )
  const own = (
    <PhoneGroup>
      {row("archive", "archive", t("menu.archiveTitle"), () => openSessions("", "archived"))}
      {row(
        "settings",
        "settings",
        t("rail.settings"),
        () => openSettings(model),
        skillGap ? <span className="flex-none font-sans text-meta text-primary">{t("rail.skillCue")}</span> : undefined,
      )}
    </PhoneGroup>
  )
  const extensions = (
    <PhoneGroup>
      {pages.map((link) =>
        row(
          link.id,
          link.mark?.("lg") ?? link.icon,
          link.label,
          link.id === "mods"
            ? () => {
                modPane.set(null)
                link.onOpen()
              }
            : link.onOpen,
          link.id === "routines" && routines > 0 ? (
            <CountPill count={routines} />
          ) : link.id === "connectors" && chatsDown ? (
            <span className="flex-none font-sans text-meta text-primary">{t("rail.connectorCue")}</span>
          ) : undefined,
          link.menu,
        ),
      )}
    </PhoneGroup>
  )
  return (
    <PhonePage title={t("rail.tabs.more")} keep="more" sink={narrow}>
      {narrow ? own : extensions}
      {narrow ? extensions : own}
    </PhonePage>
  )
}
