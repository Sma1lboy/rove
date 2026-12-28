import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Activity, type CSSProperties, type ReactNode, Suspense, useContext, useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botTab, chatsAsBot, isConversation } from "../bots/bots.ts"
import { ConversationHead } from "../bots/conversations/conversation-head.tsx"
import { mainChatOf, newConversation } from "../bots/conversations/conversations.ts"
import { NewConversation } from "../bots/conversations/new-conversation.tsx"
import { PhoneBrowserMore, tabName, useLeaveGoneFile, usePhoneBrowserTab } from "../browser/phone-browser-more.tsx"
import { t } from "../i18n/index.ts"
import { worktreeGone } from "../lib/optimistic.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { openMachines } from "../machines/machines-dialog.tsx"
import { RemoteNotice } from "../machines/machines-view.tsx"
import { type AppModel, selectedRow } from "../model.ts"
import { PagesHost } from "../mods/pages-host.tsx"
import { LaunchView } from "../new-session/launches.tsx"
import { awaitsTerminal } from "../new-session/opening-session.ts"
import { PreparingWorktree, useOpening, useSlowSetup } from "../new-session/preparing-worktree.tsx"
import {
  type NarrowView,
  chatAtMenu,
  followNarrowView,
  forgetTrail,
  narrowView,
  openNarrowView,
} from "../panels/panel-layout.ts"
import type { PanelKind } from "../panels/panel-model.ts"
import { showPanel } from "../panels/panel-state.ts"
import { opensInChat } from "../panels/phone-chat-first.ts"
import { followPhonePlace } from "../panels/phone-place.ts"
import { SidePanel } from "../panels/side-panel.tsx"
import { NarrowBackBar, VIEWS, showNarrowView } from "../rail/rail-chrome.tsx"
import { sessionRowMenu } from "../rail/rail-row-handlers.ts"
import { ShareButton } from "../relay/share/share-button.tsx"
import { AttemptsStrip } from "../review/attempts-strip.tsx"
import { hasNoRepo } from "../review/code-home.ts"
import { composerKey } from "../sessions/retry-seed.ts"
import { useMode, useTaskColor } from "../sessions/task-colors.ts"
import { openTab } from "../sessions/task-dialogs.tsx"
import { SettingsWorkspacePane } from "../settings/settings-rail.tsx"
import { PinButton } from "../spaces/pinned/pin-button.tsx"
import { PinnedDock } from "../spaces/pinned/pinned-dock.tsx"
import { SplitPane } from "../split/split-view.tsx"
import { StackStrip } from "../split/stack-strip.tsx"
import { useStore } from "../store.ts"
import { TermComposer } from "../terminal/composer/term-composer.tsx"
import { TermKeyRow } from "../terminal/composer/term-key-row.tsx"
import { TabStrip, sessionSlotData } from "../terminal/tab-strip.tsx"
import { streamKey } from "../terminal/term-contract.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { packageView } from "../theme-package/package-view.ts"
import { PhoneSlot, ShellData, usePackageDraws } from "../theme-package/phone-slots.tsx"
import { themePackageStore, useActiveThemePackage } from "../theme-package/runtime.ts"
import { chatSidebar, useChatMode } from "../transcript/chat-mode.ts"
import { sendPlain } from "../transcript/outbox-store.ts"
import { useWaking } from "../transcript/outbox-store.ts"
import { useChatReadable } from "../transcript/screen-chat.ts"
import {
  type NewSessionStart,
  actionDrafts,
  actionKey,
  botGroupFocus,
  launchFocus,
  newSession,
  openMenu,
  openNewSessionFor,
  page,
  settingsAt,
  sourceId,
  temporarySession,
  toast,
} from "../ui.ts"
import { DitherWave } from "../ui/brand/dither-wave.tsx"
import { tpPaneCardClass } from "../ui/pages/theme-package.ts"
import { PHONE_HEAD_PUSHED, PHONE_HEAD_ROOT, PHONE_UNDER_BARS, PHONE_UNDER_TABS } from "../ui/phone/phone.tsx"
import {
  CHAT_MAIN,
  HEAD_FLOAT,
  HEAD_ROW,
  PAGE_CANVAS,
  PANE,
  PANE_COVER,
  PHONE_BOT_MAIN,
  PHONE_BOT_TOP,
  PLACEHOLDER_BOX,
  TERM_UNDER_CHAT,
  WORKSPACE,
  WORKSPACE_FRAME,
} from "../ui/shell/shell.ts"
import { onNarrowChange } from "./layout.ts"
import {
  ExternalMessage,
  NewSessionView,
  PhoneBotButton,
  PhoneBotHead,
  RestingPane,
  TranscriptView,
  WorktreesView,
} from "./lazy-views.tsx"
import { trackNav } from "./nav-history.ts"
import { WelcomePane } from "./welcome-view.tsx"

const NO_FOLDER: NewSessionStart = { ungrouped: true }

type WorkspaceProps = { model: AppModel; narrow: boolean }

function ComposerPane({ model, narrow, seed }: WorkspaceProps & { seed: NewSessionStart }) {
  const backBar = usePackageDraws("phone.tabs") || temporarySession(seed)
  return (
    <main data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
      {narrow && backBar && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} />} />}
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
  const pageOn = useStore(page)
  const kept = props.narrow && !temporarySession(active) ? active : null
  return (
    <>
      <CurrentWorkspace {...props} composerKept={kept !== null} />
      {kept && (
        <Activity mode={pageOn ? "hidden" : "visible"}>
          <ComposerPane {...props} seed={kept} />
        </Activity>
      )}
      {drafts.map((seed) => (
        <Activity key={actionKey(seed)} mode={active === seed ? "visible" : "hidden"}>
          <ComposerPane {...props} seed={seed} />
        </Activity>
      ))}
    </>
  )
}

function CurrentWorkspace({ model, narrow, composerKept }: WorkspaceProps & { composerKept: boolean }) {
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
  const waking = useWaking(task?.id)
  const composing = useStore(newSession)
  const preparing = useSlowSetup(useStore(model.preparing))
  const starting = useStore(model.opening).has(task?.id ?? "")
  const terminalDue = !!task && !task.archived && task.connector !== "inbox" && (starting || awaitsTerminal(task.id))
  const opening = useOpening(task && terminalDue ? task.id : null, tabs.length > 0, starting)
  const tabless = tabsKnown && tabs.length === 0 && !opening.pending
  const launching = useStore(launchFocus)
  const pack = useActiveThemePackage()
  const mode = useMode()
  const paneCard = !narrow ? tpPaneCardClass(pack?.manifest.layout?.frame) : ""
  const view = useStore(narrowView)
  const ownView = useStore(packageView)
  const shell = useContext(ShellData)
  const drawsView = usePackageDraws("package.view")
  const ownHead = usePackageDraws("phone.sessionHeader")
  const panelOn = view !== "terminal" && narrow && !!task
  const chatPicked = useChatMode(task?.id)
  const chatSide = useStore(chatSidebar)
  const chatReadable = useChatReadable(model, task?.id)
  const bot = chatsAsBot(task)
  const phoneBot = narrow && bot
  const chatOn = !!task && (bot ? !panelOn : chatPicked && chatReadable && !chatSide && !narrow)
  const floatTop = phoneBot && chatOn
  const selectedTab = tabs.find((tab) => tab.id === selection.tabId)
  const browserTab = usePhoneBrowserTab(narrow && view === "browser" ? task?.id : undefined)
  useLeaveGoneFile(model, task?.id, browserTab?.tab)
  const composerTab = selectedTab?.kind === "engine" ? selectedTab.id : chatsAsBot(task) ? botTab(tabs) : undefined
  const drafting = useStore(newConversation) === task?.id && bot && chatOn
  const mainChat = task && (drafting ? task : mainChatOf(payload?.tasks ?? [], task))
  const conversationTitle = drafting ? t("bots.newConversation") : mainChat ? task?.label : undefined
  useEffect(() => {
    let last = model.selection.get()
    openNarrowView(last.taskId, last.tabId, opensInChat(model, last.taskId, last.tabId))
    return model.selection.subscribe(() => {
      const next = model.selection.get()
      if (next.taskId !== last.taskId || !model.fillingTab) {
        settingsAt.set(null)
        page.set(null)
        newSession.set(null)
        launchFocus.set(null)
        newConversation.set(null)
      }
      if (next.taskId !== last.taskId && themePackageStore.get().activePack?.manifest.slots?.["package.view"])
        packageView.set(null)
      followNarrowView(last, next, opensInChat(model, next.taskId, next.tabId))
      last = next
    })
  }, [model])
  useEffect(() => trackNav(model), [model])
  useEffect(() => followPhonePlace(model), [model])
  useEffect(() => onNarrowChange(forgetTrail), [])
  if (settingsOn) {
    return (
      <main
        key="settings"
        data-tp-region="workspace"
        className={`${WORKSPACE} ${WORKSPACE_FRAME} ${PAGE_CANVAS} ${paneCard}`}
      >
        <SettingsWorkspacePane model={model} section={settingsOpen.section} focus={settingsOpen.focus} />
      </main>
    )
  }
  const drawsHead = narrow && !ownHead
  const underTabs = narrow ? PHONE_UNDER_TABS : ""
  const rootPage = drawsHead ? `${PHONE_UNDER_BARS} ${PHONE_HEAD_ROOT}` : underTabs
  const pushedPage = drawsHead ? `${PHONE_UNDER_BARS} ${PHONE_HEAD_PUSHED}` : underTabs
  if (pageOn === "worktrees") {
    return (
      <main
        key="worktrees"
        data-tp-region="workspace"
        className={`${WORKSPACE} ${WORKSPACE_FRAME} ${PAGE_CANVAS} ${pushedPage}`}
      >
        {narrow && <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} page />} />}
        <Suspense fallback={null}>
          <WorktreesView model={model} />
        </Suspense>
      </main>
    )
  }
  if (pageOn) {
    const inGroup = pageOn === "bots" && groupOn
    const root = pageOn === "inbox" || pageOn === "more" || pageOn === "bots"
    return (
      <main
        key="page"
        data-tp-region="workspace"
        className={`${WORKSPACE} ${WORKSPACE_FRAME} ${inGroup ? "" : `${PAGE_CANVAS} ${root ? rootPage : pushedPage}`}`}
      >
        {narrow && !inGroup && (
          <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} root={root} page />} />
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
  if (seed) return sourceId(seed) || composerKept ? null : <ComposerPane model={model} narrow={narrow} seed={seed} />
  if (task && (task.archived || waking || (worktreeGone(task) && !starting))) {
    return (
      <main key="archived" data-tp-region="workspace" className={`${WORKSPACE} ${WORKSPACE_FRAME}`}>
        {narrow && (
          <PhoneSlot slot="phone.sessionHeader" fallback={<NarrowBackBar client={model.client} title={task.title} />} />
        )}
        <div className={PANE}>
          <Suspense fallback={null}>
            <RestingPane model={model} task={task} />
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
        onClick={() =>
          void openTab(model, task.id, { kind: "engine" }).catch((e) => toast(requestErrorText(e), "error"))
        }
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
          void sendPlain(model.client, { ...model.engineTarget(task.id), aside: true }, prompt),
      }
    : null
  const withBody = (pane: ReactNode) =>
    session && !panelOn ? <ThemeSlot slot="session.body" data={session} fallback={pane} /> : pane
  return (
    <main
      data-tp-region="workspace"
      className={`${WORKSPACE} ${WORKSPACE_FRAME} ${paneCard} relative ${floatTop ? PHONE_BOT_MAIN : ""}`}
    >
      {narrow && (
        <div className={floatTop ? PHONE_BOT_TOP : "contents"} data-phone-top={floatTop ? "" : undefined}>
          <PhoneSlot
            slot="phone.sessionHeader"
            fallback={
              <NarrowBackBar
                client={model.client}
                taskId={task?.id}
                tabId={selection.tabId}
                noRepo={hasNoRepo(task)}
                title={browserTab ? tabName(browserTab.tab) : task?.label}
                onTitle={
                  task && !bot && !browserTab
                    ? (e) =>
                        openMenu(
                          e,
                          sessionRowMenu(model, task, undefined, () => {}, true),
                        )
                    : undefined
                }
                extra={
                  task && !bot ? (
                    <>
                      <PinButton model={model} task={task} narrow />
                      <ShareButton model={model} task={task} narrow />
                    </>
                  ) : undefined
                }
                action={
                  task && browserTab ? (
                    <PhoneBrowserMore
                      key={`${task.id} ${selection.tabId}`}
                      model={model}
                      taskId={task.id}
                      tabId={selection.tabId}
                      bot={bot}
                    />
                  ) : task && phoneBot ? (
                    <PhoneBotButton model={model} task={task} />
                  ) : undefined
                }
                center={
                  task && phoneBot && !browserTab ? (
                    <PhoneBotHead key={(mainChat ?? task).id} model={model} task={task} title={conversationTitle} />
                  ) : undefined
                }
              />
            }
          />
        </div>
      )}
      <div className={chatOn || !narrow ? HEAD_ROW : "contents"}>
        {task && !narrow && chatOn && mainChat && (
          <ConversationHead model={model} task={mainChat} title={conversationTitle ?? ""} />
        )}
        {task && !phoneBot && (
          <div className={chatOn || !narrow ? HEAD_FLOAT : "contents"}>
            <TabStrip model={model} task={task} tabs={tabs} narrow={narrow} />
          </div>
        )}
        {task && !task.groupId && <StackStrip model={model} taskId={task.id} />}
        {task?.groupId && <AttemptsStrip model={model} taskId={task.id} groupId={task.groupId} />}
      </div>
      {task && !narrow && <PinnedDock model={model} session={task.id} />}
      {withBody(
        <div className={PANE} style={taskInk ? ({ "--task-ink": taskInk } as CSSProperties) : undefined}>
          {task && !isConversation(task) && <DitherWave key={task.id} id={task.id} createdAt={task.createdAt} />}
          {!narrow && !task && !remoteTask && payload && payload.tasks.length + remote.length === 0 && (
            <WelcomePane model={model} />
          )}
          {remoteTask?.machine && (
            <div className={`${PLACEHOLDER_BOX} w-full`}>
              <RemoteNotice
                model={model}
                host={remoteTask.machine.label}
                alias={remoteTask.machine.id}
                onMachines={() => openMachines(model)}
              />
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
                  <TermComposer
                    key={`${task.id}::${selectedTab.id}`}
                    model={model}
                    taskId={task.id}
                    tabId={selectedTab.id}
                    inPackage={{}}
                    chat
                  />
                  {chatAtMenu(task, selectedTab.id, view) && (
                    <TermKeyRow
                      to={(data) =>
                        void model.client
                          .request("term.input", { stream: streamKey(task.id, selectedTab.id), data })
                          .catch((e) => toast(requestErrorText(e), "error"))
                      }
                      atMenu
                    />
                  )}
                </>
              )}
            </div>
          )}
          {task && chatOn && (
            <div key={task.id} className={CHAT_MAIN}>
              <Suspense fallback={null}>
                {drafting ? (
                  <NewConversation model={model} task={task} />
                ) : (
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
                )}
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
