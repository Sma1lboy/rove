import { preRenameConfigDir, preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/pre-rename-runtime"

import { createHash } from "node:crypto"
import { statSync } from "node:fs"
import { join } from "node:path"
import { readRoveEnv } from "@sma1lboy/rove-daemon/compat-env"
import {
  defaultKeybindingsPath,
  defaultUiPrefsStatePath,
  resolveProductHomeDir,
} from "@sma1lboy/rove-daemon/daemon/product-paths"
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

function worktreeIncarnation(worktreePath: string): string {
  try {
    const dotGit = statSync(join(worktreePath, ".git"))
    return dotGit.isFile() ? `:${dotGit.ino}:${dotGit.mtimeMs}` : ""
  } catch {
    return ""
  }
}

export function worktreeInitMarkerPath(worktreePath: string): string {
  const hash = createHash("sha1")
    .update(worktreePath + worktreeIncarnation(worktreePath))
    .digest("hex")
    .slice(0, 16)
  return join(roveStateDir(), "worktree-init", hash)
}
