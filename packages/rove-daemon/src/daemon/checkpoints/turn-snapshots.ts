import { type OpenTurn, type TurnEdge, tabKey } from "../activity/open-turns.ts"
import {
  type CheckpointOrchestrator,
  type CheckpointRecord,
  END_SLACK_MS,
  follows,
} from "../contracts/checkpoint-contracts.ts"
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
  if (!orch.canCheckpoint(taskId, { recent: true })) return
  const { ownerId, sharerIds } = orch.checkpointScope(taskId, { recent: true })
  const job = queue.crediting(ownerId, runningIn(edge.running, sharerIds), (by) =>
    orch.takeCheckpoint(taskId, {
      tabId,
      who: tabKey(taskId, tabId),
      now: new Date(edge.at),
      kind: edge.kind,
      ...(by ? { by } : {}),
    }),
  )
  queue.schedule(ownerId, job)
}

export function checkpointBefore(
  all: readonly CheckpointRecord[],
  who: string,
  messageAt: number,
  sent: readonly number[] = [],
): CheckpointRecord | undefined {
  const away = (c: CheckpointRecord) => Math.abs(Date.parse(c.at) - messageAt)
  const anothers = (c: CheckpointRecord) => sent.some((at) => Math.abs(Date.parse(c.at) - at) < away(c))
  const [start] = all
    .filter((c) => c.kind === "start" && c.who === who && away(c) <= SAME_MESSAGE_MS && !anothers(c))
    .sort((a, b) => away(a) - away(b))
  if (start) return start
  const i = all.findLastIndex((c) => Date.parse(c.at) <= messageAt)
  if (all.slice(0, i + 1).findLast((c) => c.who === who)?.kind === "start") return undefined
  const next = all[i + 1]
  return !next || follows(all[i], next) ? all[i] : undefined
}

export function checkpointAfter(
  all: readonly CheckpointRecord[],
  who: string,
  turn: { readonly from: number; readonly to: number },
  nextAt?: number,
  sent: readonly number[] = [],
): CheckpointRecord | undefined {
  const startOf = (at: number) => {
    const found = checkpointBefore(all, who, at, sent)
    return found?.kind === "start" && found.who === who ? found : undefined
  }
  const start = startOf(turn.from)
  const found = nextAt === undefined ? undefined : startOf(nextAt)
  const next = found?.n === start?.n ? undefined : found
  if (!start) return next
  const inTime = ({ n, at }: CheckpointRecord) =>
    nextAt === undefined || (next ? n <= next.n : Date.parse(at) <= nextAt)
  const since = all.filter((c) => c.who === who && c.n > start.n && inTime(c))
  const end = since.findIndex((c) => Date.parse(c.at) >= turn.to - END_SLACK_MS)
  if (end < 0) return next
  const ended = since.slice(end)
  const goneOn = ended.findIndex((c) => c.kind !== undefined && c.kind !== "end")
  return goneOn < 0 ? ended.at(-1) : ended[Math.max(0, goneOn - 1)]
}
