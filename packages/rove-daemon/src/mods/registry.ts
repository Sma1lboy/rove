import { readFileSync } from "node:fs"
import { writeTextAtomicSync } from "../daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../daemon/infra/owner-only.ts"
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
  try {
    return readModRegistry(homeDir)
  } catch {
    return EMPTY
  }
}

export function readModRegistry(homeDir?: string): ModRegistry {
  const path = modRegistryPath(homeDir)
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { mods?: unknown } | null
    if (!Array.isArray(raw?.mods)) throw new Error("no list of mods in it")
    return { mods: raw.mods.filter(isEntry) }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return EMPTY
    throw new Error(
      `${path} can't be read, so nothing was changed: ${(err as Error).message}. Fix the file or move it away.`,
    )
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
  writeTextAtomicSync(modRegistryPath(homeDir), `${JSON.stringify(registry, null, 2)}\n`, OWNER_ONLY_FILE_MODE)
}

export function upsertModEntry(registry: ModRegistry, entry: ModRegistryEntry): ModRegistry {
  return { mods: [...registry.mods.filter((p) => p.id !== entry.id), entry] }
}

export function removeModEntry(registry: ModRegistry, id: string): ModRegistry {
  return { mods: registry.mods.filter((p) => p.id !== id) }
}
