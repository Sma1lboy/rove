import type { EngineActivityDetail } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { STOP, scanJsonlFromEnd } from "../../history/transcript-tail.ts"
import { findRolloutFile } from "./session-files"

const TURN_EDGES = ["task_started", "turn_started", "task_complete", "turn_complete", "turn_aborted"]

function lastTurnFailure(record: Record<string, unknown>): EngineActivityDetail | typeof STOP | undefined {
  const event = record.payload
  if (record.type !== "event_msg" || !isObject(event) || !TURN_EDGES.includes(String(event.type))) return undefined
  const error = event.error
  if (!isObject(error) || typeof error.message !== "string" || !error.message.trim()) return STOP
  return {
    failure: error.codex_error_info === "usage_limit_exceeded" ? "rate_limit" : "other",
    note: error.message.trim(),
  }
}

export async function readCodexTurnFailure(session: {
  readonly id?: string
  readonly transcriptPath?: string
}): Promise<EngineActivityDetail | null> {
  const path = session.transcriptPath ?? (session.id ? await findRolloutFile(session.id) : undefined)
  return path ? ((await scanJsonlFromEnd(path, lastTurnFailure, TURN_EDGES)).value ?? null) : null
}
