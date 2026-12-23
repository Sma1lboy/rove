/** @jsxImportSource @opentui/react */

import { existsSync } from "node:fs"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import { engineLaunchArgv } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { remoteKeyForRepo } from "@sma1lboy/rove-core/exec/resolve.ts"
import { taskCwd, taskRepos } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import { DEFAULT_TASK_VENDOR, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { type ReactNode, useMemo, useState } from "react"
import type { QuickTaskResult } from "../component/quick-task-composer"
import { useOptionalKV } from "../context/kv"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useAccessor } from "../lib/use-accessor"
import type { ChildSpawnRequest, QuickForkSource } from "./handoff/quick-fork"
import { EmptyWorkspacePane } from "./panes/empty-workspace-pane"
import { ExternalMessagePane } from "./panes/external-message-pane"
import { WelcomePane } from "./panes/welcome-pane"
import { daemonQueue } from "./queued/held-queue"
import { useViewingReport } from "./sidebar/row-status-sync"
import { TerminalTabs } from "./tabs/TerminalTabs"
import { RemoteTerminalTabs } from "./tabs/remote-terminal-tabs"
import { knownTaskTabs, tabsRevision } from "./tabs/terminal-tabs-shared"

function withPromptLoader(orch: RemoteOrchestrator, task: Task | undefined): TranscriptOrigin | undefined {
  return task?.hasPrompt ? { ...task, loadPrompt: () => orch.taskPrompt(task.id) } : task
}

export function ShowWorkspace(props: {
  task: Task | undefined
  worktree: string | null
  orchestrator: RemoteOrchestrator
  focused: boolean
  onRequestFocus: () => void
  onEditorTabReady: (open: (command: readonly string[], label: string) => void) => void
  onEngineSendReady: (send: (text: string) => boolean) => void
  onEnginePasteReady: (paste: (text: string) => boolean) => void
  onDiffTabReady: (open: (relPath: string, label: string, base?: string) => void) => void
  onSpawnChild: (request: ChildSpawnRequest) => void
  onQuickFork: (repo: string, result: QuickTaskResult, source?: QuickForkSource) => void
  initialPrompt?: string
  onTabVisited?: (taskId: string, tabId: string) => void
  onNewTask?: () => void
  onArchiveTask?: (taskId: string) => void
  onOpenSettings?: (section: SectionId) => void
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const kv = useOptionalKV()
  useAccessor(tabsRevision)
  const engineTabStates = useAccessor(props.orchestrator.engineTabStatesSignal())
  const tasks = useAccessor(props.orchestrator.tasksSignal())
  const localTask = props.worktree && props.task && (props.task.origin?.machineId ?? "local") === "local"
  const viewingTaskId = localTask && props.task ? String(props.task.id) : null
  useViewingReport(viewingTaskId, viewingTaskId ? (knownTaskTabs(kv, viewingTaskId)?.activeId ?? null) : null)
  const [, recheckFolder] = useState(0)
  const queue = useMemo(() => daemonQueue(props.orchestrator.rpc), [props.orchestrator])
  if (!props.worktree) {
    if (!tasks.some((task) => !task.deletion)) return <WelcomePane onQuickTask={props.onQuickFork} />
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.textMuted}>{t("workspace.empty.selectTask")}</text>
      </box>
    )
  }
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
  const path = props.task
    ? taskCwd({ worktreePath: props.worktree, cwdSubpath: props.task.cwdSubpath })
    : props.worktree
  const remoteKey = remoteKeyForRepo(props.task?.repo) ?? remoteKeyForRepo(path)
  if (remoteKey) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <text fg={theme.textMuted}>{t("workspace.empty.remoteUnsupported", { host: remoteKey })}</text>
      </box>
    )
  }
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
        onNewTask={props.onNewTask}
      />
    )
  }
  const known = props.task ? knownTaskTabs(kv, String(props.task.id)) : null
  if (props.task && (known ? known.tabs.length === 0 : !isUngrouped(props.task) && props.task.kind === "dir")) {
    const external = props.task.connector === "inbox"
    const empty = (
      <EmptyWorkspacePane
        taskId={String(props.task.id)}
        focused={props.focused && !external}
        vendor={props.task.vendor}
        command={props.task.command}
        onSpawnChild={props.onSpawnChild}
        onNewTask={props.onNewTask}
      />
    )
    if (!external) return empty
    return (
      <ExternalMessagePane
        taskId={String(props.task.id)}
        stamp={props.task.title}
        rpc={props.orchestrator.rpc}
        focused={props.focused}
        fallback={empty}
      />
    )
  }
  if (path && !existsSync(path)) {
    return (
      <box flexGrow={1} alignItems="center" justifyContent="center" flexDirection="column" gap={1}>
        <text fg={theme.textMuted}>{t("workspace.empty.folderMissing", { path })}</text>
        <text fg={theme.primary} onMouseUp={() => recheckFolder((n) => n + 1)}>
          {t("workspace.empty.recheckFolder")}
        </text>
      </box>
    )
  }
  const taskReposView = props.task ? taskRepos(props.task, tasks) : undefined
  const taskReposIfMulti = taskReposView && taskReposView.length > 1 ? taskReposView : undefined
  return (
    <TerminalTabs
      key={props.task?.id ?? path}
      repos={taskReposIfMulti}
      taskId={props.task?.id ?? path}
      worktree={path}
      repo={props.task?.repo}
      taskKind={props.task?.kind}
      onNewTask={props.onNewTask}
      onArchiveTask={props.onArchiveTask}
      command={engineLaunchArgv({
        command: props.task?.command,
        vendor: props.task?.vendor,
        effort: props.task?.modelEffort,
        model: props.task?.model,
      })}
      vendor={props.task?.vendor ?? DEFAULT_TASK_VENDOR}
      modelEffort={props.task?.modelEffort}
      profile={props.task?.profile}
      focused={props.focused}
      queue={props.task ? queue : undefined}
      onRequestFocus={props.onRequestFocus}
      onEditorTabReady={props.onEditorTabReady}
      onEngineSendReady={props.onEngineSendReady}
      onEnginePasteReady={props.onEnginePasteReady}
      onDiffTabReady={props.onDiffTabReady}
      onSpawnChild={props.onSpawnChild}
      onOpenSettings={props.onOpenSettings}
      onQuickFork={props.onQuickFork}
      initialPrompt={props.initialPrompt}
      hookTabStates={props.task ? engineTabStates.get(props.task.id) : undefined}
      origin={withPromptLoader(props.orchestrator, props.task)}
      taskTitle={props.task?.title}
      taskDispatched={props.task?.dispatcher !== undefined}
      onTabVisited={(tabId) => {
        const taskId = props.task?.id
        if (taskId) props.onTabVisited?.(taskId, tabId)
      }}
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
