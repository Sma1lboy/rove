import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs"
import { join } from "node:path"
import { reloadModEngines } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import {
  currentModPlatform,
  modManifestPath,
  parseModManifest,
  supportsPlatform,
} from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { modLogPath } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { readOutdatedCache } from "@sma1lboy/rove-daemon/mods/outdated-cache.ts"
import { type ModRegistryEntry, loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { readModSettings, writeModSettings } from "@sma1lboy/rove-daemon/mods/settings-env.ts"
import { type ModSettingRowView, modSettingRows } from "./mod-settings-core"
import { modPageErrors } from "./page-errors"

export interface ModLastRun {
  readonly at: number
  readonly label: string
  readonly exitCode: number | null
  readonly ok: boolean
  readonly running: boolean
  readonly spawnError?: string
}

interface ModDeclares {
  readonly actions: number
  readonly events: number
  readonly panes: number
  readonly engines: number
  readonly pages: number
  readonly widgets: number
}

export interface ModRowView {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly icon: string
  readonly version: string
  readonly enabled: boolean
  readonly linked: boolean
  readonly source: string
  readonly declares: ModDeclares | null
  readonly platformOk: boolean
  readonly hooksDeclared: boolean
  readonly lastRun: ModLastRun | null
  readonly settings: readonly ModSettingRowView[]
  readonly updateAvailable: boolean
  readonly pageErrors: readonly string[]
  readonly builtIn: boolean
}

export interface BuiltInModInfo {
  readonly id: string
  readonly description: string
  readonly pages: number
  readonly enabled: boolean
}

function builtInRowView(info: BuiltInModInfo): ModRowView {
  return {
    id: info.id,
    name: info.id,
    description: info.description,
    icon: "",
    version: "",
    enabled: info.enabled,
    linked: false,
    source: info.description,
    declares: { actions: 0, events: 0, panes: 0, engines: 0, pages: info.pages, widgets: 0 },
    platformOk: true,
    hooksDeclared: false,
    lastRun: null,
    settings: [],
    updateAvailable: false,
    pageErrors: [],
    builtIn: true,
  }
}

export function parseLastRun(logText: string | null): ModLastRun | null {
  if (!logText) return null
  const lines = logText.trimEnd().split("\n")
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]?.trim()
    if (!line) continue
    let record: Record<string, unknown>
    try {
      record = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    if (typeof record.at !== "number") continue
    const exitCode = typeof record.exitCode === "number" ? record.exitCode : null
    const spawnError = typeof record.spawnError === "string" ? record.spawnError : undefined
    const running = record.phase === "running"
    return {
      at: record.at,
      label: typeof record.label === "string" ? record.label : typeof record.kind === "string" ? record.kind : "run",
      exitCode,
      ok: !running && spawnError === undefined && exitCode === 0,
      running,
      ...(spawnError ? { spawnError } : {}),
    }
  }
  return null
}

const ICON_MAX_BYTES = 32 * 1024

function iconDataUrl(path: string): string {
  try {
    if (statSync(path).size > ICON_MAX_BYTES) return ""
    return `data:image/svg+xml;base64,${readFileSync(path).toString("base64")}`
  } catch {
    return ""
  }
}

export function modRowView(
  outdated: ReadonlySet<string>,
  entry: ModRegistryEntry,
  manifestText: string | null,
  logText: string | null,
  settingValues: Record<string, string> = {},
  pageErrors: readonly string[] = [],
): ModRowView {
  let declares: ModDeclares | null = null
  let name = entry.id
  let description = ""
  let icon = ""
  let settings: readonly ModSettingRowView[] = []
  let platformOk = true
  let hooksDeclared = false
  if (manifestText !== null) {
    try {
      const { manifest } = parseModManifest(manifestText)
      name = manifest.name
      description = manifest.description ?? ""
      icon = manifest.icon ? iconDataUrl(join(entry.root, manifest.icon)) : ""
      declares = {
        actions: manifest.actions.length,
        events: manifest.events.length,
        panes: manifest.panes.length,
        engines: manifest.engines.length,
        pages: manifest.pages.length,
        widgets: manifest.widgets.length,
      }
      hooksDeclared = manifest.actions.length + manifest.events.length + manifest.startup.length > 0
      platformOk = supportsPlatform({}, manifest, currentModPlatform())
      settings = modSettingRows(manifest.settings, settingValues)
    } catch {
      declares = null
    }
  }
  return {
    id: entry.id,
    name,
    description,
    icon,
    version: entry.version,
    enabled: entry.enabled,
    linked: entry.source.kind === "link",
    source: entry.source.kind === "link" ? entry.root : entry.source.spec,
    declares,
    platformOk,
    hooksDeclared,
    lastRun: parseLastRun(logText),
    settings,
    updateAvailable: outdated.has(entry.id),
    pageErrors,
    builtIn: false,
  }
}

const LOG_TAIL_BYTES = 64 * 1024

function readTail(path: string): string | null {
  let fd: number | undefined
  try {
    const size = statSync(path).size
    const length = Math.min(size, LOG_TAIL_BYTES)
    const buf = Buffer.alloc(length)
    fd = openSync(path, "r")
    readSync(fd, buf, 0, length, size - length)
    return buf.toString("utf8")
  } catch {
    return null
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function readTextOrNull(path: string | null): string | null {
  if (!path) return null
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

export function readModRows(builtIns: readonly BuiltInModInfo[] = [], homeDir?: string): ModRowView[] {
  const outdated = new Set(readOutdatedCache(homeDir))
  const registered = loadModRegistry(homeDir).mods.map((entry) =>
    modRowView(
      outdated,
      entry,
      readTextOrNull(modManifestPath(entry.root)),
      readTail(modLogPath(entry.id, homeDir)),
      readModSettings(entry.id, homeDir),
      modPageErrors()
        .filter((error) => error.modId === entry.id)
        .map((error) => `${error.pageId}: ${error.message}`),
    ),
  )
  return [...builtIns.map(builtInRowView), ...registered]
}

export function setModSetting(modId: string, key: string, value: string, homeDir?: string): void {
  writeModSettings(modId, { [key]: value }, homeDir)
}

export function setModEnabled(id: string, enabled: boolean, homeDir?: string): void {
  updateModRegistry((registry) => ({ mods: registry.mods.map((p) => (p.id === id ? { ...p, enabled } : p)) }), homeDir)
  reloadModEngines(homeDir)
}
