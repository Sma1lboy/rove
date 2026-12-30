import type { TaskActivityState } from "../contracts/attention-contracts.ts"
import type { QueuedPrompt } from "./prompt-queue.ts"

export const DRAFT = "draft"
export const COMMANDS = "commands"
export const IN_FLIGHT_MS = 20_000

export interface EngineRestart {
  readonly model?: string
  readonly effort?: string
}

export function switchText({ model, effort }: EngineRestart): string {
  const changes = [
    ...(model === undefined ? [] : [model || "the default model"]),
    ...(effort === undefined ? [] : [`${effort || "default"} effort`]),
  ]
  return `Switch to ${changes.join(" and ")}`
}

export const takesSwitch = (state: TaskActivityState): boolean =>
  state === "error" || state === "dead" || state === "rate_limited"

export const letsPass = (item: QueuedPrompt): boolean => item.restart !== undefined && item.lastError === COMMANDS

export function markHeld(items: readonly QueuedPrompt[], head: QueuedPrompt, error: string): QueuedPrompt[] {
  const newer = items.filter(
    (i) => i.id !== head.id && i.restart && !i.unsure && i.taskId === head.taskId && i.tabId === head.tabId,
  )
  const restart: EngineRestart = Object.assign({}, head.restart, ...newer.map((i) => i.restart))
  const lastError = letsPass(head) && error !== DRAFT ? COMMANDS : error
  return items.flatMap((i) => {
    if (i.id === head.id) return [{ ...i, restart, text: newer.length > 0 ? switchText(restart) : i.text, lastError }]
    return newer.includes(i) ? [] : [i]
  })
}
