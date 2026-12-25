import type { AgentTurnRecord, DaemonOrchestrator, VendorId } from "../contracts/contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { AgentTurnsStore } from "./agent-turns-store.ts"

export interface TurnIngestInput {
  readonly taskId: string
  readonly tabId?: string
  readonly vendor?: string
  readonly transcriptPath?: string
  readonly sessionId?: string
}

export type LatestTurn = Pick<AgentTurnRecord, "id" | "model" | "usage" | "startedAt" | "endedAt"> | undefined

export async function ingestAgentTurns(
  store: AgentTurnsStore,
  runtime: DaemonRuntimeAdapter,
  orch: DaemonOrchestrator,
  input: TurnIngestInput,
): Promise<{ recorded: number; latest: LatestTurn }> {
  const task = orch.getTask(input.taskId)
  const vendor = (input.vendor ?? task?.vendor) as VendorId | undefined
  if (!vendor) return { recorded: 0, latest: undefined }
  const path =
    input.transcriptPath ??
    (input.sessionId && task?.worktreePath
      ? await runtime.sessionTranscript?.(vendor, input.sessionId, task.worktreePath)
      : undefined)
  if (!path) return { recorded: 0, latest: undefined }
  const turns = await runtime.readEngineTurns(vendor, path)
  if (turns.length === 0) return { recorded: 0, latest: undefined }
  const records: AgentTurnRecord[] = turns.map((turn) => ({
    ...turn,
    taskId: input.taskId,
    ...(input.tabId ? { tabId: input.tabId } : {}),
    vendor,
    ...(task?.repo ? { repo: task.repo } : {}),
  }))
  const recorded = await store.record(records)
  const last = records[records.length - 1]
  const latest: LatestTurn = last
    ? { id: last.id, model: last.model, usage: last.usage, startedAt: last.startedAt, endedAt: last.endedAt }
    : undefined
  return { recorded, latest }
}

export function ingestAgentTurnsBestEffort(
  store: AgentTurnsStore | undefined,
  runtime: DaemonRuntimeAdapter,
  orch: DaemonOrchestrator,
  input: TurnIngestInput,
  onDone?: (latest: LatestTurn) => void,
): void {
  if (!store) {
    onDone?.(undefined)
    return
  }
  void ingestAgentTurns(store, runtime, orch, input)
    .then(({ latest }) => onDone?.(latest))
    .catch((err) => {
      logDaemonError("agent-turns-ingest", err)
      onDone?.(undefined)
    })
}
