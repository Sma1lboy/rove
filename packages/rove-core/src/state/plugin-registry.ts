import { pluginRegistryPath } from "@sma1lboy/rove-daemon/plugins/plugin-paths"
import { type PluginRegistry, loadPluginRegistry, savePluginRegistry } from "@sma1lboy/rove-daemon/plugins/registry"
import { acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"

export function updatePluginRegistry(
  mutate: (registry: PluginRegistry) => PluginRegistry,
  homeDir?: string,
): PluginRegistry {
  const lockPath = `${pluginRegistryPath(homeDir)}.lock`
  const token = acquireSync(lockPath)
  try {
    const next = mutate(loadPluginRegistry(homeDir))
    savePluginRegistry(next, homeDir)
    return next
  } finally {
    releaseSync(lockPath, token)
  }
}
