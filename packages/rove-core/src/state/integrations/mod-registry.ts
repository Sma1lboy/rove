import { modRegistryPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { type ModRegistry, loadModRegistry, saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { acquireSync, releaseSync } from "../../orchestrator/index/lockfile.ts"

export function updateModRegistry(mutate: (registry: ModRegistry) => ModRegistry, homeDir?: string): ModRegistry {
  const lockPath = `${modRegistryPath(homeDir)}.lock`
  const token = acquireSync(lockPath)
  try {
    const next = mutate(loadModRegistry(homeDir))
    saveModRegistry(next, homeDir)
    return next
  } finally {
    releaseSync(lockPath, token)
  }
}
