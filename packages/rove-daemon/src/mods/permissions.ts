import { chmodSync } from "node:fs"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../daemon/infra/owner-only.ts"
import { modConfigDir, modDataDir, modLogPath, modRegistryPath, modStateDir, modsRootDir } from "./mod-paths.ts"
import { loadModRegistry } from "./registry.ts"

function tighten(path: string, mode: number): void {
  try {
    chmodSync(path, mode)
  } catch {}
}

export function tightenModPermissions(id: string, homeDir?: string): void {
  tighten(modDataDir(id, homeDir), OWNER_ONLY_DIR_MODE)
  tighten(modConfigDir(id, homeDir), OWNER_ONLY_DIR_MODE)
  tighten(modStateDir(id, homeDir), OWNER_ONLY_DIR_MODE)
  tighten(`${modConfigDir(id, homeDir)}/.env`, OWNER_ONLY_FILE_MODE)
  tighten(modLogPath(id, homeDir), OWNER_ONLY_FILE_MODE)
}

export function tightenInstalledModPermissions(homeDir?: string): void {
  tighten(modsRootDir(homeDir), OWNER_ONLY_DIR_MODE)
  tighten(modRegistryPath(homeDir), OWNER_ONLY_FILE_MODE)
  for (const entry of loadModRegistry(homeDir).mods) tightenModPermissions(entry.id, homeDir)
}
