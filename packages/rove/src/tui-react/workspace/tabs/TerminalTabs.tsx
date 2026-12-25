/** @jsxImportSource @opentui/react */

import {
  type EnginePinSource,
  engineLaunchArgv,
  withPinnedSessionId,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { remoteTaskOf } from "../hub-singleton.ts"

import { prefixAction } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import type { SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { repoEnv } from "@sma1lboy/rove-core/engine/core/multi-repo-launch.ts"
import { getCapabilities } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { linkedWorktree } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { resolvePreferredVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import {
  ARCHIVE_ON_LAST_TAB_CLOSE_KEY,
  shouldArchiveOnLastTabClose,
} from "@sma1lboy/rove-core/state/sidebar/sidebar-archive.ts"
import { engineTabSpawnFor, pinnedTabSpec } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { shellTabInput } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import type { TabSpawn } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import {
  type EngineTab,
  type TabsState,
  cycleTab,
  gotoTab,
  initialShellTabs,
  initialTabs,
  isTabSplit,
  rehydrateTabs,
  selectTab,
  setTabSessionId,
  setTabSplit,
  tabCwdFor,
  tabPtyKeyFor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { buildDiffReview } from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import type { TaskRepoView } from "@sma1lboy/rove-daemon/task-tree.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { terminalDrawsKitty } from "../../../tui/lib/terminal-graphics"
import { warmHostedShell } from "../../../tui/panes/terminal/pty-hosted"
import { defaultShell } from "../../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import type { HookTabState } from "../../../tui/workspace/turn-state-merge"
import { EngineHookReadiness } from "../../component/engine-hook-readiness"
import type { QuickTaskResult } from "../../component/quick-task-composer"
import { bindByIds } from "../../context/keybindings"
import { useKV } from "../../context/kv"
import { useNotifications } from "../../context/notifications"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { useLatest } from "../../lib/use-latest"
import { PreviewScreen } from "../../ops/preview"
import { useDialog } from "../../ui/dialog"
import type { ChildSpawnRequest, QuickForkSource } from "../handoff/quick-fork"
import type { HeldQueue } from "../queued/held-queue"
import { QueuedLine } from "../queued/queued-line"
import { noteAnswerInput, useTabRowStatus } from "../sidebar/row-status-sync"
import { TerminalSplit } from "./TerminalSplit"
import { activeLeafCells } from "./active-leaf-size"
import type { PaneFocus } from "./hooks/use-active-leaf"
import { useTabClose } from "./hooks/use-tab-close"
import { useTabDialogs } from "./hooks/use-tab-dialogs"
import { useTabHandoffs } from "./hooks/use-tab-handoffs"
import { useTabHydration, useTabNaming } from "./hooks/use-tab-lifecycle"
import { useTabNotices } from "./hooks/use-tab-notices"
import { useTabRequests } from "./hooks/use-tab-requests"
import { useTabStripMenu } from "./hooks/use-tab-strip-menu"
import { useTabTurnState } from "./hooks/use-tab-turn-state"
import { offerReopenClosedTab } from "./tab-reopen-toast"
import { TabStrip } from "./tab-strip"
import { ensureTabReservation, releaseTabReservation, tabsLoaded, taskTabsView } from "./tabs-sync"
import { reportTabsDelta, setTaskTabs, shellScratchTasks, tabsByTask, tabsRevision } from "./terminal-tabs-shared"

export interface TerminalTabsProps {
  taskId: string
  worktree: string
  repo?: string
  repos?: readonly TaskRepoView[]
  taskKind?: "task" | "dir"
  onNewTask?: () => void
  onArchiveTask?: (taskId: string) => void
  onOpenSettings?: (section: SectionId) => void
  command: readonly string[]
  vendor: VendorId
  pins?: EnginePinSource
  profile?: string
  onEditorTabReady?: (open: (command: readonly string[], label: string) => void) => void
  onEngineSendReady?: (send: (text: string) => boolean) => void
  onEnginePasteReady?: (paste: (text: string) => boolean) => void
  onDiffTabReady?: (open: (relPath: string, label: string, base?: string) => void) => void
  onSpawnChild?: (request: ChildSpawnRequest) => void
  onQuickFork?: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  initialPrompt?: string
  hookTabStates?: ReadonlyMap<string, HookTabState>
  origin?: TranscriptOrigin
  taskTitle?: string
  taskDispatched?: boolean
  onTabVisited?: (tabId: string) => void
  onEngineInterrupt?: (tabId: string) => void
  onScreenInput?: (tabId: string, blocked: boolean) => Promise<void>
  focused: boolean
  onRequestFocus?: () => void
  queue?: HeldQueue
}

export function TerminalTabs(props: TerminalTabsProps): ReactNode {
  const { theme } = useTheme()
  const dialog = useDialog()
  const notif = useNotifications()
  const kv = useKV()
  const t = useT()
  const persistKey = terminalTabsKey(props.taskId)

  const propsRef = useLatest(props)

  const pinSession = (s: TabsState, vendor: VendorId | undefined): TabsState => {
    const base = vendor ? engineLaunchArgv({ vendor, effort: props.pins?.modelEffort }) : props.command
    const { sessionId } = withPinnedSessionId(base, vendor ?? props.vendor)
    return setTabSessionId(s, s.activeId, sessionId)
  }

  const rehydratedRef = useRef(false)
  const initState = (): TabsState => {
    const existing = tabsByTask.get(props.taskId) ?? taskTabsView(props.taskId)
    const saved = existing ?? (tabsLoaded() ? null : (kv.get(persistKey, null) as TabsState | null))
    const fromDaemon = saved && Array.isArray(saved.tabs) ? rehydrateTabs(saved, [defaultShell()]) : null
    rehydratedRef.current = fromDaemon !== null
    if (fromDaemon) return fromDaemon
    return shellScratchTasks.delete(props.taskId)
      ? initialShellTabs(defaultShell())
      : pinSession(initialTabs(), undefined)
  }

  const [state, setState] = useState<TabsState>(initState)
  const stateRef = useLatest(state)

  const update = (next: TabsState): void => {
    reportTabsDelta(propsRef.current.taskId, stateRef.current.tabs, next.tabs)
    const shown = setTaskTabs(propsRef.current.taskId, next, stateRef.current)
    stateRef.current = shown
    setState(shown)
  }

  useEffect(() => {
    const taskId = props.taskId
    if (!tabsByTask.has(taskId)) {
      const shown = setTaskTabs(taskId, stateRef.current)
      stateRef.current = shown
      setState(shown)
    }
    ensureTabReservation(taskId)
    const off = tabsRevision.subscribe(() => {
      const live = tabsByTask.get(taskId)
      if (!live || live === stateRef.current) return
      stateRef.current = live
      setState(live)
    })
    return () => {
      off()
      releaseTabReservation(taskId)
    }
  }, [props.taskId])

  const updateRef = useLatest(update)

  const activeLeafSize = () => activeLeafCells(stateRef.current, propsRef.current.taskId)
  const activeLeafSizeRef = useLatest(activeLeafSize)

  const engineTabSpawn = (tab: EngineTab): TabSpawn => {
    const pinned = pinnedTabSpec(tab, { vendor: props.vendor, ...props.pins })
    const base = pinned ? engineLaunchArgv(pinned) : props.command
    const live = getDefaultPtyRegistry().has(tabPtyKeyFor(props.taskId, tab))
    return engineTabSpawnFor(stateRef.current, tab, base, {
      live,
      shell: defaultShell(),
      prompt: propsRef.current.initialPrompt,
      task: {
        id: props.taskId,
        kind: props.taskKind,
        vendor: tab.vendor ?? props.vendor,
        ...(props.profile && (!tab.vendor || tab.vendor === props.vendor) ? { profile: props.profile } : {}),
        repo: props.repo,
        repos: props.repos,
      },
      worktreePath: props.worktree,
      inlineImages: terminalDrawsKitty(),
    })
  }
  const engineTabSpawnRef = useLatest(engineTabSpawn)

  const [resetToken, setResetToken] = useState(0)

  const hydrating = useTabHydration(rehydratedRef.current, { stateRef, propsRef, update })

  const { sendToEngine } = useTabHandoffs({
    stateRef,
    propsRef,
    update,
    engineTabSpawnRef,
    bumpResetToken: () => setResetToken((n) => n + 1),
  })

  useEffect(() => {
    warmHostedShell(props.worktree)
  }, [props.worktree])

  const active = state.tabs.find((tab) => tab.id === state.activeId) ?? state.tabs[0]

  useTabNaming({ stateRef, propsRef, update })

  const { liveTitles, turnVendors } = useTabTurnState({
    taskId: props.taskId,
    worktree: props.worktree,
    vendor: props.vendor,
    state,
    hookTabStates: props.hookTabStates,
    taskTitle: props.taskTitle,
    taskDispatched: props.taskDispatched,
    notif,
    update,
    onEngineInterrupt: props.onEngineInterrupt,
    onScreenInput: props.onScreenInput,
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: fires only on a real activeId transition; `notif`/`taskId` are stable for this component's lifetime.
  useEffect(() => {
    notif.markRead(props.taskId, state.activeId)
    propsRef.current.onTabVisited?.(state.activeId)
  }, [state.activeId])

  const activeSpawn = (): TabSpawn =>
    active.kind === "command"
      ? {
          command: active.command,
          ...(active.purpose !== "editor" && active.command.length === 1 && active.command[0] === defaultShell()
            ? {
                initialInput: shellTabInput(
                  props.taskId,
                  active.id,
                  props.worktree,
                  props.repos && repoEnv(props.repos),
                ),
              }
            : {}),
        }
      : active.kind === "content"
        ? { command: [] }
        : engineTabSpawn(active)

  const resumeTriedRef = useRef(new Set<string>())

  const tabClose = useTabClose({
    stateRef,
    propsRef,
    updateRef,
    active,
    pinSession,
    bumpResetToken: () => setResetToken((n) => n + 1),
    resumeTriedRef,
    notifyCannotCloseLast: (tabId) =>
      notif.notify({ kind: "error", taskId: props.taskId, tabId, title: t("terminal.tab.cannotCloseLast") }),
    onLastTabClosed: () => {
      if (shouldArchiveOnLastTabClose(kv.get(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, false), propsRef.current.taskKind)) {
        propsRef.current.onArchiveTask?.(propsRef.current.taskId)
      }
    },
    onActiveClosed: (closed, index, last) => {
      const archives = shouldArchiveOnLastTabClose(
        kv.get(ARCHIVE_ON_LAST_TAB_CLOSE_KEY, false),
        propsRef.current.taskKind,
      )
      if (last && archives) return
      offerReopenClosedTab(
        { notif, t, kv, taskId: propsRef.current.taskId, vendor: propsRef.current.vendor },
        closed,
        index,
      )
    },
  })
  const tabCloseRef = useLatest(tabClose)

  const engineDeadRef = useRef(false)
  const { resumeLabel, requestRename, requestContinue, requestQuickFork, newConversation, newShell } = useTabDialogs({
    dialog,
    t,
    state,
    active,
    vendor: props.vendor,
    pins: props.pins,
    taskId: props.taskId,
    origin: props.origin,
    taskTitle: props.taskTitle,
    worktree: props.worktree,
    liveTitles,
    update,
    pinSession,
    onSpawnChild: remoteTaskOf(props.taskId) ? undefined : props.onSpawnChild,
    onQuickFork: props.onQuickFork,
    notifyError: (title) => notif.notify({ kind: "error", taskId: props.taskId, tabId: active.id, title }),
    sourceDead: () => engineDeadRef.current,
    restartActive: tabClose.retryActive,
  })

  const { engineExit, usageLimit } = useTabNotices({
    taskId: props.taskId,
    tab: active,
    hook: props.hookTabStates?.get(active.id),
    retry: tabClose.retryActive,
    requestContinue,
    requestNewTask: () => props.onNewTask?.(),
    onOpenSettings: props.onOpenSettings,
  })
  engineDeadRef.current = engineExit !== undefined

  const openNewConversationRef = useLatest(() => newConversation(resolvePreferredVendor()))
  const openNewShellRef = useLatest(newShell)
  const continueInEngineRef = useLatest(requestContinue)

  const [paneFocus, setPaneFocus] = useState<PaneFocus | null>(null)
  useTabRequests({
    stateRef,
    propsRef,
    updateRef,
    tabCloseRef,
    activeLeafSizeRef,
    openNewConversationRef,
    openNewShellRef,
    continueInEngineRef,
    focusPane: setPaneFocus,
  })

  useBindings(() => ({
    enabled: props.focused,
    bindings: bindByIds({
      "chat.tab.new": prefixAction(() => props.onNewTask?.()),
      "chat.tab.fork": prefixAction(requestContinue),
      "chat.tab.cycle-next": prefixAction(() => update(cycleTab(state, 1))),
      "chat.tab.cycle-prev": prefixAction(() => update(cycleTab(state, -1))),
      "chat.tab.goto": (_evt, slot) => update(gotoTab(state, slot ?? 0)),
      "chat.fork.new": prefixAction(requestQuickFork),
    }),
  }))

  const activeStatus = useTabRowStatus(props.taskId, active.id)
  const activeIsSplit = isTabSplit(active.splitTree)
  const spawn = activeSpawn()
  useBindings(() => ({
    enabled: props.focused && !activeIsSplit,
    bindings: bindByIds({
      "chat.tab.close": prefixAction(() => tabClose.closeActive()),
      "chat.tab.rename": prefixAction(requestRename),
    }),
  }))

  const tabMenu = useTabStripMenu({
    origin: props.origin,
    taskId: props.taskId,
    vendor: props.vendor,
    worktree: props.worktree,
    tabs: state.tabs,
    activeId: state.activeId,
    select: (tabId) => update(selectTab(stateRef.current, tabId)),
    rename: requestRename,
    continueEngine: requestContinue,
    closeActive: () => tabClose.closeActive(),
  })

  return (
    <box ref={tabMenu.anchorRef} flexDirection="column" flexGrow={1}>
      <TabStrip
        taskId={props.taskId}
        tabs={state.tabs}
        activeId={state.activeId}
        onSelect={(tabId) => update(selectTab(state, tabId))}
        onContextMenu={tabMenu.openForTab}
        vendor={props.vendor}
        liveTitles={liveTitles}
        turnVendors={turnVendors}
      />
      {active.kind === "engine" ? (
        <EngineHookReadiness
          key={active.id}
          vendor={active.vendor ?? props.vendor}
          hookSessionId={props.hookTabStates?.get(active.id)?.sessionId}
        />
      ) : null}
      {props.queue && active.kind === "engine" ? (
        <QueuedLine
          key={`queued-${active.id}`}
          taskId={props.taskId}
          tabId={active.id}
          queue={props.queue}
          status={activeStatus}
        />
      ) : null}
      {resumeLabel ? (
        <box flexDirection="row" paddingLeft={1} flexShrink={0}>
          <text fg={theme.primary} onMouseUp={requestContinue}>{`[ ${resumeLabel} ]`}</text>
        </box>
      ) : null}
      {hydrating ? (
        <box flexGrow={1} paddingLeft={1} paddingTop={1}>
          <text fg={theme.textMuted}>{t("terminal.restoring")}</text>
        </box>
      ) : active.kind === "content" ? (
        <PreviewScreen
          worktree={props.worktree}
          relPath={active.relPath}
          base={active.base}
          remote={remoteTaskOf(props.taskId) ?? linkedWorktree(props.worktree)}
          focused={props.focused}
          onClose={() => tabClose.closeExited(active.id)}
          review={buildDiffReview(kv, props.taskId, sendToEngine)}
        />
      ) : (
        <TerminalSplit
          tabKey={tabPtyKeyFor(props.taskId, active)}
          cwd={tabCwdFor(active, props.worktree)}
          command={spawn.command}
          initialInput={spawn.initialInput}
          firstMessage={spawn.firstMessage}
          engineBin={spawn.engineBin}
          engineVendor={spawn.engineVendor}
          terminalPresentation={
            active.kind === "engine" ? getCapabilities(active.vendor ?? props.vendor)?.terminalPresentation : undefined
          }
          onUserInput={active.kind === "engine" ? (data) => noteAnswerInput(data, props.taskId, active.id) : undefined}
          splitTree={active.splitTree ?? null}
          focusPane={paneFocus?.tabId === active.id ? paneFocus : null}
          engineExit={engineExit}
          usageLimit={usageLimit}
          onSplitChange={(next) => update(setTabSplit(state, active.id, next))}
          onExit={tabClose.handleActiveExit}
          resetToken={resetToken}
          focused={props.focused}
          onRequestFocus={props.onRequestFocus}
          engineTitle={active.title ?? active.autoTitle ?? null}
        />
      )}
      {tabMenu.overlay}
    </box>
  )
}
