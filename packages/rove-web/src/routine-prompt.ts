import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BOT_ROUTINE_TAG, isBot } from "./bots.ts"
import type { BridgeClient } from "./bridge.ts"
import type { RoutinesReply } from "./routines-data.ts"

export const PROMPT_LIMIT = 20_000

export function promptBot(routine: Automation, tasks: readonly TaskRow[]) {
  if (routine.script || routine.tag === BOT_ROUTINE_TAG) return
  const id = routine.target?.taskId ?? (routine.persistentSession ? routine.sessionTaskId : undefined)
  return tasks.find((task) => task.id === id && isBot(task) && !task.deleting && !task.archived)
}

export function canEditPrompt(before: string, draft: string): boolean {
  return draft.trim().length > 0 && draft.length <= PROMPT_LIMIT && draft !== before
}

export async function savePrompt(client: BridgeClient, routine: Automation, prompt: string) {
  if (!canEditPrompt(routine.prompt, prompt) || routine.script || routine.tag === BOT_ROUTINE_TAG) return false
  const { automations } = await client.request<RoutinesReply>("routine.list")
  const current = automations.find((row) => row.id === routine.id)
  if (
    !current ||
    current.script ||
    current.tag === BOT_ROUTINE_TAG ||
    current.name !== routine.name ||
    current.prompt !== routine.prompt ||
    current.enabled !== routine.enabled ||
    current.target?.taskId !== routine.target?.taskId ||
    current.target?.tabId !== routine.target?.tabId ||
    current.persistentSession !== routine.persistentSession ||
    current.sessionTaskId !== routine.sessionTaskId
  )
    return false
  await client.request("routine.update", { id: routine.id, prompt })
  return true
}
