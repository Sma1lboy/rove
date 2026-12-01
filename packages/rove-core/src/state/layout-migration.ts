import { preRenameConfigDir, preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/pre-rename-runtime"
import { retirePreRenameLayout } from "./retire-layout.ts"

import { randomUUID } from "node:crypto"
import type { Stats } from "node:fs"
import {
  constants,
  chmodSync,
  closeSync,
  copyFileSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readlinkSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { ROVE_CONFIG_DIR_BASENAME, ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-core/product.ts"
import { readRoveHomeDirEnv } from "@sma1lboy/rove-daemon/compat-env"

const CLIENT_MIGRATION_MARKER = ".layout-client-migration-v1"
const PLUGIN_MIGRATION_MARKER = ".layout-plugins-migration-v1"
export const DAEMON_MIGRATION_MARKER = ".layout-daemon-migration-v1"

const CLIENT_STATE_ENTRIES = ["attachments", "settings", "themes"] as const

const DAEMON_STATE_ENTRIES = [
  "attention-inbox.json",
  "automations.json",
  "issue-assets",
  "issues.json",
  "notes",
  "notes.json",
  "tasks.json",
  "worktree-init",
] as const

export interface StateLayoutMigrationResult {
  readonly attempted: boolean
  readonly copied: number
  readonly warnings: readonly string[]
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function lstatIfExists(path: string): Stats | undefined {
  try {
    return lstatSync(path)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw err
  }
}

function removeTemp(path: string): void {
  try {
    unlinkSync(path)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
  }
}

function syncFile(path: string): void {
  const mode = statSync(path).mode
  const writable = (mode & 0o200) !== 0
  if (!writable) chmodSync(path, mode | 0o200)
  try {
    const handle = openSync(path, "r+")
    try {
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
  } finally {
    if (!writable) chmodSync(path, mode)
  }
}

function publishTemp(temp: string, destination: string): boolean {
  try {
    linkSync(temp, destination)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false
    throw err
  }
}

function copyRegularFile(source: string, destination: string): number {
  const temp = `${destination}.migration-${process.pid}-${randomUUID()}.tmp`
  try {
    copyFileSync(source, temp, constants.COPYFILE_EXCL)
    syncFile(temp)
    return publishTemp(temp, destination) ? 1 : 0
  } finally {
    removeTemp(temp)
  }
}

function writeMarker(destination: string): void {
  const temp = `${destination}.migration-${process.pid}-${randomUUID()}.tmp`
  try {
    writeFileSync(temp, "legacy rove state copied without overwrite\n", { flag: "wx" })
    syncFile(temp)
    publishTemp(temp, destination)
  } finally {
    removeTemp(temp)
  }
}

function copyMissing(source: string, destination: string): number {
  const sourceStat = lstatIfExists(source)
  if (!sourceStat) return 0
  const destinationStat = lstatIfExists(destination)
  if (destinationStat) {
    if (!sourceStat.isDirectory() || !destinationStat.isDirectory()) return 0
    let copied = 0
    for (const name of readdirSync(source)) copied += copyMissing(join(source, name), join(destination, name))
    return copied
  }
  mkdirSync(dirname(destination), { recursive: true })
  if (sourceStat.isDirectory()) {
    mkdirSync(destination, { recursive: true, mode: sourceStat.mode })
    let copied = 0
    for (const name of readdirSync(source)) copied += copyMissing(join(source, name), join(destination, name))
    return copied
  }
  if (sourceStat.isSymbolicLink()) {
    try {
      symlinkSync(readlinkSync(source), destination)
      return 1
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") return 0
      throw err
    }
  }
  return copyRegularFile(source, destination)
}

function migrateStateEntries(
  entries: readonly string[],
  markerName: string,
  includeConfig: boolean,
  env: NodeJS.ProcessEnv,
): StateLayoutMigrationResult {
  const home = readRoveHomeDirEnv(env) ?? homedir()
  const legacyState = preRenameStateDir(home)
  const roveState = join(home, ROVE_STATE_DIR_BASENAME)
  const legacyConfig = join(preRenameConfigDir(home), "state.json")
  const roveConfig = join(home, ".config", ROVE_CONFIG_DIR_BASENAME, "state.json")
  const marker = join(roveState, markerName)
  let hasSource: boolean
  try {
    if (lstatIfExists(marker)) return { attempted: false, copied: 0, warnings: [] }
    hasSource = Boolean(lstatIfExists(legacyState) || (includeConfig && lstatIfExists(legacyConfig)))
  } catch (err) {
    return {
      attempted: true,
      copied: 0,
      warnings: [`migration preflight: ${err instanceof Error ? err.message : String(err)}`],
    }
  }
  if (!hasSource) return { attempted: false, copied: 0, warnings: [] }

  let copied = 0
  const warnings: string[] = []
  for (const name of entries) {
    try {
      copied += copyMissing(join(legacyState, name), join(roveState, name))
    } catch (err) {
      warnings.push(`${name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (includeConfig) {
    try {
      copied += copyMissing(legacyConfig, roveConfig)
    } catch (err) {
      warnings.push(`state.json: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (warnings.length === 0) {
    mkdirSync(roveState, { recursive: true })
    try {
      writeMarker(marker)
    } catch (err) {
      warnings.push(`migration marker: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return { attempted: true, copied, warnings }
}

const PLUGIN_ENTRIES = ["plugins.json", "plugins", "plugins-outdated.json"] as const

function migrateLegacyPluginTree(env: NodeJS.ProcessEnv): StateLayoutMigrationResult {
  const home = readRoveHomeDirEnv(env) ?? homedir()
  const legacyState = preRenameStateDir(home)
  const roveState = join(home, ROVE_STATE_DIR_BASENAME)
  const marker = join(roveState, PLUGIN_MIGRATION_MARKER)
  try {
    if (lstatIfExists(marker)) {
      return { attempted: false, copied: 0, warnings: [] }
    }
    if (!lstatIfExists(join(legacyState, "plugins.json")) && !lstatIfExists(join(roveState, "plugins.json"))) {
      return { attempted: false, copied: 0, warnings: [] }
    }
  } catch (err) {
    return { attempted: true, copied: 0, warnings: [`plugin migration preflight: ${errorText(err)}`] }
  }
  mkdirSync(roveState, { recursive: true })
  let moved = 0
  const warnings: string[] = []
  for (const name of PLUGIN_ENTRIES) {
    const source = join(legacyState, name)
    const destination = join(roveState, name)
    try {
      if (!lstatIfExists(source) || lstatIfExists(destination)) continue
      renameSync(source, destination)
      moved += 1
    } catch (err) {
      warnings.push(`${name}: ${errorText(err)}`)
    }
  }
  if (warnings.length === 0) {
    try {
      writeMarker(marker)
    } catch (err) {
      warnings.push(`plugin migration marker: ${errorText(err)}`)
    }
  }
  return { attempted: true, copied: moved, warnings }
}

export function migrateRoveClientStateLayout(env: NodeJS.ProcessEnv = process.env): StateLayoutMigrationResult {
  return migrateStateEntries(CLIENT_STATE_ENTRIES, CLIENT_MIGRATION_MARKER, true, env)
}

export function migrateRoveDaemonStateLayout(env: NodeJS.ProcessEnv = process.env): StateLayoutMigrationResult {
  const state = migrateStateEntries(DAEMON_STATE_ENTRIES, DAEMON_MIGRATION_MARKER, false, env)
  const plugins = migrateLegacyPluginTree(env)
  const retirement =
    state.warnings.length + plugins.warnings.length === 0
      ? retirePreRenameLayout(readRoveHomeDirEnv(env) ?? homedir())
      : { retired: 0, warnings: [] }
  return {
    attempted: state.attempted || plugins.attempted || retirement.retired > 0,
    copied: state.copied + plugins.copied,
    warnings: [...state.warnings, ...plugins.warnings, ...retirement.warnings],
  }
}

export function migrateRoveStateLayout(env: NodeJS.ProcessEnv = process.env): StateLayoutMigrationResult {
  const client = migrateRoveClientStateLayout(env)
  const daemon = migrateRoveDaemonStateLayout(env)
  return {
    attempted: client.attempted || daemon.attempted,
    copied: client.copied + daemon.copied,
    warnings: [...client.warnings, ...daemon.warnings],
  }
}
