import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { AgentTurn } from "../../core/agent-turn.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds.ts"
import { followJsonl, startOfNthLast } from "../../history/transcript-tail.ts"
import { codexUsageToSnapshot } from "./usage.ts"

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0
}

interface Draft {
  turnId: string
  startedAt: number
  model?: string
  contextWindow?: number
  input: number
  cachedInput: number
  output: number
  sawUsage: boolean
}

interface TurnState {
  readonly out: AgentTurn[]
  readonly drafts: Map<string, Draft>
  sessionId: string
  openTurnId: string
}

const KEEP_TURNS = 64

function newTurnState(fallbackSessionId = ""): TurnState {
  return { out: [], drafts: new Map(), sessionId: fallbackSessionId, openTurnId: "" }
}

export function parseCodexTurns(raw: string, fallbackSessionId = ""): AgentTurn[] {
  const state = newTurnState(fallbackSessionId)
  for (const line of raw.split("\n")) stepTurns(state, line)
  return [...state.out]
}

function stepTurns(state: TurnState, line: string): void {
  const { drafts, out } = state
  const trimmed = line.trim()
  if (!trimmed || !isJsonlLineWithinBound(trimmed)) return
  let record: unknown
  try {
    record = JSON.parse(trimmed)
  } catch {
    return
  }
  if (!isObject(record)) return
  const payload = isObject(record.payload) ? record.payload : undefined
  if (!payload) return
  const at = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN

  if (record.type === "session_meta") {
    const id = payload.session_id ?? payload.id
    if (typeof id === "string" && id) state.sessionId = id
    return
  }

  if (record.type === "turn_context") {
    const turnId = typeof payload.turn_id === "string" ? payload.turn_id : ""
    const model = typeof payload.model === "string" ? payload.model : ""
    if (!turnId || !model) return
    const draft = drafts.get(turnId)
    if (draft) draft.model = model
    else drafts.set(turnId, { ...emptyDraft(turnId, Number.NaN), model })
    return
  }

  if (record.type !== "event_msg") return

  if (payload.type === "task_started") {
    const turnId = typeof payload.turn_id === "string" ? payload.turn_id : ""
    if (!turnId) return
    const model = drafts.get(turnId)?.model
    const startedAt = Number.isFinite(at) ? at : num(payload.started_at) * 1000
    drafts.set(turnId, {
      ...emptyDraft(turnId, startedAt),
      ...(model ? { model } : {}),
      ...(typeof payload.model_context_window === "number" ? { contextWindow: payload.model_context_window } : {}),
    })
    state.openTurnId = turnId
    return
  }

  if (payload.type === "token_count") {
    const draft = drafts.get(state.openTurnId)
    if (!draft) return
    const info = isObject(payload.info) ? payload.info : undefined
    const last = info && isObject(info.last_token_usage) ? info.last_token_usage : undefined
    if (!last) return
    draft.input += num(last.input_tokens)
    draft.cachedInput += num(last.cached_input_tokens)
    draft.output += num(last.output_tokens)
    draft.sawUsage = true
    if (draft.contextWindow === undefined && typeof info?.model_context_window === "number") {
      draft.contextWindow = info.model_context_window
    }
    return
  }

  if (payload.type !== "task_complete") return
  const turnId = typeof payload.turn_id === "string" ? payload.turn_id : ""
  const draft = turnId ? drafts.get(turnId) : undefined
  if (!draft || !Number.isFinite(draft.startedAt)) return
  drafts.delete(turnId)
  if (state.openTurnId === turnId) state.openTurnId = ""
  const endedAt = Number.isFinite(at) ? at : num(payload.completed_at) * 1000
  const usage = draft.sawUsage
    ? codexUsageToSnapshot(
        { input_tokens: draft.input, cached_input_tokens: draft.cachedInput, output_tokens: draft.output },
        draft.contextWindow !== undefined ? { contextWindowTokens: draft.contextWindow } : {},
      )
    : undefined
  out.push({
    id: draft.turnId,
    sessionId: state.sessionId,
    ...(draft.model ? { model: draft.model } : {}),
    startedAt: draft.startedAt,
    endedAt,
    ...(usage ? { usage } : {}),
  })
  if (out.length > KEEP_TURNS) out.splice(0, out.length - KEEP_TURNS)
}

function emptyDraft(turnId: string, startedAt: number): Draft {
  return { turnId, startedAt, input: 0, cachedInput: 0, output: 0, sawUsage: false }
}

const TURN_NEEDLES = ["session_meta", "turn_context", "task_started", "token_count", "task_complete"]

const opensTurnRecord = (record: Record<string, unknown>) =>
  record.type === "event_msg" && isObject(record.payload) && record.payload.type === "task_started"

const followTurns = followJsonl<TurnState>({
  start: (path) => startOfNthLast(path, 2, opensTurnRecord, ["task_started"]),
  initial: (path) => newTurnState(path.match(/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i)?.[1] ?? ""),
  step: (state, line) => {
    if (TURN_NEEDLES.some((n) => line.includes(n))) stepTurns(state, line.toString("utf8"))
  },
})

export async function readCodexTurns(transcriptPath: string): Promise<readonly AgentTurn[]> {
  try {
    const followed = await followTurns(transcriptPath)
    return followed ? [...followed.state.out] : []
  } catch {
    return []
  }
}
