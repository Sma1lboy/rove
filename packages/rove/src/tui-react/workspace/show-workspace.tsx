/** @jsxImportSource @opentui/react */
/**
 * Workspace center column: the "select a task" placeholder or the selected
 * task's TerminalTabs. Owns the empty-versus-loaded decision.
 */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { remoteKeyForRepo } from "@sma1lboy/rove-core/exec/resolve.ts"
import { taskCwd, taskRepos } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import { DEFAULT_TASK_VENDOR, type Task, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { ReactNode } from "react"
import type { QuickTaskResult } from "../component/quick-task-composer"
import { useOptionalKV } from "../context/kv"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useAccessor } from "../lib/use-accessor"
import { TerminalTabs } from "./TerminalTabs"
import { EmptyWorkspacePane } from "./empty-workspace-pane"
import { ExternalMessagePane } from "./external-message-pane"
import type { ChildSpawnRequest, QuickForkSource } from "./quick-fork"
import { RemoteTerminalTabs } from "./remote-terminal-tabs"
import { useViewingReport } from "./row-status-sync"
import { knownTaskTabs, tabsRevision } from "./terminal-tabs-shared"
import { WelcomePane } from "./welcome-pane"

export function ShowWorkspace(props: {
  task: Task | undefined
  worktree: string | null
  orchestrator: RemoteOrchestrator
  focused: boolean
  onRequestFocus: () => void
  onEditorTabReady: (open: (command: readonly string[], label: string) => void) => void
  onEngineSendReady: (send: (text: string) => boolean) => void
  /** Paste-only (no submit) sibling of `onEngineSendReady`, for the FileTree `a`
   *  mention. Required so a dropped host wire fails typecheck instead of
   *  silently killing `a`. */
  onEnginePasteReady: (paste: (text: string) => boolean) => void
  onDiffTabReady: (open: (relPath: string, label: string, base?: string) => void) => void
  onSpawnChild: (request: ChildSpawnRequest) => void
  onQuickFork: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  initialPrompt?: string
  /** The user landed on a tab of the selected task; resolve its episodes. */
  onTabVisited?: (taskId: string, tabId: string) => void
  /** ctrl+e's "scratch" destination — open a Scratch task on `vendor`, or a bare shell. */
  onOpenScratch?: (vendor: VendorId | undefined) => void
  /** The ctrl+e picker landed on an engine — persist it and toast the result. */
  onEngineChosen?: (taskId: string, vendor: VendorId) => Promise<void>
  /** Open the Settings page on `section` (a dead engine's "Settings → Engines"). */
  onOpenSettings?: (section: SectionId) => void
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  // Optional: tests and previews mount no KV provider; no provider = tabs
  // unknown, which mounts.
  const kv = useOptionalKV()
  // `knownTaskTabs` reads a module Map React can't see; without this, closing
  // the last tab leaves TerminalTabs mounted over an empty list it can't survive.
  useAccessor(tabsRevision)
  const engineTabStates = useAccessor(props.orchestrator.engineTabStatesSignal())
  const tasks = useAccessor(props.orchestrator.tasksSignal())
  // The daemon decides unseen from what every client shows: this pane shows the
  // selected local task's active tab (a remote task's daemon is another machine's).
  const localTask = props.worktree && props.task && (props.task.origin?.machineId ?? "local") === "local"
  const viewingTaskId = localTask && props.task ? String(props.task.id) : null
  useViewingReport(viewingTaskId, viewingTaskId ? (knownTaskTabs(kv, viewingTaskId)?.activeId ?? null) : null)
  if (!props.worktree) {
    // Zero tasks = brand-new home: teach instead of pointing at an empty sidebar.
    if (!tasks.some((task) => !task.deletion)) return <WelcomePane onQuickTask={props.onQuickFork} />
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.textMuted}>{t("workspace.empty.selectTask")}</text>
      </box>
    )
  }
  // Archiving stopped the task's sessions; mounting its tabs would start them again.
  if (props.task?.archived === true) {
    const taskId = props.task.id
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center" flexDirection="column" gap={1}>
        <text fg={theme.textMuted}>{t("workspace.empty.archived")}</text>
        <text fg={theme.primary} onMouseUp={() => void props.orchestrator.archiveTask(taskId, false)}>
          {t("workspace.empty.unarchive")}
        </text>
      </box>
    )
  }
  // Where the tabs run: the worktree plus the task's own subdirectory, if it has one.
  const path = props.task
    ? taskCwd({ worktreePath: props.worktree, cwdSubpath: props.task.cwdSubpath })
    : props.worktree
  // Remote (`ssh://`) project: the PTY host spawns locally only and
  // `buildEngineSessionLaunch` refuses. Say so instead of letting the refusal
  // throw through render as an uninformative "This pane crashed".
  const remoteKey = remoteKeyForRepo(props.task?.repo) ?? remoteKeyForRepo(path)
  if (remoteKey) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.textMuted}>{t("workspace.empty.remoteUnsupported", { host: remoteKey })}</text>
      </box>
    )
  }
  // A task on another machine: its tabs, KV and engine live there. Mounting the local tab host
  // would spawn an engine on THIS machine in a directory that only exists over there.
  const origin = props.task?.origin && props.task.origin.machineId !== "local" ? props.task.origin : null
  if (origin && props.task) {
    if (origin.stale) {
      return (
        <box flexGrow={1} alignItems="center" justifyContent="center">
          <text fg={theme.textMuted}>{t("tasks.machine.terminalElsewhere", { host: origin.hostLabel })}</text>
        </box>
      )
    }
    return (
      <RemoteTerminalTabs
        taskId={String(props.task.id)}
        machine={origin.machineId}
        host={origin.hostLabel}
        worktree={path ?? ""}
        focused={props.focused}
      />
    )
  }
  // Existing checkouts wait for an explicit start; managed and No folder sessions auto-start.
  const known = props.task ? knownTaskTabs(kv, String(props.task.id)) : null
  if (props.task && (known ? known.tabs.length === 0 : !isUngrouped(props.task) && props.task.kind === "dir")) {
    const external = props.task.connector === "inbox"
    const empty = (
      <EmptyWorkspacePane
        taskId={String(props.task.id)}
        // The message pane owns ⏎ while it shows.
        focused={props.focused && !external}
        vendor={props.task.vendor}
        command={props.task.command}
        onSpawnChild={props.onSpawnChild}
      />
    )
    if (!external) return empty
    return (
      <ExternalMessagePane
        taskId={String(props.task.id)}
        rpc={props.orchestrator.rpc}
        focused={props.focused}
        fallback={empty}
      />
    )
  }
  // Only a task that really spans several repos exposes them; a one-repo sharer launches as before.
  const taskReposView = props.task ? taskRepos(props.task, tasks) : undefined
  const taskReposIfMulti = taskReposView && taskReposView.length > 1 ? taskReposView : undefined
  return (
    // The center column IS the engine: an in-process PTY running the real
    // CLI, never re-rendered by Rove. Keyed by TASK, not path: two tasks can
    // share a directory (two sessions in one checkout), and a path key would carry
    // one task's TabsState into the other's persistKey. PTY reuse is
    // unaffected (registry keys are `taskId::tabId`).
    <TerminalTabs
      key={props.task?.id ?? path}
      repos={taskReposIfMulti}
      taskId={props.task?.id ?? path}
      worktree={path}
      repo={props.task?.repo}
      taskKind={props.task?.kind}
      onOpenScratch={props.onOpenScratch}
      command={engineLaunchArgv({
        command: props.task?.command,
        vendor: props.task?.vendor,
        effort: props.task?.modelEffort,
        model: props.task?.model,
      })}
      vendor={props.task?.vendor ?? DEFAULT_TASK_VENDOR}
      modelEffort={props.task?.modelEffort}
      onChooseEngine={
        props.task
          ? (vendor) => {
              const taskId = props.task?.id
              if (!taskId) return
              // The tab is added locally first under the new engine's label,
              // so a rejected write would look like success; same two toasts
              // as `v` (applyVendorChange).
              void props.onEngineChosen?.(taskId, vendor)
            }
          : undefined
      }
      focused={props.focused}
      onRequestFocus={props.onRequestFocus}
      onEditorTabReady={props.onEditorTabReady}
      onEngineSendReady={props.onEngineSendReady}
      onEnginePasteReady={props.onEnginePasteReady}
      onDiffTabReady={props.onDiffTabReady}
      onSpawnChild={props.onSpawnChild}
      onOpenSettings={props.onOpenSettings}
      onQuickFork={props.onQuickFork}
      initialPrompt={props.initialPrompt}
      // Hook-driven per-tab engine state: the sub-second chip/notification
      // source (polling stays as fallback).
      hookTabStates={props.task ? engineTabStates.get(props.task.id) : undefined}
      taskTitle={props.task?.title}
      taskDispatched={props.task?.dispatcher !== undefined}
      onTabVisited={(tabId) => {
        const taskId = props.task?.id
        if (taskId) props.onTabVisited?.(taskId, tabId)
      }}
      // A confirmed ESC interrupt (hook says running, title says rested) is
      // reported as the `turn-interrupted` the engine's abort path never fires.
      onScreenInput={async (tabId, blocked) => {
        if (props.task) await props.orchestrator.reportScreenInput(props.task.id, tabId, blocked)
      }}
      onEngineInterrupt={(tabId) => {
        const taskId = props.task?.id
        if (taskId) props.orchestrator.reportEngineInterrupt(taskId, tabId)
      }}
    />
  )
}
