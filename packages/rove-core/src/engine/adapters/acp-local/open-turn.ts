import type { HeadlessHost, HeadlessMode } from "../../headless/live.ts"
import type { AcpSessionUpdate } from "./protocol.ts"
import type { Asked } from "./question.ts"

export const ENGINE_NOTICE = /(?:^|\n)\s*⚠\uFE0F?\s*((?:Individual quota reached|Error)\b[^\n]*)\s*$/

const QUOTA_NOTICE = /(?:^|\n)\s*⚠\uFE0F?\s*(Individual quota reached\b[^\n]*)\s*$/

export interface AcpHeadlessState {
  readonly group: boolean
  blocked?: string
  mode: HeadlessMode
  model: string | null
  session: string
  replaying: boolean
  asked: Asked | null
  stopped: boolean
  readonly tools: Set<string>
  readonly openTools: Set<string>
  background: ReadonlySet<string>
  reply: string
  step: unknown
  midStep: boolean
  unanswered: boolean
  permission: Promise<unknown> | null
  resting: ReturnType<typeof setTimeout> | null
  rested: boolean
  joined: boolean
  failed: boolean
  cancel: () => void
}

export const REST_MS = 1500
export const NEXT_STEP_MS = 30_000

export function endTurnAfter(state: AcpHeadlessState, host: HeadlessHost, after: number): void {
  if (state.resting) clearTimeout(state.resting)
  state.resting = setTimeout(() => {
    state.resting = null
    if (state.permission || state.asked) return
    const left = [...state.openTools]
    if (state.failed && left.some((id) => !state.background.has(id))) return
    if (state.failed && left.length === 0) return state.cancel()
    const error = state.failed ? QUOTA_NOTICE.exec(state.reply)?.[1] : undefined
    if (state.failed) settleReply(state, host)
    state.background = new Set(left)
    state.rested = true
    host.update({ background: true })
    host.turnEnd(error)
  }, after)
}

export function noticed(text: string, state: AcpHeadlessState, host: HeadlessHost): void {
  state.failed = text.startsWith("\n") && QUOTA_NOTICE.test(text)
  if (state.failed) endTurnAfter(state, host, REST_MS)
}

export function toolDone(id: string, state: AcpHeadlessState, host: HeadlessHost): void {
  if (state.openTools.delete(id) && state.failed) endTurnAfter(state, host, REST_MS)
}

export function stir(state: AcpHeadlessState, host: HeadlessHost): void {
  if (state.resting) clearTimeout(state.resting)
  state.resting = null
  state.failed = false
  if (!state.rested) return
  state.rested = false
  host.turnStart()
}

export function stepEnded(update: AcpSessionUpdate, state: AcpHeadlessState, host: HeadlessHost): void {
  const meta = update._meta as { antigravity?: { turnUsage?: unknown } } | undefined
  if (!meta?.antigravity?.turnUsage || ENGINE_NOTICE.test(state.reply)) return
  settleReply(state, host)
  if (state.midStep && !state.group && !state.rested) endTurnAfter(state, host, state.joined ? NEXT_STEP_MS : REST_MS)
  state.joined = false
}

export function settleReply(state: AcpHeadlessState, host: HeadlessHost): void {
  const said = state.reply.replace(QUOTA_NOTICE, "")
  if (said.trim()) host.settle(said)
  state.reply = ""
}
