import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { type ComponentProps, type PointerEvent, type RefObject, Suspense, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { mainChatOf } from "../bots/conversations/conversations.ts"
import {
  type BrowserColumn,
  browserUrl,
  followFrame,
  mountedTabs,
  navigate,
  stepTab,
  tabsInStableFrameOrder,
} from "../browser/browser-tabs.ts"
import { docOf } from "../browser/browser-url.ts"
import { portHome } from "../browser/preview/port-home.ts"
import { DiffBar } from "../diff/diff-toolbar.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { todoCount } from "../kanban/task-todos.ts"
import type { AppModel } from "../model.ts"
import { hasNoRepo } from "../review/code-home.ts"
import { openChanges } from "../review/open-changes.ts"
import { CommitDone, PrButtons, prNews, usePrStrip } from "../review/pr-actions.tsx"
import { Changed, PhoneStrip } from "../review/pr-strip.tsx"
import { useMode } from "../sessions/task-colors.ts"
import {
  BotPanel,
  BrowserView,
  ContextView,
  DocView,
  FilesView,
  PreviewHost,
  TranscriptView,
} from "../shell/lazy-views.tsx"
import { useStore } from "../store.ts"
import { TermComposer } from "../terminal/composer/term-composer.tsx"
import { engineColorForPack } from "../theme-package/apply.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { useEngineTab } from "../transcript/screen-chat.ts"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { COLUMN_TITLE, HEAD_BUTTONS, HEAD_SLOT, SIDE_DIVIDER, SIDE_VIEW, sideHeadClass } from "../ui/shell/panel.ts"
import { panelExpanded } from "./panel-layout.ts"
import {
  COLUMN_MIN_PX,
  type Column,
  type PanelKind,
  diffName,
  moveDivider,
  resetWidths,
  setWidths,
} from "./panel-model.ts"
import { closeBrowserTab, closePanelColumn, editBrowserColumn, editPanel, flushPanelsStorage } from "./panel-state.ts"
import { BrowserTabStrip } from "./panel-tabs.tsx"

const SCOPE_LABEL = {
  working: "review.scopeWorking",
  branch: "review.scopeBranch",
  task: "review.scopeTask",
  turn: "review.scopeTurn",
} as const

function title(col: Exclude<Column, BrowserColumn>): { text: string; hint: string } {
  if (col.kind !== "diff") return { text: t(`panel.${col.kind}`), hint: t(`panel.${col.kind}`) }
  if (col.path === ".") return { text: t(SCOPE_LABEL[col.scope]), hint: t("preview.whole") }
  return { text: diffName(col.path), hint: col.path }
}

function WindowButtons({ taskId, kind, expand }: { taskId: string; kind: PanelKind; expand: boolean }) {
  useLocale()
  const expanded = useStore(panelExpanded)
  const label = expanded ? t("panel.restore") : t("panel.expand")
  return (
    <>
      {expand && (
        <button
          type="button"
          className={iconButton({ tool: true })}
          title={label}
          aria-label={label}
          aria-pressed={expanded}
          onClick={() => panelExpanded.set(!expanded)}
        >
          {expanded ? <Icon name="collapse" /> : <Icon name="expand" />}
        </button>
      )}
      <button
        type="button"
        className={iconButton({ tool: true })}
        title={t("panel.close")}
        aria-label={t("panel.close")}
        data-align-right="pane-end"
        onClick={() => closePanelColumn(taskId, kind)}
      >
        <Icon name="close" />
      </button>
    </>
  )
}

function ChatComposer({ model, taskId }: { model: AppModel; taskId: string }) {
  const engineTab = useEngineTab(model, taskId)
  const bot = chatsAsBot(useStore(model.tasks)?.tasks.find((row) => row.id === taskId))
  const tabId = engineTab ?? (bot ? botTab([]) : undefined)
  return tabId ? (
    <TermComposer key={`${taskId}/${tabId}`} model={model} taskId={taskId} tabId={tabId} inPackage={{}} chat />
  ) : null
}

const docShown = ({ tabs, active }: BrowserColumn): boolean => {
  const tab = tabs.find((one) => one.id === active)
  return tab !== undefined && docOf(browserUrl(tab)) !== null
}

type HeadSlot = (el: HTMLElement | null) => void

function ColumnHead({
  taskId,
  column,
  narrow,
  slot,
}: { taskId: string; column: Column; narrow: boolean; slot: HeadSlot }) {
  useLocale()
  const expanded = useStore(panelExpanded)
  if (column.kind === "browser") {
    if (narrow) return null
    const head = (
      <div className={sideHeadClass(narrow)}>
        <BrowserTabStrip taskId={taskId} column={column} />
        {!docShown(column) && <WindowButtons taskId={taskId} kind="browser" expand />}
      </div>
    )
    return (
      <ThemeSlot
        slot="panel.tabs"
        data={{
          taskId,
          kind: "browser",
          title: t("panel.browser"),
          hint: t("panel.browser"),
          tabCount: column.tabs.length,
          expanded,
          onToggleExpand: () => panelExpanded.set(!expanded),
          onClose: () => closePanelColumn(taskId, "browser"),
        }}
        fallback={head}
      />
    )
  }
  if (narrow && column.kind !== "diff") return null
  const { text, hint } = title(column)
  const head = (
    <div className={sideHeadClass(narrow)}>
      {column.kind === "diff" && column.path === "." && <span ref={slot} className={HEAD_SLOT} />}
      <span className={`${COLUMN_TITLE} peer-not-empty:hidden`} title={hint} data-align-left="panel">
        {text}
      </span>
      <span className={HEAD_BUTTONS}>
        <WindowButtons taskId={taskId} kind={column.kind} expand={!narrow} />
      </span>
    </div>
  )
  return (
    <ThemeSlot
      slot="panel.tabs"
      data={{
        taskId,
        kind: column.kind,
        title: text,
        hint,
        tabCount: 1,
        expanded,
        onToggleExpand: narrow ? undefined : () => panelExpanded.set(!expanded),
        onClose: () => closePanelColumn(taskId, column.kind),
      }}
      fallback={head}
    />
  )
}

function TabView({ task, ...props }: ComponentProps<typeof BrowserView> & { task: TaskRow }) {
  const url = browserUrl(props.tab)
  const { jump } = props.tab
  const name = docOf(url)
  if (name === null) return <BrowserView {...props} home={portHome(task)} />
  return (
    <DocView
      key={name}
      model={props.model}
      task={task}
      name={name}
      shown={props.shown}
      jump={jump?.url === url ? jump : undefined}
    />
  )
}

const tabKey = (tab: BrowserColumn["tabs"][number]): string => `${tab.id}:${browserUrl(tab)}`

function BrowserTabs({
  model,
  task,
  column,
  restored,
  hidden = false,
}: { model: AppModel; task: TaskRow; column: BrowserColumn; restored: boolean; hidden?: boolean }) {
  const mounted = useRef<string[]>([])
  mounted.current = mountedTabs(mounted.current, column.active, column.tabs)
  const first = useRef(column.tabs.map(tabKey))
  return tabsInStableFrameOrder(column.tabs)
    .filter((tab) => mounted.current.includes(tab.id))
    .map((tab) => (
      <div key={tab.id} className={SIDE_VIEW} hidden={hidden || tab.id !== column.active}>
        <TabView
          model={model}
          task={task}
          taskId={task.id}
          tab={tab}
          root={task.workspace}
          shown={!hidden && tab.id === column.active}
          hidden={hidden}
          restored={restored && first.current.includes(tabKey(tab))}
          onClose={() => closeBrowserTab(task.id, tab.id)}
          onNavigate={(url) => editBrowserColumn(task.id, (col) => navigate(col, tab.id, url))}
          onFollow={(from, url, how) => editBrowserColumn(task.id, (col) => followFrame(col, tab.id, from, url, how))}
          onStep={(at) => editBrowserColumn(task.id, (col) => stepTab(col, tab.id, at))}
        />
      </div>
    ))
}

function ChangesView(props: {
  model: AppModel
  task: TaskRow
  column: Extract<Column, { kind: "diff" }>
  narrow: boolean
  restored: boolean
  filesOpen: boolean
  slot: HTMLElement | null
}) {
  const { model, task, column, narrow, filesOpen, slot } = props
  const beside = !narrow && !filesOpen
  const strip = usePrStrip(model, task, { waits: true, hidden: !narrow && filesOpen })
  const actions = beside && (
    <>
      <CommitDone strip={strip} />
      <span className="flex-1" />
      <PrButtons strip={strip} boxed />
    </>
  )
  const news = beside && prNews(model, task, strip)
  const whole = column.path === "."
  return (
    <>
      {hasNoRepo(task) ? (
        <p className={PLACEHOLDER_LINE}>{t("panel.noRepo")}</p>
      ) : (
        <>
          {!whole && beside && (
            <DiffBar actions={actions} news={news}>
              <Button variant="pill" className="min-h-7" onClick={() => openChanges(task, ".")}>
                <Changed task={task} />
              </Button>
            </DiffBar>
          )}
          <PreviewHost
            key={task.id}
            model={model}
            view={{ taskId: task.id, path: column.path, scope: column.scope }}
            reloadAt={column.at}
            active
            restored={props.restored}
            onClose={() => closePanelColumn(task.id, "diff")}
            bar={whole ? { slot, actions, news } : undefined}
          />
        </>
      )}
      {narrow && <PhoneStrip model={model} task={task} strip={strip} />}
    </>
  )
}

interface ColumnProps {
  model: AppModel
  task: TaskRow
  column: Column
  filesOpen: boolean
  narrow: boolean
  restored: boolean
  index: number
  hidden?: boolean
}

export function PanelColumn(props: ColumnProps) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <>
      {!props.hidden && (
        <ColumnHead taskId={props.task.id} column={props.column} narrow={props.narrow} slot={setSlot} />
      )}
      <ColumnView {...props} slot={slot} />
    </>
  )
}

function ColumnView({
  model,
  task,
  column,
  narrow,
  restored,
  index,
  hidden = false,
  filesOpen,
  slot,
}: ColumnProps & { slot: HTMLElement | null }) {
  const pack = useActiveThemePackage()
  const payload = useStore(model.tasks)
  const mode = useMode()
  const defaultBody =
    column.kind === "browser" ? (
      <Suspense fallback={null}>
        <BrowserTabs model={model} task={task} column={column} restored={restored} hidden={hidden} />
      </Suspense>
    ) : (
      <div className={SIDE_VIEW}>
        <Suspense fallback={null}>
          {column.kind === "files" && <FilesView model={model} task={task} narrow={narrow} />}
          {column.kind === "chat" && <TranscriptView model={model} task={task} active />}
          {column.kind === "chat" && !narrow && <ChatComposer model={model} taskId={task.id} />}
          {column.kind === "quota" && <ContextView model={model} task={task} active />}
          {column.kind === "bot" && <BotPanel model={model} task={mainChatOf(payload?.tasks ?? [], task) ?? task} />}
          {column.kind === "diff" && (
            <ChangesView
              model={model}
              task={task}
              column={column}
              narrow={narrow}
              restored={restored}
              filesOpen={filesOpen}
              slot={slot}
            />
          )}
        </Suspense>
      </div>
    )
  const diffStats =
    task.changes && !("unreadable" in task.changes)
      ? { files: 0, added: task.changes.added, removed: task.changes.deleted }
      : undefined
  const todos = todoCount(task) ?? undefined
  return (
    <ThemeSlot
      slot="panel.section"
      data={{
        taskId: task.id,
        index,
        kind: column.kind,
        title: task.label,
        branch: task.branch || undefined,
        repo: task.repo ? task.repo.split("/").pop() : undefined,
        engineId: task.engine?.id ?? undefined,
        engineName: task.engine?.name,
        model: task.model,
        engineFamily: task.engine?.protocol,
        engineColor: engineColorForPack(pack?.manifest, task.engine, mode),
        statusKind: task.rowStatus?.kind ?? "idle",
        diffStats,
        todos,
        pr: task.pr?.number ? { number: task.pr.number, state: task.pr.lifecycle, url: task.pr.url } : undefined,
      }}
      fallback={defaultBody}
    />
  )
}

export function ColumnDivider({
  taskId,
  kinds,
  index,
  body,
  slot,
}: { taskId: string; kinds: readonly PanelKind[]; index: number; body: RefObject<HTMLElement | null>; slot: number }) {
  useLocale()
  const drag = useRef<{ x: number; widths: number[] } | null>(null)
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const widths = kinds.map(
      (kind) => body.current?.querySelector(`[data-kind="${kind}"]`)?.getBoundingClientRect().width ?? 0,
    )
    drag.current = { x: e.clientX, widths }
    body.current?.classList.add("is-resizing")
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const from = drag.current
    if (!from) return
    const widths = moveDivider(from.widths, index, e.clientX - from.x, COLUMN_MIN_PX)
    editPanel(taskId, (p) => setWidths(p, widths, kinds), { persist: false })
  }
  return (
    <div
      className={SIDE_DIVIDER}
      style={{ gridColumn: slot }}
      title={t("panel.resizeSplit")}
      onPointerDown={down}
      onPointerMove={move}
      onLostPointerCapture={() => {
        drag.current = null
        body.current?.classList.remove("is-resizing")
        flushPanelsStorage()
      }}
      onDoubleClick={() => editPanel(taskId, resetWidths)}
    />
  )
}
