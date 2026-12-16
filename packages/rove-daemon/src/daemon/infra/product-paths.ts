import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_CONFIG_DIR_BASENAME, ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"

export function resolveProductHomeDir(): string {
  return readRoveHomeDirEnv() ?? homedir()
}

export function defaultUiPrefsStatePath(homeDir = resolveProductHomeDir()): string {
  return join(homeDir, ".config", ROVE_CONFIG_DIR_BASENAME, "state.json")
}

export function defaultKeybindingsPath(homeDir = resolveProductHomeDir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "settings", "keybindings.yaml")
}
