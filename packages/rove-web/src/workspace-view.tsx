import { Activity, type CSSProperties, type ReactNode, Suspense, useContext, useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { AttemptsStrip } from "./attempts-strip.tsx"
import { PhoneBotButton } from "./bot-phone.tsx"
import { botTab, isBot } from "./bots.ts"
import { chatSidebar, useChatMode } from "./chat-mode.ts"
import { t } from "./i18n/index.ts"
import { LaunchView } from "./launches.tsx"
import { ArchivedPane, ExternalMessage, NewSessionView, TranscriptView, WorktreesView } from "./lazy-views.tsx"
import { openMachines } from "./machines-dialog.tsx"
import { RemoteNotice } from "./machines-view.tsx"
import { type AppModel, selectedRow } from "./model.ts"
import { trackNav } from "./nav-history.ts"
import { awaitsTerminal } from "./opening-session.ts"
import { PagesHost } from "./pages-host.tsx"
import { type NarrowView, narrowView, openNarrowView } from "./panel-layout.ts"
import type { PanelKind } from "./panel-model.ts"
import { showPanel } from "./panel-state.ts"
import { PreparingWorktree, useOpening, useSlowSetup } from "./preparing-worktree.tsx"
import { NarrowBackBar, VIEWS, showNarrowView } from "./rail-chrome.tsx"
import { composerKey } from "./retry-seed.ts"
import { useChatReadable } from "./screen-chat.ts"
import { SettingsWorkspacePane } from "./settings-rail.tsx"
import { SidePanel } from "./side-panel.tsx"
import { SplitPane } from "./split-view.tsx"
import { StackStrip } from "./stack-strip.tsx"
import { useStore } from "./store.ts"
import { TabStrip, sessionSlotData } from "./tab-strip.tsx"
import { useMode, useTaskColor } from "./task-colors.ts"
import { openTab } from "./task-dialogs.tsx"
import { TermComposer } from "./term-composer.tsx"
import { streamKey } from "./term-contract.ts"
import { TermKeyRow } from "./term-key-row.tsx"
import { ThemeSlot } from "./theme-package/declarative.tsx"
import { packageView } from "./theme-package/package-view.ts"
import { PhoneSlot, ShellData, usePackageDraws } from "./theme-package/phone-slots.tsx"
import { themePackageStore, useActiveThemePackage } from "./theme-package/runtime.ts"
import {
  type NewSessionStart,
  actionDrafts,
  actionKey,
  botGroupFocus,
  launchFocus,
  newSession,
  openNewSessionFor,
  page,
  settingsAt,
  sourceId,
  toast,
} from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DitherWave } from "./ui/dither-wave.tsx"
import {
  CHAT_MAIN,
  HEAD_FLOAT,
  PANE,
  PANE_COVER,
  PLACEHOLDER_BOX,
  TERM_UNDER_CHAT,
  WORKSPACE,
  WORKSPACE_FRAME,
} from "./ui/shell.ts"
import { tpPaneCardClass } from "./ui/theme-package.ts"
import { WelcomePane } from "./welcome-view.tsx"

const NO_FOLDER: NewSessionStart = { ungrouped: true }

type WorkspaceProps = { model: AppModel; narrow: boolean }

function ComposerPane({ model, narrow, seed }: WorkspaceProps & { seed: NewSessionStart }) {
  return (
    <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
      {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
      <div className={PANE}>
        <Suspense fallback={null}>
          <NewSessionView key={composerKey(seed)} model={model} seed={seed} />
        </Suspense>
      </div>
    </main>
  )
}

export function Workspace(props: WorkspaceProps) {
  const drafts = useStore(actionDrafts)
  const active = useStore(newSession)
  return (
    <>
      <CurrentWorkspace {...props} />
      {drafts.map((seed) => (
        <Activity key={actionKey(seed)} mode={active === seed ? "visible" : "hidden"}>
          <ComposerPane {...props} seed={seed} />
        </Activity>
      ))}
    </>
  )
}

function CurrentWorkspace({ model, narrow }: WorkspaceProps) {
  const selection = useStore(model.selection)
  const allTabs = useStore(model.tabs)
  const payload = useStore(model.tasks)
  const remote = useStore(model.remote)
  const reachable = remote.find((row) => row.id === selection.taskId && !row.machine?.stale)
  const task = selectedRow(payload, selection.taskId) ?? reachable ?? null
  const remoteTask = reachable ? undefined : remote.find((row) => row.id === selection.taskId)
  const tabs = task ? (allTabs[task.id] ?? []) : []
  const tabsKnown = task ? task.id in allTabs : false
  const pageOn = useStore(page)
  const groupOn = useStore(botGroupFocus)
  const settingsOpen = useStore(settingsAt)
  const settingsOn = settingsOpen !== null && !narrow
  const taskInk = useTaskColor(task?.id)
  const composing = useStore(newSession)
  const preparing = useSlowSetup(useStore(model.preparing))
  const terminalDue = !!task && !task.archived && task.connector !== "inbox" && awaitsTerminal(task.id)
  const opening = useOpening(task && terminalDue ? task.id : null, tabs.length > 0)
  const tabless = tabsKnown && tabs.length === 0 && !opening.pending
  const launching = useStore(launchFocus)
  const pack = useActiveThemePackage()
  const mode = useMode()
  const paneCard = !narrow ? tpPaneCardClass(pack?.manifest.layout?.frame) : ""
  const view = useStore(narrowView)
  const ownView = useStore(packageView)
  const shell = useContext(ShellData)
  const drawsView = usePackageDraws("package.view")
  const panelOn = view !== "terminal" && narrow && !!task
  const chatPicked = useChatMode(task?.id)
  const chatSide = useStore(chatSidebar)
  const chatReadable = useChatReadable(model, task?.id)
  const bot = isBot(task)
  const phoneBot = narrow && bot
  const chatOn = !!task && (bot ? !panelOn : chatPicked && chatReadable && !chatSide && !narrow)
  const selectedTab = tabs.find((tab) => tab.id === selection.tabId)
  const composerTab = selectedTab?.kind === "engine" ? selectedTab.id : isBot(task) ? botTab(tabs) : undefined
  const tabKind = task && selectedTab ? task.tabStatus?.[selectedTab.id]?.kind : undefined
  const chatKeys = tabKind === "running" || tabKind === "needs-input"
  useEffect(() => {
    let last = model.selection.get()
    openNarrowView(last.taskId, last.tabId)
    return model.selection.subscribe(() => {
      settingsAt.set(null)
      page.set(null)
      newSession.set(null)
      launchFocus.set(null)
      const next = model.selection.get()
      if (next.taskId !== last.taskId && themePackageStore.get().activePack?.manifest.slots?.["package.view"])
        packageView.set(null)
      if (next.taskId !== last.taskId || next.tabId !== last.tabId) openNarrowView(next.taskId, next.tabId)
      last = next
    })
  }, [model])
  useEffect(() => trackNav(model), [model])
  if (settingsOn) {
    return (
      <main key="settings" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME} ${paneCard}`}>
        <SettingsWorkspacePane model={model} section={settingsOpen.section} focus={settingsOpen.focus} />
      </main>
    )
  }
  if (pageOn === "worktrees") {
    return (
      <main key="worktrees" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <Suspense fallback={null}>
          <WorktreesView model={model} />
        </Suspense>
      </main>
    )
  }
  if (pageOn) {
    return (
      <main key="page" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && !(pageOn === "bots" && groupOn) && (
          <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />
        )}
        <PagesHost model={model} page={pageOn} />
      </main>
    )
  }
  if (launching && !composing) {
    return (
      <main key="launch" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <LaunchView model={model} id={launching} />
      </main>
    )
  }
  if (preparing) {
    return (
      <main key="preparing" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <PreparingWorktree title={selectedRow(payload, preparing)?.title} />
      </main>
    )
  }
  if (shell && ownView !== null && drawsView) {
    return (
      <main key="package" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <ThemeSlot
          slot="package.view"
          data={{
            ...shell,
            narrow,
            onShowView: (kind) => {
              if (!task || !(VIEWS as readonly string[]).includes(kind)) return
              packageView.set(null)
              if (narrow) showNarrowView(task.id, selection.tabId, kind as NarrowView)
              else if (kind !== "terminal") showPanel(task.id, kind as PanelKind)
            },
          }}
          fallback={null}
        />
      </main>
    )
  }
  const blank = !narrow && !task && !remoteTask && !!payload && payload.tasks.length + remote.length > 0
  const seed = composing ?? (blank ? NO_FOLDER : null)
  if (seed) return sourceId(seed) ? null : <ComposerPane model={model} narrow={narrow} seed={seed} />
  if (task?.archived) {
    return (
      <main key="archived" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && (
          <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} title={task.title} />} />
        )}
        <div className={PANE}>
          <Suspense fallback={null}>
            <ArchivedPane model={model} task={task} />
          </Suspense>
        </div>
      </main>
    )
  }
  const noTabs = (task: TaskRow) => (
    <div className={PLACEHOLDER_BOX}>
      <p>{t("workspace.noTabs")}</p>
      <Button
        tone="primary"
        onClick={() => void openTab(model, task.id, { kind: "engine" }).catch((e) => toast(String(e), "error"))}
      >
        {task.engine ? t("workspace.startEngine", { engine: task.engine.name }) : t("workspace.startSession")}
      </Button>{" "}
      <Button tone="primary" onClick={() => openNewSessionFor(task)}>
        {t("menu.newTask")}
      </Button>
    </div>
  )
  const session = task
    ? {
        ...sessionSlotData(model, task, tabs, selection.tabId, pack?.manifest, mode, narrow, ownView),
        onSend: (prompt: string) =>
          void model.client
            .request("tab.send", { ...model.engineTarget(task.id), prompt })
            .catch((e) => toast(String(e), "error")),
      }
    : null
  const withBody = (pane: ReactNode) =>
    session && !panelOn ? <ThemeSlot slot="session.body" data={session} fallback={pane} /> : pane
  return (
    <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME} ${paneCard} relative`}>
      {narrow && (
        <PhoneSlot
          slot="phone.sessionHeader"
          fallback={
            <NarrowBackBar
              client={model.client}
              taskId={task?.id}
              tabId={selection.tabId}
              title={task?.title}
              action={task && phoneBot ? <PhoneBotButton model={model} task={task} /> : undefined}
            />
          }
        />
      )}
      {task && !phoneBot && (
        <div className={chatOn || !narrow ? HEAD_FLOAT : "contents"}>
          <TabStrip model={model} task={task} tabs={tabs} narrow={narrow} />
        </div>
      )}
      {task && !task.groupId && <StackStrip model={model} taskId={task.id} />}
      {task?.groupId && <AttemptsStrip model={model} taskId={task.id} groupId={task.groupId} />}
      {withBody(
        <div className={PANE} style={taskInk ? ({ "--task-ink": taskInk } as CSSProperties) : undefined}>
          {task && <DitherWave key={task.id} id={task.id} createdAt={task.createdAt} />}
          {!narrow && !task && !remoteTask && payload && payload.tasks.length + remote.length === 0 && (
            <WelcomePane model={model} />
          )}
          {remoteTask?.machine && (
            <div className={PLACEHOLDER_BOX}>
              <RemoteNotice host={remoteTask.machine.label} onMachines={() => openMachines(model)} />
            </div>
          )}
          {task && opening.shown && !panelOn && !chatOn && (
            <div className={PANE_COVER}>
              <PreparingWorktree title={task.title} opening />
            </div>
          )}
          {task && tabless && !panelOn && !chatOn && task.connector !== "inbox" && noTabs(task)}
          {task && tabless && !panelOn && task.connector === "inbox" && (
            <Suspense fallback={null}>
              <ExternalMessage model={model} taskId={task.id} stamp={task.title} fallback={noTabs(task)} />
            </Suspense>
          )}
          {task && panelOn && (
            <div className="flex min-w-0 flex-1 flex-col">
              <SidePanel model={model} task={task} narrow />
              {view === "chat" && selectedTab?.kind === "engine" && (
                <>
                  <TermComposer model={model} taskId={task.id} tabId={selectedTab.id} />
                  {chatKeys && (
                    <TermKeyRow
                      to={(data) =>
                        void model.client
                          .request("term.input", { stream: streamKey(task.id, selectedTab.id), data })
                          .catch((e) => toast(String(e), "error"))
                      }
                      atMenu={tabKind === "needs-input"}
                    />
                  )}
                </>
              )}
            </div>
          )}
          {task && chatOn && (
            <div key={task.id} className={`${CHAT_MAIN} motion-safe:animate-fade-in`}>
              <Suspense fallback={null}>
                <TranscriptView
                  model={model}
                  task={task}
                  active
                  footer={
                    composerTab ? (
                      <TermComposer
                        key={composerTab}
                        model={model}
                        taskId={task.id}
                        tabId={composerTab}
                        inPackage={{}}
                        faint
                        chat
                        lead
                      />
                    ) : (
                      <span />
                    )
                  }
                />
              </Suspense>
            </div>
          )}
          {task && selection.tabId && tabs.some((tab) => tab.id === selection.tabId) && (
            <div className={panelOn ? "hidden" : chatOn ? TERM_UNDER_CHAT : "flex min-w-0 flex-1"}>
              <SplitPane
                key={`${task.id}::${selection.tabId}`}
                model={model}
                taskId={task.id}
                tab={tabs.find((tab) => tab.id === selection.tabId) ?? tabs[0]}
                shown={!panelOn && !chatOn}
              />
            </div>
          )}
        </div>,
      )}
      {session && <ThemeSlot slot="session.footer" data={session} fallback={null} />}
    </main>
  )
}
