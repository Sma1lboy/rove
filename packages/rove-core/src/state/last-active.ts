import { loadStateFile, patchStateFile } from "@sma1lboy/rove-core/state/store.ts"

const LAST_ACTIVE_TASK_KEY = "lastActive.taskId"

export function readLastActiveTaskId(): string | null {
  const value = loadStateFile()[LAST_ACTIVE_TASK_KEY]
  return typeof value === "string" && value ? value : null
}

export function writeLastActiveTaskId(id: string): void {
  patchStateFile({ [LAST_ACTIVE_TASK_KEY]: id })
}
