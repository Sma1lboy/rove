import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { repoKey } from "../mods/pages-kit.ts"
import { isNoProject } from "../rail/rail.ts"

export type SessionsTab = "active" | "archived"

const stamp = (task: TaskRow): number => Date.parse(task.updatedAt ?? task.createdAt ?? "") || 0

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
    if (task.routine || isNoProject(task) || isBot(task) || task.repo.startsWith("ssh://")) continue
    const key = repoKey(task.repo)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(task.repo)
  }
  return out
}
