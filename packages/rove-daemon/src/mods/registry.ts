import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { OWNER_ONLY_FILE_MODE } from "../daemon/owner-only.ts"
import { modRegistryPath } from "./mod-paths.ts"

export interface ModRegistryEntry {
  readonly id: string
  readonly source: { readonly kind: "github"; readonly spec: string } | { readonly kind: "link" }
  readonly root: string
  readonly enabled: boolean
  readonly version: string
  readonly installedAt: number
}

export interface ModRegistry {
  readonly mods: readonly ModRegistryEntry[]
}

const EMPTY: ModRegistry = { mods: [] }

export function loadModRegistry(homeDir?: string): ModRegistry {
  let text: string
  try {
    text = readFileSync(modRegistryPath(homeDir), "utf8")
  } catch {
    return EMPTY
  }
  try {
    const raw = JSON.parse(text) as { mods?: unknown }
    if (!Array.isArray(raw.mods)) return EMPTY
    return { mods: raw.mods.filter(isEntry) }
  } catch {
    return EMPTY
  }
}

function isEntry(v: unknown): v is ModRegistryEntry {
  if (typeof v !== "object" || v === null) return false
  const e = v as Record<string, unknown>
  const source = e.source as Record<string, unknown> | undefined
  return (
    typeof e.id === "string" &&
    typeof e.root === "string" &&
    typeof e.enabled === "boolean" &&
    typeof e.version === "string" &&
    typeof e.installedAt === "number" &&
    typeof source === "object" &&
    source !== null &&
    (source.kind === "link" || (source.kind === "github" && typeof source.spec === "string"))
  )
}

export function saveModRegistry(registry: ModRegistry, homeDir?: string): void {
  const path = modRegistryPath(homeDir)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}`
  writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`, { mode: OWNER_ONLY_FILE_MODE })
  renameSync(tmp, path)
}

export function upsertModEntry(registry: ModRegistry, entry: ModRegistryEntry): ModRegistry {
  return { mods: [...registry.mods.filter((p) => p.id !== entry.id), entry] }
}

export function removeModEntry(registry: ModRegistry, id: string): ModRegistry {
  return { mods: registry.mods.filter((p) => p.id !== id) }
}
