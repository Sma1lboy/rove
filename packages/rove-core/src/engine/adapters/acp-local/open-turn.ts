import type { HeadlessHost, HeadlessMode } from "../../headless/live.ts"
import type { AcpSessionUpdate } from "./protocol.ts"
import type { Asked } from "./question.ts"

export const ENGINE_NOTICE = /(?:^|\n)\s*⚠\uFE0F?\s*((?:Individual quota reached|Error)\b[^\n]*)\s*$/

const WHOLE_NOTICE = /^\n⚠\uFE0F? (?:Individual quota reached|Error)\b[^\n]*\n$/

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
    if (state.failed) return state.cancel()
    state.rested = true
    host.update({ background: true })
    host.turnEnd()
  }, after)
}

export function noticed(text: string, state: AcpHeadlessState, host: HeadlessHost): void {
  state.failed = WHOLE_NOTICE.test(text)
  if (state.failed) endTurnAfter(state, host, REST_MS)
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
  const said = state.reply.replace(ENGINE_NOTICE, "")
  if (said.trim()) host.settle(said)
  state.reply = ""
}
