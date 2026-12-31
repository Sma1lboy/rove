import type { HeadlessHost, HeadlessMode } from "../../headless/live.ts"
import type { AcpSessionUpdate } from "./protocol.ts"

export interface Question {
  readonly question?: string
  readonly options?: readonly unknown[]
}

export const ENGINE_NOTICE = /(?:^|\n)\s*⚠\uFE0F?\s*((?:Individual quota reached|Error)\b[^\n]*)\s*$/

export interface AcpHeadlessState {
  readonly group: boolean
  blocked?: string
  mode: HeadlessMode
  model: string | null
  session: string
  replaying: boolean
  asked: readonly Question[]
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
}

export const REST_MS = 1500
export const NEXT_STEP_MS = 30_000

export function endTurnAfter(state: AcpHeadlessState, host: HeadlessHost, after: number): void {
  if (state.resting) clearTimeout(state.resting)
  state.resting = setTimeout(() => {
    state.resting = null
    if (state.permission || state.asked.length > 0) return
    state.rested = true
    host.update({ background: true })
    host.turnEnd()
  }, after)
}

export function stir(state: AcpHeadlessState, host: HeadlessHost): void {
  if (state.resting) clearTimeout(state.resting)
  state.resting = null
  if (!state.rested) return
  state.rested = false
  host.turnStart()
}

export function stepEnded(update: AcpSessionUpdate, state: AcpHeadlessState, host: HeadlessHost): void {
  const meta = update._meta as { antigravity?: { turnUsage?: unknown } } | undefined
  if (!meta?.antigravity?.turnUsage || ENGINE_NOTICE.test(state.reply)) return
  settleReply(state, host)
  if (state.joined) host.update({ reacts: undefined })
  if (state.midStep && !state.group && !state.rested) endTurnAfter(state, host, state.joined ? NEXT_STEP_MS : REST_MS)
  state.joined = false
}

export function settleReply(state: AcpHeadlessState, host: HeadlessHost): void {
  if (state.reply.trim()) host.settle(state.reply)
  state.reply = ""
}
