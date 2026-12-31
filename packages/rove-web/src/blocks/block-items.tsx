import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import type { IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { Suspense, memo, useState } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { ConversationHead } from "../bots/conversations/conversation-head.tsx"
import { mainChatOf, newConversation } from "../bots/conversations/conversations.ts"
import { NewConversation } from "../bots/conversations/new-conversation.tsx"
import {
  type BrowserColumn,
  type BrowserTab,
  activateTab,
  browserHost,
  browserUrl,
  followFrame,
  navigate,
  stepTab,
} from "../browser/browser-tabs.ts"
import { docOf, filePath } from "../browser/browser-url.ts"
import { nativeTabTitles } from "../browser/desktop-browser.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { awaitsTerminal, openingWords } from "../new-session/opening-session.ts"
import { PreparingWorktree, useOpening } from "../new-session/preparing-worktree.tsx"
import { ColumnView, PanelSection, TabView, title, useSettledDiff } from "../panels/panel-column.tsx"
import { ICONS, labelFor } from "../panels/panel-icons.ts"
import type { Column, PanelKind } from "../panels/panel-model.ts"
import {
  closeBrowserTab,
  closePanelColumn,
  editBrowserColumn,
  pageAsleep,
  showPanel,
  useParkedBrowser,
  useTaskPanel,
} from "../panels/panel-state.ts"
import { tabLabel } from "../rail/rail.ts"
import { useMode } from "../sessions/task-colors.ts"
import { ExternalMessage, TranscriptView } from "../shell/lazy-views.tsx"
import { closeTabAsking } from "../split/split-actions.tsx"
import { SplitPane } from "../split/split-view.tsx"
import { useSelector, useStore } from "../store.ts"
import { TermComposer } from "../terminal/composer/term-composer.tsx"
import { engineColorForPack } from "../theme-package/apply.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { ownWorktree } from "../theme-package/slot-extras.ts"
import { OpeningChat } from "../transcript/outbox.tsx"
import { useChatReadable } from "../transcript/screen-chat.ts"
import { BLOCK_BAR, BLOCK_PAGE, BLOCK_TERM, BLOCK_VIEW } from "../ui/shell/blocks.ts"
import { CHAT_MAIN, PANE_COVER } from "../ui/shell/shell.ts"
import { EmptySession } from "../unsent/empty-session.tsx"
import { type Blocks, type Home, leafWith, remove, tabsOf } from "./block-model.ts"
import { editBlocks } from "./block-state.ts"

type SideColumn = Exclude<Column, BrowserColumn>

export interface BlockItem {
  readonly id: string
  readonly kind: "chat" | "term" | "page" | "view" | "pack" | "none"
  readonly label: string
  readonly hint: string
  readonly icon: IconName
  readonly closable: boolean
  readonly optional?: true
  readonly always?: true
  readonly parked?: true
  readonly dormant?: true
  readonly tab?: TabRow
  readonly page?: BrowserTab
  readonly column?: SideColumn
}

export const homeOf = (item: BlockItem): Home =>
  item.kind === "page" || item.kind === "view" || item.kind === "pack" ? "side" : "main"

export const kindOf = (item: BlockItem): string =>
  item.kind === "page"
    ? "browser"
    : item.kind === "view"
      ? (item.column?.kind ?? "files")
      : item.kind === "chat"
        ? "chat"
        : item.kind === "pack"
          ? "pack"
          : "terminal"

export function selectItem(model: AppModel, task: TaskRow, item: BlockItem): void {
  const { page } = item
  if ((item.kind === "chat" || item.kind === "term") && item.tab) {
    const now = model.selection.get()
    if (now.taskId !== task.id || now.tabId !== item.tab.id) model.select(task.id, item.tab.id)
  } else if (page) editBrowserColumn(task.id, (col) => activateTab(col, page.id))
}

export function closeItem(model: AppModel, task: TaskRow, item: BlockItem): void {
  if (item.page) closeBrowserTab(task.id, item.page.id)
  else if (item.column) closePanelColumn(task.id, item.column.kind)
  else if (item.optional) editBlocks(task.id, (blocks) => remove(blocks, item.id))
  else if (item.kind === "term" && item.tab) closeTabAsking(model, task.id, item.tab.id)
}

function pages(task: TaskRow, column: BrowserColumn, titles: Readonly<Record<string, string>>): BlockItem[] {
  const hosts = column.tabs.map((tab) => browserHost(browserUrl(tab)))
  const twice = new Set(hosts.filter((host, i) => host && hosts.indexOf(host) !== i))
  return column.tabs.map((tab) => {
    const url = browserUrl(tab)
    return {
      id: `page:${tab.id}`,
      kind: "page",
      label: labelFor(task.id, tab, titles, twice) || t("panel.blockPage"),
      hint: url || t("panel.blockPage"),
      icon: docOf(url) !== null || filePath(url) !== null ? "file" : "world",
      closable: true,
      page: tab,
    }
  })
}

export function useItems(
  model: AppModel,
  task: TaskRow,
  tabs: readonly TabRow[],
  tabsKnown: boolean,
  stored: Blocks | undefined,
): BlockItem[] {
  useLocale()
  const panel = useTaskPanel(task.id)
  const parked = useParkedBrowser(task.id)
  const titles = useStore(nativeTabTitles)
  const readable = useChatReadable(model, task.id)
  const pack = useActiveThemePackage()
  const framed = pack?.manifest.slots?.["panel.frame"]?.component !== undefined
  const columns = useSettledDiff(task, panel.columns)
  const bot = chatsAsBot(task)
  const engines = tabs.filter((tab) => tab.kind === "engine")
  const beside = panel.columns.some((col) => col.kind === "chat")
  const items: BlockItem[] = []
  if (bot) {
    const tab = engines[0]
    items.push({
      id: `chat:${botTab(tabs)}`,
      kind: "chat",
      label: t("panel.chat"),
      hint: task.label,
      icon: "message-circle",
      closable: false,
      ...(tab ? { tab } : {}),
    })
  } else {
    for (const tab of tabs) {
      const talks =
        tab.kind === "engine" &&
        screenChatParser(tab.engineProtocol ?? task.engine?.protocol ?? task.engine?.id ?? undefined) !== null
      const chat = talks && (readable || beside)
      const kept = talks && !chat && !!stored && !!leafWith(stored, `term:${tab.id}`)
      const name = tabLabel(tab)
      if (talks)
        items.push({
          id: `chat:${tab.id}`,
          kind: chat ? "chat" : "term",
          label: chat && engines.length < 2 ? t("panel.chat") : name,
          hint: name,
          icon: chat ? "message-circle" : "terminal",
          closable: false,
          ...(kept ? { dormant: true as const } : {}),
          tab,
        })
      if (!talks || chat || kept)
        items.push({
          id: `term:${tab.id}`,
          kind: "term",
          label: chat ? `${name} · ${t("panel.blockTerminal")}` : name,
          hint: name,
          icon: "terminal",
          closable: chat || tab.kind !== "engine",
          ...(chat ? { optional: true as const, always: true as const } : {}),
          tab,
        })
    }
  }
  if (!tabsKnown && stored) {
    for (const id of tabsOf(stored)) {
      const chat = id.startsWith("chat:")
      if ((!chat && !id.startsWith("term:")) || items.some((item) => item.id === id)) continue
      items.push({
        id,
        kind: "none",
        label: chat ? t("panel.chat") : t("panel.blockTerminal"),
        hint: task.label,
        icon: chat ? "message-circle" : "terminal",
        closable: false,
      })
    }
  }
  if (items.length === 0)
    items.push({ id: "none", kind: "none", label: task.label, hint: task.label, icon: "terminal", closable: false })
  for (const column of columns) {
    if (column.kind === "browser") items.push(...pages(task, column, titles))
    else if (column.kind !== "chat") {
      const name = title(column)
      items.push({
        id: column.kind,
        kind: "view",
        label: name.text,
        hint: name.hint,
        icon: ICONS[column.kind],
        closable: true,
        column,
      })
    }
  }
  if (parked && !columns.some((column) => column.kind === "browser"))
    items.push(
      ...pages(task, parked, titles).map((item) => ({
        ...item,
        parked: true as const,
        ...(item.page && pageAsleep(item.page) ? {} : { always: true as const }),
      })),
    )
  if (framed)
    items.push({
      id: "pack",
      kind: "pack",
      label: pack?.id || t("panel.blockPack"),
      hint: pack?.id || t("panel.blockPack"),
      icon: "palette",
      closable: false,
    })
  return items
}

function Opening({ model, task, hasTab }: { model: AppModel; task: TaskRow; hasTab: boolean }) {
  const starting = useStore(model.opening).has(task.id)
  const due = !task.archived && task.connector !== "inbox" && (starting || awaitsTerminal(task.id))
  const known = useSelector(model.tabs, (all) => task.id in all)
  const opening = useOpening(due ? task.id : null, hasTab, starting)
  const words = useSelector(openingWords, (all) => all[task.id])
  if (opening.shown)
    return (
      <div className={PANE_COVER}>
        <PreparingWorktree title={task.title} opening />
      </div>
    )
  if (!hasTab && opening.pending && words !== undefined)
    return (
      <div className={`${CHAT_MAIN} flex-col`}>
        <OpeningChat model={model} taskId={task.id} text={words} />
      </div>
    )
  if (hasTab || !known || opening.pending) return null
  const none = <EmptySession model={model} task={task} />
  if (task.connector !== "inbox") return none
  return (
    <Suspense fallback={null}>
      <ExternalMessage model={model} taskId={task.id} stamp={task.title} fallback={none} />
    </Suspense>
  )
}

function Chat(props: { model: AppModel; task: TaskRow; tabId: string; shown: boolean; own: boolean }) {
  const { model, task, tabId } = props
  const bot = chatsAsBot(task)
  const drafting = useStore(newConversation) === task.id && bot
  const parent = useSelector(model.tasks, (payload) => (bot ? mainChatOf(payload?.tasks ?? [], task) : undefined))
  const mainChat = drafting ? task : parent
  return (
    <div className={`${CHAT_MAIN} flex-col`}>
      {mainChat && (
        <ConversationHead model={model} task={mainChat} title={drafting ? t("bots.newConversation") : task.label} />
      )}
      <div className={CHAT_MAIN}>
        <Suspense fallback={null}>
          {drafting ? (
            <NewConversation model={model} task={task} />
          ) : (
            <TranscriptView
              model={model}
              task={task}
              active={props.shown}
              {...(props.own ? { tab: tabId } : {})}
              footer={
                <TermComposer
                  key={`${task.id}::${tabId}`}
                  model={model}
                  taskId={task.id}
                  tabId={tabId}
                  inPackage={{}}
                  faint
                  chat
                  lead
                />
              }
            />
          )}
        </Suspense>
      </div>
    </div>
  )
}

function Page(props: {
  model: AppModel
  task: TaskRow
  tab: BrowserTab
  shown: boolean
  away: boolean
  restored: boolean
}) {
  const { model, task, tab } = props
  return (
    <PanelSection task={task} kind="browser" index={0}>
      <div className={BLOCK_PAGE}>
        <Suspense fallback={null}>
          <TabView
            model={model}
            task={task}
            taskId={task.id}
            tab={tab}
            root={task.workspace}
            shown={props.shown}
            hidden={props.away}
            restored={props.restored}
            onClose={() => closeBrowserTab(task.id, tab.id)}
            onNavigate={(url) => editBrowserColumn(task.id, (col) => navigate(col, tab.id, url))}
            onFollow={(from, url, how) => editBrowserColumn(task.id, (col) => followFrame(col, tab.id, from, url, how))}
            onStep={(at) => editBrowserColumn(task.id, (col) => stepTab(col, tab.id, at))}
          />
        </Suspense>
      </div>
    </PanelSection>
  )
}

function View(props: { model: AppModel; task: TaskRow; column: SideColumn; restored: boolean; filesOpen: boolean }) {
  const { column } = props
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const view = (
    <ColumnView
      model={props.model}
      task={props.task}
      column={column}
      narrow={false}
      restored={props.restored}
      index={0}
      filesOpen={column.kind === "diff" && props.filesOpen}
      slot={slot}
    />
  )
  if (column.kind !== "diff") return <div className={BLOCK_VIEW}>{view}</div>
  return (
    <>
      <div className={BLOCK_BAR} ref={setSlot} />
      {view}
    </>
  )
}

function Pack({ task }: { task: TaskRow }) {
  const pack = useActiveThemePackage()
  const mode = useMode()
  const changes = task.changes && !("unreadable" in task.changes) ? task.changes : undefined
  return (
    <ThemeSlot
      slot="panel.frame"
      data={{
        taskId: task.id,
        title: task.label,
        branch: task.branch || undefined,
        repo: task.repo ? task.repo.split("/").pop() : undefined,
        worktree: ownWorktree(task),
        engineId: task.engine?.id ?? undefined,
        engineName: task.engine?.name,
        model: task.model,
        engineFamily: task.engine?.protocol,
        engineColor: engineColorForPack(pack?.manifest, task.engine, mode),
        statusKind: task.rowStatus?.kind ?? "idle",
        diffStats: changes ? { files: 0, added: changes.added, removed: changes.deleted } : undefined,
        pr: task.pr?.number
          ? { number: task.pr.number, state: task.pr.lifecycle, url: task.pr.url, checkState: task.pr.checkState }
          : undefined,
        views: [],
        activeView: undefined,
        onShowView: (kind) => showPanel(task.id, kind as PanelKind),
      }}
      fallback={null}
    />
  )
}

interface BodyProps {
  readonly model: AppModel
  readonly task: TaskRow
  readonly item: BlockItem
  readonly shown: boolean
  readonly focused: boolean
  readonly away: boolean
  readonly own: boolean
  readonly restored: boolean
  readonly filesOpen: boolean
}

const sameBody = (a: BodyProps, b: BodyProps): boolean =>
  a.model === b.model &&
  a.task === b.task &&
  a.shown === b.shown &&
  a.focused === b.focused &&
  a.away === b.away &&
  a.own === b.own &&
  a.restored === b.restored &&
  a.filesOpen === b.filesOpen &&
  a.item.id === b.item.id &&
  a.item.kind === b.item.kind &&
  a.item.tab === b.item.tab &&
  a.item.page === b.item.page &&
  a.item.column === b.item.column

export const BlockBody = memo(function BlockBody(props: BodyProps) {
  const { model, task, item, shown } = props
  if (item.kind === "chat")
    return <Chat model={model} task={task} tabId={item.id.slice("chat:".length)} shown={shown} own={props.own} />
  if (item.kind === "term" && item.tab)
    return (
      <div className={BLOCK_TERM}>
        <SplitPane
          key={`${task.id}::${item.tab.id}`}
          model={model}
          taskId={task.id}
          tab={item.tab}
          shown={shown}
          focus={props.focused}
        />
        {shown && <Opening model={model} task={task} hasTab />}
      </div>
    )
  if (item.page)
    return <Page model={model} task={task} tab={item.page} shown={shown} away={props.away} restored={props.restored} />
  if (item.column)
    return <View model={model} task={task} column={item.column} restored={props.restored} filesOpen={props.filesOpen} />
  if (item.kind === "pack") return <Pack task={task} />
  return <Opening model={model} task={task} hasTab={false} />
}, sameBody)
