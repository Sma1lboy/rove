const VISITS_KEY = "inboxVisits"
const VISIT_LIMIT = 60

export type InboxVisit = {
  readonly taskId: string
  readonly tabId: string | null
  readonly at: number
}

function isVisit(value: unknown): value is InboxVisit {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.taskId === "string" &&
    (candidate.tabId === null || typeof candidate.tabId === "string") &&
    typeof candidate.at === "number"
  )
}

export function parseInboxVisits(stored: unknown): InboxVisit[] {
  if (!Array.isArray(stored)) return []
  return stored.filter(isVisit).slice(0, VISIT_LIMIT)
}

export function inboxVisitKey(visit: Pick<InboxVisit, "taskId" | "tabId">): string {
  return `${visit.taskId}\0${visit.tabId ?? ""}`
}

export function recordInboxVisit(visits: readonly InboxVisit[], visit: InboxVisit, limit = VISIT_LIMIT): InboxVisit[] {
  const key = inboxVisitKey(visit)
  const rest = visits.filter((entry) => inboxVisitKey(entry) !== key)
  return [visit, ...rest].slice(0, limit)
}

export function inboxVisitIndex(visits: readonly InboxVisit[]): Map<string, InboxVisit> {
  const byTarget = new Map<string, InboxVisit>()
  for (const visit of visits) {
    const key = inboxVisitKey(visit)
    if (!byTarget.has(key)) byTarget.set(key, visit)
  }
  return byTarget
}

type VisitKV = {
  get(key: string, defaultValue?: unknown): unknown
  update(key: string, mutate: (current: unknown) => unknown, opts?: { readonly quiet?: boolean }): boolean
}

export function readInboxVisits(kv: VisitKV): InboxVisit[] {
  return parseInboxVisits(kv.get(VISITS_KEY))
}

export function writeInboxVisit(kv: VisitKV, visit: InboxVisit): void {
  const visits = readInboxVisits(kv)
  const [previous] = visits
  if (previous?.taskId === visit.taskId && previous.tabId === visit.tabId) return
  kv.update(VISITS_KEY, (current) => recordInboxVisit(parseInboxVisits(current), visit), { quiet: true })
}
