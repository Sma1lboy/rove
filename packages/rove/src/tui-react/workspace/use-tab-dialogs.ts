import { availableEngineIds } from "@sma1lboy/rove-core/engine/account-detect.ts"
import {
  type ChatForkPlan,
  liveSourceProtocol,
  planChatContinuation,
  planWorktreeHandoff,
} from "@sma1lboy/rove-core/engine/session-handoff-plan.ts"
import { SHELL_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos.ts"
import { setLastActiveVendor } from "@sma1lboy/rove-core/state/vendor-prefs.ts"
import {
  type TabsState,
  type TerminalTab,
  addTab,
  initialShellTabs,
  openCommandTab,
  renameActiveTab,
  tabPtyKeyFor,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { getCurrentBranch } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/paths"
import { type PaneLaunch, listPaneLaunches } from "@sma1lboy/rove-daemon/plugins/pane-command"
import { defaultShell } from "../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../tui/panes/terminal/registry"
import { openPluginPane } from "../../tui/workspace/pane-split"
import {
  type NewChatChoice,
  type NewChatContext,
  type NewChatDestination,
  NewChatDialog,
} from "../component/new-chat-dialog"
import { QuickTaskComposer, type QuickTaskResult } from "../component/quick-task-composer"
import { RenameTaskDialog } from "../component/rename-task-dialog"
import type { useDialog } from "../ui/dialog"
import {
  addForkTab,
  addHandoffTab,
  engineStarted,
  forkFirstTab,
  replaceTabWithHandoff,
  retargetUnstartedEngine,
  unstartedEngineTab,
} from "./fork-chat-tab"
import { type ChildSpawnRequest, type QuickForkSource, quickForkComposerOptions } from "./quick-fork"
import { tabTitle } from "./tab-strip"

export interface NewChatPreset {
  readonly destination?: NewChatDestination
  readonly context?: NewChatContext
}

export function useTabDialogs(deps: {
  dialog: ReturnType<typeof useDialog>
  t: (key: string, params?: Record<string, string>) => string
  state: TabsState
  active: TerminalTab
  vendor: VendorId
  taskId: string
  worktree: string
  taskTitle?: string
  liveTitles: ReadonlyMap<string, string>
  update: (next: TabsState) => void
  pinSession: (s: TabsState, vendor: VendorId | undefined) => TabsState
  activeLeafSize: () => { cols: number; rows: number } | null
  onChooseEngine?: (vendor: VendorId) => void
  onSpawnChild?: (request: ChildSpawnRequest) => void
  onQuickFork?: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  onOpenScratch?: (vendor: VendorId | undefined) => void
  notifyError: (title: string) => void
  sourceDead: () => boolean
  restartActive: () => void
}): {
  requestRename: () => void
  requestNewChat: (preset?: NewChatPreset) => void
  newConversation: (vendor: VendorId) => boolean
  newShell: () => void
} {
  const { dialog, t, state, active, update, pinSession } = deps

  const requestRename = (): void => {
    if (!active) return
    void RenameTaskDialog.show(dialog, tabTitle(active, deps.vendor, deps.liveTitles.get(active.id)), {
      dialogTitle: t("terminal.tab.renameTitle"),
      fieldLabel: t("terminal.tab.renameField"),
      submitLabel: t("terminal.tab.renameSubmit"),
      allowEmpty: true,
    }).then((title) => {
      if (title === undefined) return
      update(renameActiveTab(state, title))
    })
  }

  const notifyRefusal = (plan: ChatForkPlan): void =>
    deps.notifyError(
      plan.kind === "no-transcript"
        ? t("terminal.tab.noTranscriptToHandOff", { engine: plan.engine })
        : t("terminal.tab.nothingToFork"),
    )

  const newConversation = (vendor: VendorId): boolean => {
    const isLive = (tab: TerminalTab): boolean => {
      const pty = getDefaultPtyRegistry().get(tabPtyKeyFor(deps.taskId, tab))
      return pty != null && !pty.killed
    }
    if (engineStarted(state, isLive) && deps.onSpawnChild) {
      deps.onSpawnChild({ parentTaskId: deps.taskId, vendor })
      return true
    }
    const unstarted = unstartedEngineTab(state, isLive)
    update(unstarted ? retargetUnstartedEngine(state, unstarted.id, vendor) : pinSession(addTab(state, vendor), vendor))
    return false
  }

  const newShell = (): void => {
    if (!deps.onSpawnChild) {
      update(openCommandTab(state, [defaultShell()], null))
      return
    }
    deps.onSpawnChild({
      parentTaskId: deps.taskId,
      vendor: deps.vendor,
      title: SHELL_TASK_TITLE,
      tabs: initialShellTabs(defaultShell()),
    })
  }

  const openTabHere = async (choice: NewChatChoice, tabVendor: VendorId, source: VendorId): Promise<void> => {
    const vendor = choice.pick as VendorId
    if (choice.context === "continue") {
      const target = vendor === tabVendor ? source : vendor
      const plan = await planChatContinuation(active, source, target, deps.worktree, deps.taskTitle)
      if (plan.kind === "fork") {
        if (deps.onSpawnChild) {
          deps.onSpawnChild({ parentTaskId: deps.taskId, vendor, tabs: forkFirstTab(vendor, target, plan.sessionId) })
        } else update(pinSession(addForkTab(state, vendor, target, plan.sessionId), target))
      } else if (plan.kind === "handoff") {
        if (deps.sourceDead()) {
          update(pinSession(replaceTabWithHandoff(state, active.id, vendor, plan.prompt), vendor))
          deps.restartActive()
        } else if (deps.onSpawnChild) deps.onSpawnChild({ parentTaskId: deps.taskId, vendor, prompt: plan.prompt })
        else update(pinSession(addHandoffTab(state, vendor, plan.prompt), vendor))
      } else notifyRefusal(plan)
      return
    }
    if (!newConversation(vendor)) deps.onChooseEngine?.(vendor)
    setLastActiveVendor(vendor)
  }

  const forkChildTask = async (
    choice: NewChatChoice,
    source: VendorId,
    engines: readonly VendorId[],
  ): Promise<void> => {
    let repo: string
    try {
      repo = resolveMainRepoRoot(deps.worktree)
    } catch {
      return
    }
    let contextPrompt: string | undefined
    if (choice.context === "continue") {
      const plan = await planWorktreeHandoff(active, source, deps.worktree, deps.taskTitle)
      if (plan.kind !== "handoff") {
        notifyRefusal(plan)
        return
      }
      contextPrompt = plan.prompt
    }
    const vendor = choice.pick as VendorId
    const result = await QuickTaskComposer.show(
      dialog,
      quickForkComposerOptions(repo, engines.length > 0 ? engines : [vendor], vendor, deps.worktree),
    )
    if (result === undefined) return
    deps.onQuickFork?.(repo, contextPrompt ? { ...result, prompt: `${contextPrompt}\n\n${result.prompt}` } : result, {
      taskId: deps.taskId,
      branch: getCurrentBranch(deps.worktree),
    })
  }

  const requestNewChat = (preset: NewChatPreset = {}): void => {
    void (async () => {
      const tabVendor = (active.kind === "engine" ? active.vendor : undefined) ?? deps.vendor
      const source = liveSourceProtocol(active, tabVendor)
      const available = await availableEngineIds()
      let panes: PaneLaunch[] = []
      try {
        panes = listPaneLaunches({
          socketPath: defaultDaemonSocketPath(),
          binPath: ROVE_PRODUCT_NAME,
          taskId: deps.taskId,
        })
      } catch {}
      const choice = await NewChatDialog.show(
        dialog,
        available,
        preset.context === "continue" ? tabVendor : deps.vendor,
        {
          allowShell: true,
          allowScratch: deps.onOpenScratch !== undefined,
          extraChoices: panes.map((p) => ({ key: `pane:${p.pluginId}.${p.paneId}`, label: p.title })),
          initialDestination: preset.destination,
          initialContext: preset.context,
        },
      )
      if (choice === undefined) return
      if (choice.destination === "fork") {
        await forkChildTask(choice, source, available)
        return
      }
      if (choice.destination === "scratch") {
        deps.onOpenScratch?.(choice.pick === "shell" ? undefined : (choice.pick as VendorId))
        return
      }
      const pane = panes.find((p) => `pane:${p.pluginId}.${p.paneId}` === choice.pick)
      if (pane) {
        update(openPluginPane(state, pane.argv, pane.title, pane.placement, undefined, deps.activeLeafSize()))
        return
      }
      if (choice.pick === "shell") {
        newShell()
        return
      }
      await openTabHere(choice, tabVendor, source)
    })()
  }

  return { requestRename, requestNewChat, newConversation, newShell }
}
