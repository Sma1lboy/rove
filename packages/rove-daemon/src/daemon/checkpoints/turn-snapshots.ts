import { type OpenTurn, type TurnEdge, tabKey } from "../activity/open-turns.ts"
import { type CheckpointOrchestrator, type CheckpointRecord, follows } from "../contracts/checkpoint-contracts.ts"
import type { CheckpointQueue } from "./checkpoint-queue.ts"

const SAME_MESSAGE_MS = 30_000

export function runningIn(turns: readonly OpenTurn[], sharerIds: readonly string[]): string[] {
  return turns.filter((turn) => sharerIds.includes(turn.taskId)).map((turn) => tabKey(turn.taskId, turn.tabId))
}

export function snapshotTurn(
  orch: Pick<CheckpointOrchestrator, "canCheckpoint" | "checkpointScope" | "takeCheckpoint">,
  queue: CheckpointQueue,
  edge: TurnEdge,
): void {
  const { taskId, tabId } = edge
  if (!orch.canCheckpoint(taskId)) return
  const { ownerId, sharerIds } = orch.checkpointScope(taskId)
  const job = queue.crediting(ownerId, runningIn(edge.running, sharerIds), (by) =>
    orch.takeCheckpoint(taskId, {
      tabId,
      who: tabKey(taskId, tabId),
      now: new Date(edge.at),
      ...(edge.kind === "start" ? { kind: "start" } : {}),
      ...(by ? { by } : {}),
    }),
  )
  queue.schedule(ownerId, job)
}

export function checkpointBefore(
  all: readonly CheckpointRecord[],
  who: string,
  messageAt: number,
): CheckpointRecord | undefined {
  const away = (c: CheckpointRecord) => Math.abs(Date.parse(c.at) - messageAt)
  const [start] = all
    .filter((c) => c.kind === "start" && c.who === who && away(c) <= SAME_MESSAGE_MS)
    .sort((a, b) => away(a) - away(b))
  if (start) return start
  const i = all.findLastIndex((c) => Date.parse(c.at) <= messageAt)
  const next = all[i + 1]
  return !next || follows(all[i], next) ? all[i] : undefined
}
