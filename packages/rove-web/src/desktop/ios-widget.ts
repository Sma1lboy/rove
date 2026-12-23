import type { TaskRow } from "rove-bridge/protocol"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { projectNamer } from "../rail/project-namer.ts"
import { rowRepo, stateOf } from "../rail/rail-states.ts"

export type WidgetState = "needs" | "error" | "running"

export interface WidgetSession {
  readonly id: string
  readonly title: string
  readonly state: WidgetState
  readonly project?: string
}

const FAILED = new Set(["error", "dead", "delete_failed"])

export function widgetState(task: TaskRow): WidgetState | null {
  const status = task.rowStatus
  if (status?.kind === "attention" && status.reason && FAILED.has(status.reason)) return "error"
  const state = stateOf(task)
  return state === "needs" ? "needs" : state === "working" ? "running" : null
}

export function widgetSessions(tasks: readonly TaskRow[]): WidgetSession[] {
  const nameOf = projectNamer(tasks)
  return tasks.flatMap((task) => {
    const state = widgetState(task)
    return state ? [{ id: task.id, title: task.title || task.label, state, project: rowRepo(task, nameOf) }] : []
  })
}

function iosShell(): { postMessage(body: string): void } | undefined {
  return Reflect.get(globalThis, "webkit")?.messageHandlers?.shell
}

export function followIosShell(model: AppModel): () => void {
  const shell = iosShell()
  if (!shell) return () => {}
  let last = ""
  const report = () => {
    if (!model.tasks.get()) return
    const body = `sessions:${JSON.stringify(widgetSessions(everyRow(model)))}`
    if (body === last) return
    last = body
    shell.postMessage(body)
  }
  report()
  const offs = [model.tasks.subscribe(report), model.remote.subscribe(report)]
  const open = (event: Event) => {
    const id = (event as CustomEvent<unknown>).detail
    if (typeof id === "string" && id) model.selectWhenListed(id)
  }
  window.addEventListener("rove-open-task", open)
  return () => {
    for (const off of offs) off()
    window.removeEventListener("rove-open-task", open)
  }
}
