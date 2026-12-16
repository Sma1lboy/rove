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
  return from
    .filter((task) => !task.routine)
    .filter((task) => repo === null || (!isNoProject(task) && repoKey(task.repo) === repoKey(repo)))
    .sort((a, b) => stamp(b) - stamp(a))
}

export function matchesSession(task: TaskRow, needle: string): boolean {
  return (
    !needle || [task.label, task.title, task.branch, task.repo].some((field) => field?.toLowerCase().includes(needle))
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
