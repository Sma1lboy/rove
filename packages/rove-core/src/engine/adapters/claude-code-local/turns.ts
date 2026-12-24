import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { AgentTurn } from "../../core/agent-turn.ts"
import { isJsonlLineWithinBound } from "../../history/file-bounds.ts"
import { followJsonl, startOfNthLast } from "../../history/transcript-tail.ts"
import { isSyntheticClaudeRecord, trackClaudeSideRequest } from "./synthetic.ts"

function opensTurn(content: unknown): boolean {
  if (typeof content === "string") return content.trim().length > 0
  if (!Array.isArray(content)) return false
  return content.some((b) => !isObject(b) || b.type !== "tool_result")
}

interface Usage {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  cache_creation_1h_input_tokens: number
}

interface Draft {
  id: string
  sessionId: string
  model?: string
  startedAt: number
  endedAt: number
  usageByMessage: Map<string, Usage>
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0
}

function readUsage(v: unknown): Usage | undefined {
  if (!isObject(v)) return undefined
  const split = isObject(v.cache_creation) ? v.cache_creation : {}
  return {
    input_tokens: num(v.input_tokens),
    output_tokens: num(v.output_tokens),
    cache_read_input_tokens: num(v.cache_read_input_tokens),
    cache_creation_input_tokens: num(v.cache_creation_input_tokens),
    cache_creation_1h_input_tokens: num(split.ephemeral_1h_input_tokens),
  }
}

function withoutZero1h({ cache_creation_1h_input_tokens: long, ...usage }: Usage): AgentTurn["usage"] {
  return long > 0 ? { ...usage, cache_creation_1h_input_tokens: long } : usage
}

function finish(draft: Draft): AgentTurn | null {
  if (!draft.id) return null
  const totals: Usage = {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_creation_1h_input_tokens: 0,
  }
  for (const u of draft.usageByMessage.values()) {
    totals.input_tokens += u.input_tokens
    totals.output_tokens += u.output_tokens
    totals.cache_read_input_tokens += u.cache_read_input_tokens
    totals.cache_creation_input_tokens += u.cache_creation_input_tokens
    totals.cache_creation_1h_input_tokens += u.cache_creation_1h_input_tokens
  }
  return {
    id: draft.id,
    sessionId: draft.sessionId,
    ...(draft.model ? { model: draft.model } : {}),
    startedAt: draft.startedAt,
    endedAt: draft.endedAt,
    ...(draft.usageByMessage.size > 0 ? { usage: withoutZero1h(totals) } : {}),
  }
}

interface TurnState {
  readonly fallbackSessionId: string
  readonly out: AgentTurn[]
  draft: Draft | null
  side: ReadonlySet<string>
}

const KEEP_TURNS = 64

function newTurnState(fallbackSessionId = ""): TurnState {
  return { fallbackSessionId, out: [], draft: null, side: new Set() }
}

function stepTurns(state: TurnState, line: string): void {
  const trimmed = line.trim()
  if (!trimmed || !isJsonlLineWithinBound(trimmed)) return
  let record: unknown
  try {
    record = JSON.parse(trimmed)
  } catch {
    return
  }
  if (!isObject(record) || isSyntheticClaudeRecord(record)) return
  const before = state.side
  state.side = trackClaudeSideRequest(record, state.side)
  if (state.side !== before) return

  const inner = isObject(record.message) ? record.message : record
  const at = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN
  if (!Number.isFinite(at)) return
  const sessionId = typeof record.sessionId === "string" ? record.sessionId : state.fallbackSessionId

  if (inner.role === "user") {
    if (!opensTurn(inner.content)) return
    const done = state.draft && finish(state.draft)
    if (done) state.out.push(done)
    if (state.out.length > KEEP_TURNS) state.out.splice(0, state.out.length - KEEP_TURNS)
    state.draft = { id: "", sessionId, startedAt: at, endedAt: at, usageByMessage: new Map() }
    return
  }
  const draft = state.draft
  if (inner.role !== "assistant" || !draft) return
  if (record.isApiErrorMessage === true || inner.model === "<synthetic>") return

  draft.endedAt = at
  if (typeof inner.model === "string") draft.model = inner.model
  const messageId = typeof inner.id === "string" ? inner.id : ""
  if (messageId) draft.id = messageId
  const usage = readUsage(inner.usage)
  if (usage && messageId) draft.usageByMessage.set(messageId, usage)
}

function turnsOf(state: TurnState): AgentTurn[] {
  const open = state.draft && finish(state.draft)
  return open ? [...state.out, open] : [...state.out]
}

export function parseClaudeTurns(raw: string, fallbackSessionId = ""): AgentTurn[] {
  const state = newTurnState(fallbackSessionId)
  for (const line of raw.split("\n")) stepTurns(state, line)
  return turnsOf(state)
}

const opensTurnRecord = (record: Record<string, unknown>) =>
  !isSyntheticClaudeRecord(record) &&
  isObject(record.message) &&
  record.message.role === "user" &&
  opensTurn(record.message.content)

const followTurns = followJsonl<TurnState>({
  start: (path) => startOfNthLast(path, 2, opensTurnRecord, ['"user"']),
  initial: () => newTurnState(),
  step: (state, line) => stepTurns(state, line.toString("utf8")),
})

export async function readClaudeTurns(transcriptPath: string): Promise<readonly AgentTurn[]> {
  try {
    const followed = await followTurns(transcriptPath)
    return followed ? turnsOf(followed.state) : []
  } catch {
    return []
  }
}
