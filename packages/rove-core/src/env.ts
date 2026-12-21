import { preRenameConfigDir, preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"

import { createHash } from "node:crypto"
import { existsSync, renameSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { readRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import {
  defaultKeybindingsPath,
  defaultUiPrefsStatePath,
  resolveProductHomeDir,
} from "@sma1lboy/rove-daemon/daemon/infra/product-paths.ts"
import { ROVE_STATE_DIR_BASENAME } from "./product.ts"

export function isDev(): boolean {
  return readRoveEnv("DEV") === "1"
}

export function homeDir(): string {
  return resolveProductHomeDir()
}

export function roveStateDir(): string {
  return join(homeDir(), ROVE_STATE_DIR_BASENAME)
}

export function legacyRoveStateDir(): string {
  return preRenameStateDir(homeDir())
}

export function kvStatePath(): string {
  return defaultUiPrefsStatePath(homeDir())
}

export function legacyRoveKvStatePath(): string {
  return join(preRenameConfigDir(homeDir()), "state.json")
}

export function roveSettingsDir(): string {
  return join(roveStateDir(), "settings")
}

export function secretsPath(): string {
  return join(roveStateDir(), "secrets.json")
}

export function keybindingsConfigPath(): string {
  return defaultKeybindingsPath(homeDir())
}

export function promptAttachmentsDir(): string {
  return join(roveStateDir(), "attachments")
}

export function engineProfilesDir(): string {
  return join(roveStateDir(), "profiles")
}

export function outcomesLedgerPath(): string {
  return join(roveStateDir(), "outcomes.jsonl")
}

export function remoteControlSocketPath(host: string, user: string, port?: number): string {
  const hash = createHash("sha1")
    .update(`${user}@${host}:${port ?? 22}`)
    .digest("hex")
    .slice(0, 16)
  return join(roveStateDir(), "ssh", `${hash}.sock`)
}

function markerHash(key: string): string {
  return createHash("sha1").update(key).digest("hex").slice(0, 16)
}

export function worktreeInitMarkerPath(worktreePath: string): string {
  const dir = join(roveStateDir(), "worktree-init")
  const marker = join(dir, markerHash(worktreePath))
  let born: number
  try {
    const dotGit = statSync(join(worktreePath, ".git"))
    if (!dotGit.isFile()) return marker
    born = dotGit.mtimeMs
    const legacy = join(dir, markerHash(`${worktreePath}:${dotGit.ino}:${dotGit.mtimeMs}`))
    if (existsSync(legacy)) renameSync(legacy, marker)
  } catch {
    return marker
  }
  for (const file of [marker, `${marker}.lock`, `${marker}.env`]) {
    const mtime = statSync(file, { throwIfNoEntry: false })?.mtimeMs
    if (mtime !== undefined && mtime <= born) rmSync(file, { force: true })
  }
  return marker
}
