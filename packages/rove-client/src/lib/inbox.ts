export const INBOX_SECTIONS = ["decisions", "exceptions", "review", "later"] as const
export type InboxSection = (typeof INBOX_SECTIONS)[number]

interface Episode {
  readonly state: string
  readonly taskId: string | null
  readonly at: number
  readonly later?: boolean
}

export function inboxSection(item: Episode): InboxSection {
  if (item.state === "decision_needed") return "decisions"
  if (item.later) return "later"
  if (item.state === "permission_needed") return "decisions"
  return item.state === "turn_complete" ? "review" : "exceptions"
}

export function orderInbox<T extends Episode>(
  items: readonly T[],
  taskOrder: readonly string[],
  key: (item: T) => string,
): T[] {
  const rank = new Map(taskOrder.map((id, i) => [id, i]))
  const index = (item: T) => rank.get(item.taskId ?? "") ?? Number.MAX_SAFE_INTEGER
  const band = (item: T) => INBOX_SECTIONS.indexOf(inboxSection(item))
  return [...items].sort(
    (a, b) => band(a) - band(b) || a.at - b.at || index(a) - index(b) || key(a).localeCompare(key(b)),
  )
}

export interface Handoff {
  readonly summary: string
  readonly added: number
  readonly deleted: number
}

/** What a session left behind: the first line of its last report, and its PR's size or, with no PR, its worktree's. */
export function handoffOf(
  report: { readonly summary?: string } | null | undefined,
  pr: { readonly additions?: number; readonly deletions?: number } | null | undefined,
  changes: { readonly added: number; readonly deleted: number } | null | undefined,
): Handoff | null {
  const summary =
    report?.summary
      ?.split("\n")
      .find((line) => line.trim())
      ?.trim() ?? ""
  const sized = pr?.additions !== undefined || pr?.deletions !== undefined
  const added = sized ? (pr?.additions ?? 0) : (changes?.added ?? 0)
  const deleted = sized ? (pr?.deletions ?? 0) : (changes?.deleted ?? 0)
  return summary || added > 0 || deleted > 0 ? { summary, added, deleted } : null
}
