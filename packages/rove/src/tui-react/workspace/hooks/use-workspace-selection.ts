import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { readLastActiveTaskId } from "@sma1lboy/rove-core/state/sidebar/last-active.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { aliasedKeys, isUnderKey } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import { useEffect, useRef, useState } from "react"
import { defaultShell } from "../../../tui/panes/terminal/pty-types"
import { getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import { useT } from "../../i18n"
import { useAccessorWhile } from "../../lib/use-accessor"
import { useLatest } from "../../lib/use-latest"
import { forgetTaskTabs, knownTaskTabs, reviveEmptiedTabs } from "../tabs/terminal-tabs-shared"
import {
  activateWorkspaceTask,
  activationErrorMessage,
  firstSelectableTask,
  previousTaskTarget,
} from "./use-task-selection"

export interface WorktreeGoneEvent {
  readonly taskId: string
  readonly title: string
  readonly branch: string
  readonly closed: number
}

export interface WorkspaceSelection {
  readonly selectedId: string | null
  readonly setSelectedId: (id: string | null) => void
  readonly selectedTask: Task | undefined
  readonly activeTaskId: string | null
  readonly selectTask: (id: string) => void
  readonly activateTask: (id: string, onActivated?: () => void) => Promise<void>
  readonly backToPreviousTask: () => boolean
}

function reconcileTaskLifecycle(
  tasks: readonly Task[],
  kv: TabsSnapshotKv,
  liveTaskIdsRef: { current: ReadonlySet<string> },
  worktreePathsRef: { current: ReadonlyMap<string, string> },
  notifyWorktreeGone?: (event: WorktreeGoneEvent) => void,
): void {
  const next = new Set<string>(tasks.filter((task) => !task.deletion).map((task) => task.id))
  const registry = getDefaultPtyRegistry()
  const aliased = aliasedKeys(tasks.filter((task) => !task.deletion))
  for (const id of liveTaskIdsRef.current) {
    if (next.has(id)) continue
    registry.releaseWhere(
      (key) => (key === id || key.startsWith(`${id}::`)) && !aliased.some((base) => isUnderKey(key, base)),
    )
  }
  liveTaskIdsRef.current = next
  const paths = new Map<string, string>()
  for (const task of tasks) paths.set(task.id, task.worktreePath)
  for (const [id, prevPath] of worktreePathsRef.current) {
    const now = paths.get(id)
    if (now === "" && prevPath !== "") {
      const closed = knownTaskTabs(kv, id)?.tabs.length ?? 0
      registry.releaseWhere((key) => key === id || key.startsWith(`${id}::`))
      forgetTaskTabs(kv, id)
      const task = tasks.find((candidate) => candidate.id === id)
      if (task?.worktreeRemoved) continue
      notifyWorktreeGone?.({
        taskId: id,
        title: task?.title ?? id,
        branch: task?.branch ?? "",
        closed,
      })
    }
  }
  worktreePathsRef.current = paths
}

function reconcileSelectedTask(ctx: {
  orch: RemoteOrchestrator
  tasks: readonly Task[]
  activeTaskId: string | null
  selectedId: string | null
  focusWorkspace: () => void
  setSelectedId: (id: string | null) => void
  focusRestoredRef: { current: boolean }
  userPickedRef: { current: boolean }
  bootFocusRef: { current: boolean }
  liveSelectedRef: { current: string | null }
  parkedRef: { current: boolean }
  onSelectedLeft?: () => void
}): void {
  const { orch, tasks, activeTaskId, selectedId, setSelectedId } = ctx
  if (!ctx.focusRestoredRef.current && activeTaskId && tasks.some((task) => task.id === activeTaskId)) {
    ctx.focusRestoredRef.current = true
    if (!ctx.userPickedRef.current && selectedId !== activeTaskId) {
      setSelectedId(activeTaskId)
      return
    }
  }
  if (
    !ctx.bootFocusRef.current &&
    !ctx.userPickedRef.current &&
    selectedId &&
    tasks.some((task) => task.id === selectedId)
  ) {
    ctx.bootFocusRef.current = true
    ctx.focusWorkspace()
  }
  if (selectedId !== null) ctx.parkedRef.current = false
  const selected = selectedId ? tasks.find((task) => task.id === selectedId) : undefined
  const wasLive = selectedId !== null && ctx.liveSelectedRef.current === selectedId
  const live = selected !== undefined && selected.archived !== true && !selected.deletion
  ctx.liveSelectedRef.current = live ? selectedId : null
  if (wasLive && !live) {
    ctx.parkedRef.current = true
    setSelectedId(null)
    // silent-catch-ok: focus bookkeeping; the task is gone either way.
    if (orch.activeTaskSignal()() === selectedId) void orch.setActiveTask(null).catch(() => {})
    ctx.onSelectedLeft?.()
    return
  }
  const chosen = ctx.userPickedRef.current || ctx.focusRestoredRef.current
  if (selected && !selected.deletion && (chosen || !selected.archived)) return
  if (selectedId === null && ctx.parkedRef.current) return
  setSelectedId(firstSelectableTask(tasks, activeTaskId, readLastActiveTaskId())?.id ?? null)
}

export function useWorkspaceSelection(args: {
  readonly orch: RemoteOrchestrator
  readonly tasks: readonly Task[]
  readonly narrow: boolean
  readonly focusWorkspace: () => void
  readonly kv: TabsSnapshotKv
  readonly notifyWorktreeGone?: (event: WorktreeGoneEvent) => void
  readonly notifyError?: (message: string) => void
  readonly onSelectedLeft?: () => void
}): WorkspaceSelection {
  const { orch, tasks, kv } = args
  const t = useT()
  const [selectedId, setSelectedId] = useState<string | null>(() => orch.activeTaskSignal()() ?? readLastActiveTaskId())

  const focusRestoredRef = useRef(false)
  const userPickedRef = useRef(false)
  const bootFocusRef = useRef(false)
  const activeTaskId = useAccessorWhile(
    orch.activeTaskSignal(),
    args.narrow || selectedId === null || (!userPickedRef.current && !focusRestoredRef.current),
  )
  const liveSelectedRef = useRef<string | null>(null)
  const previousIdRef = useRef<string | null>(null)
  const parkedRef = useRef(false)
  const onSelectedLeftRef = useLatest(args.onSelectedLeft)
  useEffect(() => {
    reconcileSelectedTask({
      orch,
      tasks,
      activeTaskId,
      selectedId,
      focusWorkspace: args.focusWorkspace,
      setSelectedId,
      focusRestoredRef,
      userPickedRef,
      bootFocusRef,
      liveSelectedRef,
      parkedRef,
      onSelectedLeft: onSelectedLeftRef.current,
    })
  }, [orch, tasks, activeTaskId, selectedId, args.focusWorkspace])

  const notifyWorktreeGoneRef = useLatest(args.notifyWorktreeGone)
  const liveTaskIdsRef = useRef<ReadonlySet<string>>(new Set())
  const worktreePathsRef = useRef<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    reconcileTaskLifecycle(tasks, kv, liveTaskIdsRef, worktreePathsRef, notifyWorktreeGoneRef.current)
  }, [tasks, kv])

  const activationGenerationRef = useRef(0)
  const selectedIdRef = useLatest(selectedId)
  const tasksRef = useLatest(tasks)

  function selectTask(id: string): void {
    activationGenerationRef.current++
    commitSelection(id)
  }

  function commitSelection(id: string): void {
    userPickedRef.current = true
    const current = selectedIdRef.current
    if (current === id) {
      if (orch.activeTaskSignal()() !== id)
        // silent-catch-ok: focus bookkeeping, see above.
        void orch.setActiveTask(id).catch((error) => console.error("[rove workspace] setActiveTask failed:", error))
      return
    }
    if (current !== null) previousIdRef.current = current
    selectedIdRef.current = id
    setSelectedId(id)
    // silent-catch-ok: same focus-bookkeeping write as above.
    void orch.setActiveTask(id).catch((error) => console.error("[rove workspace] setActiveTask failed:", error))
    orch.reportUiEvent("task.opened", id)
  }

  async function activateTask(id: string, onActivated?: () => void): Promise<void> {
    const generation = ++activationGenerationRef.current
    reviveEmptiedTabs(kv, id, defaultShell())
    const activated = await activateWorkspaceTask(
      {
        getTask: (taskId) => tasksRef.current.find((task) => task.id === taskId),
        ensureWorktree: (taskId) => orch.ensureWorktree(taskId),
        selectTask: commitSelection,
        focusWorkspace: args.focusWorkspace,
        reportError: (error) => {
          console.error("[rove workspace] task.ensureWorktree failed:", error)
          args.notifyError?.(activationErrorMessage(error, t))
        },
        isCurrent: () => activationGenerationRef.current === generation,
      },
      id,
    )
    if (activated && activationGenerationRef.current === generation) onActivated?.()
  }

  function backToPreviousTask(): boolean {
    const id = previousTaskTarget(tasks, previousIdRef.current, selectedId)
    if (id === null) return false
    void activateTask(id)
    return true
  }

  const selectedTask = selectedId ? tasks.find((task) => task.id === selectedId) : undefined
  return { selectedId, setSelectedId, selectedTask, activeTaskId, selectTask, activateTask, backToPreviousTask }
}
