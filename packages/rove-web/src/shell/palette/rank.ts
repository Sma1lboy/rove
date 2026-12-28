import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { projectName } from "../../rail/rail.ts"
import { changedAt } from "../../sessions/sessions-data.ts"

const MAX_TASKS = 8
const MAX_RECENT_TASKS = 5
const WORD_BREAK = /[\s/\-_:.]/

export function paletteMatchScore(query: string, text: string): number {
  const q = query.trim().toLowerCase()
  const s = text.toLowerCase()
  if (!q || !s) return 0
  if (s === q) return 1000
  if (s.startsWith(q)) return 800 - Math.min(s.length - q.length, 100)
  const at = s.indexOf(q)
  if (at > 0) {
    const boundary = WORD_BREAK.test(s[at - 1] ?? "")
    return (boundary ? 650 : 450) - Math.min(at, 100)
  }
  return fuzzyMatch(q, text) ? 100 : 0
}

export function scorePaletteTask(query: string, task: TaskRow, visitRank: number): number {
  const titleScore = Math.max(paletteMatchScore(query, task.label), paletteMatchScore(query, task.title))
  const metaScore = Math.max(paletteMatchScore(query, task.branch), paletteMatchScore(query, projectName(task)))
  const prScore = prMatches(query, [task.pr, ...(task.sessionPrs ?? [])]) ? 900 : 0
  const base = Math.max(titleScore > 0 ? titleScore + 50 : 0, metaScore, prScore)
  if (base === 0) return 0
  const mru = visitRank >= 0 ? Math.max(0, 20 - visitRank) : 0
  return base + mru - (task.archived ? 200 : 0)
}

export function rankPaletteTasks(
  query: string,
  allTasks: readonly TaskRow[],
  visits: readonly { readonly taskId: string }[],
  max = MAX_TASKS,
  recent = MAX_RECENT_TASKS,
): { readonly tasks: TaskRow[]; readonly bestScore: number } {
  const q = query.trim()
  const eligible = allTasks.filter((task) => !task.routine && !task.deleting)
  if (q === "") {
    const activeById = new Map(eligible.filter((task) => !task.archived).map((task) => [task.id, task]))
    const picked: TaskRow[] = []
    const seen = new Set<string>()
    for (const visit of visits) {
      if (picked.length >= recent) break
      const task = activeById.get(visit.taskId)
      if (!task || seen.has(task.id)) continue
      seen.add(task.id)
      picked.push(task)
    }
    for (const task of activeById.values()) {
      if (picked.length >= recent) break
      if (seen.has(task.id)) continue
      seen.add(task.id)
      picked.push(task)
    }
    return { tasks: picked, bestScore: picked.length > 0 ? 1 : 0 }
  }
  const visitOrder = new Map<string, number>()
  visits.forEach((v, i) => {
    if (!visitOrder.has(v.taskId)) visitOrder.set(v.taskId, i)
  })
  const scored = eligible
    .map((task, index) => ({ task, index, score: scorePaletteTask(q, task, visitOrder.get(task.id) ?? -1) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
  return {
    tasks: newestOfAName(scored.map((item) => item.task)).slice(0, max),
    bestScore: scored[0]?.score ?? 0,
  }
}

function newestOfAName(tasks: readonly TaskRow[]): TaskRow[] {
  const named = new Map<string, TaskRow[]>()
  const nameOf = (task: TaskRow) => `${task.archived === true} ${task.label}`
  for (const task of tasks) named.set(nameOf(task), [...(named.get(nameOf(task)) ?? []), task])
  for (const same of named.values()) same.sort((a, b) => (changedAt(b) || 0) - (changedAt(a) || 0))
  return tasks.map((task) => named.get(nameOf(task))?.shift() ?? task)
}
