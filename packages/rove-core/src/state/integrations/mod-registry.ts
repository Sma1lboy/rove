import { modRegistryPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { type ModRegistry, loadModRegistry, saveModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { withLockSync } from "../../orchestrator/index/lockfile.ts"

export function updateModRegistry(mutate: (registry: ModRegistry) => ModRegistry, homeDir?: string): ModRegistry {
  return withLockSync(`${modRegistryPath(homeDir)}.lock`, () => {
    const next = mutate(loadModRegistry(homeDir))
    saveModRegistry(next, homeDir)
    return next
  })
}
