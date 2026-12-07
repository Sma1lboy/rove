import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../compat-env.ts"

function stateRoot(homeDir?: string): string {
  const home = homeDir ?? readRoveHomeDirEnv() ?? homedir()
  const canonical = join(home, ROVE_STATE_DIR_BASENAME)
  return canonical
}

export function modRegistryPath(homeDir?: string): string {
  return join(stateRoot(homeDir), "mods.json")
}

export function builtinModsPath(homeDir?: string): string {
  return join(stateRoot(homeDir), "builtin-mods.json")
}

export function modsRootDir(homeDir?: string): string {
  return join(stateRoot(homeDir), "mods")
}

export function modDataDir(id: string, homeDir?: string): string {
  return join(modsRootDir(homeDir), id)
}

export function modCheckoutDir(id: string, homeDir?: string): string {
  return join(modDataDir(id, homeDir), "checkout")
}

export function modConfigDir(id: string, homeDir?: string): string {
  return join(modDataDir(id, homeDir), "config")
}

export function modStateDir(id: string, homeDir?: string): string {
  return join(modDataDir(id, homeDir), "state")
}

export function modLogPath(id: string, homeDir?: string): string {
  return join(modDataDir(id, homeDir), "log.jsonl")
}

export function modsOutdatedCachePath(homeDir?: string): string {
  return join(stateRoot(homeDir), "mods-outdated.json")
}
