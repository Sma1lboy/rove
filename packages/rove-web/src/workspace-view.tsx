import { type CSSProperties, type ReactNode, Suspense, useContext, useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { AttemptsStrip } from "./attempts-strip.tsx"
import { chatSidebar, useChatMode } from "./chat-mode.ts"
import { t } from "./i18n/index.ts"
import { LaunchView } from "./launches.tsx"
import { ArchivedPane, ExternalMessage, NewSessionView, TranscriptView, WorktreesView } from "./lazy-views.tsx"
import { openMachines } from "./machines-dialog.tsx"
import { RemoteNotice } from "./machines-view.tsx"
import { type AppModel, selectedRow } from "./model.ts"
import { trackNav } from "./nav-history.ts"
import { PagesHost } from "./pages-host.tsx"
import { type NarrowView, narrowView, openNarrowView } from "./panel-layout.ts"
import type { PanelKind } from "./panel-model.ts"
import { showPanel } from "./panel-state.ts"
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
import { type NewSessionStart, launchFocus, newSession, openNewSessionFor, page, settingsAt, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DitherWave } from "./ui/dither-wave.tsx"
import { FlowRing } from "./ui/flow-ring.tsx"
import { CHAT_HEAD_FLOAT, CHAT_MAIN, PANE, PLACEHOLDER_BOX, WORKSPACE, WORKSPACE_FRAME } from "./ui/shell.ts"
import { tpPaneCardClass } from "./ui/theme-package.ts"
import { WelcomePane } from "./welcome-view.tsx"

const NO_FOLDER: NewSessionStart = { ungrouped: true }

export function Workspace({ model, narrow }: { model: AppModel; narrow: boolean }) {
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
  const settingsOpen = useStore(settingsAt)
  const settingsOn = settingsOpen !== null && !narrow
  const taskInk = useTaskColor(task?.id)
  const working = task?.rowStatus?.kind === "running"
  const composing = useStore(newSession)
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
  const chatOn = chatPicked && chatReadable && !chatSide && !narrow && !!task
  const selectedTab = tabs.find((tab) => tab.id === selection.tabId)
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
      <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME} ${paneCard}`}>
        <SettingsWorkspacePane model={model} section={settingsOpen.section} focus={settingsOpen.focus} />
      </main>
    )
  }
  if (pageOn === "worktrees") {
    return (
      <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <Suspense fallback={null}>
          <WorktreesView model={model} />
        </Suspense>
      </main>
    )
  }
  if (pageOn) {
    return (
      <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <PagesHost model={model} page={pageOn} />
      </main>
    )
  }
  if (launching && !composing) {
    return (
      <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
        <LaunchView model={model} id={launching} />
      </main>
    )
  }
  if (shell && ownView !== null && drawsView) {
    return (
      <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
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
  if (seed) {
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
  if (task?.archived) {
    return (
      <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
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
        variant="filled"
        onClick={() => void openTab(model, task.id, { kind: "engine" }).catch((e) => toast(String(e), "error"))}
      >
        {task.engine ? t("workspace.startEngine", { engine: task.engine.name }) : t("workspace.startSession")}
      </Button>{" "}
      <Button variant="filled" onClick={() => openNewSessionFor(task)}>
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
    <main
      data-tp-region="workspace"
      className={`${WORKSPACE} ${WORKSPACE_FRAME} ${paneCard} ${chatOn ? "relative" : ""}`}
    >
      {narrow && (
        <PhoneSlot
          slot="phone.sessionHeader"
          fallback={
            <NarrowBackBar client={model.client} taskId={task?.id} tabId={selection.tabId} title={task?.title} />
          }
        />
      )}
      {task && (
        <div className={chatOn ? CHAT_HEAD_FLOAT : "contents"}>
          <TabStrip model={model} task={task} tabs={tabs} narrow={narrow} />
        </div>
      )}
      {task && !task.groupId && <StackStrip model={model} taskId={task.id} />}
      {task?.groupId && <AttemptsStrip model={model} taskId={task.id} groupId={task.groupId} />}
      {withBody(
        <div className={PANE} style={taskInk ? ({ "--task-ink": taskInk } as CSSProperties) : undefined}>
          {working && !chatOn && !narrow && <FlowRing />}
          {task && <DitherWave key={task.id} id={task.id} createdAt={task.createdAt} />}
          {!narrow && !task && !remoteTask && payload && payload.tasks.length + remote.length === 0 && (
            <WelcomePane model={model} />
          )}
          {remoteTask?.machine && (
            <div className={PLACEHOLDER_BOX}>
              <RemoteNotice host={remoteTask.machine.label} onMachines={() => openMachines(model)} />
            </div>
          )}
          {task && tabsKnown && tabs.length === 0 && !panelOn && task.connector !== "inbox" && noTabs(task)}
          {task && tabsKnown && tabs.length === 0 && !panelOn && task.connector === "inbox" && (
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
            <div className={CHAT_MAIN}>
              <Suspense fallback={null}>
                <TranscriptView
                  model={model}
                  task={task}
                  active
                  footer={
                    selectedTab?.kind === "engine" ? (
                      <TermComposer model={model} taskId={task.id} tabId={selectedTab.id} inPackage={{}} faint />
                    ) : (
                      <span />
                    )
                  }
                />
              </Suspense>
            </div>
          )}
          {task && selection.tabId && tabs.some((tab) => tab.id === selection.tabId) && (
            <div className={`min-w-0 flex-1 ${panelOn || chatOn ? "hidden" : "flex"}`}>
              <SplitPane
                key={`${task.id}::${selection.tabId}`}
                model={model}
                taskId={task.id}
                tab={tabs.find((tab) => tab.id === selection.tabId) ?? tabs[0]}
              />
            </div>
          )}
        </div>,
      )}
      {session && <ThemeSlot slot="session.footer" data={session} fallback={null} />}
    </main>
  )
}
