import { preRenameStateDir } from "../infra/pre-rename-runtime.ts"

import { existsSync, lstatSync, mkdirSync, renameSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"

const PTY_HOST_DATA_ENTRIES = ["pty-exits.json", "pty-sessions"] as const

function lstatIfExists(path: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(path)
  } catch {
    return undefined
  }
}

export function migrateLegacyPtyHostData(homeDir = readRoveHomeDirEnv() ?? homedir()): readonly string[] {
  const canonicalDir = join(homeDir, ROVE_STATE_DIR_BASENAME)
  const legacyDir = preRenameStateDir(homeDir)
  if (canonicalDir === legacyDir) return []
  const moved: string[] = []
  for (const name of PTY_HOST_DATA_ENTRIES) {
    const canonical = join(canonicalDir, name)
    const legacy = join(legacyDir, name)
    try {
      if (existsSync(canonical)) continue
      const stat = lstatIfExists(legacy)
      if (!stat || stat.isSymbolicLink()) continue
      mkdirSync(canonicalDir, { recursive: true })
      renameSync(legacy, canonical)
      moved.push(name)
    } catch {}
  }
  return moved
}
