export const SLOT_DATA_KINDS = [
  "sessions",
  "commits",
  "files",
  "transcript",
  "usage",
  "context",
  "checks",
  "activity",
  "decisions",
] as const

export type SlotDataKind = (typeof SLOT_DATA_KINDS)[number]

export interface SlotPrInfo {
  readonly number: number
  readonly state: string
  readonly url?: string
  readonly checkState?: string
}

export interface SlotDiffStats {
  readonly files: number
  readonly added: number
  readonly removed: number
}

export interface SlotCommit {
  readonly sha: string
  readonly subject: string
  readonly at?: number
}

export type SlotSessionState = "needs" | "working" | "ready" | "idle"

export interface SlotSession {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly branch?: string
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly state: SlotSessionState
  readonly since: number
  readonly ahead?: number
  readonly diffStats?: SlotDiffStats
  readonly pr?: SlotPrInfo
  readonly baseRef?: string
  readonly parentId?: string
  readonly createdAt?: number
  readonly selected: boolean
  readonly onSelect: () => void
}

export interface SlotUsageReading {
  readonly label: string
  readonly pct: number | null
  readonly tone: "ok" | "warn" | "crit"
  readonly detail?: string
  readonly engineId?: string
  readonly engineColor?: string
  readonly window?: string
  readonly resetsAt?: number
}

export interface SlotChangedFile {
  readonly path: string
  readonly added: number
  readonly removed: number
  readonly status: string
}

export interface SlotToolCall {
  readonly id: string
  readonly name: string
  readonly summary: string
  readonly failed: boolean
  readonly input?: unknown
  readonly output?: string
  readonly endedAt?: number
}

export interface SlotTranscriptEntry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: number
  readonly text: string
  readonly tools: readonly SlotToolCall[]
  readonly thinking?: string
}

export interface SlotContext {
  readonly percent: number | null
  readonly used: number
  readonly window: number | null
}

export interface SlotCheck {
  readonly name: string
  readonly state: "fail" | "pending" | "pass" | "skipped"
  readonly durationMs: number | null
  readonly url: string
}

export interface SlotActivityEvent {
  readonly sessionId: string
  readonly kind: string
  readonly at: number
  readonly detail: string
  readonly summary?: string
  readonly endedAt?: number
}

export interface SlotDecision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly recommended?: string
  readonly at: number
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

export interface SlotExtras {
  readonly sessions?: readonly SlotSession[]
  readonly commits?: readonly SlotCommit[]
  readonly files?: readonly SlotChangedFile[]
  readonly transcript?: readonly SlotTranscriptEntry[]
  readonly usage?: readonly SlotUsageReading[]
  readonly context?: SlotContext | null
  readonly checks?: readonly SlotCheck[]
  readonly activity?: readonly SlotActivityEvent[]
  readonly decisions?: readonly SlotDecision[]
}
