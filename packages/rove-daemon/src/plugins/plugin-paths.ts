import { preRenameStateDir } from "../daemon/pre-rename-runtime.ts"

import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../compat-env.ts"

function stateRoot(homeDir?: string): string {
  const home = homeDir ?? readRoveHomeDirEnv() ?? homedir()
  const canonical = join(home, ROVE_STATE_DIR_BASENAME)
  return canonical
}

export function pluginRegistryPath(homeDir?: string): string {
  return join(stateRoot(homeDir), "plugins.json")
}

export function builtinModsPath(homeDir?: string): string {
  return join(stateRoot(homeDir), "builtin-mods.json")
}

export function pluginsRootDir(homeDir?: string): string {
  return join(stateRoot(homeDir), "plugins")
}

export function legacyPluginsRootDir(homeDir?: string): string {
  const home = homeDir ?? readRoveHomeDirEnv() ?? homedir()
  return join(preRenameStateDir(home), "plugins")
}

export function pluginDataDir(id: string, homeDir?: string): string {
  return join(pluginsRootDir(homeDir), id)
}

export function pluginCheckoutDir(id: string, homeDir?: string): string {
  return join(pluginDataDir(id, homeDir), "checkout")
}

export function pluginConfigDir(id: string, homeDir?: string): string {
  return join(pluginDataDir(id, homeDir), "config")
}

export function pluginStateDir(id: string, homeDir?: string): string {
  return join(pluginDataDir(id, homeDir), "state")
}

export function pluginLogPath(id: string, homeDir?: string): string {
  return join(pluginDataDir(id, homeDir), "log.jsonl")
}

export function pluginsOutdatedCachePath(homeDir?: string): string {
  return join(stateRoot(homeDir), "plugins-outdated.json")
}
