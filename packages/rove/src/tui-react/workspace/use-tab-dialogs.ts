import { availableEngineIds } from "@sma1lboy/rove-core/engine/account-detect.ts"
import {
  type ChatForkPlan,
  liveSourceProtocol,
  planChatContinuation,
} from "@sma1lboy/rove-core/engine/session-handoff-plan.ts"
import { SHELL_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos.ts"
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
import { defaultShell } from "../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../tui/panes/terminal/registry"
import { ContinueEngineDialog } from "../component/continue-engine-dialog"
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
  onSpawnChild?: (request: ChildSpawnRequest) => void
  onQuickFork?: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  notifyError: (title: string) => void
  sourceDead: () => boolean
  restartActive: () => void
}): {
  requestRename: () => void
  requestContinue: () => void
  requestQuickFork: () => void
  newConversation: (vendor: VendorId) => void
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

  const newConversation = (vendor: VendorId): void => {
    const isLive = (tab: TerminalTab): boolean => {
      const pty = getDefaultPtyRegistry().get(tabPtyKeyFor(deps.taskId, tab))
      return pty != null && !pty.killed
    }
    if (engineStarted(state, isLive) && deps.onSpawnChild) {
      deps.onSpawnChild({ parentTaskId: deps.taskId, vendor })
      return
    }
    const unstarted = unstartedEngineTab(state, isLive)
    update(unstarted ? retargetUnstartedEngine(state, unstarted.id, vendor) : pinSession(addTab(state, vendor), vendor))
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

  const requestContinue = (): void => {
    void (async () => {
      const tabVendor = (active.kind === "engine" ? active.vendor : undefined) ?? deps.vendor
      const source = liveSourceProtocol(active, tabVendor)
      const vendor = await ContinueEngineDialog.show(dialog, await availableEngineIds(), tabVendor)
      if (vendor === undefined) return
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
    })()
  }

  const requestQuickFork = (): void => {
    void (async () => {
      let repo: string
      try {
        repo = resolveMainRepoRoot(deps.worktree)
      } catch {
        return
      }
      const engines = await availableEngineIds()
      const result = await QuickTaskComposer.show(
        dialog,
        quickForkComposerOptions(repo, engines.length > 0 ? engines : [deps.vendor], deps.vendor, deps.worktree),
      )
      if (result === undefined) return
      deps.onQuickFork?.(repo, result, { taskId: deps.taskId, branch: getCurrentBranch(deps.worktree) })
    })()
  }

  return { requestRename, requestContinue, requestQuickFork, newConversation, newShell }
}
