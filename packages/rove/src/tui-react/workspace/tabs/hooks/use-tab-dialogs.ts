import type { EnginePinSource } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { liveSourceProtocol, planChatContinuation } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import { SHELL_TASK_TITLE } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { type EnginePick, setLastEnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { pinnedTabSpec } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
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
import { defaultShell } from "../../../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../../../tui/panes/terminal/registry"
import { ContinueEngineDialog } from "../../../component/continue-engine-dialog"
import { QuickTaskComposer, type QuickTaskResult } from "../../../component/quick-task-composer"
import { RenameTaskDialog } from "../../../component/rename-task-dialog"
import { useLatest } from "../../../lib/use-latest"
import type { useDialog } from "../../../ui/dialog"
import { useSessionAction } from "../../actions/use-session-action"
import {
  addForkTab,
  addHandoffTab,
  engineStarted,
  forkFirstTab,
  replaceTabWithHandoff,
  retargetUnstartedEngine,
  unstartedEngineTab,
} from "../../handoff/fork-chat-tab"
import { useHandoffDraft } from "../../handoff/handoff-drafts"
import { type ChildSpawnRequest, type QuickForkSource, quickForkComposerOptions } from "../../handoff/quick-fork"
import { tabTitle } from "../tab-strip"

type TabDialogDeps = {
  dialog: ReturnType<typeof useDialog>
  t: (key: string, params?: Record<string, string>) => string
  state: TabsState
  active: TerminalTab
  vendor: VendorId
  pins?: EnginePinSource
  taskId: string
  worktree: string
  origin?: TranscriptOrigin
  taskTitle?: string
  liveTitles: ReadonlyMap<string, string>
  update: (next: TabsState) => void
  pinSession: (s: TabsState, vendor: VendorId | undefined) => TabsState
  onSpawnChild?: (request: ChildSpawnRequest) => void
  onQuickFork?: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  notifyError: (title: string) => void
  sourceDead: () => boolean
  restartActive: () => void
}

function tabPins({ active, vendor, pins }: TabDialogDeps): EnginePick {
  const own = active.kind === "engine" ? pinnedTabSpec(active, { vendor, ...pins }) : null
  return own ? { model: own.model, modelEffort: own.effort } : { model: pins?.model, modelEffort: pins?.modelEffort }
}

async function runContinueEngineFlow(opts: {
  deps: TabDialogDeps
  latest: { readonly current: TabDialogDeps }
  tabVendor: VendorId
  source: ReturnType<typeof liveSourceProtocol>
  sourceLabel: string
  signal: AbortSignal
  draft: ReturnType<typeof useHandoffDraft>["draft"]
  save: ReturnType<typeof useHandoffDraft>["save"]
}): Promise<void> {
  const { deps, latest, tabVendor, source, sourceLabel, signal, draft, save } = opts
  const replace = deps.sourceDead()
  const choice = await ContinueEngineDialog.show(deps.dialog, {
    signal,
    source: sourceLabel,
    defaultVendor: tabVendor,
    defaultPins: tabPins(deps),
    draft,
    save,
    replace,
    destination: deps.onSpawnChild ? "child" : "tab",
    plan: (vendor) =>
      planChatContinuation(
        deps.active,
        source,
        vendor === tabVendor ? source : vendor,
        deps.worktree,
        deps.taskTitle,
        deps.origin,
      ),
  })
  if (!choice || signal.aborted) return
  const { vendor, plan, pins: picked } = choice
  setLastEnginePick(vendor, picked)
  const pins = { model: picked.model ?? "", modelEffort: picked.modelEffort ?? "" }
  const target = vendor === tabVendor ? source : vendor
  const { state, update, pinSession } = latest.current
  if (plan.kind === "fork") {
    if (deps.onSpawnChild) {
      const tabs = forkFirstTab(vendor, target, plan.sessionId)
      deps.onSpawnChild({ parentTaskId: deps.taskId, vendor, tabs, pins })
    } else update(pinSession(addForkTab(state, vendor, target, plan.sessionId, pins), target))
  } else if (plan.kind === "handoff") {
    if (replace !== latest.current.sourceDead()) {
      save({ vendor, prompt: plan.prompt, pins: picked })
      deps.notifyError(deps.t("quickTask.changed"))
      return
    }
    if (replace) {
      update(pinSession(replaceTabWithHandoff(state, deps.active.id, vendor, plan.prompt, pins), vendor))
      latest.current.restartActive()
    } else if (deps.onSpawnChild)
      deps.onSpawnChild({
        parentTaskId: deps.taskId,
        vendor,
        prompt: plan.prompt,
        pins,
        onSpawnFailure: () => {
          if (!signal.aborted) save({ vendor, prompt: plan.prompt, pins: picked })
        },
      })
    else update(pinSession(addHandoffTab(state, vendor, plan.prompt, pins), vendor))
  }
}

export function useTabDialogs(deps: TabDialogDeps): {
  requestRename: () => void
  requestContinue: () => void
  resumeLabel?: string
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

  const latest = useLatest(deps)
  const tabVendor = (active.kind === "engine" ? active.vendor : undefined) ?? deps.vendor
  const source = liveSourceProtocol(active, tabVendor)
  const session = active.kind === "engine" ? active.sessionId : null
  const key = JSON.stringify([deps.taskId, active.id, session, tabVendor, source, deps.worktree])
  const begin = useSessionAction(key)
  const { draft, save } = useHandoffDraft(key)
  const sourceLabel = () =>
    t("quickTask.from", {
      engine: engineDisplayName(tabVendor),
      title: [deps.taskTitle, active.title || deps.liveTitles.get(active.id) || active.id].filter(Boolean).join(" · "),
    })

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
    void runContinueEngineFlow({
      deps,
      latest,
      tabVendor,
      source,
      sourceLabel: sourceLabel(),
      signal: begin(),
      draft,
      save,
    })
  }

  const requestQuickFork = (): void => {
    void (async () => {
      let repo: string
      try {
        repo = resolveMainRepoRoot(deps.worktree)
      } catch {
        return
      }
      const signal = begin()
      const branch = getCurrentBranch(deps.worktree)
      const result = await QuickTaskComposer.show(dialog, {
        ...quickForkComposerOptions(repo, [tabVendor], tabVendor, deps.worktree),
        defaultPins: tabPins(deps),
        draftKey: `fork/${deps.taskId}`,
        fork: { source: sourceLabel(), signal },
      })
      if (result === undefined || signal.aborted) return
      deps.onQuickFork?.(repo, result, { taskId: deps.taskId, branch })
    })()
  }

  const resumeLabel = draft ? t("quickTask.resume", { engine: engineDisplayName(draft.vendor) }) : undefined
  return { resumeLabel, requestRename, requestContinue, requestQuickFork, newConversation, newShell }
}
