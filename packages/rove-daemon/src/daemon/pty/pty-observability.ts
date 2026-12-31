import { existsSync } from "node:fs"
import type { StringDecoder } from "node:string_decoder"
import type { PtyPeekResult, PtySessionExit } from "../contracts/protocol.ts"
import { typedByHand } from "../tasks/typed-by-hand.ts"
import type { PtyExit } from "./pty-driver.ts"

export interface PtySessionInfo {
  readonly key: string
  readonly generation?: string
  readonly alive: boolean
  readonly pid: number | null
  readonly command: readonly string[]
  readonly launchRunning?: boolean
  readonly programStatusEvent?: import("../activity/program-status-event").ProgramStatusEvent
  readonly programStatus?: import("./osc-signals").ProgramStatus
  readonly contexts?: readonly import("./osc-signals").OscContext[]
  readonly title: string
  readonly totalBytes?: number
  readonly lastActiveAt?: number
  readonly parked?: boolean
  readonly parkedScreenBytes?: number
  readonly exit?: PtySessionExit | null
  readonly restored?: boolean
  readonly evicted?: boolean
  readonly interruptedAt?: number
}

export function sessionInfo(s: {
  key: string
  generation?: string
  alive: boolean
  proc: { readonly pid: number } | null
  command: readonly string[]
  launchFile?: string
  title: string
  programStatusEvent?: import("../activity/program-status-event").ProgramStatusEvent
  oscSignals?: import("./osc-signals").OscSignals
  totalBytes: number
  lastActiveAt?: number
  parked: boolean
  parkedScreenBytes: number
  exit: PtySessionExit | null
  restored: boolean
  evicted?: boolean
  interruptedAt?: number
}): PtySessionInfo {
  return {
    key: s.key,
    generation: s.generation,
    alive: s.alive && !s.evicted,
    pid: s.proc?.pid ?? null,
    command: s.command,
    launchRunning: (s.alive && s.launchFile !== undefined && existsSync(s.launchFile)) || undefined,
    title: s.title,
    programStatusEvent: s.programStatusEvent,
    programStatus: s.oscSignals?.records.get(""),
    contexts: s.oscSignals?.contexts,
    totalBytes: s.totalBytes,
    lastActiveAt: s.lastActiveAt,
    parked: s.parked,
    parkedScreenBytes: s.parkedScreenBytes,
    exit: s.exit,
    restored: s.restored || s.evicted || undefined,
    evicted: s.evicted || undefined,
    interruptedAt: s.interruptedAt,
  }
}

export type PtyCloseReason = "owner-stop" | "rove-update" | "rove-replace"

export interface PtySessionEndInfo {
  readonly key: string
  readonly reason?: PtyCloseReason
  readonly pid: number | null
  readonly exit: PtySessionExit
  readonly tail: string
  readonly cols?: number
}

export function describeExit(exit: PtyExit | undefined): string {
  if (exit?.signal) return ` (signal ${exit.signal})`
  if (exit && exit.code !== null) return ` (code ${exit.code})`
  return " (cause unknown)"
}

export function ringTail(chunks: readonly Buffer[], bytes: number, maxBytes: number): string {
  const skip = Math.max(0, bytes - maxBytes)
  let seen = 0
  const parts: Buffer[] = []
  for (const chunk of chunks) {
    if (seen + chunk.byteLength > skip) parts.push(seen >= skip ? chunk : chunk.subarray(skip - seen))
    seen += chunk.byteLength
  }
  return Buffer.concat(parts).toString("utf8")
}

export interface PtyHostStats {
  readonly ringBytes: number
  readonly ringCapacityBytes: number
  readonly parkedSessions: number
  readonly parkedScreenBytes: number
  readonly parkRestoreDeltas: number
  readonly parkRestoreFallbacks: number
}

export function hostStats(
  sessions: Iterable<{ bytes: number; parked: boolean; parkedScreenBytes: number }>,
  perSessionCap: number,
  parkRestoreDeltas: number,
  parkRestoreFallbacks: number,
): PtyHostStats {
  let ringBytes = 0
  let count = 0
  let parkedSessions = 0
  let parkedScreenBytes = 0
  for (const session of sessions) {
    count++
    ringBytes += session.bytes
    if (session.parked) {
      parkedSessions++
      parkedScreenBytes += session.parkedScreenBytes
    }
  }
  return {
    ringBytes,
    ringCapacityBytes: count * perSessionCap,
    parkedSessions,
    parkedScreenBytes,
    parkRestoreDeltas,
    parkRestoreFallbacks,
  }
}

type PtyTitleState = {
  title: string
  titleCarry: string
  readonly titleDecoder: StringDecoder
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching the raw ESC/BEL title wire encoding is the whole point
const OSC_TITLE_RE = /\x1b\][02];([^\x07\x1b]*)(?:\x07|\x1b\\)/g
const TITLE_CARRY_CAP = 1024

function titleCarryFrom(rest: string): string {
  const osc = rest.lastIndexOf("\x1b]")
  if (osc !== -1) return rest.slice(osc, osc + TITLE_CARRY_CAP)
  return rest.endsWith("\x1b") ? "\x1b" : ""
}

export function foldOscTitle(prevCarry: string, chunkText: string): { title: string | null; carry: string } {
  const text = prevCarry + chunkText
  let title: string | null = null
  let end = 0
  OSC_TITLE_RE.lastIndex = 0
  for (let match = OSC_TITLE_RE.exec(text); match; match = OSC_TITLE_RE.exec(text)) {
    title = match[1] ?? ""
    end = match.index + match[0].length
  }
  return { title, carry: titleCarryFrom(text.slice(end)) }
}

export function scanOscTitle(session: PtyTitleState, buf: Buffer): void {
  const { title, carry } = foldOscTitle(session.titleCarry, session.titleDecoder.write(buf))
  if (title !== null) session.title = title
  session.titleCarry = carry
}

export interface PtyRingView {
  readonly alive: boolean
  readonly chunks: readonly Buffer[]
  readonly bytes: number
  readonly totalBytes: number
  readonly proc: { readonly pid: number } | null
  readonly exit?: PtySessionExit | null
}

export function noteInput(session: { inputAt?: number; handAt?: number }, data: string): void {
  session.inputAt = Math.max(Date.now(), (session.inputAt ?? 0) + 1)
  if (typedByHand(data)) session.handAt = session.inputAt
}

export function peekRing(session: PtyRingView | undefined, sinceOffset?: number): PtyPeekResult {
  if (!session) {
    return { exists: false, alive: false, pid: null, offset: 0, data: "", sinceValid: false, exit: null }
  }
  const windowStart = session.totalBytes - session.bytes
  let buf = Buffer.concat(session.chunks as Buffer[])
  let sinceValid = false
  if (sinceOffset !== undefined && sinceOffset >= windowStart && sinceOffset <= session.totalBytes) {
    buf = buf.subarray(sinceOffset - windowStart)
    sinceValid = true
  }
  return {
    exists: true,
    alive: session.alive,
    pid: session.proc?.pid ?? null,
    offset: session.totalBytes,
    data: buf.toString("base64"),
    sinceValid,
    exit: session.exit ?? null,
  }
}
