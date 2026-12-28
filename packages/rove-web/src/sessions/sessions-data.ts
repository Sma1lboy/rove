import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { chatsAsBot } from "../bots/bots.ts"
import type { Hit, HitState, Reply } from "../lib/search-hits.ts"
import { repoKey } from "../mods/pages-kit.ts"
import { isNoProject } from "../rail/rail.ts"

export type SessionsTab = "active" | "archived"

export const changedAt = (task: TaskRow): number => Date.parse(task.updatedAt ?? task.createdAt ?? "")
const stamp = (task: TaskRow): number => changedAt(task) || 0

export function sessionRows(
  payload: TasksPayload | null | undefined,
  repo: string | null,
  tab: SessionsTab,
): TaskRow[] {
  const from = tab === "archived" ? (payload?.archived ?? []) : (payload?.tasks ?? [])
  const wantKey = repo === null ? null : repoKey(repo)
  const pairs: Array<{ task: TaskRow; at: number }> = []
  for (const task of from) {
    if (task.routine) continue
    if (wantKey !== null && (isNoProject(task) || repoKey(task.repo) !== wantKey)) continue
    pairs.push({ task, at: stamp(task) })
  }
  pairs.sort((a, b) => b.at - a.at)
  return pairs.map((pair) => pair.task)
}

export const archivedUnread = (payload: TasksPayload | null | undefined): boolean =>
  !!payload?.archivedKey && !payload.archived

export function sessionsFound(active: readonly TaskRow[], archived: readonly TaskRow[], needle: string): TaskRow[] {
  return [...active, ...archived].filter((task) => matchesSession(task, needle)).sort((a, b) => stamp(b) - stamp(a))
}

export function saidIn(rows: readonly TaskRow[], reply: Reply): { hits: Hit[]; unread: number } {
  const listed = new Set(rows.map((task) => task.id))
  const skipped = new Set(reply.skipped.map((skip) => skip.taskId))
  return {
    hits: reply.matches.filter((hit) => listed.has(hit.taskId)),
    unread: rows.filter((task) => skipped.has(task.id)).length,
  }
}

export const saidShown = (said: HitState, hits: number, unread: number): boolean =>
  said.kind !== "idle" &&
  (said.kind !== "done" ||
    said.waiting === true ||
    hits > 0 ||
    said.reply.truncated ||
    unread > 0 ||
    (said.reply.notSearched?.length ?? 0) > 0)

export function matchesSession(task: TaskRow, needle: string): boolean {
  return (
    !needle ||
    [task.label, task.title, task.branch, task.repo].some((field) => field?.toLowerCase().includes(needle)) ||
    prMatches(needle, [task.pr, ...(task.sessionPrs ?? [])])
  )
}

export function sessionRepos(payload: TasksPayload | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const task of [...(payload?.tasks ?? []), ...(payload?.archived ?? [])]) {
    if (task.routine || isNoProject(task) || chatsAsBot(task) || task.repo.startsWith("ssh://")) continue
    const key = repoKey(task.repo)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(task.repo)
  }
  return out
}
