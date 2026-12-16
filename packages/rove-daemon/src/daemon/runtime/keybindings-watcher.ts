import { basename } from "node:path"
import { startFileWatchTrigger } from "../automations/file-watch-trigger.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { defaultKeybindingsPath } from "../infra/product-paths.ts"
import type { DaemonEventBus } from "./event-bus.ts"

export const DEFAULT_KEYBINDINGS_DEBOUNCE_MS = 200

export { defaultKeybindingsPath }

export interface KeybindingsWatcherOptions {
  readonly path?: string
  readonly debounceMs?: number
}

export function startKeybindingsWatcher(bus: DaemonEventBus, options: KeybindingsWatcherOptions = {}): () => void {
  const debounceMs = options.debounceMs ?? DEFAULT_KEYBINDINGS_DEBOUNCE_MS
  if (debounceMs <= 0) return () => {}
  const filePath = options.path ?? defaultKeybindingsPath()
  const baseYaml = basename(filePath)
  const baseYml = baseYaml.replace(/\.yaml$/, ".yml")

  let rev = 0
  bus.publish("keybindings", { rev })

  const bump = (): void => {
    try {
      rev += 1
      bus.publish("keybindings", { rev })
    } catch (err) {
      logDaemonError("keybindings-watcher", err)
    }
  }

  return startFileWatchTrigger({
    filePath,
    matchBasenames: [baseYaml, baseYml],
    debounceMs,
    onTrigger: bump,
    onError: (err) => logDaemonError("keybindings-watcher", err),
  })
}
