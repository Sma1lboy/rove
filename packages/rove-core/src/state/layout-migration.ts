import { preRenameConfigDir, preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"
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
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, join, sep } from "node:path"
import { ROVE_CONFIG_DIR_BASENAME, ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-core/product.ts"
import { readRoveHomeDirEnv } from "@sma1lboy/rove-daemon/compat-env.ts"

const CLIENT_MIGRATION_MARKER = ".layout-client-migration-v1"
const MOD_MIGRATION_MARKER = ".layout-mods-migration-v1"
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

const MOD_ENTRIES = [
  ["plugins", "mods"],
  ["plugins-outdated.json", "mods-outdated.json"],
] as const

function moveModRegistry(from: string, roveState: string): boolean {
  const source = join(from, "plugins.json")
  const destination = join(roveState, "mods.json")
  if (!lstatIfExists(source) || lstatIfExists(destination)) return false
  const raw = JSON.parse(readFileSync(source, "utf8")) as { plugins?: unknown }
  const oldRoot = join(from, "plugins") + sep
  const mods = (Array.isArray(raw.plugins) ? raw.plugins : []).map((entry: unknown) => {
    const root = (entry as { root?: unknown } | null)?.root
    if (typeof root !== "string" || !root.startsWith(oldRoot)) return entry
    return { ...(entry as object), root: join(roveState, "mods", root.slice(oldRoot.length)) }
  })
  writeFileSync(destination, `${JSON.stringify({ mods }, null, 2)}\n`, { flag: "wx", mode: 0o600 })
  unlinkSync(source)
  return true
}

function migrateLegacyModTree(env: NodeJS.ProcessEnv): StateLayoutMigrationResult {
  const home = readRoveHomeDirEnv(env) ?? homedir()
  const roveState = join(home, ROVE_STATE_DIR_BASENAME)
  const sources = [preRenameStateDir(home), roveState]
  const marker = join(roveState, MOD_MIGRATION_MARKER)
  try {
    if (lstatIfExists(marker)) return { attempted: false, copied: 0, warnings: [] }
    const old = ["plugins.json", ...MOD_ENTRIES.map(([name]) => name)]
    if (!sources.some((dir) => old.some((name) => lstatIfExists(join(dir, name))))) {
      return { attempted: false, copied: 0, warnings: [] }
    }
  } catch (err) {
    return { attempted: true, copied: 0, warnings: [`mod migration preflight: ${errorText(err)}`] }
  }
  mkdirSync(roveState, { recursive: true })
  let moved = 0
  const warnings: string[] = []
  for (const from of sources) {
    for (const [oldName, newName] of MOD_ENTRIES) {
      try {
        if (!lstatIfExists(join(from, oldName)) || lstatIfExists(join(roveState, newName))) continue
        renameSync(join(from, oldName), join(roveState, newName))
        moved += 1
      } catch (err) {
        warnings.push(`${oldName}: ${errorText(err)}`)
      }
    }
    try {
      if (moveModRegistry(from, roveState)) moved += 1
    } catch (err) {
      warnings.push(`plugins.json: ${errorText(err)}`)
    }
  }
  if (warnings.length === 0) {
    try {
      writeMarker(marker)
    } catch (err) {
      warnings.push(`mod migration marker: ${errorText(err)}`)
    }
  }
  return { attempted: true, copied: moved, warnings }
}

export function migrateRoveClientStateLayout(env: NodeJS.ProcessEnv = process.env): StateLayoutMigrationResult {
  return migrateStateEntries(CLIENT_STATE_ENTRIES, CLIENT_MIGRATION_MARKER, true, env)
}

export function migrateRoveDaemonStateLayout(env: NodeJS.ProcessEnv = process.env): StateLayoutMigrationResult {
  const state = migrateStateEntries(DAEMON_STATE_ENTRIES, DAEMON_MIGRATION_MARKER, false, env)
  const mods = migrateLegacyModTree(env)
  const retirement =
    state.warnings.length + mods.warnings.length === 0
      ? retirePreRenameLayout(readRoveHomeDirEnv(env) ?? homedir())
      : { retired: 0, warnings: [] }
  return {
    attempted: state.attempted || mods.attempted || retirement.retired > 0,
    copied: state.copied + mods.copied,
    warnings: [...state.warnings, ...mods.warnings, ...retirement.warnings],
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
