import { readFileSync } from "node:fs"
import { basename } from "node:path"
import { startFileWatchTrigger } from "../automations/file-watch-trigger.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonEventBus } from "./event-bus.ts"

export const DEFAULT_STATE_DEBOUNCE_MS = 100

const TABS_PREFIX = "terminalTabs."
const LAST_ACTIVE_KEY = "lastActive.taskId"

export function isUnpublishedStateKey(key: string): boolean {
  return key.startsWith(TABS_PREFIX) || key === LAST_ACTIVE_KEY
}

export interface SharedStatePayload {
  readonly state: Readonly<Record<string, unknown>>
}

export function readSharedState(statePath: string): Record<string, unknown> | null {
  let text: string
  try {
    text = readFileSync(statePath, "utf8")
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? {} : null
  }
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(parsed)) if (!isUnpublishedStateKey(key)) out[key] = value
    return out
  } catch {
    return null
  }
}

export function startStateWatcher(
  bus: Pick<DaemonEventBus, "publish">,
  statePath: string,
  debounceMs = DEFAULT_STATE_DEBOUNCE_MS,
): () => void {
  if (debounceMs <= 0) return () => {}
  let lastText: string | null = null
  const publishIfChanged = (): void => {
    const state = readSharedState(statePath)
    if (!state) return
    const text = JSON.stringify(state)
    if (text === lastText) return
    lastText = text
    bus.publish("state", { state })
  }
  const stop = startFileWatchTrigger({
    filePath: statePath,
    matchBasenames: [basename(statePath)],
    debounceMs,
    onTrigger: publishIfChanged,
    onError: (err) => logDaemonError("state-watcher", err),
  })
  publishIfChanged()
  return stop
}
