import { mergedProjectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../bots/bots.ts"
import { isNoProject, projectName } from "./rail.ts"

export function projectNamer(tasks: readonly TaskRow[]): (task: TaskRow) => string {
  const keyOf = (task: TaskRow) => task.repoId ?? `${task.machine?.id ?? ""}\0${task.repo}`
  const own = (task: TaskRow) => !chatsAsBot(task) && !isNoProject(task)
  const projects = new Map<string, TaskRow>()
  for (const task of tasks) if (own(task) && !projects.has(keyOf(task))) projects.set(keyOf(task), task)
  const all = [...projects.values()]
  return (task) => (own(task) ? mergedProjectLabel(projects.get(keyOf(task)) ?? task, all) : projectName(task))
}
