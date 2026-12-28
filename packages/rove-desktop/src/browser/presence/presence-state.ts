import type { BrowserActionKind, BrowserBounds } from "../browser-protocol"
import type { ManagedTab } from "../browser-tab"
import type { Box, PointKind } from "../page-target"
import { type PresenceLabels, fill } from "./presence-look"

export const HOLD_MS = 1_500
export const QUIET_MS = 10_000
export const LEAVE_MS = 400
export const ERROR_MS = 8_000
export const PEEK_MS = 4_000
export const NAMED_MS = 120
export const SLOW_MS = 600

export type Point = { readonly x: number; readonly y: number }

export interface Shown {
  readonly phase: "work" | "rest" | "ask" | "error"
  readonly text: string
  readonly note?: string
  readonly title?: string
  readonly busy: boolean
  readonly action: string
  readonly dismiss?: string
  readonly more?: string
  readonly small?: boolean
  readonly all?: string
  readonly full?: boolean
}

export interface TabState {
  readonly tab: ManagedTab
  at: Point | null
  around: readonly Box[]
  busy: boolean
  open: boolean
  label: string
  later?: string
  kind?: BrowserActionKind
  turn: number
  touchedAt: number
  saidAt: number
  settledAt: number
  peekUntil: number
  error?: { readonly text: string; readonly raw: string; readonly until: number }
  dismissedAt?: number
  fullAt?: number
}

export interface PresenceInfo {
  readonly tab: string | null
  readonly hud: Shown | null
  readonly hudBounds: BrowserBounds | null
  readonly side: "top" | "bottom"
  readonly lean: number
  readonly cursor: boolean
  readonly cursorBounds: BrowserBounds | null
}

export const KEY_NAME: Readonly<Record<string, string>> = {
  Escape: "Esc",
  Backspace: "⌫",
  Delete: "Del",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
}

export const BADGE: Readonly<Partial<Record<PointKind, string>>> = {
  type: "type",
  upload: "upload",
  select: "select",
  scroll: "scroll",
}

export const PRESSES: ReadonlySet<PointKind> = new Set(["click", "check", "upload", "select"])

const NAMED: Readonly<Partial<Record<BrowserActionKind, keyof PresenceLabels>>> = {
  click: "click",
  fill: "type",
  type: "type",
  select: "choose",
  check: "toggle",
  upload: "working",
}

function hostOf(detail: string): string {
  try {
    return new URL(detail).host || detail
  } catch {
    return detail
  }
}

export function freshState(tab: ManagedTab, label: string): TabState {
  return {
    tab,
    at: null,
    around: [],
    busy: false,
    open: false,
    label,
    turn: 0,
    touchedAt: 0,
    saidAt: 0,
    settledAt: 0,
    peekUntil: 0,
  }
}

export function say(state: TabState, label: string): void {
  state.label = label
  state.later = undefined
  state.saidAt = Date.now()
  state.open = state.busy
}

export function startLabel(state: TabState, kind: BrowserActionKind, detail: string, labels: PresenceLabels): number {
  state.turn++
  state.kind = kind
  state.open = false
  state.later = undefined
  if (kind === "nav") say(state, fill(labels.nav, hostOf(detail)))
  else if (kind === "press") say(state, fill(labels.press, KEY_NAME[detail] ?? detail))
  else if (kind === "scroll") say(state, labels.scroll)
  else {
    const named = NAMED[kind]
    state.later = named ? labels[named] : kind === "snap" || kind === "screenshot" ? labels.read : labels.working
    return named ? NAMED_MS : SLOW_MS
  }
  return 0
}

export function sayLater(state: TabState): boolean {
  if (!state.later) return false
  say(state, state.later)
  return true
}

export function pointLabel(state: TabState, kind: PointKind, name: string, labels: PresenceLabels): void {
  const named = name.trim()
  if (kind === "upload") say(state, fill(labels.upload, named))
  else if (kind === "type") say(state, named ? fill(labels.typeIn, named) : labels.type)
  else if (kind === "select") say(state, named ? fill(labels.chooseIn, named) : labels.choose)
  else if (kind === "check") say(state, named ? fill(labels.toggleIn, named) : labels.toggle)
  else if (kind === "click") say(state, named ? fill(labels.clickOn, named) : labels.click)
}

export function explain(error: string, labels: PresenceLabels): string {
  const missing = /^selector not found: (.+)$/.exec(error)
  if (missing?.[1]) return fill(labels.missing, missing[1].slice(0, 40))
  if (/unknown ref|no longer in the DOM|not found|not on the page|no element/i.test(error)) return labels.missingIt
  if (/disabled|read-only/i.test(error)) return labels.disabled
  if (/timed out|timeout/i.test(error)) return labels.slow
  return labels.stuck
}

export function shownFor(state: TabState, labels: PresenceLabels, now: number): Shown | null {
  const { tab } = state
  if (tab.owner === "human") {
    if (!tab.handoffReason || state.dismissedAt === tab.handoffAt) return null
    return {
      phase: "ask",
      text: labels.ask,
      note: tab.handoffReason,
      busy: false,
      action: labels.back,
      dismiss: labels.dismiss,
      all: labels.all,
      full: state.fullAt === tab.handoffAt,
    }
  }
  if (!state.touchedAt) return null
  if (state.error && now < state.error.until) {
    const { text, raw } = state.error
    return { phase: "error", text: labels.failed, note: text, title: raw, busy: false, action: labels.take }
  }
  if (state.open || now - state.saidAt < HOLD_MS) {
    return { phase: "work", text: state.label, busy: true, action: labels.take }
  }
  if (now < state.peekUntil) return { phase: "work", text: labels.control, busy: state.busy, action: labels.take }
  const quiet = state.busy ? 0 : now - state.settledAt
  const small = { text: labels.control, busy: state.busy, action: "", more: labels.take, small: true }
  if (quiet < QUIET_MS) return { phase: "work", ...small }
  if (quiet < QUIET_MS + LEAVE_MS) return { phase: "rest", ...small }
  return null
}

export function deadline(state: TabState, now: number): number | null {
  if (state.tab.owner === "human") return null
  const marks = [state.saidAt + HOLD_MS, state.peekUntil, state.error?.until ?? 0]
  if (!state.busy && state.settledAt) marks.push(state.settledAt + QUIET_MS, state.settledAt + QUIET_MS + LEAVE_MS)
  const next = marks.filter((at) => at > now).sort((a, b) => a - b)[0]
  return next === undefined ? null : next - now
}
