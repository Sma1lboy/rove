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
