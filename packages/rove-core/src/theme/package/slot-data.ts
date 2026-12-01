/**
 * Data a slot asks for with `"data": [...]` in its spec. Each kind costs a request or a subscription, so the
 * web client reads one only while the active package has a slot that names it. Browser-safe.
 */

/** `sessions` `usage` `activity` and `decisions` cover every session; the rest describe the selected one. */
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
  /** The forge's rollup of the PR's checks, as the row carries it. */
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
  /** Commit time (ms epoch); absent from a bridge that does not send it. */
  readonly at?: number
}

/** What a session needs from a person: one per session, and the status filter's four buckets. */
export type SlotSessionState = "needs" | "working" | "ready" | "idle"

/** One session of the list. */
export interface SlotSession {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly branch?: string
  /** The directory the session runs in, by its last segment. */
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  /** The built-in engine it runs (`claude`, `codex`, ...). */
  readonly engineFamily?: string
  /** The model it was started with. */
  readonly model?: string
  /** What its engine is doing, as the row's mark draws it: `running`, `busy`, `needs-input`, `attention`, `unseen` or `idle`. */
  readonly statusKind: string
  /** The bucket of the status filter it counts in. */
  readonly state: SlotSessionState
  /** When it entered `statusKind` (ms epoch); 0 when unknown. */
  readonly since: number
  /** Commits its branch is ahead of its base. */
  readonly ahead?: number
  /** Uncommitted lines. */
  readonly diffStats?: SlotDiffStats
  readonly pr?: SlotPrInfo
  /** What its branch was cut from: a branch name or a sha. */
  readonly baseRef?: string
  /** The session this one was started from. */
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
  /** The engine the reading belongs to, and the window it measures. */
  readonly engineId?: string
  /** The engine's tint from the package's `engineColors`. */
  readonly engineColor?: string
  readonly window?: string
  /** When the window resets (ms epoch). */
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
  /** The one argument that says what the call did: a command, a path, a pattern. */
  readonly summary: string
  readonly failed: boolean
  /** The engine's own input for the call, as it wrote it. */
  readonly input?: unknown
  /** What the call returned, as text, cut at 4000 characters; absent until the result arrives. */
  readonly output?: string
  /** When the result was written (ms epoch); the call began at its entry's `at`. Absent until it returns. */
  readonly endedAt?: number
}

/** One message of the selected session's conversation, oldest first. */
export interface SlotTranscriptEntry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  /** ms epoch; 0 when the engine wrote no time. */
  readonly at: number
  readonly text: string
  readonly tools: readonly SlotToolCall[]
  /** The engine's reasoning before this message, when it wrote any down. */
  readonly thinking?: string
}

export interface SlotContext {
  /** Share of the context window in use, 0-100; null when the engine reports no window. */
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

/** Something a session did: a tool call from its conversation, or an engine lifecycle event. */
export interface SlotActivityEvent {
  readonly sessionId: string
  /** `tool` or `tool-failed` for a call, `thinking` for written reasoning (`summary` is its start); else the daemon's event kind (`turn-complete`, `subagent-start`, `subagent-stop`, ...). */
  readonly kind: string
  readonly at: number
  /** The tool's name, or what the event was about. */
  readonly detail: string
  /** A tool call's one telling argument: a command, a path, a pattern. */
  readonly summary?: string
  /** A tool call's end (ms epoch), once its result is in. */
  readonly endedAt?: number
}

/** A question a session put to its owner and is waiting on (`rove api gate-raise`). */
export interface SlotDecision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  /** Empty = it takes free text only. */
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  /** The option key the session recommends. */
  readonly recommended?: string
  readonly at: number
  /** Answers it with one of `options` by key, or with text; Rove hands the answer to the session's engine. */
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

/** What `"data"` adds to a slot's data; a kind not asked for is absent. */
export interface SlotExtras {
  readonly sessions?: readonly SlotSession[]
  /** The selected session's commits ahead of its base, newest first. */
  readonly commits?: readonly SlotCommit[]
  /** The selected session's changed files against its base. */
  readonly files?: readonly SlotChangedFile[]
  readonly transcript?: readonly SlotTranscriptEntry[]
  readonly usage?: readonly SlotUsageReading[]
  readonly context?: SlotContext | null
  /** The selected session's PR checks; empty without a PR. */
  readonly checks?: readonly SlotCheck[]
  /** What the most recently active sessions did lately, oldest first: their last tool calls and lifecycle events. */
  readonly activity?: readonly SlotActivityEvent[]
  /** Every open decision, oldest first. */
  readonly decisions?: readonly SlotDecision[]
}
