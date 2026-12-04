import type {
  AttentionInboxItem,
  EngineLifecycleMap,
  EngineTabStateMap,
  TaskEngineState,
  TaskJobState,
  WorktreeChangesMap,
} from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import type { RowTokenMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { useAccessor, useAccessorEqual } from "../lib/use-accessor"
import { sameHostTabView } from "./engine-tab-view"
import { useMergedTasks } from "./hub-singleton"

export interface UseDaemonStateResult {
  tasks: readonly Task[]
  engineState: ReadonlyMap<string, TaskEngineState>
  engineLifecycle: EngineLifecycleMap
  engineTabState: EngineTabStateMap
  inboxItems: readonly AttentionInboxItem[]
  taskJobs: ReadonlyMap<string, TaskJobState>
  rowTokens: RowTokenMap
  worktreeChanges: WorktreeChangesMap | null
}

export function useDaemonState(orchestrator: RemoteOrchestrator): UseDaemonStateResult {
  const tasks = useMergedTasks(orchestrator)
  const engineState = useAccessor(orchestrator.engineStateSignal())
  const engineLifecycle = useAccessor(orchestrator.engineLifecycleSignal())
  const engineTabState = useAccessorEqual(orchestrator.engineTabStatesSignal(), sameHostTabView)
  const inboxItems = useAccessor(orchestrator.attentionInboxSignal())
  const taskJobs = useAccessor(orchestrator.taskJobsSignal())
  const rowTokens = useAccessor(orchestrator.rowTokensSignal())
  const worktreeChanges = useAccessor(orchestrator.worktreeChangesSignal())

  return {
    tasks,
    engineState,
    engineLifecycle,
    engineTabState,
    inboxItems,
    taskJobs,
    rowTokens,
    worktreeChanges,
  }
}
