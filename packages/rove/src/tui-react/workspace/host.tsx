/** @jsxImportSource @opentui/react */

import { useRenderer } from "@opentui/react"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { isNarrowWidth } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import {
  DEFAULT_WORKING_BORDER,
  WORKING_BORDER_KEY,
  normalizeWorkingBorder,
} from "@sma1lboy/rove-core/state/prefs/working-border.ts"
import { isValidElement, useEffect, useRef, useState } from "react"
import { PrefixHud } from "../component/prefix-hud"
import { ToastOverlay } from "../component/toast-overlay"
import { useWhatsNewDialog } from "../component/whats-new-dialog"
import { useFocus } from "../context/focus"
import { useKV } from "../context/kv"
import { useNotifications } from "../context/notifications"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { lazyPage } from "../lib/lazy-page"
import { PaneErrorBoundary } from "../lib/pane-error-boundary"
import { RenderProfiler } from "../lib/render-profiler"
import { useDaemonNotices } from "../lib/use-daemon-notices"
import { useTaskColor } from "../lib/use-task-color"
import { useTerminalSize } from "../lib/use-terminal-size"
import { useWelcomeDialog } from "../onboarding/host"
import { PageServicesProvider } from "../pages/services"
import { useSidebarHostState } from "../panes/sidebar/use-sidebar-host-state.tsx"
import { useDialog } from "../ui/dialog"
import { DialogConfirm } from "../ui/dialog-confirm"
import { useWorkspaceTaskActions } from "./actions/host-task-actions"
import { openTaskWorktreeFor } from "./actions/open-task-worktree"
import { selfRefreshAction } from "./actions/self-refresh-action"
import { useQuickFork } from "./handoff/quick-fork"
import { useDaemonState } from "./hooks/use-daemon-state"
import { useEditorHandles } from "./hooks/use-editor-handles"
import { useFilesPane, useFilesPaneActions } from "./hooks/use-files-pane"
import { useHostNotifiers } from "./hooks/use-host-notifiers"
import { useIssueChat } from "./hooks/use-issue-chat"
import { usePrCheckNotifier } from "./hooks/use-pr-check-notifier"
import { useScratchShell } from "./hooks/use-scratch-shell"
import { useWorkspaceSelection } from "./hooks/use-workspace-selection"
import { useWorkspaceKeybindings } from "./host-keybindings"
import { type BootDialogs, openTaskOnTab, useHostPagesRender, useHostPagesState, useNewTaskPage } from "./host-pages"
import { useAttention } from "./inbox/use-attention"
import { useInboxHost } from "./inbox/use-inbox-host"
import { TopBar } from "./panes/files-button"
import { FullWindowPage, useHostBanner } from "./panes/host-banner"
import { WorkspaceFrame } from "./panes/host-footer"
import { NarrowBackBar } from "./panes/narrow-back-bar"
import { runningPaneTitle } from "./panes/running-pane-chrome"
import { WorkspacePaneFrame } from "./panes/workspace-frame"
import { ShowWorkspace } from "./show-workspace"
import { useWaitingBotsSync } from "./sidebar/bot-waiting"
import { HostSidebarMount } from "./sidebar/host-sidebar-mount"
import { useOwnerActivity, useRowStatusSync } from "./sidebar/row-status-sync"
import { useSidebarResizeGesture } from "./sidebar/sidebar-resize-gesture"
import { SidebarResizeGrip } from "./sidebar/sidebar-resize-grip"
import { useSidebarCollapsed, useSidebarWidth } from "./sidebar/use-sidebar-layout"
import { useTabsSync } from "./tabs/tabs-sync"
import { activeTabIdFor, forgetTaskTabs, setUiEventReporter } from "./tabs/terminal-tabs-shared"

const LazyHostFilesPane = lazyPage(() => import("./panes/host-files-pane").then((m) => m.HostFilesPane))

export function WorkspaceRoot(props: { orchestrator: RemoteOrchestrator } & BootDialogs) {
  const { theme } = useTheme()
  const inactiveBorder = theme.borderActive
  const dialog = useDialog()
  const kv = useKV()
  const focus = useFocus()
  const dims = useTerminalSize()
  const sidebarWidth = useSidebarWidth()
  const [sidebarCollapsed] = useSidebarCollapsed()
  const sidebarResize = useSidebarResizeGesture({
    width: sidebarWidth.width,
    onResize: sidebarWidth.pinLive,
    onRelease: sidebarWidth.pin,
    onReset: sidebarWidth.reset,
  })
  const renderer = useRenderer()
  const notif = useNotifications()
  const orch = props.orchestrator
  useDaemonNotices(orch, notif.notify, dialog)

  const { tasks, engineState, engineLifecycle, engineTabState, inboxItems, taskJobs, rowTokens, worktreeChanges } =
    useDaemonState(orch)

  const [searchActive, setSearchActive] = useState(false)

  const t = useT()

  const { notifyError, notifyInfo, notifyNeedsInput, notifyWorktreeGone } = useHostNotifiers({ notif, t })

  const { selectedId, setSelectedId, selectedTask, activeTaskId, selectTask, activateTask, backToPreviousTask } =
    useWorkspaceSelection({
      orch,
      tasks,
      narrow: isNarrowWidth(dims.width),
      focusWorkspace: () => focus.setFocused("workspace"),
      kv,
      notifyWorktreeGone,
      notifyError,
      onSelectedLeft: () => void (newTaskPage.request === null && taskActions.createTask()),
    })
  const worktree = selectedTask?.worktreePath || null
  const workingFlow =
    selectedId !== null &&
    engineState?.get(selectedId)?.state === "running" &&
    normalizeWorkingBorder(kv.get(WORKING_BORDER_KEY, DEFAULT_WORKING_BORDER)) === "flow"
  const taskInk = useTaskColor(selectedId)

  const { sortMode, toggleSortMode, moveMode, setMoveMode, onLocalMergeRequest } = useSidebarHostState({
    kv,
    tasks,
    focusSidebar: () => focus.setFocused("sidebar"),
    notify: notifyInfo,
  })

  const inbox = useInboxHost({
    orchestrator: orch,
    items: inboxItems,
    tasks,
    kv,
    dialog,
    selectedId,
    selectTask,
    openAutomations: () => pages.openPage("automations"),
    focusWorkspace: () => focus.setFocused("workspace"),
    notifyError,
  })

  const { jumpToNextAttention } = useAttention({
    tasks,
    engineState,
    engineTabState,
    inboxItems: inbox.availableItems,
    selectedId,
    kv,
    notif,
    openAttention: inbox.openItem,
    noTasksMessage: t("workspace.attention.none"),
  })

  usePrCheckNotifier({ tasks, notif })

  const taskActions = useWorkspaceTaskActions({
    orchestrator: orch,
    tasks: () => tasks,
    dialog,
    notifyError,
    notifyInfo,
    notifyNeedsInput,
    onTaskUnarchived: (id) => openTaskOnTab(pages.closePage, activateTask)(id),
    t,
    selectedId: () => selectedId,
    setSelectedId,
    selectedTask: () => selectedTask,
    activateTask,
    forgetTaskTabs: (id) => forgetTaskTabs(kv, id),
    startWithPrompt: (repo, start) => quickFork.onQuickFork(repo, { ...start, attachments: [], attempts: 1 }),
    openScratch: (vendor, prompt, pick) => scratch.openScratchShell(vendor, prompt, pick),
    promptNewTask: (repo, repos, opts) => newTaskPage.prompt(repo, repos, opts),
  })

  const editor = useEditorHandles({ orchestrator: orch, worktree, selectedId, focus, notifyError, activateTask })

  const quickFork = useQuickFork(orch, {
    selectedId,
    selectTask: setSelectedId,
    enterTask: activateTask,
    notifyError,
    notify: notifyInfo,
    t,
  })

  const scratch = useScratchShell({
    orchestrator: orch,
    enterTask: (id) => void activateTask(id),
    notifyError,
    seedPrompt: quickFork.seedPrompt,
  })

  const filesPane = useFilesPane({
    kv,
    focus,
    narrow: isNarrowWidth(dims.width),
    onTooNarrow: () => notifyInfo(t("workspace.filesTooNarrow")),
  })
  const filesActions = useFilesPaneActions({
    onOpenFile: (relPath) => void editor.onOpenFile(relPath),
    onOpenDiff: editor.onOpenDiff,
    onMention: editor.onMention,
  })

  useEffect(() => {
    setUiEventReporter((kind, taskId, detail) => orch.reportUiEvent(kind, taskId, detail))
    return () => setUiEventReporter(null)
  }, [orch])
  useTabsSync(orch.tabs, orch.connectionStateSignal())
  useRowStatusSync(orch.rowStatus, orch.connectionStateSignal())
  useOwnerActivity(orch.rowStatus)
  useWaitingBotsSync(orch)

  const pages = useHostPagesState(focus, props)
  const newTaskPage = useNewTaskPage(pages, () => focus.setFocused("workspace"))
  useWhatsNewDialog(pages.whatsNewFrom, pages.closeWhatsNew)
  useWelcomeDialog(pages.welcome, pages.closeWelcome)
  const selectedTabId = selectedId === null ? null : activeTabIdFor(selectedId)
  const issueChat = useIssueChat(orch, {
    selectTask: setSelectedId,
    enterTask: activateTask,
    closeKanban: pages.closePage,
    notifyError,
    notifyInfo,
  })

  const pageRender = useHostPagesRender({
    orchestrator: orch,
    pages,
    newTask: newTaskPage,
    focus,
    dialog,
    kv,
    dims,
    selectedTask,
    activeTaskId,
    tasks,
    engineState,
    activateTask,
  })

  const openTaskWorktree = (id: string): void =>
    openTaskWorktreeFor(id, { tasks, ensureWorktree: orch.ensureWorktree.bind(orch), notifyError })

  const cursorTaskIdRef = useRef<() => string | null>(() => null)

  const banner = useHostBanner(orch)
  const refreshRove = (): void => {
    void selfRefreshAction(
      {
        orchestrator: orch,
        renderer,
        confirm: () =>
          DialogConfirm.show(
            dialog,
            t("update.refresh.confirmTitle"),
            t("update.refresh.confirmBody"),
            t("common.cancel"),
            t("update.refresh.confirmLabel"),
          ).then((ok) => ok === true),
        notifyError,
        t,
      },
      banner.refresh.inputs,
    )
  }

  useWorkspaceKeybindings({
    focus,
    dialog,
    pages,
    filesPaneVisible: filesPane.open && pages.nav === "terminal" && pageRender.showSidebar && pageRender.showContent,
    searchActive,
    selectedId,
    cursorTaskId: () => cursorTaskIdRef.current(),
    openTaskWorktree,
    createTask: () => void taskActions.createTask(),
    renameBranch: (id) => void taskActions.renameBranch(id),
    cycleVendor: (id) => void taskActions.cycleVendor(id),
    toggleFiles: filesPane.toggle,
    jumpToNextAttention,
    backToPreviousTask: () => {
      if (!backToPreviousTask()) notifyInfo(t("workspace.noPreviousTask"))
    },
    openInbox: inbox.show,
    reportProblem: scratch.reportProblem,
    paletteSearch: {
      orchestrator: orch,
      tasks,
      openTask: openTaskOnTab(pages.closePage, (id) => {
        if (!tasks.find((task) => task.id === id)?.archived) return activateTask(id)
        selectTask(id)
        focus.setFocused("workspace")
      }),
    },
    createPR: () => void editor.onCreatePR(),
    createPRFor: editor.onCreatePRFor,
    fixChecksFor: editor.onFixChecks,
    syncBaseFor: (id) => void taskActions.syncBase(id),
    enterMoveMode: () => {
      const target = selectedId ?? tasks[0]?.id
      if (!target) return
      focus.setFocused("sidebar")
      setSelectedId(String(target))
      setMoveMode(true)
    },
    toggleSortMode,
    refresh: { available: banner.refresh.available, run: refreshRove },
  })

  const activePane = dialog.stack.length > 0 ? null : focus.focused

  const fullWindow = pageRender.settingsPage ?? pageRender.fullWindowPage
  const contentPageType = isValidElement(pageRender.contentPage) ? pageRender.contentPage.type : null
  if (fullWindow)
    return (
      <FullWindowPage banner={banner.element} background={theme.background}>
        <PaneErrorBoundary region="page">{fullWindow}</PaneErrorBoundary>
      </FullWindowPage>
    )

  const sidebarElement = pageRender.showSidebar ? (
    <RenderProfiler id="sidebar">
      <PaneErrorBoundary region="sidebar" width={pageRender.showContent ? sidebarWidth.width : dims.width}>
        <HostSidebarMount
          terminalWidth={dims.width}
          showContent={pageRender.showContent}
          recentTask={pageRender.recentTask}
          tasks={tasks}
          selectedId={selectedId}
          selectTask={selectTask}
          activateTask={activateTask}
          daemon={{
            engineState,
            engineTabState,
            engineLifecycle,
            taskJobs,
            rowTokens,
            worktreeChanges,
          }}
          actions={taskActions}
          pages={pages}
          focus={focus}
          inbox={inbox}
          update={banner.update}
          onFixChecks={editor.onFixChecks}
          onResolveConflicts={editor.onResolveConflicts}
          runAgain={quickFork.runAgain}
          openScratch={scratch.openScratchShell}
          activePane={activePane}
          usage={orch.usageSnapshotSignal()}
          usageVendor={selectedTask?.vendor}
          sortMode={sortMode}
          moveMode={moveMode}
          exitMoveMode={() => setMoveMode(false)}
          onLocalMergeRequest={onLocalMergeRequest}
          onSearchActiveChange={setSearchActive}
          cursorTaskIdRef={cursorTaskIdRef}
          openTaskWorktree={openTaskWorktree}
          t={t}
        />
      </PaneErrorBoundary>
    </RenderProfiler>
  ) : null

  return (
    <WorkspaceFrame
      orchestrator={orch}
      banner={banner.element}
      sidebar={pageRender.showContent ? sidebarElement : null}
      topBar={
        isNarrowWidth(dims.width) ? undefined : (
          <TopBar files={pageRender.contentPage == null && pageRender.showContent ? filesPane : null} />
        )
      }
      overlays={
        <>
          <ToastOverlay onOpenTask={inbox.openTask} />
          <PrefixHud left={1} width={sidebarWidth.width - 2} />
          {pageRender.showSidebar && pageRender.showContent && !sidebarCollapsed ? (
            <SidebarResizeGrip width={sidebarWidth.width} onGripDown={sidebarResize.onGripDown} />
          ) : null}
        </>
      }
      activeTaskId={selectedId}
      activeTabId={selectedTabId}
      onPaneDrag={sidebarResize.onPaneDrag}
      onPaneRelease={sidebarResize.onPaneRelease}
    >
      {!pageRender.showContent ? sidebarElement : null}

      {pageRender.showContent ? (
        <WorkspacePaneFrame
          workingFlow={workingFlow && !pageRender.contentPage}
          taskInk={pageRender.contentPage ? undefined : taskInk}
          focused={focus.focused === "workspace"}
          inactiveBorder={inactiveBorder}
          title={
            workingFlow && selectedTask && !pageRender.contentPage
              ? runningPaneTitle(selectedTask.title, t("workspace.inbox.state.running"))
              : undefined
          }
          onActivate={() => focus.setFocused("workspace")}
        >
          {isNarrowWidth(dims.width) ? <NarrowBackBar onBack={() => focus.setFocused("sidebar")} /> : null}
          <PaneErrorBoundary region="workspace" resetKeys={[selectedId, contentPageType]}>
            {pageRender.contentPage ? (
              <PageServicesProvider value={{ startIssueChat: issueChat.start }}>
                {pageRender.contentPage}
              </PageServicesProvider>
            ) : (
              <RenderProfiler id="workspace">
                <ShowWorkspace
                  task={selectedTask}
                  worktree={worktree}
                  orchestrator={orch}
                  focused={activePane === "workspace"}
                  onRequestFocus={() => focus.setFocused("workspace")}
                  onEditorTabReady={editor.onEditorTabReady}
                  onEngineSendReady={editor.onEngineSendReady}
                  onEnginePasteReady={editor.onEnginePasteReady}
                  onDiffTabReady={editor.onDiffTabReady}
                  onSpawnChild={quickFork.onSpawnChild}
                  onQuickFork={quickFork.onQuickFork}
                  initialPrompt={quickFork.initialPromptFor(selectedTask?.id)}
                  onTabVisited={inbox.resolveVisited}
                  onNewTask={() => void taskActions.createTask(selectedTask?.repo)}
                  onArchiveTask={(id) => void taskActions.archiveTask(id)}
                  onOpenSettings={pages.openSettings}
                />
              </RenderProfiler>
            )}
          </PaneErrorBoundary>
        </WorkspacePaneFrame>
      ) : null}

      {filesPane.open && pageRender.contentPage == null && pageRender.showSidebar && pageRender.showContent ? (
        <LazyHostFilesPane
          sidebarWidth={sidebarWidth.width}
          worktree={worktree}
          prBaseRef={selectedTask?.prStatus?.baseRef}
          focused={activePane === "files"}
          actions={filesActions}
          noRepo={worktree !== null && worktreeChanges?.get(worktree) === "no-repo"}
          remoteHost={
            selectedTask?.origin && selectedTask.origin.machineId !== "local"
              ? selectedTask.origin.hostLabel
              : undefined
          }
          remote={
            selectedTask?.origin && selectedTask.origin.machineId !== "local" && !selectedTask.origin.stale
              ? { machine: selectedTask.origin.machineId, taskId: String(selectedTask.id) }
              : linkedWorktree(selectedTask?.worktreePath)
          }
        />
      ) : null}
    </WorkspaceFrame>
  )
}
