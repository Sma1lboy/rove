export interface StatsTask {
  readonly prStatus?: { readonly url?: string }
  readonly sessionPrs?: readonly { readonly url: string }[]
}

export interface StatsTurn {
  readonly id: string
  readonly taskId: string
  readonly tabId?: string
  readonly vendor?: string
  readonly sessionId?: string
  readonly startedAt: number
  readonly endedAt: number
}

export interface RoveStats {
  readonly sessions: number
  readonly turns: number
  readonly turnMs: number
  readonly since: number | null
  readonly linkedPrs: number
}

const PR = /^https?:\/\/([^/]+)\/(.+?)\/(?:pull|pulls|merge_requests|-\/merge_requests)\/(\d+)(?:[/?#].*)?$/i

export function prKey(url: string): string | null {
  const m = PR.exec(url.trim())
  if (!m) return url.trim() ? url.trim().toLowerCase() : null
  return `${m[1]}/${m[2]?.replace(/\/-$/, "")}#${m[3]}`.toLowerCase()
}

const sessionOf = (turn: StatsTurn) =>
  turn.sessionId ? `${turn.vendor ?? ""}\0${turn.sessionId}` : `task\0${turn.taskId}\0${turn.tabId ?? ""}`

export function roveStats(tasks: readonly StatsTask[], turns: readonly StatsTurn[]): RoveStats {
  const prs = new Set<string>()
  for (const task of tasks)
    for (const url of [task.prStatus?.url, ...(task.sessionPrs ?? []).map((pr) => pr.url)]) {
      const key = url ? prKey(url) : null
      if (key) prs.add(key)
    }
  const sessions = new Set<string>()
  const counted = new Set<string>()
  let turnMs = 0
  let since = Number.POSITIVE_INFINITY
  for (const turn of turns) {
    const session = sessionOf(turn)
    sessions.add(session)
    const key = `${session}\0${turn.id}`
    if (counted.has(key)) continue
    counted.add(key)
    turnMs += Math.max(0, turn.endedAt - turn.startedAt)
    since = Math.min(since, turn.startedAt)
  }
  return {
    sessions: sessions.size,
    turns: counted.size,
    turnMs,
    since: Number.isFinite(since) ? since : null,
    linkedPrs: prs.size,
  }
}
