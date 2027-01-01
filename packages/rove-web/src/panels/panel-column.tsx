import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { type ComponentProps, type ReactNode, Suspense, useRef, useState } from "react"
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
import { docOf, filePath, isWebPage, sourceOf } from "../browser/browser-url.ts"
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
  FileView,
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
import { COLUMN_TITLE, HEAD_BUTTONS, HEAD_SLOT, SIDE_HEAD, SIDE_VIEW } from "../ui/shell/panel.ts"
import { type Column, type DiffScope, type PanelKind, autoScope, diffName } from "./panel-model.ts"
import { closeBrowserTab, closePanelColumn, editBrowserColumn } from "./panel-state.ts"

const SCOPE_LABEL = {
  working: "review.scopeWorking",
  branch: "review.scopeBranch",
  task: "review.scopeTask",
  turn: "review.scopeTurn",
} as const

export function title(col: Exclude<Column, BrowserColumn>): { text: string; hint: string } {
  if (col.kind !== "diff") return { text: t(`panel.${col.kind}`), hint: t(`panel.${col.kind}`) }
  if (col.path === ".") return { text: t(SCOPE_LABEL[col.scope]), hint: t("preview.whole") }
  return { text: diffName(col.path), hint: col.path }
}

export const viewKey = (col: Column): string => (col.kind === "diff" ? `diff:${col.path}:${col.scope}` : col.kind)

export function useSettledDiff<C extends Column>(task: TaskRow, columns: readonly C[]): readonly C[] {
  const settled = useRef<{ readonly key: string; readonly scope: DiffScope } | null>(null)
  return columns.map((col) => {
    if (col.kind !== "diff" || !col.auto) return col
    const key = `${task.id}:${col.path}`
    const was = settled.current?.key === key ? settled.current.scope : col.scope
    settled.current = { key, scope: autoScope(task.changes, was) }
    return was === settled.current.scope && was === col.scope ? col : { ...col, scope: settled.current.scope }
  })
}

function CloseButton({ taskId, kind }: { taskId: string; kind: PanelKind }) {
  useLocale()
  return (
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

type HeadSlot = (el: HTMLElement | null) => void

function PhoneHead({ taskId, column, slot }: { taskId: string; column: Column; slot: HeadSlot }) {
  useLocale()
  if (column.kind !== "diff") return null
  const { text, hint } = title(column)
  const head = (
    <div className={SIDE_HEAD}>
      {column.path === "." && <span ref={slot} className={HEAD_SLOT} />}
      <span className={`${COLUMN_TITLE} peer-not-empty:hidden`} title={hint} data-align-left="panel">
        {text}
      </span>
      <span className={HEAD_BUTTONS}>
        <CloseButton taskId={taskId} kind="diff" />
      </span>
    </div>
  )
  return (
    <ThemeSlot
      slot="panel.tabs"
      data={{
        taskId,
        kind: "diff",
        title: text,
        hint,
        tabCount: 1,
        expanded: false,
        onToggleExpand: undefined,
        onClose: () => closePanelColumn(taskId, "diff"),
      }}
      fallback={head}
    />
  )
}

export function TabView({ task, ...props }: ComponentProps<typeof BrowserView> & { task: TaskRow }) {
  const url = browserUrl(props.tab)
  const { jump } = props.tab
  const named = filePath(url)
  const file = sourceOf(url) ?? (named === "." || isWebPage(named ?? "") ? null : named)
  if (file !== null)
    return (
      <FileView
        key={file}
        model={props.model}
        task={task}
        tab={props.tab}
        path={file}
        shown={props.shown && !props.hidden}
        restored={props.restored}
        onClose={props.onClose}
        onStep={props.onStep}
      />
    )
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
      {!props.hidden && <PhoneHead taskId={props.task.id} column={props.column} slot={setSlot} />}
      <ColumnView {...props} slot={slot} />
    </>
  )
}

export function ColumnView({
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
  const payload = useStore(model.tasks)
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
  return (
    <PanelSection task={task} kind={column.kind} index={index}>
      {defaultBody}
    </PanelSection>
  )
}

export function PanelSection(props: { task: TaskRow; kind: PanelKind; index: number; children: ReactNode }) {
  const { task } = props
  const pack = useActiveThemePackage()
  const mode = useMode()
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
        index: props.index,
        kind: props.kind,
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
      fallback={props.children}
    />
  )
}
