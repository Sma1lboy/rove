import type { DiffFileRow, TaskRow } from "rove-bridge/protocol"

export interface OutputReply {
  readonly history?: {
    readonly messages?: ReadonlyArray<{
      readonly role?: string
      readonly timestamp?: string
      readonly blocks?: ReadonlyArray<{ readonly type?: string; readonly text?: string }>
    }>
  }
  readonly terminal?: { readonly tail?: readonly string[] }
}

export interface DiffReply {
  readonly base: string | null
  readonly files: readonly DiffFileRow[]
}

export function attemptsOf(rows: readonly TaskRow[], groupId: string): TaskRow[] {
  return rows
    .filter((row) => row.groupId === groupId)
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.title.localeCompare(b.title))
}

const EXCERPT_CHARS = 400
const TAIL_LINES = 6

export function replyExcerpt(reply: OutputReply): string | null {
  let latest: { at: string; text: string } | null = null
  for (const message of reply.history?.messages ?? []) {
    if (message.role !== "assistant") continue
    const text = (message.blocks ?? [])
      .flatMap((block) => (block.type === "text" && block.text ? [block.text] : []))
      .join("\n")
      .trim()
    const at = message.timestamp ?? ""
    if (text && (!latest || at > latest.at)) latest = { at, text }
  }
  const lines = (reply.terminal?.tail ?? []).map((line) => line.trimEnd()).filter((line) => line.trim() !== "")
  const text = latest?.text ?? lines.slice(-TAIL_LINES).join("\n")
  if (!text) return null
  return text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS).trimEnd()}…` : text
}

export interface AttemptChanges {
  readonly scope: "working" | "branch"
  readonly files: readonly DiffFileRow[]
  readonly added: number
  readonly deleted: number
}

export function attemptChanges(diff: DiffReply): AttemptChanges {
  const working = diff.files.filter((file) => file.scope === "working")
  const scope = working.length > 0 ? "working" : "branch"
  const files = scope === "working" ? working : diff.files.filter((file) => file.scope === "branch")
  return {
    scope,
    files,
    added: files.reduce((sum, file) => sum + (file.added ?? 0), 0),
    deleted: files.reduce((sum, file) => sum + (file.deleted ?? 0), 0),
  }
}

export interface AttemptVerdict {
  readonly verdict: "PASS" | "WARN" | "BLOCK" | "SKIPPED"
  readonly findings: number
  readonly current: boolean
}

export interface VerdictsReply {
  readonly verdicts: Readonly<Record<string, AttemptVerdict>>
  readonly unread?: readonly string[]
}

export function verdictCue(rows: readonly TaskRow[], round: readonly TaskRow[]): string {
  const ids = new Set(round.map((row) => row.id))
  return JSON.stringify(
    rows
      .filter((row) => ids.has(row.id) || ids.has(row.parentTaskId ?? ""))
      .map((row) => [row.id, row.title, row.changes, row.rowStatus?.kind, row.rowStatus?.since]),
  )
}
