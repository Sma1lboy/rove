import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { formatModelLabel } from "../engine-pick/model-name.ts"
import { isBot } from "./bots.ts"

export const botDetails = (task: TaskRow) =>
  [task.engine?.name, task.model && formatModelLabel(task.engine?.id ?? "", task.model), task.repo.split(/[\\/]/).pop()]
    .filter(Boolean)
    .join(" · ")

export function botDirectory(payload: TasksPayload | null | undefined, tab: "visible" | "hidden", query: string) {
  const visible = (payload?.tasks ?? []).filter(isBot)
  const hidden = (payload?.archived ?? []).filter(isBot)
  const empty = !visible.length && !hidden.length
  const term = query.trim().toLowerCase()
  const rows = (tab === "hidden" ? hidden : visible).filter(
    (task) =>
      !term ||
      `${task.label} ${task.botAbout?.text ?? ""} ${botDetails(task)} ${task.model ?? ""}`.toLowerCase().includes(term),
  )
  return { visible: visible.length, hidden: hidden.length, empty, term, rows }
}

export function connectorBotName(payload: TasksPayload | null | undefined, id: string, fallback?: string) {
  const matches = (task: TaskRow) => task.id === id && isBot(task)
  return payload?.tasks.find(matches)?.label || payload?.archived?.find(matches)?.label || fallback || id
}

export function connectorBots(
  payload: TasksPayload | null | undefined,
  binding: { readonly botTaskId?: string; readonly botName?: string },
) {
  const choices = (payload?.tasks ?? []).filter(isBot).map(({ id, label }) => ({ value: id, label }))
  const id = binding.botTaskId
  if (id && !choices.some((pick) => pick.value === id)) {
    choices.push({ value: id, label: connectorBotName(payload, id, binding.botName) })
  }
  return choices
}
