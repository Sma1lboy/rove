import { chmodSync } from "node:fs"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../daemon/owner-only.ts"
import {
  pluginConfigDir,
  pluginDataDir,
  pluginLogPath,
  pluginRegistryPath,
  pluginStateDir,
  pluginsRootDir,
} from "./plugin-paths.ts"
import { loadPluginRegistry } from "./registry.ts"

function tighten(path: string, mode: number): void {
  try {
    chmodSync(path, mode)
  } catch {}
}

export function tightenPluginPermissions(id: string, homeDir?: string): void {
  tighten(pluginDataDir(id, homeDir), OWNER_ONLY_DIR_MODE)
  tighten(pluginConfigDir(id, homeDir), OWNER_ONLY_DIR_MODE)
  tighten(pluginStateDir(id, homeDir), OWNER_ONLY_DIR_MODE)
  tighten(`${pluginConfigDir(id, homeDir)}/.env`, OWNER_ONLY_FILE_MODE)
  tighten(pluginLogPath(id, homeDir), OWNER_ONLY_FILE_MODE)
}

export function tightenInstalledPluginPermissions(homeDir?: string): void {
  tighten(pluginsRootDir(homeDir), OWNER_ONLY_DIR_MODE)
  tighten(pluginRegistryPath(homeDir), OWNER_ONLY_FILE_MODE)
  for (const entry of loadPluginRegistry(homeDir).plugins) tightenPluginPermissions(entry.id, homeDir)
}
