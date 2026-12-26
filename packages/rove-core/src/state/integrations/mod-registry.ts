import { mkdirSync } from "node:fs"
import { modConfigDir, modRegistryPath, modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import {
  type ModRegistry,
  type ModRegistryEntry,
  readModRegistry,
  saveModRegistry,
  upsertModEntry,
} from "@sma1lboy/rove-daemon/mods/registry.ts"
import { withLockSync } from "../../orchestrator/index/lockfile.ts"

export function updateModRegistry(mutate: (registry: ModRegistry) => ModRegistry, homeDir?: string): ModRegistry {
  return withLockSync(`${modRegistryPath(homeDir)}.lock`, () => {
    const next = mutate(readModRegistry(homeDir))
    saveModRegistry(next, homeDir)
    return next
  })
}

export function registerMod(entry: ModRegistryEntry): void {
  updateModRegistry((registry) => upsertModEntry(registry, entry))
  mkdirSync(modConfigDir(entry.id), { recursive: true, mode: 0o700 })
  mkdirSync(modStateDir(entry.id), { recursive: true, mode: 0o700 })
}
